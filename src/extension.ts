import * as vscode from 'vscode';
import { openEditTranslationsPanel } from './editTranslationsPanel';
import { createLokaliseHoverProvider } from './hoverProvider';
import { LokaliseClient } from './lokaliseClient';

const SECRET_KEY = 'lokalise.apiToken';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Lokalise');
  context.subscriptions.push(output);

  const client = new LokaliseClient({
    getToken: () => context.secrets.get(SECRET_KEY),
    getWorkspaceConfig: () => vscode.workspace.getConfiguration('lokalise'),
  });

  context.subscriptions.push(
    vscode.commands.registerCommand('lokalise.showOutput', () => {
      output.show(true);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lokalise.setApiToken', async () => {
      const token = await vscode.window.showInputBox({
        prompt: 'Lokalise API token (stored in Secret Storage, not settings.json)',
        password: true,
        ignoreFocusOut: true,
        validateInput: (v) => (v?.trim() ? undefined : 'Token cannot be empty'),
      });
      if (!token?.trim()) {
        return;
      }
      await context.secrets.store(SECRET_KEY, token.trim());
      void vscode.window.showInformationMessage('Lokalise API token saved.');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lokalise.editTranslations', async (arg?: string) => {
      let keyName = typeof arg === 'string' ? arg : undefined;
      if (!keyName?.trim()) {
        keyName = await vscode.window.showInputBox({
          prompt: 'Translation key name (e.g. common.save)',
          ignoreFocusOut: true,
        });
      }
      if (!keyName?.trim()) {
        return;
      }
      await openEditTranslationsPanel(context, client, output, keyName.trim());
    })
  );

  const selector: vscode.DocumentSelector = [
    { language: 'javascript' },
    { language: 'typescript' },
    { language: 'javascriptreact' },
    { language: 'typescriptreact' },
  ];
  context.subscriptions.push(
    vscode.languages.registerHoverProvider(selector, createLokaliseHoverProvider(client, output))
  );

  output.appendLine('Lokalise extension activated.');
}

export function deactivate(): void {}
