"""Compile the browser arithmetic subset using the CSO source expression planner."""

from __future__ import annotations

import argparse
import ast
import json
import sys
from pathlib import Path
from typing import NoReturn

from .annotations import Annotation, symbol_annotation
from .definitions import Definitions
from .describe import describe_input
from .notation import notation_identity, parse_notation
from .source import (
    Capture,
    CapturedModule,
    Json,
    SourceError,
    authoring_name,
    kwargs,
    literal,
    numeric_literal,
    span,
)
from .source_plan import OPS, lower_expression

BROWSER_OPERATIONS = {*OPS.values(), "fg.uminus"}


def unsupported(module: CapturedModule, node: ast.AST, message: str) -> NoReturn:
    raise SourceError(
        "UNSUPPORTED_ARTIFACT_FEATURE", message, location=span(module.id, node)
    )


def titles(module: CapturedModule, function: ast.FunctionDef) -> tuple[str, str]:
    decorators = {authoring_name(call.func): call for call in function.decorator_list}
    if len(function.decorator_list) != 2 or decorators.keys() != {
        "calculation",
        "section",
    }:
        unsupported(
            module,
            function,
            "A browser calculation requires one @calculation and one @section.",
        )
    calculation = kwargs(
        decorators["calculation"], module.id, {"id", "title"}, {"id", "title"}
    )
    section = kwargs(
        decorators["section"], module.id, {"id", "title", "root"}, {"title"}
    )
    if not section.get("root", True):
        unsupported(
            module,
            decorators["section"],
            "The browser calculation section must be a root section.",
        )
    return calculation["title"], section["title"]


def display_metadata(
    module: CapturedModule, node: ast.AST, declared: Annotation, glyphs: set[str]
) -> Json:
    spec = declared.metadata
    if spec is None:
        unsupported(
            module,
            node,
            "Declare the input's glyph, description and unit in its signature.",
        )
    extra = spec.keys() - {"glyph", "description", "unit", "comment"}
    if extra:
        unsupported(
            module,
            node,
            f"Unsupported browser symbol metadata: {', '.join(sorted(extra))}.",
        )
    for field in ("unit", "glyph"):
        if field == "unit" and not spec[field]:
            continue
        parsed = parse_notation(spec[field])
        if not parsed.ok:
            raise SourceError(
                "INVALID_NOTATION",
                f"Invalid {field}: {parsed.diagnostic.message}",
                location=span(module.id, node),
            )
        if field == "glyph":
            identity = notation_identity(parsed.value)
            if identity in glyphs:
                raise SourceError(
                    "DUPLICATE_GLYPH",
                    f"Duplicate glyph {spec[field]!r}.",
                    location=span(module.id, node),
                )
            glyphs.add(identity)
    return spec


def formula_nodes(
    module: CapturedModule,
    function: ast.FunctionDef,
    parameters: set[str],
    expr: ast.expr,
    available: set[str],
) -> list[Json]:
    # A call like documented_result(2) lowers to a literal. Reject it before that
    # projection, which would lose the distinction between opaque results and constants.
    for operand in ast.walk(expr):
        if isinstance(operand, (ast.Call, ast.Subscript)):
            unsupported(
                module,
                operand,
                "Browser formulas support arithmetic on quantities and numeric literals.",
            )
    projected = []
    for node in lower_expression(module, function, parameters, expr, given=False):
        key, mode = node["key"], node["mode"]
        if mode == "LITERAL":
            literal = node["literal"]
            projected.append(
                {
                    "key": key,
                    "mode": mode,
                    "value": literal["value"],
                    "numericKind": literal["numericKind"],
                    **({"draft": node["draft"]} if "draft" in node else {}),
                }
            )
        elif mode == "SYMBOL":
            name = node["ref"]["name"]
            if name not in available:
                raise SourceError(
                    "MISSING_REFERENCE",
                    f"Unknown or forward quantity reference {name!r}.",
                    location=node["location"],
                )
            projected.append({"key": key, "mode": mode, "name": name})
        elif mode == "FUNCTION" and node["funcSpec"]["id"] in BROWSER_OPERATIONS:
            projected.append(
                {
                    "key": key,
                    "mode": mode,
                    "functionId": node["funcSpec"]["id"],
                    "args": [arg["key"] for arg in node["funcArgs"]],
                }
            )
        else:
            unsupported(
                module, expr, "Browser formulas support +, -, *, /, ** and unary minus."
            )
    return projected


def build_artifact_plan(
    source: Path, function: str, *, root: Path | None = None
) -> Json:
    if not function.isidentifier():
        raise SourceError(
            "INVALID_USAGE", "Function must be an identifier.", stage="usage"
        )
    capture = Capture(source, root=root)
    module = capture.load(capture.entry)
    definition = Definitions(capture).get(module.path, function)
    fn = definition.function
    title, section_title = titles(module, fn)
    glyphs: set[str] = set()
    parameters = set(definition.parameters)
    available = parameters.copy()
    inputs = []
    for name, parameter in definition.parameters.items():
        metadata = display_metadata(module, parameter.node, parameter.declared, glyphs)
        item = describe_input(name, parameter, module.id)
        if "comment" in metadata:
            item["comment"] = metadata["comment"]
        inputs.append(item)

    items: list[Json] = []
    used_constants: set[str] = set()
    if module.constants:
        for stmt in fn.body:
            for part in ast.walk(stmt):
                if isinstance(part, ast.Name) and part.id in module.constants:
                    used_constants.add(part.id)
        for const_name, (decl, _) in module.constants.items():
            if const_name not in used_constants:
                continue
            spec = display_metadata(
                module, fn, decl.annotation, glyphs
            )
            items.append(
                {
                    "kind": "formula",
                    "name": const_name,
                    **spec,
                    "numericType": decl.annotation.numeric_type,
                    "rootKey": "n1",
                    "nodes": [
                        {
                            "key": "n1",
                            "mode": "LITERAL",
                            "value": decl.value,
                            "numericKind": decl.numeric_kind,
                            "draft": str(decl.value),
                        }
                    ],
                }
            )
            available.add(const_name)
    text_ids: set[str] = set()
    for node in fn.body:
        if isinstance(node, ast.Return):
            continue  # Definitions has checked this is the final output dictionary.
        if (
            isinstance(node, ast.Expr)
            and isinstance(node.value, ast.Call)
            and authoring_name(node.value.func) == "text"
        ):
            if "text" not in module.imported:
                unsupported(module, node, "Import text from cso_python.")
            data = kwargs(node.value, module.id, {"id", "content"}, {"id", "content"})
            if data["id"] in text_ids:
                raise SourceError(
                    "DUPLICATE_IDENTITY",
                    f"Duplicate text ID {data['id']!r}.",
                    location=span(module.id, node),
                )
            text_ids.add(data["id"])
            items.append({"kind": "text", "content": data["content"]})
            continue
        if not (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.target, ast.Name)
            and node.value is not None
        ):
            unsupported(
                module,
                node,
                f"Browser calculations do not support {type(node).__name__} here. Use text or a named arithmetic step.",
            )
        name = node.target.id
        if name in available or name in module.imported or name.startswith("__cso_"):
            raise SourceError(
                "DUPLICATE_IDENTITY",
                f"Quantity name {name!r} is already used or reserved.",
                location=span(module.id, node),
            )
        declared = symbol_annotation(node, module.id, module.aliases)
        if declared.is_final:
            if "Final" not in module.imported:
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Import Final from typing for constant declarations",
                    location=span(module.id, node),
                )
            if not numeric_literal(node.value):
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Final constants must be initialized with a finite numeric literal",
                    location=span(module.id, node.value),
                )
            declared.value_type.validate_value(
                literal(node.value, module.id),
                location=span(module.id, node.value),
                stage="source",
                type_code="CONSTANT_TYPE_MISMATCH",
                subject=f"Constant {name!r}",
            )
        spec = display_metadata(module, node, declared, glyphs)
        nodes = formula_nodes(module, fn, parameters, node.value, available)
        items.append(
            {
                "kind": "formula",
                "name": name,
                **spec,
                "numericType": declared.numeric_type,
                "rootKey": nodes[0]["key"],
                "nodes": nodes,
            }
        )
        available.add(name)

    outputs = []
    for name, output in definition.outputs.items():
        selection = output.selection
        if not isinstance(selection, ast.Name) or selection.id not in available:
            unsupported(
                module, selection, "Each public output must select a named quantity."
            )
        if definition.legacy_return and selection.id != name:
            unsupported(
                module,
                selection,
                "Legacy output maps must return each quantity under its own name.",
            )
        outputs.append({"name": name, "symbol": selection.id})
    if not outputs:
        unsupported(module, fn, "Return at least one named calculation output.")
    return {
        "version": 1,
        "title": title,
        "sectionTitle": section_title,
        "inputs": inputs,
        "items": items,
        "outputs": outputs,
    }


class ArtifactPlanParser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise SourceError("INVALID_USAGE", message, stage="usage")


def artifact_plan_from_argv(argv: list[str]) -> int:
    parser = ArtifactPlanParser(prog="python -m cso_python artifact-plan")
    parser.add_argument("source", type=Path)
    parser.add_argument("--function", action="append", required=True)
    parser.add_argument("--project-root", action="append", default=[], type=Path)
    try:
        args = parser.parse_args(argv)
        if len(args.function) != 1 or len(args.project_root) > 1:
            raise SourceError(
                "DUPLICATE_OPTION",
                "Duplicate --function or --project-root",
                stage="usage",
            )
        plan = build_artifact_plan(
            args.source,
            args.function[0],
            root=args.project_root[0] if args.project_root else None,
        )
    except SourceError as error:
        diagnostics = [error.diagnostic, *error.additional_diagnostics]
    except (OSError, UnicodeError, ValueError, RuntimeError) as error:
        diagnostics = [
            {"code": "SOURCE_READ_FAILED", "message": str(error), "stage": "source"}
        ]
    else:
        print(
            json.dumps({"ok": True, "plan": plan}, ensure_ascii=False, allow_nan=False)
        )
        return 0
    print(
        json.dumps({"ok": False, "diagnostics": diagnostics}, ensure_ascii=False),
        file=sys.stderr,
    )
    return 2 if diagnostics[0]["stage"] == "usage" else 1
