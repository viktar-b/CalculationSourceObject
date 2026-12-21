from __future__ import annotations

import functools
import inspect
import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import (
    Annotated,
    Any,
    Literal,
    NoReturn,
    TypeAlias,
    TypeVar,
    cast,
    get_args,
    get_origin,
    get_type_hints,
)

CalculationResults: TypeAlias = dict[str, float]
CalculationFunction: TypeAlias = Callable[..., CalculationResults]
_Function = TypeVar("_Function", bound=CalculationFunction)
_UNSET = object()


@dataclass(frozen=True)
class CalculationSpec:
    id: str
    title: str
    schema_version: str
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class SectionSpec:
    title: str
    id: str | None = None
    root: bool = False
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class SymbolSpec:
    glyph: str
    description: str
    unit: str
    comment: str = ""
    id: str | None = None
    root_key: str | None = None
    notation_scope: str | None = None
    labels: Mapping[int, str] | Mapping[float, str] | None = None
    conditional: Literal["brace", "table"] = "brace"

    def __post_init__(self) -> None:
        if type(self.conditional) is not str or self.conditional not in {
            "brace",
            "table",
        }:
            raise ValueError(
                f"conditional must be 'brace' or 'table', got {self.conditional!r}"
            )


@dataclass(frozen=True)
class BoundsSpec:
    gt: int | float | None = None
    ge: int | float | None = None
    lt: int | float | None = None
    le: int | float | None = None
    reason: str | None = None


def build_bounds(
    *,
    gt: int | float | None = None,
    ge: int | float | None = None,
    lt: int | float | None = None,
    le: int | float | None = None,
    reason: str | None = None,
    location: Any | None = None,
) -> BoundsSpec:
    from .source import SourceError, json_native

    def fail(message: str) -> NoReturn:
        raise SourceError("INVALID_BOUNDS", message, location=location, stage="source")

    if gt is None and ge is None and lt is None and le is None:
        fail("bounds requires at least one of gt, ge, lt, or le")
    if gt is not None and ge is not None:
        fail("bounds cannot specify both gt and ge")
    if lt is not None and le is not None:
        fail("bounds cannot specify both lt and le")

    def normalize(key: str, value: Any) -> int | float | None:
        if value is None:
            return None
        if type(value) not in (int, float):
            fail(f"Bound {key} must be a finite int or float")
        if isinstance(value, float) and not math.isfinite(value):
            fail(f"Bound {key} must be a finite int or float")
        if type(value) is float and value == 0.0:
            return 0.0
        if not json_native(value):
            fail(f"Bound {key} must be within ±(2**53 - 1) for integer-valued numbers")
        return value

    norm_gt = normalize("gt", gt)
    norm_ge = normalize("ge", ge)
    norm_lt = normalize("lt", lt)
    norm_le = normalize("le", le)

    lower = norm_gt if norm_gt is not None else norm_ge
    upper = norm_lt if norm_lt is not None else norm_le
    if lower is not None and upper is not None:
        if lower > upper:
            fail("Lower bound must be less than upper bound")
        if lower == upper:
            fail(
                "Lower and upper bounds must not be equal; use Literal[...] for a single value"
            )

    normalized_reason: str | None = None
    if reason is not None:
        if type(reason) is not str or not reason.strip():
            fail("bounds reason must be a nonempty string")
        try:
            reason.encode("utf-8")
        except UnicodeError:
            fail("bounds reason must be valid UTF-8")
        normalized_reason = reason.strip()

    return BoundsSpec(
        gt=norm_gt,
        ge=norm_ge,
        lt=norm_lt,
        le=norm_le,
        reason=normalized_reason,
    )


def _compile_bounds_guard(
    fn: Callable[..., Any],
) -> tuple[inspect.Signature, tuple[tuple[str, Any, str, str], ...]] | None:
    sig = inspect.signature(fn)
    hints = get_type_hints(
        fn, globalns=getattr(fn, "__globals__", None), include_extras=True
    )
    extracted: list[tuple[str, str, BoundsSpec, str, str]] = []
    for name in sig.parameters:
        hint = hints.get(name)
        if hint is None or get_origin(hint) is not Annotated:
            continue
        args = get_args(hint)
        bounds_spec: BoundsSpec | None = None
        symbol_spec: SymbolSpec | None = None
        for extra in args[1:]:
            if isinstance(extra, BoundsSpec):
                if bounds_spec is not None:
                    from .source import SourceError

                    raise SourceError(
                        "INVALID_BOUNDS",
                        "Only one bounds declaration is allowed",
                        stage="source",
                    )
                bounds_spec = extra
            elif isinstance(extra, SymbolSpec) and symbol_spec is None:
                symbol_spec = extra
        if bounds_spec is not None:
            kind = "int" if args[0] is int else "float"
            label = (
                symbol_spec.description
                if symbol_spec is not None and symbol_spec.description
                else name
            )
            unit = symbol_spec.unit if symbol_spec is not None else ""
            extracted.append((name, kind, bounds_spec, label, unit))
    if not extracted:
        return None
    from .annotations import ValueType

    checks = tuple(
        (name, ValueType(kind, bounds=spec), label, unit)
        for name, kind, spec, label, unit in extracted
    )
    return sig, checks


def calculation(
    *,
    id: str,
    title: str,
    schema_version: str = "1.0.0",
    metadata: dict[str, Any] | None = None,
) -> Callable[[_Function], _Function]:
    """Attach CalculationSourceObject document metadata to a calculation function."""

    def decorate(fn: _Function) -> _Function:
        guard_cache: Any = _UNSET

        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> CalculationResults:
            nonlocal guard_cache
            from .execution import ACTIVE

            if ACTIVE.get() is not None:
                return fn(*args, **kwargs)
            if guard_cache is _UNSET:
                guard_cache = _compile_bounds_guard(fn)
            if guard_cache is not None:
                sig, checks = guard_cache
                bound = sig.bind(*args, **kwargs)
                bound.apply_defaults()
                for name, value_type, label, unit in checks:
                    value_type.validate_value(
                        bound.arguments[name],
                        location=None,
                        stage="usage",
                        type_code="INPUT_TYPE_MISMATCH",
                        subject=f"Parameter {name!r}",
                        bounds_stage="usage",
                        bounds_label=label,
                        bounds_unit=unit,
                    )
            return fn(*args, **kwargs)

        wrapper.__calculation_source__ = CalculationSpec(  # type: ignore[attr-defined]
            id=id,
            title=title,
            schema_version=schema_version,
            metadata=metadata or {},
        )
        return cast(_Function, wrapper)

    return decorate


def section(
    *,
    title: str,
    id: str | None = None,
    root: bool = False,
    metadata: dict[str, Any] | None = None,
) -> Callable[[_Function], _Function]:
    """Attach CalculationSourceObject section metadata to a calculation function."""

    def decorate(fn: _Function) -> _Function:
        fn.__calculation_section__ = SectionSpec(
            id=id,
            title=title,
            root=root,
            metadata=metadata or {},
        )
        return fn

    return decorate


def symbol(
    *,
    glyph: str,
    description: str,
    unit: str,
    comment: str = "",
    id: str | None = None,
    root_key: str | None = None,
    notation_scope: str | None = None,
    labels: Mapping[int, str] | Mapping[float, str] | None = None,
    conditional: Literal["brace", "table"] = "brace",
) -> SymbolSpec:
    """Declare CalculationSourceObject symbol metadata for source parsing."""

    return SymbolSpec(
        glyph=glyph,
        description=description,
        unit=unit,
        comment=comment,
        id=id,
        root_key=root_key,
        notation_scope=notation_scope,
        labels=labels,
        conditional=conditional,
    )


def bounds(
    *,
    gt: int | float | None = None,
    ge: int | float | None = None,
    lt: int | float | None = None,
    le: int | float | None = None,
    reason: str | None = None,
) -> BoundsSpec:
    """Declare CalculationSourceObject numeric input bounds."""

    return build_bounds(gt=gt, ge=ge, lt=lt, le=le, reason=reason)


def given(value: float) -> float:
    """Mark a literal input value while preserving normal Python execution."""

    return value


def documented_result(value: Any) -> Any:
    """Mark a calculated value as an intentional FormulaSheet escape hatch."""

    return value


def method(*, id: str, calculation: Any, title: str) -> None:
    """Record a reusable calculation without invoking it."""


def check(
    *,
    id: str,
    targets: tuple[str, ...],
    explanation: str,
    predicate: bool,
) -> None:
    """Record an engineering criterion without changing the numeric result.

    Requires a declared method(...) or one of its reusable helpers.
    """


def boolean(*, id: str, description: str, predicate: bool) -> None:
    """Record a Boolean value without assigning an engineering verdict."""


def applicable(
    *,
    id: str,
    targets: tuple[str, ...],
    explanation: str,
    predicate: bool,
) -> None:
    """Record when a result may be used, without changing the numeric result.

    Requires a declared method(...) or one of its reusable helpers.
    """


def table(
    *,
    id: str,
    method: str,
    title: str,
    cases: dict[str, Any],
    inputs: tuple[str, ...] | None = None,
    outputs: tuple[str, ...] | None = None,
    booleans: tuple[str, ...] | None = None,
    cases_axis: str = "columns",
    column_cap: int | None = None,
) -> None:
    """Record an identity-bound comparison of earlier calculation calls."""


def text(*, id: str, content: str) -> None:
    """Place literal review prose; the source parser retains its order."""


def figure(*, id: str, path: str, media_type: str, caption: str, alt: str) -> None:
    """Place a local figure; the source parser captures its asset identity."""


class _NoOpDocumentSection:
    __slots__ = ()

    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> Literal[False]:
        return False


_NOOP_DOCUMENT_SECTION = _NoOpDocumentSection()


def document_section(
    *, id: str, title: str, metadata: dict[str, Any] | None = None
) -> _NoOpDocumentSection:
    """Group one child level of calculation document content."""
    return _NOOP_DOCUMENT_SECTION
