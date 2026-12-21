"""Static discovery of .cso.py calculations and their downstream callers."""

from __future__ import annotations

import argparse
import ast
import json
import os
from pathlib import Path
import sys
from typing import Any

from .definitions import Definitions
from .describe import describe_input
from .guidance import GENERATED_PREFIX_PY
from .source import Capture, SourceError, find_decorator

PRUNED_DIRS = frozenset(
    {
        "_cso_bindings",
        "node_modules",
        "__pycache__",
        "dist",
        "build",
        "venv",
        "site-packages",
    }
)


def discover_sources(
    target: Path, *, project_root: Path | None = None
) -> tuple[Path, list[Path]]:
    resolved = target.resolve(strict=True)
    if resolved.is_file():
        root = project_root.resolve(strict=True) if project_root else resolved.parent
        return root, [resolved]
    root = project_root.resolve(strict=True) if project_root else resolved
    found: list[Path] = []
    for current, dirs, filenames in os.walk(resolved):
        current_path = Path(current)
        dirs[:] = sorted(
            name
            for name in dirs
            if name not in PRUNED_DIRS
            and not name.startswith(".")
            and not (current_path / name / "pyvenv.cfg").is_file()
        )
        for filename in sorted(filenames):
            if filename.endswith(".cso.py"):
                candidate = current_path / filename
                try:
                    with candidate.open("r", encoding="utf-8") as handle:
                        if handle.readline().startswith(GENERATED_PREFIX_PY):
                            continue
                except (OSError, UnicodeDecodeError):
                    pass
                found.append(candidate)
    found.sort()
    return root, found


def module_name_for(source: Path, root: Path) -> str | None:
    try:
        rel = source.resolve().relative_to(root.resolve())
    except ValueError:
        return None
    if not rel.name.endswith(".cso.py"):
        return None
    parts = (*rel.parts[:-1], rel.name[:-7])
    return ".".join(parts)


def binding_imports(tree: ast.Module) -> dict[str, list[str]]:
    imports: dict[str, list[str]] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            if node.module.startswith("_cso_bindings."):
                mod = node.module
                names = imports.setdefault(mod, [])
                for alias in node.names:
                    names.append(alias.asname or alias.name)
            elif node.module == "_cso_bindings":
                for alias in node.names:
                    mod = f"_cso_bindings.{alias.name}"
                    imports.setdefault(mod, []).append(alias.asname or alias.name)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.startswith("_cso_bindings."):
                    imports.setdefault(alias.name, []).append(alias.asname or alias.name)
    return {key: sorted(set(values)) for key, values in sorted(imports.items())}


def _calc_decorator_info(fn: ast.FunctionDef) -> dict[str, Any] | None:
    decorator = find_decorator(fn, "calculation")
    if decorator is None:
        return None
    info: dict[str, Any] = {}
    for kw in decorator.keywords:
        if kw.arg in {"id", "title", "metadata"}:
            try:
                info[kw.arg] = ast.literal_eval(kw.value)
            except (ValueError, TypeError):
                pass
    return info


def list_calculations(
    target: Path, *, project_root: Path | None = None
) -> dict[str, Any]:
    root, sources = discover_sources(target, project_root=project_root)
    capture = Capture.for_root(root, for_bindings=True)
    definitions = Definitions(capture)
    entries: list[dict[str, Any]] = []
    for source in sources:
        rel = source.relative_to(root).as_posix()
        try:
            text = source.read_text(encoding="utf-8")
            tree = ast.parse(text, filename=str(source))
        except (OSError, SyntaxError, UnicodeDecodeError) as error:
            entries.append({"path": rel, "error": str(error)})
            continue
        imports = binding_imports(tree)
        mod_name = module_name_for(source, root)
        calc_functions: list[tuple[ast.FunctionDef, dict[str, Any]]] = []
        for node in tree.body:
            if not isinstance(node, ast.FunctionDef):
                continue
            info = _calc_decorator_info(node)
            if info is not None:
                calc_functions.append((node, info))
        if not calc_functions:
            continue
        module = None
        load_error: SourceError | None = None
        try:
            module = capture.load(source)
        except SourceError as error:
            load_error = error
        for node, info in calc_functions:
            entry: dict[str, Any] = {
                "path": rel,
                "module": mod_name,
                "function": node.name,
                "id": info.get("id", ""),
                "title": info.get("title", ""),
                "imports": list(imports.keys()),
            }
            if load_error is not None:
                entry["error"] = load_error.diagnostic.get("message", str(load_error))
                entry["errorCode"] = load_error.diagnostic.get("code", "SOURCE_ERROR")
            else:
                assert module is not None
                try:
                    definition = definitions.get(source, node.name)
                    entry["fingerprint"] = definition.fingerprint
                    entry["inputs"] = [
                        describe_input(name, param, module.id)
                        for name, param in definition.parameters.items()
                    ]
                    entry["outputs"] = list(definition.outputs.keys())
                except SourceError as error:
                    entry["error"] = error.diagnostic.get("message", str(error))
                    entry["errorCode"] = error.diagnostic.get("code", "SOURCE_ERROR")
            entries.append(entry)
    return {"ok": True, "root": str(root), "calculations": entries}


def find_callers(target: Path, *, project_root: Path) -> dict[str, Any]:
    resolved_target = target.resolve(strict=True)
    root = project_root.resolve(strict=True)
    dotted = module_name_for(resolved_target, root)
    if dotted is None:
        raise ValueError(
            f"Target {resolved_target} is not a .cso.py file inside project root {root}"
        )
    binding_mod = f"_cso_bindings.{dotted}"
    parent_mod, _, leaf = binding_mod.rpartition(".")
    _, sources = discover_sources(root, project_root=root)
    callers: list[dict[str, Any]] = []
    for source in sources:
        if source.resolve() == resolved_target:
            continue
        try:
            tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
        except (OSError, SyntaxError, UnicodeDecodeError):
            continue
        matched: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                if node.module == binding_mod:
                    for alias in node.names:
                        matched.add(alias.name)
                elif node.module == parent_mod:
                    for alias in node.names:
                        if alias.name == leaf:
                            matched.add(alias.asname or alias.name)
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.name == binding_mod:
                        matched.add(alias.asname or alias.name)
        if matched:
            callers.append(
                {
                    "path": source.relative_to(root).as_posix(),
                    "imports": sorted(matched),
                }
            )
    return {
        "ok": True,
        "root": str(root),
        "target": resolved_target.relative_to(root).as_posix(),
        "bindingModule": binding_mod,
        "callers": callers,
    }


def catalog_from_argv(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m cso_python catalog",
        description="Discover .cso.py calculations and downstream _cso_bindings callers.",
    )
    sub = parser.add_subparsers(dest="subcommand", required=True)

    list_cmd = sub.add_parser("list", help="List .cso.py calculations as JSON.")
    list_cmd.add_argument("target", nargs="?", type=Path, default=Path("."))
    list_cmd.add_argument("--project-root", type=Path, default=None)

    callers_cmd = sub.add_parser("callers", help="List callers importing a calculation.")
    callers_cmd.add_argument("target", type=Path)
    callers_cmd.add_argument("--project-root", type=Path, required=True)

    args = parser.parse_args(argv)
    try:
        if args.subcommand == "list":
            payload = list_calculations(args.target, project_root=args.project_root)
        else:
            payload = find_callers(args.target, project_root=args.project_root)
    except SourceError as error:
        sys.stdout.write(
            json.dumps({"ok": False, "diagnostics": [error.diagnostic]}) + "\n"
        )
        return 2 if error.diagnostic.get("stage") == "usage" else 1
    except (FileNotFoundError, ValueError, OSError) as error:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "diagnostics": [{"code": "INVALID_USAGE", "message": str(error)}],
                }
            )
            + "\n"
        )
        return 2
    sys.stdout.write(json.dumps(payload, allow_nan=False) + "\n")
    return 0
