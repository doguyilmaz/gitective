import { resolve } from "node:path";
import { defineConfig } from "@vscode/test-cli";

const version = process.env.VSCODE_VERSION ?? "stable";

export default defineConfig({
  files: "test-vscode/**/*.test.js",
  version,
  launchArgs: [
    "--disable-extensions",
    `--user-data-dir=${resolve(".vscode-test", "profile-" + version)}`,
  ],
});
