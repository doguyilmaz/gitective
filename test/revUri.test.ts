import { describe, expect, test } from "bun:test";
import { decodeRevQuery, EMPTY_SHA, encodeRevQuery } from "../src/core/revUri";

const ref = {
  repoRoot: "/work/project",
  sha: "a".repeat(40),
  relPath: "src/app.ts",
};

describe("revision uri query", () => {
  test("round-trips", () => {
    expect(decodeRevQuery(encodeRevQuery(ref))).toEqual(ref);
  });

  test("preserves the current path across renames and validates it", () => {
    const renamed = { ...ref, workingPath: "src/new.ts" };
    expect(decodeRevQuery(encodeRevQuery(renamed))).toEqual(renamed);
    expect(encodeRevQuery({ ...ref, workingPath: ref.relPath })).toBe(encodeRevQuery(ref));
    for (const workingPath of ["", "../outside", "/abs/file", 1]) {
      expect(decodeRevQuery(JSON.stringify({ ...ref, workingPath }))).toBeUndefined();
    }
  });

  test("only an empty snapshot can carry a valid deletion commit", () => {
    const deletion = { ...ref, sha: EMPTY_SHA, deletedAt: ref.sha };
    expect(decodeRevQuery(encodeRevQuery(deletion))).toEqual(deletion);
    expect(decodeRevQuery(encodeRevQuery({ ...ref, deletedAt: ref.sha }))).toBeUndefined();
    expect(decodeRevQuery(encodeRevQuery({ ...deletion, deletedAt: "-p" }))).toBeUndefined();
  });

  test("accepts the empty sentinel sha", () => {
    const empty = { ...ref, sha: EMPTY_SHA };
    expect(decodeRevQuery(encodeRevQuery(empty))).toEqual(empty);
  });

  test("rejects malformed json and wrong shapes", () => {
    expect(decodeRevQuery("not json")).toBeUndefined();
    expect(decodeRevQuery("{}")).toBeUndefined();
    expect(decodeRevQuery(JSON.stringify({ ...ref, sha: 42 }))).toBeUndefined();
  });

  test("rejects invalid shas", () => {
    expect(decodeRevQuery(JSON.stringify({ ...ref, sha: "xyz" }))).toBeUndefined();
    expect(decodeRevQuery(JSON.stringify({ ...ref, sha: "HEAD; rm" }))).toBeUndefined();
  });

  test("rejects path traversal and absolute paths", () => {
    for (const relPath of [
      "",
      "C:/outside",
      "..\\src",
      "a\\..\\file",
      "C:\\src",
      "\\\\host\\file",
      "file\0",
    ]) {
      expect(decodeRevQuery(JSON.stringify({ ...ref, relPath }))).toBeUndefined();
    }
    expect(decodeRevQuery(JSON.stringify({ ...ref, relPath: "../etc/passwd" }))).toBeUndefined();
    expect(decodeRevQuery(JSON.stringify({ ...ref, relPath: "a/../../x" }))).toBeUndefined();
    expect(decodeRevQuery(JSON.stringify({ ...ref, relPath: "/abs/path" }))).toBeUndefined();
  });
});
