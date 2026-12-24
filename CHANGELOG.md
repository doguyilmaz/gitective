# Changelog

## 1.1.2

- Show the full commit message in the JetBrains hover card. The last lines were cut off.

## 1.1.1

- Let reverts and detached checkouts finish however long hooks or commit signing take.
- Keep blame visible when `blame.ignoreRevsFile` in the Git configuration names a missing file.
- Keep signature text out of commit details and copied messages when `log.showSignature` is on.
- Refresh the extension icon. The existing VS Code settings and shortcuts keep their defaults.
- Add local builds of standalone platform packages for Neovim, JetBrains, Sublime Text and Zed tasks. These experimental integrations are separate from the VS Code extension.
- Show changes in the JetBrains diff viewer and inspect commits from the Zed Git Graph menu.
- Preserve first-line blame for UTF-8 files with a byte order mark. Use the editor’s encoding for unsaved text when supported.
- Report missing Git separately from missing repositories. Keep existing Zed task files intact during installation.
- Resolve historical paths in line history and avoid skipping revisions when HEAD changed another file.
- Reuse HEAD blame and pause retries for 30 seconds after a timeout.
- Customize the editor hover, status bar tooltip and commit menu title. Hide the commit body in both cards.
- Read blame in ranges, cancel outdated requests and reuse parsed diffs and avatars.
- Follow renames in both directions in revision tabs and keep working comparisons on the current path.
- Track the original line through edits.
- Use SHA-256 for Gravatar, remove raw email lookups and show unknown signature trust with a neutral badge.

## 1.0.1

- Marketplace listing refreshed: new README and keywords. No functional changes.

## 1.0.0

First release of Gitective: git blame, investigated.

- Inline blame on the current line, tinted by commit age; unsaved edits read as uncommitted at once.
- Hover card: avatar (GitHub via the repo's origin, then Gravatar, cached; initials offline), author
  linked to their GitHub profile, signature shield (green verified, muted unverifiable, red bad), dates,
  full commit message, compact action row, the blamed line's own diff line in a copyable block, and a
  `Changes a ↔ b` footer.
- Commit menu (`alt+shift+b`, status bar click, `⋯` in the hover): changes in this file, vs the working
  tree, all changed files, inspect commit; open or copy the commit link on GitHub, GitLab or Bitbucket;
  file and line history; copy SHA or message; create branch, create tag, revert, checkout detached.
- Real VS Code diffs, parent ↔ commit, with both panes blameable and ←/→ revision navigation
  (`alt+shift+,` / `alt+shift+.`); snapshot tabs named `file @ sha` with syntax highlighting kept.
- Inspect commit: read-only text document with header, message, stat and patch, plus side-by-side lenses.
- Commit search (message, `@author`, SHA), file history, line history (`alt+shift+h`).
- Blame inside VS Code's own Git diffs; `blame.ignoreWhitespace` and `.git-blame-ignore-revs` support.
- Status bar blame at the left edge of the right-hand items; its hover is the full card with a colored
  files/insertions/deletions line and a settings link. One-time offer to turn off VS Code's built-in
  blame item to avoid duplicates.
- Zero runtime dependencies, no telemetry; the only network use is avatars, off with
  `gitective.hover.avatars: false`.
