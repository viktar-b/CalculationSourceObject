"""Resolve numeric annotation metadata from syntax, without evaluating authored code."""

from __future__ import annotations

import ast
import math
from dataclasses import dataclass, replace
from typing import Any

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
    """Numeric declaration owning choice constraints, validation, stubs, and projection."""

    kind: str
    choices: tuple[int | float, ...] | None = None
    labels: tuple[tuple[int | float, str], ...] | None = None

    @property
    def has_choices(self) -> bool:
        return self.choices is not None

    @property
    def needs_literal_import(self) -> bool:
        return self.choices is not None and self.kind == "int"

    def contains(self, value: int | float) -> bool:
        if self.choices is None:
            return True
        target = _choice_key(value, self.kind)
        return any(_choice_key(choice, self.kind) == target for choice in self.choices)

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
    ) -> int | float:
        value = number(raw, location, stage)
        if self.kind == "int" and type(value) is not int:
            raise SourceError(
                type_code,
                f"{subject} is declared int and requires a Python int; received float",
                location=location,
                stage=stage,
                valueDisplay={"kind": "python-float", "text": repr(value)},
            )
        if self.choices is not None and not self.contains(value):
            allowed = ", ".join(self.format_choices())
            raise SourceError(
                choice_code,
                f"{subject} must be one of: {allowed}",
                location=location,
                stage=choice_stage if choice_stage is not None else stage,
            )
        return value

    def validate_default(
        self, raw: Any, *, location: Json, name: str
    ) -> int | float:
        return self.validate_value(
            raw,
            location=location,
            stage="source",
            type_code="DEFAULT_TYPE_MISMATCH",
            subject=f"Default for {self.kind} input {name!r}",
            choice_code="INVALID_DEFAULT_CHOICE",
            choice_stage="source",
        )


@dataclass(frozen=True)
class Annotation:
    value_type: ValueType
    metadata: Json | None = None

    @property
    def numeric_type(self) -> str:
        return self.value_type.kind


def uses_literal(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Subscript) and authoring_name(child.value) == "Literal"
        for child in ast.walk(node)
    )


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
        and len(node.slice.elts) == 2
        and isinstance(node.slice.elts[1], ast.Call)
        and authoring_name(node.slice.elts[1].func) == "symbol"
    ):
        call = node.slice.elts[1]
        base = annotation(node.slice.elts[0], module, aliases)
        if base.metadata is not None:
            raise SourceError(
                "AMBIGUOUS_METADATA",
                "Only one symbol metadata declaration is allowed",
                location=span(module, node),
            )
        spec = kwargs(
            call,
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
            },
            {"glyph", "description", "unit"},
        )
        value_type = base.value_type
        if "labels" in spec:
            labels_kw = next(kw for kw in call.keywords if kw.arg == "labels")
            value_type = value_type.with_labels(
                spec.pop("labels"), span(module, labels_kw)
            )
        return Annotation(value_type, spec)
    raise SourceError(
        "UNSUPPORTED_SIGNATURE",
        "Expected float, int, Literal[...] or an Annotated numeric alias",
        location=span(module, node),
    )


def symbol_annotation(
    node: ast.AnnAssign, module: str, aliases: dict[str, Annotation]
) -> Annotation:
    try:
        declared = annotation(node.annotation, module, aliases)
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
    if declared.metadata is None:
        raise SourceError(
            "MISSING_METADATA",
            "Annotated calculations require symbol metadata",
            location=span(module, node),
        )
    return declared
