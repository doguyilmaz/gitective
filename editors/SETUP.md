# Local editor integrations

VS Code uses its own extension. The optional integrations below run the Gitective CLI on demand in local Git repositories. Only use them with projects you trust. The examples use a Unix shell.

## Platform packages

Download the archive for your operating system and processor from the [latest release](https://github.com/doguyilmaz/gitective/releases/latest). The standalone packages include the runtime and require only Git on the editor’s PATH.

On macOS, download with `curl` as shown for each editor. Browsers quarantine downloads, and macOS then blocks the helper because it is not notarized.

To build for the current machine instead, run these commands from the repository root with Bun and Python 3.

```sh
bun install --frozen-lockfile
bun run build:standalone
python3 scripts/package-editor.py cli
python3 scripts/package-editor.py neovim
python3 scripts/package-editor.py sublime
python3 scripts/package-editor.py zed
```

Each packaging command creates a ZIP and a SHA-256 checksum in `dist/`. The executable is in `bin/` inside the archive. JetBrains uses a separate Gradle build described below.

## CLI

For the standalone CLI, extract the archive and add its `bin` directory to your PATH. For a smaller script that uses an existing Node.js installation, run the following instead.

```sh
bun install --frozen-lockfile
bun run build:cli
node dist/gitective --help
```

For the Node.js build, copy `dist/gitective` to a trusted directory on your PATH. Check `gitective --version` and `git --version` from your editor.

```sh
gitective blame src/extension.ts 1 --format '${author} · ${ago} · ${message}'
gitective inspect src/extension.ts 1
gitective changes src/extension.ts 1 --json
gitective history src/extension.ts 1 --json
gitective history src/extension.ts
```

Lines start at 1. For a line query, `--stdin` reads the complete buffer in the file’s original encoding and line endings, up to 5 MiB, without saving it. File history uses the committed path history. Both history commands return up to 200 entries. Use `--` before a path that starts with a dash.

## Zed

Extract the archive and run `python3 install.py` inside the extracted `gitective` folder, or add its `bin` directory to your login shell’s PATH. See [installation options](zed/README.md). Open `zed: open tasks` and merge the entries from [tasks.json](zed/tasks.json) into your global tasks. The task tagged `git-command` adds **Inspect commit** to the Git Graph context menu and requires global installation. The four file tasks can also live in `.zed/tasks.json`. Select a saved file, run `task: spawn` and search for Gitective. Blame, commit details, line history and file history appear in the task terminal. Tasks leave buffers unsaved, so save edits that move lines before querying them.

## Neovim

Use Neovim 0.10.0 or later. On macOS and Linux, set `target` to `darwin-arm64`, `darwin-x64`, `linux-arm64` or `linux-x64`. The commands install the latest release.

```sh
target=darwin-arm64
latest=$(curl -fsSLo /dev/null -w '%{url_effective}' https://github.com/doguyilmaz/gitective/releases/latest)
version=${latest##*/v}
plugins="${XDG_DATA_HOME:-$HOME/.local/share}/nvim/site/pack/plugins/start"
curl -fsSLO "https://github.com/doguyilmaz/gitective/releases/download/v$version/gitective-neovim-$version-$target.zip"
mkdir -p "$plugins"
unzip -q "gitective-neovim-$version-$target.zip" -d "$plugins"
```

On Windows, extract the `windows-x64` archive under `<stdpath("data")>/site/pack/plugins/start/` so that the plugin is in `gitective.nvim/`. Restart Neovim. For lazy.nvim, point `dir` to the extracted folder instead.

```lua
{
  dir = vim.fn.stdpath("data") .. "/local/gitective.nvim",
  opts = { inline_format = "${author} · ${message}", highlight = "Comment", border = "rounded" },
  keys = { { "<leader>gh", "<cmd>GitectiveHistory<cr>", desc = "Line history" } },
}
```

For a source checkout, add the plugin directory to `init.lua` before plugins load.

```lua
vim.opt.runtimepath:append("/path/to/gitective/editors/neovim")
-- Optional overrides
vim.g.gitective_command = { "node", "/path/to/gitective/dist/gitective" }
vim.g.gitective_inline_format = "${author} · ${ago} · ${message}"
```

Run `:GitectiveInline` to annotate the current line until you move or edit. Use `:GitectiveBlame`, `:GitectiveInspect`, `:GitectiveHistory` or `:GitectiveFileHistory` for a scrollable popup. Close it with `q` or Escape. Line queries include unsaved text.

## Sublime Text

Use Sublime Text 4. On macOS, replace `arm64` with `x64` for an Intel processor.

```sh
curl -fsSLO https://github.com/doguyilmaz/gitective/releases/latest/download/Gitective-osx-arm64.sublime-package
unzip -q Gitective-osx-arm64.sublime-package -d "$HOME/Library/Application Support/Sublime Text/Packages"
```

On Linux and Windows, download the matching `.sublime-package` file, which is a ZIP archive. Choose **Preferences → Browse Packages** and extract it there. Keep the `Gitective` folder intact so the executable stays alongside the plugin. Run a Gitective command from the command palette or context menu. Blame and commit details use popups, history opens a read-only output panel, and the inline annotation clears on movement or edit.

In `Packages/User/Gitective.sublime-settings` set `inline_format` to a template or `command` to an explicit executable path. The plugin has no default key bindings.

## JetBrains

In an IDE based on IntelliJ Platform build 261 (2026.1) or later, search for **Gitective** in **Settings → Plugins → Marketplace** or [open its Marketplace page](https://plugins.jetbrains.com/plugin/37501-gitective). The IDE installs the package for your operating system and processor.

To build the plugin yourself, build the standalone executable first. Set `IDEA_HOME` to the IntelliJ Platform installation directory containing `lib` and `plugins` (the app's `Contents` directory on macOS). Use platform build 261 or later and set `JAVA_HOME` to a JDK 21 installation. Use Gradle 9.8.1. Without `IDEA_HOME`, Gradle downloads the pinned IntelliJ IDEA SDK.

```sh
gradle -p editors/jetbrains buildPlugin verifyPlugin
```

For a signed ZIP, set `GITECTIVE_CERTIFICATE_CHAIN` and `GITECTIVE_PRIVATE_KEY` to absolute paths to the PEM certificate chain and private key outside the checkout. Set `GITECTIVE_PRIVATE_KEY_PASSWORD` for an encrypted key. Run `gradle -p editors/jetbrains signPlugin verifyPluginSignature` and use the verified `-signed.zip`.

Choose **Settings → Plugins → Install Plugin from Disk** and select the ZIP in `editors/jetbrains/build/distributions/`. This ZIP contains the executable for the build machine. In a trusted local project, right-click in the editor and choose **Gitective**. Hover over an inline annotation for details. Move to another line to dismiss it. **Show Changes** opens the IDE diff viewer. Customize the annotation under **Settings → Tools → Gitective**.

For a development JAR using an external CLI, the build below uses the IDE’s Kotlin compiler unless `KOTLINC` points to another compiler.

```sh
bun editors/jetbrains/build.mjs
```

Choose **Settings → Plugins → Install Plugin from Disk** and select `dist/gitective-jetbrains.jar`. The IDE process needs the CLI on its `PATH`. In a trusted project, right-click a local file in the editor and select **Gitective**. Line queries include unsaved text.

## Tests

From the source root, build both CLI variants before running these tests. The JetBrains test also needs the built JAR or ZIP and SDK variables above.

```sh
bun test test/cli.test.ts
GITECTIVE_TEST_CLI="$PWD/dist/bin/gitective" bun test test/cli.test.ts
nvim --headless -u NONE -l editors/neovim/test.lua
bun editors/jetbrains/test.mjs
```

To test a Gradle ZIP, add `--distribution` to the JetBrains test command. On macOS with the Android Studio SDK and its bundled JDK, add `--ui` to the last command to test visible popups in an isolated IntelliJ test window. The test opens a temporary repository and discards the test profile when it finishes.
