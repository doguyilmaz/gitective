"""Validate native editor packages and assemble the files for one GitHub release."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import stat
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = PACKAGE["version"]
PUBLISHER = PACKAGE["publisher"]
PLUGIN_ID = f"com.{PUBLISHER}.gitective"
VENDOR_URL = f"https://{PUBLISHER}.com"
VENDOR_NAME = os.environ.get("GITECTIVE_VENDOR_NAME", "").strip()
REPO = PACKAGE["repository"]["url"].removesuffix(".git")
TARGETS = ("darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "windows-x64")
FOLDERS = {"cli": "gitective", "neovim": "gitective.nvim", "sublime": "Gitective", "zed": "gitective"}


def changelog(text, version):
    lines = text.splitlines()
    heading = f"## {version}"
    start = lines.index(heading) + 1 if heading in lines else len(lines)
    end = next((i for i in range(start, len(lines)) if lines[i].startswith("## ")), len(lines))
    section = "\n".join(lines[start:end]).strip()
    if not section:
        raise ValueError(f"CHANGELOG.md has no entries for {version}")
    return section


def release_notes(version):
    item = f"{PUBLISHER}.{PACKAGE['name']}"
    links = {
        "VS Code": f"https://marketplace.visualstudio.com/items?itemName={item}",
        "Open VSX": f"https://open-vsx.org/extension/{item.replace('.', '/')}",
        "JetBrains": f"https://plugins.jetbrains.com/plugin/37501-{PACKAGE['name']}",
        "Neovim, Sublime Text, Zed and CLI": f"{REPO}/blob/v{version}/editors/SETUP.md",
    }
    section = changelog((ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), version)
    return f"{section}\n\n**Install:** {' · '.join(f'[{name}]({url})' for name, url in links.items())}\n"


def digest(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def engine_name(target):
    return "gitective.exe" if target.startswith("windows-") else "gitective"


def check_arch(data, target):
    system, arch = target.split("-")
    if system == "linux":
        valid = data[:6] == b"\x7fELF\x02\x01" and data[18:20] == (b"\xb7\0" if arch == "arm64" else b"\x3e\0")
    elif system == "darwin":
        valid = data[:4] == b"\xcf\xfa\xed\xfe" and data[4:8] == (b"\x0c\0\0\x01" if arch == "arm64" else b"\x07\0\0\x01")
    else:
        offset = int.from_bytes(data[60:64], "little")
        valid = data[:2] == b"MZ" and data[offset:offset+6] == b"PE\0\0\x64\x86"
    if not valid:
        raise ValueError(f"Unexpected executable for {target}")


def check_engine(bundle, folder, target):
    name = f"{folder}/bin/{engine_name(target)}"
    engines = [n for n in bundle.namelist() if "/bin/" in n and not n.endswith("/")]
    if engines != [name]:
        raise ValueError(f"Missing or duplicate executable in {bundle.filename}")
    if not target.startswith("windows-") and not (bundle.getinfo(name).external_attr >> 16 & stat.S_IXUSR):
        raise ValueError(f"Invalid executable layout in {bundle.filename}")
    data = bundle.read(name)
    check_arch(data, target)
    return data


def archive(editor, target):
    return f"gitective-{editor}-{VERSION}-{target}.zip"


def stage(incoming, native):
    for target in TARGETS:
        dest = native / target / "bin" / engine_name(target)
        dest.parent.mkdir(parents=True, exist_ok=True)
        for editor, folder in FOLDERS.items():
            path = incoming / archive(editor, target)
            if Path(str(path) + ".sha256").read_text().strip() != f"{digest(path)}  {path.name}":
                raise ValueError(f"Checksum mismatch for {path.name}")
            with ZipFile(path) as bundle:
                data = check_engine(bundle, folder, target)
                if editor == "cli":
                    dest.write_bytes(data)
                    dest.chmod(0o755)
                elif hashlib.sha256(data).hexdigest() != digest(dest):
                    raise ValueError(f"Mismatched CLI in {path.name}")
                if editor == "sublime":
                    bundle.getinfo("Gitective/.no-sublime-package")
                if editor == "zed":
                    bundle.getinfo("gitective/install.py")


def jetbrains_variant(target):
    return target.replace("darwin", "mac").replace("x64", "x86_64")


def check_plugin(path, target, engine=None):
    variant = jetbrains_variant(target)
    os_name, arch = variant.split("-")
    with ZipFile(path) as bundle:
        binary = check_engine(bundle, "gitective", target)
        if engine is not None and hashlib.sha256(binary).hexdigest() != digest(engine):
            raise ValueError(f"CLI mismatch in {path.name}")
        jar = bundle.read(f"gitective/lib/gitective-{VERSION}.jar")
    with ZipFile(io.BytesIO(jar)) as plugin:
        xml = ET.fromstring(plugin.read("META-INF/plugin.xml"))
        plugin.getinfo("META-INF/pluginIcon.svg")
    deps = [(node.text or "").strip() for node in xml.findall("depends")]
    deps.extend(node.get("id", "") for node in xml.findall("dependencies/plugin"))
    constraints = [d for d in deps if d.startswith(("com.intellij.modules.os.", "com.intellij.modules.arch."))]
    expected = [f"com.intellij.modules.os.{os_name}", f"com.intellij.modules.arch.{arch}"]
    vendor = xml.find("vendor")
    if (vendor is None or vendor.get("url") != VENDOR_URL or not vendor.text
            or vendor.text in ("@VENDOR@", PACKAGE["displayName"])
            or (VENDOR_NAME and vendor.text != VENDOR_NAME)):
        raise ValueError(f"Wrong JetBrains vendor in {path.name}")
    # JetBrains Marketplace rejects a version it already has, even for another platform.
    if (xml.findtext("id") != PLUGIN_ID or xml.findtext("version") != f"{VERSION}-{variant}"
            or "com.intellij.modules.platform" not in deps or sorted(constraints) != sorted(expected)):
        raise ValueError(f"Wrong JetBrains descriptor in {path.name}")
    if "<li>" not in xml.findtext("change-notes", ""):
        raise ValueError(f"Wrong JetBrains change notes in {path.name}")


def bundle_release(incoming, native, out):
    stage(incoming, native)
    vsix = incoming / f"gitective-{VERSION}.vsix"
    with ZipFile(vsix) as bundle:
        manifest = json.loads(bundle.read("extension/package.json"))
        if any(manifest[k] != PACKAGE[k] for k in ("name", "publisher", "version")):
            raise ValueError("Wrong extension identity")
        bundle.getinfo("extension/dist/extension.js")
        if any("/bin/" in name or "/editors/" in name for name in bundle.namelist()):
            raise ValueError("Native files in VSIX")
    files = {vsix.name: vsix}
    for target in TARGETS:
        for editor in FOLDERS:
            name = archive(editor, target)
            dest = name if editor != "sublime" else f"Gitective-{target.replace('darwin', 'osx')}.sublime-package"
            files[dest] = incoming / name
        plugin = ROOT / "editors/jetbrains/build/distributions" / f"gitective-{VERSION}-{jetbrains_variant(target)}.zip"
        check_plugin(plugin, target, native / target / "bin" / engine_name(target))
        files[archive("jetbrains", target)] = plugin
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise ValueError(f"Expected an empty release directory: {out}")
    for name, path in files.items():
        shutil.copyfile(path, out / name)
    sums = "".join(f"{digest(out / name)}  {name}\n" for name in sorted(files))
    (out / "SHA256SUMS").write_bytes(sums.encode("ascii"))
    print(f"{len(files)} verified packages. SHA256SUMS digest: {digest(out / 'SHA256SUMS')}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["stage", "bundle", "verify-plugin", "notes"])
    parser.add_argument("plugin", type=Path, nargs="?")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    inputs, native = args.dist / "incoming", args.dist / "native"
    if args.command == "verify-plugin":
        targets = {archive("jetbrains", target): target for target in TARGETS}
        if not args.plugin or args.plugin.name not in targets:
            parser.error("Expected a versioned Gitective JetBrains distribution ZIP")
        check_plugin(args.plugin, targets[args.plugin.name])
    elif args.plugin:
        parser.error("Only verify-plugin accepts an archive path")
    elif args.command == "notes":
        print(release_notes(VERSION), end="")
    elif args.command == "stage":
        stage(inputs, native)
    else:
        bundle_release(inputs, native, args.dist / "release")
