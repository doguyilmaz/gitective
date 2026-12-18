import { unquotePath } from "../core/blame";
import { LOG_FORMAT, parseLogRecords, type FileChange, type LogEntry } from "../core/gitLog";
import { isSafeRelPath } from "../core/revUri";
import { isValidSha } from "../core/sanitize";
import { runGit } from "./run";

const LINE_HISTORY_LIMIT = 200;

// git log -L cannot combine line tracing with --name-status. Its patch
// headers give both paths, including a rename that also edited the line.
// Newer Git can insert metadata before the paths and append a tab after them.
export function parseLineChange(patch: string): FileChange | undefined {
  const header = /\n--- (.+?)\t?\n\+\+\+ (.+?)\t?\n@@ /.exec(patch);
  if (!header) return;
  const before = unquotePath(header[1]!);
  const after = unquotePath(header[2]!);
  if (!after.startsWith("b/")) return;
  const path = after.slice(2);
  if (!isSafeRelPath(path)) return;
  if (before === "/dev/null") return { status: "A", path };
  if (!before.startsWith("a/")) return;
  const oldPath = before.slice(2);
  if (!isSafeRelPath(oldPath)) return;
  return oldPath === path ? { status: "M", path } : { status: "R", path, oldPath };
}

export async function lineLog(
  repoRoot: string,
  relPath: string,
  line: number,
  sha: string,
): Promise<LogEntry[]> {
  if (!isValidSha(sha) || !isSafeRelPath(relPath) || !Number.isSafeInteger(line) || line < 1)
    return [];
  const output = await runGit(
    [
      "log",
      `-L${line},${line}:${relPath}`,
      "--patch",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "-n",
      String(LINE_HISTORY_LIMIT),
      `--format=%x00${LOG_FORMAT}`,
      sha,
    ],
    { cwd: repoRoot },
  );
  const entries: LogEntry[] = [];
  for (const record of output.split("\0")) {
    const end = record.indexOf("\x1e");
    if (end < 0) continue;
    const entry = parseLogRecords(record.slice(0, end))[0];
    if (!entry) continue;
    const change = parseLineChange(record.slice(end + 1));
    if (change) entry.changes = [change];
    entries.push(entry);
  }
  return entries;
}
