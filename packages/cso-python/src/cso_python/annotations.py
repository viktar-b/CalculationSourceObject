"""Resolve numeric annotation metadata from syntax, without evaluating authored code."""

from __future__ import annotations

import ast
import math
from dataclasses import dataclass, replace
from typing import Any

from .authoring import BoundsSpec, build_bounds
from .source import (
    Json,
    SourceError,
    authoring_name,
    kwargs,
    literal,
    number,
    numeric_literal,
    span,
)

_BOUNDS_KEYS = {"gt", "ge", "lt", "le", "reason"}


def _format_bound_number(value: int | float) -> str:
    if type(value) is float:
        if value == 0.0:
            return "0"
        if value.is_integer() and abs(value) < 1e21:
            return str(int(value))
        return repr(value)
    return str(value)


def format_bounds(
    bounds: BoundsSpec, unit: str = "", symbol: str | None = None
) -> str:
    has_lower = bounds.gt is not None or bounds.ge is not None
    has_upper = bounds.lt is not None or bounds.le is not None
    if has_lower and has_upper:
        lower = bounds.gt if bounds.gt is not None else bounds.ge
        upper = bounds.lt if bounds.lt is not None else bounds.le
        assert lower is not None and upper is not None
        lo_text = _format_bound_number(lower)
        hi_text = _format_bound_number(upper)
        unit_suffix = f" {unit}" if unit else ""
        if symbol is not None:
            lo_op = "<" if bounds.gt is not None else "≤"
            hi_op = "<" if bounds.lt is not None else "≤"
            return f"{lo_text} {lo_op} {symbol} {hi_op} {hi_text}{unit_suffix}"
        left = "(" if bounds.gt is not None else "["
        right = ")" if bounds.lt is not None else "]"
        return f"{left}{lo_text}, {hi_text}{right}{unit_suffix}"
    if has_lower:
        op = ">" if bounds.gt is not None else "≥"
        val = bounds.gt if bounds.gt is not None else bounds.ge
    else:
        op = "<" if bounds.lt is not None else "≤"
        val = bounds.lt if bounds.lt is not None else bounds.le
    assert val is not None
    suffix = "" if val == 0 or not unit else f" {unit}"
    if symbol is not None:
        return f"{symbol} {op} {_format_bound_number(val)}{suffix}"
    return f"{op} {_format_bound_number(val)}{suffix}"


def _choice_key(value: int | float, kind: str) -> str:
    if kind == "int":
        return str(value)
    numeric = float(value)
    return (
        "-0.0"
        if numeric == 0.0 and math.copysign(1.0, numeric) < 0
        else repr(numeric)
    )


@dataclass(frozen=True)
class ValueType:
    """Numeric declaration owning choice and bound constraints, validation, stubs, and projection."""

    kind: str
    choices: tuple[int | float, ...] | None = None
    labels: tuple[tuple[int | float, str], ...] | None = None
    bounds: BoundsSpec | None = None

    @property
    def has_choices(self) -> bool:
        return self.choices is not None

    @property
    def has_bounds(self) -> bool:
        return self.bounds is not None

    @property
    def needs_literal_import(self) -> bool:
        return self.choices is not None and self.kind == "int"

    def contains(self, value: int | float) -> bool:
        if self.choices is None:
            return True
        target = _choice_key(value, self.kind)
        return any(_choice_key(choice, self.kind) == target for choice in self.choices)

    def in_bounds(self, value: int | float) -> bool:
        if self.bounds is None:
            return True
        if self.bounds.gt is not None and not (value > self.bounds.gt):
            return False
        if self.bounds.ge is not None and not (value >= self.bounds.ge):
            return False
        if self.bounds.lt is not None and not (value < self.bounds.lt):
            return False
        if self.bounds.le is not None and not (value <= self.bounds.le):
            return False
        return True

    def format_choices(self) -> list[str]:
        if self.choices is None:
            return []
        if self.labels is not None:
            return [f"{value!r} ({label})" for value, label in self.labels]
        return [repr(value) for value in self.choices]

    def describe_choices(self) -> list[Json] | None:
        if self.choices is None:
            return None
        if self.labels is not None:
            return [{"value": value, "label": label} for value, label in self.labels]
        return [{"value": value} for value in self.choices]

    def describe_bounds(self) -> dict[str, int | float | str] | None:
        if self.bounds is None:
            return None
        described: dict[str, int | float | str] = {}
        if self.bounds.gt is not None:
            described["gt"] = self.bounds.gt
        if self.bounds.ge is not None:
            described["ge"] = self.bounds.ge
        if self.bounds.lt is not None:
            described["lt"] = self.bounds.lt
        if self.bounds.le is not None:
            described["le"] = self.bounds.le
        if self.bounds.reason is not None:
            described["reason"] = self.bounds.reason
        return described

    def stub_type(self) -> str:
        # PEP 586 disallows float parameters in typing.Literal for static checkers.
        if self.choices is not None and self.kind == "int":
            return f"Literal[{', '.join(repr(value) for value in self.choices)}]"
        return self.kind

    def runtime_annotation(self) -> type[int] | type[float]:
        return int if self.kind == "int" else float

    def with_labels(self, raw_labels: Any, location: Json) -> ValueType:
        if self.choices is None:
            raise SourceError(
                "INVALID_METADATA",
                "labels requires a Literal numeric choice type",
                location=location,
            )
        if type(raw_labels) is not dict or not raw_labels:
            raise SourceError(
                "INVALID_METADATA",
                "labels must be a nonempty dictionary mapping each choice to a string",
                location=location,
            )
        expected_type = int if self.kind == "int" else float
        expected_keys = {_choice_key(choice, self.kind) for choice in self.choices}
        mapped: dict[str, str] = {}
        for key, label in raw_labels.items():
            if type(key) is not expected_type:
                raise SourceError(
                    "INVALID_METADATA",
                    f"Label key {key!r} must be a Python {self.kind}",
                    location=location,
                )
            key_value = number(key, location)
            if type(label) is not str or not label:
                raise SourceError(
                    "INVALID_METADATA",
                    f"Label for choice {key_value!r} must be a nonempty string",
                    location=location,
                )
            choice_id = _choice_key(key_value, self.kind)
            if choice_id not in expected_keys:
                raise SourceError(
                    "INVALID_METADATA",
                    f"Label key {key_value!r} is not a declared choice",
                    location=location,
                )
            mapped[choice_id] = label
        if mapped.keys() != expected_keys:
            raise SourceError(
                "INVALID_METADATA",
                "labels must cover every declared Literal choice",
                location=location,
            )
        ordered = tuple(
            (choice, mapped[_choice_key(choice, self.kind)]) for choice in self.choices
        )
        return replace(self, labels=ordered)

    def with_bounds(self, spec: BoundsSpec, location: Json | None) -> ValueType:
        if self.has_bounds:
            raise SourceError(
                "INVALID_BOUNDS",
                "Only one bounds declaration is allowed",
                location=location,
            )
        if self.has_choices:
            raise SourceError(
                "INVALID_BOUNDS",
                "bounds cannot be combined with Literal choices",
                location=location,
            )
        if self.kind == "int":
            for key, value in (
                ("gt", spec.gt),
                ("ge", spec.ge),
                ("lt", spec.lt),
                ("le", spec.le),
            ):
                if value is not None and type(value) is not int:
                    raise SourceError(
                        "INVALID_BOUNDS",
                        f"int input requires an integer bound for {key}; received float",
                        location=location,
                    )
            min_int: int | None = None
            if spec.ge is not None:
                assert isinstance(spec.ge, int)
                min_int = spec.ge
            elif spec.gt is not None:
                assert isinstance(spec.gt, int)
                min_int = spec.gt + 1
            max_int: int | None = None
            if spec.le is not None:
                assert isinstance(spec.le, int)
                max_int = spec.le
            elif spec.lt is not None:
                assert isinstance(spec.lt, int)
                max_int = spec.lt - 1
            if min_int is not None and max_int is not None and min_int > max_int:
                raise SourceError(
                    "INVALID_BOUNDS",
                    "Integer bounds define an empty interval",
                    location=location,
                )
        return replace(self, bounds=spec)

    def validate_value(
        self,
        raw: Any,
        *,
        location: Json | None,
        stage: str,
        type_code: str,
        subject: str,
        choice_code: str = "INPUT_CHOICE_INVALID",
        choice_stage: str | None = None,
        bounds_code: str = "INPUT_OUT_OF_RANGE",
        bounds_stage: str | None = None,
        bounds_label: str | None = None,
        bounds_unit: str = "",
        related: list[Json] | None = None,
    ) -> int | float:
        value = number(raw, location, stage)
        if self.kind == "int" and type(value) is not int:
            raise SourceError(
                type_code,
                f"{subject} is declared int and requires a Python int; received float",
                location=location,
                stage=stage,
                related=related,
                valueDisplay={"kind": "python-float", "text": repr(value)},
            )
        if self.choices is not None and not self.contains(value):
            allowed = ", ".join(self.format_choices())
            raise SourceError(
                choice_code,
                f"{subject} must be one of: {allowed}",
                location=location,
                stage=choice_stage if choice_stage is not None else stage,
                related=related,
            )
        if self.bounds is not None and not self.in_bounds(value):
            label = bounds_label if bounds_label is not None else subject
            message = f"{label} must be {format_bounds(self.bounds, bounds_unit)}"
            if self.bounds.reason is not None:
                message = f"{message} ({self.bounds.reason})"
            raise SourceError(
                bounds_code,
                message,
                location=location,
                stage=bounds_stage if bounds_stage is not None else stage,
                related=related,
            )
        return value

    def validate_default(
        self, raw: Any, *, location: Json, name: str, unit: str = ""
    ) -> int | float:
        return self.validate_value(
            raw,
            location=location,
            stage="source",
            type_code="DEFAULT_TYPE_MISMATCH",
            subject=f"Default for {self.kind} input {name!r}",
            choice_code="INVALID_DEFAULT_CHOICE",
            choice_stage="source",
            bounds_code="INVALID_DEFAULT_BOUNDS",
            bounds_stage="source",
            bounds_unit=unit,
        )


@dataclass(frozen=True)
class Annotation:
    value_type: ValueType
    metadata: Json | None = None
    is_final: bool = False

    @property
    def numeric_type(self) -> str:
        return self.value_type.kind


def uses_final(node: ast.AST) -> bool:
    return any(
        (isinstance(child, ast.Subscript) and authoring_name(child.value) == "Final")
        or (isinstance(child, ast.Name) and child.id == "Final")
        for child in ast.walk(node)
    )


def unwrap_final(node: ast.expr, module: str) -> tuple[bool, ast.expr]:
    if isinstance(node, ast.Name) and node.id == "Final":
        raise SourceError(
            "UNSUPPORTED_SYNTAX",
            "Final requires a subscripted Annotated numeric type",
            location=span(module, node),
        )
    if isinstance(node, ast.Subscript) and authoring_name(node.value) == "Final":
        return True, node.slice
    return False, node


def uses_annotated(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Subscript) and authoring_name(child.value) == "Annotated"
        for child in ast.walk(node)
    )


def uses_literal(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Subscript) and authoring_name(child.value) == "Literal"
        for child in ast.walk(node)
    )


def uses_symbol(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Call) and authoring_name(child.func) == "symbol"
        for child in ast.walk(node)
    )


def uses_bounds(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Call) and authoring_name(child.func) == "bounds"
        for child in ast.walk(node)
    )


def _bounds_spec(call: ast.Call, module: str) -> BoundsSpec:
    if call.args:
        raise SourceError(
            "INVALID_BOUNDS",
            "bounds accepts keyword arguments only",
            location=span(module, call),
        )
    parsed: dict[str, Any] = {}
    for kw in call.keywords:
        if kw.arg is None or kw.arg not in _BOUNDS_KEYS or kw.arg in parsed:
            raise SourceError(
                "INVALID_BOUNDS",
                f"Unknown, expanded, or duplicate bounds keyword {kw.arg!r}",
                location=span(module, kw),
            )
        if isinstance(kw.value, ast.Constant) and kw.value.value is None:
            parsed[kw.arg] = None
            continue
        if kw.arg == "reason":
            if not (
                isinstance(kw.value, ast.Constant)
                and type(kw.value.value) is str
                and kw.value.value.strip() != ""
            ):
                raise SourceError(
                    "INVALID_BOUNDS",
                    "bounds reason must be a nonempty string literal",
                    location=span(module, kw.value),
                )
            parsed["reason"] = kw.value.value
            continue
        if not numeric_literal(kw.value):
            raise SourceError(
                "INVALID_BOUNDS",
                f"Bound {kw.arg} must be a finite int or float literal",
                location=span(module, kw.value),
            )
        if isinstance(kw.value, ast.Constant):
            raw = kw.value.value
        else:
            assert isinstance(kw.value, ast.UnaryOp) and isinstance(
                kw.value.operand, ast.Constant
            )
            raw = -kw.value.operand.value
        try:
            parsed[kw.arg] = number(raw, span(module, kw.value))
        except SourceError as error:
            raise SourceError(
                "INVALID_BOUNDS",
                f"Bound {kw.arg} must be a finite int or float within ±(2**53 - 1)",
                location=span(module, kw.value),
            ) from error
    return build_bounds(location=span(module, call), **parsed)


def _literal_value_type(node: ast.Subscript, module: str) -> ValueType:
    elements = (
        list(node.slice.elts) if isinstance(node.slice, ast.Tuple) else [node.slice]
    )
    if not elements:
        raise SourceError(
            "UNSUPPORTED_SIGNATURE",
            "Literal requires at least one numeric choice",
            location=span(module, node),
        )
    kind: str | None = None
    values: list[int | float] = []
    seen: set[str] = set()
    for element in elements:
        if not numeric_literal(element):
            raise SourceError(
                "UNSUPPORTED_SIGNATURE",
                "Literal choices must be finite int or float literals",
                location=span(module, element),
            )
        value = number(literal(element, module), span(module, element))
        element_kind = "int" if type(value) is int else "float"
        if kind is None:
            kind = element_kind
        elif element_kind != kind:
            raise SourceError(
                "UNSUPPORTED_SIGNATURE",
                "Literal choices must be all int or all float",
                location=span(module, node),
            )
        key = _choice_key(value, kind)
        if key in seen:
            raise SourceError(
                "UNSUPPORTED_SIGNATURE",
                f"Duplicate Literal choice {value!r}",
                location=span(module, element),
            )
        seen.add(key)
        values.append(value)
    assert kind is not None
    return ValueType(kind, tuple(values))


def annotation(
    node: ast.expr, module: str, aliases: dict[str, Annotation]
) -> Annotation:
    if (
        isinstance(node, ast.Subscript) and authoring_name(node.value) == "Final"
    ) or (isinstance(node, ast.Name) and node.id == "Final"):
        raise SourceError(
            "UNSUPPORTED_SYNTAX",
            "Final must wrap Annotated[...] (write Final[Annotated[...]])",
            location=span(module, node),
        )
    if isinstance(node, ast.Name):
        if node.id in ("float", "int"):
            return Annotation(ValueType(node.id))
        if node.id in aliases:
            return aliases[node.id]
    if isinstance(node, ast.Subscript) and authoring_name(node.value) == "Literal":
        return Annotation(_literal_value_type(node, module))
    if (
        isinstance(node, ast.Subscript)
        and authoring_name(node.value) == "Annotated"
        and isinstance(node.slice, ast.Tuple)
        and len(node.slice.elts) >= 2
        and all(
            isinstance(extra, ast.Call)
            and authoring_name(extra.func) in {"symbol", "bounds"}
            for extra in node.slice.elts[1:]
        )
    ):
        base = annotation(node.slice.elts[0], module, aliases)
        metadata = base.metadata
        value_type = base.value_type
        for extra in node.slice.elts[1:]:
            assert isinstance(extra, ast.Call)
            if authoring_name(extra.func) == "symbol":
                if metadata is not None:
                    raise SourceError(
                        "AMBIGUOUS_METADATA",
                        "Only one symbol metadata declaration is allowed",
                        location=span(module, node),
                    )
                metadata = kwargs(
                    extra,
                    module,
                    {
                        "id",
                        "root_key",
                        "glyph",
                        "description",
                        "unit",
                        "comment",
                        "notation_scope",
                        "labels",
                        "conditional",
                    },
                    {"glyph", "description", "unit"},
                )
                if "labels" in metadata:
                    labels_kw = next(kw for kw in extra.keywords if kw.arg == "labels")
                    value_type = value_type.with_labels(
                        metadata.pop("labels"), span(module, labels_kw)
                    )
            else:
                spec = _bounds_spec(extra, module)
                value_type = value_type.with_bounds(spec, span(module, extra))
        return Annotation(value_type, metadata)
    raise SourceError(
        "UNSUPPORTED_SIGNATURE",
        "Expected float, int, Literal[...] or an Annotated numeric alias",
        location=span(module, node),
    )


def symbol_annotation(
    node: ast.AnnAssign, module: str, aliases: dict[str, Annotation]
) -> Annotation:
    is_final, inner = unwrap_final(node.annotation, module)
    try:
        declared = annotation(inner, module, aliases)
    except SourceError as error:
        if error.diagnostic["code"] != "UNSUPPORTED_SIGNATURE":
            raise
        raise SourceError(
            "MISSING_METADATA",
            "Use Annotated numeric symbol metadata",
            location=span(module, node),
        ) from error
    if declared.value_type.has_choices:
        raise SourceError(
            "UNSUPPORTED_SIGNATURE",
            "Literal choices are supported only on calculation input parameters",
            location=span(module, node),
        )
    if declared.value_type.has_bounds:
        raise SourceError(
            "INVALID_BOUNDS",
            "Input bounds are supported only on calculation input parameters",
            location=span(module, node),
        )
    if declared.metadata is None:
        raise SourceError(
            "MISSING_METADATA",
            "Annotated calculations require symbol metadata",
            location=span(module, node),
        )
    if is_final and "conditional" in declared.metadata:
        raise SourceError(
            "INVALID_METADATA",
            "conditional is not supported on Final constants",
            location=span(module, node),
        )
    if is_final:
        return replace(declared, is_final=True)
    return declared
