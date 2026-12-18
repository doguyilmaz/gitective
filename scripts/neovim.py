"""Create the lean plugin-manager checkout from a verified release manifest."""
import argparse
import json
from pathlib import Path
import re
import shutil
from release import ROOT, REPO, VERSION, TARGETS, archive


def generate(sums, out):
    source = ROOT / "editors/neovim"
    entries = {}
    for line in sums.read_text(encoding="ascii").splitlines():
        digest, name = line.split("  ", 1)
        if not re.fullmatch("[a-f0-9]{64}", digest) or name in entries:
            raise ValueError("Invalid release checksums")
        entries[name] = digest
    hashes = {target: entries[archive("cli", target)] for target in TARGETS}
    out.mkdir(parents=True, exist_ok=False)
    for name in ("README.md", "lua/gitective.lua", "plugin/gitective.lua", "doc/gitective.txt"):
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source / name, out / name)
    shutil.copyfile(ROOT / "LICENSE", out / "LICENSE")
    with (out / "plugin/gitective.lua").open("a", encoding="utf-8") as entry:
        entry.write('\nrequire("gitective.install")\n')
    module = out / "lua/gitective/install.lua"
    module.parent.mkdir()
    with module.open("w", encoding="utf-8") as file:
        file.write(f'local version = "{VERSION}"\n')
        file.write(f'local base = {json.dumps(f"{REPO}/releases/download/v{VERSION}/")}\n')
        file.write("local hashes = {\n")
        for target, digest in hashes.items():
            file.write(f'  ["{target}"] = "{digest}",\n')
        file.write("}\n")
        file.write((source / "install.lua").read_text(encoding="utf-8"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checksums", type=Path)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    generate(args.checksums, args.directory)
