# Local editor integrations

These optional integrations run the Gitective CLI on demand. VS Code uses its own extension and needs no additional setup. The examples below use a Unix shell.

## CLI

Install Git and a supported Node.js release. To build from source, run these commands at the repository root with Bun.

```sh
bun install --frozen-lockfile
bun run build:cli
node dist/gitective --help
```

If you already have the built files, skip the build. Copy `dist/gitective` to a trusted directory on your editor's `PATH` with executable permissions. Check that `gitective --version`, `node --version` and `git --version` work in the editor's environment.

```sh
gitective blame src/extension.ts 1 --format '${author} · ${ago} · ${message}'
gitective inspect src/extension.ts 1
gitective history src/extension.ts 1 --json
gitective history src/extension.ts
```

Lines start at 1. For a line query, `--stdin` reads the complete UTF-8 buffer, up to 5 MiB, without saving it. File history uses the committed path history. Both history commands return up to 200 entries. Use `--` before a path that starts with a dash.

## Zed

Merge the entries in [tasks.json](zed/tasks.json) into your project's `.zed/tasks.json` or open your global tasks with `zed: open tasks`. Select a saved file, run `task: spawn` and search for Gitective. Blame, commit details, line history and file history appear in the task terminal. Tasks leave buffers unsaved, so save edits that move lines before querying them.

## Neovim

Add the plugin directory to `init.lua` before plugins load. Neovim 0.10.0 or later is required.

```lua
vim.opt.runtimepath:append("/path/to/gitective/editors/neovim")
-- Optional overrides
vim.g.gitective_command = { "node", "/path/to/gitective/dist/gitective" }
vim.g.gitective_inline_format = "${author} · ${ago} · ${message}"
```

Run `:GitectiveInline` to annotate the current line until you move or edit. Use `:GitectiveBlame`, `:GitectiveInspect`, `:GitectiveHistory` or `:GitectiveFileHistory` for a scrollable popup. Close it with `q` or Escape. Line queries include unsaved text.

## JetBrains

For a source build, set `IDEA_HOME` to the IntelliJ Platform installation directory containing `lib` and `plugins` (the app's `Contents` directory on macOS). Use platform build 261 or later and set `JAVA_HOME` to a JDK 21 installation. The build uses the IDE's Kotlin compiler unless `KOTLINC` points to another compiler.

```sh
bun editors/jetbrains/build.mjs
```

Choose **Settings → Plugins → Install Plugin from Disk** and select `dist/gitective-jetbrains.jar`. The IDE process needs the CLI on its `PATH`. In a trusted project, right-click a local file in the editor and select **Gitective**. Line queries include unsaved text and display the result in a popup.

## Tests

From the source root, build the CLI before running editor tests. The JetBrains test also needs the built JAR and SDK variables above.

```sh
bun test test/cli.test.ts
nvim --headless -u NONE -l editors/neovim/test.lua
bun editors/jetbrains/test.mjs
```

On macOS with the Android Studio SDK and its bundled JDK, add `--ui` to the last command to test visible popups in an isolated IntelliJ test window. The test opens a temporary repository and discards the test profile when it finishes.
