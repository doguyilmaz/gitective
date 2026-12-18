import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { commitFile, makeRepo } from "../../test/helpers.ts";

const sdk = process.env.IDEA_HOME;
if (!sdk) throw new Error("Set IDEA_HOME to the IDE directory containing lib and plugins.");
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin/java") : "java";
const repo = await makeRepo();
try {
  const name = "sample file.txt";
  const saved = "first\nsecond\nthird\n";
  await commitFile(repo, name, "old\nsecond\nthird\n", "initial");
  await commitFile(repo, name, saved, "latest");
  const packaged = process.argv.includes("--distribution");
  const { version, publisher } = JSON.parse(await readFile("package.json", "utf8"));
  const plugin = join(repo, "gitective");
  if (packaged) {
    execFileSync("unzip", [
      "-q",
      resolve(
        process.env.GITECTIVE_PLUGIN_ZIP ??
          `editors/jetbrains/build/distributions/gitective-${version}.zip`,
      ),
      "-d",
      repo,
    ]);
    execFileSync(join(plugin, "bin/gitective"), ["--version"]);
  }
  const jar = packaged
    ? join(plugin, `lib/gitective-${version}.jar`)
    : resolve("dist/gitective-jetbrains.jar");
  const options = {
    env: {
      ...process.env,
      PATH: (packaged ? join(plugin, "bin") : resolve("dist")) + delimiter + process.env.PATH,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    },
    stdio: "inherit",
    timeout: 60000,
  };
  execFileSync(
    java,
    [
      `-Didea.home.path=${sdk}`,
      "-cp",
      [jar, join(sdk, "lib", "*")].join(delimiter),
      "editors/jetbrains/test/PluginCheck.java",
      jar,
      join(repo, name),
    ],
    options,
  );
  if (process.argv.includes("--ui")) {
    await commitFile(repo, ".gitattributes", "*.txt -text\n", "preserve file bytes");
    await commitFile(repo, name, saved.replaceAll("\n", "\r\n"), "crlf");
    const product = JSON.parse(await readFile(join(sdk, "Resources/product-info.json"), "utf8"));
    const launch = product.launch.find(
      (entry) => entry.arch === (process.arch === "arm64" ? "aarch64" : "x86_64"),
    );
    if (!launch || product.productCode !== "AI")
      throw new Error("UI test requires Android Studio on macOS");
    const classes = join(repo, "classes");
    await mkdir(classes);
    const libs = join(sdk, "lib", "*");
    const javac = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin/javac") : "javac";
    execFileSync(
      javac,
      ["-proc:none", "-cp", libs, "-d", classes, "editors/jetbrains/test/PopupTest.java"],
      options,
    );
    execFileSync(
      java,
      [
        ...launch.additionalJvmArguments.filter((arg) => arg.startsWith("--add-opens=")),
        `-Djna.boot.library.path=${join(sdk, "lib/jna", launch.arch)}`,
        "-Djava.system.class.loader=com.intellij.util.lang.PathClassLoader",
        "-Djava.nio.file.spi.DefaultFileSystemProvider=com.intellij.platform.core.nio.fs.MultiRoutingFileSystemProvider",
        `-Xbootclasspath/a:${join(sdk, "lib/nio-fs.jar")}`,
        "-ea",
        "-Xmx1400m",
        "-Djava.awt.headless=false",
        "-Didea.is.unit.test=true",
        "-Didea.platform.prefix=AndroidStudio",
        `-Didea.home.path=${sdk}`,
        ...["config", "system", "plugins", "log"].map(
          (dir) => `-Didea.${dir}.path=${join(repo, dir)}`,
        ),
        `-Dplugin.path=${packaged ? plugin : jar}`,
        `-Didea.required.plugins.id=com.${publisher}.gitective`,
        `-Dtest.fixture=${join(repo, name)}`,
        "-cp",
        [classes, libs].join(delimiter),
        "org.junit.runner.JUnitCore",
        "PopupTest",
      ],
      options,
    );
  }
  const onDisk = process.argv.includes("--ui") ? saved.replaceAll("\n", "\r\n") : saved;
  if ((await readFile(join(repo, name), "utf8")) !== onDisk) throw new Error("File changed");
} finally {
  await rm(repo, { recursive: true, force: true });
}
