"""Read and export authoring guidance from the installed distribution."""

from __future__ import annotations

import argparse
from importlib.metadata import PackageNotFoundError, version
from importlib.resources import files
import json
from pathlib import Path
import sys


def _package_version() -> str:
    try:
        return version("cs-object")
    except PackageNotFoundError:
        return "bundled"


def _header(relative: str) -> str:
    ver = _package_version()
    if relative.endswith(".py"):
        return f"# Generated from cs-object {ver}; do not edit this copy.\n\n"
    return f"<!-- Generated from cs-object {ver}; do not edit this copy. -->\n\n"


def _first_summary(text: str, *, is_markdown: bool) -> str:
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if is_markdown and stripped.startswith("#"):
            return stripped.lstrip("#").strip()
        if not is_markdown and 'title="' in stripped:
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
    return _header(selected["export"]) + raw


def export_all(directory: Path) -> list[str]:
    root = files("cso_python")
    written: list[str] = []
    for item in list_topics():
        raw = root.joinpath(*item["source"].split("/")).read_text(encoding="utf-8")
        target = directory.joinpath(*item["export"].split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(_header(item["export"]) + raw, encoding="utf-8", newline="\n")
        written.append(item["export"])
    return written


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
        help="List available authoring contract, reference, and example topics.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit JSON output (for --list and --out-dir).",
    )
    target = parser.add_mutually_exclusive_group()
    target.add_argument(
        "--out", type=Path, help="Write one topic as UTF-8/LF instead of stdout."
    )
    target.add_argument(
        "--out-dir",
        type=Path,
        help="Write authoring-contract.md and authoring/references + examples into a directory.",
    )
    args = parser.parse_args(argv)

    if args.list:
        if args.topic is not None or args.out is not None or args.out_dir is not None:
            parser.exit(2, "error: --list cannot be combined with a topic, --out, or --out-dir\n")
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

    if args.out_dir is not None:
        if args.topic is not None:
            parser.exit(2, "error: --out-dir cannot be combined with a topic\n")
        try:
            written = export_all(args.out_dir)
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
