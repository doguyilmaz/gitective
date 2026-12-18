import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineConfig } from "@vscode/test-cli";

const version = process.env.VSCODE_VERSION ?? "stable";

// Let the host exit and release Windows file handles before removing its repositories.
const fixtures = mkdtempSync(join(tmpdir(), "gitective-vscode-"));
process.once("exit", () => rmSync(fixtures, { recursive: true, force: true, maxRetries: 5 }));

export default defineConfig({
  env: { GITECTIVE_TEST_ROOT: fixtures },
  files: "test-vscode/**/*.test.js",
  version,
  launchArgs: [
    "--disable-extensions",
    `--user-data-dir=${resolve(".vscode-test", "profile-" + version)}`,
  ],
});
