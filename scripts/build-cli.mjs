import { chmod } from "node:fs/promises";
import { build } from "esbuild";

const outfile = "dist/gitective";
await build({
  entryPoints: ["src/cli/main.ts"],
  banner: { js: "#!/usr/bin/env node" },
  outfile,
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node18",
  logLevel: "info",
});
await chmod(outfile, 0o755);
