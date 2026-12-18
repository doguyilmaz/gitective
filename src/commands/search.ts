import * as vscode from "vscode";
import type { LogEntry } from "../core/gitLog";
import { LOG_FORMAT, parseLogRecords } from "../core/gitLog";
import { isValidSha } from "../core/sanitize";
import { contextForDocument } from "../docContext";
import { GitError, runGit } from "../git/run";
import { log } from "../log";
import type { Services } from "../services";
import type { CommitPickItem } from "./commitPick";
import { commitItems } from "./commitPick";

const SEARCH_LIMIT = 50;
const SEARCH_DEBOUNCE_MS = 250;

async function currentRepoRoot(services: Services): Promise<string | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const ctx = await contextForDocument(editor.document, services.resolver);
    if (ctx) return ctx.req.repoRoot;
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    if (folder.uri.scheme !== "file") continue;
    const info = await services.resolver.repoForDir(folder.uri.fsPath);
    if (info) return info.root;
  }
  return undefined;
}

async function queryCommits(
  repoRoot: string,
  value: string,
  signal: AbortSignal,
): Promise<LogEntry[]> {
  const opts = { cwd: repoRoot, signal };
  const base = ["log", "-n", String(SEARCH_LIMIT), `--format=${LOG_FORMAT}`];
  if (!value) {
    return parseLogRecords(await runGit(base, opts));
  }
  if (value.startsWith("@")) {
    const author = value.slice(1);
    if (!author) return parseLogRecords(await runGit(base, opts));
    return parseLogRecords(
      await runGit(
        [...base, "--regexp-ignore-case", "--fixed-strings", `--author=${author}`],
        opts,
      ),
    );
  }

  const results: LogEntry[] = [];
  if (isValidSha(value)) {
    try {
      results.push(
        ...parseLogRecords(
          await runGit(["log", "-1", `--format=${LOG_FORMAT}`, value, "--"], opts),
        ),
      );
    } catch (error) {
      if (signal.aborted || !(error instanceof GitError)) throw error;
    }
  }
  const grepped = parseLogRecords(
    await runGit([...base, "--regexp-ignore-case", "--fixed-strings", `--grep=${value}`], opts),
  );
  const seen = new Set(results.map((entry) => entry.sha));
  for (const entry of grepped) {
    if (!seen.has(entry.sha)) results.push(entry);
  }
  return results;
}

export async function searchCommits(services: Services): Promise<void> {
  const repoRoot = await currentRepoRoot(services);
  if (!repoRoot) {
    void vscode.window.showInformationMessage("Gitective: no git repository found.");
    return;
  }

  const picker = vscode.window.createQuickPick<CommitPickItem>();
  picker.placeholder = "Search commit messages, @author, or paste a sha";
  picker.matchOnDescription = true;
  picker.matchOnDetail = true;

  let current: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const load = async (value: string): Promise<void> => {
    current = new AbortController();
    const { signal } = current;
    picker.busy = true;
    try {
      const entries = await queryCommits(repoRoot, value.trim(), signal);
      if (signal.aborted) return;
      picker.items = commitItems(entries);
    } catch (error) {
      if (signal.aborted) return;
      log().error(`search: ${error instanceof Error ? error.message : String(error)}`);
      picker.items = [];
    } finally {
      if (!signal.aborted) picker.busy = false;
    }
  };

  picker.onDidChangeValue((value) => {
    current?.abort();
    if (timer) clearTimeout(timer);
    picker.items = [];
    picker.busy = true;
    timer = setTimeout(() => void load(value), SEARCH_DEBOUNCE_MS);
  });
  picker.onDidAccept(() => {
    const item = picker.selectedItems[0];
    if (!item) return;
    picker.hide();
    void vscode.commands.executeCommand("gitective.commitMenu", { repoRoot, sha: item.entry.sha });
  });
  picker.onDidHide(() => {
    current?.abort();
    if (timer) clearTimeout(timer);
    picker.dispose();
  });

  picker.show();
  void load("");
}
