import { describe, expect, test } from "bun:test";
import { commitDocFiles } from "../src/core/commitDoc";

const doc = [
  "commit abc",
  "",
  "diff --git a/src/a.ts b/src/a.ts",
  "index 1..2 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1 +1 @@",
  "diff --git a/new.ts b/new.ts",
  "new file mode 100644",
  "index 0..3",
  "diff --git a/gone.ts b/gone.ts",
  "deleted file mode 100644",
  "diff --git a/old.ts b/renamed.ts",
  "similarity index 90%",
  "rename from old.ts",
  "rename to renamed.ts",
].join("\n");

describe("commitDocFiles", () => {
  test("finds headers with line numbers and statuses", () => {
    expect(commitDocFiles(doc)).toEqual([
      { line: 2, status: "M", path: "src/a.ts" },
      { line: 7, status: "A", path: "new.ts" },
      { line: 10, status: "D", path: "gone.ts" },
      { line: 12, status: "R", path: "renamed.ts", oldPath: "old.ts" },
    ]);
  });

  test("quoted paths and the next file's mode do not change the current status", () => {
    const quoted = [
      'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"',
      "index 1..2 100644",
      "diff --git a/b b/b",
      "new file mode 100644",
    ];
    expect(commitDocFiles(quoted.join("\n"))).toEqual([
      { line: 0, status: "M", path: "café.txt" },
      { line: 2, status: "A", path: "b" },
    ]);
  });

  test("directories ending in space and b do not split paths", () => {
    const headers = [
      "diff --git a/src b/app.ts b/src b/app.ts",
      "index 1..2 100644",
      "diff --git a/old b/one.ts b/new b/two.ts",
      "similarity index 100%",
      "rename from old b/one.ts",
      "rename to new b/two.ts",
    ];
    expect(commitDocFiles(headers.join("\n"))).toEqual([
      { line: 0, status: "M", path: "src b/app.ts" },
      { line: 2, status: "R", oldPath: "old b/one.ts", path: "new b/two.ts" },
    ]);
  });

  test("no headers", () => {
    expect(commitDocFiles("commit abc\n\n    message\n")).toEqual([]);
  });
});
