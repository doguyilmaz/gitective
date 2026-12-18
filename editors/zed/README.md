# Gitective for Zed

Select a saved line and run **task: spawn**. Search for **Gitective** to inspect the author, commit, line history or file history. In the Git Graph, right-click a commit to inspect it in the selected repository.

Extract the matching archive and run `python3 install.py` inside its `gitective` directory. Add the reported directory to PATH, then merge the supplied `tasks.json` entries into **zed: open tasks**. Use global tasks for the Git Graph command. The installer accepts `--bin-dir`, `--upgrade` and `--tasks PATH`. It only creates a task file when that path does not exist.

Requires Git. Tasks leave edits unsaved and read the file on disk.
