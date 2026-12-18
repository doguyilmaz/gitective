const assert = require("node:assert");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vscode = require("vscode");

const manifest = require("../package.json");
const extensionId = `${manifest.publisher}.${manifest.name}`;
const fixtures = [];

function makeRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gitective-e2e-")));
  fixtures.push(dir);
  const git = (...args) =>
    cp
      .execFileSync("git", args, {
        cwd: dir,
        // Git for Windows recognizes /dev/null but rejects Node's device path.
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
      })
      .toString()
      .trim();
  git("init", "-qb", "main");
  git("config", "user.name", "Test Author");
  git("config", "user.email", "test@example.com");
  return { dir, git };
}

const COMMANDS = [
  "gitective.toggleInline",
  "gitective.commitMenu",
  "gitective.inspectCommit",
  "gitective.compareWithPrevious",
  "gitective.compareWithWorking",
  "gitective.openAtRevision",
  "gitective.fileHistory",
  "gitective.lineHistory",
  "gitective.searchCommits",
  "gitective.openOnRemote",
  "gitective.copyRemoteLink",
  "gitective.copySha",
  "gitective.copyMessage",
  "gitective.olderRevision",
  "gitective.newerRevision",
  "gitective.openChangeInCommit",
];

suite("gitective", () => {
  const config = () => vscode.workspace.getConfiguration("gitective");
  const set = (key, value) => config().update(key, value, vscode.ConfigurationTarget.Global);
  suiteSetup(() => set("hover.avatars", false));
  suiteTeardown(async () => {
    try {
      // Stop editor refreshes before restoring settings and deleting their repositories.
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      await set("hover.avatars", undefined);
    } finally {
      for (const dir of fixtures) {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  });

  test("activates and registers every command", async () => {
    const extension = vscode.extensions.getExtension(extensionId);
    assert.ok(extension, "extension not found by id");
    await extension.activate();
    const commands = await vscode.commands.getCommands(true);
    for (const id of COMMANDS) {
      assert.ok(commands.includes(id), `missing command ${id}`);
    }
  });

  test("loads the extension icon from the manifest", () => {
    const extension = vscode.extensions.getExtension(extensionId);
    const png = fs.readFileSync(path.join(extension.extensionPath, extension.packageJSON.icon));
    assert.strictEqual(png.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.strictEqual(png.readUInt32BE(16), 256);
    assert.strictEqual(png.readUInt32BE(20), 256);
  });

  test("keeps existing settings and templates compatible on upgrade", () => {
    const properties =
      vscode.extensions.getExtension(extensionId).packageJSON.contributes.configuration.properties;
    const defaults = {
      "inline.enabled": true,
      "inline.format": "${author}, ${ago} • ${message}",
      "inline.ageTint": true,
      "hover.enabled": true,
      "hover.trigger": "annotation",
      "hover.avatars": true,
      "hover.showChanges": true,
      "statusBar.enabled": true,
      "statusBar.format": "$(git-commit) ${author}, ${ago}",
      dateFormat: "medium",
      "message.maxLength": 60,
      "blame.ignoreWhitespace": false,
      "blame.ignoreRevsFile": true,
    };
    for (const [key, value] of Object.entries(defaults)) {
      assert.strictEqual(properties["gitective." + key].default, value, key);
    }
  });

  test("contributes configuration defaults", () => {
    const config = vscode.workspace.getConfiguration("gitective");
    assert.strictEqual(config.get("inline.enabled"), true);
    assert.strictEqual(config.get("inline.format"), "${author}, ${ago} • ${message}");
    assert.strictEqual(config.get("statusBar.enabled"), true);
    const properties =
      vscode.extensions.getExtension(extensionId).packageJSON.contributes.configuration.properties;
    for (const key of ["gitective.hover.format", "gitective.statusBar.tooltipFormat"]) {
      assert.strictEqual(properties[key].editPresentation, "multilineText");
    }
    assert.strictEqual(config.get("hover.format"), "");
    assert.strictEqual(config.get("hover.showBody"), true);
    assert.strictEqual(config.get("statusBar.tooltipFormat"), "");
    assert.strictEqual(config.get("commitMenu.format"), "Commit ${sha} · ${message}");
    assert.strictEqual(config.get("message.maxLength"), 60);
  });

  test("copySha puts the current line's commit on the clipboard", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "a.ts");
    fs.writeFileSync(file, "const a = 1;\n");
    git("add", ".");
    git("commit", "-qm", "first");
    const sha = git("rev-parse", "HEAD");

    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    const previous = await vscode.env.clipboard.readText();
    try {
      await vscode.commands.executeCommand("gitective.copySha");
      // The host can acknowledge a write before the system clipboard reflects it.
      // Only wait for the old value. Never repeat the command or overwrite a newer copy.
      const deadline = Date.now() + 1000;
      let copied = await vscode.env.clipboard.readText();
      while (copied !== sha && copied === previous && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        copied = await vscode.env.clipboard.readText();
      }
      assert.ok(
        copied === sha,
        `Expected the selected commit (active editor: ${vscode.window.activeTextEditor === editor}, unchanged: ${previous === copied}, empty: ${!copied}, commit format: ${/^[a-f0-9]{40}$/.test(copied)})`,
      );
    } finally {
      if ((await vscode.env.clipboard.readText()) === sha) {
        await vscode.env.clipboard.writeText(previous);
      }
    }
  });

  test("compareWithPrevious opens a gitective-backed diff with correct contents", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "b.ts");
    fs.writeFileSync(file, "line one\n");
    git("add", ".");
    git("commit", "-qm", "first");
    fs.writeFileSync(file, "line one CHANGED\n");
    git("add", ".");
    git("commit", "-qm", "second");
    const sha2 = git("rev-parse", "HEAD");

    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("gitective.compareWithPrevious");

    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab.input instanceof vscode.TabInputTextDiff, "expected a diff tab");
    assert.strictEqual(tab.input.modified.scheme, "gitective");
    assert.strictEqual(tab.input.original.scheme, "gitective");

    const original = await vscode.workspace.openTextDocument(tab.input.original);
    const modified = await vscode.workspace.openTextDocument(tab.input.modified);
    assert.strictEqual(original.getText(), "line one\n");
    assert.strictEqual(modified.getText(), "line one CHANGED\n");
    assert.ok(JSON.parse(tab.input.modified.query).sha === sha2, "modified pane pins the commit");
  });

  test("older/newer revision navigation steps through file history", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "c.ts");
    const shas = [];
    for (const [index, content] of ["one\n", "two\n", "three\n"].entries()) {
      fs.writeFileSync(file, content);
      git("add", ".");
      git("commit", "-qm", `commit ${index + 1}`);
      shas.push(git("rev-parse", "HEAD"));
    }

    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("gitective.compareWithPrevious");

    const modifiedSha = () => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      assert.ok(tab.input instanceof vscode.TabInputTextDiff, "expected a diff tab");
      return JSON.parse(tab.input.modified.query).sha;
    };
    assert.strictEqual(modifiedSha(), shas[2]);

    await vscode.commands.executeCommand("gitective.olderRevision");
    assert.strictEqual(modifiedSha(), shas[1]);

    await vscode.commands.executeCommand("gitective.newerRevision");
    assert.strictEqual(modifiedSha(), shas[2]);
  });

  test("openAtRevision names the tab after the revision and keeps the language", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "d.ts");
    fs.writeFileSync(file, "export const d = 1;\n");
    git("add", ".");
    git("commit", "-qm", "first");
    const sha = git("rev-parse", "HEAD");

    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("gitective.openAtRevision");

    const active = vscode.window.activeTextEditor;
    assert.strictEqual(active.document.uri.scheme, "gitective");
    assert.ok(
      path.posix.basename(active.document.uri.path).includes(`@ ${sha.slice(0, 7)}`),
      "tab carries the sha",
    );
    assert.strictEqual(active.document.languageId, "typescript");
    assert.strictEqual(active.document.getText(), "export const d = 1;\n");
  });

  test("inspectCommit opens a diff-language document with the commit header", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "e.ts");
    fs.writeFileSync(file, "one\n");
    git("add", ".");
    git("commit", "-qm", "inspect me");
    const sha = git("rev-parse", "HEAD");

    await vscode.commands.executeCommand("gitective.inspectCommit", { repoRoot: dir, sha });
    const active = vscode.window.activeTextEditor;
    assert.strictEqual(active.document.uri.scheme, "gitective-commit");
    assert.strictEqual(active.document.languageId, "diff");
    assert.ok(active.document.getText().startsWith(`commit ${sha}`));
    assert.ok(active.document.getText().includes("inspect me"));
    assert.ok(active.document.getText().includes("diff --git a/e.ts b/e.ts"));
  });

  test("compareWithWorking diffs the line's commit against the working file", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "f.ts");
    fs.writeFileSync(file, "v1\n");
    git("add", ".");
    git("commit", "-qm", "first");
    fs.writeFileSync(file, "v1\nlocal edit\n");

    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("gitective.compareWithWorking");
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab.input instanceof vscode.TabInputTextDiff);
    assert.strictEqual(tab.input.original.scheme, "gitective");
    assert.strictEqual(tab.input.modified.scheme, "file");
  });

  test("hover applies live settings, shows the correct diff and handles unsaved edits", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "[id].txt");
    fs.writeFileSync(file, "first\nunchanged\n");
    git("add", ".");
    git("commit", "-qm", "first");
    fs.writeFileSync(file, "second\nunchanged\n");
    git("add", ".");
    git("commit", "-qm", "second", "-m", "extra details");
    const sha = git("rev-parse", "HEAD").slice(0, 7);
    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    const hover = async (position) => {
      const results = await vscode.commands.executeCommand(
        "vscode.executeHoverProvider",
        doc.uri,
        position,
      );
      return results.flatMap((result) => result.contents.map((c) => c.value)).join("\n");
    };
    try {
      await set("hover.trigger", "line");
      const original = await hover(new vscode.Position(0, 1));
      assert.ok(original.includes("extra details"));
      assert.ok(original.includes("+second"));
      await set("hover.format", "${sha} · ${author}\n${message}");
      await set("hover.showBody", false);
      await set("hover.showChanges", false);
      const custom = await hover(new vscode.Position(0, 2));
      assert.ok(custom.includes(`${sha} · You<br>second`));
      assert.ok(!custom.includes("extra details"));
      assert.ok(!custom.includes("+second"));
      assert.ok(custom.includes("command:gitective.compareWithPrevious"));
      await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), "edit "));
      const dirty = await hover(new vscode.Position(0, 3));
      assert.ok(dirty.includes("working · You<br>Uncommitted changes"));
      await set("hover.enabled", false);
      assert.ok(!(await hover(new vscode.Position(0, 1))).includes("command:gitective."));
    } finally {
      for (const key of [
        "hover.trigger",
        "hover.format",
        "hover.showBody",
        "hover.showChanges",
        "hover.enabled",
      ]) {
        await set(key, undefined);
      }
      if (doc.isDirty) await vscode.commands.executeCommand("workbench.action.files.revert");
    }
  });

  test("working diff follows a rename and opens the current path", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    fs.writeFileSync(path.join(dir, "old.txt"), "same\n");
    git("add", ".");
    git("commit", "-qm", "first");
    git("mv", "old.txt", "new.txt");
    git("commit", "-qm", "rename");
    const file = path.join(dir, "new.txt");
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand("gitective.compareWithWorking");
    const { input } = vscode.window.tabGroups.activeTabGroup.activeTab;
    // Git can expand a Windows 8.3 temporary directory to its long name.
    assert.strictEqual(fs.realpathSync.native(input.modified.fsPath), fs.realpathSync.native(file));
    assert.strictEqual(JSON.parse(input.original.query).relPath, "old.txt");
  });

  test("revision navigation crosses a rename in both directions", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    fs.writeFileSync(path.join(dir, "before.txt"), "base\nsame\n");
    git("add", ".");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    git("mv", "before.txt", "after.txt");
    git("commit", "-qm", "rename");
    const rename = git("rev-parse", "HEAD");
    const file = path.join(dir, "after.txt");
    fs.writeFileSync(file, "changed\nsame\n");
    git("add", ".");
    git("commit", "-qm", "edit");
    const latest = git("rev-parse", "HEAD");

    const editor = await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(file),
    );
    editor.selection = new vscode.Selection(1, 0, 1, 0);
    const check = async (command, sha, relPath) => {
      await vscode.commands.executeCommand("gitective." + command);
      const { input } = vscode.window.tabGroups.activeTabGroup.activeTab;
      assert.ok(input instanceof vscode.TabInputTextDiff);
      const revision = JSON.parse(input.modified.query);
      assert.strictEqual(revision.sha, sha);
      assert.strictEqual(revision.relPath, relPath);
    };
    await check("compareWithPrevious", base, "before.txt");
    await check("newerRevision", rename, "after.txt");
    await check("newerRevision", latest, "after.txt");
    await check("olderRevision", rename, "after.txt");
    await check("olderRevision", base, "before.txt");
    await check("newerRevision", rename, "after.txt");
  });

  test("older revision starts at the last file change when HEAD touched another file", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "tracked.txt");
    fs.writeFileSync(file, "base\n");
    git("add", ".");
    git("commit", "-qm", "base");
    fs.writeFileSync(file, "latest\n");
    git("commit", "-qam", "latest");
    const latest = git("rev-parse", "HEAD");
    fs.writeFileSync(path.join(dir, "other.txt"), "unrelated\n");
    git("add", ".");
    git("commit", "-qm", "other");
    fs.writeFileSync(file, "working\n");
    const editor = await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(file),
    );
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("gitective.compareWithWorking");
    const active = () => vscode.window.tabGroups.activeTabGroup.activeTab.input;
    assert.strictEqual(JSON.parse(active().original.query).sha, git("rev-parse", "HEAD"));
    await vscode.commands.executeCommand("gitective.olderRevision");
    assert.strictEqual(JSON.parse(active().modified.query).sha, latest);
  });

  for (const [encoding, bytes] of [
    ["utf8bom", Buffer.from("\uFEFFone\ntwo\n")],
    ["windows1252", Buffer.from("café\ntwo\n", "latin1")],
  ]) {
    test(encoding + " preserves first-line blame on disk and in a dirty editor", async function () {
      if (encoding !== "utf8bom" && !vscode.workspace.encode) return this.skip();
      this.timeout(20000);
      const { dir, git } = makeRepo();
      const file = path.join(dir, "bom.txt");
      fs.writeFileSync(file, bytes);
      git("add", ".");
      git("commit", "-qm", "original");
      const sha = git("rev-parse", "HEAD").slice(0, 7);
      const doc =
        encoding === "utf8bom"
          ? await vscode.workspace.openTextDocument(file)
          : await vscode.workspace.openTextDocument(vscode.Uri.file(file), { encoding });
      if (encoding === "windows1252") assert.strictEqual(doc.lineAt(0).text, "café");
      const editor = await vscode.window.showTextDocument(doc);
      const hover = async (line) => {
        const results = await vscode.commands.executeCommand(
          "vscode.executeHoverProvider",
          doc.uri,
          new vscode.Position(line, 1),
        );
        return results.flatMap((result) => result.contents.map((c) => c.value)).join("\n");
      };
      try {
        await set("hover.trigger", "line");
        await set("hover.format", "ref ${sha}");
        assert.ok((await hover(0)).includes("ref " + sha), "saved first line");
        await editor.edit((edit) => edit.insert(new vscode.Position(1, 0), "edit "));
        assert.ok((await hover(0)).includes("ref " + sha), "unchanged first line during editing");
        assert.ok((await hover(1)).includes("ref working"), "dirty second line");
      } finally {
        if (doc.isDirty) await vscode.commands.executeCommand("workbench.action.files.revert");
        await set("hover.format", undefined);
        await set("hover.trigger", undefined);
      }
    });
  }
  test("older revision from a deletion includes the last edit", async function () {
    this.timeout(20000);
    const { dir, git } = makeRepo();
    const file = path.join(dir, "removed.txt");
    fs.writeFileSync(file, "initial\n");
    git("add", ".");
    git("commit", "-qm", "initial");
    fs.writeFileSync(file, "edited\n");
    git("commit", "-qam", "edit");
    const last = git("rev-parse", "HEAD");
    git("rm", "removed.txt");
    git("commit", "-qm", "remove");
    const sha = git("rev-parse", "HEAD");
    await vscode.commands.executeCommand("gitective.openChangeInCommit", {
      repoRoot: dir,
      sha,
      change: { status: "D", path: "removed.txt" },
    });
    const active = () => vscode.window.tabGroups.activeTabGroup.activeTab.input;
    assert.strictEqual(JSON.parse(active().modified.query).sha, "EMPTY");
    await vscode.commands.executeCommand("gitective.olderRevision");
    assert.strictEqual(JSON.parse(active().modified.query).sha, last);
    await vscode.commands.executeCommand("gitective.newerRevision");
    assert.strictEqual(JSON.parse(active().modified.query).deletedAt, sha);
  });

  test("contributes the default keybindings", () => {
    const extension = vscode.extensions.getExtension(extensionId);
    const keys = extension.packageJSON.contributes.keybindings.map((k) => `${k.command}=${k.key}`);
    assert.ok(keys.includes("gitective.commitMenu=alt+shift+b"));
    assert.ok(keys.includes("gitective.lineHistory=alt+shift+h"));
    assert.ok(keys.includes("gitective.olderRevision=alt+shift+,"));
    assert.ok(keys.includes("gitective.newerRevision=alt+shift+."));
  });
});
