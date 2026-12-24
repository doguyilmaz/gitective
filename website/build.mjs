import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist/website");
const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const { name, publisher, repository } = manifest;
const links = {
  site: manifest.homepage,
  repo: repository.url.replace(/\.git$/, ""),
  marketplace: `https://marketplace.visualstudio.com/items?itemName=${publisher}.${name}`,
  openvsx: `https://open-vsx.org/extension/${publisher}/${name}`,
  jetbrains: `https://plugins.jetbrains.com/plugin/37501-${name}`,
};

const template = await readFile(resolve(import.meta.dirname, "index.html"), "utf8");
const page = template.replace(/{{(\w+)}}/g, (_, key) => {
  if (!Object.hasOwn(links, key)) throw new Error(`Unknown website link ${key}`);
  return links[key];
});

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(resolve(output, "index.html"), page),
  cp(resolve(import.meta.dirname, "_headers"), resolve(output, "_headers")),
  cp(resolve(import.meta.dirname, "style.css"), resolve(output, "style.css")),
  cp(resolve(import.meta.dirname, "credits.html"), resolve(output, "credits.html")),
  cp(resolve(import.meta.dirname, "assets"), resolve(output, "assets"), { recursive: true }),
  cp(resolve(root, "media/icon.svg"), resolve(output, "icon.svg")),
  cp(resolve(root, ".github/social-preview.png"), resolve(output, "social-preview.png")),
]);
