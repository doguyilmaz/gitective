# Contributing to Gitective

Gitective is small on purpose. The bar for a change is "does this help someone understand who
changed a line and why, without getting in their way?" Sidebars, graphs, and anything that needs
an account are out of scope.

## Setup

Use Node.js 24.24.0 and Bun 1.4.5. Set `VSCODE_VERSION=1.85.0` to test the minimum supported host.

```sh
bun install
bun run watch      # rebuild on save
```

Press `F5` in VS Code to launch an Extension Development Host, then `Cmd+R` in that window after
each change.

## Layout

- `media/icon.svg` is the shared logo. JetBrains packages it at 40 × 40. Export the full viewBox
  as a transparent 256 × 256 `media/icon.png` for VS Code and the README.
- `.github/social-preview.png` is the 1280 × 640 repository card. GitHub uses the image uploaded
  under Settings → Social preview, so changing the file alone does not update shared links.
- `src/core/` — pure logic, no `vscode` import, every module has a bun test.
- `src/git/` — the only place git is spawned (`execFile`, argument arrays, never a shell).
- `src/cli/` and `editors/` — [optional editor integrations](editors/SETUP.md) using the shared Git code.
- `src/hover/` — hover data, avatar selection and Markdown rendering.
- `src/providers/` — decorations, hovers, status bar, revision and commit documents.
- `src/commands/` — QuickPicks and command handlers; `commitMenu.ts` is the hub.

## Rules of the road

- Every git invocation passes an argument array and validates shas and paths first.
- Hover markdown escapes all commit-derived text; command links only use the whitelist.
- Add a setting only if you can name who turns it off.
- No telemetry. Network only for avatars, and `gitective.hover.avatars` turns that off.

## Checks

```sh
bun run check      # tsc
bun run lint       # eslint
bun run test       # unit (bun)
bun run test:vsc   # real VS Code host
bun run package    # vsix
```

All five must pass before a PR. For changes to the shared Git code, also run `bun run build:cli` and the
[editor checks](editors/SETUP.md). Commit messages are one line.
