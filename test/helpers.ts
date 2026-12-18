import { mkdtemp, writeFile, mkdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runGit } from "../src/git/run";

const fixtures = new Set<string>();

export async function tempDir(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "gitective-test-")));
  fixtures.add(dir);
  return dir;
}

export async function cleanFixtures(): Promise<void> {
  for (const dir of fixtures) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    fixtures.delete(dir);
  }
}

const hermetic = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

export async function git(cwd: string, ...args: string[]): Promise<string> {
  return runGit(args, { cwd, env: hermetic });
}

export async function makeRepo(objectFormat?: "sha256"): Promise<string> {
  const dir = await tempDir();
  await git(
    dir,
    "init",
    "-q",
    "-b",
    "main",
    ...(objectFormat ? [`--object-format=${objectFormat}`] : []),
  );
  await git(dir, "config", "user.name", "Test Author");
  await git(dir, "config", "user.email", "test@example.com");
  return dir;
}

export async function commitFile(
  repo: string,
  relPath: string,
  content: string,
  message: string,
  author?: { name: string; email: string },
): Promise<string> {
  const abs = join(repo, relPath);
  const parent = join(abs, "..");
  await mkdir(parent, { recursive: true });
  await writeFile(abs, content);
  await git(repo, "add", "--", relPath);
  const authorArgs = author ? [`--author=${author.name} <${author.email}>`] : [];
  await git(repo, "commit", "-q", "-m", message, ...authorArgs);
  return (await git(repo, "rev-parse", "HEAD")).trim();
}
