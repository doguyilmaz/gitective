import html
import os
import re
import subprocess
import threading

import sublime
import sublime_plugin


KEY = "gitective.inline"
ACTIONS = {"Blame": "blame", "Inline": "blame", "Inspect": "inspect",
           "History": "history", "FileHistory": "history"}
_pending = {}
_marked = set()


def clear(view):
    _pending.pop(view.id(), None)
    if view.id() in _marked:
        _marked.discard(view.id())
        view.erase_regions(KEY)


def plugin_unloaded():
    _pending.clear()
    for window in sublime.windows():
        for view in window.views():
            clear(view)


def buffer_bytes(text, encoding):
    if encoding in ("UTF-8", "UTF-8 with BOM", "Undefined"):
        return text.encode("utf-8")
    match = re.search(r"\((Windows |ISO 8859-)([0-9]+)\)$", encoding)
    if match:
        codec = "cp" if match.group(1) == "Windows " else "iso8859-"
        return text.encode(codec + match.group(2))
    raise LookupError(encoding)


def query(args, data, done):
    try:
        proc = subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              timeout=35, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        text = (proc.stdout if proc.returncode == 0 else proc.stderr).decode("utf-8", "replace").strip()
        success = proc.returncode == 0
    except subprocess.TimeoutExpired:
        success, text = False, "Gitective timed out"
    except (OSError, ValueError):
        success, text = False, "Cannot start Gitective. Check the package for your platform."
    sublime.set_timeout(lambda: done(success, text))


class GitectiveCommand(sublime_plugin.TextCommand):
    def is_enabled(self, action):
        return action in ACTIONS and bool(self.view.file_name() and self.view.sel())

    def run(self, edit, action):
        view = self.view
        clear(view)
        if not self.is_enabled(action):
            return
        path = view.file_name()
        point = view.sel()[0].b
        row = view.rowcol(point)[0]
        version = view.change_count()
        settings = sublime.load_settings("Gitective.sublime-settings")
        binary = "gitective.exe" if sublime.platform() == "windows" else "gitective"
        bundled = os.path.join(os.path.dirname(__file__), "bin", binary)
        engine = settings.get("command") or (bundled if os.path.isfile(bundled) else binary)
        if not isinstance(engine, str) or not engine.strip():
            return sublime.status_message("Gitective needs a valid command path")
        args = [engine, ACTIONS[action]]
        if action == "Inline":
            template = settings.get("inline_format")
            if not isinstance(template, str) or not template.strip():
                template = "${author} · ${ago} · ${message}"
            args.append("--format=" + template)
        data = None
        if action != "FileHistory" and view.is_dirty():
            if view.size() > 5 * 1024 * 1024:
                return sublime.status_message("Gitective skips buffers over 5 MiB")
            eol = {"Windows": "\r\n", "Mac": "\r"}.get(view.line_endings(), "\n")
            try:
                data = buffer_bytes(view.substr(sublime.Region(0, view.size())).replace("\n", eol),
                                    view.encoding())
            except (LookupError, UnicodeError):
                return sublime.status_message("Gitective cannot encode this buffer as " + view.encoding())
            if len(data) > 5 * 1024 * 1024:
                return sublime.status_message("Gitective skips buffers over 5 MiB")
            args.append("--stdin")
        args.extend(["--", path])
        if action != "FileHistory":
            args.append(str(row + 1))

        request = object()
        _pending[view.id()] = request

        def done(success, text):
            if _pending.get(view.id()) is not request:
                return
            _pending.pop(view.id())
            if (not view.is_valid() or not view.window() or view.window().active_view() != view
                    or view.change_count() != version or view.file_name() != path
                    or not view.sel() or view.sel()[0].b != point):
                return
            if not success:
                return sublime.status_message(text)
            if action == "Inline":
                _marked.add(view.id())
                view.add_regions(KEY, [view.line(point)], flags=sublime.DRAW_NO_FILL | sublime.DRAW_NO_OUTLINE,
                                 annotations=[html.escape(" ".join(text.splitlines()))],
                                 annotation_color=view.style_for_scope("comment")["foreground"])
            elif action in ("History", "FileHistory"):
                window = view.window()
                panel = window.create_output_panel("gitective")
                panel.set_read_only(False)
                panel.run_command("append", {"characters": text})
                panel.set_read_only(True)
                window.run_command("show_panel", {"panel": "output.gitective"})
            else:
                view.show_popup("<body><p>" + html.escape(text).replace("\n", "<br>") +
                                "</p></body>", location=point, max_width=650, max_height=400)

        threading.Thread(target=query, args=(args, data, done), daemon=True).start()


class GitectiveEvents(sublime_plugin.EventListener):
    def on_selection_modified(self, view):
        clear(view)

    def on_modified(self, view):
        clear(view)

    def on_close(self, view):
        clear(view)
