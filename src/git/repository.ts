import { realpath } from "node:fs/promises";
import { relative, sep } from "node:path";
import { GitError, runGit } from "./run";

export interface RepoInfo {
  root: string;
  realDir: string;
  userName?: string;
  userEmail?: string;
}

interface CacheEntry {
  promise: Promise<RepoInfo | undefined>;
  negativeAt?: number;
}

const NEGATIVE_TTL_MS = 30_000;

async function identity(root: string): Promise<Pick<RepoInfo, "userName" | "userEmail">> {
  try {
    const raw = await runGit(["config", "--null", "--get-regexp", "^user\\.(name|email)$"], {
      cwd: root,
    });
    const result: Pick<RepoInfo, "userName" | "userEmail"> = {};
    for (const record of raw.split("\0")) {
      const [key, value] = record.split("\n");
      if (key === "user.name") result.userName = value?.trim() || undefined;
      if (key === "user.email") result.userEmail = value?.trim() || undefined;
    }
    return result;
  } catch (error) {
    if (error instanceof GitError) return {};
    throw error;
  }
}

// rev-parse returns a symlink-resolved root, so resolve the queried dir the
// same way or relative paths computed against the root escape the repo
export async function discoverRepo(
  dir: string,
  identities = new Map<string, ReturnType<typeof identity>>(),
): Promise<RepoInfo | undefined> {
  const realDir = await realpath(dir).catch(() => undefined);
  if (!realDir) return undefined;
  const root = (await runGit(["rev-parse", "--show-toplevel"], { cwd: realDir })).replace(
    /\r?\n$/,
    "",
  );
  if (!root) return undefined;
  let user = identities.get(root);
  if (!user) {
    user = identity(root).catch((error) => {
      identities.delete(root);
      throw error;
    });
    identities.set(root, user);
  }
  return { root, realDir, ...(await user) };
}

export class RepoResolver {
  private readonly identities = new Map<string, ReturnType<typeof identity>>();
  private cache = new Map<string, CacheEntry>();

  constructor(
    private readonly onDiscovered?: (info: RepoInfo) => void,
    private readonly negativeTtlMs = NEGATIVE_TTL_MS,
  ) {}

  repoForDir(dir: string): Promise<RepoInfo | undefined> {
    const cached = this.cache.get(dir);
    if (cached) {
      const expired =
        cached.negativeAt !== undefined && Date.now() - cached.negativeAt > this.negativeTtlMs;
      if (!expired) return cached.promise;
      this.cache.delete(dir);
    }

    const entry: CacheEntry = {
      promise: discoverRepo(dir, this.identities)
        .catch((error) => {
          // Background editor lookups stay quiet when Git is unavailable.
          if (error instanceof GitError) return undefined;
          throw error;
        })
        .then((info) => {
          if (info) this.onDiscovered?.(info);
          else entry.negativeAt = Date.now();
          return info;
        })
        .catch((error) => {
          this.cache.delete(dir);
          throw error;
        }),
    };
    this.cache.set(dir, entry);
    return entry.promise;
  }

  invalidate(): void {
    this.cache.clear();
    this.identities.clear();
  }
}

export function relPath(root: string, absPath: string): string {
  return relative(root, absPath).split(sep).join("/");
}
