"""Install a Zed distribution in isolation and exercise each task with a real Git repository."""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from release import VERSION


def run(*args, cwd, **variables):
    return subprocess.check_output(args, cwd=cwd, encoding="utf-8", timeout=30, env={
        **os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_SYSTEM": os.devnull, **variables,
    }).strip()


def test_package(archive):
    with TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        with ZipFile(archive) as package:
            package.extractall(root)
        binary = root / "tools" / ("gitective.exe" if os.name == "nt" else "gitective")
        tasks = root / "config" / "tasks.json"
        install = [sys.executable, root / "gitective" / "install.py", "--bin-dir", binary.parent]
        run(*install, "--tasks", tasks, cwd=root)
        run(*install, "--upgrade", cwd=root)
        assert run(binary, "--version", cwd=root) == VERSION
        repo = root / "nested repo"
        repo.mkdir()
        run("git", "init", "-q", "-b", "main", cwd=repo)
        file = repo / "sample [ç] & name.txt"
        file.write_bytes(b"one\r\ntwo\r\n")
        run("git", "add", "--", file.name, cwd=repo)
        run("git", "-c", "user.name=Test", "-c", "user.email=test@example.com",
            "commit", "-qm", "nested commit", cwd=repo)
        sha = run("git", "rev-parse", "HEAD", cwd=repo)
        entries = json.loads(tasks.read_text(encoding="utf-8"))
        assert len(entries) == 5
        for task in entries:
            assert task["command"] == "gitective" and task["save"] == "none"
            if "git-command" in task.get("tags", []):
                assert task["cwd"] == "$ZED_GIT_REPOSITORY_PATH"
                args = [arg.replace("$ZED_GIT_SHA", sha) for arg in task["args"]]
                result = run(binary, *args, cwd=repo)
            else:
                result = run(binary, *task["args"], cwd=root, ZED_FILE=str(file), ZED_ROW="2")
            assert "nested commit" in result, task["label"]
        assert file.read_bytes() == b"one\r\ntwo\r\n"
        print(f"Verified installer, upgrade and {len(entries)} tasks in {archive.name}")


if __name__ == "__main__":
    test_package(Path(sys.argv[1]))
