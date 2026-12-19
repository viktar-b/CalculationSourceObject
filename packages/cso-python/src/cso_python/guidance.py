"""Read and export authoring guidance from the installed distribution."""

from __future__ import annotations

import argparse
from importlib.metadata import PackageNotFoundError, version
from importlib.resources import files
import json
from pathlib import Path
import re
import sys

_FRONTMATTER_RE = re.compile(r"\A(---\n[\s\S]*?\n---\n)")
_GENERATED_PREFIX_PY = "# Generated from cs-object "
_GENERATED_PREFIX_MD = "<!-- Generated from cs-object "
_MANAGED_SUBDIRS: tuple[tuple[str, ...], ...] = (
    ("authoring", "references"),
    ("authoring", "examples"),
    (".agents", "skills"),
)


def _package_version() -> str:
    try:
        return version("cs-object")
    except PackageNotFoundError:
        return "bundled"


def _header_line(relative: str) -> str:
    ver = _package_version()
    if relative.endswith(".py"):
        return f"{_GENERATED_PREFIX_PY}{ver}; do not edit this copy."
    return f"{_GENERATED_PREFIX_MD}{ver}; do not edit this copy. -->"


def _stamp_content(raw: str, relative: str) -> str:
    normalized = raw.replace("\r\n", "\n")
    marker = _header_line(relative)
    if not relative.endswith(".py"):
        match = _FRONTMATTER_RE.match(normalized)
        if match:
            frontmatter = match.group(1)
            body = normalized[match.end() :].lstrip("\n")
            return f"{frontmatter}\n{marker}\n\n{body}"
    return f"{marker}\n\n{normalized}"


def _is_generated_copy(content: str, relative: str) -> bool:
    normalized = content.replace("\r\n", "\n")
    if relative.endswith(".py"):
        return normalized.startswith(_GENERATED_PREFIX_PY)
    if normalized.startswith(_GENERATED_PREFIX_MD):
        return True
    match = _FRONTMATTER_RE.match(normalized)
    if match:
        rest = normalized[match.end() :].lstrip("\n")
        return rest.startswith(_GENERATED_PREFIX_MD)
    return False


def _first_summary(text: str, *, is_markdown: bool) -> str:
    normalized = text.replace("\r\n", "\n")
    if is_markdown:
        match = _FRONTMATTER_RE.match(normalized)
        body = normalized[match.end() :] if match else normalized
        for line in body.splitlines():
            stripped = line.strip()
            if stripped.startswith("#"):
                return stripped.lstrip("#").strip()
        if match:
            for line in match.group(1).splitlines():
                if line.startswith("description:"):
                    return line.split(":", 1)[1].strip()
        return ""
    for line in normalized.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if 'title="' in stripped:
            return stripped.split('title="', 1)[1].split('"', 1)[0]
    return ""


def list_topics() -> list[dict[str, str]]:
    root = files("cso_python")
    topics: list[dict[str, str]] = [
        {
            "topic": "core",
            "kind": "contract",
            "source": "authoring.md",
            "export": "authoring-contract.md",
            "summary": _first_summary(
                root.joinpath("authoring.md").read_text(encoding="utf-8"),
                is_markdown=True,
            ),
        }
    ]
    refs = root.joinpath("authoring", "references")
    if refs.is_dir():
        for entry in sorted(refs.iterdir(), key=lambda item: item.name):
            if entry.is_file() and entry.name.endswith(".md"):
                stem = entry.name[:-3]
                topics.append(
                    {
                        "topic": stem,
                        "kind": "reference",
                        "source": f"authoring/references/{entry.name}",
                        "export": f"authoring/references/{entry.name}",
                        "summary": _first_summary(
                            entry.read_text(encoding="utf-8"), is_markdown=True
                        ),
                    }
                )
    examples = root.joinpath("authoring", "examples")
    if examples.is_dir():
        for entry in sorted(examples.iterdir(), key=lambda item: item.name):
            if entry.is_file() and entry.name.endswith(".cso.py"):
                stem = entry.name[:-7]
                topics.append(
                    {
                        "topic": f"examples/{stem}",
                        "kind": "example",
                        "source": f"authoring/examples/{entry.name}",
                        "export": f"authoring/examples/{entry.name}",
                        "summary": _first_summary(
                            entry.read_text(encoding="utf-8"), is_markdown=False
                        ),
                    }
                )
    skills = root.joinpath("authoring", "skills")
    if skills.is_dir():
        for entry in sorted(skills.iterdir(), key=lambda item: item.name):
            if not entry.is_dir():
                continue
            skill_file = entry.joinpath("SKILL.md")
            if skill_file.is_file():
                topics.append(
                    {
                        "topic": f"skills/{entry.name}",
                        "kind": "skill",
                        "source": f"authoring/skills/{entry.name}/SKILL.md",
                        "export": f".agents/skills/{entry.name}/SKILL.md",
                        "summary": _first_summary(
                            skill_file.read_text(encoding="utf-8"), is_markdown=True
                        ),
                    }
                )
    return topics


def read_topic(topic: str) -> str:
    entries = {item["topic"]: item for item in list_topics()}
    selected = entries.get(topic)
    if selected is None:
        known = ", ".join(entries)
        raise KeyError(f"Unknown authoring topic {topic!r}. Available: {known}")
    raw = (
        files("cso_python")
        .joinpath(*selected["source"].split("/"))
        .read_text(encoding="utf-8")
    )
    return _stamp_content(raw, selected["export"])


def _managed_stale_files(directory: Path, expected: set[str]) -> list[str]:
    stale: list[str] = []
    for parts in _MANAGED_SUBDIRS:
        base = directory.joinpath(*parts)
        if not base.exists() or base.is_symlink() or not base.is_dir():
            continue
        stack: list[Path] = [base]
        while stack:
            current = stack.pop()
            for child in sorted(current.iterdir(), key=lambda item: item.name):
                if child.is_symlink():
                    continue
                if child.is_dir():
                    stack.append(child)
                    continue
                if not child.is_file():
                    continue
                rel = child.relative_to(directory).as_posix()
                if rel in expected:
                    continue
                try:
                    text = child.read_text(encoding="utf-8")
                except (OSError, UnicodeDecodeError):
                    continue
                if _is_generated_copy(text, rel):
                    stale.append(rel)
    return sorted(stale)


def _prune_empty_skill_dirs(directory: Path, removed_rel: str) -> None:
    if not removed_rel.startswith(".agents/skills/"):
        return
    skills_root = directory / ".agents" / "skills"
    parent = directory.joinpath(*removed_rel.split("/")).parent
    while parent != skills_root and parent.is_dir() and not parent.is_symlink():
        try:
            parent.rmdir()
        except OSError:
            break
        parent = parent.parent


def _has_symlink_component(directory: Path, rel: str) -> Path | None:
    current = directory
    for part in rel.split("/"):
        current = current / part
        if current.is_symlink():
            return current
    return None


def _sync_export(directory: Path) -> tuple[list[str], list[str]]:
    root = files("cso_python")
    topics = list_topics()
    written: list[str] = []
    for item in topics:
        rel = item["export"]
        symlink = _has_symlink_component(directory, rel)
        if symlink is not None:
            raise OSError(f"Refusing to traverse or overwrite symlink {symlink}")
        raw = root.joinpath(*item["source"].split("/")).read_text(encoding="utf-8")
        target = directory.joinpath(*rel.split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(
            _stamp_content(raw, rel), encoding="utf-8", newline="\n"
        )
        written.append(rel)

    expected = {item["export"] for item in topics}
    removed: list[str] = []
    for rel in _managed_stale_files(directory, expected):
        target = directory.joinpath(*rel.split("/"))
        target.unlink()
        _prune_empty_skill_dirs(directory, rel)
        removed.append(rel)
    return written, removed


def export_all(directory: Path) -> list[str]:
    written, _ = _sync_export(directory)
    return written


def check_export(directory: Path) -> dict[str, object]:
    root = files("cso_python")
    topics = list_topics()
    missing: list[str] = []
    stale: list[str] = []
    for item in topics:
        rel = item["export"]
        if _has_symlink_component(directory, rel) is not None:
            stale.append(rel)
            continue
        target = directory.joinpath(*rel.split("/"))
        if not target.exists():
            missing.append(rel)
            continue
        if not target.is_file():
            stale.append(rel)
            continue
        raw = root.joinpath(*item["source"].split("/")).read_text(encoding="utf-8")
        expected_bytes = _stamp_content(raw, rel).encode("utf-8")
        if target.read_bytes() != expected_bytes:
            stale.append(rel)
    expected = {item["export"] for item in topics}
    extra = _managed_stale_files(directory, expected)
    return {
        "ok": not (missing or stale or extra),
        "missing": missing,
        "stale": stale,
        "extra": extra,
    }


def authoring_from_argv(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m cso_python authoring",
        description="Read or export the authoring contract matching this cs-object version.",
    )
    parser.add_argument(
        "topic",
        nargs="?",
        default=None,
        help="Optional topic name (default: core). Use --list to see available topics.",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List available authoring contract, reference, example, and skill topics.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit JSON output (for --list and --out-dir).",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Check that --out-dir matches the installed cs-object guidance without writing.",
    )
    target = parser.add_mutually_exclusive_group()
    target.add_argument(
        "--out", type=Path, help="Write one topic as UTF-8/LF instead of stdout."
    )
    target.add_argument(
        "--out-dir",
        type=Path,
        help="Write authoring-contract.md, authoring/, and .agents/skills/ into a directory.",
    )
    args = parser.parse_args(argv)

    if args.list:
        if (
            args.topic is not None
            or args.out is not None
            or args.out_dir is not None
            or args.check
        ):
            parser.exit(
                2,
                "error: --list cannot be combined with a topic, --out, --out-dir, or --check\n",
            )
        topics = list_topics()
        if args.json:
            sys.stdout.write(
                json.dumps({"ok": True, "version": _package_version(), "topics": topics})
                + "\n"
            )
        else:
            for item in topics:
                sys.stdout.write(f"{item['topic']:28s} {item['kind']:10s} {item['summary']}\n")
        return 0

    if args.check and args.out_dir is None:
        parser.exit(2, "error: --check requires --out-dir\n")

    if args.out_dir is not None:
        if args.topic is not None:
            parser.exit(2, "error: --out-dir cannot be combined with a topic\n")
        if args.check:
            if args.out_dir.exists() and not args.out_dir.is_dir():
                parser.exit(1, f"error: {args.out_dir} is not a directory\n")
            try:
                status = check_export(args.out_dir)
            except OSError as error:
                parser.exit(1, f"error: {error}\n")
            if args.json:
                sys.stdout.write(
                    json.dumps(
                        {
                            "ok": status["ok"],
                            "version": _package_version(),
                            "directory": str(args.out_dir),
                            "missing": status["missing"],
                            "stale": status["stale"],
                            "extra": status["extra"],
                        }
                    )
                    + "\n"
                )
            elif not status["ok"]:
                for label in ("missing", "stale", "extra"):
                    items = status[label]
                    if isinstance(items, list) and items:
                        sys.stderr.write(f"{label}: {', '.join(items)}\n")
                sys.stderr.write(
                    f"Run 'cso authoring --out-dir {args.out_dir}' to sync.\n"
                )
            return 0 if status["ok"] else 1
        try:
            written, removed = _sync_export(args.out_dir)
        except OSError as error:
            parser.exit(1, f"error: {error}\n")
        if args.json:
            sys.stdout.write(
                json.dumps(
                    {
                        "ok": True,
                        "version": _package_version(),
                        "directory": str(args.out_dir),
                        "files": written,
                        "removed": removed,
                    }
                )
                + "\n"
            )
        return 0

    try:
        content = read_topic(args.topic or "core")
    except KeyError as error:
        parser.exit(2, f"error: {error.args[0]}\n")

    if args.out is None:
        sys.stdout.write(content)
    else:
        try:
            args.out.write_text(content, encoding="utf-8", newline="\n")
        except OSError as error:
            parser.exit(1, f"error: {error}\n")
    return 0
