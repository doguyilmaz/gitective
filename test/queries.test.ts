import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { blameLine, fileLog, inspectCommit, locateFile } from "../src/git/queries";
import { commitFile, git, makeRepo } from "./helpers";

describe("editor queries", () => {
  test("resolves a literal path and keeps attribution after a buffer insertion", async () => {
    const root = await makeRepo();
    const path = "src/[sample] file.txt";
    const sha = await commitFile(root, path, "first\nsecond\n", "create sample");
    const file = await locateFile(join(root, path));
    expect(file.path).toBe(path);
    const text = "new\nfirst\nsecond\n";
    expect((await blameLine(file, 1, text)).commit.isUncommitted).toBe(true);
    const original = await blameLine(file, 3, text);
    expect(original.line).toEqual({ line: 3, origLine: 2, sha });
    await expect(blameLine(file, 3)).rejects.toThrow("outside the file");
  });

  test("follows a rename and inspects the root commit with its body", async () => {
    const root = await makeRepo();
    const sha = await commitFile(root, "before.txt", "one\ntwo\n", "create\n\nbody");
    await git(root, "mv", "before.txt", "after.txt");
    await git(root, "commit", "-qm", "rename");
    const entries = await fileLog(root, "after.txt");
    expect(entries.map((entry) => entry.subject)).toEqual(["rename", "create"]);
    expect(entries[1]?.sha).toBe(sha);
    const commit = await inspectCommit(root, sha);
    expect(commit.message).toBe("create\n\nbody");
    expect(commit.stat).toEqual({ files: 1, insertions: 2, deletions: 0 });
  });

  test("rejects traversal and non-commit arguments before querying Git", async () => {
    await expect(fileLog("", "../outside")).rejects.toThrow("Invalid repository path");
    await expect(inspectCommit("", "--all")).rejects.toThrow("Expected a commit SHA");
  });
});
