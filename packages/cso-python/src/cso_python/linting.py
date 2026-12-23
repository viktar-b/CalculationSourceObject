"""Static authoring quality checks for .cso.py calculations."""

from __future__ import annotations

import argparse
import ast
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import sys
from typing import Any
import xml.etree.ElementTree as ET

from .annotations import uses_final
from .catalog import PRUNED_DIRS, binding_imports, discover_sources
from .definitions import Definition, Definitions
from .source import (
    Capture,
    SourceError,
    all_parameter_nodes,
    authoring_name,
    find_decorator,
    is_docstring_stmt,
    numeric_literal_value,
)

ALLOWED_SVG_URLS = frozenset(
    {
        "http://www.w3.org/2000/svg",
        "http://www.w3.org/1999/xlink",
        "http://www.w3.org/XML/1998/namespace",
    }
)
PASSIVE_SVG_FORBIDDEN = re.compile(
    r"<!(?:DOCTYPE|ENTITY)|<\s*(?:script|foreignObject)\b|\bon[a-z]+\s*=",
    re.IGNORECASE,
)
URL_PATTERN = re.compile(r"https?://[^\s\"'<>)]+", re.IGNORECASE)
BULLET_PATTERN = re.compile(r"^\s*(?:-\s+|•\s+)", re.MULTILINE)
CHOICE_PHRASE = re.compile(r"\b(?:allowed|valid|permitted)\s+values?\b|\bchoices\s*:", re.IGNORECASE)
POSITIVE_PHRASE = re.compile(r"\b(?:must\s+be\s+positive|positive\s+dimensions?|strictly\s+positive)\b", re.IGNORECASE)
GLOSSARY_PATTERN = re.compile(r"\b([A-Za-z][A-Za-z0-9_]{1,12})\s+means\s+([A-Za-z][A-Za-z0-9 ,\-]{2,40})[.;,]?", re.IGNORECASE)
GLYPH_SUBSCRIPT = re.compile(r"_\{([^}]+)\}|_([A-Za-z0-9]+)")
ORDERED_OPS = (ast.Lt, ast.LtE, ast.Gt, ast.GtE)

MAX_TEXT_CHARS = 600
MAX_TEXT_BULLETS = 6
MAX_KEY_OUTPUTS = 4
MIN_CONDITIONAL_TABLE_BRANCHES = 5

_GREEK_LATEX: dict[str, str] = {
    r"\alpha": "α",
    r"\beta": "β",
    r"\gamma": "γ",
    r"\delta": "δ",
    r"\epsilon": "ε",
    r"\zeta": "ζ",
    r"\eta": "η",
    r"\theta": "θ",
    r"\lambda": "λ",
    r"\mu": "μ",
    r"\nu": "ν",
    r"\xi": "ξ",
    r"\pi": "π",
    r"\rho": "ρ",
    r"\sigma": "σ",
    r"\tau": "τ",
    r"\phi": "φ",
    r"\chi": "χ",
    r"\psi": "ψ",
    r"\omega": "ω",
    r"\Gamma": "Γ",
    r"\Delta": "Δ",
    r"\Theta": "Θ",
    r"\Lambda": "Λ",
    r"\Pi": "Π",
    r"\Sigma": "Σ",
    r"\Phi": "Φ",
    r"\Psi": "Ψ",
    r"\Omega": "Ω",
}
_LATEX_MACRO_RE = re.compile(r"\\[A-Za-z]+")


@dataclass(frozen=True)
class _ProjectConstant:
    name: str
    glyph: str
    norm_glyph: str
    value: int | float
    rel_path: str


def _normalize_glyph(glyph: str) -> str:
    replaced = _LATEX_MACRO_RE.sub(
        lambda match: _GREEK_LATEX.get(match.group(0), match.group(0)), glyph
    )
    return re.sub(r'[\s{}"]', "", replaced)


def _extract_annotation_glyph(annotation: ast.expr) -> str:
    for node in ast.walk(annotation):
        if isinstance(node, ast.Call) and authoring_name(node.func) == "symbol":
            for kw in node.keywords:
                if kw.arg == "glyph":
                    try:
                        val = ast.literal_eval(kw.value)
                    except (ValueError, TypeError):
                        return ""
                    return val if isinstance(val, str) else ""
    return ""


def _annotation_uses_conditional_table(annotation: ast.expr) -> bool:
    for node in ast.walk(annotation):
        if isinstance(node, ast.Call) and authoring_name(node.func) == "symbol":
            for kw in node.keywords:
                if kw.arg == "conditional":
                    try:
                        val = ast.literal_eval(kw.value)
                    except (ValueError, TypeError):
                        return False
                    return val == "table"
    return False


def _conditional_branch_count(expr: ast.expr) -> int:
    if not isinstance(expr, ast.IfExp):
        return 0
    branches = 1
    current: ast.expr = expr
    while isinstance(current, ast.IfExp):
        branches += 1
        current = current.orelse
    return branches


def _discover_project_constants(root: Path) -> list[_ProjectConstant]:
    constants: list[_ProjectConstant] = []
    seen: set[tuple[str, str]] = set()
    for current, dirs, filenames in os.walk(root):
        current_path = Path(current)
        dirs[:] = sorted(
            name
            for name in dirs
            if name not in PRUNED_DIRS
            and not name.startswith(".")
            and not (current_path / name / "pyvenv.cfg").is_file()
        )
        for filename in sorted(filenames):
            if not filename.endswith(".py"):
                continue
            candidate = current_path / filename
            try:
                tree = ast.parse(
                    candidate.read_text(encoding="utf-8"), filename=str(candidate)
                )
            except (OSError, SyntaxError, UnicodeDecodeError):
                continue
            rel_path = candidate.relative_to(root).as_posix()
            for stmt in tree.body:
                if not (
                    isinstance(stmt, ast.AnnAssign)
                    and isinstance(stmt.target, ast.Name)
                    and stmt.value is not None
                    and uses_final(stmt.annotation)
                ):
                    continue
                val = numeric_literal_value(stmt.value)
                if val is None:
                    continue
                glyph = _extract_annotation_glyph(stmt.annotation)
                norm = _normalize_glyph(glyph) if glyph else ""
                key = (rel_path, stmt.target.id)
                if key in seen:
                    continue
                seen.add(key)
                constants.append(
                    _ProjectConstant(
                        name=stmt.target.id,
                        glyph=glyph,
                        norm_glyph=norm,
                        value=val,
                        rel_path=rel_path,
                    )
                )
    return constants


def _finding(
    path: str,
    line: int,
    severity: str,
    code: str,
    message: str,
    fix: str,
) -> dict[str, Any]:
    return {
        "path": path,
        "line": line,
        "severity": severity,
        "code": code,
        "message": message,
        "fix": fix,
    }


def _is_single_param_bound(test: ast.expr, params: set[str]) -> str | None:
    if not isinstance(test, ast.Compare):
        return None
    if not all(isinstance(op, ORDERED_OPS) for op in test.ops):
        return None
    operands = [test.left, *test.comparators]
    names: set[str] = set()
    for operand in operands:
        if isinstance(operand, ast.Name):
            if operand.id not in params:
                return None
            names.add(operand.id)
        elif numeric_literal_value(operand) is None:
            return None
    if len(names) == 1:
        return next(iter(names))
    return None


def _format_bound_num(value: int | float) -> str:
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _normalize_prose(content: str) -> str:
    return re.sub(r"\s+", " ", content).strip().lower()


def _extract_texts(tree: ast.Module) -> list[tuple[int, str, str]]:
    found: list[tuple[int, str, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and authoring_name(node.func) == "text":
            kw = {item.arg: item.value for item in node.keywords}
            if "content" in kw:
                try:
                    content = ast.literal_eval(kw["content"])
                except (ValueError, TypeError):
                    continue
                if isinstance(content, str):
                    text_id = ""
                    if "id" in kw:
                        try:
                            raw_id = ast.literal_eval(kw["id"])
                            if isinstance(raw_id, str):
                                text_id = raw_id
                        except (ValueError, TypeError):
                            pass
                    found.append((node.lineno, text_id, content))
    return found


def _extract_symbol_calls(fn: ast.FunctionDef) -> list[dict[str, Any]]:
    symbols: list[dict[str, Any]] = []
    for node in ast.walk(fn):
        if isinstance(node, ast.Call) and authoring_name(node.func) == "symbol":
            meta: dict[str, Any] = {"line": node.lineno}
            for kw in node.keywords:
                if kw.arg in {"glyph", "description", "unit", "comment"}:
                    try:
                        val = ast.literal_eval(kw.value)
                    except (ValueError, TypeError):
                        continue
                    if isinstance(val, str):
                        meta[kw.arg] = val
            if "glyph" in meta:
                symbols.append(meta)
    return symbols


def _extract_return_keys(fn: ast.FunctionDef) -> set[str] | None:
    if not fn.body:
        return None
    last = fn.body[-1]
    if isinstance(last, ast.Return) and isinstance(last.value, ast.Dict):
        keys: set[str] = set()
        for key in last.value.keys:
            if key is None:
                return None
            try:
                val = ast.literal_eval(key)
            except (ValueError, TypeError):
                return None
            if isinstance(val, str):
                keys.add(val)
        return keys
    return None


def _glyph_tokens(glyph: str) -> set[str]:
    plain = glyph.replace("\\", "").replace("{", "").replace("}", "").replace('"', "").strip()
    tokens = {plain}
    if "_" in plain:
        tokens.add(plain.replace("_", ""))
    return {tok for tok in tokens if len(tok) >= 2}


def _check_svg(
    svg_path: Path,
    rel: str,
    line: int,
    glyphs: list[str],
    findings: list[dict[str, Any]],
) -> None:
    if not svg_path.is_file():
        return
    try:
        raw = svg_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return
    bad = PASSIVE_SVG_FORBIDDEN.search(raw)
    if bad:
        findings.append(
            _finding(
                rel,
                line,
                "error",
                "SVG_NON_PASSIVE",
                f"Figure {svg_path.name} contains disallowed markup ({bad.group(0).strip()}).",
                "Use passive SVG 1.1 only without DOCTYPE, ENTITY, script, foreignObject, or event handlers.",
            )
        )
        return
    for match in URL_PATTERN.finditer(raw):
        url = match.group(0)
        if url not in ALLOWED_SVG_URLS:
            findings.append(
                _finding(
                    rel,
                    line,
                    "error",
                    "SVG_NON_PASSIVE",
                    f"Figure {svg_path.name} references external URL {url}.",
                    "Remove external URLs so the SVG stays self-contained.",
                )
            )
            return
    if not glyphs:
        return
    try:
        root_el = ET.fromstring(raw)
    except ET.ParseError:
        return
    text_chunks: list[str] = []
    for elem in root_el.iter():
        if elem.tag.endswith("text"):
            combined = "".join(elem.itertext()).strip()
            if combined:
                text_chunks.append(combined)
                text_chunks.append(re.sub(r"\s+", "", combined))
    if not text_chunks:
        return
    joined = " ".join(text_chunks)
    candidates = set()
    for glyph in glyphs:
        candidates.update(_glyph_tokens(glyph))
    if candidates and not any(tok in joined for tok in candidates):
        findings.append(
            _finding(
                rel,
                line,
                "info",
                "SVG_GLYPH_MISMATCH",
                f"Figure {svg_path.name} labels do not match any declared qualified glyph.",
                "Align SVG text labels with the glyphs declared in Python symbol(...).",
            )
        )


def _callee_text_set(
    tree: ast.Module, root: Path, cache: dict[Path, set[str]]
) -> set[str]:
    callee_texts: set[str] = set()
    for mod in binding_imports(tree):
        if mod.startswith("_cso_bindings._external."):
            continue
        suffix = mod[len("_cso_bindings.") :]
        candidate = root.joinpath(*suffix.split(".")).with_suffix(".cso.py")
        if not candidate.is_file():
            continue
        if candidate not in cache:
            try:
                callee_tree = ast.parse(candidate.read_text(encoding="utf-8"))
                cache[candidate] = {
                    _normalize_prose(content)
                    for _, _, content in _extract_texts(callee_tree)
                    if len(_normalize_prose(content)) >= 40
                }
            except (OSError, SyntaxError, UnicodeDecodeError):
                cache[candidate] = set()
        callee_texts.update(cache[candidate])
    return callee_texts


def _lint_file(
    source: Path,
    root: Path,
    callee_cache: dict[Path, set[str]],
    definitions: Definitions,
    project_constants: list[_ProjectConstant],
) -> list[dict[str, Any]]:
    rel = source.relative_to(root).as_posix()
    findings: list[dict[str, Any]] = []
    try:
        raw = source.read_text(encoding="utf-8")
        tree = ast.parse(raw, filename=str(source))
    except (OSError, SyntaxError, UnicodeDecodeError) as error:
        findings.append(
            _finding(
                rel,
                getattr(error, "lineno", 1) or 1,
                "error",
                "SOURCE_PARSE_ERROR",
                str(error),
                "Fix the Python syntax or UTF-8 encoding error.",
            )
        )
        return findings

    callee_texts = _callee_text_set(tree, root, callee_cache)
    captured_module = None
    try:
        captured_module = definitions.capture.load(source)
    except SourceError:
        captured_module = None
    module_loaded = captured_module is not None

    for node in tree.body:
        if not isinstance(node, ast.FunctionDef):
            continue
        calc_dec = find_decorator(node, "calculation")
        if calc_dec is None:
            continue

        definition: Definition | None = None
        if module_loaded:
            try:
                definition = definitions.get(source, node.name)
            except SourceError:
                definition = None

        return_keys = (
            set(definition.outputs.keys())
            if definition is not None
            else _extract_return_keys(node)
        )
        has_key_outputs_meta = False
        for kw in calc_dec.keywords:
            if kw.arg == "metadata":
                try:
                    meta = ast.literal_eval(kw.value)
                except (ValueError, TypeError):
                    meta = None
                if isinstance(meta, dict) and "keyOutputs" in meta:
                    has_key_outputs_meta = True
                    key_outputs = meta["keyOutputs"]
                    if not isinstance(key_outputs, list) or not all(
                        isinstance(item, str) for item in key_outputs
                    ):
                        findings.append(
                            _finding(
                                rel,
                                kw.lineno,
                                "error",
                                "UNKNOWN_KEY_OUTPUT",
                                "metadata['keyOutputs'] must be a list of output key strings.",
                                "Provide a list of string keys matching the final return dictionary.",
                            )
                        )
                    else:
                        if return_keys is not None:
                            for item in key_outputs:
                                if item not in return_keys:
                                    findings.append(
                                        _finding(
                                            rel,
                                            kw.lineno,
                                            "error",
                                            "UNKNOWN_KEY_OUTPUT",
                                            f"metadata['keyOutputs'] entry {item!r} is not in the return dictionary.",
                                            "Match a key returned by the calculation or remove the entry.",
                                        )
                                    )
                        if len(key_outputs) > MAX_KEY_OUTPUTS:
                            findings.append(
                                _finding(
                                    rel,
                                    kw.lineno,
                                    "warning",
                                    "KEY_OUTPUTS_EXCESSIVE",
                                    f"metadata['keyOutputs'] lists {len(key_outputs)} entries (recommended maximum is {MAX_KEY_OUTPUTS}).",
                                    f"Keep keyOutputs to the 1-{MAX_KEY_OUTPUTS} headline engineering results (omit intermediates, upstream properties, and fixed constants).",
                                )
                            )
        if (
            not has_key_outputs_meta
            and return_keys is not None
            and len(return_keys) > MAX_KEY_OUTPUTS
        ):
            findings.append(
                _finding(
                    rel,
                    calc_dec.lineno,
                    "warning",
                    "KEY_OUTPUTS_UNCURATED",
                    f"Calculation returns {len(return_keys)} outputs without declaring metadata['keyOutputs'].",
                    f"Declare metadata={{'keyOutputs': [...]}} with the 1-{MAX_KEY_OUTPUTS} headline results.",
                )
            )

        param_names = {arg.arg for arg in all_parameter_nodes(node)}
        for stmt in node.body:
            if isinstance(stmt, ast.Assert):
                param = _is_single_param_bound(stmt.test, param_names)
                if param is not None:
                    findings.append(
                        _finding(
                            rel,
                            stmt.lineno,
                            "warning",
                            "SINGLE_PARAM_ASSERT",
                            f"Leading assert checks single parameter {param!r} against a literal bound.",
                            f"Declare bounds(...) on {param!r} in Annotated[...] instead.",
                        )
                    )
                continue
            if is_docstring_stmt(stmt):
                continue
            break

        choices_info: list[tuple[str, tuple[int | float, ...], str]] = []
        bounds_info: list[tuple[str, Any, str]] = []
        if definition is not None:
            for pname, pdef in definition.parameters.items():
                vt = pdef.declared.value_type
                pmeta = pdef.documented.metadata or {}
                comment = pmeta.get("comment", "") if isinstance(pmeta, dict) else ""
                unit = pmeta.get("unit", "") if isinstance(pmeta, dict) else ""
                if vt.choices is not None:
                    choices_info.append((pname, vt.choices, comment))
                    if comment and (
                        CHOICE_PHRASE.search(comment)
                        or (
                            len(vt.choices) >= 2
                            and all(
                                re.search(rf"\b{re.escape(_format_bound_num(c))}\b", comment)
                                for c in vt.choices
                            )
                        )
                    ):
                        findings.append(
                            _finding(
                                rel,
                                pdef.node.lineno,
                                "warning",
                                "COMMENT_DUPLICATES_CHOICES",
                                f"Parameter {pname!r} comment repeats its declared Literal choices.",
                                "Remove the choice list from comment; Literal/labels already render it.",
                            )
                        )
                if vt.bounds is not None:
                    bounds_info.append((pname, vt.bounds, unit))
                pglyph = pmeta.get("glyph", "") if isinstance(pmeta, dict) else ""
                pnorm = _normalize_glyph(pglyph) if isinstance(pglyph, str) and pglyph else ""
                for const in project_constants:
                    if (pnorm and const.norm_glyph and pnorm == const.norm_glyph) or (
                        pname.lower() == const.name.lower()
                    ):
                        glyph_note = (
                            f"{const.glyph} = {_format_bound_num(const.value)}"
                            if const.glyph
                            else _format_bound_num(const.value)
                        )
                        findings.append(
                            _finding(
                                rel,
                                pdef.node.lineno,
                                "warning",
                                "CONSTANT_EXPOSED_AS_INPUT",
                                f"Parameter {pname!r} duplicates declared Final constant {const.name} ({glyph_note}) from {const.rel_path}.",
                                f"Import {const.name} from {const.rel_path} instead of exposing a fixed constant as a mutable input parameter.",
                            )
                        )
                        break

        for stmt in ast.walk(node):
            if (
                isinstance(stmt, ast.AnnAssign)
                and isinstance(stmt.target, ast.Name)
                and stmt.value is not None
            ):
                if numeric_literal_value(stmt.value) is not None and not uses_final(
                    stmt.annotation
                ):
                    findings.append(
                        _finding(
                            rel,
                            stmt.lineno,
                            "warning",
                            "UNMARKED_CONSTANT_LITERAL",
                            f"Body literal {stmt.target.id!r} assigns a fixed numeric value without Final[...].",
                            "Wrap the annotation in Final[...] (or import a shared module-level Final constant) to mark it as an explicit constant.",
                        )
                    )
                if not uses_final(stmt.annotation) and _annotation_uses_conditional_table(
                    stmt.annotation
                ):
                    branches = _conditional_branch_count(stmt.value)
                    if 0 < branches < MIN_CONDITIONAL_TABLE_BRANCHES:
                        findings.append(
                            _finding(
                                rel,
                                stmt.lineno,
                                "warning",
                                "CONDITIONAL_TABLE_TOO_SMALL",
                                f"Symbol {stmt.target.id!r} uses conditional='table' for {branches} branches (reserve tables for {MIN_CONDITIONAL_TABLE_BRANCHES}+ branches).",
                                "Remove conditional='table' so the conditional renders as a piecewise brace.",
                            )
                        )

        sym_calls = _extract_symbol_calls(node)
        all_glyphs = [s["glyph"] for s in sym_calls]
        if definition is not None:
            for pdef in definition.parameters.values():
                pmeta = pdef.documented.metadata or {}
                if isinstance(pmeta, dict) and isinstance(pmeta.get("glyph"), str):
                    all_glyphs.append(pmeta["glyph"])
        if captured_module is not None:
            for cdecl, _ in captured_module.constants.values():
                cmeta = cdecl.annotation.metadata or {}
                cglyph = cmeta.get("glyph") if isinstance(cmeta, dict) else None
                if isinstance(cglyph, str):
                    all_glyphs.append(cglyph)

        qualifier_descs: dict[str, list[str]] = {}
        for s in sym_calls:
            desc = s.get("description", "").lower()
            for match in GLYPH_SUBSCRIPT.finditer(s["glyph"]):
                raw_sub = match.group(1) or match.group(2) or ""
                for part in re.split(r"[,.\s]+", raw_sub):
                    part_clean = part.strip().lower()
                    if len(part_clean) >= 2 and desc:
                        qualifier_descs.setdefault(part_clean, []).append(desc)

        for stmt in ast.walk(node):
            if isinstance(stmt, ast.Call) and authoring_name(stmt.func) == "figure":
                kw = {item.arg: item.value for item in stmt.keywords}
                if "path" in kw and "media_type" in kw:
                    try:
                        fig_path = ast.literal_eval(kw["path"])
                        media_type = ast.literal_eval(kw["media_type"])
                    except (ValueError, TypeError):
                        continue
                    if media_type == "image/svg+xml" and isinstance(fig_path, str):
                        _check_svg(
                            (source.parent / fig_path).resolve(),
                            rel,
                            stmt.lineno,
                            all_glyphs,
                            findings,
                        )

        for line, text_id, content in _extract_texts(ast.Module(body=node.body, type_ignores=[])):
            bullets = len(BULLET_PATTERN.findall(content))
            if len(content) > MAX_TEXT_CHARS or bullets > MAX_TEXT_BULLETS:
                findings.append(
                    _finding(
                        rel,
                        line,
                        "warning",
                        "TEXT_OVERSIZED",
                        f"text(id={text_id!r}) has {len(content)} chars and {bullets} bullets (limit {MAX_TEXT_CHARS} chars, {MAX_TEXT_BULLETS} bullets).",
                        "Keep text() to concise external assumptions that affect this calculation.",
                    )
                )
            norm = _normalize_prose(content)
            if len(norm) >= 40 and norm in callee_texts:
                findings.append(
                    _finding(
                        rel,
                        line,
                        "warning",
                        "TEXT_DUPLICATES_CALLEE",
                        f"text(id={text_id!r}) duplicates a text() block from a direct callee.",
                        "Keep the assumption in the owning calculation only.",
                    )
                )
            if CHOICE_PHRASE.search(content):
                for pname, choices, _ in choices_info:
                    hits = sum(
                        1
                        for c in choices
                        if re.search(rf"\b{re.escape(_format_bound_num(c))}\b", content)
                    )
                    if hits >= 2:
                        findings.append(
                            _finding(
                                rel,
                                line,
                                "warning",
                                "TEXT_DUPLICATES_CHOICES",
                                f"text(id={text_id!r}) enumerates choices already declared on {pname!r}.",
                                "Omit the list; Literal/labels render the domain sub-row automatically.",
                            )
                        )
                        break
            for pname, bspec, unit in bounds_info:
                if (bspec.gt == 0 or bspec.gt == 0.0) and POSITIVE_PHRASE.search(content):
                    findings.append(
                        _finding(
                            rel,
                            line,
                            "warning",
                            "TEXT_DUPLICATES_BOUNDS",
                            f"text(id={text_id!r}) restates positivity already enforced by bounds(gt=0) on {pname!r}.",
                            "Remove the duplicate phrase; bounds render inline automatically.",
                        )
                    )
                    break
                hi = bspec.le if bspec.le is not None else bspec.lt
                if hi is not None and unit:
                    hi_s = re.escape(_format_bound_num(hi))
                    unit_s = re.escape(unit)
                    if re.search(rf"\bup\s+to\s+{hi_s}\s*{unit_s}\b", content, re.IGNORECASE):
                        findings.append(
                            _finding(
                                rel,
                                line,
                                "warning",
                                "TEXT_DUPLICATES_BOUNDS",
                                f"text(id={text_id!r}) restates upper bound {hi} {unit} already declared on {pname!r}.",
                                "Remove the duplicate phrase; bounds render inline automatically.",
                            )
                        )
                        break
            for match in GLOSSARY_PATTERN.finditer(content):
                qual = match.group(1).lower()
                phrase = match.group(2).strip().lower()
                descs = qualifier_descs.get(qual, [])
                if any(phrase in d for d in descs):
                    findings.append(
                        _finding(
                            rel,
                            line,
                            "warning",
                            "TEXT_GLOSSARY_REDUNDANT",
                            f"text(id={text_id!r}) defines qualifier {qual!r} as {phrase!r}, already in symbol description.",
                            "Omit qualifier definitions that symbol(description=...) already conveys.",
                        )
                    )
                    break

    return findings


def lint_target(
    target: Path, *, project_root: Path | None = None
) -> dict[str, Any]:
    root, sources = discover_sources(target, project_root=project_root)
    capture = Capture.for_root(root, for_bindings=True)
    definitions = Definitions(capture)
    project_constants = _discover_project_constants(root)
    callee_cache: dict[Path, set[str]] = {}
    findings: list[dict[str, Any]] = []
    for source in sources:
        findings.extend(
            _lint_file(source, root, callee_cache, definitions, project_constants)
        )
    counts = {"error": 0, "warning": 0, "info": 0}
    for item in findings:
        sev = item["severity"]
        if sev in counts:
            counts[sev] += 1
    return {
        "ok": counts["error"] == 0,
        "root": str(root),
        "checkedFiles": len(sources),
        "counts": counts,
        "findings": findings,
    }


def lint_from_argv(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m cso_python lint",
        description="Run static authoring quality checks on .cso.py files.",
    )
    parser.add_argument("target", nargs="?", type=Path, default=Path("."))
    parser.add_argument("--project-root", type=Path, default=None)
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit with code 1 when warnings are present as well as errors.",
    )
    args = parser.parse_args(argv)
    try:
        result = lint_target(args.target, project_root=args.project_root)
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
    failed = result["counts"]["error"] > 0 or (
        args.strict and result["counts"]["warning"] > 0
    )
    if failed:
        result["ok"] = False
    sys.stdout.write(json.dumps(result, allow_nan=False) + "\n")
    return 1 if failed else 0
