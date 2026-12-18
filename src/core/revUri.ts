import { isValidSha } from "./sanitize";

export const EMPTY_SHA = "EMPTY";

export interface RevRef {
  repoRoot: string;
  sha: string;
  relPath: string;
  // --follow walks back from the current path, even in a pre-rename snapshot.
  workingPath?: string;
  // The empty side of a deletion has no blob but still anchors history.
  deletedAt?: string;
}

export function encodeRevQuery(ref: RevRef): string {
  const { repoRoot, sha, relPath, workingPath, deletedAt } = ref;
  return JSON.stringify({
    repoRoot,
    sha,
    relPath,
    ...(workingPath !== relPath && { workingPath }),
    deletedAt,
  });
}

export function decodeRevQuery(query: string): RevRef | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(query);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const { repoRoot, sha, relPath, workingPath, deletedAt } = parsed as Record<string, unknown>;
  if (typeof repoRoot !== "string" || typeof sha !== "string" || typeof relPath !== "string") {
    return undefined;
  }
  if (sha !== EMPTY_SHA && !isValidSha(sha)) return undefined;
  if (!isSafeRelPath(relPath)) return undefined;
  const ref: RevRef = { repoRoot, sha, relPath };
  if (workingPath !== undefined) {
    if (typeof workingPath !== "string" || !isSafeRelPath(workingPath)) return undefined;
    ref.workingPath = workingPath;
  }
  if (deletedAt !== undefined) {
    if (sha !== EMPTY_SHA || typeof deletedAt !== "string" || !isValidSha(deletedAt))
      return undefined;
    ref.deletedAt = deletedAt;
  }
  return ref;
}

export function isSafeRelPath(relPath: string): boolean {
  return (
    !!relPath &&
    !/^(?:[a-z]:)?[/\\]/i.test(relPath) &&
    (process.platform !== "win32" || !/^[a-z]:/i.test(relPath)) &&
    !relPath.includes("\0") &&
    !relPath.split(/[/\\]/).includes("..")
  );
}
