import { stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { lineBlameAt } from "../core/blame";
import { LOG_FORMAT, parseLogRecords } from "../core/gitLog";
import { isSafeRelPath } from "../core/revUri";
import { isValidSha } from "../core/sanitize";
import { parseShortStat } from "../core/shortstat";
import { BlameService } from "./blameService";
import { discoverRepo, relPath } from "./repository";
import { runGit } from "./run";

export async function locateFile(file: string) {
  const absolute = resolve(file);
  const metadata = await stat(absolute).catch(() => undefined);
  if (metadata?.isDirectory()) throw new Error("Expected a file, not a directory.");
  const info = await discoverRepo(dirname(absolute));
  if (!info) throw new Error("No Git repository found for this file.");
  const path = relPath(info.root, join(info.realDir, basename(absolute)));
  if (!isSafeRelPath(path)) throw new Error("Invalid repository path.");
  return { root: info.root, path, userEmail: info.userEmail, size: metadata?.size };
}

export async function blameLine(
  file: Awaited<ReturnType<typeof locateFile>>,
  line: number,
  contents?: string | Buffer,
) {
  const blame = await new BlameService().getBlame({
    key: file.path,
    repoRoot: file.root,
    relPath: file.path,
    version: 1,
    contents: contents === undefined ? undefined : () => contents,
    restoreBOM:
      contents !== undefined &&
      !(typeof contents === "string"
        ? contents.startsWith("\uFEFF")
        : contents.toString("utf8", 0, 3) === "\uFEFF"),
  });
  if (!blame) {
    if (file.size === undefined) throw new Error("File not found or inaccessible.");
    if (contents === undefined && file.size > 5 * 1024 * 1024)
      throw new Error("File exceeds 5 MiB.");
    throw new Error("No blame available. Check that the file is tracked or retry the query.");
  }
  const found = lineBlameAt(blame, line);
  if (!found) throw new Error("Line is outside the file.");
  return found;
}

export async function fileLog(root: string, path: string) {
  if (!isSafeRelPath(path)) throw new Error("Invalid repository path.");
  return parseLogRecords(
    await runGit(
      ["log", "--follow", "-n", "200", `--format=${LOG_FORMAT}`, "--name-status", "--", path],
      { cwd: root },
    ),
  );
}

export async function inspectCommit(root: string, sha: string) {
  if (!isValidSha(sha)) throw new Error("Expected a commit SHA.");
  const output = await runGit(
    [
      "show",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--no-notes",
      "--shortstat",
      "--first-parent",
      "-m",
      "--format=%H%x00%an%x00%ae%x00%at%x00%B%x00",
      `${sha}^{commit}`,
      "--",
    ],
    { cwd: root },
  );
  const [id, author, authorEmail, time, message, stat] = output.split("\0");
  if (!id || !isValidSha(id) || message === undefined) throw new Error("No commit found.");
  return {
    sha: id,
    author,
    authorEmail,
    authorTime: Number(time),
    message: message.trimEnd(),
    stat: parseShortStat(stat ?? ""),
  };
}
