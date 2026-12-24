"""Exercise package validation and installer safeguards without network access."""
import io
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

from release import ROOT, TARGETS, VERSION, PLUGIN_ID, VENDOR_URL, archive, changelog, check_arch, check_engine, check_plugin
from neovim import generate


class ReleaseTests(unittest.TestCase):
    def test_changelog_returns_one_version(self):
        text = "# Changelog\n\n## 2.0.10\n\n## 2.0.1\n\n- First.\n- Second\n  line.\n\n## 2.0.0\n\n- Old.\n"
        self.assertEqual(changelog(text, "2.0.1"), "- First.\n- Second\n  line.")
        self.assertEqual(changelog(text, "2.0.0"), "- Old.")
        for missing in ("2.0.10", "2.0", "3.0.0"):
            with self.assertRaisesRegex(ValueError, "CHANGELOG"):
                changelog(text, missing)

    def test_rejects_mislabelled_binaries(self):
        for target in TARGETS:
            with self.assertRaises(ValueError):
                check_arch(b"not a binary", target)
        header = b"\x7fELF\x02\x01" + bytes(12) + b"\xb7\0"
        check_arch(header, "linux-arm64")
        for target in set(TARGETS) - {"linux-arm64"}:
            with self.assertRaises(ValueError):
                check_arch(header, target)

    def test_requires_exactly_one_executable(self):
        with ZipFile(io.BytesIO(), "w") as bundle:
            with self.assertRaises(ValueError):
                check_engine(bundle, "gitective", "darwin-arm64")
            entry = ZipInfo("gitective/bin/gitective")
            entry.external_attr = 0o100644 << 16
            bundle.writestr(entry, b"\xcf\xfa\xed\xfe\x0c\0\0\x01")
            with self.assertRaises(ValueError):
                check_engine(bundle, "gitective", "darwin-arm64")
            entry.external_attr = 0o100755 << 16
            check_engine(bundle, "gitective", "darwin-arm64")
            bundle.writestr("gitective/bin/gitective.exe", b"")
            with self.assertRaises(ValueError):
                check_engine(bundle, "gitective", "darwin-arm64")

    @patch("release.VENDOR_NAME", "Sample Studio")
    def test_plugin_constraints_must_match_the_actual_binary(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / archive("jetbrains", "linux-arm64")

            def package(*constraints, plugin_id=PLUGIN_ID, vendor="Sample Studio",
                        version=f"{VERSION}-linux-arm64", changes="<ul><li>Sample</li></ul>"):
                jar = io.BytesIO()
                with ZipFile(jar, "w") as plugin:
                    deps = "".join(f'<plugin id="com.intellij.modules.{c}"/>' for c in ("platform", *constraints))
                    plugin.writestr("META-INF/pluginIcon.svg", "<svg/>")
                    plugin.writestr("META-INF/plugin.xml", (
                        f"<idea-plugin><id>{plugin_id}</id><version>{version}</version>"
                        f'<vendor url="{VENDOR_URL}">{vendor}</vendor>'
                        f"<change-notes><![CDATA[{changes}]]></change-notes>"
                        f"<dependencies>{deps}</dependencies></idea-plugin>"
                    ))
                with ZipFile(path, "w") as bundle:
                    binary = ZipInfo("gitective/bin/gitective")
                    binary.external_attr = 0o100755 << 16
                    bundle.writestr(binary, b"\x7fELF\x02\x01" + bytes(12) + b"\xb7\0")
                    bundle.writestr(f"gitective/lib/gitective-{VERSION}.jar", jar.getvalue())

            package("os.linux", "arch.arm64")
            check_plugin(path, "linux-arm64")
            with self.assertRaisesRegex(ValueError, "Unexpected executable"):
                check_plugin(path, "linux-x64")
            for bad in ({"plugin_id": "invalid.test"}, {"vendor": "Other Studio"}, {"version": VERSION}, {"changes": ""}):
                package("os.linux", "arch.arm64", **bad)
                with self.assertRaisesRegex(ValueError, "Wrong JetBrains"):
                    check_plugin(path, "linux-arm64")
            for constraints in [("os.linux",), ("os.mac", "arch.arm64"), ("os.linux", "arch.x86_64"),
                                ("os.linux", "arch.arm64", "os.mac")]:
                package(*constraints)
                with self.assertRaisesRegex(ValueError, "Wrong JetBrains descriptor"):
                    check_plugin(path, "linux-arm64")

    def test_mirror_rejects_missing_or_duplicate_hashes(self):
        with TemporaryDirectory() as tmp:
            sums = Path(tmp) / "SHA256SUMS"
            out = Path(tmp) / "mirror"
            lines = ["a" * 64 + "  " + archive("cli", target) for target in TARGETS]
            for invalid in [lines[:-1], lines + lines, ["oops"]]:
                sums.write_text("\n".join(invalid))
                with self.assertRaises((KeyError, ValueError)):
                    generate(sums, out)
                self.assertFalse(out.exists())
            sums.write_text("\n".join(lines))
            generate(sums, out)
            self.assertEqual((out / "lua/gitective/install.lua").read_text().count("a" * 64), len(TARGETS))

    def test_zed_never_overwrites_existing_tasks(self):
        with TemporaryDirectory() as tmp:
            tasks = Path(tmp) / "tasks.json"
            tasks.write_bytes(b"// existing tasks\n[]")
            cmd = [sys.executable, ROOT / "editors/zed/install.py", "--upgrade",
                   "--tasks", tasks, "--bin-dir", Path(tmp) / "bin"]
            result = subprocess.run(cmd, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b"already exists", result.stderr)
            self.assertEqual(tasks.read_bytes(), b"// existing tasks\n[]")
            self.assertFalse((Path(tmp) / "bin").exists())


if __name__ == "__main__":
    unittest.main()
