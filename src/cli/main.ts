import { parseArgs, stripVTControlCharacters } from "node:util";
import { version } from "../../package.json";
import { templateValuesFor } from "../core/render";
import { shortSha, isValidSha } from "../core/sanitize";
import { renderTemplate } from "../core/template";
import { formatDate } from "../core/time";
import { lineLog } from "../git/lineLog";
import { blameLine, fileLog, inspectCommit, locateFile } from "../git/queries";
import { isSafeRelPath } from "../core/revUri";
import { runGit, GitError } from "../git/run";

const usage = `Gitective ${version}
  gitective blame FILE LINE [--format TEMPLATE]
  gitective history FILE [LINE]
  gitective inspect FILE LINE
  gitective inspect SHA
  gitective changes FILE LINE --json

Lines start at 1. Use --stdin to read unsaved bytes in the file encoding for a line query.
Use --zed=line or --zed=file to read the path and optional row from Zed.
Use --json for structured output. Use -- before paths starting with a dash.
Template fields: author, authorEmail, date, ago, agoOrDate, sha, message.
Example: gitective blame app.ts 5 --format '\${author} · \${message}'`;

async function readBuffer() {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 5 * 1024 * 1024) throw new Error("Input exceeds 5 MiB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

// Commit text must never send terminal controls to an editor or shell.
function plain(value: string) {
  return stripVTControlCharacters(value)
    .replace(/\p{Bidi_Control}/gu, "")
    .replace(/\r\n/g, "\n")
    .replace(/[\p{Cc}]/gu, (c) => (c === "\n" || c === "\t" ? c : ""));
}

// Keep structured values lossless without displaying direction overrides in a terminal.
function json(value: unknown) {
  return JSON.stringify(value).replace(
    /\p{Bidi_Control}/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

async function snapshot(root: string, sha: string, path: string) {
  if (!isValidSha(sha) || !isSafeRelPath(path)) throw new Error("Invalid file revision.");
  const text = await runGit(["cat-file", "blob", `${sha}:${path}`], { cwd: root });
  if (text.includes("\0") || Buffer.byteLength(text) > 5 * 1024 * 1024)
    throw new Error("Changes require a text file of at most 5 MiB.");
  return { label: shortSha(sha), text };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      json: { type: "boolean" },
      zed: { type: "string" },
      stdin: { type: "boolean" },
      format: { type: "string" },
    },
  });
  if (values.version) return version;
  if (values.help || process.argv.length === 2) return usage;
  // Zed runs tasks through a shell. Keep the file name out of the command string.
  if (values.zed !== undefined) {
    const { ZED_FILE, ZED_ROW } = process.env;
    if (
      positionals.length !== 1 ||
      !ZED_FILE ||
      (values.zed !== "line" && !(values.zed === "file" && positionals[0] === "history"))
    ) {
      throw new Error("Select a saved file in Zed and run a Gitective task.");
    }
    positionals.push(ZED_FILE);
    if (values.zed === "line") positionals.push(ZED_ROW ?? "");
  }
  const [command, path, row] = positionals;
  if (
    !command ||
    !["blame", "history", "inspect", "changes"].includes(command) ||
    !path ||
    positionals.length > 3
  )
    throw new Error("Invalid arguments. Run gitective --help.");
  if (values.format !== undefined && (values.json || command !== "blame"))
    throw new Error("--format requires blame without --json.");
  if (command === "changes" && !values.json)
    throw new Error("The changes command requires --json.");
  if (values.stdin && !row) throw new Error("--stdin requires a file and line.");

  const showCommit = async (root: string, sha: string) => {
    const detail = await inspectCommit(root, sha);
    if (values.json) return json(detail);
    const { stat } = detail;
    const summary = stat
      ? `\n\n${stat.files} ${stat.files === 1 ? "file" : "files"} changed  +${stat.insertions} −${stat.deletions}`
      : "";
    return `${detail.sha}\n${detail.author} · ${formatDate(detail.authorTime)}\n\n${detail.message}${summary}`;
  };
  if (command === "inspect" && row === undefined) return showCommit(process.cwd(), path);

  const line = Number(row);
  if (
    (row !== undefined || command !== "history") &&
    (!row || !/^[1-9]\d*$/.test(row) || !Number.isSafeInteger(line))
  )
    throw new Error("Expected a positive line number.");
  const file = await locateFile(path);
  const found = row
    ? await blameLine(file, line, values.stdin ? await readBuffer() : undefined)
    : undefined;
  if (found) {
    const { commit } = found;
    if (command === "blame") {
      if (values.json) return json(found);
      const fields = templateValuesFor(commit, { userEmail: file.userEmail, maxLength: 240 });
      return renderTemplate(
        values.format ?? "\${sha} · \${author} · \${agoOrDate}\n\${message}",
        fields,
      );
    }
    if (command === "changes") {
      const prev = commit.previous;
      const [before, after] = await Promise.all([
        prev ? snapshot(file.root, prev.sha, prev.path) : { label: "New file", text: "" },
        commit.isUncommitted ? null : snapshot(file.root, commit.sha, commit.filename),
      ]);
      return json({ before, after });
    }
    if (commit.isUncommitted) throw new Error("This line has uncommitted changes.");
    if (command === "inspect") return showCommit(file.root, commit.sha);
  }
  const entries = found
    ? await lineLog(file.root, found.commit.filename, found.line.origLine, found.commit.sha)
    : await fileLog(file.root, file.path);
  if (values.json) return json(entries);
  return (
    entries
      .map(
        (entry) =>
          `${shortSha(entry.sha)}  ${entry.author} · ${formatDate(entry.authorTime)}\n         ${entry.subject}`,
      )
      .join("\n") || "No history found."
  );
}

main().then(
  (value) => process.stdout.write(plain(value) + "\n"),
  (error: unknown) => {
    let message = error instanceof Error ? error.message : "Unexpected error.";
    if (error instanceof GitError) {
      if (error.spawnCode === "ENOENT") message = "Git was not found on PATH.";
      else if (error.timedOut) message = "Git timed out. Try again with a smaller query.";
      else if (error.stderr.includes("not a git repository"))
        message = "Run this command inside a Git repository.";
      else message = "Git could not complete the query. Check the repository and revision.";
    }
    process.stderr.write(`Gitective: ${plain(message)}\n`);
    process.exitCode = 1;
  },
);
