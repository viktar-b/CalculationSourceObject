"""Declare one symbolic method and bind comparison tables to captured cases."""

from __future__ import annotations

import ast
import builtins
from collections.abc import Mapping
from dataclasses import dataclass
import hashlib
import math

from .annotations import symbol_annotation
from .function_calls import FUNCTION_CALLS
from .source import (
    Json,
    SourceError,
    authoring_name,
    compact,
    find_decorator,
    identity,
    is_document_section_with,
    kwargs,
    number as _checked_number,
    span,
)
from .source_plan import (
    PlannedCall,
    input_precondition_text,
    lower_expression,
    parameter_symbol_labels,
)

_NUMERIC_CALLS = {
    call.function_id: getattr(math if call.module == "math" else builtins, call.name)
    for call in FUNCTION_CALLS
}

_OPERATORS = {
    "fg.add": "+",
    "fg.subtract": "-",
    "fg.multiply": "*",
    "fg.divide": "/",
    "fg.pow": "^",
}
_COMPARISONS = {
    "fg.lt": "<",
    "fg.le": "<=",
    "fg.gt": ">",
    "fg.ge": ">=",
    "fg.eq": "==",
    "fg.ne": "!=",
}


def place_comparison(
    planner, inv, statement: ast.Expr, section: Json, ids: set[str]
) -> None:
    call = statement.value
    if not isinstance(call, ast.Call):
        return
    name = authoring_name(call.func)
    if name not in {"method", "table"}:
        return
    if name not in inv.module.imported:
        planner.error(inv, call, "UNSUPPORTED_SYNTAX", "Unimported authoring helper")
    if name == "method":
        _place_method(planner, inv, call, section, ids)
    else:
        _place_table(planner, inv, call, section, ids)


def _keywords(planner, inv, call: ast.Call) -> dict[str, ast.keyword]:
    if call.args or any(keyword.arg is None for keyword in call.keywords):
        planner.error(
            inv,
            call,
            "INVALID_METHOD",
            "Method and table declarations use explicit named arguments",
        )
    found: dict[str, ast.keyword] = {}
    for keyword in call.keywords:
        if keyword.arg in found:
            planner.error(
                inv,
                keyword,
                "INVALID_METHOD",
                f"Duplicate keyword {keyword.arg!r}",
            )
        found[keyword.arg] = keyword
    return found


def _require(
    planner, inv, found: dict[str, ast.keyword], allowed: set[str], required: set[str]
) -> None:
    unknown = found.keys() - allowed
    missing = required - found.keys()
    if unknown or missing:
        planner.error(
            inv,
            next(iter(found.values()), inv.function),
            "INVALID_METHOD",
            f"Unknown keywords {sorted(unknown)}; missing keywords {sorted(missing)}",
        )


def _text(planner, inv, keyword: ast.keyword) -> str:
    value = keyword.value
    if (
        not isinstance(value, ast.Constant)
        or not isinstance(value.value, str)
        or not value.value
    ):
        planner.error(
            inv,
            keyword,
            "INVALID_METHOD",
            f"{keyword.arg} must be a nonempty literal string",
        )
    return value.value


def _place_method(planner, inv, call: ast.Call, section: Json, ids: set[str]) -> None:
    found = _keywords(planner, inv, call)
    _require(
        planner,
        inv,
        found,
        {"id", "calculation", "title"},
        {"id", "calculation", "title"},
    )
    local_id = _text(planner, inv, found["id"])
    title = _text(planner, inv, found["title"])
    method_id = identity("method", inv.id, local_id)
    if method_id in ids or (inv.id, local_id) in planner.method_index:
        planner.error(
            inv, call, "DUPLICATE_IDENTITY", "Duplicate method or table identity"
        )
    handle_name = found["calculation"].value
    if (
        not isinstance(handle_name, ast.Name)
        or handle_name.id not in inv.module.handles
    ):
        planner.error(
            inv,
            found["calculation"],
            "INVALID_METHOD",
            "method.calculation must name a calculation handle",
        )
    handle = inv.module.handles[handle_name.id]
    target = planner.capture.load(handle["path"], span(inv.module.id, call))
    function_name = handle["function"]
    if function_name not in target.functions:
        planner.error(
            inv, call, "MISSING_FUNCTION", f"Missing calculation {function_name}"
        )
    _reject_deferred_content(planner, inv, target, function_name, call)
    definition = planner.definitions.get(target.path, function_name)
    if (
        handle["fingerprint"] is not None
        and handle["fingerprint"] != definition.fingerprint
    ):
        planner.error(
            inv,
            call,
            "STALE_BINDINGS",
            "Run cso bindings to refresh the changed public interface",
        )
    plan = planner.ensure_plan(inv, target, function_name)
    quantities = _quantities(planner, inv, target, definition, plan, call)
    content, helpers, checks, applicability, booleans = _method_content(
        planner,
        inv,
        target,
        definition,
        plan,
        quantities,
        method_id,
        call,
        {(target.id, function_name)},
        {},
    )
    record = {
        "id": method_id,
        "localId": local_id,
        "invocationId": inv.id,
        "title": title,
        "moduleId": target.id,
        "function": function_name,
        "sourceHash": plan.source_hash,
        "interfaceFingerprint": plan.fingerprint,
        "revision": _method_revision(plan.revision, content, helpers),
        "parameterNames": list(definition.parameters),
        "outputNames": list(definition.outputs),
        "quantities": quantities,
        "metadata": _section_metadata(target, definition.function),
        "content": content,
        "helpers": _unique_helpers(helpers, set()),
        "location": span(inv.module.id, call),
    }
    if booleans:
        record["booleans"] = booleans
    if checks:
        record["checks"] = checks
    if applicability:
        record["applicability"] = applicability
    ids.add(method_id)
    planner.method_index[(inv.id, local_id)] = record
    planner.methods.append(record)
    section["items"].append(
        {
            "kind": "method",
            "id": method_id,
            "metadata": planner.metadata(inv, local_id, call),
        }
    )


def _unique_helpers(helpers: list[Json], seen: set[str]) -> list[Json]:
    """Keep one definition when distinct call paths share a dependency."""
    unique = []
    for helper in helpers:
        if helper["id"] in seen:
            continue
        seen.add(helper["id"])
        unique.append({**helper, "helpers": _unique_helpers(helper["helpers"], seen)})
    return unique


def _method_revision(revision: str, content: list[Json], helpers: list[Json]) -> str:
    external = []

    def walk(items):
        for item in items:
            if item["kind"] == "external":
                external.append(item)
            elif item["kind"] == "section":
                walk(item["content"])

    walk(content)

    def visit(records):
        for helper in records:
            walk(helper["content"])
            visit(helper["helpers"])

    visit(helpers)
    return (
        hashlib.sha256(
            compact({"sourcePlan": revision, "external": external}).encode()
        ).hexdigest()
        if external
        else revision
    )


def _section_metadata(module, function: ast.FunctionDef) -> Json:
    decorator = find_decorator(function, "section")
    if decorator is not None:
        config = kwargs(
            decorator, module.id, {"id", "title", "root", "metadata"}, {"title"}
        )
        return config.get("metadata", {})
    return {}


def _reject_deferred_content(
    planner, inv, module, function_name: str, at: ast.AST
) -> None:
    function = module.functions[function_name]
    for node in ast.walk(ast.Module(body=function.body, type_ignores=[])):
        if isinstance(node, ast.With) and not is_document_section_with(node):
            planner.error(
                inv,
                at,
                "UNSUPPORTED_METHOD_CONTENT",
                "Only document sections can group method content",
            )


def _quantities(planner, inv, module, definition, plan, at: ast.AST) -> list[Json]:
    glyphs: dict[str, str] = {}
    quantities: list[Json] = []
    output_variables = {
        output.selection.id: key
        for key, output in definition.outputs.items()
        if isinstance(output.selection, ast.Name)
    }
    for name, spec in definition.parameters.items():
        if name in definition.given_parameters:
            continue
        metadata = spec.declared.metadata
        if metadata is None:
            planner.error(
                inv,
                at,
                "UNDOCUMENTED_INPUT",
                f"Parameter {name!r} needs symbol metadata",
            )
        glyphs[name] = metadata["glyph"]
        quantities.append(_quantity(name, name, "input", "input", metadata, [], glyphs))
    for quantity in plan.quantities:
        variable = quantity["variableName"]
        if variable.startswith("__cso_"):
            planner.error(inv, at, "DUPLICATE_IDENTITY", "Symbol names starting with __cso_ are reserved")
        nodes = quantity["nodes"]
        assignment = _declared_assignment(plan.steps, variable)
        if isinstance(assignment, ast.AnnAssign):
            metadata = symbol_annotation(assignment, module.id, module.aliases).metadata
        elif variable in module.constants:
            metadata = module.constants[variable][0].annotation.metadata
        else:
            planner.error(
                inv,
                at,
                "UNSUPPORTED_METHOD_CONTENT",
                f"Missing declaration for {variable!r}",
            )
        if metadata is None:
            planner.error(
                inv, at, "INVALID_METHOD", f"Missing symbol metadata for {variable!r}"
            )
        given = next(
            (
                node.get("parameter")
                for node in nodes
                if node.get("mode") == "GIVEN_PARAMETER"
            ),
            None,
        )
        if given is not None:
            role = "input"
            selection = given
        elif variable in output_variables:
            role = "output"
            selection = output_variables[variable]
        else:
            role = "intermediate"
            selection = variable
        glyphs[variable] = metadata["glyph"]
        quantities.append(
            _quantity(
                variable, selection, quantity["kind"], role, metadata, nodes, glyphs
            )
        )
    # A public return can forward a parameter or a child output without a
    # local assignment. Describe that selection, but keep the table bound to
    # the original captured symbol through child.outputs.
    represented = {
        item["selectionName"] for item in quantities if item["role"] == "output"
    }
    occupied = {item["variableName"] for item in quantities}
    for index, (name, output) in enumerate(definition.outputs.items()):
        if name in represented:
            continue
        variable = f"__cso_return_{index}"
        while variable in occupied:
            variable += "_"
        occupied.add(variable)
        nodes = plan.output_expressions[name]
        metadata = output.annotation.metadata
        if metadata is None:
            planner.error(
                inv, at, "INVALID_METHOD", f"Output {name!r} needs symbol metadata"
            )
        quantities.append(
            _quantity(variable, name, "formula", "output", metadata, nodes, glyphs)
        )
    inputs = {item["selectionName"] for item in quantities if item["role"] == "input"}
    outputs = {item["selectionName"] for item in quantities if item["role"] == "output"}
    if inputs != set(definition.parameters) or outputs != set(definition.outputs):
        planner.error(
            inv,
            at,
            "UNSUPPORTED_METHOD_CONTENT",
            "A straight-line method must explain every public input and output",
        )
    return quantities


def _quantity(
    variable: str,
    selection: str,
    kind: str,
    role: str,
    metadata: Json,
    nodes: list[Json],
    glyphs: dict[str, str],
) -> Json:
    return {
        "variableName": variable,
        "localId": metadata.get("id", variable),
        "kind": kind,
        "role": role,
        "selectionName": selection,
        "glyph": metadata["glyph"],
        "description": metadata["description"],
        "unit": metadata["unit"],
        "formulaText": _formula_text(nodes, glyphs),
        "nodes": nodes,
    }


def _formula_text(
    nodes: list[Json], glyphs: dict[str, str], key: str | None = None
) -> str:
    if not nodes:
        return ""
    by_key = {node["key"]: node for node in nodes}

    def walk(node_key: str) -> str:
        node = by_key[node_key]
        mode = node["mode"]
        if mode == "LITERAL":
            return str(node.get("draft", node["literal"]["value"]))
        if mode == "SYMBOL":
            ref = node.get("ref") or {}
            if ref.get("kind") == "output":
                return f"{ref['call']}.{ref['output']}"
            name = ref.get("name") or ref.get("output")
            return glyphs.get(name, name or node_key)
        if mode == "GIVEN_PARAMETER":
            return glyphs.get(node["parameter"], node["parameter"])
        if mode == "FUNCTION":
            arguments = [argument["key"] for argument in node["funcArgs"]]
            function_id = node["funcSpec"]["id"]
            if function_id == "fg.cnd":
                return f"({walk(arguments[1])} if {walk(arguments[0])} else {walk(arguments[2])})"
            if function_id in {"fg.and", "fg.or"}:
                joiner = " and " if function_id == "fg.and" else " or "
                return f"({joiner.join(walk(argument) for argument in arguments)})"
            if function_id == "fg.not":
                return f"not ({walk(arguments[0])})"
            if function_id == "fg.xor":
                return f"(({walk(arguments[0])}) xor ({walk(arguments[1])}))"
            comparison = _COMPARISONS.get(function_id)
            if comparison and len(arguments) == 2:
                return f"{walk(arguments[0])} {comparison} {walk(arguments[1])}"
            rendered = [walk(argument) for argument in arguments]
            operator = _OPERATORS.get(function_id)
            if function_id == "fg.uminus":
                return f"-{rendered[0]}"
            if operator and len(rendered) == 2:
                return f"({rendered[0]} {operator} {rendered[1]})"
            return f"{function_id}({', '.join(rendered)})"
        return ""

    return walk(key or nodes[0]["key"])


def _method_content(
    planner,
    inv,
    module,
    definition,
    plan,
    quantities: list[Json],
    owner_id: str,
    at: ast.AST,
    stack: set[tuple[str, str]],
    cache: dict[tuple[str, str], Json],
) -> tuple[list[Json], list[Json], list[Json], list[Json], list[Json]]:
    glyphs = {
        (
            item["selectionName"] if item["role"] == "input" else item["variableName"]
        ): item["glyph"]
        for item in quantities
    }
    for item in quantities:
        glyphs.setdefault(item["variableName"], item["glyph"])
    content: list[Json] = [
        {"kind": "quantity", "variableName": name}
        for name in definition.parameters
        if name not in definition.given_parameters
    ] + [
        {"kind": "quantity", "variableName": name}
        for name in plan.constants
    ]
    helpers: list[Json] = []
    checks: list[Json] = []
    applicability: list[Json] = []
    booleans: list[Json] = []
    _walk_steps(
        planner,
        inv,
        module,
        definition,
        glyphs,
        content,
        helpers,
        owner_id,
        plan.steps,
        stack,
        cache,
        at,
        checks,
        applicability,
        booleans,
        {item["variableName"] for item in quantities},
    )
    seen = _content_variables(content)
    # Forwarded returns have no assignment placement in the source plan.
    content.extend(
        {"kind": "quantity", "variableName": item["variableName"]}
        for item in quantities
        if item["role"] == "output" and item["variableName"] not in seen
    )
    seen = _content_variables(content)
    if any(item["variableName"] not in seen for item in quantities):
        planner.error(
            inv,
            at,
            "UNSUPPORTED_METHOD_CONTENT",
            "Method content must include every explained quantity",
        )
    return content, helpers, checks, applicability, booleans


def _walk_steps(
    planner,
    inv,
    module,
    definition,
    glyphs: dict[str, str],
    content: list[Json],
    helpers: list[Json],
    owner_id: str,
    steps,
    stack: set[tuple[str, str]],
    cache: dict[tuple[str, str], Json],
    at: ast.AST,
    checks: list[Json],
    applicability: list[Json],
    booleans: list[Json],
    names: set[str],
) -> None:
    for step in steps:
        node = step.node
        if isinstance(node, ast.Assert):
            content.append(
                {
                    "kind": "text",
                    "localId": f"input-precondition-{node.lineno}",
                    "content": input_precondition_text(
                        node, parameter_symbol_labels(definition)
                    ),
                }
            )
            continue
        if isinstance(node, ast.Return):
            continue
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            content.append({"kind": "quantity", "variableName": node.target.id})
            continue
        if isinstance(node, ast.With):
            if (
                not is_document_section_with(node)
                or "document_section" not in module.imported
            ):
                planner.error(
                    inv,
                    node,
                    "UNSUPPORTED_METHOD_CONTENT",
                    "Only document sections can group method content",
                )
            config = kwargs(
                node.items[0].context_expr,
                module.id,
                {"id", "title", "metadata"},
                {"id", "title"},
            )
            nested: list[Json] = []
            _walk_steps(
                planner,
                inv,
                module,
                definition,
                glyphs,
                nested,
                helpers,
                owner_id,
                step.child_steps or [],
                stack,
                cache,
                at,
                checks,
                applicability,
                booleans,
                names,
            )
            content.append(
                {
                    "kind": "section",
                    "localId": config["id"],
                    "title": config["title"],
                    "metadata": config.get("metadata", {}),
                    "content": nested,
                }
            )
            continue
        planned_call = step.call
        if planned_call is not None:
            if planned_call.kind == "external":
                declaration_module = planner.capture.load(
                    planned_call.target_path, span(module.id, node)
                )
                declaration = declaration_module.externals.get(planned_call.function)
                if declaration is None:
                    planner.error(
                        inv,
                        node,
                        "INVALID_METHOD",
                        "External method leaf must resolve to a static declaration",
                    )
                adapter = planner.capture.modules[declaration.path]
                content.append(
                    {
                        "kind": "external",
                        "binding": planned_call.binding,
                        "callSite": span(module.id, node),
                        "declaration": {
                            "moduleId": declaration_module.id,
                            "name": declaration.name,
                            "fingerprint": declaration.fingerprint,
                            "location": span(declaration_module.id, declaration.node),
                            "interface": declaration.interface,
                        },
                        "declarationSourceHash": hashlib.sha256(
                            declaration_module.data
                        ).hexdigest(),
                        "adapter": {
                            "moduleId": adapter.id,
                            "sha256": hashlib.sha256(adapter.data).hexdigest(),
                            "function": declaration.function,
                        },
                        "inputs": _call_formulas(
                            module, definition, planned_call.arguments, glyphs
                        ),
                        "outputs": list(declaration.outputs),
                    }
                )
                continue
            helper = _helper(
                planner, inv, module, planned_call, owner_id, stack, cache, node
            )
            if not any(item["id"] == helper["id"] for item in helpers):
                helpers.append(helper)
            content.append(
                {
                    "kind": "call",
                    "binding": planned_call.binding,
                    "helperId": helper["id"],
                    "inputs": _call_formulas(
                        module, definition, planned_call.arguments, glyphs
                    ),
                    "outputs": list(helper["outputNames"]),
                }
            )
            continue
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call):
            name = authoring_name(node.value.func)
            if name in {"method", "table"}:
                continue
            if name == "text":
                data = kwargs(
                    node.value, module.id, {"id", "content"}, {"id", "content"}
                )
                content.append(
                    {"kind": "text", "localId": data["id"], "content": data["content"]}
                )
                continue
            if (
                name in _CONDITION_HELPER_NAMES
                and name not in module.imported
            ):
                planner.error(
                    inv, node.value, "UNSUPPORTED_SYNTAX", f"Unimported helper {name}"
                )
            if name == "boolean":
                declared = _boolean_declaration(
                    planner, inv, module, definition, glyphs, node.value, booleans
                )
                booleans.append(declared)
                content.append({"kind": "boolean", "localId": declared["id"]})
                continue
            if name in {"check", "applicable"}:
                declared = _check_declaration(
                    planner,
                    inv,
                    module,
                    definition,
                    glyphs,
                    node.value,
                    names,
                    checks if name == "check" else applicability,
                )
                if name == "check":
                    checks.append(declared)
                    content.append({"kind": "check", "localId": declared["id"]})
                else:
                    applicability.append(declared)
                    content.append({"kind": "applicability", "localId": declared["id"]})
                continue
            if name == "figure":
                data = kwargs(
                    node.value,
                    module.id,
                    {"id", "path", "media_type", "caption", "alt"},
                    {"id", "path", "media_type", "caption", "alt"},
                )
                content.append(
                    {
                        "kind": "figure",
                        "localId": data["id"],
                        "assetId": planner.register_figure_asset(
                            module, data, owner_id, node
                        ),
                        "caption": data["caption"],
                        "alt": data["alt"],
                    }
                )
                continue
        planner.error(
            inv,
            node,
            "UNSUPPORTED_METHOD_CONTENT",
            f"Unsupported method statement {type(node).__name__}",
        )


def _call_formulas(
    module, definition, arguments: Mapping[str, ast.expr], glyphs: dict[str, str]
) -> list[Json]:
    formulas = []
    parameter_names = set(definition.parameters)
    for key, value in arguments.items():
        nodes = lower_expression(
            module,
            definition.function,
            parameter_names,
            value,
            given=False,
        )
        formulas.append(
            {
                "name": key,
                "formulaText": _formula_text(nodes, glyphs),
                "nodes": nodes,
            }
        )
    return formulas


def _helper(
    planner, inv, module, planned_call: PlannedCall, owner_id: str, stack, cache, at: ast.AST
) -> Json:
    loaded = planner.capture.load(planned_call.target_path, span(module.id, at))
    function_name = planned_call.function
    key = (loaded.id, function_name)
    cached = cache.get(key)
    if cached is not None:
        return cached
    if key in stack:
        planner.error(
            inv, at, "UNSUPPORTED_METHOD_CONTENT", "Method dependencies must not cycle"
        )
    if function_name not in loaded.functions:
        planner.error(
            inv, at, "MISSING_FUNCTION", f"Missing calculation {function_name}"
        )
    _reject_deferred_content(planner, inv, loaded, function_name, at)
    definition = planner.definitions.get(loaded.path, function_name)
    plan = planner.ensure_plan(inv, loaded, function_name)
    helper_id = identity("method", owner_id, f"{loaded.id}::{function_name}")
    stack.add(key)
    quantities = _quantities(planner, inv, loaded, definition, plan, at)
    (
        content, nested, helper_checks, helper_applicability, helper_booleans
    ) = _method_content(
        planner,
        inv,
        loaded,
        definition,
        plan,
        quantities,
        helper_id,
        at,
        stack,
        cache,
    )
    record = {
        "id": helper_id,
        "moduleId": loaded.id,
        "function": function_name,
        "sourceHash": plan.source_hash,
        "revision": _method_revision(plan.revision, content, nested),
        "parameterNames": list(definition.parameters),
        "outputNames": list(definition.outputs),
        "quantities": quantities,
        "metadata": _section_metadata(loaded, definition.function),
        "content": content,
        "helpers": nested,
    }
    if helper_booleans:
        record["booleans"] = helper_booleans
    if helper_checks:
        record["checks"] = helper_checks
    if helper_applicability:
        record["applicability"] = helper_applicability
    cache[key] = record
    stack.remove(key)
    return record


def _content_variables(content: list[Json]) -> set[str]:
    found: set[str] = set()
    for item in content:
        if item["kind"] == "quantity":
            found.add(item["variableName"])
        elif item["kind"] == "section":
            found.update(_content_variables(item["content"]))
    return found


def _declared_assignment(steps, variable: str) -> ast.AnnAssign | None:
    for step in steps:
        node = step.node
        if (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.target, ast.Name)
            and node.target.id == variable
        ):
            return node
        found = _declared_assignment(step.child_steps or [], variable)
        if found is not None:
            return found
    return None


def _place_table(planner, inv, call: ast.Call, section: Json, ids: set[str]) -> None:
    found = _keywords(planner, inv, call)
    _require(
        planner,
        inv,
        found,
        {
            "id",
            "method",
            "title",
            "cases",
            "inputs",
            "outputs",
            "booleans",
            "cases_axis",
            "column_cap",
        },
        {"id", "method", "title", "cases"},
    )
    local_id = _text(planner, inv, found["id"])
    title = _text(planner, inv, found["title"])
    table_id = identity("table", inv.id, local_id)
    if table_id in ids:
        planner.error(
            inv, call, "DUPLICATE_IDENTITY", "Duplicate method or table identity"
        )
    method = planner.method_index.get((inv.id, _text(planner, inv, found["method"])))
    if method is None:
        planner.error(
            inv,
            found["method"],
            "UNKNOWN_METHOD",
            "Table method must be an earlier declaration",
        )
    axis = "columns"
    if "cases_axis" in found:
        axis = _text(planner, inv, found["cases_axis"])
        if axis not in {"columns", "rows"}:
            planner.error(
                inv,
                found["cases_axis"],
                "INVALID_METHOD",
                "cases_axis must be columns or rows",
            )
    inputs = (
        _names(planner, inv, found["inputs"], method["parameterNames"])
        if "inputs" in found
        else list(method["parameterNames"])
    )
    outputs = (
        _names(planner, inv, found["outputs"], method["outputNames"])
        if "outputs" in found
        else list(method["outputNames"])
    )
    known_booleans = [item["id"] for item in method.get("booleans", [])]
    booleans = (
        _names(planner, inv, found["booleans"], known_booleans)
        if "booleans" in found else known_booleans
    )
    cases, cells = _cases(planner, inv, found["cases"].value, method, inputs, outputs)
    record = {
        "id": table_id,
        "localId": local_id,
        "invocationId": inv.id,
        "title": title,
        "methodId": method["id"],
        "casesAxis": axis,
        "inputs": inputs,
        "outputs": outputs,
        "cases": cases,
        "cells": cells,
        "location": span(inv.module.id, call),
    }
    if method.get("booleans"):
        record["booleans"] = booleans
    if "column_cap" in found:
        record["columnCap"] = _column_cap(planner, inv, found["column_cap"])
    ids.add(table_id)
    planner.tables.append(record)
    section["items"].append(
        {
            "kind": "table",
            "id": table_id,
            "metadata": planner.metadata(inv, local_id, call),
        }
    )


def _column_cap(planner, inv, keyword: ast.keyword) -> int:
    value = keyword.value
    if (
        not isinstance(value, ast.Constant)
        or isinstance(value.value, bool)
        or not isinstance(value.value, int)
        or value.value < 1
    ):
        planner.error(
            inv, keyword, "INVALID_METHOD", "column_cap must be a positive integer"
        )
    return value.value


def _names(planner, inv, keyword: ast.keyword, known: list[str]) -> list[str]:
    node = keyword.value
    if not isinstance(node, ast.Tuple):
        planner.error(
            inv, keyword, "INVALID_METHOD", f"{keyword.arg} must be a literal tuple"
        )
    names: list[str] = []
    for item in node.elts:
        if (
            not isinstance(item, ast.Constant)
            or not isinstance(item.value, str)
            or not item.value
        ):
            planner.error(
                inv,
                item,
                "UNKNOWN_QUANTITY",
                "Quantity selections must be nonempty literal names",
            )
        if item.value in names:
            planner.error(
                inv, item, "DUPLICATE_QUANTITY", f"Duplicate quantity {item.value!r}"
            )
        if item.value not in known:
            planner.error(
                inv, item, "UNKNOWN_QUANTITY", f"Unknown quantity {item.value!r}"
            )
        names.append(item.value)
    return names


def _cases(
    planner, inv, node: ast.AST, method: Json, inputs: list[str], outputs: list[str]
) -> tuple[list[Json], list[Json]]:
    if not isinstance(node, ast.Dict):
        planner.error(
            inv,
            node,
            "AMBIGUOUS_CASE_REFERENCE",
            "Cases must be a literal heading mapping",
        )
    cases: list[Json] = []
    cells: list[Json] = []
    headings: set[str] = set()
    for key, value in zip(node.keys, node.values):
        if (
            not isinstance(key, ast.Constant)
            or not isinstance(key.value, str)
            or not key.value
        ):
            planner.error(
                inv,
                key or node,
                "INVALID_METHOD",
                "Case headings must be nonempty literal strings",
            )
        if key.value in headings:
            planner.error(
                inv,
                key,
                "DUPLICATE_CASE_HEADING",
                f"Duplicate case heading {key.value!r}",
            )
        headings.add(key.value)
        if not isinstance(value, ast.Name) or value.id not in inv.calls:
            planner.error(
                inv,
                value,
                "AMBIGUOUS_CASE_REFERENCE",
                "Case values must be direct earlier child invocations",
            )
        child = inv.calls[value.id]
        if child.id in planner.grouped_invocations or _overlaps(
            planner.grouped_invocations, child.id
        ):
            planner.error(
                inv,
                value,
                "OVERLAPPING_TABLE",
                "A grouped invocation has one table owner",
            )
        if any(
            record["invocationId"] == child.id
            or record["invocationId"].startswith(child.id + "/")
            for record in [*planner.methods, *planner.tables]
        ):
            planner.error(
                inv,
                value,
                "OVERLAPPING_TABLE",
                "A grouped invocation has one table owner",
            )
        if (
            child.module.id != method["moduleId"]
            or child.function.name != method["function"]
            or hashlib.sha256(child.module.data).hexdigest() != method["sourceHash"]
        ):
            planner.error(
                inv,
                value,
                "CASE_SOURCE_MISMATCH",
                "Cases must share the method source revision",
            )
        cases.append(
            {
                "heading": key.value,
                "invocationId": child.id,
                "sectionId": child.section["id"],
            }
        )
        for role, names in (("input", inputs), ("output", outputs)):
            for name in names:
                symbol = (
                    child.parameter_symbols[name]
                    if role == "input"
                    else child.outputs[name]
                )
                quantity = next(
                    item
                    for item in method["quantities"]
                    if item["role"] == role and item["selectionName"] == name
                )
                if symbol.cso["unit"] != quantity["unit"]:
                    planner.error(
                        inv,
                        value,
                        "EXACT_UNIT_CONFLICT",
                        f"Quantity {name!r} units differ from the method declaration",
                    )
                cells.append(
                    {
                        "caseInvocationId": child.id,
                        "heading": key.value,
                        "quantity": name,
                        "role": role,
                        "symbolId": symbol.cso["id"],
                        "unit": symbol.cso["unit"],
                    }
                )
        planner.grouped_invocations.add(child.id)
    return cases, cells


def _overlaps(owned: set[str], invocation_id: str) -> bool:
    return any(
        other == invocation_id
        or other.startswith(invocation_id + "/")
        or invocation_id.startswith(other + "/")
        for other in owned
    )


_CONDITION_HELPER_NAMES = frozenset({"boolean", "check", "applicable"})

_COMPARISON_DECLARATIONS = {
    "boolean": (
        "BOOLEAN_REQUIRES_TABLE",
        "Boolean report values require a grouped comparison case or its helpers; add this invocation to a table",
    ),
}


def _invocation_glyphs(invocation) -> dict[str, str]:
    glyphs = {
        name: symbol.cso["glyph"]
        for name, symbol in invocation.parameter_symbols.items()
    }
    for name, (decl, _) in invocation.module.constants.items():
        glyphs[name] = decl.annotation.metadata["glyph"]
    for name, symbol in invocation.constant_symbols.items():
        glyphs[name] = symbol.cso["glyph"]
    for name, symbol in invocation.symbols.items():
        glyphs[name] = symbol.cso["glyph"]
    return glyphs


def _condition_declarations(inv, steps, section_id: str):
    for step in steps:
        node = step.node
        if isinstance(node, ast.With) and is_document_section_with(node):
            config = kwargs(
                node.items[0].context_expr,
                inv.module.id,
                {"id", "title", "metadata"},
                {"id", "title"},
            )
            child_section_id = identity("section", inv.id, config["id"])
            yield from _condition_declarations(
                inv, step.child_steps or [], child_section_id
            )
            continue
        if (
            isinstance(node, ast.Expr)
            and isinstance(node.value, ast.Call)
            and (name := authoring_name(node.value.func))
            in _CONDITION_HELPER_NAMES
        ):
            yield name, node.value, section_id
        yield from _condition_declarations(inv, step.child_steps or [], section_id)


def _method_targets(planner) -> set[tuple[str, str]]:
    targets: set[tuple[str, str]] = set()

    def collect(plan: Json) -> None:
        targets.add((plan["moduleId"], plan["function"]))
        for helper in plan.get("helpers") or []:
            collect(helper)

    for method in planner.methods:
        collect(method)
    return targets


def validate_comparison_placements(planner) -> None:
    """Reject table-scoped declarations outside grouped comparison cases."""
    for invocation in planner.invocations:
        if invocation.external is not None:
            continue
        in_table = any(
            invocation.id == case_id or invocation.id.startswith(case_id + "/")
            for case_id in planner.grouped_invocations
        )
        if in_table:
            continue
        for name, declaration, _ in _condition_declarations(
            invocation, invocation.source_plan.steps, invocation.section["id"]
        ):
            if name == "boolean":
                code, message = _COMPARISON_DECLARATIONS[name]
                planner.error(invocation, declaration, code, message)


def plan_standalone_conditions(planner) -> None:
    """Attach standalone check() and applicable() declarations to uncovered invocations."""
    method_targets = _method_targets(planner)
    for invocation in planner.invocations:
        if invocation.external is not None:
            continue
        if (invocation.module.id, invocation.function.name) in method_targets:
            continue
        definition = planner.definitions.get(
            invocation.module.path, invocation.function.name
        )
        glyphs = _invocation_glyphs(invocation)
        names = (
            set(invocation.parameter_symbols)
            | set(invocation.symbols)
            | set(invocation.module.constants)
        )
        standalone_checks: list[Json] = []
        standalone_applicability: list[Json] = []
        for name, declaration, section_id in _condition_declarations(
            invocation, invocation.source_plan.steps, invocation.section["id"]
        ):
            if name not in {"check", "applicable"}:
                continue
            try:
                declared = _check_declaration(
                    planner,
                    invocation,
                    invocation.module,
                    definition,
                    glyphs,
                    declaration,
                    names,
                    standalone_checks if name == "check" else standalone_applicability,
                )
                for node in declared["nodes"]:
                    if node.get("mode") == "SYMBOL":
                        planner.resolve_ref(
                            invocation, node["ref"], node["location"]
                        )
            except SourceError as error:
                if "callChain" not in error.diagnostic:
                    call_chain = planner._call_chain(invocation)
                    if call_chain:
                        error.diagnostic["callChain"] = call_chain
                raise
            declared["sectionId"] = section_id
            if name == "check":
                standalone_checks.append(declared)
            else:
                standalone_applicability.append(declared)
        if standalone_checks:
            invocation.record["checks"] = standalone_checks
        if standalone_applicability:
            invocation.record["applicability"] = standalone_applicability


def refresh_standalone_predicate_texts(planner) -> None:
    """Update standalone check/applicability predicateText after glyph qualification."""
    for invocation in planner.invocations:
        if "checks" not in invocation.record and "applicability" not in invocation.record:
            continue
        glyphs = _invocation_glyphs(invocation)
        for field in ("checks", "applicability"):
            for condition in invocation.record.get(field) or []:
                condition["predicateText"] = _formula_text(condition["nodes"], glyphs)


def _boolean_declaration(
    planner, inv, module, definition, glyphs, call, booleans
) -> Json:
    found = _keywords(planner, inv, call)
    required = {"id", "description", "predicate"}
    _require(planner, inv, found, required, required)
    local_id = _text(planner, inv, found["id"])
    if any(item["id"] == local_id for item in booleans):
        planner.error(
            inv, found["id"], "DUPLICATE_IDENTITY", "Duplicate Boolean identity"
        )
    predicate = found["predicate"].value
    if isinstance(predicate, ast.Constant) and type(predicate.value) is bool:
        expression = {"kind": "literal", "value": predicate.value}
        predicate_text = str(predicate.value)
    else:
        nodes = lower_expression(
            module,
            definition.function,
            set(definition.parameters),
            predicate,
            given=False,
            condition=True,
        )
        expression = {"kind": "predicate", "nodes": nodes}
        predicate_text = _formula_text(nodes, glyphs)
    return {
        "id": local_id,
        "description": _text(planner, inv, found["description"]),
        "predicateText": predicate_text,
        "expression": expression,
    }


def collect_boolean_outcomes(planner) -> list[Json]:
    return _collect_condition_outcomes(planner, "booleans", "booleanId")


def _check_declaration(
    planner,
    inv,
    module,
    definition,
    glyphs,
    call: ast.Call,
    names: set[str],
    checks: list[Json],
) -> Json:
    found = _keywords(planner, inv, call)
    _require(
        planner,
        inv,
        found,
        {"id", "targets", "explanation", "predicate"},
        {"id", "targets", "explanation", "predicate"},
    )
    local_id = _text(planner, inv, found["id"])
    if any(item["id"] == local_id for item in checks):
        planner.error(
            inv, found["id"], "DUPLICATE_IDENTITY", "Duplicate check identity"
        )
    targets = _string_tuple(planner, inv, found["targets"])
    unknown = [name for name in targets if name not in names]
    if unknown or len(targets) != len(set(targets)):
        planner.error(
            inv,
            found["targets"],
            "UNKNOWN_QUANTITY",
            "Check targets must name known quantities",
        )
    explanation = _text(planner, inv, found["explanation"])
    nodes = lower_expression(
        module,
        definition.function,
        set(definition.parameters),
        found["predicate"].value,
        given=False,
        condition=True,
    )
    return {
        "id": local_id,
        "targets": targets,
        "explanation": explanation,
        "predicateText": _formula_text(nodes, glyphs),
        "nodes": nodes,
    }


def _string_tuple(planner, inv, keyword: ast.keyword) -> list[str]:
    value = keyword.value
    if not isinstance(value, ast.Tuple) or not value.elts:
        planner.error(
            inv,
            keyword,
            "INVALID_METHOD",
            "targets must be a nonempty tuple of quantity names",
        )
    names: list[str] = []
    for item in value.elts:
        if (
            not isinstance(item, ast.Constant)
            or not isinstance(item.value, str)
            or not item.value
        ):
            planner.error(
                inv,
                item,
                "INVALID_METHOD",
                "targets must be a nonempty tuple of quantity names",
            )
        names.append(item.value)
    return names


def collect_applicability_outcomes(planner) -> list[Json]:
    return _collect_condition_outcomes(planner, "applicability", "applicabilityId")


def collect_check_outcomes(planner) -> list[Json]:
    return _collect_condition_outcomes(planner, "checks", "checkId")


def _collect_condition_outcomes(planner, field: str, identity_field: str) -> list[Json]:
    """Record declared predicates using the single captured execution."""
    outcomes: list[Json] = []

    def walk(plan: Json) -> None:
        for condition in plan.get(field) or []:
            for invocation in planner.invocations:
                if (
                    invocation.function.name != plan["function"]
                    or invocation.module.id != plan["moduleId"]
                ):
                    continue
                expression = condition.get("expression")
                if expression is not None and expression["kind"] == "literal":
                    value, used = expression["value"], set()
                else:
                    value, used = _check_value(
                        expression["nodes"] if expression else condition["nodes"], _predicate_values(invocation)
                    )
                outcomes.append(
                    {
                        "methodId": plan["id"],
                        "invocationId": invocation.id,
                        identity_field: condition["id"],
                        "value": value,
                        "usedKeys": sorted(used),
                    }
                )
        for helper in plan.get("helpers") or []:
            walk(helper)

    for method in planner.methods:
        walk(method)
    if field in {"checks", "applicability"}:
        for invocation in planner.invocations:
            for condition in invocation.record.get(field) or []:
                value, used = _check_value(
                    condition["nodes"], _predicate_values(invocation)
                )
                outcomes.append(
                    {
                        "invocationId": invocation.id,
                        identity_field: condition["id"],
                        "value": value,
                        "usedKeys": sorted(used),
                    }
                )
    return outcomes


def _predicate_values(invocation) -> dict[str, int | float]:
    values: dict[str, int | float] = {}
    for name, symbol in (
        *invocation.parameter_symbols.items(),
        *invocation.constant_symbols.items(),
        *invocation.symbols.items(),
    ):
        result = symbol.cso["valueTree"].get("result")
        if isinstance(result, dict) and isinstance(result.get("value"), (int, float)):
            values[name] = result["value"]
    for binding, child in invocation.calls.items():
        for name, symbol in child.outputs.items():
            result = symbol.cso["valueTree"].get("result")
            if isinstance(result, dict) and isinstance(result.get("value"), (int, float)):
                values[compact([binding, name])] = result["value"]
    return values


def _compare(function_id: str, left: int | float, right: int | float) -> bool:
    if function_id == "fg.lt":
        return left < right
    if function_id == "fg.le":
        return left <= right
    if function_id == "fg.gt":
        return left > right
    if function_id == "fg.ge":
        return left >= right
    if function_id == "fg.eq":
        return left == right
    return left != right


@dataclass(frozen=True, slots=True)
class _EvalPolicy:
    error_code: str
    invalid_predicate_message: str
    missing_operand_message: str
    unsupported_operand_message: str
    bound_nodes: bool

    def location_of(self, node: Json) -> Json | None:
        if self.bound_nodes:
            return node.get("metadata", {}).get("location")
        return node.get("location")

    def symbol_key(self, node: Json) -> str | None:
        if self.bound_nodes:
            symbol = node.get("symbol")
            return symbol.get("id") if isinstance(symbol, dict) else None
        ref = node.get("ref") or {}
        if ref.get("kind") == "output":
            return compact([ref.get("call"), ref.get("output")])
        return ref.get("name")


_CHECK_EVAL_POLICY = _EvalPolicy(
    error_code="INVALID_CHECK",
    invalid_predicate_message="Check evidence requires numeric comparisons",
    missing_operand_message="Check evidence is missing a captured operand",
    unsupported_operand_message="Check evidence uses an unsupported operand",
    bound_nodes=False,
)

_BRANCH_EVAL_POLICY = _EvalPolicy(
    error_code="INVALID_CONDITIONAL",
    invalid_predicate_message="A conditional test requires numeric comparisons",
    missing_operand_message="Conditional evidence is missing a captured operand",
    unsupported_operand_message="Conditional evidence uses an unsupported operand",
    bound_nodes=True,
)


class _ValueTreeEvaluator:
    """Single ValueTree predicate/numeric interpreter shared by checks and branch evidence."""

    def __init__(
        self,
        nodes: Mapping[str, Json],
        values: Mapping[str, int | float],
        policy: _EvalPolicy,
        used: set[str] | None = None,
    ) -> None:
        self.nodes = nodes
        self.values = values
        self.policy = policy
        self.used: set[str] = set() if used is None else used

    def evaluate_predicate(self, key: str) -> bool:
        node = self.nodes[key]
        self.used.add(key)
        location = self.policy.location_of(node)
        if node.get("mode") != "FUNCTION":
            raise SourceError(
                self.policy.error_code,
                self.policy.invalid_predicate_message,
                location=location,
            )
        function_id = node["funcSpec"]["id"]
        arguments = [argument["key"] for argument in node["funcArgs"]]
        if function_id == "fg.and":
            for argument in arguments:
                if not self.evaluate_predicate(argument):
                    return False
            return True
        if function_id == "fg.or":
            for argument in arguments:
                if self.evaluate_predicate(argument):
                    return True
            return False
        if function_id == "fg.not":
            if len(arguments) != 1:
                raise SourceError(
                    self.policy.error_code,
                    self.policy.invalid_predicate_message,
                    location=location,
                )
            return not self.evaluate_predicate(arguments[0])
        if function_id == "fg.xor":
            if len(arguments) != 2:
                raise SourceError(
                    self.policy.error_code,
                    self.policy.invalid_predicate_message,
                    location=location,
                )
            left = self.evaluate_predicate(arguments[0])
            right = self.evaluate_predicate(arguments[1])
            return left != right
        if function_id not in _COMPARISONS or len(arguments) != 2:
            raise SourceError(
                self.policy.error_code,
                self.policy.invalid_predicate_message,
                location=location,
            )
        return _compare(
            function_id,
            self.evaluate_number(arguments[0]),
            self.evaluate_number(arguments[1]),
        )

    def evaluate_number(self, key: str) -> int | float:
        node = self.nodes[key]
        self.used.add(key)
        location = self.policy.location_of(node)
        mode = node["mode"]
        if mode == "LITERAL":
            return _checked_number(node["literal"]["value"], location, "execution")
        if mode == "SYMBOL":
            symbol_key = self.policy.symbol_key(node)
            if symbol_key is None or symbol_key not in self.values:
                raise SourceError(
                    self.policy.error_code,
                    self.policy.missing_operand_message,
                    location=location,
                )
            return _checked_number(self.values[symbol_key], location, "execution")
        if mode != "FUNCTION":
            raise SourceError(
                self.policy.error_code,
                self.policy.unsupported_operand_message,
                location=location,
            )
        return self._evaluate_function(
            node["funcSpec"]["id"],
            [argument["key"] for argument in node["funcArgs"]],
            location,
        )

    def _evaluate_function(
        self, function_id: str, arguments: list[str], location: Json | None
    ) -> int | float:
        if function_id == "fg.cnd" and len(arguments) == 3:
            return self.evaluate_number(
                arguments[1] if self.evaluate_predicate(arguments[0]) else arguments[2]
            )
        if function_id == "fg.pi" and not arguments:
            return math.pi
        if function_id == "fg.uminus" and len(arguments) == 1:
            result: object = -self.evaluate_number(arguments[0])
        elif function_id in _NUMERIC_CALLS:
            result = _NUMERIC_CALLS[function_id](
                *(self.evaluate_number(argument) for argument in arguments)
            )
        elif function_id in _OPERATORS and len(arguments) == 2:
            left = self.evaluate_number(arguments[0])
            right = self.evaluate_number(arguments[1])
            if function_id == "fg.add":
                result = left + right
            elif function_id == "fg.subtract":
                result = left - right
            elif function_id == "fg.multiply":
                result = left * right
            elif function_id == "fg.divide":
                result = left / right
            else:
                result = left**right
        else:
            raise SourceError(
                self.policy.error_code,
                self.policy.unsupported_operand_message,
                location=location,
            )
        return _checked_number(result, location, "execution")


def _check_value(
    nodes: list[Json], values: dict[str, int | float]
) -> tuple[bool, set[str]]:
    evaluator = _ValueTreeEvaluator(
        {node["key"]: node for node in nodes}, values, _CHECK_EVAL_POLICY
    )
    return evaluator.evaluate_predicate(nodes[0]["key"]), evaluator.used


def collect_branch_outcomes(planner) -> list[Json]:
    """Record predicate results from the single captured execution."""
    invocations = {invocation.id: invocation for invocation in planner.invocations}
    values = _symbol_values(planner)
    outcomes: list[Json] = []

    def calls(content):
        for item in content:
            if item["kind"] == "call":
                yield item
            elif item["kind"] == "section":
                yield from calls(item["content"])

    def helpers(plan):
        yield plan
        for helper in plan["helpers"]:
            yield from helpers(helper)

    def visit(plan, child, plans):
        glyphs = {
            quantity["variableName"]: quantity["glyph"]
            for quantity in plan["quantities"]
        }
        for quantity in plan["quantities"]:
            glyphs.setdefault(quantity["selectionName"], quantity["glyph"])
        for quantity in plan["quantities"]:
            if quantity["role"] == "input":
                continue
            symbol = child.symbols.get(quantity["variableName"])
            if symbol is None:
                continue
            nodes = {node["key"]: node for node in symbol.cso["valueTree"]["nodes"]}
            _visit_formula(
                child,
                quantity,
                glyphs,
                nodes,
                values,
                symbol.cso["valueTree"]["rootKey"],
                outcomes,
            )
        for call in calls(plan["content"]):
            visit(plans[call["helperId"]], child.calls[call["binding"]], plans)

    for table in planner.tables:
        method = next(
            item for item in planner.methods if item["id"] == table["methodId"]
        )
        plans = {plan["id"]: plan for plan in helpers(method)}
        for case in table["cases"]:
            visit(method, invocations[case["invocationId"]], plans)
    return outcomes


def _symbol_values(planner) -> dict[str, int | float]:
    values: dict[str, int | float] = {}
    for invocation in planner.invocations:
        symbols = [
            *invocation.symbols.values(),
            *invocation.parameter_symbols.values(),
        ]
        for symbol in symbols:
            result = symbol.cso["valueTree"].get("result")
            if isinstance(result, dict) and "value" in result:
                values[symbol.cso["id"]] = result["value"]
    return values


def _visit_formula(
    invocation, quantity, glyphs, nodes, values, key: str, outcomes: list[Json]
) -> None:
    node = nodes[key]
    if node.get("mode") != "FUNCTION":
        return
    function_id = node.get("funcSpec", {}).get("id")
    arguments = [argument["key"] for argument in node.get("funcArgs") or []]
    if function_id == "fg.cnd":
        _record_conditional(invocation, quantity, glyphs, nodes, values, key, outcomes)
        return
    for argument in arguments:
        _visit_formula(invocation, quantity, glyphs, nodes, values, argument, outcomes)


def _record_conditional(
    invocation, quantity, glyphs, nodes, values, key: str, outcomes: list[Json]
) -> set[str]:
    node = nodes[key]
    arguments = [argument["key"] for argument in node["funcArgs"]]
    evaluator = _ValueTreeEvaluator(nodes, values, _BRANCH_EVAL_POLICY)
    selected = evaluator.evaluate_predicate(arguments[0])
    used = evaluator.used
    chosen = arguments[1] if selected else arguments[2]
    used.update(
        _evaluated_keys(invocation, quantity, glyphs, nodes, values, chosen, outcomes)
    )
    used.add(key)
    outcomes.append(
        {
            "invocationId": invocation.id,
            "symbolId": invocation.symbols[quantity["variableName"]].cso["id"],
            "nodeKey": key,
            "value": selected,
            "usedKeys": sorted(used),
            "label": _formula_text(quantity["nodes"], glyphs, chosen),
        }
    )
    return used


def _evaluated_keys(
    invocation, quantity, glyphs, nodes, values, key: str, outcomes: list[Json]
) -> set[str]:
    node = nodes[key]
    if (
        node.get("mode") == "FUNCTION"
        and node.get("funcSpec", {}).get("id") == "fg.cnd"
    ):
        return _record_conditional(
            invocation, quantity, glyphs, nodes, values, key, outcomes
        )
    used = {key}
    for argument in node.get("funcArgs") or []:
        used.update(
            _evaluated_keys(
                invocation, quantity, glyphs, nodes, values, argument["key"], outcomes
            )
        )
    return used
