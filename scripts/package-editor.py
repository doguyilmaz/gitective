"""Build an editor archive for this machine using the local standalone CLI."""
import argparse
import hashlib
import json
import platform
import subprocess
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
system = platform.system().lower()
arch = {"aarch64": "arm64", "x86_64": "x64", "amd64": "x64"}.get(
    platform.machine().lower(), platform.machine().lower()
)
binary = "gitective.exe" if system == "windows" else "gitective"
engine = dist / "bin" / binary


def package(editor, target, engine, dist):
    binary = engine.name
    name = {"neovim": "gitective.nvim", "sublime": "Gitective"}.get(editor, "gitective")
    archive = dist / f"gitective-{editor}-{version}-{target}.zip"
    files = {"LICENSE": root / "LICENSE", "bin/" + binary: engine}
    source = root / "editors" / editor
    if editor == "neovim":
        for file in ("lua/gitective.lua", "plugin/gitective.lua", "doc/gitective.txt"):
            files[file] = source / file
    elif editor == "zed":
        files["tasks.json"] = source / "tasks.json"
        files["install.py"] = source / "install.py"
    elif editor == "sublime":
        for file in (".no-sublime-package", "gitective.py", ".python-version", "Default.sublime-commands",
                     "Gitective.sublime-settings", "Context.sublime-menu"):
            files[file] = source / file

    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
        for dest, path in files.items():
            entry = zipfile.ZipInfo(f"{name}/{dest}")
            entry.create_system = 3
            entry.external_attr = (0o100755 if path == engine else 0o100644) << 16
            bundle.writestr(entry, path.read_bytes(), zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(archive) as bundle:
        if bundle.testzip() is not None:
            raise RuntimeError("Invalid archive")
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    archive.with_suffix(".zip.sha256").write_bytes(f"{digest}  {archive.name}\n".encode("ascii"))
    print(archive.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("editor", choices=["cli", "neovim", "zed", "sublime"])
    editor = parser.parse_args().editor
    if not engine.is_file() or subprocess.check_output([engine, "--version"], text=True).strip() != version:
        parser.error("Run bun run build:standalone first.")
    package(editor, f"{system}-{arch}", engine, dist)
