import { describe, expect, test } from "bun:test";
import {
  isUncommittedSha,
  lineBlameAt,
  parseIncremental,
  UNCOMMITTED_SHA,
  unquotePath,
} from "../src/core/blame";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_PREV = "c".repeat(40);

const singleCommit = [
  `${SHA_A} 1 1 2`,
  "author Alex Example",
  "author-mail <alex@example.com>",
  "author-time 1755477840",
  "author-tz +0300",
  "committer Alex Example",
  "committer-mail <alex@example.com>",
  "committer-time 1755477840",
  "committer-tz +0300",
  "summary initial version",
  "filename app.ts",
  "",
].join("\n");

const interleaved = [
  `${SHA_A} 1 1 1`,
  "author Alice",
  "author-mail <alice@example.com>",
  "author-time 1700000000",
  "author-tz +0000",
  "summary first",
  "boundary",
  "filename app.ts",
  `${SHA_B} 2 2 1`,
  "author Bob",
  "author-mail <bob@example.com>",
  "author-time 1700000100",
  "author-tz +0000",
  "summary second",
  `previous ${SHA_PREV} old name.ts`,
  "filename app.ts",
  `${SHA_A} 3 3 1`,
  "filename app.ts",
  "",
].join("\n");

const uncommitted = [
  `${UNCOMMITTED_SHA} 1 1 1`,
  "author Not Committed Yet",
  "author-mail <not.committed.yet>",
  "author-time 1755477840",
  "author-tz +0300",
  "summary Version of app.ts from app.ts",
  "filename app.ts",
  "",
].join("\n");

describe("parseIncremental", () => {
  test("single commit, grouped lines", () => {
    const blame = parseIncremental(singleCommit);
    expect(blame).toHaveLength(1);
    expect([1, 2].map((n) => lineBlameAt(blame, n)?.line)).toEqual([
      { line: 1, sha: SHA_A, origLine: 1 },
      { line: 2, sha: SHA_A, origLine: 2 },
    ]);
    const commit = blame[0]?.commit;
    expect(commit).toBeDefined();
    expect(commit?.author).toBe("Alex Example");
    expect(commit?.authorEmail).toBe("alex@example.com");
    expect(commit?.authorTime).toBe(1755477840);
    expect(commit?.summary).toBe("initial version");
    expect(commit?.filename).toBe("app.ts");
    expect(commit?.isUncommitted).toBe(false);
    expect(commit?.boundary).toBe(false);
    expect(commit?.previous).toBeUndefined();
  });

  test("interleaved commits reuse suppressed metadata", () => {
    const blame = parseIncremental(interleaved);
    expect(blame.map((r) => r.commit.sha)).toEqual([SHA_A, SHA_B, SHA_A]);
    expect(blame[2]?.commit).toBe(blame[0]?.commit);
    expect(blame[0]?.commit?.author).toBe("Alice");
    expect(blame[0]?.commit?.boundary).toBe(true);
    expect(blame[1]?.commit?.previous).toEqual({
      sha: SHA_PREV,
      path: "old name.ts",
    });
  });

  test("uncommitted zero-sha lines", () => {
    const blame = parseIncremental(uncommitted);
    const commit = blame[0]?.commit;
    expect(commit?.isUncommitted).toBe(true);
    expect(blame[0]?.commit.sha).toBe(UNCOMMITTED_SHA);
  });

  test("quoted filename with escapes", () => {
    const input = [
      `${SHA_A} 1 1 1`,
      "author Alice",
      "author-mail <alice@example.com>",
      "author-time 1700000000",
      "author-tz +0000",
      "summary quoted",
      'filename "weird\\tname.ts"',
      "",
    ].join("\n");
    expect(parseIncremental(input)[0]?.commit?.filename).toBe("weird\tname.ts");
  });

  test("reuses commit metadata across repeated quoted paths", () => {
    const entry = (line: number) => [
      `${SHA_A} ${line} ${line} 1`,
      `previous ${SHA_PREV} "old\\tname.ts"`,
      'filename "caf\\303\\251.ts"',
    ];
    const ranges = parseIncremental([...entry(1), ...entry(3)].join("\n"));
    expect(ranges[0]?.commit.filename).toBe("café.ts");
    expect(ranges[0]?.commit.previous?.path).toBe("old\tname.ts");
    expect(ranges[1]?.commit).toBe(ranges[0]?.commit);
  });

  test("empty output", () => {
    const blame = parseIncremental("");
    expect(blame).toEqual([]);
  });
});

describe("unquotePath", () => {
  test("decodes octal escapes as utf-8 bytes, not code points", () => {
    expect(unquotePath('"caf\\303\\251.ts"')).toBe("café.ts");
    expect(unquotePath('"\\303\\274n\\303\\257code.ts"')).toBe("ünïcode.ts");
  });

  test("unquoted paths pass through", () => {
    expect(unquotePath("plain/path.ts")).toBe("plain/path.ts");
  });
});

describe("sha256 object format", () => {
  const sha256 = "ab".repeat(32);

  test("parses 64-hex entry lines", () => {
    const input = [
      `${sha256} 1 1 1`,
      "author Alice",
      "author-mail <alice@example.com>",
      "author-time 1700000000",
      "author-tz +0000",
      "summary sha256 repo",
      "filename app.ts",
      "",
    ].join("\n");
    const blame = parseIncremental(input);
    expect(blame[0]?.commit.sha).toBe(sha256);
    expect(blame[0]?.commit.author).toBe("Alice");
  });

  test("isUncommittedSha accepts 40- and 64-zero sentinels only", () => {
    expect(isUncommittedSha(UNCOMMITTED_SHA)).toBe(true);
    expect(isUncommittedSha("0".repeat(64))).toBe(true);
    expect(isUncommittedSha("0".repeat(10))).toBe(false);
    expect(isUncommittedSha(sha256)).toBe(false);
  });
});

describe("lineBlameAt", () => {
  test("returns line and commit for a 1-based line", () => {
    const blame = parseIncremental(interleaved);
    expect(lineBlameAt(blame, 2)?.commit.author).toBe("Bob");
    expect(lineBlameAt(blame, 2)?.line.origLine).toBe(2);
  });

  test("sorts ranges and preserves original offsets and paths", () => {
    const blame = parseIncremental(
      [
        SHA_A + " 3 9 1000000",
        "author Alice",
        "filename new.ts",
        SHA_A + " 11 1 7",
        "filename old.ts",
      ].join("\n"),
    );
    expect(blame).toHaveLength(2);
    expect(lineBlameAt(blame, 7)?.line.origLine).toBe(17);
    expect(lineBlameAt(blame, 1)?.commit.filename).toBe("old.ts");
    expect(lineBlameAt(blame, 8)).toBeUndefined();
    expect(lineBlameAt(blame, 9)?.commit.filename).toBe("new.ts");
    expect(lineBlameAt(blame, 1000008)?.line.origLine).toBe(1000002);
    expect(lineBlameAt(blame, 1000009)).toBeUndefined();
  });

  test("out of range yields undefined", () => {
    const blame = parseIncremental(interleaved);
    expect(lineBlameAt(blame, 99)).toBeUndefined();
    expect(lineBlameAt(blame, 0)).toBeUndefined();
  });
});
