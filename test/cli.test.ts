import { beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import tasks from "../editors/zed/tasks.json";
import { version } from "../package.json";
import { commitFile, git, makeRepo, tempDir } from "./helpers";

const output = await tempDir();
const executable = process.env.GITECTIVE_TEST_CLI;
const node = Bun.which("node") ?? "node";
const cli = join(output, "cli.cjs");
const file = "-new [ç] file.txt";
const repo = await makeRepo();
const old = "old name.txt";
const contents = "first\nsecond\nthird\nfourth\n";
let original: string;
let latest: string;

beforeAll(async () => {
  if (!executable)
    await build({
      entryPoints: ["src/cli/main.ts"],
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile: cli,
    });
  original = await commitFile(repo, old, contents, "original");
  await git(repo, "mv", "--", old, file);
  await git(repo, "commit", "-qm", "renamed");
  latest = await commitFile(repo, file, "changed\nsecond\nthird\nfourth\n", "edit");
});

function run(args: string[], input?: string | Buffer, env: Record<string, string> = {}) {
  const result = spawnSync(executable ?? node, executable ? args : [cli, ...args], {
    cwd: repo,
    encoding: "utf8",
    input,
    timeout: 10000,
    env: { ...process.env, ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
  if (result.error) throw result.error;
  return result;
}

function json(...args: string[]) {
  const result = run(["--json", ...args]);
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
}

describe("standalone CLI", () => {
  test("keeps the package version and runs without VS Code", () => {
    expect(run(["--version"]).stdout.trim()).toBe(version);
    expect(run(["--help"]).stdout).toContain("history FILE");
  });
  test("ignores workspace runtime configuration", async () => {
    await writeFile(join(repo, ".env"), "ZED_FILE=missing.txt\nZED_ROW=1\n");
    await writeFile(join(repo, "bunfig.toml"), 'preload = ["./missing.ts"]\n');
    expect(run(["--version"]).stdout.trim()).toBe(version);
    expect(run(["blame", "--zed=line"]).stderr).toContain("Select a saved file");
  });
  test("returns historical paths and honors the editor template", () => {
    const { commit, line } = json("blame", "--", file, "2");
    expect(commit.filename).toBe(old);
    expect(commit.sha).toBe(original);
    expect(line.origLine).toBe(2);
    expect(run(["blame", "--format", "${sha} ${message}", "--", file, "1"]).stdout).toBe(
      latest.slice(0, 7) + " edit\n",
    );
  });
  test("line history follows blame while file history includes renames", () => {
    expect(json("history", "--", file, "2")[0].sha).toBe(original);
    expect(json("history", "--", file).map((r: { subject: string }) => r.subject)).toEqual([
      "edit",
      "renamed",
      "original",
    ]);
  });
  test("diff snapshots follow renames, initial revisions and dirty lines", () => {
    const first = json("changes", "--", file, "2");
    expect(first.before.text).toBe("");
    expect(first.after.text).toBe(contents);
    const edit = json("changes", "--", file, "1");
    expect(edit.before.text).toBe(contents);
    expect(edit.after.text).toBe(contents.replace("first", "changed"));
    const dirty = run(
      ["changes", "--json", "--stdin", "--", file, "1"],
      "local\n" + edit.after.text,
    );
    expect(JSON.parse(dirty.stdout)).toEqual({ before: edit.after, after: null });
  });
  test("inspects by line or by SHA and exposes short stats", () => {
    const byLine = json("inspect", "--", file, "1");
    expect(byLine).toEqual(json("inspect", latest));
    expect(byLine.stat).toEqual({ files: 1, insertions: 1, deletions: 1 });
  });
  test("keeps the original bytes for unsaved single-byte encodings", async () => {
    const name = "latin1.txt";
    await writeFile(join(repo, name), Buffer.from("café\nsecond\n", "latin1"));
    await git(repo, "add", "--", name);
    await git(repo, "commit", "-qm", "latin1");
    const input = Buffer.from("café\nchanged\n", "latin1");
    const args = ["blame", "--stdin", "--json", "--", name];
    const first = run([...args, "1"], input);
    expect(JSON.parse(first.stdout).commit.summary).toBe("latin1");
    expect(JSON.parse(run([...args, "2"], input).stdout).commit.isUncommitted).toBe(true);
  });
  test("reads unsaved text without modifying the file", async () => {
    const saved = await readFile(join(repo, file), "utf8");
    const result = run(["blame", "--stdin", "--json", "--", file, "1"], "local\n" + saved);
    expect(JSON.parse(result.stdout).commit.isUncommitted).toBe(true);
    const shifted = run(["history", "--stdin", "--json", "--", file, "3"], "local\n" + saved);
    expect(JSON.parse(shifted.stdout)[0].sha).toBe(original);
    expect(run(["inspect", "--stdin", "--", file, "1"], "local\n" + saved).status).toBe(1);
    expect(await readFile(join(repo, file), "utf8")).toBe(saved);
  });
  test("invalid inputs produce a non-zero exit and no partial output", () => {
    for (const args of [
      ["inspect", "--", "--help"],
      ["blame", "--", file, "0"],
      ["blame", "--", file, "99"],
      ["history", "--", file, "1.5"],
      ["inspect", "HEAD~1"],
      ["blame", "--json", "--format", "x", "--", file, "1"],
    ]) {
      const result = run(args);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toStartWith("Gitective:");
    }
  });
  test("Zed tasks keep paths out of the shell and use the saved cursor line", () => {
    const fileTasks = tasks.filter((task) => !task.tags);
    expect(fileTasks).toHaveLength(4);
    for (const task of fileTasks) {
      expect(task.command).toBe("gitective");
      expect(task.save).toBe("none");
      expect(task.args.join(" ")).not.toContain("$");
      const result = run(task.args, undefined, { ZED_FILE: join(repo, file), ZED_ROW: "2" });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("original");
      expect(result.stdout.includes("renamed")).toBe(task.label.endsWith("File history"));
    }
    expect(run(["history", "--zed=line"], undefined, { ZED_FILE: file, ZED_ROW: "" }).status).toBe(
      1,
    );
  });
  test("Zed Git Graph inspects the chosen revision without an active file", () => {
    const graph = tasks.find((task) => task.tags?.includes("git-command"));
    expect(graph?.command).toBe("gitective");
    expect(graph?.cwd).toBe("$ZED_GIT_REPOSITORY_PATH");
    expect(graph?.args).toEqual(["inspect", "$ZED_GIT_SHA"]);
    const result = run(graph!.args.map((arg) => arg.replace("$ZED_GIT_SHA", original)));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(original);
    expect(result.stdout).toContain("original");
  });
  test("reports missing Git separately from a directory outside a repository", () => {
    for (const args of [
      ["blame", "--", file, "1"],
      ["inspect", original],
    ]) {
      const result = run(args, undefined, { PATH: output });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Git was not found on PATH");
    }
    const outside = run(["blame", join(output, "missing.txt"), "1"]);
    expect(outside.stderr).toContain("inside a Git repository");
  });
  test("distinguishes missing files and directories from untracked files", async () => {
    expect(run(["blame", "missing.txt", "1"]).stderr).toContain("File not found");
    await writeFile(join(repo, "untracked.txt"), "line\n");
    expect(run(["blame", "untracked.txt", "1"]).stderr).toContain("tracked");
    expect(run(["blame", ".", "1"]).stderr).toContain("Expected a file");
  });
  test.skipIf(process.platform === "win32")(
    "POSIX filenames can start with a letter and colon",
    async () => {
      const id = await commitFile(repo, "a:b.txt", "line\n", "colon");
      expect(json("blame", "a:b.txt", "1").commit.sha).toBe(id);
      expect(json("history", "a:b.txt", "1")[0].sha).toBe(id);
      expect(json("history", "a:b.txt")[0].sha).toBe(id);
    },
  );
  test("terminal escape sequences in commit text are inert", async () => {
    const other = await commitFile(
      repo,
      "unsafe.txt",
      "text\n",
      "test \x1b[31mred\x1b[0m\u202eabc",
    );
    expect(run(["inspect", other]).stdout).not.toContain("\x1b");
    expect(run(["inspect", other]).stdout).not.toContain("\u202e");
    expect(run(["inspect", other, "--json"]).stdout).not.toContain("\u202e");
    expect(json("inspect", other).message).toContain("\x1b[0m\u202eabc");
  });
});
