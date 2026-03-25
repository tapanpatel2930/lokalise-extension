import * as vscode from 'vscode';
import { extractI18nextKeyAtPosition, isSupportedLanguage } from './extractI18nextKey';
import { keyNameToString, LokaliseClient, LokaliseConfigError, LokaliseApiError } from './lokaliseClient';

export function createLokaliseHoverProvider(
  client: LokaliseClient,
  output: vscode.OutputChannel
): vscode.HoverProvider {
  return {
    async provideHover(document, position) {
      if (!isSupportedLanguage(document.languageId)) {
        return undefined;
      }
      const extracted = extractI18nextKeyAtPosition(document, position);
      if (!extracted) {
        return undefined;
      }
      const keyName = extracted.key;
      if (!keyName) {
        return undefined;
      }

      let md: vscode.MarkdownString;
      try {
        const lokaliseKey = await client.findKeyByName(keyName);
        const exists = !!lokaliseKey;
        const lines: string[] = [];
        lines.push(`### Lokalise: \`${escapeMd(keyName)}\``);
        lines.push('');
        lines.push(exists ? '**Status:** exists' : '**Status:** _missing_');
        lines.push('');

        if (exists && lokaliseKey) {
          if (lokaliseKey.is_plural) {
            lines.push('_Plural keys are not fully supported in this editor yet._');
            lines.push('');
          }
          const rows = (lokaliseKey.translations ?? [])
            .map((t) => ({
              lang: t.language_iso,
              text: truncate(t.translation ?? '', 80),
            }))
            .sort((a, b) => a.lang.localeCompare(b.lang));
          if (rows.length) {
            lines.push('| Lang | Value |');
            lines.push('| --- | --- |');
            for (const r of rows) {
              lines.push(`| ${escapeMd(r.lang)} | ${escapeMd(r.text)} |`);
            }
          } else {
            lines.push('_No translations returned._');
          }
        } else {
          lines.push('_Key not found in this project (or branch)._');
        }

        lines.push('');
        const cmdArg = encodeURIComponent(JSON.stringify([keyName]));
        const editLink = `[Edit translations…](command:lokalise.editTranslations?${cmdArg})`;
        md = new vscode.MarkdownString(lines.join('\n') + '\n\n' + editLink);
        md.isTrusted = true;
      } catch (e) {
        const msg = formatError(e);
        output.appendLine(`[hover] ${keyName}: ${msg}`);
        md = new vscode.MarkdownString(
          `### Lokalise: \`${escapeMd(keyName)}\`\n\n_${escapeMd(msg)}_`
        );
        md.isTrusted = true;
      }

      return new vscode.Hover(md, extracted.range);
    },
  };
}

function escapeMd(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function truncate(s: string, max: number): string {
  if (s.length <= max) {
    return s;
  }
  return `${s.slice(0, max - 1)}…`;
}

function formatError(e: unknown): string {
  if (e instanceof LokaliseConfigError) {
    return e.message;
  }
  if (e instanceof LokaliseApiError) {
    if (e.status === 401 || e.status === 403) {
      return `${e.message} (HTTP ${e.status}). Check token scopes: read_keys, read_languages, write_keys, write_translations.`;
    }
    return `${e.message} (HTTP ${e.status})`;
  }
  if (e instanceof Error) {
    return e.message;
  }
  return String(e);
}
