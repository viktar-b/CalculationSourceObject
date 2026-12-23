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
        # Consume trailing newline emitted by git cat-file --batch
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
                                meta = {**meta, "is_final": True, "literal_value": lit}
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
        # Guard recursion before recursing into nested callees.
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
                if kw.arg in {"id", "glyph", "description", "unit", "comment", "conditional"}:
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
        meta["choices"] = [
            {"value": v, "label": labels.get(v, "")}
            for v in lit_vals
        ]
    elif labels:
        meta["choices"] = [
            {"value": k, "label": v}
            for k, v in labels.items()
        ]
    return meta


def find_entry_calculation(tree: ast.Module) -> ast.FunctionDef | None:
    for node in tree.body:
        if not isinstance(node, ast.FunctionDef):
            continue
        for dec in node.decorator_list:
            if isinstance(dec, ast.Call) and call_name(dec.func) == "calculation":
                return node
    return None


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
    if module.startswith(("shared.", "steel.")):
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
                        meta = {**meta, "is_final": True, "literal_value": lit}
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
    imported_meta, callee_by_fn, _ = resolve_imported_symbols(reader, ref, repo_path, tree)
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
        if isinstance(node.value, ast.Name) and node.value.id == "math" and node.attr == "pi":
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
            return {"kind": "unary", "op": "-", "arg": expr_to_ast(node.operand, glyphs)}
        if isinstance(node.op, ast.UAdd):
            return expr_to_ast(node.operand, glyphs)
        if isinstance(node.op, ast.Not):
            return {"kind": "unary", "op": "not", "arg": expr_to_ast(node.operand, glyphs)}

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

    imported_meta, _, _ = resolve_imported_symbols(reader, ref, repo_path, tree)
    glyphs = collect_function_glyph_map(reader, ref, repo_path, tree, fn)
    items: list[dict[str, Any]] = []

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
            "glyph": meta["glyph"],
            "description": meta.get("description", ""),
            "unit": meta.get("unit", ""),
            "comment": meta.get("comment", ""),
            "sectionTitle": "Inputs",
            "conditional": "brace",
            "signature": expr_signature(default_expr),
        }
        if default_expr is not None:
            entry["expr"] = default_expr
        if "bounds" in meta:
            entry["bounds"] = meta["bounds"]
        if "choices" in meta:
            entry["choices"] = meta["choices"]
        items.append(entry)

    # 2. Referenced module-level / imported Final constants
    referenced = collect_referenced_names(fn.body)
    for name in referenced:
        meta = imported_meta.get(name)
        if meta and meta.get("is_final") and "literal_value" in meta and "glyph" in meta:
            const_expr = {"kind": "num", "value": meta["literal_value"]}
            items.append(
                {
                    "key": f"const:{name}",
                    "symbolId": meta.get("id", name),
                    "kind": "constant",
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

    # 3. Body calculation flow: preconditions (assert), constants, formulas, checks, applicability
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
            items.append(
                {
                    "key": stmt.target.id,
                    "symbolId": meta.get("id", stmt.target.id),
                    "kind": "constant" if is_const else "formula",
                    "glyph": meta["glyph"],
                    "description": meta.get("description", ""),
                    "unit": meta.get("unit", ""),
                    "comment": meta.get("comment", ""),
                    "sectionTitle": section_title or "",
                    "conditional": meta.get("conditional", "brace"),
                    "expr": expr,
                    "signature": expr_signature(expr),
                }
            )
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


def diff_calc_flow(
    before_items: list[dict[str, Any]],
    after_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    before_by_key = {item["key"]: item for item in before_items}
    before_by_sym = {
        item["symbolId"]: item
        for item in before_items
        if item.get("symbolId")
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
    changes: list[dict[str, Any]] = []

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
            changes.append(
                {
                    "status": "added",
                    "key": after["key"],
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
            changes.append(
                {
                    "status": "modified",
                    "key": after["key"],
                    "changedAspects": aspects,
                    "before": strip_sig(before),
                    "after": strip_sig(after),
                }
            )

    for before in before_items:
        if before["key"] not in matched_before_keys:
            changes.append(
                {
                    "status": "removed",
                    "key": before["key"],
                    "changedAspects": ["removed"],
                    "before": strip_sig(before),
                }
            )

    return changes


def parse_pr_number(subject: str) -> int | None:
    match = re.search(r"\(#(\d+)\)", subject)
    return int(match.group(1)) if match else None


def load_commits_for_library(repo_dir: Path, max_commits: int) -> list[dict[str, Any]]:
    stdout = run_git(
        repo_dir,
        [
            "log",
            "--no-merges",
            "-n",
            str(max_commits),
            "--name-status",
            "-M",
            f"--format={RECORD_SEP}%H{FIELD_SEP}%h{FIELD_SEP}%P{FIELD_SEP}%aI{FIELD_SEP}%an{FIELD_SEP}%s{RECORD_SEP}",
            "--",
            "library/calculations",
        ],
    )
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
        for line in body.splitlines():
            line = line.strip()
            if not line:
                continue
            cols = line.split("\t")
            status = cols[0]
            if status.startswith("R") and len(cols) >= 3:
                touched[cols[2]] = ("renamed", cols[1])
            elif len(cols) >= 2:
                kind = "added" if status == "A" else "deleted" if status == "D" else "modified"
                touched[cols[1]] = (kind, cols[1] if kind != "added" else None)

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
                }
            )
    return commits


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
    changed_worktree_raw = (
        run_git(
            repo_dir,
            ["diff", "--name-only", diff_target, "--", "library/calculations"],
        )
        or ""
    )
    changed_worktree_paths = {
        p.strip() for p in changed_worktree_raw.splitlines() if p.strip()
    }

    commits = load_commits_for_library(repo_dir, max_commits)
    commit_order = {c["sha"]: idx for idx, c in enumerate(commits)}
    commits_by_path: dict[str, list[dict[str, Any]]] = {}
    for commit in commits:
        for path in commit["touched"]:
            commits_by_path.setdefault(path, []).append(commit)

    by_id: dict[str, Any] = {}
    summaries: list[dict[str, Any]] = []

    for report in reports:
        rid = report["id"]
        repo_source = f"library/{report['source']}"

        # Include helper .py modules imported by this calculation (e.g. inputs.py, constants.py)
        helper_paths: list[str] = []
        head_tree = reader.parse_module("WORKTREE", repo_source)
        if head_tree is not None:
            _, _, helper_paths = resolve_imported_symbols(
                reader, "WORKTREE", repo_source, head_tree
            )

        watched_paths = [repo_source, *helper_paths]
        seen_shas: set[str] = set()
        candidate_commits: list[dict[str, Any]] = []
        for path in watched_paths:
            for c in commits_by_path.get(path, []):
                if c["sha"] not in seen_shas:
                    seen_shas.add(c["sha"])
                    candidate_commits.append(c)
        candidate_commits.sort(key=lambda c: commit_order[c["sha"]])
        rel_commits = candidate_commits[:MAX_COMMITS_PER_REPORT]

        commit_entries: list[dict[str, Any]] = []

        for commit in rel_commits:
            if not commit["parentSha"]:
                continue
            touched_main = commit["touched"].get(repo_source)
            if touched_main is not None:
                status_kind, prev_path = touched_main
                if status_kind == "added" or not prev_path:
                    continue
            else:
                # Commit only touched a helper module; verify report existed at both revisions.
                prev_path = repo_source
                if (
                    reader.read_text(commit["sha"], repo_source) is None
                    or reader.read_text(commit["parentSha"], prev_path) is None
                ):
                    continue

            before_items = extract_calc_flow(reader, commit["parentSha"], prev_path)
            if not before_items:
                continue
            after_items = extract_calc_flow(reader, commit["sha"], repo_source)
            changes = diff_calc_flow(before_items, after_items)
            if not changes:
                continue

            commit_entries.append(
                {
                    "sha": commit["sha"],
                    "shortSha": commit["shortSha"],
                    "date": commit["date"],
                    "author": commit["author"],
                    "subject": commit["subject"],
                    **({"prNumber": commit["prNumber"]} if "prNumber" in commit else {}),
                    "addedCount": sum(1 for c in changes if c["status"] == "added"),
                    "modifiedCount": sum(1 for c in changes if c["status"] == "modified"),
                    "removedCount": sum(1 for c in changes if c["status"] == "removed"),
                    "changes": changes,
                }
            )

        branch_diff = None
        if any(p in changed_worktree_paths for p in watched_paths):
            before_wt = extract_calc_flow(reader, diff_target, repo_source)
            if before_wt:
                after_wt = extract_calc_flow(reader, "WORKTREE", repo_source)
                wt_changes = diff_calc_flow(before_wt, after_wt)
                if wt_changes:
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
                        "changes": wt_changes,
                    }

        latest_revision = commit_entries[0] if commit_entries else None

        by_id[rid] = {
            "id": rid,
            "title": report["title"],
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
