# Lokalise i18n (Cursor / VS Code)

Extension that resolves **i18next** `t('key')` string literals against the [Lokalise REST API](https://developers.lokalise.com/reference/lokalise-rest-api), shows a **markdown hover** with per-language values, and opens a **webview** to create or update translations.

## Setup

1. Open this folder in VS Code or Cursor.
2. Run `npm install` and `npm run compile` (or `npm run watch` while developing).
3. **F5** → “Run Extension” launches an Extension Development Host with this extension loaded.

### Configuration

| Setting | Description |
| -------- | ----------- |
| `lokalise.projectId` | Project ID from the Lokalise URL / project settings. |
| `lokalise.branch` | Optional. When set, key and translation requests use `projects/{id}:{branch}` (requires [branching](https://docs.lokalise.com/en/articles/3391861-project-branching) on the project). |
| `lokalise.defaultPlatforms` | Platforms for **new** keys (default `["web"]`). |
| `lokalise.cacheTtlMs` | In-memory cache TTL for key lookups (default `60000` ms; set `0` to disable). |

### API token

Run **“Lokalise: Set API Token”** from the Command Palette. The token is stored in [Secret Storage](https://code.visualstudio.com/api/references/vscode-api#SecretStorage), not in `settings.json`.

### OAuth / token scopes

Use a personal API token with at least:

- `read_keys` — hover and lookups  
- `read_languages` — webview language list  
- `write_keys` — creating missing keys  
- `write_translations` — updating existing translation rows  

If you see **401** or **403**, open **“Lokalise: Show Output”** and verify the token and project access.

### Branching

If your project uses Lokalise branching, set `lokalise.branch` to the branch name. List languages still uses the base project id (`/projects/{id}/languages`), as in the public API docs.

## Usage

- Hover a string inside `t('...')` or `t("...")` in **JavaScript, TypeScript, JSX, or TSX** (single-line literals only in v1).
- Use **Edit translations…** in the hover to open the editor panel, or run **“Lokalise: Edit Translations”** and enter a key name.

**Save** creates the key (with non-empty languages you filled) if it does not exist, or **PUT**s each changed translation for languages that already have a `translation_id`. Filling a project language that has **no row yet** for that key is not supported in this MVP—add that locale in Lokalise or extend the client.

## Limitations (MVP)

- Plural / ICU keys: hover warns; save may not match your expectations.
- Template literals and dynamic keys are not resolved.
- `t` is detected as the first argument pattern `t('...')` / `.t('...')` on one line.

## Packaging

```bash
npm install -g @vscode/vsce
vsce package
```

Install the generated `.vsix` via **Extensions: Install from VSIX…**.
