from __future__ import annotations

from importlib.metadata import version
from importlib.resources import files
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

FENCE_RE = re.compile(r"^```.*?^```", re.MULTILINE | re.DOTALL)
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$", re.MULTILINE)


def _strip_fences(markdown: str) -> str:
    return FENCE_RE.sub("", markdown)


def _heading_anchors(markdown: str) -> set[str]:
    anchors: set[str] = set()
    seen: dict[str, int] = {}
    for _, raw in HEADING_RE.findall(_strip_fences(markdown)):
        cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", raw)
        cleaned = cleaned.replace("`", "").strip().lower()
        slug = re.sub(r"[^a-z0-9 _-]", "", cleaned).replace(" ", "-")
        count = seen.get(slug, 0)
        seen[slug] = count + 1
        anchors.add(slug if count == 0 else f"{slug}-{count}")
    return anchors


class InstalledGuidanceTest(unittest.TestCase):
    def run_guide(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", "authoring", *args],
            text=True,
            encoding="utf-8",
            capture_output=True,
            check=False,
        )

    def test_installed_contract_prints_and_exports_without_checkout_links(self) -> None:
        result = self.run_guide()
        self.assertEqual(result.returncode, 0, result.stderr)
        pkg_version = version("cs-object")
        self.assertIn(f"cs-object {pkg_version}", result.stdout)
        canonical = files("cso_python").joinpath("authoring.md").read_text(encoding="utf-8")
        self.assertTrue(result.stdout.endswith(canonical))
        for target in LINK_RE.findall(_strip_fences(canonical)):
            self.assertTrue(
                target.startswith(
                    ("https://", "#", "authoring/references/", "authoring/examples/")
                ),
                target,
            )
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "installed guide é.md"
            exported = self.run_guide("--out", str(destination))
            self.assertEqual(exported.returncode, 0, exported.stderr)
            self.assertEqual(exported.stdout, "")
            self.assertEqual(destination.read_bytes(), result.stdout.encode("utf-8"))
            destination.write_text("stale copy", encoding="utf-8")
            self.assertEqual(self.run_guide("--out", str(destination)).returncode, 0)
            self.assertEqual(destination.read_bytes(), result.stdout.encode("utf-8"))

    def test_list_and_read_topics(self) -> None:
        listed = self.run_guide("--list", "--json")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        payload = json.loads(listed.stdout)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["version"], version("cs-object"))
        names = {item["topic"] for item in payload["topics"]}
        for expected in (
            "core",
            "tables-and-checks",
            "external-functions",
            "browser-artifacts",
            "metadata-and-layout",
            "examples/minimal",
            "examples/choices_and_table",
            "examples/external_assumption",
        ):
            self.assertIn(expected, names)

        plain = self.run_guide("--list")
        self.assertEqual(plain.returncode, 0, plain.stderr)
        self.assertIn("tables-and-checks", plain.stdout)

        topic = self.run_guide("tables-and-checks")
        self.assertEqual(topic.returncode, 0, topic.stderr)
        self.assertIn(f"cs-object {version('cs-object')}", topic.stdout)
        self.assertIn("#", topic.stdout)

        example = self.run_guide("examples/minimal")
        self.assertEqual(example.returncode, 0, example.stderr)
        self.assertTrue(example.stdout.startswith("# Generated from cs-object "))

        unknown = self.run_guide("no-such-topic")
        self.assertEqual(unknown.returncode, 2)
        self.assertIn("Unknown authoring topic", unknown.stderr)

    def test_out_dir_exports_tree_and_all_links_resolve(self) -> None:
        pkg_version = version("cs-object")
        with tempfile.TemporaryDirectory() as directory:
            out_dir = Path(directory) / "project"
            exported = self.run_guide("--out-dir", str(out_dir), "--json")
            self.assertEqual(exported.returncode, 0, exported.stderr)
            payload = json.loads(exported.stdout)
            self.assertTrue(payload["ok"])
            self.assertIn("authoring-contract.md", payload["files"])
            self.assertIn("authoring/references/tables-and-checks.md", payload["files"])
            self.assertIn("authoring/examples/minimal.cso.py", payload["files"])

            for rel in payload["files"]:
                path = out_dir.joinpath(*rel.split("/"))
                raw = path.read_bytes()
                self.assertNotIn(b"\r", raw, rel)
                text = raw.decode("utf-8")
                if rel.endswith(".py"):
                    self.assertTrue(
                        text.startswith(f"# Generated from cs-object {pkg_version};"),
                        rel,
                    )
                else:
                    self.assertTrue(
                        text.startswith(f"<!-- Generated from cs-object {pkg_version};"),
                        rel,
                    )

            md_files = [
                out_dir / "authoring-contract.md",
                *sorted((out_dir / "authoring" / "references").glob("*.md")),
            ]
            for md_file in md_files:
                text = md_file.read_text(encoding="utf-8")
                for target in LINK_RE.findall(_strip_fences(text)):
                    if target.startswith("https://"):
                        continue
                    rel_part, _, anchor = target.partition("#")
                    dest = md_file if not rel_part else (md_file.parent / rel_part).resolve()
                    self.assertTrue(
                        dest.is_file(),
                        f"Broken link {target!r} in {md_file.relative_to(out_dir)}",
                    )
                    if anchor and dest.suffix == ".md":
                        anchors = _heading_anchors(dest.read_text(encoding="utf-8"))
                        self.assertIn(
                            anchor,
                            anchors,
                            f"Missing anchor #{anchor} in {dest.name} (from {md_file.name})",
                        )

    def test_invalid_flag_combinations_exit_two(self) -> None:
        for argv in (
            ("--list", "core"),
            ("--list", "--out", "x.md"),
            ("--list", "--out-dir", "out"),
            ("--out", "x.md", "--out-dir", "out"),
            ("core", "--out-dir", "out"),
        ):
            result = self.run_guide(*argv)
            self.assertEqual(result.returncode, 2, (argv, result.stderr))

    def test_unwritable_destination_reports_failure(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            result = self.run_guide("--out", directory)
            self.assertEqual(result.returncode, 1)
            self.assertIn("error:", result.stderr)
            self.assertEqual(result.stdout, "")

            blocker = Path(directory) / "not-a-dir"
            blocker.write_text("x", encoding="utf-8")
            bad_dir = self.run_guide("--out-dir", str(blocker))
            self.assertEqual(bad_dir.returncode, 1)
            self.assertIn("error:", bad_dir.stderr)
