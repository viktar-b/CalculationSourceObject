"""Lower a calculation's formulas and content before any case supplies values."""

from __future__ import annotations

import ast
import copy
import hashlib
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import NoReturn

from .annotations import symbol_annotation
from .definitions import Definition, Definitions
from .function_calls import BUILTIN_FUNCTION_NAMES, CALLS
from .notation import (
    NotationExpression,
    NotationFraction,
    NotationGroup,
    NotationIdentifier,
    NotationNode,
    NotationNumber,
    NotationOperator,
    NotationOverbar,
    NotationSubscript,
    NotationSuperscript,
    NotationText,
    parse_notation,
)
from .source import (
    Capture,
    CapturedModule,
    Json,
    SourceError,
    authoring_name,
    compact,
    literal,
    number,
    numeric_kind,
    numeric_literal,
    span,
)

OPS = {
    ast.Add: "fg.add",
    ast.Sub: "fg.subtract",
    ast.Mult: "fg.multiply",
    ast.Div: "fg.divide",
    ast.Pow: "fg.pow",
}

COMPARISONS = {
    ast.Lt: "fg.lt",
    ast.LtE: "fg.le",
    ast.Gt: "fg.gt",
    ast.GtE: "fg.ge",
    ast.Eq: "fg.eq",
    ast.NotEq: "fg.ne",
}


@dataclass
class PlanStep:
    node: ast.stmt
    child_steps: list[PlanStep] | None = None


@dataclass
class SourcePlan:
    function: str
    module_id: str
    source_hash: str
    fingerprint: str
    revision: str
    steps: list[PlanStep]
    expressions: dict[int, list[Json]]
    quantities: list[Json]
    calls: list[Json]
    content: list[Json] = field(default_factory=list)

    def public(self) -> Json:
        return {
            "function": self.function,
            "moduleId": self.module_id,
            "sourceHash": self.source_hash,
            "interfaceFingerprint": self.fingerprint,
            "revision": self.revision,
            "quantities": self.quantities,
            "calls": self.calls,
            "content": self.content,
        }


def symbolic_plan(
    source: Path, function: str, *, root: Path | None = None
) -> Json:
    """Return one symbolic plan. Parsing source does not execute it."""
    try:
        if not function.isidentifier():
            raise SourceError(
                "INVALID_USAGE", "Function must be an identifier", stage="usage"
            )
        capture = Capture(source, root=root)
        module = capture.load(capture.entry)
        plan = compile_source_plan(Definitions(capture), module, function)
        return {"ok": True, "plan": plan.public(), "diagnostics": []}
    except (SourceError, OSError, ValueError, UnicodeError, RuntimeError) as error:
        diagnostic = (
            error.diagnostic
            if isinstance(error, SourceError)
            else {
                "code": "SOURCE_READ_FAILED",
                "message": str(error),
                "stage": "source",
            }
        )
        return {"ok": False, "diagnostics": [diagnostic]}


def compile_source_plan(
    definitions: Definitions,
    module: CapturedModule,
    function: str,
) -> SourcePlan:
    definition = definitions.get(module.path, function)
    parameter_names = set(definition.parameters)
    expressions: dict[int, list[Json]] = {}

    def register(expr: ast.expr, *, given: bool) -> None:
        expressions[id(expr)] = lower_expression(
            module, definition.function, parameter_names, expr, given=given
        )

    steps = _statements(module, definition.function.body, False, register)
    preconditions_open = True
    for step in steps:
        node = step.node
        if isinstance(node, ast.Assert):
            if not preconditions_open:
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Input assertions must precede calculation content",
                    location=span(module.id, node),
                )
            if (
                not isinstance(node.msg, ast.Constant)
                or not isinstance(node.msg.value, str)
                or not node.msg.value.strip()
            ):
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Input assertions require a nonempty literal message",
                    location=span(module.id, node),
                )
            nodes = lower_expression(
                module,
                definition.function,
                parameter_names,
                node.test,
                given=False,
                condition=True,
            )
            if any(
                isinstance(part, ast.Name) and part.id not in parameter_names
                for part in ast.walk(node.test)
            ):
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Input assertions may reference only parameters",
                    location=span(module.id, node),
                )
            expressions[id(node.test)] = nodes
        else:
            preconditions_open = False
    for output in definition.outputs.values():
        register(output.selection, given=False)
    quantities: list[Json] = []
    calls: list[Json] = []
    content: list[Json] = []
    labels = parameter_symbol_labels(definition)
    _collect(module, steps, expressions, quantities, calls, content, labels)
    for call in calls:
        if call.get("kind") != "external":
            continue
        declaration_module = definitions.capture.load(module.path.parent / call["path"])
        declaration = declaration_module.externals[call["function"]]
        adapter = definitions.capture.modules[declaration.path]
        call["declarationFingerprint"] = declaration.fingerprint
        call["declarationSourceHash"] = hashlib.sha256(
            declaration_module.data
        ).hexdigest()
        call["adapterSourceHash"] = hashlib.sha256(adapter.data).hexdigest()
    payload = {"quantities": quantities, "calls": calls, "content": content}
    return SourcePlan(
        function=function,
        module_id=module.id,
        source_hash=hashlib.sha256(module.data).hexdigest(),
        fingerprint=definition.fingerprint,
        revision=hashlib.sha256(compact(payload).encode()).hexdigest(),
        steps=steps,
        expressions=expressions,
        quantities=quantities,
        calls=calls,
        content=content,
    )


def _statements(
    module: CapturedModule,
    statements: list[ast.stmt],
    grouped: bool,
    register,
) -> list[PlanStep]:
    steps: list[PlanStep] = []
    for index, original in enumerate(statements):
        if (
            not grouped
            and index == 0
            and isinstance(original, ast.Expr)
            and isinstance(original.value, ast.Constant)
            and isinstance(original.value.value, str)
        ):
            continue
        node = _prepare_statement(module, original)
        if grouped and isinstance(node, ast.Assert):
            raise SourceError(
                "UNSUPPORTED_SYNTAX",
                "Input assertions must precede calculation content",
                location=span(module.id, node),
            )
        child_steps = None
        if isinstance(node, ast.With):
            child_steps = _statements(module, node.body, True, register)
        if isinstance(node, ast.AnnAssign):
            if node.value is None:
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Annotated symbols require an assigned value",
                    location=span(module.id, node),
                )
            register(node.value, given=True)
        steps.append(PlanStep(node, child_steps))
    return steps


def _prepare_statement(module: CapturedModule, node: ast.stmt) -> ast.stmt:
    if not (
        isinstance(node, ast.Assign)
        and isinstance(node.value, ast.Call)
        and authoring_name(node.value.func) in module.handles
    ):
        return node
    if node.value.args or any(keyword.arg is None for keyword in node.value.keywords):
        raise SourceError(
            "INVALID_CALL_INPUTS",
            "Calculation handles use explicit named arguments",
            location=span(module.id, node),
        )
    original = node.value
    handle = module.handles[authoring_name(original.func)]
    rewritten = copy.deepcopy(node)
    rewritten.value = ast.copy_location(
        ast.Call(
            func=ast.Name(
                id=(
                    "external_call"
                    if handle.get("kind") == "external"
                    else "calculation_call"
                ),
                ctx=ast.Load(),
            ),
            args=[
                ast.copy_location(
                    ast.Constant(os.path.relpath(handle["path"], module.path.parent)),
                    original,
                )
            ],
            keywords=[
                ast.keyword(
                    arg="function",
                    value=ast.copy_location(
                        ast.Constant(handle["function"]),
                        original,
                    ),
                ),
                ast.keyword(
                    arg="inputs",
                    value=ast.copy_location(
                        ast.Dict(
                            keys=[
                                ast.copy_location(
                                    ast.Constant(keyword.arg), keyword.value
                                )
                                for keyword in original.keywords
                            ],
                            values=[keyword.value for keyword in original.keywords],
                        ),
                        original,
                    ),
                ),
            ],
        ),
        original,
    )
    return rewritten


def _collect(
    module: CapturedModule,
    steps: list[PlanStep],
    expressions: dict[int, list[Json]],
    quantities: list[Json],
    calls: list[Json],
    content: list[Json],
    labels: Mapping[str, str],
) -> None:
    for step in steps:
        node = step.node
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            if node.value is None:
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    "Annotated symbols require an assigned value",
                    location=span(module.id, node),
                )
            declared = symbol_annotation(node, module.id, module.aliases)
            spec = declared.metadata
            assert spec is not None
            if spec.get("conditional") == "table" and not isinstance(
                node.value, ast.IfExp
            ):
                raise SourceError(
                    "INVALID_METADATA",
                    'conditional="table" requires a conditional (if/else) expression',
                    location=span(module.id, node),
                )
            name = node.target.id
            quantities.append(
                {
                    "variableName": name,
                    "localId": spec.get("id", name),
                    "kind": _quantity_kind(node.value),
                    "nodes": _project(expressions[id(node.value)]),
                }
            )
        else:
            if isinstance(node, ast.Assert):
                content.append(
                    {
                        "kind": "text",
                        "content": input_precondition_text(node, labels),
                    }
                )
            described = _describe_call(node)
            if described is not None:
                calls.append(described)
            elif (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func) in {"text", "figure"}
            ):
                content.append({"kind": authoring_name(node.value.func)})
        if step.child_steps:
            _collect(
                module, step.child_steps, expressions, quantities, calls, content, labels
            )


def _describe_call(node: ast.stmt) -> Json | None:
    if not (
        isinstance(node, ast.Assign)
        and len(node.targets) == 1
        and isinstance(node.targets[0], ast.Name)
        and isinstance(node.value, ast.Call)
        and authoring_name(node.value.func) in {"calculation_call", "external_call"}
        and len(node.value.args) == 1
        and isinstance(node.value.args[0], ast.Constant)
        and isinstance(node.value.args[0].value, str)
    ):
        return None
    keywords = {keyword.arg: keyword.value for keyword in node.value.keywords}
    function = keywords.get("function")
    inputs = keywords.get("inputs")
    if not (
        isinstance(function, ast.Constant)
        and isinstance(function.value, str)
        and isinstance(inputs, ast.Dict)
    ):
        return None
    names = [
        key.value
        for key in inputs.keys
        if isinstance(key, ast.Constant) and isinstance(key.value, str)
    ]
    return {
        **(
            {"kind": "external"}
            if authoring_name(node.value.func) == "external_call"
            else {}
        ),
        "binding": node.targets[0].id,
        "path": node.value.args[0].value,
        "function": function.value,
        "inputNames": names,
    }


def _quantity_kind(expr: ast.expr | None) -> str:
    if isinstance(expr, ast.Call) and authoring_name(expr.func) == "given":
        return "input"
    if expr is not None and numeric_literal(expr):
        return "constant"
    if isinstance(expr, ast.Call) and authoring_name(expr.func) == "documented_result":
        return "unsupported"
    return "formula"


def _project(nodes: list[Json]) -> list[Json]:
    return [
        {key: value for key, value in node.items() if key != "_ast"} for node in nodes
    ]


def lower_expression(
    module: CapturedModule,
    function: ast.FunctionDef,
    parameters: set[str],
    expr: ast.expr,
    *,
    given: bool,
    condition: bool = False,
) -> list[Json]:
    nodes: list[Json] = []

    def fail(node: ast.AST, code: str, message: str, **details: object) -> NoReturn:
        raise SourceError(code, message, location=span(module.id, node), **details)

    def lower(node: ast.expr, *, condition: bool = False) -> str:
        key = f"n{len(nodes) + 1}"
        item: Json = {"key": key, "location": span(module.id, node)}
        nodes.append(item)
        is_not = isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Not)
        is_xor = isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitXor)
        if condition and not (
            isinstance(node, (ast.Compare, ast.BoolOp)) or is_not or is_xor
        ):
            fail(
                node,
                "UNSUPPORTED_SYNTAX",
                "A conditional test requires comparisons combined with and, or, not or Boolean ^",
            )
        if numeric_literal(node):
            value = literal(node, module.id)
            item.update(
                mode="LITERAL",
                draft=str(value),
                literal={
                    "kind": "number",
                    "numericKind": numeric_kind(value),
                    "value": number(value, span(module.id, node)),
                },
            )
        elif authoring_name(node) == "math.pi" or (
            authoring_name(node) == "pi" and "pi" in module.imported
        ):
            imported = "math" if authoring_name(node) == "math.pi" else "pi"
            if imported not in module.imported:
                fail(node, "UNSUPPORTED_SYNTAX", "Unimported math constant")
            item.update(mode="FUNCTION", funcSpec={"id": "fg.pi"}, funcArgs=[])
        elif isinstance(node, ast.IfExp):
            item.update(
                mode="FUNCTION",
                funcSpec={"id": "fg.cnd"},
                funcArgs=[
                    {"key": lower(node.test, condition=True)},
                    {"key": lower(node.body)},
                    {"key": lower(node.orelse)},
                ],
            )
        elif is_not or is_xor:
            if not condition:
                fail(
                    node,
                    "UNSUPPORTED_SYNTAX",
                    "NOT and Boolean XOR are supported only in conditional tests",
                )
            operands = [node.operand] if is_not else [node.left, node.right]
            item.update(
                mode="FUNCTION",
                funcSpec={"id": "fg.not" if is_not else "fg.xor"},
                funcArgs=[{"key": lower(value, condition=True)} for value in operands],
            )
        elif isinstance(node, ast.BoolOp):
            if not condition:
                fail(
                    node,
                    "UNSUPPORTED_SYNTAX",
                    "Logical operators are supported only in conditional tests",
                )
            item.update(
                mode="FUNCTION",
                funcSpec={"id": "fg.and" if isinstance(node.op, ast.And) else "fg.or"},
                funcArgs=[
                    {"key": lower(value, condition=condition)} for value in node.values
                ],
            )
        elif isinstance(node, ast.Compare):
            if not condition or any(type(op) not in COMPARISONS for op in node.ops):
                fail(
                    node,
                    "UNSUPPORTED_SYNTAX",
                    "Numeric comparisons are supported only in conditional tests",
                )
            operand_keys = [
                lower(node.left),
                *(lower(value) for value in node.comparators),
            ]
            if len(node.ops) == 1:
                item.update(
                    mode="FUNCTION",
                    funcSpec={"id": COMPARISONS[type(node.ops[0])]},
                    funcArgs=[{"key": value} for value in operand_keys],
                )
            else:
                comparisons = []
                for index, op in enumerate(node.ops):
                    comparison_key = f"n{len(nodes) + 1}"
                    nodes.append(
                        {
                            "key": comparison_key,
                            "location": dict(item["location"]),
                            "mode": "FUNCTION",
                            "funcSpec": {"id": COMPARISONS[type(op)]},
                            "funcArgs": [
                                {"key": operand_keys[index]},
                                {"key": operand_keys[index + 1]},
                            ],
                        }
                    )
                    comparisons.append({"key": comparison_key})
                item.update(
                    mode="FUNCTION", funcSpec={"id": "fg.and"}, funcArgs=comparisons
                )
        elif isinstance(node, (ast.Name, ast.Subscript)):
            item["_ast"] = node
            if isinstance(node, ast.Name):
                item.update(mode="SYMBOL", ref={"kind": "name", "name": node.id})
                if node.id in parameters:
                    item["parameterName"] = node.id
            else:
                if not (
                    isinstance(node.value, ast.Name)
                    and isinstance(node.slice, ast.Constant)
                    and isinstance(node.slice.value, str)
                ):
                    fail(
                        node,
                        "UNSUPPORTED_SYNTAX",
                        "Subscripts must reference a named call output with a string key",
                    )
                item.update(
                    mode="SYMBOL",
                    ref={
                        "kind": "output",
                        "call": node.value.id,
                        "output": node.slice.value,
                    },
                )
        elif isinstance(node, ast.BinOp) and type(node.op) in OPS:
            item.update(
                mode="FUNCTION",
                funcSpec={"id": OPS[type(node.op)]},
                funcArgs=[{"key": lower(node.left)}, {"key": lower(node.right)}],
            )
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            item.update(
                mode="FUNCTION",
                funcSpec={"id": "fg.uminus"},
                funcArgs=[{"key": lower(node.operand)}],
            )
        elif isinstance(node, ast.Call):
            name = authoring_name(node.func)
            if (
                name not in {"given", "documented_result", *CALLS}
                or node.keywords
                or (
                    not CALLS[name].accepts_arity(len(node.args))
                    if name in CALLS
                    else len(node.args) != 1
                )
            ):
                fail(node, "UNSUPPORTED_SYNTAX", "Unsupported formula call or arity")
            if name in BUILTIN_FUNCTION_NAMES and (
                name in parameters
                or name in module.imported
                or name in module.functions
                or name in module.aliases
                or name in module.handles
                or any(
                    isinstance(bound, ast.Name)
                    and isinstance(bound.ctx, ast.Store)
                    and bound.id == name
                    for bound in ast.walk(function)
                )
            ):
                fail(
                    node,
                    "SHADOWED_HELPER",
                    f"Formula helper {name} is shadowed by a Python binding",
                )
            imported = "math" if name.startswith("math.") else name
            if (
                imported not in BUILTIN_FUNCTION_NAMES
                and imported not in module.imported
            ):
                fail(node, "UNSUPPORTED_SYNTAX", f"Unimported helper {name}")
            if name == "given":
                arg = node.args[0]
                if not given or node is not expr:
                    fail(
                        node,
                        "UNSUPPORTED_SYNTAX",
                        "given must be the complete symbol assignment",
                    )
                if isinstance(arg, ast.Name) and arg.id in parameters:
                    item.update(mode="GIVEN_PARAMETER", parameter=arg.id)
                elif numeric_literal(arg):
                    value = literal(arg, module.id)
                    item.update(
                        mode="LITERAL",
                        literal={
                            "kind": "number",
                            "numericKind": numeric_kind(value),
                            "value": number(value, span(module.id, arg)),
                        },
                    )
                else:
                    fail(
                        arg,
                        "INVALID_GIVEN",
                        "given accepts a parameter or finite literal",
                    )
            elif name == "documented_result":
                if node is not expr:
                    fail(
                        node,
                        "UNSUPPORTED_SYNTAX",
                        "documented_result must be the complete assignment",
                    )
                nodes.pop()
                return lower(node.args[0])
            else:
                item.update(
                    mode="FUNCTION",
                    funcSpec={"id": CALLS[name].function_id},
                    funcArgs=[{"key": lower(argument)} for argument in node.args],
                )
        else:
            fail(
                node,
                "UNSUPPORTED_SYNTAX",
                f"Unsupported expression {type(node).__name__}",
            )
        return key

    lower(expr, condition=condition)
    return nodes


_BOOL_OPS: dict[type[ast.boolop], tuple[str, int]] = {
    ast.Or: ("or", 1),
    ast.And: ("and", 2),
}
_COMPARE_OPS: dict[type[ast.cmpop], str] = {
    ast.Lt: "<",
    ast.LtE: "<=",
    ast.Gt: ">",
    ast.GtE: ">=",
    ast.Eq: "==",
    ast.NotEq: "!=",
}
_BIN_OPS: dict[type[ast.operator], tuple[str, int]] = {
    ast.BitXor: ("^", 5),
    ast.Add: ("+", 6),
    ast.Sub: ("-", 6),
    ast.Mult: ("*", 7),
    ast.Div: ("/", 7),
    ast.Pow: ("**", 9),
}
_UNARY_OPS: dict[type[ast.unaryop], tuple[str, int, int]] = {
    ast.Not: ("not ", 3, 3),
    ast.UAdd: ("+", 8, 9),
    ast.USub: ("-", 8, 9),
}


def plain_notation(glyph: str) -> str:
    """Render notation as readable plain text without braces or quotes."""
    parsed = parse_notation(glyph)
    if not parsed.ok:
        return glyph

    def render_expression(expression: NotationExpression) -> str:
        return "".join(render_node(node) for node in expression)

    def render_node(node: NotationNode) -> str:
        if isinstance(
            node, (NotationIdentifier, NotationNumber, NotationOperator, NotationText)
        ):
            return node.value
        if isinstance(node, NotationGroup):
            body = render_expression(node.body)
            if node.fence == "round":
                return f"({body})"
            if node.fence == "square":
                return f"[{body}]"
            return body
        if isinstance(node, NotationOverbar):
            base = render_node(node.base)
            return f"{base}\u0304" if len(base) == 1 else f"bar({base})"
        if isinstance(node, NotationFraction):
            return f"{render_node(node.numerator)}/{render_node(node.denominator)}"
        if isinstance(node, NotationSubscript):
            return f"{render_node(node.base)}_{render_node(node.subscript)}"
        if isinstance(node, NotationSuperscript):
            return f"{render_node(node.base)}^{render_node(node.superscript)}"
        return (
            f"{render_node(node.base)}_{render_node(node.subscript)}"
            f"^{render_node(node.superscript)}"
        )

    return render_expression(parsed.value)


def parameter_symbol_labels(definition: Definition) -> dict[str, str]:
    """Map parameters declaring a symbol glyph to readable plain-text labels."""
    labels: dict[str, str] = {}
    for name, parameter in definition.parameters.items():
        metadata = parameter.declared.metadata or parameter.documented.metadata
        glyph = metadata.get("glyph") if metadata is not None else None
        if isinstance(glyph, str):
            labels[name] = plain_notation(glyph)
    return labels


def _format_condition(expr: ast.expr, labels: Mapping[str, str]) -> str:
    def wrap(node: ast.expr, min_prec: int) -> str:
        text, prec = render(node)
        return f"({text})" if prec < min_prec else text

    def render(node: ast.expr) -> tuple[str, int]:
        if isinstance(node, ast.Name):
            return labels.get(node.id, node.id), 10
        if isinstance(node, ast.Constant):
            text = ast.unparse(node)
            prec = 8 if isinstance(node.value, (int, float)) and text.startswith("-") else 10
            return text, prec
        if isinstance(node, ast.Attribute):
            return ast.unparse(node), 10
        if isinstance(node, ast.Call):
            parts = [wrap(arg, 0) for arg in node.args]
            for keyword in node.keywords:
                if keyword.arg is None:
                    return ast.unparse(node), 0
                parts.append(f"{keyword.arg}={wrap(keyword.value, 0)}")
            return f"{ast.unparse(node.func)}({', '.join(parts)})", 10
        if isinstance(node, ast.UnaryOp):
            unary_spec = _UNARY_OPS.get(type(node.op))
            if unary_spec is not None:
                op_text, prec, operand_min = unary_spec
                return f"{op_text}{wrap(node.operand, operand_min)}", prec
        if isinstance(node, ast.BinOp):
            bin_spec = _BIN_OPS.get(type(node.op))
            if bin_spec is not None:
                op_text, prec = bin_spec
                if isinstance(node.op, ast.Pow):
                    left_min, right_min = 10, 8
                else:
                    left_min, right_min = prec, prec + 1
                return (
                    f"{wrap(node.left, left_min)} {op_text} {wrap(node.right, right_min)}",
                    prec,
                )
        if isinstance(node, ast.BoolOp):
            bool_spec = _BOOL_OPS.get(type(node.op))
            if bool_spec is not None:
                op_text, prec = bool_spec
                return f" {op_text} ".join(wrap(value, prec) for value in node.values), prec
        if isinstance(node, ast.Compare) and all(
            type(op) in _COMPARE_OPS for op in node.ops
        ):
            parts = [wrap(node.left, 5)]
            for op, comparator in zip(node.ops, node.comparators):
                parts.append(_COMPARE_OPS[type(op)])
                parts.append(wrap(comparator, 5))
            return " ".join(parts), 4
        return ast.unparse(node), 0

    return render(expr)[0]


def input_precondition_text(
    node: ast.Assert, parameter_labels: Mapping[str, str] | None = None
) -> str:
    assert isinstance(node.msg, ast.Constant) and isinstance(node.msg.value, str)
    message = node.msg.value.strip()
    if message and not message.endswith((".", "!", "?")):
        message = f"{message}."
    condition = _format_condition(node.test, parameter_labels or {})
    return f"Input requirement: {message} Condition: {condition}"
