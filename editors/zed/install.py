"""Install Gitective alongside existing Zed tasks without modifying editor settings."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

source = Path(__file__).resolve().parent
binary = "gitective.exe" if os.name == "nt" else "gitective"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin-dir", type=Path, default=Path.home() / ".local" / "bin")
    parser.add_argument("--tasks", type=Path, help="Create a new tasks.json at this path")
    parser.add_argument("--upgrade", action="store_true", help="Replace an existing Gitective executable")
    args = parser.parse_args()
    dest = args.bin_dir / binary
    if dest.is_symlink() or (dest.exists() and not args.upgrade):
        parser.error(f"{dest} already exists. Use --upgrade to replace a regular file.")
    if args.tasks and (args.tasks.exists() or args.tasks.is_symlink()):
        parser.error("Task file already exists. Merge the supplied tasks.json manually.")
    args.bin_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.bin_dir) as tmp:
        stage = Path(tmp) / binary
        shutil.copyfile(source / "bin" / binary, stage)
        stage.chmod(0o755)
        subprocess.run([stage, "--version"], check=True, timeout=10)
        if args.upgrade:
            os.replace(stage, dest)
        else:
            os.link(stage, dest)
    print(f"Installed {dest}. Add {args.bin_dir} to Zed's PATH.")
    if args.tasks:
        args.tasks.parent.mkdir(parents=True, exist_ok=True)
        with args.tasks.open("xb") as out:
            out.write((source / "tasks.json").read_bytes())
    else:
        print("Merge the supplied tasks.json entries using 'zed: open tasks'.")


if __name__ == "__main__":
    main()
