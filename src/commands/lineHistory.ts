import * as vscode from "vscode";
import { lineLog } from "../git/lineLog";
import { isUncommittedSha } from "../core/blame";
import type { Services } from "../services";
import { commitItems } from "./commitPick";
import { resolveTarget } from "./lineActions";

export async function lineHistory(services: Services, arg: unknown): Promise<void> {
  const target = await resolveTarget(services, arg);
  if (!target || isUncommittedSha(target.sha)) {
    void vscode.window.showInformationMessage("Gitective: no history for this line yet.");
    return;
  }
  const { repoRoot, relPath, origLine, line, sha } = target;

  const entries = await lineLog(repoRoot, relPath, origLine, sha);
  if (entries.length === 0) {
    void vscode.window.showInformationMessage("Gitective: no history for this line yet.");
    return;
  }

  const picked = await vscode.window.showQuickPick(commitItems(entries), {
    title: `Line ${line} · ${relPath}`,
    placeHolder: "Every commit that touched this line, newest first",
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!picked) return;
  const change = picked.entry.changes?.[0];
  await vscode.commands.executeCommand("gitective.commitMenu", {
    repoRoot,
    sha: picked.entry.sha,
    relPath: change?.path ?? relPath,
    workingPath: target.workingPath ?? relPath,
    change,
    line,
  });
}
