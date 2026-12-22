import { execFile } from "node:child_process";

export class GitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number,
    readonly stderr: string,
    readonly timedOut = false,
    readonly spawnCode?: string,
  ) {
    super(message);
    this.name = "GitError";
  }
}

export interface RunOptions {
  cwd: string;
  stdin?: string | Uint8Array;
  signal?: AbortSignal;
  // 0 disables the limit
  timeoutMs?: number;
  env?: Record<string, string>;
}

const MAX_BUFFER = 32 * 1024 * 1024;

export function runGit(args: string[], opts: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      // signature text would otherwise precede every parsed log and show record
      ["-c", "log.showSignature=false", ...args],
      {
        cwd: opts.cwd,
        signal: opts.signal,
        timeout: opts.timeoutMs ?? 15_000,
        maxBuffer: MAX_BUFFER,
        encoding: "utf8",
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          GIT_LITERAL_PATHSPECS: "1",
          LC_ALL: "C",
          ...opts.env,
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          const exitCode = typeof error.code === "number" ? error.code : -1;
          reject(
            new GitError(
              `git ${args[0] ?? ""} failed: ${stderr.trim() || error.message}`,
              exitCode,
              stderr,
              error.killed === true && error.signal === "SIGTERM" && !opts.signal?.aborted,
              typeof error.code === "string" ? error.code : undefined,
            ),
          );
          return;
        }
        resolve(stdout);
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(opts.stdin);
  });
}
