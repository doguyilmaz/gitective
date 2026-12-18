import * as vscode from "vscode";
import { getConfig } from "../config";
import type { LineBlame } from "../core/blame";
import { lineBlameAt } from "../core/blame";
import { hunkForLine, lineAtInHunk, parseUnifiedDiff, type Hunk } from "../core/hunk";
import type { DocContext } from "../docContext";
import { contextForDocument } from "../docContext";
import { trimOutputs } from "../git/outputCache";
import { GitError, runGit } from "../git/run";
import { detailsFor, trusted } from "../hover/model";
import { shortSha } from "../core/sanitize";
import { targetFor } from "../commands/lineActions";
import { commandUri, renderChanges, renderDetails } from "../hover/render";
import { log } from "../log";
import type { Services } from "../services";

const DIFF_CACHE_LIMIT = 32;
const MAX_DIFF_CHARS = 8 * 1024 * 1024;

interface DiffEntry {
  promise: Promise<Hunk[] | undefined>;
  outputLength: number;
}

interface ResolvedLine {
  ctx: DocContext;
  found: LineBlame;
}

async function resolveLine(
  services: Services,
  doc: vscode.TextDocument,
  position: vscode.Position,
  token: vscode.CancellationToken,
): Promise<ResolvedLine | undefined> {
  const cfg = getConfig();
  if (!cfg.hoverEnabled) return undefined;
  if (cfg.hoverTrigger === "annotation" && !overAnnotation(doc, position, cfg.inlineEnabled))
    return undefined;
  const ctx = await contextForDocument(doc, services.resolver);
  if (!ctx || token.isCancellationRequested) return undefined;
  const blame = await services.blame.getBlame(ctx.req);
  if (!blame || token.isCancellationRequested || doc.version !== ctx.req.version) return undefined;
  const found = lineBlameAt(blame, position.line + 1);
  return found && { ctx, found };
}

// annotation mode: only the current line, and only past the end of its text
// (where the inline blame renders); anywhere on the line when inline is off
function overAnnotation(
  doc: vscode.TextDocument,
  position: vscode.Position,
  inlineEnabled: boolean,
): boolean {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document !== doc) return false;
  if (position.line !== editor.selection.active.line) return false;
  if (!inlineEnabled) return true;
  return position.character >= doc.lineAt(position.line).range.end.character;
}

export class BlameHoverProvider implements vscode.HoverProvider {
  constructor(private readonly services: Services) {}

  async provideHover(
    doc: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Hover | undefined> {
    const resolved = await resolveLine(this.services, doc, position, token);
    if (!resolved) return undefined;
    const { ctx, found } = resolved;
    const cfg = getConfig();

    const model = await detailsFor(this.services, ctx, found, cfg.hoverAvatars);
    if (token.isCancellationRequested || doc.version !== ctx.req.version) return undefined;

    return new vscode.Hover(
      trusted(renderDetails(model, { format: cfg.hoverFormat, showBody: cfg.hoverShowBody })),
      doc.lineAt(position.line).range,
    );
  }
}

// a second, independent provider: its result renders as a separate hover
// section with its own copy scope
export class BlameChangesHoverProvider implements vscode.HoverProvider {
  private readonly diffCache = new Map<string, DiffEntry>();

  constructor(private readonly services: Services) {}

  async provideHover(
    doc: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Hover | undefined> {
    const resolved = await resolveLine(this.services, doc, position, token);
    if (!resolved || resolved.found.commit.isUncommitted) return undefined;
    const { ctx, found } = resolved;
    const cfg = getConfig();

    const diffLine = cfg.hoverShowChanges ? await this.diffLineFor(ctx, found) : undefined;
    if (token.isCancellationRequested || doc.version !== ctx.req.version) return undefined;

    const target = targetFor(ctx, found);
    const changes = commandUri("gitective.compareWithPrevious", target);
    return new vscode.Hover(
      trusted(
        renderChanges(
          {
            sha: shortSha(target.sha),
            previousShortSha: target.previousSha && shortSha(target.previousSha),
            links: { changes },
          },
          diffLine,
        ),
      ),
      doc.lineAt(position.line).range,
    );
  }

  private async diffLineFor(ctx: DocContext, found: LineBlame): Promise<string | undefined> {
    const diff = await this.diffFor(ctx.req.repoRoot, found.commit.sha, found.commit.filename);
    if (!diff) return undefined;
    const hunk = hunkForLine(diff, found.line.origLine);
    return hunk && lineAtInHunk(hunk, found.line.origLine);
  }

  // shared cached promise: never bound to one hover's cancellation signal;
  // -m --first-parent keeps merge commits parseable as plain unified diffs
  private diffFor(repoRoot: string, sha: string, path: string): Promise<Hunk[] | undefined> {
    const key = JSON.stringify([repoRoot, sha, path]);
    const cached = this.diffCache.get(key);
    if (cached) {
      this.diffCache.delete(key);
      this.diffCache.set(key, cached);
      return cached.promise;
    }
    const promise = runGit(
      [
        "show",
        sha,
        "-m",
        "--first-parent",
        "--format=",
        "--unified=3",
        "--no-color",
        "--no-ext-diff",
        "--",
        path,
      ],
      { cwd: repoRoot },
    )
      .then((output) => {
        if (this.diffCache.get(key) === entry) {
          entry.outputLength = output.length;
          trimOutputs(this.diffCache, MAX_DIFF_CHARS);
        }
        return parseUnifiedDiff(output);
      })
      .catch((error: unknown) => {
        if (this.diffCache.get(key) === entry) this.diffCache.delete(key);
        if (error instanceof GitError) log().warn(`hover changes: ${error.message}`);
        return undefined;
      });
    const entry: DiffEntry = { promise, outputLength: 0 };
    this.diffCache.set(key, entry);
    while (this.diffCache.size > DIFF_CACHE_LIMIT) {
      const oldest = this.diffCache.keys().next().value;
      if (oldest === undefined) break;
      this.diffCache.delete(oldest);
    }
    return promise;
  }
}
