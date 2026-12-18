import * as vscode from "vscode";
import type { GitectiveConfig } from "../config";
import { getConfig } from "../config";
import { ageBucket } from "../core/age";
import type { BlameCommit, LineBlame } from "../core/blame";
import { lineBlameAt, UNCOMMITTED_SHA } from "../core/blame";
import { templateValuesFor } from "../core/render";
import { escapeCodicons } from "../core/sanitize";
import type { TemplateValues } from "../core/template";
import { renderTemplate, usesToken } from "../core/template";
import type { DocContext } from "../docContext";
import { BLAMEABLE_SCHEMES, contextForDocument } from "../docContext";
import { detailsFor, trusted } from "../hover/model";
import { renderDetails } from "../hover/render";
import { log } from "../log";
import type { Services } from "../services";

const SELECTION_DEBOUNCE_MS = 75;
const EDIT_DEBOUNCE_MS = 300;
const LARGE_FILE_LINES = 2000;
const LARGE_FILE_EDIT_DEBOUNCE_MS = 1200;
const AGO_REFRESH_MS = 60_000;

function decorationType(color: string): vscode.TextEditorDecorationType {
  return vscode.window.createTextEditorDecorationType({
    after: { color: new vscode.ThemeColor(color), margin: "0 0 0 3ch" },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
}

function uncommittedCommit(): BlameCommit {
  return {
    sha: UNCOMMITTED_SHA,
    author: "You",
    authorEmail: "",
    authorTime: Date.now() / 1000,
    summary: "",
    boundary: false,
    filename: "",
    isUncommitted: true,
  };
}

export class BlameHud implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly plain = decorationType("gitective.inlineBlame.foreground");
  private readonly tinted = [1, 2, 3, 4, 5].map((n) =>
    decorationType(`gitective.inlineBlame.age${n}`),
  );
  private readonly applied = new WeakMap<vscode.TextEditor, vscode.TextEditorDecorationType>();
  private readonly statusItem = vscode.window.createStatusBarItem(
    "gitective.blame",
    vscode.StatusBarAlignment.Right,
    1000,
  );
  private readonly updateSeq = new WeakMap<vscode.TextEditor, number>();
  private readonly timers = new Map<vscode.TextEditor, ReturnType<typeof setTimeout>>();
  private readonly agoTimer: ReturnType<typeof setInterval>;
  private statusTimer?: ReturnType<typeof setTimeout>;
  private readonly userEmails = new WeakMap<vscode.TextDocument, string | undefined>();
  private readonly lastLine = new WeakMap<vscode.TextEditor, number>();
  private seqCounter = 0;
  private statusSeq = 0;

  constructor(private readonly services: Services) {
    this.statusItem.name = "Gitective";
    this.statusItem.command = "gitective.commitMenu";
    this.disposables.push(
      this.plain,
      ...this.tinted,
      this.statusItem,
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        this.hideStatus();
        if (editor) this.schedule(editor, SELECTION_DEBOUNCE_MS);
      }),
      vscode.window.onDidChangeTextEditorSelection(({ textEditor: editor }) => {
        const line = editor.selection.active.line;
        if (this.lastLine.get(editor) === line) return;
        this.lastLine.set(editor, line);
        this.schedule(editor, SELECTION_DEBOUNCE_MS);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => this.onEdit(event)),
    );
    this.agoTimer = setInterval(() => this.onAgoTick(), AGO_REFRESH_MS);
    if (vscode.window.activeTextEditor) void this.update(vscode.window.activeTextEditor);
  }

  refresh(): void {
    for (const editor of vscode.window.visibleTextEditors) void this.update(editor);
  }

  private schedule(editor: vscode.TextEditor, delay: number): void {
    const pending = this.timers.get(editor);
    if (pending) clearTimeout(pending);
    this.timers.set(
      editor,
      setTimeout(() => {
        this.timers.delete(editor);
        void this.update(editor);
      }, delay),
    );
  }

  // while typing, the edited line is uncommitted by definition: show that at
  // once and re-blame the file after the edit burst settles
  private onEdit(event: vscode.TextDocumentChangeEvent): void {
    const doc = event.document;
    if (!event.contentChanges.length) return;
    if (!(BLAMEABLE_SCHEMES as readonly string[]).includes(doc.uri.scheme)) return;
    this.services.blame.invalidateDoc(doc.uri.toString(), true);
    const delay = doc.lineCount > LARGE_FILE_LINES ? LARGE_FILE_EDIT_DEBOUNCE_MS : EDIT_DEBOUNCE_MS;
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document !== doc) continue;
      const line = editor.selection.active.line;
      this.lastLine.set(editor, line);
      const touched = event.contentChanges.some(
        (change) => change.range.start.line <= line && line <= change.range.end.line,
      );
      if (touched) this.showUncommitted(editor, line);
      this.schedule(editor, delay);
    }
  }

  private showUncommitted(editor: vscode.TextEditor, line: number): void {
    const cfg = getConfig();
    if ((!cfg.inlineEnabled && !cfg.statusBarEnabled) || line >= editor.document.lineCount) return;
    const commit = uncommittedCommit();
    const values = templateValuesFor(commit, {
      userEmail: this.userEmails.get(editor.document),
      maxLength: cfg.messageMaxLength,
      locale: vscode.env.language,
      dateStyle: cfg.dateStyle,
    });
    if (cfg.inlineEnabled)
      this.paint(editor, line, renderTemplate(cfg.inlineFormat, values), cfg.inlineAgeTint ? 1 : 0);
    if (cfg.statusBarEnabled && editor === vscode.window.activeTextEditor)
      this.showStatus(cfg, values, commit);
  }

  private onAgoTick(): void {
    const cfg = getConfig();
    const relative = (format: string) => usesToken(format, "ago") || usesToken(format, "agoOrDate");
    if (
      !cfg.statusBarEnabled &&
      !(cfg.inlineEnabled && (cfg.inlineAgeTint || relative(cfg.inlineFormat)))
    )
      return;
    for (const editor of vscode.window.visibleTextEditors) {
      if (!this.timers.has(editor)) void this.update(editor);
    }
  }

  private async update(editor: vscode.TextEditor): Promise<void> {
    try {
      await this.updateUnsafe(editor);
    } catch (error) {
      log().error(`blame hud: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async updateUnsafe(editor: vscode.TextEditor): Promise<void> {
    if (editor.document.isClosed || !vscode.window.visibleTextEditors.includes(editor)) return;
    this.lastLine.set(editor, editor.selection.active.line);
    const seq = ++this.seqCounter;
    this.updateSeq.set(editor, seq);
    const cfg = getConfig();
    // resolved at use time: a slow background update must not steal the
    // status bar from the editor that became active during the awaits
    const isActive = () => vscode.window.activeTextEditor === editor;
    if (!cfg.inlineEnabled && (!cfg.statusBarEnabled || !isActive()))
      return this.clear(editor, isActive());

    const version = editor.document.version;
    const stale = () =>
      this.updateSeq.get(editor) !== seq ||
      editor.document.version !== version ||
      editor.document.isClosed;
    const ctx = await contextForDocument(editor.document, this.services.resolver);
    if (stale()) return;
    this.userEmails.set(editor.document, ctx?.userEmail);
    if (!ctx) return this.clear(editor, isActive());

    const blame = await this.services.blame.getBlame(ctx.req);
    if (stale()) return;

    const found = blame && lineBlameAt(blame, editor.selection.active.line + 1);
    if (!found) return this.clear(editor, isActive());

    const values = templateValuesFor(found.commit, {
      userEmail: ctx.userEmail,
      maxLength: cfg.messageMaxLength,
      locale: vscode.env.language,
      dateStyle: cfg.dateStyle,
    });

    if (cfg.inlineEnabled) {
      const bucket = cfg.inlineAgeTint ? ageBucket(found.commit.authorTime) : 0;
      this.paint(
        editor,
        editor.selection.active.line,
        renderTemplate(cfg.inlineFormat, values),
        bucket,
      );
    } else {
      this.clearDecoration(editor);
    }

    if (!isActive()) return;
    if (!cfg.statusBarEnabled) return this.hideStatus();
    this.showStatus(cfg, values, found.commit);
    this.statusTimer = setTimeout(() => void this.decorateStatus(cfg, found, ctx), 200);
  }

  private paint(editor: vscode.TextEditor, line: number, text: string, bucket: number): void {
    const type =
      bucket === 0 ? this.plain : (this.tinted[bucket - 1] as vscode.TextEditorDecorationType);
    const previous = this.applied.get(editor);
    if (previous && previous !== type) editor.setDecorations(previous, []);
    const lineEnd = editor.document.lineAt(line).range.end;
    editor.setDecorations(type, [
      {
        range: new vscode.Range(lineEnd, lineEnd),
        renderOptions: { after: { contentText: text } },
      },
    ]);
    this.applied.set(editor, type);
  }

  private showStatus(cfg: GitectiveConfig, values: TemplateValues, commit: BlameCommit): void {
    this.cancelStatus();
    const safe: TemplateValues = {
      ...values,
      author: escapeCodicons(values.author),
      authorEmail: escapeCodicons(values.authorEmail),
      message: escapeCodicons(values.message),
    };
    this.statusItem.text = renderTemplate(cfg.statusBarFormat, safe);
    this.statusItem.tooltip = cfg.statusBarTooltipFormat
      ? renderTemplate(cfg.statusBarTooltipFormat, values)
      : commit.isUncommitted
        ? "Uncommitted changes · click for the commit menu"
        : `${values.author}, ${values.date}\n${commit.summary}\n${commit.sha}\n\nClick for the commit menu`;
    this.statusItem.show();
  }

  private cancelStatus(): void {
    clearTimeout(this.statusTimer);
    this.statusSeq++;
  }

  private hideStatus(): void {
    this.cancelStatus();
    this.statusItem.hide();
  }

  // the same card as the hover, rendered into the status bar tooltip once the
  // avatar and commit details are in; a newer line cancels a slower older one
  private async decorateStatus(
    cfg: GitectiveConfig,
    found: LineBlame,
    ctx: DocContext,
  ): Promise<void> {
    const seq = this.statusSeq;
    try {
      const model = await detailsFor(this.services, ctx, found, cfg.hoverAvatars);
      if (seq !== this.statusSeq) return;
      this.statusItem.tooltip = trusted(
        renderDetails(model, {
          variant: "commit",
          format: cfg.statusBarTooltipFormat,
          showBody: cfg.hoverShowBody,
        }),
      );
    } catch (error) {
      log().warn(`status tooltip: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private clearDecoration(editor: vscode.TextEditor): void {
    const previous = this.applied.get(editor);
    if (previous) editor.setDecorations(previous, []);
    this.applied.delete(editor);
  }

  private clear(editor: vscode.TextEditor, isActive: boolean): void {
    this.clearDecoration(editor);
    if (isActive) this.hideStatus();
  }

  dispose(): void {
    this.cancelStatus();
    clearInterval(this.agoTimer);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const disposable of this.disposables) disposable.dispose();
  }
}
