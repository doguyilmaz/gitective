<p align="center">
  <a href="https://gitective.doguyilmaz.com"><img src="media/icon.png" width="96" alt="Gitective"></a>
</p>

<h1 align="center">Gitective</h1>

<p align="center"><strong>Who changed this line?</strong><br>
Find the commit, inspect the diff and follow the line across file renames.</p>

<p align="center">
  <a href="https://gitective.doguyilmaz.com">Website</a> ·
  <a href="https://gitective.doguyilmaz.com#install">Choose your editor</a> ·
  <a href="#customize-vs-code">VS Code settings</a> ·
  <a href="#privacy">Privacy</a>
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=doguyilmaz.gitective"><img alt="VS Code Marketplace" src="https://badgen.net/vs-marketplace/v/doguyilmaz.gitective?label=Marketplace&color=1b191f"></a>
  <a href="https://open-vsx.org/extension/doguyilmaz/gitective"><img alt="Open VSX" src="https://img.shields.io/open-vsx/v/doguyilmaz/gitective?label=Open%20VSX&color=1b191f"></a>
  <a href="https://plugins.jetbrains.com/plugin/37501-gitective"><img alt="JetBrains Marketplace" src="https://img.shields.io/badge/JetBrains-2026.1%2B-1b191f"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-ff9a27"></a>
</p>

Use the published extension in VS Code or an editor with access to [Open VSX](https://open-vsx.org/extension/doguyilmaz/gitective). JetBrains IDEs have their own plugin on the [JetBrains Marketplace](https://plugins.jetbrains.com/plugin/37501-gitective). For Neovim, Sublime Text and Zed, see [local integrations](#other-editors).

## Start in VS Code

Search for **Gitective** in Extensions or [install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=doguyilmaz.gitective). Open a tracked file in a trusted Git repository and place the cursor on a line.

![Example showing the author of a timeout change, its hover card and a diff from 2000 to 5000 milliseconds](media/demo.gif)

Hover over the annotation to see the original change. Choose **Changes** to open the side-by-side diff. Use the arrows in the title bar to follow the file through earlier revisions, including renames.

- Press **Alt+Shift+H** for the history of the selected line. Both sides of a revision diff support blame.
- Press **Alt+Shift+B** or click the status bar to inspect the commit, browse its changed files or compare a revision with the working tree.
- Run **Gitective: Search Commits** from the Command Palette to find a commit. Copy its SHA or open its link on GitHub, GitLab or Bitbucket.
- Unsaved edits appear as uncommitted. “You” means the commit email matches the Git identity for this repository.

## Customize VS Code

For a compact view, add these settings to `settings.json`. Changes apply immediately.

```json
{
  "gitective.inline.format": "${author} · ${agoOrDate}",
  "gitective.hover.format": "${sha} · ${author}\n${message}",
  "gitective.hover.showBody": false,
  "gitective.statusBar.format": "$(git-commit) ${sha}",
  "gitective.statusBar.tooltipFormat": "${author} · ${date}\n${message}",
  "gitective.commitMenu.format": "${sha} — ${message}"
}
```

An empty hover template restores the built-in heading with the author profile link.
The status bar tooltip inherits the editor template unless you set its own. Use Enter in the
Settings editor or `\n` in JSON for line breaks. Both cards keep their signature badges and actions. Menu titles use the
commit author's name. The cards and inline text use “You” for the configured Git identity.

<details>
<summary>All VS Code settings and template fields</summary>

| Setting                             | Default                           | Description                                                                  |
| ----------------------------------- | --------------------------------- | ---------------------------------------------------------------------------- |
| `gitective.inline.enabled`          | `true`                            | Inline blame for the current line                                            |
| `gitective.inline.format`           | `${author}, ${ago} • ${message}`  | Inline template                                                              |
| `gitective.inline.ageTint`          | `true`                            | Tint the annotation by commit age (`gitective.inlineBlame.age1…age5` colors) |
| `gitective.hover.enabled`           | `true`                            | Blame hover card                                                             |
| `gitective.hover.format`            | empty                             | Replace the rich heading and subject with a plain text template              |
| `gitective.hover.showBody`          | `true`                            | Show the commit body in both cards                                           |
| `gitective.hover.trigger`           | `annotation`                      | Card over the inline annotation only, or `line` for any line                 |
| `gitective.hover.avatars`           | `true`                            | Author avatars (GitHub or Gravatar with cached images and initials offline)  |
| `gitective.hover.showChanges`       | `true`                            | The blamed line's own diff line in the hover                                 |
| `gitective.statusBar.enabled`       | `true`                            | Status bar blame (click opens the commit menu)                               |
| `gitective.statusBar.format`        | `$(git-commit) ${author}, ${ago}` | Status bar template (codicons allowed)                                       |
| `gitective.statusBar.tooltipFormat` | empty                             | Override the editor hover template in the status bar tooltip                 |
| `gitective.commitMenu.format`       | `Commit ${sha} · ${message}`      | Commit menu title                                                            |
| `gitective.dateFormat`              | `medium`                          | Absolute date style for `${date}`, `${agoOrDate}`, hover                     |
| `gitective.message.maxLength`       | `60`                              | Message truncation for inline and status bar                                 |
| `gitective.blame.ignoreWhitespace`  | `false`                           | `git blame -w`: reformatting commits stop claiming lines                     |
| `gitective.blame.ignoreRevsFile`    | `true`                            | Honor `.git-blame-ignore-revs` at the repo root                              |

Templates support `${author}` `${authorEmail}` `${ago}` `${agoOrDate}` `${date}` `${message}` `${sha}`.
`${agoOrDate}` is relative under 30 days and an absolute date after.

</details>

<details>
<summary>Keyboard shortcuts and commands</summary>

| Key                                                         | Does                             | When                                       |
| ----------------------------------------------------------- | -------------------------------- | ------------------------------------------ |
| <kbd>alt</kbd>+<kbd>shift</kbd>+<kbd>b</kbd>                | Commit menu for the current line | editor focused                             |
| <kbd>alt</kbd>+<kbd>shift</kbd>+<kbd>h</kbd>                | Line history                     | editor focused                             |
| <kbd>alt</kbd>+<kbd>shift</kbd>+<kbd>,</kbd> / <kbd>.</kbd> | Older / newer revision           | a Gitective revision or diff tab is active |

`Gitective:` Commit Menu for Current Line · Inspect Commit · Changes with Previous Revision · Changes
with Working Tree · Open File at Revision · File History · Line History · Search Commits · Open Commit
on Remote · Copy Commit Link · Copy Commit SHA · Copy Commit Message · Older / Newer Revision · Toggle
Inline Blame.

</details>

## Other editors

If your editor uses Open VSX, search its extension gallery for **Gitective**. Availability depends on the editor’s registry and policies.

The integrations below are experimental. In JetBrains IDEs 2026.1 or later, search for **Gitective** in **Settings → Plugins** or [install from the Marketplace](https://plugins.jetbrains.com/plugin/37501-gitective). For the others, follow the [setup guide](editors/SETUP.md) to install a package for your operating system and processor. Each includes a local helper and runs queries on demand. Git must be on your PATH.

| Editor                                    | How to use it                                                           | Unsaved text             |
| ----------------------------------------- | ----------------------------------------------------------------------- | ------------------------ |
| [Neovim](editors/neovim/README.md)        | `:GitectiveInline` or a scrollable popup                                | Included in line queries |
| [JetBrains](editors/jetbrains/README.md)  | **Gitective** in the editor context menu, inline blame and native diffs | Included in line queries |
| [Sublime Text](editors/sublime/README.md) | **Gitective** in the command palette or context menu                    | Included in line queries |
| [Zed](editors/zed/README.md)              | Run `task: spawn` or inspect a Git Graph commit                         | Uses the saved file      |

## Privacy

Git runs locally. Gitective collects no telemetry. In VS Code, with avatars enabled, moving the cursor can
trigger an avatar request for the status bar tooltip before you hover. Gitective may look up
the repository and commit on GitHub using an existing VS Code session. GitHub noreply addresses
use the account ID or login. Gravatar receives a SHA-256 hash of the normalized email address.
Images are cached locally for a week. Set `gitective.hover.avatars` to `false` to disable avatar
requests in both cards. A user-level opt-out also applies when a workspace enables avatars.

## VS Code requirements

- VS Code 1.85.0 or later and `git` on your PATH. Saved files over 5 MiB and unsaved buffers over 5 MiB in UTF-8 are skipped.
- Untrusted and virtual workspaces are not supported (Gitective runs git in your workspace).

## Contributing

`bun install`, then `F5` for an Extension Development Host. Run `bun run check && bun run lint &&
bun run test && bun run test:vsc` before a PR. Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
