"""Execute captured, preflighted source once; observe inputs, assignments and returns."""

from __future__ import annotations

import argparse
import ast
import builtins
import contextvars
import copy
import errno
import json
import math
import os
import platform
import re
import sys
import types
import uuid
import warnings
import importlib.metadata
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .annotations import ValueType
from .comparison import (
    collect_applicability_outcomes,
    collect_branch_outcomes,
    collect_boolean_outcomes,
    collect_check_outcomes,
    plan_standalone_conditions,
    refresh_standalone_predicate_texts,
    validate_comparison_placements,
)
from .glyphs import qualify_glyphs
from .planner import Planner
from .runtime_support import authored_output_to_stderr, package_version
from .source import (
    numeric_kind,
    Invocation,
    Json,
    SourceError,
    number,
    span,
    syntax_location,
)

ACTIVE: contextvars.ContextVar[Any] = contextvars.ContextVar(
    "cso_execution", default=None
)


_PLAIN_VALUE_TYPES: dict[str, ValueType] = {
    "float": ValueType("float"),
    "int": ValueType("int"),
}

_MAX_SAFE_INT = 9007199254740991
_MIN_SAFE_INT = -9007199254740991
_ISFINITE = math.isfinite
_MISSING = object()
_JSON_ENCODER = json.JSONEncoder(
    ensure_ascii=False, separators=(",", ":"), allow_nan=False
).encode

_JSON_NUMBER_RE = re.compile(r"^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$")

COLLECTABLE_BATCH_ROW_ERROR_CODES: frozenset[str] = frozenset(
    {
        "INPUT_OUT_OF_RANGE",
        "INPUT_CHOICE_INVALID",
        "INPUT_PRECONDITION_FAILED",
        "EXECUTION_FAILED",
        "NON_FINITE_VALUE",
        "EXTERNAL_EXECUTION_FAILED",
    }
)


def _value_type(expected: str | ValueType) -> ValueType:
    if isinstance(expected, ValueType):
        return expected
    return _PLAIN_VALUE_TYPES.get(expected) or ValueType(expected)


@dataclass(frozen=True, slots=True)
class _ParameterSpec:
    index: int
    name: str
    value_type: ValueType
    is_int: bool
    has_default: bool
    default_value: Any
    has_bounds: bool
    gt: int | float | None
    ge: int | float | None
    lt: int | float | None
    le: int | float | None
    has_choices: bool
    int_choices: frozenset[int] | None
    location: Json
    label: str
    unit: str


@dataclass(slots=True)
class _SymbolObserveSpec:
    name: str
    symbol_id: str
    is_int: bool
    obs_index: int
    definition: Json
    definition_kind: str
    definition_location: Json
    valuetree: Json
    invocation_id: str


@dataclass(frozen=True, slots=True)
class _OutputSpec:
    out_index: int
    name: str
    is_int: bool
    record: Json
    value_type: ValueType


@dataclass(slots=True)
class _InvocationRuntime:
    index: int
    fingerprint: str
    parsed_defaults: tuple[tuple[str, int | float], ...]
    parameter_specs: tuple[_ParameterSpec, ...]
    literal_parameter_nodes: tuple[tuple[str, Json, int | float | None, str | None], ...]
    signature_input_names: tuple[str, ...]
    hoisted_constants: tuple[tuple[str, Path, str], ...]
    constant_namespace_checks: tuple[tuple[str, Path, str], ...]
    expected_output_keys: list[str]
    symbol_ids: tuple[str, ...]
    symbol_count: int
    obs_specs: dict[str, _SymbolObserveSpec]
    obs_fast_tuples: dict[str, tuple[int, bool, _SymbolObserveSpec]]
    sig_input_fast_slots: tuple[tuple[int, int, bool, _SymbolObserveSpec], ...]
    hoisted_const_fast_slots: tuple[tuple[int, bool, Any, str, _SymbolObserveSpec], ...]
    output_specs: tuple[_OutputSpec, ...]
    external_record: Json | None
    fn: Any = None
    fast_fn: Any = None


def _declared_number(
    raw: Any,
    expected: str | ValueType,
    *,
    location: Json,
    code: str,
    subject: str,
    choice_stage: str = "execution",
    bounds_stage: str = "execution",
    bounds_label: str | None = None,
    bounds_unit: str = "",
) -> int | float:
    value_type = _value_type(expected)
    return value_type.validate_value(
        raw,
        location=location,
        stage="execution",
        type_code=code,
        subject=subject,
        choice_code="INPUT_CHOICE_INVALID",
        choice_stage=choice_stage,
        bounds_stage=bounds_stage,
        bounds_label=bounds_label,
        bounds_unit=bounds_unit,
    )


def _uses_external_methods(methods: list[Json]) -> bool:
    def content(items: list[Json]) -> bool:
        return any(
            item["kind"] == "external"
            or item["kind"] == "section"
            and content(item["content"])
            for item in items
        )

    def method(plan: Json) -> bool:
        return content(plan["content"]) or any(
            method(helper) for helper in plan["helpers"]
        )

    return any(method(plan) for plan in methods)


class Execution:
    def __init__(
        self,
        source: Path,
        function: str,
        inputs: Json,
        *,
        supports_external: bool = True,
        supports_booleans: bool = True,
        root: Path | None = None,
        batch: bool = False,
    ):
        self.planner = Planner(source, root=root)
        self.root = self.planner.plan(
            self.planner.capture.entry, function, supplied=inputs, batch=batch
        )
        validate_comparison_placements(self.planner)
        plan_standalone_conditions(self.planner)
        self.planner.finalize_module_constants()
        self.external_methods = _uses_external_methods(self.planner.methods)
        self.has_external = bool(self.planner.external_calls) or self.external_methods
        if self.has_external and not supports_external:
            raise SourceError(
                "INCOMPATIBLE_CONTRACT",
                "External functions require an execution consumer supporting protocol 4 and retained call evidence; standalone CSO export is unsupported",
                stage="source",
            )
        def uses_booleans(plan):
            return bool(plan.get("booleans")) or any(
                uses_booleans(helper) for helper in plan.get("helpers", [])
            )

        self.has_booleans = any(
            uses_booleans(method) for method in self.planner.methods
        )
        if self.has_booleans and not supports_booleans:
            raise SourceError(
                "INCOMPATIBLE_CONTRACT",
                "Boolean report values require protocol 5 and retained execution evidence; standalone CSO export is unsupported",
                stage="source",
            )
        qualify_glyphs(self.planner.invocations)
        refresh_standalone_predicate_texts(self.planner)
        self.code = {}
        for module in self.planner.capture.modules.values():
            try:
                self.code[module.path] = compile(
                    self.instrument(module),
                    str(module.path),
                    "exec",
                    dont_inherit=True,
                )
            except SyntaxError as error:
                raise SourceError(
                    "INVALID_SOURCE",
                    f"{module.id}: {error}",
                    location=syntax_location(module.id, module.data, error),
                ) from error
        self.has_standalone_conditions = any(
            invocation.record.get("checks") or invocation.record.get("applicability")
            for invocation in self.planner.invocations
        )
        self.has_comparisons = bool(
            self.planner.methods
            or self.planner.tables
            or self.has_booleans
            or self.has_standalone_conditions
        )
        self.observations: list[Json] = []
        self._observed_ids: set[str] = set()
        self.modules: dict[Path, Json] = {}
        self.adapter_modules: dict[Path, Json] = {}
        self.run_id = str(uuid.uuid4()) if self.has_external else ""
        external_calls_by_id = {
            item["id"]: item for item in self.planner.external_calls
        }
        self._runtime: dict[str, _InvocationRuntime] = {}
        canonical_module_paths = {
            module_path: module_path for module_path in self.planner.capture.modules
        }
        self._resolved_abs_paths: dict[str, Path] = {
            str(requested): canonical_module_paths.get(resolved, resolved)
            for requested, resolved in self.planner.capture.resolutions.items()
        }
        for module_path in self.planner.capture.modules:
            self._resolved_abs_paths[str(module_path)] = module_path
        self._resolved_call_paths: dict[tuple[Path, str], Path] = {}
        external_result_nodes: list[Json] = []
        self._root_inv_index = 0
        total_outputs = 0
        total_symbols = 0
        inv_in_values: list[list[Any]] = []
        inv_in_kinds: list[list[str]] = []
        for inv_index, invocation in enumerate(self.planner.invocations):
            if invocation is self.root:
                self._root_inv_index = inv_index
            definition = self.planner.definitions.get(
                invocation.module.path, invocation.function.name
            )
            local_symbol_ids = {s.cso["id"] for s in invocation.symbols.values()}
            parameter_specs = []
            for param_index, (name, param) in enumerate(invocation.parameters.items()):
                param_def = definition.parameters[name]
                label, unit = param_def.label_and_unit(name)
                vt = param_def.declared.value_type
                b = vt.bounds
                parameter_specs.append(
                    _ParameterSpec(
                        index=param_index,
                        name=name,
                        value_type=vt,
                        is_int=vt.kind == "int",
                        has_default=param_def.default is not None,
                        default_value=(
                            param_def.default_value
                            if param_def.default is not None
                            else _MISSING
                        ),
                        has_bounds=b is not None,
                        gt=b.gt if b is not None else None,
                        ge=b.ge if b is not None else None,
                        lt=b.lt if b is not None else None,
                        le=b.le if b is not None else None,
                        has_choices=vt.choices is not None,
                        int_choices=(
                            frozenset(vt.choices)
                            if vt.choices is not None and vt.kind == "int"
                            else None
                        ),
                        location=span(invocation.module.id, param),
                        label=label,
                        unit=unit,
                    )
                )
            inv_in_values.append([0] * len(parameter_specs))
            inv_in_kinds.append(["f"] * len(parameter_specs))
            parsed_defaults = [
                (name, param_def.default_value)
                for name, param_def in definition.parameters.items()
                if param_def.default is not None
            ]
            literal_parameter_nodes = []
            for binding in invocation.record["inputBindings"]:
                name = binding["parameterName"]
                param_def = definition.parameters[name]
                default_val: int | float | None = (
                    param_def.default_value if param_def.default is not None else None
                )
                default_kind: str | None = (
                    numeric_kind(default_val) if default_val is not None else None
                )
                symbol = invocation.parameter_symbols[name]
                if (
                    symbol.cso["id"] in local_symbol_ids
                    and symbol.cso["valueTree"]["nodes"][0]["mode"] == "LITERAL"
                ):
                    literal_parameter_nodes.append(
                        (
                            name,
                            symbol.cso["valueTree"]["nodes"][0],
                            default_val,
                            default_kind,
                        )
                    )
            obs_specs: dict[str, _SymbolObserveSpec] = {}
            for sym_name, symbol in invocation.symbols.items():
                sym_def = symbol.definition
                obs_specs[sym_name] = _SymbolObserveSpec(
                    name=sym_name,
                    symbol_id=sym_def["symbolId"],
                    is_int=symbol.numeric_type == "int",
                    obs_index=total_symbols,
                    definition=sym_def,
                    definition_kind=sym_def["kind"],
                    definition_location=sym_def["definitionLocation"],
                    valuetree=symbol.cso["valueTree"],
                    invocation_id=invocation.id,
                )
                total_symbols += 1
            output_specs_list: list[_OutputSpec] = []
            for output in invocation.output_records:
                vt = _value_type(
                    definition.outputs[output["name"]].annotation.numeric_type
                )
                output_specs_list.append(
                    _OutputSpec(
                        out_index=total_outputs,
                        name=output["name"],
                        is_int=vt.kind == "int",
                        record=output,
                        value_type=vt,
                    )
                )
                total_outputs += 1
            self._runtime[invocation.id] = _InvocationRuntime(
                index=inv_index,
                fingerprint=definition.fingerprint,
                parsed_defaults=tuple(parsed_defaults),
                parameter_specs=tuple(parameter_specs),
                literal_parameter_nodes=tuple(literal_parameter_nodes),
                signature_input_names=tuple(
                    name
                    for name in invocation.parameters
                    if name in invocation.signature_inputs
                ),
                hoisted_constants=tuple(
                    (var_name, decl.declaring_path, decl.declared_name)
                    for var_name, decl in invocation.hoisted_constants
                ),
                constant_namespace_checks=tuple(
                    (local_name, decl.declaring_path, decl.declared_name)
                    for local_name, (decl, _) in invocation.constant_refs.items()
                ),
                expected_output_keys=list(invocation.outputs),
                symbol_ids=tuple(
                    symbol.cso["id"] for symbol in invocation.symbols.values()
                ),
                symbol_count=len(invocation.symbols),
                obs_specs=obs_specs,
                obs_fast_tuples={},
                sig_input_fast_slots=(),
                hoisted_const_fast_slots=(),
                output_specs=tuple(output_specs_list),
                external_record=external_calls_by_id.get(invocation.id),
            )
            for symbol in invocation.symbols.values():
                if symbol.definition["kind"] == "externalResult":
                    external_result_nodes.append(symbol.cso["valueTree"]["nodes"][0])
            for child in invocation.calls.values():
                if child.call_path is not None:
                    self._resolved_call_paths[
                        (invocation.module.path, child.call_path)
                    ] = child.module.path
        self._inv_in_values: list[list[Any]] = inv_in_values
        self._inv_in_kinds: list[list[str]] = inv_in_kinds
        self._inv_in_values_empty: list[list[Any]] = [
            [0] * len(vals) for vals in inv_in_values
        ]
        self._inv_in_kinds_empty: list[list[str]] = [
            ["f"] * len(kinds) for kinds in inv_in_kinds
        ]
        self._obs_values: list[Any] = [0] * total_symbols
        self._obs_kinds: list[str | None] = [None] * total_symbols
        self._obs_values_empty: list[Any] = [0] * total_symbols
        self._obs_kinds_empty: list[str | None] = [None] * total_symbols
        self._out_values: list[Any] = [0] * total_outputs
        self._out_kinds: list[str] = ["f"] * total_outputs
        self._out_values_empty: list[Any] = [0] * total_outputs
        self._out_kinds_empty: list[str] = ["f"] * total_outputs
        self._packed_obs_index: dict[str, int] = {}
        self._packed_ready = False
        self._batch_fast = False
        self._last_was_fast = False
        self._active_obs_specs: dict[str, _SymbolObserveSpec] | None = None
        self._active_obs_fast: dict[str, tuple[int, bool, _SymbolObserveSpec]] | None = None
        self._active_obs_count = 0
        self._external_result_nodes: tuple[Json, ...] = tuple(external_result_nodes)
        root_definition = self.planner.definitions.get(
            self.root.module.path, self.root.function.name
        )
        self._root_param_order: tuple[str, ...] = tuple(root_definition.parameters)
        self._root_param_set: frozenset[str] = frozenset(self._root_param_order)
        self._root_default_names: frozenset[str] = frozenset(
            name
            for name, param_def in root_definition.parameters.items()
            if param_def.default is not None
        )
        self._root_required_params: frozenset[str] = (
            self._root_param_set - self._root_default_names
        )
        root_param_idx_by_name = {
            spec.name: spec.index
            for spec in self._runtime[self.root.id].parameter_specs
        }
        self._root_param_slots: tuple[tuple[str, int], ...] = tuple(
            (name, root_param_idx_by_name[name]) for name in self._root_param_order
        )
        self._root_param_locations: dict[str, Json] = {
            name: span(self.root.module.id, param_def.node)
            for name, param_def in root_definition.parameters.items()
        }
        self._root_parsed_default_bindings: dict[str, Json] = {}
        for name, param_def in root_definition.parameters.items():
            if param_def.default is not None:
                default_value = param_def.default_value
                assert default_value is not None
                self._root_parsed_default_bindings[name] = {
                    "parameterName": name,
                    "parameterLocation": self._root_param_locations[name],
                    "kind": "parsedDefault",
                    "value": default_value,
                    "defaultLocation": span(self.root.module.id, param_def.default),
                    "numericKind": numeric_kind(default_value),
                }

    def _resolve_call_path(self, parent_path: Path, path: str) -> Path:
        resolved = self._resolved_abs_paths.get(path)
        if resolved is not None:
            return resolved
        resolved = self._resolved_call_paths.get((parent_path, path))
        if resolved is not None:
            return resolved
        return (parent_path.parent / path).resolve()

    def unchanged(self) -> bool:
        return self.planner.unchanged()

    def prepare_packed_layout(self) -> None:
        """Align dense observation indices with the exact base execution observation order."""
        obs_index = {obs["symbolId"]: idx for idx, obs in enumerate(self.observations)}
        self._packed_obs_index = obs_index
        for invocation in self.planner.invocations:
            runtime = self._runtime[invocation.id]
            param_idx_by_name = {
                spec.name: spec.index for spec in runtime.parameter_specs
            }
            fast_map: dict[str, tuple[int, bool, _SymbolObserveSpec]] = {}
            for sym_name, spec in runtime.obs_specs.items():
                idx = obs_index[spec.symbol_id]
                spec.obs_index = idx
                fast_map[sym_name] = (idx, spec.is_int, spec)
            runtime.obs_fast_tuples = fast_map
            runtime.sig_input_fast_slots = tuple(
                (
                    fast_map[name][0],
                    param_idx_by_name[name],
                    fast_map[name][1],
                    fast_map[name][2],
                )
                for name in runtime.signature_input_names
            )
            hoisted_slots: list[tuple[int, bool, Any, str, _SymbolObserveSpec]] = []
            for var_name, decl_path, declared_name in runtime.hoisted_constants:
                decl_ns = self.load_module(self.planner.capture.modules[decl_path])
                val = decl_ns[declared_name]
                kind_char = "i" if type(val) is int else "f"
                idx, is_int, spec = fast_map[var_name]
                hoisted_slots.append((idx, is_int, val, kind_char, spec))
            runtime.hoisted_const_fast_slots = tuple(hoisted_slots)
        self._packed_ready = True
        if not self.has_comparisons and not self.has_external:
            self._reset_run_state(fast_only=False)

    def _reset_dense_state(self) -> None:
        self._obs_kinds[:] = self._obs_kinds_empty
        self._obs_values[:] = self._obs_values_empty
        self._out_values[:] = self._out_values_empty
        self._out_kinds[:] = self._out_kinds_empty
        inv_vals = self._inv_in_values
        inv_vals_empty = self._inv_in_values_empty
        inv_kinds = self._inv_in_kinds
        inv_kinds_empty = self._inv_in_kinds_empty
        for i in range(len(inv_vals)):
            inv_vals[i][:] = inv_vals_empty[i]
            inv_kinds[i][:] = inv_kinds_empty[i]

    def _reset_run_state(self, *, fast_only: bool = False) -> None:
        if self._packed_ready:
            self._reset_dense_state()
        if fast_only:
            return
        self.observations.clear()
        self._observed_ids.clear()
        if self.adapter_modules:
            for namespace in self.adapter_modules.values():
                sys.modules.pop(namespace["__name__"], None)
            self.adapter_modules.clear()
        if self.has_external:
            self.run_id = str(uuid.uuid4())
        for invocation in self.planner.invocations:
            invocation.record["resolvedInputs"] = {}
            invocation.record["resolvedInputKinds"] = {}
            runtime = self._runtime[invocation.id]
            for binding in invocation.record["inputBindings"]:
                if binding["kind"] == "entrySupplied":
                    binding.pop("value", None)
                    binding.pop("numericKind", None)
            for _, node, default_val, default_kind in runtime.literal_parameter_nodes:
                literal_obj = node["literal"]
                if default_val is not None and default_kind is not None:
                    literal_obj["value"] = default_val
                    literal_obj["numericKind"] = default_kind
                else:
                    literal_obj["value"] = 0
                    literal_obj["numericKind"] = "int"
            for symbol in invocation.symbols.values():
                symbol.cso["valueTree"].pop("result", None)
            for output in invocation.output_records:
                output.pop("value", None)
                output.pop("numericKind", None)
        if self.has_external:
            for call in self.planner.external_calls:
                call["inputs"] = []
                call["outputs"] = []
                call["warnings"] = []
            for node in self._external_result_nodes:
                node["literal"] = {
                    "kind": "number",
                    "value": 0,
                    "numericKind": "int",
                }

    def _configure_root_bindings(self, supplied_names: frozenset[str]) -> None:
        bindings: list[Json] = []
        for name in self._root_param_order:
            if name in supplied_names:
                bindings.append(
                    {
                        "parameterName": name,
                        "parameterLocation": self._root_param_locations[name],
                        "kind": "entrySupplied",
                    }
                )
            else:
                bindings.append(dict(self._root_parsed_default_bindings[name]))
        self.root.record["inputBindings"] = bindings

    def run_root(self, inputs: Json) -> Json:
        self._reset_run_state()
        self._last_was_fast = False
        try:
            supplied = {
                name: number(value, stage="usage") for name, value in inputs.items()
            }
            return self.run(self.root, supplied)
        except BaseException:
            self._reset_run_state()
            raise

    def run_batch_row(self, inputs: Json, *, fast_packed: bool = False) -> Json:
        input_keys = inputs.keys()
        if not (
            input_keys <= self._root_param_set
            and self._root_required_params <= input_keys
        ):
            unknown = input_keys - self._root_param_set
            missing = self._root_required_params - input_keys
            raise SourceError(
                "INVALID_INPUTS",
                f"{self.root.module.id}:{self.root.function.name}: unknown inputs {sorted(unknown)}; missing inputs {sorted(missing)}",
                location=span(self.root.module.id, self.root.function),
                related=[span(self.root.module.id, self.root.function)],
                stage="usage",
            )
        use_fast = (
            fast_packed
            and self._packed_ready
            and not self.has_comparisons
            and not self.has_external
        )
        self._reset_run_state(fast_only=use_fast)
        if not use_fast:
            self._configure_root_bindings(frozenset(inputs))
        self._batch_fast = use_fast
        self._last_was_fast = use_fast
        try:
            if use_fast:
                for value in inputs.values():
                    t = type(value)
                    if t is float:
                        if not _ISFINITE(value):
                            number(value, stage="usage")
                    elif t is int:
                        if not (_MIN_SAFE_INT <= value <= _MAX_SAFE_INT):
                            number(value, stage="usage")
                    else:
                        number(value, stage="usage")
                return self.run(self.root, inputs)
            supplied = {
                name: number(value, stage="usage") for name, value in inputs.items()
            }
            return self.run(self.root, supplied)
        except BaseException:
            self._reset_run_state(fast_only=use_fast)
            raise
        finally:
            self._batch_fast = False

    def instrument(self, module):
        selected = {
            inv.function.name
            for inv in self.planner.invocations
            if inv.module.path == module.path
        }
        tree = copy.deepcopy(module.tree)

        class Observer(ast.NodeTransformer):
            def visit_Assert(self, node):
                # A call survives Python -O; authored preconditions are never optional.
                hook = ast.Expr(
                    value=ast.Call(
                        func=ast.Name(id="__cso_require_input__", ctx=ast.Load()),
                        args=[
                            node.test,
                            node.msg,
                            ast.Constant(module.id),
                            ast.Constant(node.lineno),
                        ],
                        keywords=[],
                    )
                )
                return ast.copy_location(hook, node)

            def visit_AnnAssign(self, node):
                hook = ast.Expr(
                    value=ast.Call(
                        func=ast.Name(id="__cso_observe__", ctx=ast.Load()),
                        args=[
                            ast.Constant(value=node.target.id),
                            ast.Name(id=node.target.id, ctx=ast.Load()),
                        ],
                        keywords=[],
                    )
                )
                return [node, ast.copy_location(hook, node)]

        for node in tree.body:
            if isinstance(node, ast.FunctionDef) and node.name in selected:
                Observer().generic_visit(node)
        return ast.fix_missing_locations(tree)

    @staticmethod
    def require_input(predicate: bool, message: str, module_id: str, line: int) -> None:
        if not predicate:
            raise SourceError(
                "INPUT_PRECONDITION_FAILED",
                message,
                stage="execution",
                location={
                    "moduleId": module_id,
                    "start": {"line": line, "column": 0},
                    "end": {"line": line, "column": 0},
                },
            )

    def observe(self, name: str, raw: Any) -> None:
        if self._batch_fast:
            fast_specs = self._active_obs_fast
            if fast_specs is None:
                raise SourceError(
                    "INVALID_OBSERVATION",
                    "Observation outside its captured invocation",
                    stage="execution",
                )
            idx, is_int, spec = fast_specs[name]
            obs_kinds = self._obs_kinds
            if obs_kinds[idx] is not None:
                raise SourceError(
                    "DUPLICATE_OBSERVATION",
                    "An annotated assignment executed more than once",
                    stage="execution",
                )
            t = type(raw)
            if t is float:
                if not is_int and _ISFINITE(raw):
                    self._obs_values[idx] = raw
                    obs_kinds[idx] = "f"
                    self._active_obs_count += 1
                    return
            elif t is int:
                if _MIN_SAFE_INT <= raw <= _MAX_SAFE_INT:
                    self._obs_values[idx] = raw
                    obs_kinds[idx] = "i"
                    self._active_obs_count += 1
                    return
            _declared_number(
                raw,
                "int" if is_int else "float",
                location=spec.definition_location,
                code="SYMBOL_TYPE_MISMATCH",
                subject=f"Symbol {name!r}",
            )
            return

        specs = self._active_obs_specs
        if specs is None:
            active = ACTIVE.get()
            if active is None or active[0] is not self:
                raise SourceError(
                    "INVALID_OBSERVATION",
                    "Observation outside its captured invocation",
                    stage="execution",
                )
            specs = self._runtime[active[1].id].obs_specs
        spec = specs[name]
        symbol_id = spec.symbol_id
        if symbol_id in self._observed_ids:
            raise SourceError(
                "DUPLICATE_OBSERVATION",
                "An annotated assignment executed more than once",
                stage="execution",
            )
        t = type(raw)
        if t is float and not spec.is_int and _ISFINITE(raw):
            value: int | float = raw
            kind = "float"
        elif t is int and _MIN_SAFE_INT <= raw <= _MAX_SAFE_INT:
            value = raw
            kind = "int"
        else:
            value = _declared_number(
                raw,
                "int" if spec.is_int else "float",
                location=spec.definition_location,
                code="SYMBOL_TYPE_MISMATCH",
                subject=f"Symbol {name!r}",
            )
            kind = numeric_kind(value)
        self._observed_ids.add(symbol_id)
        self.observations.append(
            {
                "symbolId": symbol_id,
                "kind": spec.definition_kind,
                "definitionLocation": spec.definition_location,
                "invocationId": spec.invocation_id,
                "value": value,
                "numericKind": kind,
            }
        )
        spec.valuetree["result"] = {
            "kind": "number",
            "value": value,
            "numericKind": kind,
        }

    def load_module(self, module):
        if module.path in self.modules:
            return self.modules[module.path]
        namespace = {
            "__name__": "_cso_captured_module",
            "__file__": str(module.path),
            "__cso_observe__": self.observe,
            "__cso_require_input__": self.require_input,
        }
        self.modules[module.path] = namespace

        def imported(name, globals=None, locals=None, fromlist=(), level=0):
            target = module.local_imports.get((level, name))
            if target is not None:
                dependency = self.planner.capture.modules[target]
                proxy = types.ModuleType(name)
                proxy.__dict__.update(self.load_module(dependency))
                return proxy
            return builtins.__import__(name, globals, locals, fromlist, level)

        namespace["__builtins__"] = {**vars(builtins), "__import__": imported}
        try:
            exec(
                self.code[module.path], namespace
            )  # noqa: S102 - preflighted, captured trusted local source
        except BaseException:
            self.modules.pop(module.path, None)
            raise
        return namespace

    def run(self, invocation: Invocation, inputs: Json) -> Json:
        if self._batch_fast:
            try:
                return self._run_fast(invocation, inputs)
            except SourceError as error:
                chain = []
                current = invocation
                while current.parent is not None:
                    chain.insert(0, current.record["callSite"])
                    current = current.parent
                if len(error.diagnostic.get("callChain", [])) < len(chain):
                    error.diagnostic["callChain"] = chain
                if chain:
                    related = error.diagnostic.setdefault("relatedLocations", [])
                    if chain[-1] not in related:
                        related.append(chain[-1])
                error.diagnostic.setdefault("invocationId", invocation.id)
                error.diagnostic.setdefault(
                    "location", span(invocation.module.id, invocation.function)
                )
                raise
        outermost = False
        if self.has_external:
            active = ACTIVE.get()
            outermost = active is None or active[0] is not self
        try:
            return self._run(invocation, inputs)
        except SourceError as error:
            chain = []
            current = invocation
            while current.parent is not None:
                chain.insert(0, current.record["callSite"])
                current = current.parent
            if len(error.diagnostic.get("callChain", [])) < len(chain):
                error.diagnostic["callChain"] = chain
            if chain:
                related = error.diagnostic.setdefault("relatedLocations", [])
                if chain[-1] not in related:
                    related.append(chain[-1])
            error.diagnostic.setdefault("invocationId", invocation.id)
            error.diagnostic.setdefault(
                "location", span(invocation.module.id, invocation.function)
            )
            raise
        finally:
            if outermost and self.adapter_modules:
                for namespace in self.adapter_modules.values():
                    sys.modules.pop(namespace["__name__"], None)
                self.adapter_modules.clear()

    def _run_fast(self, invocation: Invocation, inputs: Json) -> Json:
        runtime = self._runtime[invocation.id]
        inv_idx = runtime.index
        inv_vals = self._inv_in_values[inv_idx]
        inv_kinds = self._inv_in_kinds[inv_idx]
        parameter_stage = "usage" if invocation is self.root else "execution"
        call_kwargs: Json = {}
        for spec in runtime.parameter_specs:
            raw = inputs.get(spec.name, _MISSING)
            if raw is _MISSING:
                raw = spec.default_value
            t = type(raw)
            valid = False
            kind_char = "f"
            if t is float:
                if not spec.is_int and _ISFINITE(raw):
                    valid = True
                    kind_char = "f"
            elif t is int:
                if _MIN_SAFE_INT <= raw <= _MAX_SAFE_INT:
                    valid = True
                    kind_char = "i"
            if valid and spec.has_choices:
                valid = (
                    spec.int_choices is not None
                    and kind_char == "i"
                    and raw in spec.int_choices
                )
            elif valid and spec.has_bounds:
                if (
                    (spec.gt is not None and not (raw > spec.gt))
                    or (spec.ge is not None and not (raw >= spec.ge))
                    or (spec.lt is not None and not (raw < spec.lt))
                    or (spec.le is not None and not (raw <= spec.le))
                ):
                    valid = False
            if valid:
                val: int | float = raw
            else:
                if raw is _MISSING:
                    # Preserve exact KeyError -> EXECUTION_FAILED behavior if missing
                    raw = inputs[spec.name]
                val = _declared_number(
                    raw,
                    spec.value_type,
                    location=spec.location,
                    code="INPUT_TYPE_MISMATCH",
                    subject=f"Parameter {spec.name!r}",
                    choice_stage=parameter_stage,
                    bounds_stage=parameter_stage,
                    bounds_label=spec.label,
                    bounds_unit=spec.unit,
                )
                kind_char = "i" if type(val) is int else "f"
            inv_vals[spec.index] = val
            inv_kinds[spec.index] = kind_char
            call_kwargs[spec.name] = val

        token = ACTIVE.set((self, invocation, iter(invocation.calls.values())))
        prev_obs_fast = self._active_obs_fast
        prev_obs_count = self._active_obs_count
        self._active_obs_fast = runtime.obs_fast_tuples
        self._active_obs_count = 0
        try:
            fn = runtime.fast_fn
            if fn is None or invocation.module.path not in self.modules:
                try:
                    namespace = self.load_module(invocation.module)
                except SourceError:
                    raise
                except Exception as error:
                    raise SourceError(
                        "MODULE_LOAD_FAILED",
                        f"{type(error).__name__}: {error}",
                        stage="source",
                        location=span(invocation.module.id, invocation.function),
                        invocationId=invocation.id,
                    ) from error
                loaded = namespace[invocation.function.name]
                runtime.fn = loaded
                fn = (
                    getattr(loaded, "__wrapped__", loaded)
                    if hasattr(loaded, "__calculation_source__")
                    else loaded
                )
                runtime.fast_fn = fn
            obs_values = self._obs_values
            obs_kinds = self._obs_kinds
            sig_count = 0
            for obs_idx, param_idx, is_int, sig_spec in runtime.sig_input_fast_slots:
                if obs_kinds[obs_idx] is not None:
                    raise SourceError(
                        "DUPLICATE_OBSERVATION",
                        "An annotated assignment executed more than once",
                        stage="execution",
                    )
                sval = inv_vals[param_idx]
                skind = inv_kinds[param_idx]
                if is_int and skind != "i":
                    _declared_number(
                        sval,
                        "int",
                        location=sig_spec.definition_location,
                        code="SYMBOL_TYPE_MISMATCH",
                        subject=f"Symbol {sig_spec.name!r}",
                    )
                obs_values[obs_idx] = sval
                obs_kinds[obs_idx] = skind
                sig_count += 1
            for obs_idx, is_int, cval, ckind, cspec in runtime.hoisted_const_fast_slots:
                if obs_kinds[obs_idx] is not None:
                    raise SourceError(
                        "DUPLICATE_OBSERVATION",
                        "An annotated assignment executed more than once",
                        stage="execution",
                    )
                if is_int and ckind != "i":
                    _declared_number(
                        cval,
                        "int",
                        location=cspec.definition_location,
                        code="SYMBOL_TYPE_MISMATCH",
                        subject=f"Symbol {cspec.name!r}",
                    )
                obs_values[obs_idx] = cval
                obs_kinds[obs_idx] = ckind
                sig_count += 1
            self._active_obs_count = sig_count
            result = fn(**call_kwargs)
            if type(result) is not dict or list(result) != runtime.expected_output_keys:
                raise SourceError(
                    "INVALID_RETURN_KEYS",
                    "Returned keys differ from public output declarations",
                    stage="execution",
                    location=span(invocation.module.id, invocation.function),
                )
            if self._active_obs_count != runtime.symbol_count:
                raise SourceError(
                    "MISSING_OBSERVATION",
                    "An annotated assignment was not observed",
                    stage="execution",
                )
            out_values = self._out_values
            out_kinds = self._out_kinds
            for out_spec in runtime.output_specs:
                raw_out = result[out_spec.name]
                t = type(raw_out)
                if t is float:
                    if not out_spec.is_int and _ISFINITE(raw_out):
                        out_values[out_spec.out_index] = raw_out
                        out_kinds[out_spec.out_index] = "f"
                        continue
                elif t is int:
                    if _MIN_SAFE_INT <= raw_out <= _MAX_SAFE_INT:
                        out_values[out_spec.out_index] = raw_out
                        out_kinds[out_spec.out_index] = "i"
                        continue
                out_val = _declared_number(
                    raw_out,
                    out_spec.value_type,
                    location=out_spec.record["location"],
                    code="OUTPUT_TYPE_MISMATCH",
                    subject=f"Output {out_spec.name!r}",
                )
                out_values[out_spec.out_index] = out_val
                out_kinds[out_spec.out_index] = "i" if type(out_val) is int else "f"
            return result
        except SourceError:
            raise
        except Exception as error:
            raise SourceError(
                "EXECUTION_FAILED",
                f"{type(error).__name__}: {error}",
                stage="execution",
                location=span(invocation.module.id, invocation.function),
                invocationId=invocation.id,
            ) from error
        finally:
            self._active_obs_fast = prev_obs_fast
            self._active_obs_count = prev_obs_count
            ACTIVE.reset(token)

    def _run(self, invocation: Invocation, inputs: Json) -> Json:
        runtime = self._runtime[invocation.id]
        resolved = dict(inputs)
        for name, default_value in runtime.parsed_defaults:
            if name not in resolved:
                resolved[name] = default_value
        parameter_stage = "usage" if invocation is self.root else "execution"
        resolved_inputs: Json = {}
        resolved_kinds: Json = {}
        for spec in runtime.parameter_specs:
            raw = resolved[spec.name]
            t = type(raw)
            valid = False
            if t is float:
                if not spec.is_int and _ISFINITE(raw):
                    valid = True
            elif t is int:
                if _MIN_SAFE_INT <= raw <= _MAX_SAFE_INT:
                    valid = True
            if valid and spec.has_choices:
                valid = (
                    spec.int_choices is not None
                    and t is int
                    and raw in spec.int_choices
                )
            elif valid and spec.has_bounds:
                if (
                    (spec.gt is not None and not (raw > spec.gt))
                    or (spec.ge is not None and not (raw >= spec.ge))
                    or (spec.lt is not None and not (raw < spec.lt))
                    or (spec.le is not None and not (raw <= spec.le))
                ):
                    valid = False
            if valid:
                validated: int | float = raw
            else:
                validated = _declared_number(
                    raw,
                    spec.value_type,
                    location=spec.location,
                    code="INPUT_TYPE_MISMATCH",
                    subject=f"Parameter {spec.name!r}",
                    choice_stage=parameter_stage,
                    bounds_stage=parameter_stage,
                    bounds_label=spec.label,
                    bounds_unit=spec.unit,
                )
            resolved_inputs[spec.name] = validated
            resolved_kinds[spec.name] = "int" if type(validated) is int else "float"
        invocation.record["resolvedInputs"] = resolved_inputs
        invocation.record["resolvedInputKinds"] = resolved_kinds
        for binding in invocation.record["inputBindings"]:
            if binding["kind"] == "entrySupplied":
                name = binding["parameterName"]
                binding["value"] = resolved_inputs[name]
                binding["numericKind"] = resolved_kinds[name]
        for name, node, _, _ in runtime.literal_parameter_nodes:
            literal_obj = node["literal"]
            literal_obj["value"] = resolved_inputs[name]
            literal_obj["numericKind"] = resolved_kinds[name]
        token = ACTIVE.set((self, invocation, iter(invocation.calls.values())))
        prev_obs_specs = self._active_obs_specs
        self._active_obs_specs = runtime.obs_specs
        try:
            module = invocation.module
            fn = runtime.fn
            if invocation.external:
                if module.path not in self.modules:
                    try:
                        self.load_module(module)
                    except SourceError:
                        raise
                    except Exception as error:
                        raise SourceError(
                            "MODULE_LOAD_FAILED",
                            f"{type(error).__name__}: {error}",
                            stage="source",
                            location=span(module.id, invocation.function),
                            invocationId=invocation.id,
                        ) from error
            elif fn is None or module.path not in self.modules:
                try:
                    namespace = self.load_module(module)
                except SourceError:
                    raise
                except Exception as error:
                    raise SourceError(
                        "MODULE_LOAD_FAILED",
                        f"{type(error).__name__}: {error}",
                        stage="source",
                        location=span(module.id, invocation.function),
                        invocationId=invocation.id,
                    ) from error
                fn = namespace[invocation.function.name]
                runtime.fn = fn
            for var_name, decl_path, declared_name in runtime.hoisted_constants:
                decl_ns = self.load_module(self.planner.capture.modules[decl_path])
                self.observe(var_name, decl_ns[declared_name])
            if runtime.constant_namespace_checks and module.path in self.modules:
                inv_ns = self.modules[module.path]
                for local_name, decl_path, declared_name in runtime.constant_namespace_checks:
                    decl_ns = self.load_module(self.planner.capture.modules[decl_path])
                    if local_name not in inv_ns or inv_ns[local_name] != decl_ns[declared_name] or type(inv_ns[local_name]) is not type(decl_ns[declared_name]):
                        raise SourceError(
                            "CONSTANT_MISMATCH",
                            f"Imported constant {local_name!r} does not match its declared value",
                            stage="execution",
                            location=span(module.id, invocation.function),
                        )
            for name in runtime.signature_input_names:
                self.observe(name, resolved[name])
            result = (
                self.run_external(invocation, resolved)
                if invocation.external
                else fn(**resolved)
            )
            if type(result) is not dict or list(result) != runtime.expected_output_keys:
                raise SourceError(
                    "INVALID_RETURN_KEYS",
                    "Returned keys differ from public output declarations",
                    stage="execution",
                    location=span(module.id, invocation.function),
                )
            observed_ids = self._observed_ids
            if any(
                symbol_id not in observed_ids for symbol_id in runtime.symbol_ids
            ):
                raise SourceError(
                    "MISSING_OBSERVATION",
                    "An annotated assignment was not observed",
                    stage="execution",
                )
            for out_spec in runtime.output_specs:
                output = out_spec.record
                raw_out = result[out_spec.name]
                t = type(raw_out)
                if t is float and not out_spec.is_int and _ISFINITE(raw_out):
                    output["value"] = raw_out
                    output["numericKind"] = "float"
                elif t is int and _MIN_SAFE_INT <= raw_out <= _MAX_SAFE_INT:
                    output["value"] = raw_out
                    output["numericKind"] = "int"
                else:
                    output_value = _declared_number(
                        raw_out,
                        out_spec.value_type,
                        location=output["location"],
                        code="OUTPUT_TYPE_MISMATCH",
                        subject=f"Output {out_spec.name!r}",
                    )
                    output["value"] = output_value
                    output["numericKind"] = numeric_kind(output_value)
            return result
        except SourceError:
            raise
        except Exception as error:
            raise SourceError(
                "EXECUTION_FAILED",
                f"{type(error).__name__}: {error}",
                stage="execution",
                location=span(invocation.module.id, invocation.function),
                invocationId=invocation.id,
            ) from error
        finally:
            self._active_obs_specs = prev_obs_specs
            ACTIVE.reset(token)

    def run_external(self, invocation: Invocation, inputs: Json) -> Json:
        external = invocation.external
        record = self._runtime[invocation.id].external_record
        assert record is not None
        captured_warnings: list[warnings.WarningMessage] = []
        try:
            with warnings.catch_warnings(record=True) as captured_warnings:
                warnings.simplefilter("always")
                namespace = self.adapter_modules.get(external.path)
                if namespace is None:
                    module_name = f"_cso_external_{self.run_id.replace('-', '')}_{len(self.adapter_modules)}"
                    adapter_module = types.ModuleType(module_name)
                    adapter_module.__file__ = str(external.path)
                    namespace = adapter_module.__dict__
                    sys.modules[module_name] = adapter_module
                    self.adapter_modules[external.path] = namespace
                    # This is the exact captured adapter, never a new disk read.
                    exec(self.code[external.path], namespace)
                target = namespace.get(external.function)
                if not callable(target):
                    raise SourceError(
                        "MISSING_EXTERNAL_CALLABLE",
                        f"Missing callable {external.function!r}",
                        stage="execution",
                    )
                raw = target(**invocation.record["resolvedInputs"])
                warnings_list = [
                    f"{item.category.__name__}: {item.message}"
                    for item in captured_warnings
                ]
            if type(raw) in (int, float) and len(external.outputs) == 1:
                raw = {next(iter(external.outputs)): raw}
            if type(raw) is not dict or raw.keys() != external.outputs.keys():
                raise SourceError(
                    "INVALID_EXTERNAL_OUTPUTS",
                    "Adapter must return a native scalar for one output or a dictionary with exactly the declared output names",
                    stage="execution",
                )
            validated_outputs: list[tuple[str, Any, Any, int | float, str]] = []
            for name, declared in external.outputs.items():
                symbol = invocation.outputs[name]
                value = _declared_number(
                    raw[name],
                    declared.value_type,
                    location=record["callSite"],
                    code="EXTERNAL_OUTPUT_TYPE_MISMATCH",
                    subject=f"External output {name!r}",
                )
                validated_outputs.append(
                    (name, declared, symbol, value, numeric_kind(value))
                )
            record["warnings"] = warnings_list
            record["inputs"] = [
                {
                    "name": name,
                    "symbolId": invocation.parameter_symbols[name].cso["id"],
                    "numericType": declared.numeric_type,
                    "value": invocation.record["resolvedInputs"][name],
                    "numericKind": invocation.record["resolvedInputKinds"][name],
                }
                for name, declared in external.inputs.items()
            ]
            result = {}
            record["outputs"] = []
            for name, declared, symbol, value, kind in validated_outputs:
                result[name] = value
                self.observe(symbol.name, value)
                symbol.cso["valueTree"]["nodes"][0]["literal"] = {
                    "kind": "number",
                    "value": value,
                    "numericKind": kind,
                }
                record["outputs"].append(
                    {
                        "name": name,
                        "symbolId": symbol.cso["id"],
                        "numericType": declared.numeric_type,
                        "value": value,
                        "numericKind": kind,
                    }
                )
            return result
        except (Exception, SystemExit) as error:
            warning_diagnostics = [
                {
                    "code": "EXTERNAL_WARNING",
                    "message": f"{record['adapter']['moduleId']}:{external.function}: {item.category.__name__}: {item.message}",
                    "stage": "execution",
                    "location": record["callSite"],
                    "invocationId": invocation.id,
                }
                for item in captured_warnings
            ]
            if isinstance(error, SourceError):
                error.additional_diagnostics.extend(warning_diagnostics)
                error.diagnostic.setdefault("location", record["callSite"])
                error.diagnostic.setdefault("invocationId", invocation.id)
                error.diagnostic["message"] = (
                    f"{record['adapter']['moduleId']}:{external.function}: {error.diagnostic['message']}"
                )
                error.args = (error.diagnostic["message"],)
                raise
            failure = SourceError(
                "EXTERNAL_EXECUTION_FAILED",
                f"{record['adapter']['moduleId']}:{external.function}: {type(error).__name__}: {error}",
                stage="execution",
                location=record["callSite"],
                invocationId=invocation.id,
            )
            failure.additional_diagnostics.extend(warning_diagnostics)
            raise failure from error

    def build_response(self) -> Json:
        root = self.root
        capture = self.planner.capture
        manifest = capture.manifest()
        source_hash = next(
            m["sha256"] for m in manifest if m["moduleId"] == root.module.id
        )
        execution = {
            "authoring": {
                "version": "2",
                "parameters": [
                    p for inv in self.planner.invocations for p in inv.parameters_v2
                ],
                "uses": [use for inv in self.planner.invocations for use in inv.uses],
                "outputDeclarations": [
                    {
                        k: v
                        for k, v in output.items()
                        if k not in {"value", "numericKind"}
                    }
                    for inv in self.planner.invocations
                    for output in inv.output_records
                ],
                "outputs": [
                    output
                    for inv in self.planner.invocations
                    for output in inv.output_records
                ],
            },
            "cso": {
                "schemaVersion": "1.0.0",
                "title": root.calculation["title"],
                "source": {
                    "id": root.calculation["id"],
                    "metadata": root.calculation.get("metadata", {}),
                },
                "rootSectionIds": [root.section["id"]],
                "sections": self.planner.sections,
            },
            "entry": {
                "moduleId": root.module.id,
                "sourceHash": source_hash,
                "function": root.function.name,
                "invocationId": "root",
                "resolvedInputs": root.record["resolvedInputs"],
                "resolvedInputKinds": root.record["resolvedInputKinds"],
            },
            "sourceManifest": manifest,
            "sourceClosureHash": capture.closure_hash(),
            "invocations": [inv.record for inv in self.planner.invocations],
            "observations": self.observations,
            "assets": list(self.planner.assets.values()),
            "versions": versions(),
        }
        protocol = "2"
        if self.planner.methods or self.planner.tables:
            protocol = "3"
            execution["cso"]["schemaVersion"] = "1.1.0"
            if self.planner.methods:
                execution["methods"] = self.planner.methods
            if self.planner.tables:
                execution["tables"] = self.planner.tables
            outcomes = collect_branch_outcomes(self.planner)
            if outcomes:
                execution["branchOutcomes"] = outcomes
        check_outcomes = collect_check_outcomes(self.planner)
        if check_outcomes:
            execution["checkOutcomes"] = check_outcomes
        applicability_outcomes = collect_applicability_outcomes(self.planner)
        if applicability_outcomes:
            execution["applicabilityOutcomes"] = applicability_outcomes
        if self.has_external:
            protocol = "4"
            execution["cso"]["schemaVersion"] = "1.2.0"
            if self.external_methods:
                execution["cso"]["source"]["externalMethods"] = True
            execution["externalCalls"] = self.planner.external_calls
            execution["runId"] = self.run_id
            execution["environment"] = {
                "pythonVersion": platform.python_version(),
                "pythonImplementation": platform.python_implementation(),
                "distributions": sorted(
                    [
                        [item.metadata["Name"], item.version]
                        for item in importlib.metadata.distributions()
                        if item.metadata["Name"]
                    ],
                    key=lambda item: (item[0].lower(), item[1]),
                ),
            }
        if self.has_booleans:
            protocol = "5"
            execution["cso"]["schemaVersion"] = "1.3.0"
            boolean_outcomes = collect_boolean_outcomes(self.planner)
            if boolean_outcomes:
                execution["booleanOutcomes"] = boolean_outcomes
        return {
            "protocolVersion": protocol,
            "ok": True,
            "diagnostics": [],
            "execution": execution,
        }

    def build_row_delta(
        self,
        row_supplied_keys: frozenset[str],
        base_supplied_keys: frozenset[str],
    ) -> Json:
        root = self.root
        include_root_bindings = row_supplied_keys != base_supplied_keys
        invocations: list[Json] = []
        for inv in self.planner.invocations:
            item: Json = {
                "id": inv.id,
                "resolvedInputs": dict(inv.record["resolvedInputs"]),
                "resolvedInputKinds": dict(inv.record["resolvedInputKinds"]),
            }
            if include_root_bindings and inv is root:
                item["inputBindings"] = [
                    dict(binding) for binding in inv.record["inputBindings"]
                ]
            invocations.append(item)
        delta: Json = {
            "entry": {
                "resolvedInputs": dict(root.record["resolvedInputs"]),
                "resolvedInputKinds": dict(root.record["resolvedInputKinds"]),
            },
            "invocations": invocations,
            "observations": [
                {
                    "symbolId": obs["symbolId"],
                    "value": obs["value"],
                    "numericKind": obs["numericKind"],
                }
                for obs in self.observations
            ],
            "outputs": [
                {
                    "invocationId": output["invocationId"],
                    "name": output["name"],
                    "value": output["value"],
                    "numericKind": output["numericKind"],
                }
                for inv in self.planner.invocations
                for output in inv.output_records
            ],
        }
        if self.planner.methods or self.planner.tables:
            outcomes = collect_branch_outcomes(self.planner)
            if outcomes:
                delta["branchOutcomes"] = outcomes
        check_outcomes = collect_check_outcomes(self.planner)
        if check_outcomes:
            delta["checkOutcomes"] = check_outcomes
        applicability_outcomes = collect_applicability_outcomes(self.planner)
        if applicability_outcomes:
            delta["applicabilityOutcomes"] = applicability_outcomes
        if self.has_external:
            delta["runId"] = self.run_id
            delta["externalCalls"] = [
                {
                    "id": call["id"],
                    "inputs": [dict(entry) for entry in call["inputs"]],
                    "outputs": [dict(entry) for entry in call["outputs"]],
                    "warnings": list(call["warnings"]),
                }
                for call in self.planner.external_calls
            ]
        if self.has_booleans:
            boolean_outcomes = collect_boolean_outcomes(self.planner)
            if boolean_outcomes:
                delta["booleanOutcomes"] = boolean_outcomes
        return delta

    def build_packed_row_delta(
        self,
        row_supplied_keys: frozenset[str],
        base_supplied_keys: frozenset[str],
    ) -> Json:
        include_root_bindings = row_supplied_keys != base_supplied_keys
        if self._last_was_fast:
            delta: Json = {
                "iv": [vals[:] for vals in self._inv_in_values],
                "ik": ["".join(kinds) for kinds in self._inv_in_kinds],
                "ov": self._obs_values[:],
                "ok": "".join(self._obs_kinds),  # type: ignore[arg-type]
                "uv": self._out_values[:],
                "uk": "".join(self._out_kinds),
            }
            if include_root_bindings:
                root_vals = self._inv_in_values[self._root_inv_index]
                root_kinds = self._inv_in_kinds[self._root_inv_index]
                rb: list[Json] = []
                for name, idx in self._root_param_slots:
                    if name in row_supplied_keys:
                        rb.append(
                            {
                                "parameterName": name,
                                "parameterLocation": self._root_param_locations[name],
                                "kind": "entrySupplied",
                                "value": root_vals[idx],
                                "numericKind": (
                                    "int" if root_kinds[idx] == "i" else "float"
                                ),
                            }
                        )
                    else:
                        rb.append(dict(self._root_parsed_default_bindings[name]))
                delta["rb"] = rb
            return delta

        iv: list[list[int | float]] = []
        ik: list[str] = []
        for inv in self.planner.invocations:
            rt = self._runtime[inv.id]
            res_in = inv.record["resolvedInputs"]
            res_k = inv.record["resolvedInputKinds"]
            iv.append([res_in[spec.name] for spec in rt.parameter_specs])
            ik.append(
                "".join(
                    "i" if res_k[spec.name] == "int" else "f"
                    for spec in rt.parameter_specs
                )
            )
        obs_count = len(self._packed_obs_index)
        ov: list[Any] = [0] * obs_count
        ok_chars: list[str] = ["f"] * obs_count
        obs_index = self._packed_obs_index
        for obs in self.observations:
            pos = obs_index[obs["symbolId"]]
            ov[pos] = obs["value"]
            ok_chars[pos] = "i" if obs["numericKind"] == "int" else "f"
        uv: list[int | float] = []
        uk_chars: list[str] = []
        for inv in self.planner.invocations:
            for output in inv.output_records:
                uv.append(output["value"])
                uk_chars.append("i" if output["numericKind"] == "int" else "f")
        delta = {
            "iv": iv,
            "ik": ik,
            "ov": ov,
            "ok": "".join(ok_chars),
            "uv": uv,
            "uk": "".join(uk_chars),
        }
        if include_root_bindings:
            delta["rb"] = [dict(b) for b in self.root.record["inputBindings"]]
        if self.planner.methods or self.planner.tables:
            outcomes = collect_branch_outcomes(self.planner)
            if outcomes:
                delta["br"] = outcomes
        check_outcomes = collect_check_outcomes(self.planner)
        if check_outcomes:
            delta["ck"] = check_outcomes
        applicability_outcomes = collect_applicability_outcomes(self.planner)
        if applicability_outcomes:
            delta["ap"] = applicability_outcomes
        if self.has_external:
            delta["rid"] = self.run_id
            delta["ex"] = [
                [
                    [entry["value"] for entry in call["inputs"]],
                    "".join(
                        "i" if entry["numericKind"] == "int" else "f"
                        for entry in call["inputs"]
                    ),
                    [entry["value"] for entry in call["outputs"]],
                    "".join(
                        "i" if entry["numericKind"] == "int" else "f"
                        for entry in call["outputs"]
                    ),
                    list(call["warnings"]),
                ]
                for call in self.planner.external_calls
            ]
        if self.has_booleans:
            boolean_outcomes = collect_boolean_outcomes(self.planner)
            if boolean_outcomes:
                delta["bl"] = boolean_outcomes
        return delta

    def response(self) -> Json:
        self.run(self.root, self.root.record["resolvedInputs"])
        return self.build_response()


def versions() -> Json:
    return {
        "pythonPackage": package_version(),
        "pythonInterpreter": sys.executable,
        "pythonVersion": platform.python_version(),
    }


def execute(
    source: Path, function: str, inputs: Json, *,
    supports_external: bool = True, supports_booleans: bool = True,
    root: Path | None = None,
) -> Json:
    execution = Execution.__new__(Execution)
    try:
        execution.__init__(
            source, function, inputs,
            supports_external=supports_external, supports_booleans=supports_booleans,
            root=root,
        )
        return execution.response()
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
        provenance: Json = {"versions": versions()}
        if function.isidentifier():
            provenance["function"] = function
        if hasattr(execution, "planner") and execution.planner.capture.modules:
            provenance.update(
                sourceManifest=execution.planner.capture.manifest(),
            )
            entry = execution.planner.capture.modules.get(
                execution.planner.capture.entry
            )
            if entry:
                record = next(
                    m for m in provenance["sourceManifest"] if m["moduleId"] == entry.id
                )
                provenance.update(
                    entryModuleId=entry.id, entrySourceHash=record["sha256"]
                )
            if hasattr(execution, "root"):
                provenance["sourceClosureHash"] = (
                    execution.planner.capture.closure_hash()
                )
                provenance["resolvedInputs"] = execution.root.record["resolvedInputs"]
                provenance["resolvedInputKinds"] = execution.root.record[
                    "resolvedInputKinds"
                ]
        return {
            "protocolVersion": "2",
            "ok": False,
            "diagnostics": [
                diagnostic,
                *(
                    error.additional_diagnostics
                    if isinstance(error, SourceError)
                    else []
                ),
            ],
            "provenance": provenance,
        }


def calculation_call(path: str, *, function: str, inputs: Json) -> Json:
    return invoke(path, function=function, inputs=inputs, frame=sys._getframe(1))


def invoke(
    path: str,
    *,
    function: str,
    inputs: Json,
    frame: Any,
    fingerprint: str | None = None,
    active: Any = None,
) -> Json:
    if active is None:
        active = ACTIVE.get()
    if active is None:
        # Direct Python authoring: preflight the containing calculation closure,
        # then execute this child only. Never replay the caller function.
        source = Path(frame.f_code.co_filename)
        planner = Planner(source)
        module = planner.capture.load(planner.capture.entry)
        fn = module.functions.get(frame.f_code.co_name)
        if fn is None:
            raise SourceError(
                "INVALID_CALL", "calculation_call must be inside a calculation"
            )
        names = [a.arg for a in [*fn.args.args, *fn.args.kwonlyargs]]
        engine = Execution(
            source, fn.name, {name: frame.f_locals[name] for name in names}
        )
        children = [
            c
            for c in engine.root.calls.values()
            if c.call_node.lineno <= frame.f_lineno <= c.call_node.end_lineno
        ]
        if len(children) != 1:
            raise SourceError(
                "INVALID_CALL", "Cannot identify a unique static call site"
            )
        if (
            fingerprint is not None
            and fingerprint != engine._runtime[children[0].id].fingerprint
        ):
            raise SourceError(
                "STALE_BINDINGS",
                "Run cso bindings to refresh the changed public interface",
            )
        return engine.run(children[0], inputs)
    engine, parent, children = active
    child = next(children, None)
    if child is None or child.function.name != function:
        raise SourceError(
            "INVALID_CALL",
            "Runtime call differs from preflighted call",
            stage="execution",
        )
    resolved_path = engine._resolve_call_path(parent.module.path, path)
    if resolved_path is not child.module.path:
        if resolved_path != child.module.path:
            raise SourceError(
                "INVALID_CALL",
                "Runtime call differs from preflighted call",
                stage="execution",
            )
        engine._resolved_call_paths[(parent.module.path, path)] = child.module.path
    if (
        fingerprint is not None
        and fingerprint != engine._runtime[child.id].fingerprint
    ):
        raise SourceError(
            "STALE_BINDINGS",
            "Run cso bindings to refresh the changed public interface",
            stage="execution",
        )
    return engine.run(child, inputs)


class ExecuteParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        print(
            json.dumps(
                {
                    "protocolVersion": "2",
                    "ok": False,
                    "diagnostics": [
                        {"code": "INVALID_USAGE", "message": message, "stage": "usage"}
                    ],
                }
            )
        )
        self.exit(2)


def strict_object(pairs: list[tuple[str, Any]]) -> Json:
    result = {}
    for key, value in pairs:
        if key in result:
            raise SourceError(
                "DUPLICATE_INPUT", f"Duplicate JSON key {key!r}", stage="usage"
            )
        result[key] = value
    return result


def execute_from_argv(argv: list[str]) -> int:
    parser = ExecuteParser(
        prog="python -m cso_python execute",
        description="Capture constrained source and return execution evidence; core performs numerical verification.",
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--function", required=True, action="append")
    parser.add_argument("--inputs-json", action="append", default=[])
    parser.add_argument("--input", action="append", default=[])
    parser.add_argument("--project-root", action="append", default=[], type=Path)
    parser.add_argument("--supported-execution-protocol", action="append", default=[])
    args = parser.parse_args(argv)
    try:
        if (
            len(args.function) != 1
            or len(args.inputs_json) > 1
            or len(args.project_root) > 1
        ):
            raise SourceError(
                "DUPLICATE_OPTION",
                "Duplicate --function, --inputs-json or --project-root",
                stage="usage",
            )
        if not args.function[0].isidentifier():
            raise SourceError(
                "INVALID_USAGE", "Function must be an identifier", stage="usage"
            )
        inputs = (
            json.loads(args.inputs_json[0], object_pairs_hook=strict_object)
            if args.inputs_json
            else {}
        )
        if not isinstance(inputs, dict):
            raise SourceError(
                "INVALID_INPUTS", "--inputs-json must be an object", stage="usage"
            )
        for assignment in args.input:
            name, sep, value = assignment.partition("=")
            if not sep or not name.isidentifier() or name in inputs:
                raise SourceError(
                    "INVALID_INPUTS",
                    f"Duplicate or invalid input {name!r}",
                    stage="usage",
                )
            inputs[name] = json.loads(value)
        for name, value in inputs.items():
            if not name.isidentifier():
                raise SourceError(
                    "INVALID_INPUTS", f"Invalid parameter {name!r}", stage="usage"
                )
            number(value, stage="usage")
        with authored_output_to_stderr():
            response = execute(
                args.source,
                args.function[0],
                inputs,
                supports_external=any(
                    version in args.supported_execution_protocol for version in ("4", "5")
                ),
                supports_booleans="5" in args.supported_execution_protocol,
                root=args.project_root[0] if args.project_root else None,
            )
    except (SourceError, ValueError) as error:
        diagnostic = (
            error.diagnostic
            if isinstance(error, SourceError)
            else {"code": "INVALID_INPUTS", "message": str(error), "stage": "usage"}
        )
        response = {"protocolVersion": "2", "ok": False, "diagnostics": [diagnostic]}
    print(json.dumps(response, ensure_ascii=False, allow_nan=False))
    return (
        0
        if response["ok"]
        else 2 if any(d["stage"] == "usage" for d in response["diagnostics"]) else 1
    )


class ExecuteBatchParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        print(
            json.dumps(
                {
                    "kind": "error",
                    "diagnostics": [
                        {"code": "INVALID_USAGE", "message": message, "stage": "usage"}
                    ],
                },
                ensure_ascii=False,
                separators=(",", ":"),
                allow_nan=False,
            )
        )
        self.exit(2)


def _reject_json_constant(token: str) -> Any:
    raise SourceError(
        "INVALID_INPUTS",
        f"Non-finite JSON constant {token!r} is not supported",
        stage="usage",
    )


def _parse_raw_numeric_token(token: Any, name: str) -> int | float:
    if type(token) is not str or not _JSON_NUMBER_RE.fullmatch(token):
        raise SourceError(
            "INVALID_INPUTS",
            f"Invalid numeric token for parameter {name!r}",
            stage="usage",
        )
    try:
        if "." in token or "e" in token or "E" in token:
            parsed: int | float = float(token)
        else:
            parsed = int(token)
    except ValueError as error:
        raise SourceError(
            "INVALID_INPUTS",
            f"Invalid numeric token for parameter {name!r}: {error}",
            stage="usage",
        ) from error
    return number(parsed, stage="usage")


def _is_collectable_batch_row_error(error: SourceError) -> bool:
    diagnostics = [error.diagnostic, *error.additional_diagnostics]
    primary = diagnostics[0]
    return (
        primary["code"] in COLLECTABLE_BATCH_ROW_ERROR_CODES
        and primary["stage"] in ("usage", "execution")
        and all(
            (
                diagnostic["code"] in COLLECTABLE_BATCH_ROW_ERROR_CODES
                or diagnostic["code"] == "EXTERNAL_WARNING"
            )
            and diagnostic["stage"] in ("usage", "execution")
            for diagnostic in diagnostics
        )
    )


def _is_closed_pipe_error(error: OSError) -> bool:
    return isinstance(error, BrokenPipeError) or error.errno in (
        errno.EPIPE,
        errno.EINVAL,
    )


def _parse_batch_stdin(raw_stdin: str) -> tuple[list[tuple[int, Json]], str]:
    try:
        payload = json.loads(
            raw_stdin,
            object_pairs_hook=strict_object,
            parse_constant=_reject_json_constant,
        )
    except SourceError:
        raise
    except ValueError as error:
        raise SourceError(
            "INVALID_INPUTS", f"Invalid batch JSON payload: {error}", stage="usage"
        ) from error
    if type(payload) is not dict:
        raise SourceError(
            "INVALID_INPUTS", "Batch payload must be a JSON object", stage="usage"
        )
    unknown_top = payload.keys() - {"rows", "onError"}
    if unknown_top or "rows" not in payload:
        raise SourceError(
            "INVALID_INPUTS",
            "Batch payload must contain 'rows' and optional 'onError'",
            stage="usage",
        )
    on_error = payload.get("onError", "collect")
    if on_error not in ("collect", "fail-fast"):
        raise SourceError(
            "INVALID_INPUTS",
            "onError must be 'collect' or 'fail-fast'",
            stage="usage",
        )
    raw_rows = payload["rows"]
    if type(raw_rows) is not list:
        raise SourceError(
            "INVALID_INPUTS", "Batch 'rows' must be a JSON array", stage="usage"
        )
    parsed_rows: list[tuple[int, Json]] = []
    seen_row_indices: set[int] = set()
    for entry in raw_rows:
        if type(entry) is not dict:
            raise SourceError(
                "INVALID_INPUTS", "Each batch row must be a JSON object", stage="usage"
            )
        unknown_keys = entry.keys() - {"row", "inputs", "inputTokens"}
        if unknown_keys or "row" not in entry or "inputs" not in entry:
            raise SourceError(
                "INVALID_INPUTS",
                "Each batch row requires 'row', 'inputs', and optional 'inputTokens'",
                stage="usage",
            )
        row_index = entry["row"]
        if type(row_index) is not int or row_index < 0:
            raise SourceError(
                "INVALID_INPUTS",
                "Batch row index must be a non-negative integer",
                stage="usage",
            )
        if row_index in seen_row_indices:
            raise SourceError(
                "INVALID_INPUTS",
                f"Duplicate batch row index {row_index}",
                stage="usage",
            )
        seen_row_indices.add(row_index)
        raw_inputs = entry["inputs"]
        if type(raw_inputs) is not dict:
            raise SourceError(
                "INVALID_INPUTS",
                f"Row {row_index} inputs must be a JSON object",
                stage="usage",
            )
        raw_tokens = entry.get("inputTokens")
        if raw_tokens is not None:
            if type(raw_tokens) is not dict:
                raise SourceError(
                    "INVALID_INPUTS",
                    f"Row {row_index} inputTokens must be a JSON object",
                    stage="usage",
                )
            extra_tokens = raw_tokens.keys() - raw_inputs.keys()
            if extra_tokens:
                raise SourceError(
                    "INVALID_INPUTS",
                    f"Row {row_index} inputTokens contains unknown parameter(s): {sorted(extra_tokens)}",
                    stage="usage",
                )
        row_inputs: Json = {}
        for name, raw_val in raw_inputs.items():
            if type(name) is not str or not name.isidentifier():
                raise SourceError(
                    "INVALID_INPUTS", f"Invalid parameter {name!r}", stage="usage"
                )
            if raw_tokens is not None and name in raw_tokens:
                parsed_val = _parse_raw_numeric_token(raw_tokens[name], name)
                if (
                    type(raw_val) not in (int, float)
                    or (isinstance(raw_val, float) and not math.isfinite(raw_val))
                    or parsed_val != raw_val
                ):
                    raise SourceError(
                        "INVALID_INPUTS",
                        f"Row {row_index} inputTokens[{name!r}] does not match inputs[{name!r}]",
                        stage="usage",
                    )
                row_inputs[name] = parsed_val
            else:
                row_inputs[name] = number(raw_val, stage="usage")
        parsed_rows.append((row_index, row_inputs))
    return parsed_rows, on_error


def _open_ndjson_stdout() -> tuple[Any, bool]:
    original = sys.stdout
    original.flush()
    try:
        fd = original.fileno()
    except (AttributeError, OSError, ValueError):
        return original, False
    if fd != 1:
        return original, False
    dup_fd = os.dup(1)
    stream = os.fdopen(dup_fd, "w", encoding="utf-8", buffering=1, newline="\n")
    return stream, True


def iter_batch_frames(
    source: Path,
    function_name: str,
    raw_batch_json: str,
    *,
    supports_external: bool = True,
    supports_booleans: bool = True,
    root: Path | None = None,
    delta_format: str = "packed",
) -> Iterator[Json]:
    """Capture constrained source once and yield NDJSON-ready batch verification frames."""
    try:
        if not function_name.isidentifier():
            raise SourceError(
                "INVALID_USAGE", "Function must be an identifier", stage="usage"
            )
        rows, on_error = _parse_batch_stdin(raw_batch_json)
        engine = Execution(
            source,
            function_name,
            {},
            supports_external=supports_external,
            supports_booleans=supports_booleans,
            root=root,
            batch=True,
        )
        yield {
            "kind": "header",
            "sourceClosureHash": engine.planner.capture.closure_hash(),
        }
        use_packed = delta_format == "packed"
        can_fast_packed = (
            use_packed
            and not engine.has_comparisons
            and not engine.has_external
        )
        base_emitted = False
        base_supplied_keys: frozenset[str] = frozenset()
        for row_index, row_inputs in rows:
            row_supplied_keys = frozenset(row_inputs.keys())
            fast_row = base_emitted and can_fast_packed
            try:
                engine.run_batch_row(row_inputs, fast_packed=fast_row)
                if not base_emitted:
                    row_frame: Json = {
                        "kind": "base",
                        "row": row_index,
                        "response": engine.build_response(),
                    }
                elif use_packed:
                    row_frame = {
                        "kind": "packed_delta",
                        "row": row_index,
                        "delta": engine.build_packed_row_delta(
                            row_supplied_keys, base_supplied_keys
                        ),
                    }
                else:
                    row_frame = {
                        "kind": "delta",
                        "row": row_index,
                        "delta": engine.build_row_delta(
                            row_supplied_keys, base_supplied_keys
                        ),
                    }
            except SourceError as error:
                engine._reset_run_state(fast_only=fast_row)
                diagnostics = [error.diagnostic, *error.additional_diagnostics]
                if _is_collectable_batch_row_error(error):
                    yield {
                        "kind": "row_error",
                        "row": row_index,
                        "diagnostics": diagnostics,
                    }
                    if on_error == "fail-fast":
                        break
                    continue
                yield {
                    "kind": "error",
                    "row": row_index,
                    "diagnostics": diagnostics,
                }
                return
            yield row_frame
            if not base_emitted:
                base_emitted = True
                base_supplied_keys = row_supplied_keys
                if use_packed:
                    engine.prepare_packed_layout()
        yield {"kind": "done", "unchanged": engine.unchanged()}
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
        diagnostics = [
            diagnostic,
            *(
                error.additional_diagnostics
                if isinstance(error, SourceError)
                else []
            ),
        ]
        yield {"kind": "error", "diagnostics": diagnostics}


def execute_batch_from_argv(argv: list[str]) -> int:
    parser = ExecuteBatchParser(
        prog="python -m cso_python execute-batch",
        description="Capture constrained source once and stream NDJSON batch execution evidence for core verification.",
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--function", required=True, action="append")
    parser.add_argument("--project-root", action="append", default=[], type=Path)
    parser.add_argument("--supported-execution-protocol", action="append", default=[])
    parser.add_argument(
        "--delta-format",
        choices=("object", "packed"),
        default="object",
    )
    args = parser.parse_args(argv)

    stream, owns_stream = _open_ndjson_stdout()
    write_line = stream.write
    flush_stream = stream.flush
    encode_json = _JSON_ENCODER

    def emit(frame: Json) -> bool:
        try:
            write_line(encode_json(frame) + "\n")
            flush_stream()
            return True
        except OSError as error:
            if _is_closed_pipe_error(error):
                return False
            raise

    try:
        if len(args.function) != 1 or len(args.project_root) > 1:
            raise SourceError(
                "DUPLICATE_OPTION",
                "Duplicate --function or --project-root",
                stage="usage",
            )
        function_name = args.function[0]
        if not function_name.isidentifier():
            raise SourceError(
                "INVALID_USAGE", "Function must be an identifier", stage="usage"
            )
        # Read the entire stdin payload before writing any NDJSON lines to stdout
        # to prevent OS pipe deadlocks on macOS and avoid ARG_MAX limits.
        try:
            raw_stdin = sys.stdin.read()
        except UnicodeError as error:
            raise SourceError(
                "INVALID_INPUTS",
                f"Invalid UTF-8 batch payload on stdin: {error}",
                stage="usage",
            ) from error
        supports_external = any(
            version in args.supported_execution_protocol for version in ("4", "5")
        )
        supports_booleans = "5" in args.supported_execution_protocol
        project_root = args.project_root[0] if args.project_root else None

        with authored_output_to_stderr():
            for frame in iter_batch_frames(
                args.source,
                function_name,
                raw_stdin,
                supports_external=supports_external,
                supports_booleans=supports_booleans,
                root=project_root,
                delta_format=args.delta_format,
            ):
                if not emit(frame):
                    return 1
                if frame.get("kind") == "error":
                    diagnostics = frame.get("diagnostics", [])
                    return (
                        2
                        if any(d.get("stage") == "usage" for d in diagnostics)
                        else 1
                    )
            return 0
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
        diagnostics = [
            diagnostic,
            *(
                error.additional_diagnostics
                if isinstance(error, SourceError)
                else []
            ),
        ]
        emit({"kind": "error", "diagnostics": diagnostics})
        return 2 if any(d["stage"] == "usage" for d in diagnostics) else 1
    finally:
        try:
            stream.flush()
        except OSError as error:
            if not _is_closed_pipe_error(error):
                raise
        if owns_stream:
            try:
                stream.close()
            except OSError as error:
                if not _is_closed_pipe_error(error):
                    raise
