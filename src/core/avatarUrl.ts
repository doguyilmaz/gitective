import { createHash } from "node:crypto";

const NOREPLY_ID_RE = /^(\d+)\+([a-z0-9-]+)@users\.noreply\.github\.com$/;
const NOREPLY_USER_RE = /^([a-z0-9-]+)@users\.noreply\.github\.com$/;

export function githubLoginFromEmail(email: string): string | undefined {
  const normalized = email.trim().toLowerCase();
  return NOREPLY_ID_RE.exec(normalized)?.[2] ?? NOREPLY_USER_RE.exec(normalized)?.[1];
}

export function avatarUrlCandidates(email: string, size = 64): string[] {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) return [];

  const byId = NOREPLY_ID_RE.exec(normalized);
  if (byId) return [`https://avatars.githubusercontent.com/u/${byId[1]}?s=${size}&v=4`];
  const byUser = NOREPLY_USER_RE.exec(normalized);
  if (byUser) return [`https://avatars.githubusercontent.com/${byUser[1]}?s=${size}`];

  const hash = createHash("sha256").update(normalized).digest("hex");
  return [`https://www.gravatar.com/avatar/${hash}?s=${size}&d=404`];
}
