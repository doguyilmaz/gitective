import { describe, expect, spyOn, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { lineBlameAt, UNCOMMITTED_SHA } from "../src/core/blame";
import * as runner from "../src/git/run";
import { BlameService } from "../src/git/blameService";
import { commitFile, git, makeRepo } from "./helpers";

const FILE = "src/app.ts";
const V1 = "line one\nline two\nline three\n";
const V2 = "line one\nline two CHANGED\nline three\n";

async function repoWithHistory() {
  const repo = await makeRepo();
  const sha1 = await commitFile(repo, FILE, V1, "first", {
    name: "Alice",
    email: "alice@example.com",
  });
  const sha2 = await commitFile(repo, FILE, V2, "second", {
    name: "Bob",
    email: "bob@example.com",
  });
  return { repo, sha1, sha2 };
}

function req(repo: string, overrides: Partial<Parameters<BlameService["getBlame"]>[0]> = {}) {
  return {
    key: `${repo}/${FILE}`,
    version: 1,
    repoRoot: repo,
    relPath: FILE,
    ...overrides,
  };
}

describe("BlameService working blame", () => {
  test("reads saved bytes directly and distinguishes them from the same version in memory", async () => {
    const repo = await makeRepo();
    const sha = await commitFile(repo, FILE, "\uFEFFone\ntwo\n", "bom");
    const service = new BlameService();
    const disk = await service.getBlame(req(repo));
    expect(lineBlameAt(disk!, 1)?.commit.sha).toBe(sha);
    const buffer = await service.getBlame(
      req(repo, { contents: () => "one\nchanged\n", restoreBOM: true }),
    );
    expect(lineBlameAt(buffer!, 1)?.commit.sha).toBe(sha);
    expect(lineBlameAt(buffer!, 2)?.commit.isUncommitted).toBe(true);
    expect(lineBlameAt((await service.getBlame(req(repo)))!, 2)?.commit.sha).toBe(sha);
  });

  test("blames committed contents", async () => {
    const { repo, sha1, sha2 } = await repoWithHistory();
    const contents = await readFile(join(repo, FILE), "utf8");
    const blame = await new BlameService().getBlame(req(repo, { contents: () => contents }));
    expect(blame).toBeDefined();
    expect([1, 2, 3].map((n) => lineBlameAt(blame!, n)?.line.sha)).toEqual([sha1, sha2, sha1]);
    expect(lineBlameAt(blame!, 2)?.commit?.author).toBe("Bob");
    expect(lineBlameAt(blame!, 2)?.commit?.summary).toBe("second");
  });

  test("dirty buffer lines show as uncommitted, rest keep their commits", async () => {
    const { repo, sha1 } = await repoWithHistory();
    const dirty = "line one\nline two CHANGED\nline three EDITED\n";
    const blame = await new BlameService().getBlame(req(repo, { contents: () => dirty }));
    expect(lineBlameAt(blame!, 3)?.line.sha).toBe(UNCOMMITTED_SHA);
    expect(lineBlameAt(blame!, 1)?.line.sha).toBe(sha1);
    expect(lineBlameAt(blame!, 3)?.commit?.isUncommitted).toBe(true);
  });

  test("SHA-256 repositories preserve committed and dirty line identities", async () => {
    const repo = await makeRepo("sha256");
    const sha = await commitFile(repo, FILE, V1, "first");
    const blame = await new BlameService().getBlame(req(repo, { contents: () => V2 }));
    expect(sha).toHaveLength(64);
    expect(lineBlameAt(blame!, 1)?.line.sha).toBe(sha);
    expect(lineBlameAt(blame!, 2)?.commit.isUncommitted).toBe(true);
    expect(lineBlameAt(blame!, 3)?.line.origLine).toBe(3);
  });

  test("untracked file yields undefined", async () => {
    const repo = await makeRepo();
    await commitFile(repo, FILE, V1, "first");
    const blame = await new BlameService().getBlame(
      req(repo, { relPath: "src/untracked.ts", contents: () => "hello\n" }),
    );
    expect(blame).toBeUndefined();
  });

  test("repo without commits yields undefined", async () => {
    const repo = await makeRepo();
    const blame = await new BlameService().getBlame(req(repo, { contents: () => "x\n" }));
    expect(blame).toBeUndefined();
  });
});

describe("BlameService revision blame", () => {
  test("blames the file as of an old revision", async () => {
    const { repo, sha1 } = await repoWithHistory();
    const blame = await new BlameService().getBlame(req(repo, { sha: sha1 }));
    expect(blame).toHaveLength(1);
    expect(new Set([1, 2, 3].map((n) => lineBlameAt(blame!, n)?.line.sha))).toEqual(
      new Set([sha1]),
    );
    expect(lineBlameAt(blame!, 1)?.commit?.author).toBe("Alice");
  });

  test("rejects an invalid sha", async () => {
    const { repo } = await repoWithHistory();
    await expect(new BlameService().getBlame(req(repo, { sha: "not-a-sha" }))).rejects.toThrow();
  });
});

describe("BlameService caching", () => {
  test("HEAD uses a single blame and follows repository invalidation", async () => {
    const { repo, sha2 } = await repoWithHistory();
    const service = new BlameService();
    const request = req(repo, { sha: "HEAD" });
    const first = service.getBlame(request);
    expect(lineBlameAt((await first)!, 2)?.commit.sha).toBe(sha2);
    expect(service.getBlame(request)).toBe(first);
    const next = await commitFile(repo, FILE, V1, "update");
    service.invalidateRepo(repo);
    expect(lineBlameAt((await service.getBlame(request))!, 2)?.commit.sha).toBe(next);
  });

  test("timeouts suppress repeat calls until expiry and never block a new version", async () => {
    const { repo, sha1 } = await repoWithHistory();
    const service = new BlameService();
    const request = req(repo, { sha: sha1 });
    const timeout = new runner.GitError("timed out", -1, "", true);
    const run = spyOn(runner, "runGit").mockRejectedValueOnce(timeout);
    const now = spyOn(Date, "now").mockReturnValue(1000);
    try {
      expect(await service.getBlame(request)).toBeUndefined();
      expect(await service.getBlame(request)).toBeUndefined();
      expect(run).toHaveBeenCalledTimes(1);
      now.mockReturnValue(32000);
      expect(await service.getBlame(request)).toBeDefined();
      run.mockRejectedValueOnce(timeout);
      expect(await service.getBlame({ ...request, version: 2 })).toBeUndefined();
      expect(await service.getBlame({ ...request, version: 3 })).toBeDefined();
      expect(run).toHaveBeenCalledTimes(4);
    } finally {
      now.mockRestore();
      run.mockRestore();
    }
  });

  test("same key and version reuse the result", async () => {
    const { repo } = await repoWithHistory();
    const service = new BlameService();
    const contents = await readFile(join(repo, FILE), "utf8");
    const first = await service.getBlame(req(repo, { contents: () => contents }));
    const second = await service.getBlame(req(repo, { contents: () => contents }));
    expect(second).toBe(first!);
  });

  test("version bump recomputes", async () => {
    const { repo } = await repoWithHistory();
    const service = new BlameService();
    const contents = await readFile(join(repo, FILE), "utf8");
    const first = await service.getBlame(req(repo, { contents: () => contents }));
    const second = await service.getBlame(req(repo, { contents: () => contents, version: 2 }));
    expect(second).not.toBe(first!);
  });

  test("invalidateRepo clears entries for that root", async () => {
    const { repo } = await repoWithHistory();
    const service = new BlameService();
    const contents = await readFile(join(repo, FILE), "utf8");
    const first = await service.getBlame(req(repo, { contents: () => contents }));
    service.invalidateRepo(repo);
    const second = await service.getBlame(req(repo, { contents: () => contents }));
    expect(second).not.toBe(first!);
  });

  test("an obsolete request cannot evict the newer revision", async () => {
    const { repo, sha1, sha2 } = await repoWithHistory();
    const service = new BlameService();
    const old = service.getBlame(req(repo, { sha: sha1 }));
    const current = service.getBlame(req(repo, { sha: sha2 }));
    expect(await old).toBeUndefined();
    expect(service.getBlame(req(repo, { sha: sha2 }))).toBe(current);
    expect(lineBlameAt((await current)!, 2)?.commit.sha).toBe(sha2);
  });

  test("dropping a cache entry leaves existing consumers intact", async () => {
    const { repo, sha1 } = await repoWithHistory();
    const service = new BlameService();
    const request = req(repo, { sha: sha1 });
    const pending = service.getBlame(request);
    service.invalidateDoc(request.key);
    const fresh = service.getBlame(request);
    expect(pending).not.toBe(fresh);
    expect(await pending).toEqual(await fresh);
    expect(await pending).toBeDefined();
  });

  test("an oversized result remains reusable until a newer result replaces it", async () => {
    const { repo, sha1 } = await repoWithHistory();
    const service = new BlameService(1);
    const first = req(repo, { key: "a", sha: sha1 });
    const second = req(repo, { key: "b", sha: sha1 });
    const pending = service.getBlame(first);
    expect(await pending).toBeDefined();
    expect(service.getBlame(first)).toBe(pending);
    const next = service.getBlame(second);
    expect(await next).toBeDefined();
    expect(service.getBlame(second)).toBe(next);
    const reloaded = service.getBlame(first);
    expect(reloaded).not.toBe(pending);
    expect(await reloaded).toEqual(await pending);
  });

  test("oversized contents are refused", async () => {
    const { repo } = await repoWithHistory();
    const service = new BlameService();
    const huge = "ç".repeat(3 * 1024 * 1024);
    expect(await service.getBlame(req(repo, { contents: () => huge }))).toBeUndefined();
  });
});

describe("BlameService options", () => {
  const WS_FILE = "ws.txt";

  async function repoWithWhitespaceCommit() {
    const repo = await makeRepo();
    const original = await commitFile(repo, WS_FILE, "alpha\nbeta\n", "content", {
      name: "Alice",
      email: "alice@example.com",
    });
    const reformat = await commitFile(repo, WS_FILE, "alpha\n  beta\n", "reindent", {
      name: "Bot",
      email: "bot@example.com",
    });
    return { repo, original, reformat };
  }

  test("ignoreWhitespace attributes reindented lines to the original author", async () => {
    const { repo, original, reformat } = await repoWithWhitespaceCommit();
    const contents = await readFile(join(repo, WS_FILE), "utf8");
    const plain = new BlameService();
    const withWs = new BlameService();
    withWs.configure({ ignoreWhitespace: true, ignoreRevsFile: false });
    const req = {
      key: `${repo}/${WS_FILE}`,
      version: 1,
      repoRoot: repo,
      relPath: WS_FILE,
      contents: () => contents,
    };
    expect(lineBlameAt((await plain.getBlame(req))!, 2)?.line.sha).toBe(reformat);
    expect(lineBlameAt((await withWs.getBlame(req))!, 2)?.line.sha).toBe(original);
  });

  test(".git-blame-ignore-revs is honored and a broken one is tolerated", async () => {
    const { repo, original, reformat } = await repoWithWhitespaceCommit();
    const contents = await readFile(join(repo, WS_FILE), "utf8");
    const req = {
      key: `${repo}/${WS_FILE}`,
      version: 1,
      repoRoot: repo,
      relPath: WS_FILE,
      contents: () => contents,
    };
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(repo, ".git-blame-ignore-revs"), `${reformat}\n`);
    expect(lineBlameAt((await new BlameService().getBlame(req))!, 2)?.line.sha).toBe(original);
    await writeFile(join(repo, ".git-blame-ignore-revs"), "not-a-sha\n");
    expect(lineBlameAt((await new BlameService().getBlame(req))!, 2)?.line.sha).toBe(reformat);
  });

  test("a missing blame.ignoreRevsFile from git config does not hide blame", async () => {
    const { repo, original, reformat } = await repoWithWhitespaceCommit();
    const req = { key: `${repo}/${WS_FILE}`, version: 1, repoRoot: repo, relPath: WS_FILE };
    const { writeFile } = await import("node:fs/promises");
    const authorOfLine2 = async () =>
      lineBlameAt((await new BlameService().getBlame(req)) ?? [], 2)?.line.sha;

    await git(repo, "config", "blame.ignoreRevsFile", "missing-revs");
    expect(await authorOfLine2()).toBe(reformat);
    await writeFile(join(repo, ".git-blame-ignore-revs"), `${reformat}\n`);
    expect(await authorOfLine2()).toBe(original);
    await writeFile(join(repo, ".git-blame-ignore-revs"), "not-a-sha\n");
    expect(await authorOfLine2()).toBe(reformat);
  });

  test("an existing blame.ignoreRevsFile from git config stays in effect", async () => {
    const { repo, original, reformat } = await repoWithWhitespaceCommit();
    const req = { key: `${repo}/${WS_FILE}`, version: 1, repoRoot: repo, relPath: WS_FILE };
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(repo, "other-revs"), `${reformat}\n`);
    await git(repo, "config", "blame.ignoreRevsFile", "other-revs");
    const blame = await new BlameService().getBlame(req);
    expect(lineBlameAt(blame ?? [], 2)?.line.sha).toBe(original);
    await writeFile(join(repo, ".git-blame-ignore-revs"), "not-a-sha\n");
    const fallback = await new BlameService().getBlame(req);
    expect(lineBlameAt(fallback ?? [], 2)?.line.sha).toBe(original);
  });

  test("configure clears the cache only when options change", async () => {
    const { repo } = await repoWithWhitespaceCommit();
    const contents = await readFile(join(repo, WS_FILE), "utf8");
    const req = {
      key: `${repo}/${WS_FILE}`,
      version: 1,
      repoRoot: repo,
      relPath: WS_FILE,
      contents: () => contents,
    };
    const service = new BlameService();
    const first = await service.getBlame(req);
    service.configure({ ignoreWhitespace: false, ignoreRevsFile: true });
    expect(await service.getBlame(req)).toBe(first!);
    service.configure({ ignoreWhitespace: true, ignoreRevsFile: true });
    expect(await service.getBlame(req)).not.toBe(first!);
  });
});
