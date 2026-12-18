"""Prepare listing metadata locally without contacting a store."""
import json
from release import PACKAGE, PLUGIN_ID, PUBLISHER, REPO, ROOT, TARGETS, VENDOR_NAME, VENDOR_URL

out = ROOT / "dist" / "listings"
out.mkdir(parents=True, exist_ok=True)


def write(name, obj):
    (out / name).write_text(json.dumps(obj, indent=2) + "\n", encoding="utf-8")


write("package-control.json", {
    "name": PACKAGE["displayName"],
    "details": REPO,
    "description": "Trace a line to its Git commit with inline blame, popups and file history.",
    "readme": REPO.replace("github.com", "raw.githubusercontent.com") + "/main/editors/sublime/README.md",
    "labels": ["git"],
    "releases": [{
        "sublime_text": ">=4107",
        "asset": "Gitective-${platform}.sublime-package",
        "platforms": [target.replace("darwin", "osx") for target in TARGETS],
    }],
})
write("github.json", {
    "description": "Git blame and history in your editor. Trace a line to its commit, follow renames and compare revisions.",
    "topics": ["git", "git-blame", "git-history", "vscode-extension", "intellij-plugin",
               "neovim-plugin", "sublime-text", "zed", "cli", "typescript"],
})
write("jetbrains.json", {
    "name": PACKAGE["displayName"],
    "homepage": REPO,
    "source": REPO,
    "issues": PACKAGE["bugs"]["url"],
    "license": PACKAGE["license"],
    "pluginId": PLUGIN_ID,
    "vendor": VENDOR_NAME or PUBLISHER,
    "vendorId": PUBLISHER,
    "vendorUrl": VENDOR_URL,
    "tags": ["VCS", "Editor", "Productivity", "Code Tools"],
})
