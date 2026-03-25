# Build and Use the Lokalise Extension

This guide explains how to build, run, configure, and use the extension locally.

## Prerequisites

- Node.js 18+ (Node 20 recommended)
- Cursor or VS Code
- A Lokalise personal API token with scopes:
  - `read_keys`
  - `read_languages`
  - `write_keys`
  - `write_translations`

## Build from source

From the extension root:

```bash
npm install
npm run compile
```

For active development, run:

```bash
npm run watch
```

## Run the extension in development

1. Open this folder in Cursor/VS Code.
2. Press `F5` (Run Extension).
3. A new Extension Development Host window opens with the extension loaded.

## Configure the extension

In the Extension Development Host window, set these settings:

- `lokalise.projectId` (required): your Lokalise project id.
- `lokalise.branch` (optional): branch name if your project has branching enabled.
- `lokalise.defaultPlatforms` (optional): defaults to `["web"]`.
- `lokalise.cacheTtlMs` (optional): cache TTL in ms; `0` disables cache.

Then run:

- `Lokalise: Set API Token`

The token is stored in VS Code Secret Storage (not in `settings.json`).

## How to use it

1. Open a `.js`, `.ts`, `.jsx`, or `.tsx` file.
2. Place the cursor on or inside a key string in:
   - `t('my.key')`
   - `t("my.key")`
3. Hover the key to see Lokalise status and current translations.
4. Click `Edit translations…` in the hover (or run `Lokalise: Edit Translations`).
5. Edit language values in the panel and click `Save`.

Save behavior:

- If the key does not exist, the extension creates it with non-empty language values.
- If the key exists, the extension updates changed translations that already have a translation row.

## Troubleshooting

- Run `Lokalise: Show Output` to inspect logs.
- `401/403` usually means token/scopes/access issue.
- If `lokalise.branch` is set on a project without branching enabled, API calls can fail.

## Optional: package as VSIX

```bash
npm install -g @vscode/vsce
vsce package
```

Install from VSIX via Extensions panel in Cursor/VS Code.
