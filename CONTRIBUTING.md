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

## Website

Run `bun run build:website` and open `dist/website/index.html`. The static site uses the
extension manifest for links and shares the logo and social preview with the repository.
Deploy only `dist/website` as static assets, including `_headers` for the site’s security policy.
Run `bun run test:website` with Chrome installed to verify switching views and editors.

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
- No telemetry. Git queries stay local. VS Code avatars respect `gitective.hover.avatars`. Neovim downloads a CLI only on an explicit install.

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

## Distribution

Run `python3 -B scripts/marketplace.py` to prepare the proposed GitHub metadata, JetBrains listing fields and Package Control entry in `dist/listings`. The Package Control entry uses GitHub release assets and belongs in the channel’s `repository/g.json`. The first JetBrains upload is manual. Set `GITECTIVE_VENDOR_NAME` locally and as a repository variable for the public display name. Without it, builds use the publisher ID. The JetBrains plugin ID and vendor URL use the existing publisher namespace.

To release a version, set it in `package.json`, add a section with the same heading to `CHANGELOG.md`, commit both and push a tag:

```sh
git tag v1.2.3
git push origin main v1.2.3
```

The tag starts **Release**. It builds and tests the packages on five systems and runs Plugin Verifier on every JetBrains package. It creates the GitHub release last, with all files, their checksums and that changelog section. If a step fails, nothing is published. Pushes to `main` and pull requests only run checks. To rehearse a release, start **Release** manually on a branch. It builds and checks everything and publishes nothing.

After the GitHub release, **Publish to stores** starts with the `all` channel and uploads to VS Code, Open VSX and JetBrains. It first checks the release files against the SHA-256 digest of `SHA256SUMS`. When a store fails, choose **Re-run failed jobs** in that run. To publish one channel by hand, start the workflow on the tag with the digest from the summary of the **Release** run. The default `verify` action uploads nothing. Restrict the `github-release` and channel environments to `v*` tags. Adding required reviewers to them pauses each release until someone approves it.

- Configure each registry’s trusted publisher for `publish.yml` and the matching `vscode` or `open-vsx` environment. Only this job requests an OIDC token.
- The `jetbrains` environment uses `JETBRAINS_TOKEN` and uploads one package per platform. To check a package locally, pass its absolute path to `gradle -p editors/jetbrains -PverifyArchive="$zip" verifyPlugin`. Python checks the declared OS and CPU against the filename and executable. Plugin Verifier checks the remaining dependencies and IDE compatibility, even on a different host platform.
- The `neovim` channel runs only by hand. Its environment uses `NEOVIM_TOKEN` with write access only to the dedicated `gitective.nvim` repository. Initialize its `main` branch before syncing. The generated checkout includes the CLI digests for that tag.
