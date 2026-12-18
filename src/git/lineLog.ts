import { LOG_FORMAT, parseLogRecords, type LogEntry } from "../core/gitLog";
import { isSafeRelPath } from "../core/revUri";
import { isValidSha } from "../core/sanitize";
import { runGit } from "./run";

const LINE_HISTORY_LIMIT = 200;

// git log -L cannot combine line tracing with --name-status. Its patch
// headers give both paths, including a rename that also edited the line.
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
    const header = /^diff --git .*\n--- (?:a\/(.+)|\/dev\/null)\n\+\+\+ b\/(.+)\n@@ /m.exec(record);
    const path = header?.[2],
      oldPath = header?.[1];
    if (path && isSafeRelPath(path) && (!oldPath || isSafeRelPath(oldPath))) {
      entry.changes = [
        !oldPath
          ? { status: "A", path }
          : oldPath === path
            ? { status: "M", path }
            : { status: "R", path, oldPath },
      ];
    }
    entries.push(entry);
  }
  return entries;
}
