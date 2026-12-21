"""Read, export, and verify version-matched authoring guidance."""

from __future__ import annotations

import argparse
from importlib.resources import files
from importlib.resources.abc import Traversable
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from typing import Literal, TypedDict

from .runtime_support import package_version

GENERATED_PREFIX_PY = "# Generated from cs-object "
GENERATED_PREFIX_MD = "<!-- Generated from cs-object "

_FRONTMATTER_RE = re.compile(r"\A(---[ \t]*\n(?:[^\n]+\n)+?---[ \t]*(?:\n|\Z))")
_LEGACY_STARTER_SKILL_SIGNATURES: dict[str, str] = {
    ".agents/skills/author-calc/SKILL.md": "Invoke `$author-calc` when creating or updating a calculation in this project.",
    ".agents/skills/review-calc/SKILL.md": "Invoke `$review-calc <calculations/file.cso.py>` to audit a calculation before delivery.",
}
_MANAGED_SUBDIRS: tuple[tuple[str, ...], ...] = (
    ("authoring", "references"),
    ("authoring", "examples"),
    (".agents", "skills"),
)

TopicKind = Literal["contract", "reference", "example", "skill", "skill-asset"]


class TopicEntry(TypedDict):
    topic: str
    kind: TopicKind
    source: str
    export: str
    summary: str


class ExportCheckResult(TypedDict):
    ok: bool
    missing: list[str]
    stale: list[str]
    extra: list[str]


class SyncExportResult(TypedDict):
    written: list[str]
    removed: list[str]


def _package_version() -> str:
    return package_version()


def _supports_stamp(relative: str) -> bool:
    return relative.endswith((".py", ".md"))


def _normalize_text(raw: str) -> str:
    text = raw.removeprefix("\ufeff")
    return text.replace("\r\n", "\n")


def _split_frontmatter(raw: str) -> tuple[str, str]:
    normalized = _normalize_text(raw)
    match = _FRONTMATTER_RE.match(normalized)
    if not match:
        return "", normalized
    frontmatter = match.group(1)
    if not frontmatter.endswith("\n"):
        frontmatter += "\n"
    return frontmatter, normalized[match.end() :]


def _header_line(relative: str) -> str | None:
    ver = _package_version()
    if relative.endswith(".py"):
        return f"{GENERATED_PREFIX_PY}{ver}; do not edit this copy."
    if relative.endswith(".md"):
        return f"{GENERATED_PREFIX_MD}{ver}; do not edit this copy. -->"
    return None


def _stamp_content(raw: str, relative: str) -> str:
    normalized = _normalize_text(raw)
    marker = _header_line(relative)
    if marker is None:
        return normalized
    if relative.endswith(".md"):
        frontmatter, body = _split_frontmatter(normalized)
        if frontmatter:
            trimmed = body.lstrip("\n")
            return f"{frontmatter}\n{marker}\n\n{trimmed}"
    return f"{marker}\n\n{normalized}"


def _expected_export_bytes(root: Traversable, item: TopicEntry) -> bytes:
    rel = item["export"]
    entry = root.joinpath(*item["source"].split("/"))
    if _supports_stamp(rel):
        return _stamp_content(entry.read_text(encoding="utf-8"), rel).encode("utf-8")
    raw_bytes = entry.read_bytes()
    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return raw_bytes
    return _normalize_text(text).encode("utf-8")


def _is_generated_copy(content: str, relative: str) -> bool:
    normalized = _normalize_text(content)
    if relative.endswith(".py"):
        return normalized.startswith(GENERATED_PREFIX_PY)
    if relative.endswith(".md"):
        if normalized.startswith(GENERATED_PREFIX_MD):
            return True
        frontmatter, body = _split_frontmatter(normalized)
        if frontmatter:
            return body.lstrip("\n").startswith(GENERATED_PREFIX_MD)
    return False


def _is_legacy_starter_skill(content: str, relative: str) -> bool:
    signature = _LEGACY_STARTER_SKILL_SIGNATURES.get(relative)
    if signature is None:
        return False
    return signature in _normalize_text(content)


def _frontmatter_description(frontmatter: str) -> str:
    lines = frontmatter.splitlines()
    for index, line in enumerate(lines):
        if not line.startswith("description:"):
            continue
        value = line.split(":", 1)[1].strip()
        if value in {">", "|", ">-", "|-"}:
            collected: list[str] = []
            for follow in lines[index + 1 :]:
                if follow.startswith((" ", "\t")):
                    collected.append(follow.strip())
                elif not follow.strip():
                    continue
                else:
                    break
            return " ".join(part for part in collected if part)
        return value.strip("\"'")
    return ""


def _first_summary(text: str, *, is_markdown: bool) -> str:
    if is_markdown:
        frontmatter, body = _split_frontmatter(text)
        for line in body.splitlines():
            stripped = line.strip()
            if stripped.startswith("#"):
                return stripped.lstrip("#").strip()
        if frontmatter:
            return _frontmatter_description(frontmatter)
        return ""
    for line in _normalize_text(text).splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if 'title="' in stripped:
            return stripped.split('title="', 1)[1].split('"', 1)[0]
    return ""


def _walk_traversable(root: Traversable, prefix: tuple[str, ...] = ()) -> list[tuple[tuple[str, ...], Traversable]]:
    results: list[tuple[tuple[str, ...], Traversable]] = []
    for entry in sorted(root.iterdir(), key=lambda item: item.name):
        if entry.name == "__pycache__" or entry.name.endswith(".pyc"):
            continue
        parts = (*prefix, entry.name)
        if entry.is_dir():
            results.extend(_walk_traversable(entry, parts))
        elif entry.is_file():
            results.append((parts, entry))
    return results


def list_topics() -> list[TopicEntry]:
    root = files("cso_python")
    topics: list[TopicEntry] = [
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
        for skill_dir in sorted(skills.iterdir(), key=lambda item: item.name):
            if not skill_dir.is_dir() or skill_dir.name == "__pycache__":
                continue
            for rel_parts, entry in _walk_traversable(skill_dir):
                rel_posix = "/".join(rel_parts)
                is_primary = rel_parts == ("SKILL.md",)
                is_md = entry.name.endswith(".md")
                is_py = entry.name.endswith(".py")
                topic_name = (
                    f"skills/{skill_dir.name}"
                    if is_primary
                    else f"skills/{skill_dir.name}/{rel_posix}"
                )
                kind: TopicKind = "skill" if is_primary else "skill-asset"
                summary = ""
                if is_md or is_py:
                    try:
                        summary = _first_summary(
                            entry.read_text(encoding="utf-8"), is_markdown=is_md
                        )
                    except UnicodeDecodeError:
                        summary = ""
                topics.append(
                    {
                        "topic": topic_name,
                        "kind": kind,
                        "source": f"authoring/skills/{skill_dir.name}/{rel_posix}",
                        "export": f".agents/skills/{skill_dir.name}/{rel_posix}",
                        "summary": summary,
                    }
                )
    return topics


def read_topic_bytes(topic: str) -> bytes:
    entries = {item["topic"]: item for item in list_topics()}
    selected = entries.get(topic)
    if selected is None:
        known = ", ".join(entries)
        raise KeyError(f"Unknown authoring topic {topic!r}. Available: {known}")
    return _expected_export_bytes(files("cso_python"), selected)


def read_topic(topic: str) -> str:
    data = read_topic_bytes(topic)
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise ValueError(
            f"Authoring topic {topic!r} is a binary skill asset; pass --out to write raw bytes"
        ) from error


def _has_symlink_component(directory: Path, rel: str) -> Path | None:
    if directory.is_symlink():
        return directory
    current = directory
    for part in rel.split("/"):
        current = current / part
        if current.is_symlink():
            return current
    return None


def _managed_stale_files(directory: Path, expected: set[str]) -> list[str]:
    if directory.is_symlink():
        return []
    stale: list[str] = []
    for parts in _MANAGED_SUBDIRS:
        if _has_symlink_component(directory, "/".join(parts)) is not None:
            continue
        base = directory.joinpath(*parts)
        if not base.exists() or not base.is_dir():
            continue
        for current, dirs, filenames in os.walk(base, followlinks=False):
            current_path = Path(current)
            dirs[:] = sorted(
                name for name in dirs if not (current_path / name).is_symlink()
            )
            for filename in sorted(filenames):
                child = current_path / filename
                if child.is_symlink() or not child.is_file():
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


def _prune_empty_managed_dirs(directory: Path, removed_rel: str) -> None:
    for parts in _MANAGED_SUBDIRS:
        prefix = "/".join(parts) + "/"
        if not removed_rel.startswith(prefix):
            continue
        root = directory.joinpath(*parts)
        parent = directory.joinpath(*removed_rel.split("/")).parent
        while parent != root and parent.is_dir() and not parent.is_symlink():
            try:
                parent.rmdir()
            except OSError:
                break
            parent = parent.parent
        break


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=target.parent,
            prefix=f".{target.name}.",
            suffix=".tmp",
            delete=False,
        ) as handle:
            tmp_path = Path(handle.name)
            handle.write(data)
            handle.flush()
        os.replace(tmp_path, target)
    except BaseException:
        if tmp_path is not None:
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise


def _export_bytes_match(actual: bytes, expected: bytes, relative: str) -> bool:
    if actual == expected:
        return True
    if relative.endswith(".py"):
        return False
    try:
        expected.decode("utf-8")
        actual_text = actual.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return actual_text.replace("\r\n", "\n").encode("utf-8") == expected


def sync_export(directory: Path, *, force: bool = False) -> SyncExportResult:
    if directory.is_symlink():
        raise OSError(f"Refusing to traverse symlink directory {directory}")
    if directory.exists() and not directory.is_dir():
        raise OSError(f"{directory} is not a directory")

    root = files("cso_python")
    topics = list_topics()
    planned: list[tuple[str, Path, bytes]] = []

    # Preflight all targets and managed roots before writing or deleting anything.
    for parts in _MANAGED_SUBDIRS:
        symlink = _has_symlink_component(directory, "/".join(parts))
        if symlink is not None:
            raise OSError(f"Refusing to traverse symlink {symlink}")

    for item in topics:
        rel = item["export"]
        symlink = _has_symlink_component(directory, rel)
        if symlink is not None:
            raise OSError(f"Refusing to traverse or overwrite symlink {symlink}")
        target = directory.joinpath(*rel.split("/"))
        expected_bytes = _expected_export_bytes(root, item)
        if target.exists():
            if not target.is_file():
                raise OSError(f"Refusing to overwrite non-file {target}")
            if not force:
                if _supports_stamp(rel):
                    try:
                        existing = target.read_text(encoding="utf-8")
                    except UnicodeDecodeError as error:
                        raise OSError(
                            f"Refusing to overwrite non-generated file {rel}; pass --force to replace it"
                        ) from error
                    if not (
                        _is_generated_copy(existing, rel)
                        or _is_legacy_starter_skill(existing, rel)
                    ):
                        raise OSError(
                            f"Refusing to overwrite non-generated file {rel}; pass --force to replace it"
                        )
                elif not _export_bytes_match(target.read_bytes(), expected_bytes, rel):
                    raise OSError(
                        f"Refusing to overwrite non-generated file {rel}; pass --force to replace it"
                    )
        planned.append((rel, target, expected_bytes))

    written: list[str] = []
    for rel, target, data in planned:
        _atomic_write_bytes(target, data)
        written.append(rel)

    expected = {item["export"] for item in topics}
    removed: list[str] = []
    for rel in _managed_stale_files(directory, expected):
        target = directory.joinpath(*rel.split("/"))
        target.unlink()
        _prune_empty_managed_dirs(directory, rel)
        removed.append(rel)
    return {"written": written, "removed": removed}


def check_export(directory: Path) -> ExportCheckResult:
    if directory.is_symlink():
        raise OSError(f"Refusing to traverse symlink directory {directory}")
    if directory.exists() and not directory.is_dir():
        raise OSError(f"{directory} is not a directory")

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
        expected_bytes = _expected_export_bytes(root, item)
        actual_bytes = target.read_bytes()
        if not _export_bytes_match(actual_bytes, expected_bytes, rel):
            stale.append(rel)
    expected = {item["export"] for item in topics}
    extra = _managed_stale_files(directory, expected)
    return {
        "ok": not (missing or stale or extra),
        "missing": missing,
        "stale": stale,
        "extra": extra,
    }


def _emit_error(
    message: str, *, code: str, exit_code: int, as_json: bool
) -> int:
    if as_json:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "version": _package_version(),
                    "diagnostics": [{"code": code, "message": message}],
                }
            )
            + "\n"
        )
    else:
        sys.stderr.write(f"error: {message}\n")
    return exit_code


def authoring_from_argv(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m cso_python authoring",
        description="Read, export, or verify version-matched authoring guidance and agent skills.",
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
        help="Verify that --out-dir matches the installed cs-object guidance without writing.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Allow --out-dir to overwrite existing non-generated files.",
    )
    target = parser.add_mutually_exclusive_group()
    target.add_argument(
        "--out",
        type=Path,
        help="Write one topic to a file instead of stdout (UTF-8/LF for text, raw bytes for binary assets).",
    )
    target.add_argument(
        "--out-dir",
        type=Path,
        help="Export authoring-contract.md, authoring/, and .agents/skills/ into a directory.",
    )
    args = parser.parse_args(argv)

    if args.list:
        if (
            args.topic is not None
            or args.out is not None
            or args.out_dir is not None
            or args.check
            or args.force
        ):
            return _emit_error(
                "--list cannot be combined with a topic, --out, --out-dir, --check, or --force",
                code="INVALID_ARGUMENTS",
                exit_code=2,
                as_json=args.json,
            )
        topics = list_topics()
        if args.json:
            sys.stdout.write(
                json.dumps({"ok": True, "version": _package_version(), "topics": topics})
                + "\n"
            )
        else:
            for item in topics:
                sys.stdout.write(f"{item['topic']:28s} {item['kind']:11s} {item['summary']}\n")
        return 0

    if args.check and args.out_dir is None:
        return _emit_error(
            "--check requires --out-dir",
            code="INVALID_ARGUMENTS",
            exit_code=2,
            as_json=args.json,
        )

    if args.force and (args.out_dir is None or args.check):
        return _emit_error(
            "--force requires --out-dir without --check",
            code="INVALID_ARGUMENTS",
            exit_code=2,
            as_json=args.json,
        )

    if args.out_dir is not None:
        if args.topic is not None:
            return _emit_error(
                "--out-dir cannot be combined with a topic",
                code="INVALID_ARGUMENTS",
                exit_code=2,
                as_json=args.json,
            )
        if args.check:
            try:
                status = check_export(args.out_dir)
            except OSError as error:
                return _emit_error(
                    str(error),
                    code="EXPORT_CHECK_FAILED",
                    exit_code=1,
                    as_json=args.json,
                )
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
                if status["missing"]:
                    sys.stderr.write(f"missing: {', '.join(status['missing'])}\n")
                if status["stale"]:
                    sys.stderr.write(f"stale: {', '.join(status['stale'])}\n")
                if status["extra"]:
                    sys.stderr.write(f"extra: {', '.join(status['extra'])}\n")
                sys.stderr.write(
                    f"Run 'cso authoring --out-dir {args.out_dir}' to sync.\n"
                )
            return 0 if status["ok"] else 1
        try:
            synced = sync_export(args.out_dir, force=args.force)
        except OSError as error:
            return _emit_error(
                str(error),
                code="EXPORT_FAILED",
                exit_code=1,
                as_json=args.json,
            )
        if args.json:
            sys.stdout.write(
                json.dumps(
                    {
                        "ok": True,
                        "version": _package_version(),
                        "directory": str(args.out_dir),
                        "files": synced["written"],
                        "removed": synced["removed"],
                    }
                )
                + "\n"
            )
        return 0

    if args.json:
        return _emit_error(
            "--json is supported only with --list or --out-dir",
            code="INVALID_ARGUMENTS",
            exit_code=2,
            as_json=True,
        )

    topic = args.topic or "core"
    if args.out is None:
        try:
            content = read_topic(topic)
        except KeyError as error:
            return _emit_error(
                str(error.args[0]),
                code="UNKNOWN_TOPIC",
                exit_code=2,
                as_json=False,
            )
        except ValueError as error:
            return _emit_error(
                str(error),
                code="BINARY_TOPIC",
                exit_code=2,
                as_json=False,
            )
        sys.stdout.write(content)
    else:
        try:
            data = read_topic_bytes(topic)
        except KeyError as error:
            return _emit_error(
                str(error.args[0]),
                code="UNKNOWN_TOPIC",
                exit_code=2,
                as_json=False,
            )
        try:
            if args.out.is_symlink():
                raise OSError(f"Refusing to overwrite symlink {args.out}")
            if args.out.exists() and not args.out.is_file():
                raise OSError(f"{args.out} is not a file")
            _atomic_write_bytes(args.out, data)
        except OSError as error:
            return _emit_error(
                str(error),
                code="EXPORT_FAILED",
                exit_code=1,
                as_json=False,
            )
    return 0
