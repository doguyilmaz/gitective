import * as vscode from "vscode";
import { readAvatar, readLimited } from "./core/avatarResponse";
import { avatarDataUri } from "./core/avatar";
import { avatarUrlCandidates, githubLoginFromEmail } from "./core/avatarUrl";
import { isValidSha } from "./core/sanitize";
import { log } from "./log";
import type { AvatarDiskCache, AvatarInfo } from "./avatarCache";
import type { RemoteResolver } from "./git/remotes";

const FETCH_TIMEOUT_MS = 2500;
const CACHE_LIMIT = 64;
const AVATAR_SIZE = 64;
const AVATAR_TTL_MS = 60 * 60_000;

export interface CommitRef {
  repoRoot: string;
  sha: string;
}

// Distinguish a missing avatar from a temporary network failure.
async function fetchImageAsDataUri(url: string): Promise<string | null | undefined> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "User-Agent": "gitective-vscode" },
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  return readAvatar(response);
}

const FAILURES_BEFORE_TRIP = 3;
const TRIP_COOLDOWN_MS = 5 * 60 * 1000;

export class AvatarService {
  private readonly cache = new Map<string, { promise: Promise<AvatarInfo>; expires: number }>();
  private failures = 0;
  private trippedUntil = 0;

  constructor(
    private readonly remotes: RemoteResolver,
    private readonly disk: AvatarDiskCache,
  ) {}

  private get tripped(): boolean {
    return Date.now() < this.trippedUntil;
  }

  avatarFor(name: string, email: string, commit?: CommitRef): Promise<AvatarInfo> {
    const key = `${name}\n${email}`;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.promise;
    const entry = {
      expires: Infinity,
      promise: this.resolve(name, email, commit).then(
        (result) => {
          entry.expires = Date.now() + result.ttl;
          return result.info;
        },
        (error: unknown) => {
          if (this.cache.get(key) === entry) this.cache.delete(key);
          throw error;
        },
      ),
    };
    this.cache.set(key, entry);
    if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
    return entry.promise;
  }

  // memory → fresh disk copy → network → stale disk copy → initials
  private async resolve(
    name: string,
    email: string,
    commit?: CommitRef,
  ): Promise<{ info: AvatarInfo; ttl: number }> {
    const diskKey = email || name;
    const stored = await this.disk.get(diskKey);
    if (stored?.fresh) return { info: stored.info, ttl: AVATAR_TTL_MS };
    const fetched = this.tripped ? undefined : await this.fetchRemote(email, commit);
    if (fetched) {
      void this.disk.set(diskKey, fetched);
      return { info: fetched, ttl: AVATAR_TTL_MS };
    }
    return {
      info: stored?.info ?? { dataUri: avatarDataUri(name, email) },
      ttl: fetched === null ? AVATAR_TTL_MS : TRIP_COOLDOWN_MS,
    };
  }

  private async fetchRemote(
    email: string,
    commit?: CommitRef,
  ): Promise<AvatarInfo | null | undefined> {
    const login = githubLoginFromEmail(email);
    const fromApi = !login && commit && (await this.fromGitHubApi(commit).catch(() => undefined));
    if (fromApi) return fromApi;
    for (const url of avatarUrlCandidates(email, AVATAR_SIZE)) {
      if (this.tripped) break;
      try {
        const image = await fetchImageAsDataUri(url);
        if (image === null) return null;
        if (image) {
          this.failures = 0;
          return { dataUri: image, ...(login && { profileUrl: `https://github.com/${login}` }) };
        }
      } catch {
        this.noteFailure();
      }
    }
    return undefined;
  }

  // Pause remote lookups on rate limits or repeated network failures.
  private trip(reason: string): void {
    if (this.tripped) return;
    this.trippedUntil = Date.now() + TRIP_COOLDOWN_MS;
    this.failures = 0;
    log().warn(`avatars: remote lookups paused for five minutes (${reason})`);
  }

  private noteFailure(): void {
    this.failures++;
    if (this.failures >= FAILURES_BEFORE_TRIP) this.trip("network failures");
  }

  // the repo's own commits, resolved by the GitHub API, link private commit
  // emails to real accounts; silent session only, never a sign-in prompt
  private async fromGitHubApi(commit: CommitRef): Promise<AvatarInfo | undefined> {
    if (!isValidSha(commit.sha)) return undefined;
    const remote = await this.remotes.remoteFor(commit.repoRoot);
    if (remote?.host !== "github") return undefined;

    const session = await vscode.authentication
      .getSession("github", ["repo"], { silent: true })
      .then(
        (value) => value,
        () => undefined,
      );

    const response = await fetch(
      `https://api.github.com/repos/${remote.owner}/${remote.repo}/commits/${commit.sha}`,
      {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: "error",
        headers: {
          "User-Agent": "gitective-vscode",
          Accept: "application/vnd.github+json",
          ...(session && { Authorization: `Bearer ${session.accessToken}` }),
        },
      },
    );
    if (response.status === 403 || response.status === 429) {
      this.trip(`github api ${response.status}`);
    }
    const bytes = await readLimited(response, 1024 * 1024);
    if (!bytes) return undefined;
    this.failures = 0;
    const body = JSON.parse(bytes.toString("utf8")) as {
      author?: { avatar_url?: string; html_url?: string } | null;
    };
    const avatarUrl = body.author?.avatar_url;
    if (!avatarUrl || !avatarUrl.startsWith("https://avatars.githubusercontent.com/"))
      return undefined;
    const sized = `${avatarUrl}${avatarUrl.includes("?") ? "&" : "?"}s=${AVATAR_SIZE}`;
    const dataUri = await fetchImageAsDataUri(sized);
    if (!dataUri) return undefined;
    const profileUrl = body.author?.html_url;
    return {
      dataUri,
      ...(profileUrl && /^https:\/\/github\.com\/[^/]+$/.test(profileUrl) && { profileUrl }),
    };
  }
}
