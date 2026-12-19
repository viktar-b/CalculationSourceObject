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

import cso_python.catalog as catalog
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
