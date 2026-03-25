import * as vscode from 'vscode';
import {
  keyNameToString,
  LokaliseClient,
  LokaliseApiError,
  LokaliseConfigError,
  LokaliseKey,
} from './lokaliseClient';

function formatError(e: unknown): string {
  if (e instanceof LokaliseConfigError) {
    return e.message;
  }
  if (e instanceof LokaliseApiError) {
    if (e.status === 401 || e.status === 403) {
      return `${e.message} (HTTP ${e.status}). Check token and OAuth scopes.`;
    }
    return `${e.message} (HTTP ${e.status})`;
  }
  if (e instanceof Error) {
    return e.message;
  }
  return String(e);
}

export async function openEditTranslationsPanel(
  context: vscode.ExtensionContext,
  client: LokaliseClient,
  output: vscode.OutputChannel,
  keyName: string
): Promise<void> {
  const trimmed = keyName.trim();
  if (!trimmed) {
    void vscode.window.showWarningMessage('Missing translation key.');
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    'lokaliseEditTranslations',
    `Lokalise: ${trimmed}`,
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    }
  );

  const scriptUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', 'editTranslations.js'));

  let existing: LokaliseKey | null = null;
  let languages: { lang_iso: string; lang_name: string }[] = [];

  try {
    const [langList, keyHit] = await Promise.all([
      client.listProjectLanguages(),
      client.findKeyByName(trimmed),
    ]);
    existing = keyHit;
    languages = langList.map((l) => ({ lang_iso: l.lang_iso, lang_name: l.lang_name }));
  } catch (e) {
    const msg = formatError(e);
    output.appendLine(`[edit panel init] ${msg}`);
    void vscode.window.showErrorMessage(`Lokalise: ${msg}`);
    panel.dispose();
    return;
  }

  const values: Record<string, string> = {};
  for (const l of languages) {
    values[l.lang_iso] = '';
  }
  if (existing?.translations) {
    for (const t of existing.translations) {
      values[t.language_iso] = t.translation ?? '';
    }
  }

  const translationIds: Record<string, number> = {};
  if (existing?.translations) {
    for (const t of existing.translations) {
      translationIds[t.language_iso] = t.translation_id;
    }
  }

  panel.webview.html = getWebviewHtml(panel.webview, scriptUri, trimmed);

  panel.webview.postMessage({
    type: 'init',
    keyName: trimmed,
    exists: !!existing,
    keyId: existing?.key_id,
    isPlural: !!existing?.is_plural,
    languages,
    values,
    translationIds,
    resolvedKeyName: existing ? keyNameToString(existing.key_name) : trimmed,
  });

  panel.webview.onDidReceiveMessage(
    async (message: { type?: string; values?: Record<string, string> }) => {
      if (message.type !== 'save' || !message.values) {
        return;
      }
      try {
        await saveTranslations(client, output, trimmed, existing, message.values);
        client.invalidateKeyCache(trimmed);
        panel.webview.postMessage({ type: 'saveResult', ok: true });
        void vscode.window.showInformationMessage(`Lokalise: saved “${trimmed}”.`);
        const refreshed = await client.findKeyByName(trimmed);
        existing = refreshed;
        const nextValues: Record<string, string> = { ...message.values };
        if (refreshed?.translations) {
          for (const t of refreshed.translations) {
            nextValues[t.language_iso] = t.translation ?? '';
          }
        }
        const nextIds: Record<string, number> = {};
        if (refreshed?.translations) {
          for (const t of refreshed.translations) {
            nextIds[t.language_iso] = t.translation_id;
          }
        }
        panel.webview.postMessage({
          type: 'init',
          keyName: trimmed,
          exists: !!refreshed,
          keyId: refreshed?.key_id,
          isPlural: !!refreshed?.is_plural,
          languages,
          values: nextValues,
          translationIds: nextIds,
          resolvedKeyName: refreshed ? keyNameToString(refreshed.key_name) : trimmed,
        });
      } catch (e) {
        const msg = formatError(e);
        output.appendLine(`[save] ${msg}`);
        panel.webview.postMessage({ type: 'saveResult', ok: false, message: msg });
        void vscode.window.showErrorMessage(`Lokalise: ${msg}`);
      }
    },
    undefined,
    context.subscriptions
  );
}

async function saveTranslations(
  client: LokaliseClient,
  output: vscode.OutputChannel,
  keyName: string,
  existing: LokaliseKey | null,
  values: Record<string, string>
): Promise<void> {
  if (existing?.is_plural) {
    void vscode.window.showWarningMessage(
      'This key is plural in Lokalise; only non-plural flows are supported. Proceeding may fail or behave unexpectedly.'
    );
  }

  if (!existing) {
    const translations = Object.entries(values)
      .filter(([, v]) => v.trim().length > 0)
      .map(([language_iso, translation]) => ({ language_iso, translation }));
    if (translations.length === 0) {
      throw new LokaliseConfigError('Add at least one non-empty translation to create a new key.');
    }
    output.appendLine(`[save] creating key ${keyName}`);
    await client.createKey(keyName, translations);
    return;
  }

  const byLang = new Map((existing.translations ?? []).map((t) => [t.language_iso, t]));
  const skippedNewLang: string[] = [];
  for (const [lang, text] of Object.entries(values)) {
    const prev = byLang.get(lang);
    const next = text ?? '';
    if (prev && prev.translation !== next) {
      output.appendLine(`[save] update ${lang} translation_id=${prev.translation_id}`);
      await client.updateTranslation(prev.translation_id, next);
    } else if (!prev && next.trim().length > 0) {
      skippedNewLang.push(lang);
    }
  }
  if (skippedNewLang.length > 0) {
    void vscode.window.showInformationMessage(
      `Lokalise: no translation row yet for: ${skippedNewLang.join(', ')}. Add the language to this key in Lokalise, then save again.`
    );
  }
}

function getWebviewHtml(webview: vscode.Webview, scriptUri: vscode.Uri, keyName: string): string {
  const csp = [
    `default-src 'none'`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource}`,
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lokalise — ${escapeHtml(keyName)}</title>
  <style>
    body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 12px; }
    h1 { font-size: 1.1em; margin: 0 0 12px; font-weight: 600; }
    .meta { opacity: 0.85; font-size: 0.9em; margin-bottom: 16px; }
    label { display: block; font-weight: 600; margin: 12px 0 4px; }
    textarea { width: 100%; min-height: 56px; box-sizing: border-box; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #444); border-radius: 4px; padding: 6px 8px; }
    .actions { margin-top: 16px; display: flex; gap: 8px; align-items: center; }
    button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 6px 14px; border-radius: 4px; cursor: pointer; font-size: var(--vscode-font-size); }
    button:disabled { opacity: 0.5; cursor: default; }
    .status { font-size: 0.9em; min-height: 1.2em; }
    .err { color: var(--vscode-errorForeground); }
    .ok { color: var(--vscode-testing-iconPassed, #3fb950); }
  </style>
</head>
<body>
  <h1 id="title">Translations</h1>
  <div class="meta" id="meta"></div>
  <div id="fields"></div>
  <div class="actions">
    <button type="button" id="save">Save</button>
    <span class="status" id="status"></span>
  </div>
  <script src="${scriptUri}"></script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
