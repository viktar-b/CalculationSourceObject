from __future__ import annotations

import ast
from contextlib import redirect_stderr
from importlib.metadata import version
from importlib.resources import files
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

import cso_python.catalog as catalog
import cso_python.function_calls as function_calls
import cso_python.guidance as guidance

FENCE_RE = re.compile(r"^```.*?^```", re.MULTILINE | re.DOTALL)
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$", re.MULTILINE)
FRONTMATTER_RE = re.compile(r"\A---\n([\s\S]*?)\n---\n")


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

    def test_all_packaged_authoring_files_are_listed_and_readable(self) -> None:
        pkg_version = version("cs-object")
        listed = self.run_guide("--list", "--json")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        payload = json.loads(listed.stdout)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["version"], pkg_version)
        topics_by_name = {item["topic"]: item for item in payload["topics"]}
        sources = {item["source"] for item in payload["topics"]}

        # Every file packaged beneath cso_python/authoring/ must be exported.
        authoring_root = files("cso_python").joinpath("authoring")
        for rel_parts, _ in guidance._walk_traversable(authoring_root):
            rel = "authoring/" + "/".join(rel_parts)
            self.assertIn(rel, sources, f"Unlisted packaged authoring file: {rel}")

        for expected in (
            "core",
            "tables-and-checks",
            "external-functions",
            "browser-artifacts",
            "metadata-and-layout",
            "examples/minimal",
            "examples/choices_and_table",
            "examples/external_assumption",
            "skills/author-calc",
            "skills/review-calc",
        ):
            self.assertIn(expected, topics_by_name)

        self.assertEqual(topics_by_name["skills/author-calc"]["kind"], "skill")
        self.assertEqual(
            topics_by_name["skills/author-calc"]["export"],
            ".agents/skills/author-calc/SKILL.md",
        )

        plain = self.run_guide("--list")
        self.assertEqual(plain.returncode, 0, plain.stderr)
        self.assertIn("tables-and-checks", plain.stdout)
        self.assertIn("skills/author-calc", plain.stdout)

        topic = self.run_guide("tables-and-checks")
        self.assertEqual(topic.returncode, 0, topic.stderr)
        self.assertIn(f"cs-object {pkg_version}", topic.stdout)
        self.assertIn("#", topic.stdout)

        example = self.run_guide("examples/minimal")
        self.assertEqual(example.returncode, 0, example.stderr)
        self.assertTrue(example.stdout.startswith("# Generated from cs-object "))

        for skill_name in ("author-calc", "review-calc"):
            skill = self.run_guide(f"skills/{skill_name}")
            self.assertEqual(skill.returncode, 0, skill.stderr)
            fm = FRONTMATTER_RE.match(skill.stdout)
            self.assertIsNotNone(fm, f"Frontmatter must remain at byte 0 for {skill_name}")
            assert fm is not None
            self.assertIn(f"name: {skill_name}", fm.group(1))
            self.assertNotIn("disable-model-invocation", fm.group(1))
            rest = skill.stdout[fm.end() :].lstrip("\n")
            self.assertTrue(
                rest.startswith(f"<!-- Generated from cs-object {pkg_version};"),
                skill_name,
            )

        unknown = self.run_guide("no-such-topic")
        self.assertEqual(unknown.returncode, 2)
        self.assertIn("Unknown authoring topic", unknown.stderr)

    def test_frontmatter_and_bom_edge_cases(self) -> None:
        # Empty ---\n---\n followed by a body horizontal rule must not stamp mid-body.
        empty_fm = "---\n---\n\n# Title\n\n---\n\nAfter HR\n"
        stamped_empty = guidance._stamp_content(empty_fm, "s/SKILL.md")
        self.assertTrue(stamped_empty.startswith(guidance.GENERATED_PREFIX_MD))

        # Trailing spaces on fence still keep frontmatter at byte 0.
        ws_fm = "--- \nname: x\ndescription: >\n  Multi-line description.\n---\n# Title\n"
        stamped_ws = guidance._stamp_content(ws_fm, "s/SKILL.md")
        self.assertTrue(stamped_ws.startswith("--- \nname: x\n"))
        self.assertEqual(
            guidance._frontmatter_description(guidance._split_frontmatter(ws_fm)[0]),
            "Multi-line description.",
        )

        # UTF-8 BOM on a stale generated file must still be detected as generated.
        stamped = guidance._stamp_content("---\nname: x\n---\n# Title\n", "s/SKILL.md")
        self.assertTrue(guidance._is_generated_copy("\ufeff" + stamped, "s/SKILL.md"))

    def test_out_dir_exports_tree_skills_resolves_links_and_excludes_from_catalog(self) -> None:
        pkg_version = version("cs-object")
        with tempfile.TemporaryDirectory() as directory:
            out_dir = Path(directory) / "project"
            exported = self.run_guide("--out-dir", str(out_dir), "--json")
            self.assertEqual(exported.returncode, 0, exported.stderr)
            payload = json.loads(exported.stdout)
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["removed"], [])
            self.assertIn("authoring-contract.md", payload["files"])
            self.assertIn("authoring/references/tables-and-checks.md", payload["files"])
            self.assertIn("authoring/examples/minimal.cso.py", payload["files"])
            self.assertIn(".agents/skills/author-calc/SKILL.md", payload["files"])
            self.assertIn(".agents/skills/review-calc/SKILL.md", payload["files"])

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
                elif rel.startswith(".agents/skills/"):
                    fm = FRONTMATTER_RE.match(text)
                    self.assertIsNotNone(fm, rel)
                    assert fm is not None
                    rest = text[fm.end() :].lstrip("\n")
                    self.assertTrue(
                        rest.startswith(f"<!-- Generated from cs-object {pkg_version};"),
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
                *sorted((out_dir / ".agents" / "skills").glob("*/SKILL.md")),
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

            # Directory discovery skips generated exemplars, while explicit file targets still work.
            _, discovered = catalog.discover_sources(out_dir)
            self.assertEqual(discovered, [])
            explicit_example = out_dir / "authoring" / "examples" / "minimal.cso.py"
            _, explicit_found = catalog.discover_sources(explicit_example)
            self.assertEqual(explicit_found, [explicit_example.resolve()])

            # CRLF on exported Markdown still passes --check, while CRLF on .cso.py fails.
            contract_path = out_dir / "authoring-contract.md"
            contract_path.write_bytes(contract_path.read_bytes().replace(b"\n", b"\r\n"))
            checked_crlf_md = self.run_guide("--out-dir", str(out_dir), "--check", "--json")
            self.assertEqual(checked_crlf_md.returncode, 0, checked_crlf_md.stdout)

            explicit_example.write_bytes(explicit_example.read_bytes().replace(b"\n", b"\r\n"))
            checked_crlf_py = self.run_guide("--out-dir", str(out_dir), "--check", "--json")
            self.assertEqual(checked_crlf_py.returncode, 1)
            self.assertEqual(
                json.loads(checked_crlf_py.stdout)["stale"],
                ["authoring/examples/minimal.cso.py"],
            )

    def test_out_dir_check_upgrade_pruning_and_collision_protection(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out_dir = Path(directory) / "project"
            self.assertEqual(self.run_guide("--out-dir", str(out_dir)).returncode, 0)

            # Custom user-owned skill (no generated marker) must survive untouched.
            custom_skill = out_dir / ".agents" / "skills" / "team-check" / "SKILL.md"
            custom_skill.parent.mkdir(parents=True, exist_ok=True)
            custom_bytes = b"---\nname: team-check\ndescription: Project custom skill.\n---\n\n# Team check\n"
            custom_skill.write_bytes(custom_bytes)

            # Stale generated skill and stale nested reference must both be pruned along with empty dirs.
            obsolete_skill = out_dir / ".agents" / "skills" / "obsolete-skill" / "SKILL.md"
            obsolete_skill.parent.mkdir(parents=True, exist_ok=True)
            obsolete_skill.write_text(
                "---\nname: obsolete-skill\ndescription: Old skill.\n---\n\n"
                "<!-- Generated from cs-object 0.9.0; do not edit this copy. -->\n\n# Old\n",
                encoding="utf-8",
            )
            obsolete_ref = out_dir / "authoring" / "references" / "nested" / "old.md"
            obsolete_ref.parent.mkdir(parents=True, exist_ok=True)
            obsolete_ref.write_text(
                "<!-- Generated from cs-object 0.9.0; do not edit this copy. -->\n\n# Old ref\n",
                encoding="utf-8",
            )

            # Legacy 1.2.0 starter skill (unstamped) upgrades seamlessly without --force.
            author_skill = out_dir / ".agents" / "skills" / "author-calc" / "SKILL.md"
            author_skill.write_text(
                "---\nname: author-calc\n---\nInvoke `$author-calc` when creating or updating a calculation in this project.\n",
                encoding="utf-8",
            )
            missing_ref = out_dir / "authoring" / "references" / "browser-artifacts.md"
            missing_ref.unlink()

            drift = self.run_guide("--out-dir", str(out_dir), "--check", "--json")
            self.assertEqual(drift.returncode, 1)
            drift_payload = json.loads(drift.stdout)
            self.assertFalse(drift_payload["ok"])
            self.assertEqual(drift_payload["missing"], ["authoring/references/browser-artifacts.md"])
            self.assertEqual(drift_payload["stale"], [".agents/skills/author-calc/SKILL.md"])
            self.assertEqual(
                drift_payload["extra"],
                [
                    ".agents/skills/obsolete-skill/SKILL.md",
                    "authoring/references/nested/old.md",
                ],
            )

            plain_drift = self.run_guide("--out-dir", str(out_dir), "--check")
            self.assertEqual(plain_drift.returncode, 1)
            self.assertIn("missing:", plain_drift.stderr)
            self.assertIn("stale:", plain_drift.stderr)
            self.assertIn("extra:", plain_drift.stderr)

            synced = self.run_guide("--out-dir", str(out_dir), "--json")
            self.assertEqual(synced.returncode, 0, synced.stderr)
            sync_payload = json.loads(synced.stdout)
            self.assertEqual(
                sync_payload["removed"],
                [
                    ".agents/skills/obsolete-skill/SKILL.md",
                    "authoring/references/nested/old.md",
                ],
            )
            self.assertFalse(obsolete_skill.parent.exists())
            self.assertFalse(obsolete_ref.parent.exists())
            self.assertEqual(custom_skill.read_bytes(), custom_bytes)
            self.assertTrue(missing_ref.is_file())

            # Non-generated colliding custom skill is protected unless --force is passed.
            custom_override = "---\nname: author-calc\ndescription: Custom company skill.\n---\n# Custom\n"
            author_skill.write_text(custom_override, encoding="utf-8")
            refused = self.run_guide("--out-dir", str(out_dir), "--json")
            self.assertEqual(refused.returncode, 1)
            refused_payload = json.loads(refused.stdout)
            self.assertFalse(refused_payload["ok"])
            self.assertIn("--force", refused_payload["diagnostics"][0]["message"])
            self.assertEqual(author_skill.read_text(encoding="utf-8"), custom_override)

            forced = self.run_guide("--out-dir", str(out_dir), "--force", "--json")
            self.assertEqual(forced.returncode, 0, forced.stdout + forced.stderr)
            self.assertTrue(json.loads(forced.stdout)["ok"])
            recheck = self.run_guide("--out-dir", str(out_dir), "--check", "--json")
            self.assertEqual(recheck.returncode, 0, recheck.stdout)

    def test_symlink_containment_and_preflight_atomicity(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            outside = root / "outside.md"
            outside.write_text("keep outside untouched\n", encoding="utf-8")

            # 1. Mid-loop symlink aborts before mutating earlier files.
            proj = root / "proj"
            (proj / ".agents" / "skills" / "review-calc").mkdir(parents=True)
            sentinel = "<!-- Generated from cs-object 1.1.0; do not edit this copy. -->\n"
            (proj / "authoring-contract.md").write_text(sentinel, encoding="utf-8")
            link = proj / ".agents" / "skills" / "review-calc" / "SKILL.md"
            try:
                link.symlink_to(outside)
            except OSError:
                self.skipTest("Symlinks are not permitted in this environment")

            exported = self.run_guide("--out-dir", str(proj), "--json")
            self.assertEqual(exported.returncode, 1)
            self.assertIn("symlink", json.loads(exported.stdout)["diagnostics"][0]["message"])
            self.assertEqual(outside.read_text(encoding="utf-8"), "keep outside untouched\n")
            self.assertEqual((proj / "authoring-contract.md").read_text(encoding="utf-8"), sentinel)

            # 2. --out refuses symlink targets without touching outside file.
            out_link = root / "contract-link.md"
            out_link.symlink_to(outside)
            out_res = self.run_guide("--out", str(out_link))
            self.assertEqual(out_res.returncode, 1)
            self.assertIn("symlink", out_res.stderr)
            self.assertEqual(outside.read_text(encoding="utf-8"), "keep outside untouched\n")

            # 3. Intermediate .agents symlink is not traversed during --check.
            shared = root / "shared_agents"
            (shared / "skills" / "ext-gen").mkdir(parents=True)
            (shared / "skills" / "ext-gen" / "SKILL.md").write_text(
                "---\nname: ext-gen\n---\n\n<!-- Generated from cs-object 0.9.0; do not edit this copy. -->\n",
                encoding="utf-8",
            )
            proj2 = root / "proj2"
            proj2.mkdir()
            (proj2 / ".agents").symlink_to(shared)
            checked = self.run_guide("--out-dir", str(proj2), "--check", "--json")
            self.assertEqual(checked.returncode, 1)
            checked_payload = json.loads(checked.stdout)
            self.assertEqual(checked_payload["extra"], [])
            self.assertIn(".agents/skills/author-calc/SKILL.md", checked_payload["stale"])

            # 4. Root --out-dir symlink is rejected cleanly.
            dir_link = root / "dir-link"
            dir_link.symlink_to(proj2)
            root_symlink = self.run_guide("--out-dir", str(dir_link), "--json")
            self.assertEqual(root_symlink.returncode, 1)
            self.assertIn("symlink", json.loads(root_symlink.stdout)["diagnostics"][0]["message"])

    def test_invalid_flag_combinations_exit_two(self) -> None:
        for argv in (
            ("--list", "core"),
            ("--list", "--out", "x.md"),
            ("--list", "--out-dir", "out"),
            ("--list", "--check"),
            ("--list", "--force"),
            ("--check",),
            ("--force",),
            ("core", "--check"),
            ("core", "--json"),
            ("--out", "x.md", "--check"),
            ("--out", "x.md", "--force"),
            ("--out-dir", "out", "--check", "--force"),
            ("--out", "x.md", "--out-dir", "out"),
            ("core", "--out-dir", "out"),
        ):
            result = self.run_guide(*argv)
            self.assertEqual(result.returncode, 2, (argv, result.stdout, result.stderr))
            if "--json" in argv:
                self.assertFalse(json.loads(result.stdout)["ok"])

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

            bad_check = self.run_guide("--out-dir", str(blocker), "--check")
            self.assertEqual(bad_check.returncode, 1)
            self.assertIn("error:", bad_check.stderr)

            bad_check_json = self.run_guide("--out-dir", str(blocker), "--check", "--json")
            self.assertEqual(bad_check_json.returncode, 1)
            self.assertFalse(json.loads(bad_check_json.stdout)["ok"])

    def test_non_py_md_skill_assets_list_read_sync_and_check_without_crashing(self) -> None:
        from unittest.mock import patch

        self.assertIsNone(guidance._header_line(".agents/skills/demo/assets/config.json"))
        self.assertEqual(
            guidance._stamp_content('{"ok": true}\r\n', ".agents/skills/demo/assets/config.json"),
            '{"ok": true}\n',
        )

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pkg = root / "fake_pkg"
            skill_assets = pkg / "authoring" / "skills" / "demo-skill" / "assets"
            skill_assets.mkdir(parents=True)
            (pkg / "authoring.md").write_text("# Contract\n", encoding="utf-8")
            (pkg / "authoring" / "skills" / "demo-skill" / "SKILL.md").write_text(
                "---\nname: demo-skill\ndescription: Demo skill.\n---\n\n# Demo\n",
                encoding="utf-8",
            )
            (skill_assets / "config.json").write_text('{"mode": "strict"}\n', encoding="utf-8")
            (skill_assets / "notes.txt").write_text("line1\r\nline2\r\n", encoding="utf-8")
            (skill_assets / "schema.yaml").write_text("version: 1\n", encoding="utf-8")
            (skill_assets / "diagram.svg").write_text(
                '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n', encoding="utf-8"
            )
            png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            (skill_assets / "icon.png").write_bytes(png_bytes)

            out_dir = root / "exported"
            with patch.object(guidance, "files", return_value=pkg):
                topics = {item["topic"]: item for item in guidance.list_topics()}
                for rel_asset in (
                    "assets/config.json",
                    "assets/notes.txt",
                    "assets/schema.yaml",
                    "assets/diagram.svg",
                    "assets/icon.png",
                ):
                    topic_key = f"skills/demo-skill/{rel_asset}"
                    self.assertIn(topic_key, topics)
                    self.assertEqual(topics[topic_key]["kind"], "skill-asset")

                # Reading text skill assets succeeds without injecting invalid comment headers.
                config_text = guidance.read_topic("skills/demo-skill/assets/config.json")
                self.assertEqual(json.loads(config_text), {"mode": "strict"})
                self.assertEqual(
                    guidance.read_topic("skills/demo-skill/assets/notes.txt"),
                    "line1\nline2\n",
                )

                # Binary skill assets fail cleanly as text topics and export raw bytes via --out.
                self.assertEqual(
                    guidance.read_topic_bytes("skills/demo-skill/assets/icon.png"),
                    png_bytes,
                )
                with self.assertRaises(ValueError) as binary_err:
                    guidance.read_topic("skills/demo-skill/assets/icon.png")
                self.assertIn("--out", str(binary_err.exception))

                stderr_buf = io.StringIO()
                with redirect_stderr(stderr_buf):
                    code = guidance.authoring_from_argv(
                        ["skills/demo-skill/assets/icon.png"]
                    )
                self.assertEqual(code, 2)
                self.assertIn("--out", stderr_buf.getvalue())

                direct_png = root / "direct-icon.png"
                code = guidance.authoring_from_argv(
                    ["skills/demo-skill/assets/icon.png", "--out", str(direct_png)]
                )
                self.assertEqual(code, 0)
                self.assertEqual(direct_png.read_bytes(), png_bytes)

                # Initial export, check, and idempotent re-sync all succeed.
                synced = guidance.sync_export(out_dir)
                self.assertIn(".agents/skills/demo-skill/assets/config.json", synced["written"])
                self.assertIn(".agents/skills/demo-skill/assets/icon.png", synced["written"])
                self.assertEqual(
                    (out_dir / ".agents/skills/demo-skill/assets/icon.png").read_bytes(),
                    png_bytes,
                )
                self.assertEqual(
                    (out_dir / ".agents/skills/demo-skill/assets/notes.txt").read_bytes(),
                    b"line1\nline2\n",
                )

                checked = guidance.check_export(out_dir)
                self.assertTrue(checked["ok"], checked)
                self.assertEqual(checked["missing"], [])
                self.assertEqual(checked["stale"], [])
                self.assertEqual(checked["extra"], [])

                # Idempotent re-sync without --force succeeds when assets match packaged bytes.
                resynced = guidance.sync_export(out_dir, force=False)
                self.assertIn(".agents/skills/demo-skill/assets/config.json", resynced["written"])

                # User edit is detected as stale and protected unless --force is passed.
                config_path = out_dir / ".agents/skills/demo-skill/assets/config.json"
                config_path.write_text('{"mode": "custom"}\n', encoding="utf-8")
                drift = guidance.check_export(out_dir)
                self.assertFalse(drift["ok"])
                self.assertEqual(
                    drift["stale"], [".agents/skills/demo-skill/assets/config.json"]
                )
                with self.assertRaises(OSError) as refused:
                    guidance.sync_export(out_dir, force=False)
                self.assertIn("--force", str(refused.exception))

                # --force restores exact bytes, CRLF on UTF-8 text assets stays valid, and binary PNGs stay byte-exact.
                guidance.sync_export(out_dir, force=True)
                self.assertTrue(guidance.check_export(out_dir)["ok"])

                notes_path = out_dir / ".agents/skills/demo-skill/assets/notes.txt"
                notes_path.write_bytes(b"line1\r\nline2\r\n")
                self.assertTrue(guidance.check_export(out_dir)["ok"])
                self.assertIn(
                    ".agents/skills/demo-skill/assets/notes.txt",
                    guidance.sync_export(out_dir, force=False)["written"],
                )
                self.assertEqual(notes_path.read_bytes(), b"line1\nline2\n")

                icon_path = out_dir / ".agents/skills/demo-skill/assets/icon.png"
                icon_path.write_bytes(png_bytes.replace(b"\r\n", b"\n"))
                binary_drift = guidance.check_export(out_dir)
                self.assertFalse(binary_drift["ok"])
                self.assertEqual(
                    binary_drift["stale"], [".agents/skills/demo-skill/assets/icon.png"]
                )
                with self.assertRaises(OSError) as binary_refused:
                    guidance.sync_export(out_dir, force=False)
                self.assertIn("--force", str(binary_refused.exception))
                icon_path.write_bytes(png_bytes)
                self.assertTrue(guidance.check_export(out_dir)["ok"])

                config_path.unlink()
                missing = guidance.check_export(out_dir)
                self.assertFalse(missing["ok"])
                self.assertEqual(
                    missing["missing"], [".agents/skills/demo-skill/assets/config.json"]
                )

    def test_guidance_module_hygiene_and_help_text(self) -> None:
        self.assertFalse(hasattr(guidance, "_atomic_write_text"))
        help_res = self.run_guide("--help")
        self.assertEqual(help_res.returncode, 0, help_res.stderr)
        self.assertIn("raw bytes for binary assets", help_res.stdout)

    def test_authoring_contract_topics_and_functions_match_package(self) -> None:
        canonical = files("cso_python").joinpath("authoring.md").read_text(encoding="utf-8")

        # 1. Optional reference topics and exemplars map 1:1 to packaged files.
        section_match = re.search(
            r"^## Optional reference topics\n([\s\S]*?)(?=^## |\Z)",
            canonical,
            re.MULTILINE,
        )
        self.assertIsNotNone(section_match, "Missing Optional reference topics section")
        assert section_match is not None
        linked = set(LINK_RE.findall(_strip_fences(section_match.group(1))))
        topics = guidance.list_topics()
        expected_refs = {item["source"] for item in topics if item["kind"] == "reference"}
        expected_examples = {item["source"] for item in topics if item["kind"] == "example"}
        self.assertEqual(
            {target for target in linked if target.startswith("authoring/references/")},
            expected_refs,
        )
        self.assertEqual(
            {target for target in linked if target.startswith("authoring/examples/")},
            expected_examples,
        )

        # 2. Supported function list and count match FUNCTION_CALLS.
        formulas_match = re.search(
            r"^## Formulas and document items\n([\s\S]*?)(?=^## |\Z)",
            canonical,
            re.MULTILINE,
        )
        self.assertIsNotNone(formulas_match, "Missing Formulas and document items section")
        assert formulas_match is not None
        formulas_body = formulas_match.group(1)
        count_match = re.search(r"the\s+(\d+)\s+calls\s+below", formulas_body)
        self.assertIsNotNone(count_match, "Missing documented call count")
        assert count_match is not None
        list_line = next(
            (
                line
                for line in formulas_body.splitlines()
                if line.startswith("`abs`,")
            ),
            "",
        )
        self.assertTrue(list_line, "Missing documented function call list line")
        documented_names = re.findall(r"`([a-z0-9_]+)`", list_line)
        expected_names = [call.name for call in function_calls.FUNCTION_CALLS]
        self.assertEqual(int(count_match.group(1)), len(expected_names))
        self.assertEqual(set(documented_names), set(expected_names))
        self.assertEqual(len(documented_names), len(expected_names))

    def test_packaged_exemplars_lint_strict_and_execute_cleanly(self) -> None:
        examples = [item for item in guidance.list_topics() if item["kind"] == "example"]
        self.assertGreaterEqual(len(examples), 3)
        pkg_root = files("cso_python")
        with tempfile.TemporaryDirectory() as directory:
            for item in examples:
                src = pkg_root.joinpath(*item["source"].split("/"))
                dest = Path(directory) / Path(item["source"]).name
                dest.write_bytes(src.read_bytes())

                lint_res = subprocess.run(
                    [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", "lint", str(dest), "--strict"],
                    text=True,
                    encoding="utf-8",
                    capture_output=True,
                    check=False,
                )
                self.assertEqual(lint_res.returncode, 0, (item["source"], lint_res.stdout, lint_res.stderr))
                lint_payload = json.loads(lint_res.stdout)
                self.assertTrue(lint_payload["ok"], (item["source"], lint_payload))
                self.assertEqual(lint_payload["counts"]["error"], 0, item["source"])
                self.assertEqual(lint_payload["counts"]["warning"], 0, item["source"])

                cat_res = subprocess.run(
                    [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", "catalog", "list", str(dest)],
                    text=True,
                    encoding="utf-8",
                    capture_output=True,
                    check=False,
                )
                self.assertEqual(cat_res.returncode, 0, (item["source"], cat_res.stderr))
                calcs = json.loads(cat_res.stdout)["calculations"]
                self.assertEqual(len(calcs), 1, (item["source"], calcs))
                fn_name = calcs[0]["function"]

                exec_res = subprocess.run(
                    [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", "execute", str(dest), "--function", fn_name],
                    text=True,
                    encoding="utf-8",
                    capture_output=True,
                    check=False,
                )
                self.assertEqual(exec_res.returncode, 0, (item["source"], exec_res.stderr))
                exec_payload = json.loads(exec_res.stdout)
                self.assertTrue(exec_payload["ok"], (item["source"], exec_payload))
                self.assertEqual(exec_payload["diagnostics"], [], item["source"])

    def test_authoring_markdown_python_snippets_parse_as_valid_python(self) -> None:
        pkg_root = files("cso_python")
        md_topics = [
            item for item in guidance.list_topics() if item["kind"] in ("contract", "reference")
        ]
        py_fence_re = re.compile(r"^```python[ \t]*\n([\s\S]*?)^```", re.MULTILINE)
        block_count = 0
        for item in md_topics:
            text = pkg_root.joinpath(*item["source"].split("/")).read_text(encoding="utf-8")
            for index, match in enumerate(py_fence_re.finditer(text), start=1):
                block_count += 1
                try:
                    ast.parse(match.group(1))
                except SyntaxError as error:
                    self.fail(f"Invalid Python syntax in {item['source']} block #{index}: {error}")
        self.assertGreaterEqual(block_count, 8)
