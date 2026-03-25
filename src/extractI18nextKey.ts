import * as vscode from 'vscode';

export interface ExtractedKey {
  key: string;
  range: vscode.Range;
}

function isWordChar(ch: string): boolean {
  return /[a-zA-Z0-9_]/.test(ch);
}

/**
 * If `column` lies inside a single-line single- or double-quoted string (including on the closing quote),
 * returns the opening-quote index, closing-quote index, and raw inner value (with escapes left as-is except we strip for display).
 */
function stringLiteralContainingColumn(
  line: string,
  column: number
): { start: number; end: number; value: string } | undefined {
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c !== '"' && c !== "'") {
      i++;
      continue;
    }
    const quote = c;
    const open = i;
    i++;
    let escaped = false;
    let value = '';
    while (i < line.length) {
      const ch = line[i];
      if (escaped) {
        value += ch;
        escaped = false;
        i++;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        i++;
        continue;
      }
      if (ch === quote) {
        const close = i;
        if (column >= open && column <= close) {
          return { start: open, end: close, value };
        }
        i++;
        break;
      }
      value += ch;
      i++;
    }
  }
  return undefined;
}

/**
 * After the opening quote at `openIdx`, checks that this string is the first argument of a `t(` call.
 */
function isI18nextTFirstArg(line: string, openIdx: number): boolean {
  let i = openIdx - 1;
  while (i >= 0 && /\s/.test(line[i]!)) {
    i--;
  }
  if (i < 0 || line[i] !== '(') {
    return false;
  }
  i--;
  while (i >= 0 && /\s/.test(line[i]!)) {
    i--;
  }
  if (i < 0 || line[i] !== 't') {
    return false;
  }
  if (i > 0 && isWordChar(line[i - 1]!)) {
    return false;
  }
  return true;
}

export function extractI18nextKeyAtPosition(
  document: vscode.TextDocument,
  position: vscode.Position
): ExtractedKey | undefined {
  if (!isSupportedLanguage(document.languageId)) {
    return undefined;
  }
  const line = document.lineAt(position.line).text;
  const ch = position.character;
  const lit = stringLiteralContainingColumn(line, ch);
  if (!lit) {
    return undefined;
  }
  if (!isI18nextTFirstArg(line, lit.start)) {
    return undefined;
  }
  const startPos = new vscode.Position(position.line, lit.start);
  const endPos = new vscode.Position(position.line, lit.end + 1);
  return {
    key: lit.value,
    range: new vscode.Range(startPos, endPos),
  };
}

export function isSupportedLanguage(languageId: string): boolean {
  return (
    languageId === 'javascript' ||
    languageId === 'typescript' ||
    languageId === 'javascriptreact' ||
    languageId === 'typescriptreact'
  );
}
