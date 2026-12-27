"""Extract static calculation-flow git diffs from library/calculations/*.cso.py.

Reads historical revisions via `git cat-file --batch` and parses them with
Python's `ast` module (without executing historical code) so non-technical
reviewers can inspect rendered calculation-sheet diffs across git history.
"""

from __future__ import annotations

import ast
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import subprocess
import sys
from typing import Any

MAX_COMMITS_GLOBAL = 80
MAX_COMMITS_PER_REPORT = 20
RECORD_SEP = "\x1e"
FIELD_SEP = "\x1f"

EDITORIAL_ASPECTS = frozenset({"description", "comment", "symbol"})
CATEGORY_PRIORITY: dict[str, int] = {
    "math": 0,
    "constant": 1,
    "input": 2,
    "constraint": 3,
    "editorial": 4,
}

MATH_FUNCTIONS = frozenset(
    {
        "abs",
        "sqrt",
        "ceil",
        "floor",
        "round",
        "min",
        "max",
        "exp",
        "log",
        "radians",
        "degrees",
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "atan2",
        "sinh",
        "cosh",
        "tanh",
        "hypot",
    }
)

BINOP_MAP: dict[type[ast.operator], str] = {
    ast.Add: "+",
    ast.Sub: "-",
    ast.Mult: "*",
    ast.Div: "/",
    ast.Pow: "**",
    ast.BitXor: "^",
}

CMPOP_MAP: dict[type[ast.cmpop], str] = {
    ast.Lt: "<",
    ast.LtE: "<=",
    ast.Gt: ">",
    ast.GtE: ">=",
    ast.Eq: "==",
    ast.NotEq: "!=",
}


def run_git(repo_dir: Path, args: list[str]) -> str | None:
    res = subprocess.run(
        ["git", *args],
        cwd=repo_dir,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if res.returncode != 0:
        return None
    return res.stdout


class GitReader:
    def __init__(self, repo_dir: Path) -> None:
        self.repo_dir = repo_dir
        self._blob_cache: dict[tuple[str, str], str | None] = {}
        self._tree_cache: dict[tuple[str, str], ast.Module | None] = {}
        self._symbol_table_cache: dict[tuple[str, str], dict[str, dict[str, Any]]] = {}
        self._callee_outputs_cache: dict[tuple[str, str], dict[str, str]] = {}
        self._step_meta_cache: dict[tuple[str, str], dict[str, Any] | None] = {}
        self._helper_paths_cache: dict[tuple[str, str], set[str]] = {}
        self._cat_proc = subprocess.Popen(
            ["git", "cat-file", "--batch"],
            cwd=repo_dir,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )

    def close(self) -> None:
        if self._cat_proc.stdin:
            try:
                self._cat_proc.stdin.close()
            except OSError:
                pass
        if self._cat_proc.stdout:
            try:
                self._cat_proc.stdout.close()
            except OSError:
                pass
        try:
            self._cat_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self._cat_proc.kill()

    def _read_git_blob(self, ref: str, repo_path: str) -> str | None:
        if not self._cat_proc.stdin or not self._cat_proc.stdout:
            return None
        spec = f"{ref}:{repo_path}\n".encode("utf-8")
        try:
            self._cat_proc.stdin.write(spec)
            self._cat_proc.stdin.flush()
            header = self._cat_proc.stdout.readline()
        except OSError:
            return None
        if not header:
            return None
        header_str = header.decode("utf-8", errors="replace").strip()
        if header_str.endswith(" missing") or " blob " not in header_str:
            return None
        parts = header_str.split()
        if len(parts) < 3:
            return None
        size = int(parts[2])
        raw = self._cat_proc.stdout.read(size)
        self._cat_proc.stdout.read(1)
        return raw.decode("utf-8", errors="replace")

    def read_text(self, ref: str, repo_path: str) -> str | None:
        key = (ref, repo_path)
        if key in self._blob_cache:
            return self._blob_cache[key]
        if ref == "WORKTREE":
            disk = self.repo_dir / repo_path
            text = disk.read_text(encoding="utf-8") if disk.is_file() else None
        else:
            text = self._read_git_blob(ref, repo_path)
        self._blob_cache[key] = text
        return text

    def parse_module(self, ref: str, repo_path: str) -> ast.Module | None:
        key = (ref, repo_path)
        if key in self._tree_cache:
            return self._tree_cache[key]
        text = self.read_text(ref, repo_path)
        if text is None:
            self._tree_cache[key] = None
            return None
        try:
            tree = ast.parse(text, filename=repo_path)
        except SyntaxError:
            tree = None
        self._tree_cache[key] = tree
        return tree

    def imported_helper_paths(self, ref: str, repo_path: str) -> set[str]:
        """Return repository paths of helper .py modules imported by repo_path at ref."""
        key = (ref, repo_path)
        if key in self._helper_paths_cache:
            return self._helper_paths_cache[key]
        helpers: set[str] = set()
        tree = self.parse_module(ref, repo_path)
        if tree is not None:
            for stmt in tree.body:
                if not isinstance(stmt, ast.ImportFrom):
                    continue
                resolved = resolve_import_module_path(
                    repo_path, stmt.module, stmt.level
                )
                if not resolved:
                    continue
                py_path = f"{resolved}.py"
                cso_path = f"{resolved}.cso.py"
                if (
                    self.read_text(ref, cso_path) is None
                    and self.read_text(ref, py_path) is not None
                ):
                    helpers.add(py_path)
        self._helper_paths_cache[key] = helpers
        return helpers

    def module_symbol_meta(self, ref: str, repo_path: str) -> dict[str, dict[str, Any]]:
        """Extract symbol/bounds/Literal metadata from top-level TypeAlias and Final declarations."""
        key = (ref, repo_path)
        if key in self._symbol_table_cache:
            return self._symbol_table_cache[key]
        tree = self.parse_module(ref, repo_path)
        result: dict[str, dict[str, Any]] = {}
        if tree is not None:
            for stmt in tree.body:
                if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
                    meta = extract_annotation_meta(stmt.annotation)
                    if not meta and stmt.value is not None:
                        meta = extract_annotation_meta(stmt.value)
                    if meta:
                        if is_final_annotation(stmt.annotation) and stmt.value is not None:
                            lit = safe_literal(stmt.value)
                            if isinstance(lit, (int, float)) and not isinstance(lit, bool):
                                meta = {
                                    **meta,
                                    "is_final": True,
                                    "literal_value": lit,
                                    "decl_path": repo_path,
                                    "decl_line": stmt.lineno,
                                }
                        result[stmt.target.id] = meta
                elif (
                    isinstance(stmt, ast.Assign)
                    and len(stmt.targets) == 1
                    and isinstance(stmt.targets[0], ast.Name)
                ):
                    meta = extract_annotation_meta(stmt.value)
                    if meta:
                        result[stmt.targets[0].id] = meta
        self._symbol_table_cache[key] = result
        return result

    def callee_output_glyphs(self, ref: str, repo_path: str) -> dict[str, str]:
        """Map public return-dict keys of a callee .cso.py to their engineering glyphs."""
        key = (ref, repo_path)
        if key in self._callee_outputs_cache:
            return self._callee_outputs_cache[key]
        self._callee_outputs_cache[key] = {}
        tree = self.parse_module(ref, repo_path)
        if tree is None:
            return {}
        fn = find_entry_calculation(tree)
        if fn is None:
            return {}
        glyphs = collect_function_glyph_map(self, ref, repo_path, tree, fn)
        out: dict[str, str] = {}
        if (
            fn.body
            and isinstance(fn.body[-1], ast.Return)
            and isinstance(fn.body[-1].value, ast.Dict)
        ):
            ret_dict = fn.body[-1].value
            for k_node, v_node in zip(ret_dict.keys, ret_dict.values):
                if k_node is None:
                    continue
                k_val = safe_literal(k_node)
                if not isinstance(k_val, str):
                    continue
                g = resolve_expr_glyph(v_node, glyphs)
                if g:
                    out[k_val] = g
        self._callee_outputs_cache[key] = out
        return out

    def module_step_meta(self, ref: str, repo_path: str) -> dict[str, Any] | None:
        """Cached static structure for sheet-aligned step numbering (handles callees + LCA constants)."""
        key = (ref, repo_path)
        if key in self._step_meta_cache:
            return self._step_meta_cache[key]
        self._step_meta_cache[key] = None
        tree = self.parse_module(ref, repo_path)
        if tree is None:
            return None
        fn = find_entry_calculation(tree)
        if fn is None:
            return None
        imported_meta, callee_by_fn, _ = resolve_imported_symbols(self, ref, repo_path, tree)

        all_args = [*fn.args.posonlyargs, *fn.args.args, *fn.args.kwonlyargs]
        param_names: list[str] = []
        for arg in all_args:
            if arg.annotation is None:
                continue
            meta = extract_annotation_meta(arg.annotation)
            if not meta and isinstance(arg.annotation, ast.Name):
                meta = imported_meta.get(arg.annotation.id, {})
            if meta and "glyph" in meta:
                param_names.append(arg.arg)

        direct_const_keys: set[tuple[str, int]] = set()
        for name in collect_referenced_names(fn.body):
            meta = imported_meta.get(name)
            if meta and meta.get("is_final") and "literal_value" in meta and "glyph" in meta:
                direct_const_keys.add(
                    (meta.get("decl_path", repo_path), int(meta.get("decl_line", 0)))
                )

        body_ann_count = 0
        child_calls: list[tuple[str, set[str]]] = []
        for stmt in iter_body_stmts(fn.body):
            if (
                isinstance(stmt, ast.AnnAssign)
                and isinstance(stmt.target, ast.Name)
                and stmt.value is not None
            ):
                meta = extract_annotation_meta(stmt.annotation)
                if not meta and isinstance(stmt.annotation, ast.Name):
                    meta = imported_meta.get(stmt.annotation.id, {})
                if meta and "glyph" in meta:
                    body_ann_count += 1
            elif (
                isinstance(stmt, ast.Assign)
                and len(stmt.targets) == 1
                and isinstance(stmt.targets[0], ast.Name)
                and isinstance(stmt.value, ast.Call)
            ):
                callee_path = callee_by_fn.get(call_name(stmt.value.func))
                if callee_path:
                    forwarded_kw: set[str] = set()
                    for kw in stmt.value.keywords:
                        if kw.arg and is_forwarded_arg(kw.value):
                            forwarded_kw.add(kw.arg)
                    child_calls.append((callee_path, forwarded_kw))

        # Collect transitive constant keys referenced by this calculation and its callees
        all_const_keys = set(direct_const_keys)
        for callee_path, _ in child_calls:
            sub = self.module_step_meta(ref, callee_path)
            if sub:
                all_const_keys.update(sub["all_const_keys"])

        meta_obj = {
            "param_names": param_names,
            "direct_const_keys": direct_const_keys,
            "all_const_keys": all_const_keys,
            "body_ann_count": body_ann_count,
            "child_calls": child_calls,
        }
        self._step_meta_cache[key] = meta_obj
        return meta_obj


def is_forwarded_arg(node: ast.expr) -> bool:
    """True when an argument forwards an existing symbol rather than a numeric literal."""
    return isinstance(node, (ast.Name, ast.Subscript))


def count_callee_steps(
    reader: GitReader,
    ref: str,
    callee_path: str,
    forwarded_params: set[str],
    ancestor_hoisted_consts: set[tuple[str, int]],
    visiting: set[str] | None = None,
) -> int:
    seen = set(visiting) if visiting else set()
    if callee_path in seen:
        return 0
    seen.add(callee_path)

    sub = reader.module_step_meta(ref, callee_path)
    if not sub:
        return 0

    # Non-forwarded parameters (passed as literals or left at defaults) render as input rows
    non_forwarded_inputs = sum(
        1 for p in sub["param_names"] if p not in forwarded_params
    )

    # Constants hoisted at this callee level (referenced directly here or in >=2 children,
    # and not already hoisted by an ancestor).
    child_const_counts: dict[tuple[str, int], int] = {}
    for child_path, _ in sub["child_calls"]:
        child_meta = reader.module_step_meta(ref, child_path)
        if not child_meta:
            continue
        for ck in child_meta["all_const_keys"]:
            child_const_counts[ck] = child_const_counts.get(ck, 0) + 1

    local_hoisted = {
        ck
        for ck in sub["all_const_keys"]
        if ck not in ancestor_hoisted_consts
        and (ck in sub["direct_const_keys"] or child_const_counts.get(ck, 0) >= 2)
    }
    next_hoisted = ancestor_hoisted_consts | local_hoisted

    nested_steps = 0
    for child_path, child_forwarded in sub["child_calls"]:
        nested_steps += count_callee_steps(
            reader, ref, child_path, child_forwarded, next_hoisted, seen
        )

    return non_forwarded_inputs + len(local_hoisted) + sub["body_ann_count"] + nested_steps


def safe_literal(node: ast.expr) -> Any:
    try:
        return ast.literal_eval(node)
    except (ValueError, TypeError):
        return None


def call_name(func: ast.expr) -> str:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


def is_final_annotation(annotation: ast.expr) -> bool:
    if isinstance(annotation, ast.Subscript):
        return call_name(annotation.value) == "Final"
    return call_name(annotation) == "Final"


def extract_literal_values(expr: ast.expr) -> list[int | float]:
    for node in ast.walk(expr):
        if isinstance(node, ast.Subscript) and call_name(node.value) == "Literal":
            raw_nodes = (
                list(node.slice.elts)
                if isinstance(node.slice, ast.Tuple)
                else [node.slice]
            )
            values: list[int | float] = []
            for item in raw_nodes:
                val = safe_literal(item)
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    values.append(val)
            if values:
                return values
    return []


def extract_bounds_meta(expr: ast.expr) -> dict[str, Any] | None:
    for node in ast.walk(expr):
        if isinstance(node, ast.Call) and call_name(node.func) == "bounds":
            b: dict[str, Any] = {}
            for kw in node.keywords:
                if kw.arg in {"gt", "ge", "lt", "le"}:
                    val = safe_literal(kw.value)
                    if isinstance(val, (int, float)) and not isinstance(val, bool):
                        b[kw.arg] = val
                elif kw.arg == "reason":
                    val = safe_literal(kw.value)
                    if isinstance(val, str) and val:
                        b["reason"] = val
            if b:
                return b
    return None


def extract_annotation_meta(expr: ast.expr) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    labels: dict[int | float, str] = {}
    for node in ast.walk(expr):
        if isinstance(node, ast.Call) and call_name(node.func) == "symbol":
            for kw in node.keywords:
                if kw.arg in {
                    "id",
                    "glyph",
                    "description",
                    "unit",
                    "comment",
                    "conditional",
                }:
                    val = safe_literal(kw.value)
                    if isinstance(val, str):
                        meta[kw.arg] = val
                elif kw.arg == "labels":
                    val = safe_literal(kw.value)
                    if isinstance(val, dict):
                        for lk, lv in val.items():
                            if (
                                isinstance(lk, (int, float))
                                and not isinstance(lk, bool)
                                and isinstance(lv, str)
                            ):
                                labels[lk] = lv
            break
    if "glyph" not in meta:
        return {}
    bounds_meta = extract_bounds_meta(expr)
    if bounds_meta:
        meta["bounds"] = bounds_meta
    lit_vals = extract_literal_values(expr)
    if lit_vals:
        meta["choices"] = [{"value": v, "label": labels.get(v, "")} for v in lit_vals]
    elif labels:
        meta["choices"] = [{"value": k, "label": v} for k, v in labels.items()]
    return meta


def find_entry_calculation(tree: ast.Module) -> ast.FunctionDef | None:
    for node in tree.body:
        if not isinstance(node, ast.FunctionDef):
            continue
        for dec in node.decorator_list:
            if isinstance(dec, ast.Call) and call_name(dec.func) == "calculation":
                return node
    return None


def extract_key_output_vars(fn: ast.FunctionDef) -> set[str]:
    """Return local variable names that represent Key Results of this calculation."""
    explicit_keys: list[str] | None = None
    for dec in fn.decorator_list:
        if isinstance(dec, ast.Call) and call_name(dec.func) == "calculation":
            for kw in dec.keywords:
                if kw.arg == "metadata":
                    meta = safe_literal(kw.value)
                    if isinstance(meta, dict):
                        raw = meta.get("keyOutputs")
                        if isinstance(raw, list):
                            explicit_keys = [k for k in raw if isinstance(k, str)]
            break

    ret_map: dict[str, str] = {}
    ordered_vars: list[str] = []
    if (
        fn.body
        and isinstance(fn.body[-1], ast.Return)
        and isinstance(fn.body[-1].value, ast.Dict)
    ):
        ret_dict = fn.body[-1].value
        for k_node, v_node in zip(ret_dict.keys, ret_dict.values):
            if k_node is None:
                continue
            k_val = safe_literal(k_node)
            if isinstance(k_val, str) and isinstance(v_node, ast.Name):
                ret_map[k_val] = v_node.id
                ordered_vars.append(v_node.id)

    if explicit_keys is not None:
        return {ret_map[k] for k in explicit_keys if k in ret_map}
    if len(ordered_vars) <= 4:
        return set(ordered_vars)
    return set(ordered_vars[-4:])


def resolve_import_module_path(
    current_repo_path: str, module: str | None, level: int
) -> str | None:
    if level > 0:
        base_parts = Path(current_repo_path).parts[:-1]
        up = level - 1
        if up > len(base_parts):
            return None
        prefix = list(base_parts[: len(base_parts) - up])
        if module:
            prefix.extend(module.split("."))
        return "/".join(prefix)
    if not module:
        return None
    if module.startswith("_cso_bindings."):
        suffix = module[len("_cso_bindings.") :].replace(".", "/")
        return f"library/calculations/{suffix}"
    if module.startswith(("core.", "standards.", "shared.", "steel.")):
        return f"library/calculations/{module.replace('.', '/')}"
    return None


def resolve_imported_symbols(
    reader: GitReader,
    ref: str,
    repo_path: str,
    tree: ast.Module,
) -> tuple[dict[str, dict[str, Any]], dict[str, str], list[str]]:
    """Return (alias/constant symbol metadata by local name, callee repo paths, imported helper .py paths)."""
    meta_by_name: dict[str, dict[str, Any]] = {}
    callee_by_fn: dict[str, str] = {}
    helper_py_paths: list[str] = []

    for stmt in tree.body:
        if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
            meta = extract_annotation_meta(stmt.annotation)
            if not meta and stmt.value is not None:
                meta = extract_annotation_meta(stmt.value)
            if meta:
                if is_final_annotation(stmt.annotation) and stmt.value is not None:
                    lit = safe_literal(stmt.value)
                    if isinstance(lit, (int, float)) and not isinstance(lit, bool):
                        meta = {
                            **meta,
                            "is_final": True,
                            "literal_value": lit,
                            "decl_path": repo_path,
                            "decl_line": stmt.lineno,
                        }
                meta_by_name[stmt.target.id] = meta
        elif isinstance(stmt, ast.ImportFrom):
            resolved = resolve_import_module_path(repo_path, stmt.module, stmt.level)
            if not resolved:
                continue
            py_path = f"{resolved}.py"
            cso_path = f"{resolved}.cso.py"
            if reader.read_text(ref, cso_path) is not None:
                for alias in stmt.names:
                    local = alias.asname or alias.name
                    callee_by_fn[local] = cso_path
            elif reader.read_text(ref, py_path) is not None:
                helper_py_paths.append(py_path)
                imported_meta = reader.module_symbol_meta(ref, py_path)
                for alias in stmt.names:
                    local = alias.asname or alias.name
                    if alias.name in imported_meta:
                        meta_by_name[local] = imported_meta[alias.name]
            else:
                for alias in stmt.names:
                    local = alias.asname or alias.name
                    cand_cso = f"{resolved}/{alias.name}.cso.py"
                    if reader.read_text(ref, cand_cso) is not None:
                        callee_by_fn[local] = cand_cso

    return meta_by_name, callee_by_fn, helper_py_paths


def collect_function_glyph_map(
    reader: GitReader,
    ref: str,
    repo_path: str,
    tree: ast.Module,
    fn: ast.FunctionDef,
) -> dict[str, str]:
    imported_meta, callee_by_fn, _ = resolve_imported_symbols(
        reader, ref, repo_path, tree
    )
    glyphs: dict[str, str] = {}

    for name, meta in imported_meta.items():
        if "glyph" in meta:
            glyphs[name] = meta["glyph"]

    all_args = [*fn.args.posonlyargs, *fn.args.args, *fn.args.kwonlyargs]
    for arg in all_args:
        if arg.annotation is None:
            continue
        meta = extract_annotation_meta(arg.annotation)
        if not meta and isinstance(arg.annotation, ast.Name):
            meta = imported_meta.get(arg.annotation.id, {})
        if "glyph" in meta:
            glyphs[arg.arg] = meta["glyph"]

    for stmt in iter_body_stmts(fn.body):
        if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
            meta = extract_annotation_meta(stmt.annotation)
            if not meta and isinstance(stmt.annotation, ast.Name):
                meta = imported_meta.get(stmt.annotation.id, {})
            if "glyph" in meta:
                glyphs[stmt.target.id] = meta["glyph"]
        elif (
            isinstance(stmt, ast.Assign)
            and len(stmt.targets) == 1
            and isinstance(stmt.targets[0], ast.Name)
        ):
            target_name = stmt.targets[0].id
            if isinstance(stmt.value, ast.Call):
                callee_path = callee_by_fn.get(call_name(stmt.value.func))
                if callee_path:
                    out_glyphs = reader.callee_output_glyphs(ref, callee_path)
                    for k, g in out_glyphs.items():
                        glyphs[f"{target_name}[{k}]"] = g

    return glyphs


def iter_body_stmts(body: list[ast.stmt]):
    for stmt in body:
        if isinstance(stmt, ast.With):
            yield from iter_body_stmts(stmt.body)
        else:
            yield stmt


def iter_sectioned_stmts(body: list[ast.stmt], section_title: str | None = None):
    for stmt in body:
        if isinstance(stmt, ast.With):
            sub_title = section_title
            for item in stmt.items:
                ctx = item.context_expr
                if isinstance(ctx, ast.Call) and call_name(ctx.func) == "document_section":
                    for kw in ctx.keywords:
                        if kw.arg == "title":
                            val = safe_literal(kw.value)
                            if isinstance(val, str):
                                sub_title = val
            yield from iter_sectioned_stmts(stmt.body, sub_title)
        else:
            yield section_title, stmt


def resolve_expr_glyph(node: ast.expr, glyphs: dict[str, str]) -> str | None:
    if isinstance(node, ast.Name):
        return glyphs.get(node.id)
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name):
        key_val = safe_literal(node.slice)
        if isinstance(key_val, str):
            return glyphs.get(f"{node.value.id}[{key_val}]")
    return None


def pretty_fallback_glyph(name: str) -> str:
    return name


def expr_to_ast(node: ast.expr, glyphs: dict[str, str]) -> dict[str, Any]:
    if (
        isinstance(node, ast.Constant)
        and isinstance(node.value, (int, float))
        and not isinstance(node.value, bool)
    ):
        return {"kind": "num", "value": node.value}

    if isinstance(node, ast.Name):
        if node.id == "pi":
            return {"kind": "sym", "glyph": "pi", "name": "pi"}
        return {
            "kind": "sym",
            "glyph": glyphs.get(node.id, pretty_fallback_glyph(node.id)),
            "name": node.id,
        }

    if isinstance(node, ast.Attribute):
        if (
            isinstance(node.value, ast.Name)
            and node.value.id == "math"
            and node.attr == "pi"
        ):
            return {"kind": "sym", "glyph": "pi", "name": "pi"}
        raw = f"{ast.unparse(node)}"
        return {"kind": "sym", "glyph": raw, "name": raw}

    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name):
        key_val = safe_literal(node.slice)
        if isinstance(key_val, str):
            lookup = f"{node.value.id}[{key_val}]"
            return {
                "kind": "sym",
                "glyph": glyphs.get(lookup, pretty_fallback_glyph(key_val)),
                "name": key_val,
            }

    if isinstance(node, ast.UnaryOp):
        if isinstance(node.op, ast.USub):
            if (
                isinstance(node.operand, ast.Constant)
                and isinstance(node.operand.value, (int, float))
                and not isinstance(node.operand.value, bool)
            ):
                return {"kind": "num", "value": -node.operand.value}
            return {
                "kind": "unary",
                "op": "-",
                "arg": expr_to_ast(node.operand, glyphs),
            }
        if isinstance(node.op, ast.UAdd):
            return expr_to_ast(node.operand, glyphs)
        if isinstance(node.op, ast.Not):
            return {
                "kind": "unary",
                "op": "not",
                "arg": expr_to_ast(node.operand, glyphs),
            }

    if isinstance(node, ast.BinOp):
        op_str = BINOP_MAP.get(type(node.op))
        if op_str:
            return {
                "kind": "binop",
                "op": op_str,
                "left": expr_to_ast(node.left, glyphs),
                "right": expr_to_ast(node.right, glyphs),
            }

    if isinstance(node, ast.BoolOp):
        op_str = "and" if isinstance(node.op, ast.And) else "or"
        cur = expr_to_ast(node.values[0], glyphs)
        for nxt in node.values[1:]:
            cur = {
                "kind": "binop",
                "op": op_str,
                "left": cur,
                "right": expr_to_ast(nxt, glyphs),
            }
        return cur

    if isinstance(node, ast.Compare):
        parts: list[dict[str, Any]] = []
        left = node.left
        for op, comp in zip(node.ops, node.comparators):
            op_str = CMPOP_MAP.get(type(op), "==")
            parts.append(
                {
                    "kind": "binop",
                    "op": op_str,
                    "left": expr_to_ast(left, glyphs),
                    "right": expr_to_ast(comp, glyphs),
                }
            )
            left = comp
        cur = parts[0]
        for nxt in parts[1:]:
            cur = {"kind": "binop", "op": "and", "left": cur, "right": nxt}
        return cur

    if isinstance(node, ast.IfExp):
        branches: list[dict[str, Any]] = []
        cur: ast.expr = node
        while isinstance(cur, ast.IfExp):
            branches.append(
                {
                    "condition": expr_to_ast(cur.test, glyphs),
                    "value": expr_to_ast(cur.body, glyphs),
                }
            )
            cur = cur.orelse
        return {
            "kind": "cond",
            "branches": branches,
            "otherwise": expr_to_ast(cur, glyphs),
        }

    if isinstance(node, ast.Call):
        fn_name = call_name(node.func)
        if fn_name in {"documented_result", "given"} and node.args:
            return expr_to_ast(node.args[0], glyphs)
        if fn_name in MATH_FUNCTIONS:
            return {
                "kind": "call",
                "fn": fn_name,
                "args": [expr_to_ast(arg, glyphs) for arg in node.args],
            }
        return {
            "kind": "call",
            "fn": fn_name or ast.unparse(node.func),
            "args": [expr_to_ast(arg, glyphs) for arg in node.args],
        }

    raw = ast.unparse(node)
    return {"kind": "sym", "glyph": raw, "name": raw}


def expr_signature(expr: dict[str, Any] | None) -> str:
    """Canonical mathematical signature ignoring Python variable names (uses glyphs & numbers)."""
    if expr is None:
        return "NONE"
    kind = expr.get("kind")
    if kind == "num":
        val = expr["value"]
        return f"N({float(val):.12g})"
    if kind == "sym":
        return f"S({expr.get('glyph', '')})"
    if kind == "unary":
        return f"U({expr['op']},{expr_signature(expr['arg'])})"
    if kind == "binop":
        return f"B({expr['op']},{expr_signature(expr['left'])},{expr_signature(expr['right'])})"
    if kind == "call":
        args = ",".join(expr_signature(a) for a in expr["args"])
        return f"C({expr['fn']},{args})"
    if kind == "cond":
        br = ";".join(
            f"{expr_signature(b['condition'])}?{expr_signature(b['value'])}"
            for b in expr["branches"]
        )
        return f"IF({br}|ELSE:{expr_signature(expr['otherwise'])})"
    return json.dumps(expr, sort_keys=True)


def bounds_signature(bounds: dict[str, Any] | None) -> str:
    if not bounds:
        return ""
    norm: dict[str, Any] = {}
    for k in ("gt", "ge", "lt", "le"):
        if k in bounds:
            norm[k] = f"{float(bounds[k]):.12g}"
    if "reason" in bounds:
        norm["reason"] = bounds["reason"]
    return json.dumps(norm, sort_keys=True)


def choices_signature(choices: list[dict[str, Any]] | None) -> str:
    if not choices:
        return ""
    return json.dumps(
        [{"v": f"{float(c['value']):.12g}", "l": c.get("label", "")} for c in choices],
        sort_keys=True,
    )


def collect_referenced_names(stmts: list[ast.stmt]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for stmt in stmts:
        for node in ast.walk(stmt):
            if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
                if node.id not in seen:
                    seen.add(node.id)
                    ordered.append(node.id)
    return ordered


def extract_calc_flow(reader: GitReader, ref: str, repo_path: str) -> list[dict[str, Any]]:
    tree = reader.parse_module(ref, repo_path)
    if tree is None:
        return []
    fn = find_entry_calculation(tree)
    if fn is None:
        return []

    imported_meta, callee_by_fn, _ = resolve_imported_symbols(
        reader, ref, repo_path, tree
    )
    glyphs = collect_function_glyph_map(reader, ref, repo_path, tree, fn)
    key_output_vars = extract_key_output_vars(fn)
    items: list[dict[str, Any]] = []
    step_num = 1

    # 1. Inputs (function parameters with symbol metadata)
    pos_args = [*fn.args.posonlyargs, *fn.args.args]
    pos_defaults: list[ast.expr | None] = [
        None
    ] * (len(pos_args) - len(fn.args.defaults)) + list(fn.args.defaults)
    all_arg_pairs: list[tuple[ast.arg, ast.expr | None]] = list(
        zip(pos_args, pos_defaults)
    ) + list(zip(fn.args.kwonlyargs, fn.args.kw_defaults))

    for arg, default_node in all_arg_pairs:
        if arg.annotation is None:
            continue
        meta = extract_annotation_meta(arg.annotation)
        if not meta and isinstance(arg.annotation, ast.Name):
            meta = imported_meta.get(arg.annotation.id, {})
        if not meta or "glyph" not in meta:
            continue
        default_val = safe_literal(default_node) if default_node is not None else None
        has_default = isinstance(default_val, (int, float)) and not isinstance(
            default_val, bool
        )
        default_expr = {"kind": "num", "value": default_val} if has_default else None
        entry: dict[str, Any] = {
            "key": f"input:{arg.arg}",
            "symbolId": meta.get("id", arg.arg),
            "kind": "input",
            "stepNumber": step_num,
            "glyph": meta["glyph"],
            "description": meta.get("description", ""),
            "unit": meta.get("unit", ""),
            "comment": meta.get("comment", ""),
            "sectionTitle": "Inputs",
            "conditional": "brace",
            "signature": expr_signature(default_expr),
        }
        step_num += 1
        if default_expr is not None:
            entry["expr"] = default_expr
        if "bounds" in meta:
            entry["bounds"] = meta["bounds"]
        if "choices" in meta:
            entry["choices"] = meta["choices"]
        items.append(entry)

    # 2. Referenced module-level / imported Final constants (plus LCA hoisted constants)
    root_step_meta = reader.module_step_meta(ref, repo_path)
    root_hoisted_keys: set[tuple[str, int]] = set()
    if root_step_meta:
        child_const_counts: dict[tuple[str, int], int] = {}
        for child_path, _ in root_step_meta["child_calls"]:
            child_meta = reader.module_step_meta(ref, child_path)
            if not child_meta:
                continue
            for ck in child_meta["all_const_keys"]:
                child_const_counts[ck] = child_const_counts.get(ck, 0) + 1
        root_hoisted_keys = {
            ck
            for ck in root_step_meta["all_const_keys"]
            if ck in root_step_meta["direct_const_keys"]
            or child_const_counts.get(ck, 0) >= 2
        }

    direct_const_entries: list[tuple[tuple[str, int], str, dict[str, Any]]] = []
    for name in collect_referenced_names(fn.body):
        meta = imported_meta.get(name)
        if meta and meta.get("is_final") and "literal_value" in meta and "glyph" in meta:
            ck = (meta.get("decl_path", repo_path), int(meta.get("decl_line", 0)))
            direct_const_entries.append((ck, name, meta))

    # Order cross-module constants before same-module constants, matching CSO planner
    direct_const_entries.sort(
        key=lambda t: (0 if t[0][0] != repo_path else 1, t[0][0], t[0][1])
    )
    direct_const_key_set = {t[0] for t in direct_const_entries}
    # Hoisted constants coming purely from >=2 child calls also occupy step indices
    extra_hoisted_count = len(root_hoisted_keys - direct_const_key_set)

    for _, name, meta in direct_const_entries:
        const_expr = {"kind": "num", "value": meta["literal_value"]}
        items.append(
            {
                "key": f"const:{name}",
                "symbolId": meta.get("id", name),
                "kind": "constant",
                "stepNumber": step_num,
                "glyph": meta["glyph"],
                "description": meta.get("description", ""),
                "unit": meta.get("unit", ""),
                "comment": meta.get("comment", ""),
                "sectionTitle": "Constants",
                "conditional": "brace",
                "expr": const_expr,
                "signature": expr_signature(const_expr),
            }
        )
        step_num += 1
    step_num += extra_hoisted_count

    # 3. Body calculation flow: preconditions, callees (for step numbering), constants, formulas, checks
    constraint_counts: dict[str, int] = {}
    for section_title, stmt in iter_sectioned_stmts(fn.body):
        if isinstance(stmt, ast.Assert):
            expr = expr_to_ast(stmt.test, glyphs)
            sig = expr_signature(expr)
            idx = constraint_counts.get(sig, 0)
            constraint_counts[sig] = idx + 1
            msg = safe_literal(stmt.msg) if stmt.msg is not None else ""
            items.append(
                {
                    "key": f"constraint:{sig}:{idx}",
                    "symbolId": "",
                    "kind": "constraint",
                    "glyph": "Constraint",
                    "description": msg if isinstance(msg, str) else "",
                    "unit": "",
                    "comment": "",
                    "sectionTitle": section_title or "Input constraints",
                    "conditional": "brace",
                    "expr": expr,
                    "signature": sig,
                }
            )
        elif (
            isinstance(stmt, ast.Assign)
            and len(stmt.targets) == 1
            and isinstance(stmt.targets[0], ast.Name)
            and isinstance(stmt.value, ast.Call)
        ):
            callee_path = callee_by_fn.get(call_name(stmt.value.func))
            if callee_path:
                forwarded_kw = {
                    kw.arg
                    for kw in stmt.value.keywords
                    if kw.arg and is_forwarded_arg(kw.value)
                }
                step_num += count_callee_steps(
                    reader, ref, callee_path, forwarded_kw, root_hoisted_keys
                )
        elif (
            isinstance(stmt, ast.AnnAssign)
            and isinstance(stmt.target, ast.Name)
            and stmt.value is not None
        ):
            meta = extract_annotation_meta(stmt.annotation)
            if not meta and isinstance(stmt.annotation, ast.Name):
                meta = imported_meta.get(stmt.annotation.id, {})
            if not meta or "glyph" not in meta:
                continue
            expr = expr_to_ast(stmt.value, glyphs)
            is_const = is_final_annotation(stmt.annotation) or expr.get("kind") == "num"
            is_key = stmt.target.id in key_output_vars
            entry = {
                "key": stmt.target.id,
                "symbolId": meta.get("id", stmt.target.id),
                "kind": "constant" if is_const else "formula",
                "stepNumber": step_num,
                "glyph": meta["glyph"],
                "description": meta.get("description", ""),
                "unit": meta.get("unit", ""),
                "comment": meta.get("comment", ""),
                "sectionTitle": section_title or "",
                "conditional": meta.get("conditional", "brace"),
                "expr": expr,
                "signature": expr_signature(expr),
            }
            if is_key:
                entry["isKeyOutput"] = True
            items.append(entry)
            step_num += 1
        elif isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call):
            fname = call_name(stmt.value.func)
            if fname in {"check", "applicable"}:
                kw = {k.arg: k.value for k in stmt.value.keywords if k.arg}
                cid = safe_literal(kw["id"]) if "id" in kw else None
                expl = safe_literal(kw["explanation"]) if "explanation" in kw else ""
                pred = kw.get("predicate")
                if isinstance(cid, str) and pred is not None:
                    expr = expr_to_ast(pred, glyphs)
                    items.append(
                        {
                            "key": f"{fname}:{cid}",
                            "symbolId": cid,
                            "kind": fname,
                            "glyph": "Check" if fname == "check" else "Applicable",
                            "description": expl if isinstance(expl, str) else "",
                            "unit": "",
                            "comment": "",
                            "sectionTitle": section_title or "",
                            "conditional": "brace",
                            "expr": expr,
                            "signature": expr_signature(expr),
                        }
                    )

    return items


def classify_change(status: str, kind: str, aspects: list[str]) -> str:
    if status == "modified" and all(
        a in EDITORIAL_ASPECTS or a.startswith("display:") for a in aspects
    ):
        return "editorial"
    if kind == "formula":
        return "math"
    if kind in {"input", "constant"}:
        return kind
    return "constraint"


def diff_calc_flow(
    before_items: list[dict[str, Any]],
    after_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    before_by_key = {item["key"]: item for item in before_items}
    before_by_sym = {
        item["symbolId"]: item for item in before_items if item.get("symbolId")
    }
    before_ic_by_glyph: dict[str, list[dict[str, Any]]] = {}
    for item in before_items:
        if item["kind"] in {"input", "constant"}:
            before_ic_by_glyph.setdefault(item["glyph"], []).append(item)
    before_constraints_by_desc: dict[str, list[dict[str, Any]]] = {}
    for item in before_items:
        if item["kind"] == "constraint" and item.get("description"):
            before_constraints_by_desc.setdefault(item["description"], []).append(item)

    matched_before_keys: set[str] = set()
    after_changes: list[dict[str, Any]] = []

    def strip_sig(item: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in item.items() if k != "signature"}

    for after in after_items:
        before = before_by_key.get(after["key"])
        if before is not None and before["key"] in matched_before_keys:
            before = None
        if before is None and after.get("symbolId"):
            cand = before_by_sym.get(after["symbolId"])
            if cand is not None and cand["key"] not in matched_before_keys:
                before = cand
        if before is None and after["kind"] in {"input", "constant"}:
            cands = [
                c
                for c in before_ic_by_glyph.get(after["glyph"], [])
                if c["key"] not in matched_before_keys
            ]
            if len(cands) == 1:
                before = cands[0]
        if before is None and after["kind"] == "constraint" and after.get("description"):
            cands = [
                c
                for c in before_constraints_by_desc.get(after["description"], [])
                if c["key"] not in matched_before_keys
            ]
            if cands:
                before = cands[0]

        if before is None:
            after_changes.append(
                {
                    "status": "added",
                    "key": after["key"],
                    "category": classify_change("added", after["kind"], ["added"]),
                    "changedAspects": ["added"],
                    "after": strip_sig(after),
                }
            )
            continue

        matched_before_keys.add(before["key"])
        aspects: list[str] = []
        if before["kind"] != after["kind"]:
            aspects.append(f"role:{before['kind']}->{after['kind']}")
        if before["signature"] != after["signature"]:
            if after["kind"] == "input":
                aspects.append("default")
            elif after["kind"] == "constant":
                aspects.append("value")
            else:
                aspects.append("formula")
        if before["description"] != after["description"]:
            aspects.append("description")
        if before["comment"] != after["comment"]:
            aspects.append("comment")
        if before["unit"] != after["unit"]:
            aspects.append("unit")
        if before["glyph"] != after["glyph"]:
            aspects.append("symbol")
        if bounds_signature(before.get("bounds")) != bounds_signature(after.get("bounds")):
            aspects.append("bounds")
        if choices_signature(before.get("choices")) != choices_signature(after.get("choices")):
            aspects.append("choices")
        before_is_cond = (before.get("expr") or {}).get("kind") == "cond"
        after_is_cond = (after.get("expr") or {}).get("kind") == "cond"
        if (before_is_cond or after_is_cond) and before["conditional"] != after["conditional"]:
            aspects.append(f"display:{before['conditional']}->{after['conditional']}")

        if aspects:
            after_changes.append(
                {
                    "status": "modified",
                    "key": after["key"],
                    "category": classify_change("modified", after["kind"], aspects),
                    "changedAspects": aspects,
                    "before": strip_sig(before),
                    "after": strip_sig(after),
                }
            )

    removed_changes: list[dict[str, Any]] = []
    for before in before_items:
        if before["key"] not in matched_before_keys:
            removed_changes.append(
                {
                    "status": "removed",
                    "key": before["key"],
                    "category": classify_change("removed", before["kind"], ["removed"]),
                    "changedAspects": ["removed"],
                    "before": strip_sig(before),
                }
            )

    # Group changes by section in calculation-flow order so removed steps appear
    # inside their true section instead of duplicating section headings at the end.
    section_order: list[str] = []
    for item in after_items:
        sec = item.get("sectionTitle", "")
        if sec not in section_order:
            section_order.append(sec)
    for item in before_items:
        sec = item.get("sectionTitle", "")
        if sec not in section_order:
            section_order.append(sec)

    by_section: dict[str, list[dict[str, Any]]] = {sec: [] for sec in section_order}
    for ch in after_changes:
        sec = (ch.get("after") or ch.get("before") or {}).get("sectionTitle", "")
        by_section.setdefault(sec, []).append(ch)
    for ch in removed_changes:
        sec = (ch.get("before") or {}).get("sectionTitle", "")
        by_section.setdefault(sec, []).append(ch)

    ordered: list[dict[str, Any]] = []
    for sec in section_order:
        ordered.extend(by_section.get(sec, []))
    return ordered


def summarize_changes_metadata(
    changes: list[dict[str, Any]], max_previews: int
) -> tuple[dict[str, int], list[dict[str, Any]]]:
    counts: dict[str, int] = {}
    for ch in changes:
        cat = ch["category"]
        counts[cat] = counts.get(cat, 0) + 1

    def sort_key(ch: dict[str, Any]) -> tuple[int, int, int]:
        primary = ch.get("after") or ch.get("before") or {}
        is_key = 0 if primary.get("isKeyOutput") else 1
        cat_prio = CATEGORY_PRIORITY.get(ch["category"], 9)
        step = primary.get("stepNumber")
        return (is_key, cat_prio, step if isinstance(step, int) else 9999)

    previews: list[dict[str, Any]] = []
    for ch in sorted(changes, key=sort_key)[:max_previews]:
        primary = ch.get("after") or ch.get("before") or {}
        p: dict[str, Any] = {
            "key": ch["key"],
            "status": ch["status"],
            "category": ch["category"],
            "glyph": primary.get("glyph", ""),
            "description": primary.get("description", ""),
        }
        if isinstance(primary.get("stepNumber"), int):
            p["stepNumber"] = primary["stepNumber"]
        if primary.get("isKeyOutput"):
            p["isKeyOutput"] = True
        previews.append(p)

    return counts, previews


def parse_pr_number(subject: str) -> int | None:
    match = re.search(r"\(#(\d+)\)", subject)
    return int(match.group(1)) if match else None


def load_commits_for_library(
    repo_dir: Path,
    max_commits: int | None = None,
    rev_range: str | None = None,
) -> list[dict[str, Any]]:
    git_args = [
        "-c",
        "diff.renameLimit=2000",
        "log",
        "--no-merges",
        "--topo-order",
    ]
    if max_commits is not None:
        git_args.extend(["-n", str(max_commits)])
    git_args.extend(
        [
            "--name-status",
            "-M",
            f"--format={RECORD_SEP}%H{FIELD_SEP}%h{FIELD_SEP}%P{FIELD_SEP}%aI{FIELD_SEP}%an{FIELD_SEP}%s{RECORD_SEP}",
        ]
    )
    if rev_range:
        git_args.append(rev_range)
    git_args.extend(["--", "library/calculations"])
    stdout = run_git(repo_dir, git_args)
    if not stdout:
        return []
    commits: list[dict[str, Any]] = []
    chunks = stdout.split(RECORD_SEP)
    for i in range(1, len(chunks), 2):
        header = chunks[i].strip()
        body = chunks[i + 1] if i + 1 < len(chunks) else ""
        if not header:
            continue
        parts = header.split(FIELD_SEP)
        if len(parts) < 6:
            continue
        sha, short_sha, parents_raw, date, author = parts[:5]
        subject = FIELD_SEP.join(parts[5:]).strip()
        parent_sha = parents_raw.split()[0] if parents_raw.strip() else None

        touched: dict[str, tuple[str, str | None]] = {}
        has_helper_py = False
        for line in body.splitlines():
            line = line.strip()
            if not line:
                continue
            cols = line.split("\t")
            status = cols[0]
            if status.startswith("R") and len(cols) >= 3:
                touched[cols[2]] = ("renamed", cols[1])
                if (cols[2].endswith(".py") and not cols[2].endswith(".cso.py")) or (
                    cols[1].endswith(".py") and not cols[1].endswith(".cso.py")
                ):
                    has_helper_py = True
            elif len(cols) >= 2:
                kind = (
                    "added"
                    if status == "A"
                    else "deleted"
                    if status == "D"
                    else "modified"
                )
                if kind == "deleted" and cols[1] in touched:
                    continue
                touched[cols[1]] = (kind, cols[1] if kind != "added" else None)
                if cols[1].endswith(".py") and not cols[1].endswith(".cso.py"):
                    has_helper_py = True

        if touched:
            pr = parse_pr_number(subject)
            commits.append(
                {
                    "sha": sha,
                    "shortSha": short_sha,
                    "parentSha": parent_sha,
                    "date": date,
                    "author": author,
                    "subject": subject,
                    **({"prNumber": pr} if pr is not None else {}),
                    "touched": touched,
                    "hasHelperPy": has_helper_py,
                }
            )
    return commits


def trace_path_through_commits(
    start_path: str,
    commits_newest_first: list[dict[str, Any]],
) -> str | None:
    """Follow per-commit rename edges from start_path back across commits."""
    cur: str | None = start_path
    for commit in commits_newest_first:
        if cur is None:
            return None
        touched_entry = commit["touched"].get(cur)
        if touched_entry is None:
            continue
        status_kind, prev_path = touched_entry
        if status_kind == "added" or not prev_path:
            return None
        cur = prev_path
    return cur


def build_formula_history(
    library_dir: Path, max_commits: int = MAX_COMMITS_GLOBAL
) -> dict[str, Any]:
    repo_dir = library_dir.resolve().parent
    reports = json.loads((library_dir / "reports.json").read_text(encoding="utf-8"))
    reader = GitReader(repo_dir)
    try:
        return _build_formula_history_with_reader(
            library_dir, repo_dir, reports, reader, max_commits
        )
    finally:
        reader.close()


def _build_formula_history_with_reader(
    library_dir: Path,
    repo_dir: Path,
    reports: list[dict[str, Any]],
    reader: GitReader,
    max_commits: int,
) -> dict[str, Any]:
    head_sha = (run_git(repo_dir, ["rev-parse", "HEAD"]) or "").strip()
    head_short = (run_git(repo_dir, ["rev-parse", "--short", "HEAD"]) or "").strip()
    branch_name = (run_git(repo_dir, ["rev-parse", "--abbrev-ref", "HEAD"]) or "").strip()
    shallow = (
        run_git(repo_dir, ["rev-parse", "--is-shallow-repository"]) or ""
    ).strip() == "true"

    base_ref: str | None = None
    merge_base: str | None = None
    for cand in ("origin/main", "main"):
        mb = (run_git(repo_dir, ["merge-base", "HEAD", cand]) or "").strip()
        if mb:
            base_ref = cand
            merge_base = mb
            break

    diff_target = merge_base if (merge_base and merge_base != head_sha) else "HEAD"

    def parse_diff_status(ref: str) -> tuple[set[str], dict[str, str]]:
        raw = (
            run_git(
                repo_dir,
                [
                    "-c",
                    "diff.renameLimit=2000",
                    "diff",
                    "--name-status",
                    "-M",
                    ref,
                    "--",
                    "library/calculations",
                ],
            )
            or ""
        )
        changed: set[str] = set()
        renames: dict[str, str] = {}
        for line in raw.splitlines():
            line = line.strip()
            if not line:
                continue
            cols = line.split("\t")
            status = cols[0]
            if status.startswith("R") and len(cols) >= 3:
                changed.add(cols[2])
                renames[cols[2]] = cols[1]
            elif len(cols) >= 2:
                changed.add(cols[1])
        return changed, renames

    changed_worktree_paths, worktree_renames_vs_target = parse_diff_status(diff_target)
    _, worktree_renames_vs_head = (
        (changed_worktree_paths, worktree_renames_vs_target)
        if diff_target == "HEAD"
        else parse_diff_status("HEAD")
    )

    commits = load_commits_for_library(repo_dir, max_commits=max_commits)
    branch_commits = (
        []
        if diff_target == "HEAD"
        else load_commits_for_library(
            repo_dir, max_commits=None, rev_range=f"{diff_target}..HEAD"
        )
    )

    by_id: dict[str, Any] = {}
    summaries: list[dict[str, Any]] = []

    for report in reports:
        rid = report["id"]
        repo_source = f"library/{report['source']}"

        helper_paths = sorted(reader.imported_helper_paths("WORKTREE", repo_source))
        watched_paths = [repo_source, *helper_paths]

        # Walk commits newest -> oldest while following git renames for both the
        # report source and its helper modules so moved files retain full history.
        cur_main_path: str | None = worktree_renames_vs_head.get(
            repo_source, repo_source
        )
        if (
            head_sha
            and cur_main_path is not None
            and reader.read_text("HEAD", cur_main_path) is not None
        ):
            cur_helpers: set[str] = set(
                reader.imported_helper_paths("HEAD", cur_main_path)
            )
        else:
            cur_helpers = {
                worktree_renames_vs_head.get(hp, hp) for hp in helper_paths
            }
        commit_entries: list[dict[str, Any]] = []

        for commit in commits:
            if cur_main_path is None:
                break
            touched = commit["touched"]
            touched_main = touched.get(cur_main_path)
            helper_touched = any(hp in touched for hp in cur_helpers)

            if (
                touched_main is None
                and not helper_touched
                and commit.get("hasHelperPy")
                and reader.read_text(commit["sha"], cur_main_path) is not None
            ):
                commit_helpers = reader.imported_helper_paths(
                    commit["sha"], cur_main_path
                )
                if any(hp in touched for hp in commit_helpers):
                    helper_touched = True
                    cur_helpers = cur_helpers | commit_helpers

            main_after = cur_main_path
            main_before: str | None = cur_main_path
            next_main_path: str | None = cur_main_path
            main_deleted = False

            if touched_main is not None:
                status_kind, prev_path = touched_main
                if status_kind == "added" or not prev_path:
                    main_before = None
                    next_main_path = None
                elif status_kind == "deleted":
                    main_deleted = True
                    main_before = None
                    next_main_path = prev_path
                else:
                    main_before = prev_path
                    next_main_path = prev_path

            mapped_helpers: set[str] = set()
            for hp in cur_helpers:
                touched_hp = touched.get(hp)
                if touched_hp is None:
                    mapped_helpers.add(hp)
                else:
                    hp_status, hp_prev = touched_hp
                    if hp_status != "added" and hp_prev:
                        mapped_helpers.add(hp_prev)

            should_diff = (
                len(commit_entries) < MAX_COMMITS_PER_REPORT
                and commit["parentSha"] is not None
                and not main_deleted
                and main_before is not None
                and (touched_main is not None or helper_touched)
            )
            if (
                should_diff
                and main_before is not None
                and reader.read_text(commit["sha"], main_after) is not None
                and reader.read_text(commit["parentSha"], main_before) is not None
            ):
                before_items = extract_calc_flow(
                    reader, commit["parentSha"], main_before
                )
                if before_items:
                    after_items = extract_calc_flow(
                        reader, commit["sha"], main_after
                    )
                    if after_items:
                        changes = diff_calc_flow(before_items, after_items)
                        if changes:
                            cat_counts, step_previews = summarize_changes_metadata(
                                changes, max_previews=8
                            )
                            commit_entries.append(
                                {
                                    "sha": commit["sha"],
                                    "shortSha": commit["shortSha"],
                                    "date": commit["date"],
                                    "author": commit["author"],
                                    "subject": commit["subject"],
                                    **(
                                        {"prNumber": commit["prNumber"]}
                                        if "prNumber" in commit
                                        else {}
                                    ),
                                    "addedCount": sum(
                                        1 for c in changes if c["status"] == "added"
                                    ),
                                    "modifiedCount": sum(
                                        1 for c in changes if c["status"] == "modified"
                                    ),
                                    "removedCount": sum(
                                        1 for c in changes if c["status"] == "removed"
                                    ),
                                    "categoryCounts": cat_counts,
                                    "stepPreviews": step_previews,
                                    "changes": changes,
                                }
                            )

            if (
                touched_main is not None
                and next_main_path is not None
                and commit["parentSha"] is not None
                and reader.read_text(commit["parentSha"], next_main_path) is not None
            ):
                parent_helpers = set(
                    reader.imported_helper_paths(commit["parentSha"], next_main_path)
                )
                next_helpers = (
                    mapped_helpers | parent_helpers if main_deleted else parent_helpers
                )
            else:
                next_helpers = mapped_helpers

            cur_main_path = next_main_path
            cur_helpers = next_helpers

        branch_diff = None
        if any(p in changed_worktree_paths for p in watched_paths):
            before_wt_path: str | None = None
            if diff_target == "HEAD":
                before_wt_path = worktree_renames_vs_head.get(repo_source, repo_source)
            else:
                head_path = worktree_renames_vs_head.get(repo_source, repo_source)
                traced_path = trace_path_through_commits(head_path, branch_commits)
                if (
                    traced_path is not None
                    and reader.read_text(diff_target, traced_path) is not None
                ):
                    before_wt_path = traced_path
                elif repo_source in worktree_renames_vs_target:
                    before_wt_path = worktree_renames_vs_target[repo_source]
                elif reader.read_text(diff_target, repo_source) is not None:
                    before_wt_path = repo_source

            before_wt = (
                extract_calc_flow(reader, diff_target, before_wt_path)
                if before_wt_path is not None
                else []
            )
            if before_wt:
                after_wt = extract_calc_flow(reader, "WORKTREE", repo_source)
                if after_wt:
                    wt_changes = diff_calc_flow(before_wt, after_wt)
                    if wt_changes:
                        wt_counts, wt_previews = summarize_changes_metadata(
                            wt_changes, max_previews=8
                        )
                        branch_diff = {
                            "baseRef": "HEAD"
                            if diff_target == "HEAD"
                            else (base_ref or "main"),
                            "addedCount": sum(
                                1 for c in wt_changes if c["status"] == "added"
                            ),
                            "modifiedCount": sum(
                                1 for c in wt_changes if c["status"] == "modified"
                            ),
                            "removedCount": sum(
                                1 for c in wt_changes if c["status"] == "removed"
                            ),
                            "categoryCounts": wt_counts,
                            "stepPreviews": wt_previews,
                            "changes": wt_changes,
                        }

        latest_revision = commit_entries[0] if commit_entries else None

        short_title = report.get("shortTitle")
        short_title_field = (
            {"shortTitle": short_title}
            if isinstance(short_title, str) and short_title.strip()
            else {}
        )

        by_id[rid] = {
            "id": rid,
            "title": report["title"],
            **short_title_field,
            "group": report.get("group", "Calculations"),
            "source": repo_source,
            "headSha": head_sha,
            "headShortSha": head_short,
            "branchName": branch_name,
            "shallow": shallow,
            **({"branchDiff": branch_diff} if branch_diff else {}),
            "commits": commit_entries,
        }

        summaries.append(
            {
                "id": rid,
                "title": report["title"],
                **short_title_field,
                "group": report.get("group", "Calculations"),
                "source": repo_source,
                "revisionCount": len(commit_entries),
                "hasBranchDiff": branch_diff is not None,
                **(
                    {"branchChangeCount": len(branch_diff["changes"])}
                    if branch_diff
                    else {}
                ),
                **(
                    {
                        "latestCommit": {
                            "sha": latest_revision["sha"],
                            "shortSha": latest_revision["shortSha"],
                            "date": latest_revision["date"],
                            "subject": latest_revision["subject"],
                            "addedCount": latest_revision["addedCount"],
                            "modifiedCount": latest_revision["modifiedCount"],
                            "removedCount": latest_revision["removedCount"],
                            "categoryCounts": latest_revision["categoryCounts"],
                            "stepPreviews": latest_revision["stepPreviews"][:5],
                            **(
                                {"prNumber": latest_revision["prNumber"]}
                                if "prNumber" in latest_revision
                                else {}
                            ),
                        }
                    }
                    if latest_revision
                    else {}
                ),
            }
        )

    return {
        "index": {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "headSha": head_sha,
            "headShortSha": head_short,
            "branchName": branch_name,
            "baseRef": base_ref,
            "shallow": shallow,
            "reports": summaries,
        },
        "byId": by_id,
    }


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: extract-formula-history.py <library_dir> [max_commits]")
    lib_dir = Path(sys.argv[1]).resolve()
    max_commits = int(sys.argv[2]) if len(sys.argv) >= 3 else MAX_COMMITS_GLOBAL
    payload = build_formula_history(lib_dir, max_commits=max_commits)
    sys.stdout.write(json.dumps(payload, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
