import { access, open, stat } from "node:fs/promises";
import { join } from "node:path";
import { parseIncremental, type FileBlame } from "../core/blame";
import { isValidSha } from "../core/sanitize";
import { trimOutputs } from "./outputCache";
import { GitError, runGit } from "./run";

export interface BlameRequest {
  key: string;
  version: number;
  repoRoot: string;
  relPath: string;
  contents?: () => string | Uint8Array | PromiseLike<Uint8Array>;
  restoreBOM?: boolean;
  sha?: string;
}

interface CacheEntry {
  version: number;
  repoRoot: string;
  sha?: string;
  buffered: boolean;
  retryAt?: number;
  controller: AbortController;
  outputLength: number;
  promise: Promise<FileBlame | undefined>;
}

const TIMEOUT_BACKOFF_MS = 30_000;
const CACHE_LIMIT = 32;
const MAX_CACHED_CHARS = 8 * 1024 * 1024;
const MAX_CONTENTS_BYTES = 5 * 1024 * 1024;
const IGNORE_REVS_FILE = ".git-blame-ignore-revs";

async function hasUtf8BOM(path: string): Promise<boolean> {
  const file = await open(path, "r");
  try {
    const prefix = Buffer.alloc(3);
    await file.read(prefix, 0, 3, 0);
    return prefix.toString("utf8") === "\uFEFF";
  } finally {
    await file.close();
  }
}

export interface BlameOptions {
  ignoreWhitespace: boolean;
  ignoreRevsFile: boolean;
}

export class BlameService {
  private cache = new Map<string, CacheEntry>();
  private options: BlameOptions = { ignoreWhitespace: false, ignoreRevsFile: true };

  constructor(private readonly maxCachedChars = MAX_CACHED_CHARS) {}

  configure(options: BlameOptions): void {
    if (
      options.ignoreWhitespace === this.options.ignoreWhitespace &&
      options.ignoreRevsFile === this.options.ignoreRevsFile
    )
      return;
    this.options = options;
    this.clear();
  }

  // no caller-supplied AbortSignal: the promise is shared across consumers,
  // so one consumer's cancellation must not kill everyone's blame
  getBlame(req: BlameRequest): Promise<FileBlame | undefined> {
    const cached = this.cache.get(req.key);
    if (
      cached &&
      cached.version === req.version &&
      cached.sha === req.sha &&
      cached.buffered === !!req.contents &&
      (cached.retryAt === undefined || cached.retryAt > Date.now()) &&
      cached.repoRoot === req.repoRoot
    ) {
      this.cache.delete(req.key);
      this.cache.set(req.key, cached);
      return cached.promise;
    }

    this.invalidateDoc(req.key, true);
    const controller = new AbortController();
    const promise = this.blame(req, controller.signal).catch((error) => {
      if (controller.signal.aborted) return undefined;
      const entry = this.cache.get(req.key);
      if (error instanceof GitError && error.timedOut) {
        if (entry?.controller === controller) entry.retryAt = Date.now() + TIMEOUT_BACKOFF_MS;
        return undefined;
      }
      if (entry?.controller === controller) this.cache.delete(req.key);
      throw error;
    });
    this.cache.set(req.key, {
      version: req.version,
      repoRoot: req.repoRoot,
      sha: req.sha,
      buffered: !!req.contents,
      controller,
      outputLength: 0,
      promise,
    });
    while (this.cache.size > CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.invalidateDoc(oldest);
    }
    return promise;
  }

  // Substrings in commit metadata can keep the entire Git response alive.
  private recordSize(key: string, signal: AbortSignal, length: number): void {
    const entry = this.cache.get(key);
    if (entry?.controller.signal !== signal) return;
    entry.outputLength = length;
    trimOutputs(this.cache, this.maxCachedChars);
  }

  private async blame(req: BlameRequest, signal: AbortSignal): Promise<FileBlame | undefined> {
    let contents = req.contents ? await req.contents() : undefined;
    const filePath = join(req.repoRoot, req.relPath);
    if (contents !== undefined) {
      if (Buffer.byteLength(contents) > MAX_CONTENTS_BYTES) return undefined;
      if (req.restoreBOM && (await hasUtf8BOM(filePath).catch(() => false)))
        contents =
          typeof contents === "string"
            ? "\uFEFF" + contents
            : Buffer.concat([Buffer.from("\uFEFF"), contents]);
    } else if (req.sha === undefined) {
      const file = await stat(filePath).catch(() => undefined);
      if (!file?.isFile() || file.size > MAX_CONTENTS_BYTES) return undefined;
    }
    // Resolve HEAD in the same Git process. Repository changes invalidate
    // the cached result along with working and index documents.
    if (req.sha !== undefined && req.sha !== "HEAD" && !isValidSha(req.sha)) {
      throw new Error(`invalid revision: ${req.sha}`);
    }

    const revsFile = join(req.repoRoot, IGNORE_REVS_FILE);
    const withRevs =
      this.options.ignoreRevsFile &&
      (await access(revsFile).then(
        () => true,
        () => false,
      ));
    if (signal.aborted) return undefined;
    const target =
      req.sha !== undefined ? [req.sha] : contents !== undefined ? ["--contents=-"] : [];
    const run = async (revsArgs: string[]) => {
      const args = ["blame", "--incremental"];
      if (this.options.ignoreWhitespace) args.push("-w");
      args.push(...revsArgs, ...target, "--", req.relPath);
      const output = await runGit(args, { cwd: req.repoRoot, stdin: contents, signal });
      if (signal.aborted) return undefined;
      this.recordSize(req.key, signal, output.length);
      return parseIncremental(output);
    };
    // Git dies on a malformed or missing ignore-revs file, whether it comes from
    // the repo root or from the user's blame.ignoreRevsFile. Drop only the bad one.
    const repoRevs = withRevs ? [["--ignore-revs-file", IGNORE_REVS_FILE]] : [];
    const attempts = [
      ...repoRevs,
      [],
      ...repoRevs.map((revs) => ["--no-ignore-revs-file", ...revs]),
      ["--no-ignore-revs-file"],
    ];
    for (const [index, revsArgs] of attempts.entries()) {
      try {
        return await run(revsArgs);
      } catch (error) {
        if (!(error instanceof GitError)) throw error;
        const badRevs = /ignore-revs|could not open|invalid object name/i.test(error.stderr);
        if (badRevs && index < attempts.length - 1) continue;
        // exit 128 covers all expected can't-blame states: untracked, unborn HEAD, path absent in rev
        if (error.exitCode === 128) return undefined;
        throw error;
      }
    }
    return undefined;
  }

  invalidateDoc(key: string, cancel = false): void {
    if (cancel) this.cache.get(key)?.controller.abort();
    this.cache.delete(key);
  }

  invalidateRepo(root: string): void {
    for (const [key, entry] of this.cache) {
      if (entry.repoRoot === root) this.invalidateDoc(key);
    }
  }

  clear(): void {
    for (const key of this.cache.keys()) this.invalidateDoc(key, true);
  }
}
