import { unquotePath } from "./blame";
import type { FileChange } from "./gitLog";

export interface CommitDocFile extends FileChange {
  line: number;
}

const HEADER_RE = /^diff --git ("a\/(?:[^"\\]|\\.)*"|a\/.+) ("b\/(?:[^"\\]|\\.)*"|b\/.+)$/;

// file headers of a `git show --patch` document, with status inferred from
// the mode lines that follow each header
export function commitDocFiles(text: string): CommitDocFile[] {
  const lines = text.split("\n");
  const files: CommitDocFile[] = [];
  for (const [index, line] of lines.entries()) {
    const match = HEADER_RE.exec(line);
    if (!match) continue;
    let oldPath = unquotePath(match[1]!).slice(2);
    let path = unquotePath(match[2]!).slice(2);
    const tail = lines[index + 1] ?? "";
    // Git leaves spaces unquoted, so " b/" can be part of either path.
    if (oldPath !== path) {
      const from = lines[index + 2];
      const to = lines[index + 3];
      if (
        tail.startsWith("similarity index ") &&
        from?.startsWith("rename from ") &&
        to?.startsWith("rename to ")
      ) {
        oldPath = unquotePath(from.slice("rename from ".length));
        path = unquotePath(to.slice("rename to ".length));
      } else if (line.startsWith("diff --git a/")) {
        const pair = line.slice("diff --git a/".length);
        const middle = (pair.length - 3) / 2;
        if (
          pair.slice(middle, middle + 3) === " b/" &&
          pair.slice(0, middle) === pair.slice(middle + 3)
        )
          path = oldPath = pair.slice(0, middle);
      }
    }
    const status = /^new file mode/m.test(tail)
      ? "A"
      : /^deleted file mode/m.test(tail)
        ? "D"
        : oldPath !== path
          ? "R"
          : "M";
    files.push({ line: index, status, path, ...(oldPath !== path && { oldPath }) });
  }
  return files;
}
