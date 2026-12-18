# Gitective for Neovim

See who changed a line and follow it across renames. Run `:GitectiveInline` for a temporary annotation, `:GitectiveBlame` for a popup or `:GitectiveHistory` for its history. Press `q` or Escape to close a popup. Line queries include unsaved edits.

Requires Neovim 0.10.0 or later and Git. With the plugin-manager distribution, run `:GitectiveInstall` after installation and updates. It downloads the matching CLI over HTTPS, verifies the SHA-256 checksum and installs it under Neovim’s data directory. This requires curl, plus unzip and shasum or sha256sum on Unix, or tar and certutil on Windows. Offline installations can use the bundled archive instead.

```lua
require("gitective").setup({
  inline_format = "${author} · ${ago} · ${message}",
  border = "rounded",
  highlight = "Comment",
})
```

Use `:GitectiveInspect` for commit details and `:GitectiveFileHistory` for the entire file. See `:help gitective` for options. No default key bindings or background queries.
