import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const project = join(root, "editors/jetbrains");
const sdk = process.env.IDEA_HOME;
if (!sdk) throw new Error("Set IDEA_HOME to the IDE directory containing lib and plugins.");
const java = process.env.JAVA_HOME;
const compiler = process.env.KOTLINC ?? join(sdk, "plugins/Kotlin/kotlinc/bin/kotlinc");
const jar = java ? join(java, "bin/jar") : "jar";
const classpath = readdirSync(join(sdk, "lib"))
  .filter((file) => file.endsWith(".jar"))
  .map((file) => resolve(sdk, "lib", file))
  .join(delimiter);
const { version, publisher } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const vendor = (process.env.GITECTIVE_VENDOR_NAME?.trim() || publisher)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");
const build = mkdtempSync(join(tmpdir(), "gitective-plugin-"));
try {
  const classes = join(build, "classes");
  execFileSync(
    compiler,
    [join(project, "src"), "-jvm-target", "21", "-classpath", classpath, "-d", classes],
    { stdio: "inherit" },
  );
  const descriptor = readFileSync(join(project, "resources/META-INF/plugin.xml"), "utf8");
  mkdirSync(join(classes, "META-INF"), { recursive: true });
  copyFileSync(join(root, "media/icon.svg"), join(classes, "META-INF/pluginIcon.svg"));
  writeFileSync(
    join(classes, "META-INF/plugin.xml"),
    descriptor
      .replace("@VERSION@", version)
      .replaceAll("@PUBLISHER@", publisher)
      .replace("@VENDOR@", () => vendor),
  );
  mkdirSync(join(root, "dist"), { recursive: true });
  execFileSync(
    jar,
    ["--create", "--file", join(root, "dist/gitective-jetbrains.jar"), "-C", classes, "."],
    { stdio: "inherit" },
  );
} finally {
  rmSync(build, { recursive: true, force: true });
}
