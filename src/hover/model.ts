import * as vscode from "vscode";
import type { Services } from "../services";
import type { AvatarInfo } from "../avatarCache";
import { targetFor } from "../commands/lineActions";
import { getConfig } from "../config";
import type { LineBlame } from "../core/blame";
import { messageBody } from "../core/gitLog";
import { templateValuesFor } from "../core/render";
import { shortSha } from "../core/sanitize";
import { parseShortStat, type ShortStat } from "../core/shortstat";
import { parseSignature, type Signature } from "../core/signature";
import type { DocContext } from "../docContext";
import { GitError, runGit } from "../git/run";
import { log } from "../log";
import { commitUrl, hostLabel, type Remote } from "../core/remote";
import { cardAvatar } from "./avatar";
import { commandUri, type HoverModel } from "./render";

export const TRUSTED_COMMANDS = [
  "gitective.copySha",
  "gitective.compareWithPrevious",
  "gitective.compareWithWorking",
  "gitective.openAtRevision",
  "gitective.fileHistory",
  "gitective.lineHistory",
  "gitective.commitMenu",
  "gitective.inspectCommit",
  "workbench.action.openSettings",
];

const CACHE_LIMIT = 32;

export interface CommitInfo {
  body?: string;
  stat?: ShortStat;
  signature?: Signature;
}

// body, shortstat and signature status in one git call, cached per commit;
// %G? shells out to gpg, which is why this is never done on the HUD path first
class CommitInfoCache {
  private readonly cache = new Map<string, Promise<CommitInfo>>();

  get(repoRoot: string, sha: string): Promise<CommitInfo> {
    const key = `${repoRoot} ${sha}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const promise = runGit(
      ["show", "--shortstat", "-m", "--first-parent", "--format=%G?%x1f%GS%x1f%GK%x1f%B%x1e", sha],
      { cwd: repoRoot },
    ).then(
      (out) => {
        const end = out.lastIndexOf("\x1e");
        const record = out.slice(0, end);
        const rest = out.slice(end + 1);
        const first = record.indexOf("\x1f");
        const second = record.indexOf("\x1f", first + 1);
        const third = record.indexOf("\x1f", second + 1);
        const code = record.slice(0, first);
        const signer = record.slice(first + 1, second);
        const keyId = record.slice(second + 1, third);
        return {
          body: messageBody(record.slice(third + 1)) || undefined,
          stat: parseShortStat(rest),
          signature: parseSignature(code, signer, keyId),
        };
      },
      (error: unknown) => {
        this.cache.delete(key);
        if (error instanceof GitError) log().warn(`commit info: ${error.message}`);
        return {};
      },
    );
    this.cache.set(key, promise);
    while (this.cache.size > CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return promise;
  }
}

const commitInfo = new CommitInfoCache();

export async function detailsFor(
  services: Services,
  ctx: DocContext,
  found: LineBlame,
  avatars: boolean,
): Promise<HoverModel> {
  const { commit } = found;
  const { repoRoot } = ctx.req;
  const name = commit.isUncommitted ? (ctx.userName ?? "You") : commit.author;
  const email = commit.isUncommitted ? (ctx.userEmail ?? "") : commit.authorEmail;
  const ref = commit.isUncommitted ? undefined : { repoRoot, sha: commit.sha };
  const [image, info, remote] = await Promise.all([
    avatars ? cardAvatar(services.avatars.avatarFor(name, email, ref), name, email) : undefined,
    commit.isUncommitted ? {} : commitInfo.get(repoRoot, commit.sha),
    commit.isUncommitted ? undefined : services.remotes.remoteFor(repoRoot),
  ]);
  return modelFor(ctx, found, info, image, remote);
}

function modelFor(
  ctx: DocContext,
  found: LineBlame,
  info: CommitInfo,
  avatar?: AvatarInfo,
  remote?: Remote,
): HoverModel {
  const cfg = getConfig();
  const target = targetFor(ctx, found);
  const values = templateValuesFor(found.commit, {
    userEmail: ctx.userEmail,
    maxLength: Number.MAX_SAFE_INTEGER,
    locale: vscode.env.language,
    dateStyle: cfg.dateStyle,
  });
  return {
    ...values,
    authorUrl: avatar?.profileUrl,
    signature: info.signature && { status: info.signature.status, label: info.signature.label },
    body: info.body,
    previousShortSha: target.previousSha ? shortSha(target.previousSha) : undefined,
    avatarSrc: avatar?.dataUri,
    isUncommitted: found.commit.isUncommitted,
    stat: info.stat,
    remote: remote && {
      label: hostLabel(remote.host),
      url: commitUrl(remote, found.commit.sha),
      icon: remote.host === "github" ? "github" : "link-external",
    },
    links: {
      copySha: commandUri("gitective.copySha", target),
      inspect: commandUri("gitective.inspectCommit", {
        repoRoot: target.repoRoot,
        sha: target.sha,
      }),
      settings: commandUri("workbench.action.openSettings", "gitective"),
      changes: commandUri("gitective.compareWithPrevious", target),
      changesWorking: commandUri("gitective.compareWithWorking", target),
      open: commandUri("gitective.openAtRevision", target),
      history: commandUri("gitective.fileHistory", target),
      lineHistory: commandUri("gitective.lineHistory", target),
      menu: commandUri("gitective.commitMenu", target),
    },
  };
}

export function trusted(markdown: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString(markdown, true);
  md.isTrusted = { enabledCommands: TRUSTED_COMMANDS };
  md.supportHtml = true;
  return md;
}
