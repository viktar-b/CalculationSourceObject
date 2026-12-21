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
    name: str
    value_type: ValueType
    location: Json
    label: str
    unit: str


@dataclass(frozen=True, slots=True)
class _InvocationRuntime:
    fingerprint: str
    parsed_defaults: tuple[tuple[str, int | float], ...]
    parameter_specs: tuple[_ParameterSpec, ...]
    literal_parameter_nodes: tuple[tuple[str, Json, int | float | None, str | None], ...]
    signature_input_names: tuple[str, ...]
    expected_output_keys: list[str]
    symbol_ids: tuple[str, ...]
    output_specs: tuple[tuple[Json, ValueType], ...]
    external_record: Json | None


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
        self.observations: list[Json] = []
        self._observed_ids: set[str] = set()
        self.modules: dict[Path, Json] = {}
        self.adapter_modules: dict[Path, Json] = {}
        self.run_id = str(uuid.uuid4())
        external_calls_by_id = {
            item["id"]: item for item in self.planner.external_calls
        }
        self._runtime: dict[str, _InvocationRuntime] = {}
        self._resolved_abs_paths: dict[str, Path] = {
            str(requested): resolved
            for requested, resolved in self.planner.capture.resolutions.items()
        }
        for module_path in self.planner.capture.modules:
            self._resolved_abs_paths[str(module_path)] = module_path
        self._resolved_call_paths: dict[tuple[Path, str], Path] = {}
        external_result_nodes: list[Json] = []
        for invocation in self.planner.invocations:
            definition = self.planner.definitions.get(
                invocation.module.path, invocation.function.name
            )
            local_symbol_ids = {s.cso["id"] for s in invocation.symbols.values()}
            parameter_specs = []
            for name, param in invocation.parameters.items():
                param_def = definition.parameters[name]
                label, unit = param_def.label_and_unit(name)
                parameter_specs.append(
                    _ParameterSpec(
                        name=name,
                        value_type=param_def.declared.value_type,
                        location=span(invocation.module.id, param),
                        label=label,
                        unit=unit,
                    )
                )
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
            self._runtime[invocation.id] = _InvocationRuntime(
                fingerprint=definition.fingerprint,
                parsed_defaults=tuple(parsed_defaults),
                parameter_specs=tuple(parameter_specs),
                literal_parameter_nodes=tuple(literal_parameter_nodes),
                signature_input_names=tuple(
                    name
                    for name in invocation.parameters
                    if name in invocation.signature_inputs
                ),
                expected_output_keys=list(invocation.outputs),
                symbol_ids=tuple(
                    symbol.cso["id"] for symbol in invocation.symbols.values()
                ),
                output_specs=tuple(
                    (
                        output,
                        _value_type(
                            definition.outputs[output["name"]].annotation.numeric_type
                        ),
                    )
                    for output in invocation.output_records
                ),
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

    def _reset_run_state(self) -> None:
        self.observations.clear()
        self._observed_ids.clear()
        for namespace in self.adapter_modules.values():
            sys.modules.pop(namespace["__name__"], None)
        self.adapter_modules.clear()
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
        try:
            supplied = {
                name: number(value, stage="usage") for name, value in inputs.items()
            }
            return self.run(self.root, supplied)
        except BaseException:
            self._reset_run_state()
            raise

    def run_batch_row(self, inputs: Json) -> Json:
        unknown = inputs.keys() - self._root_param_set
        missing = self._root_param_set - inputs.keys() - self._root_default_names
        if unknown or missing:
            raise SourceError(
                "INVALID_INPUTS",
                f"{self.root.module.id}:{self.root.function.name}: unknown inputs {sorted(unknown)}; missing inputs {sorted(missing)}",
                location=span(self.root.module.id, self.root.function),
                related=[span(self.root.module.id, self.root.function)],
                stage="usage",
            )
        self._reset_run_state()
        self._configure_root_bindings(frozenset(inputs))
        try:
            supplied = {
                name: number(value, stage="usage") for name, value in inputs.items()
            }
            return self.run(self.root, supplied)
        except BaseException:
            self._reset_run_state()
            raise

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
        active = ACTIVE.get()
        if active is None or active[0] is not self:
            raise SourceError(
                "INVALID_OBSERVATION",
                "Observation outside its captured invocation",
                stage="execution",
            )
        invocation = active[1]
        symbol = invocation.symbols[name]
        definition = symbol.definition
        symbol_id = definition["symbolId"]
        if symbol_id in self._observed_ids:
            raise SourceError(
                "DUPLICATE_OBSERVATION",
                "An annotated assignment executed more than once",
                stage="execution",
            )
        value = _declared_number(
            raw,
            symbol.numeric_type,
            location=definition["definitionLocation"],
            code="SYMBOL_TYPE_MISMATCH",
            subject=f"Symbol {name!r}",
        )
        kind = numeric_kind(value)
        self._observed_ids.add(symbol_id)
        self.observations.append(
            {
                "symbolId": symbol_id,
                "kind": definition["kind"],
                "definitionLocation": definition["definitionLocation"],
                "invocationId": invocation.id,
                "value": value,
                "numericKind": kind,
            }
        )
        symbol.cso["valueTree"]["result"] = {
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
            if outermost:
                for namespace in self.adapter_modules.values():
                    sys.modules.pop(namespace["__name__"], None)
                self.adapter_modules.clear()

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
            validated = _declared_number(
                resolved[spec.name],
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
            resolved_kinds[spec.name] = numeric_kind(validated)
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
        try:
            module = invocation.module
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
            for name in runtime.signature_input_names:
                self.observe(name, resolved[name])
            result = (
                self.run_external(invocation, resolved)
                if invocation.external
                else namespace[invocation.function.name](**resolved)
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
            for output, value_type in runtime.output_specs:
                output_value = _declared_number(
                    result[output["name"]],
                    value_type,
                    location=output["location"],
                    code="OUTPUT_TYPE_MISMATCH",
                    subject=f"Output {output['name']!r}",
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
) -> Json:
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
    if (
        child is None
        or child.function.name != function
        or engine._resolve_call_path(parent.module.path, path) != child.module.path
    ):
        raise SourceError(
            "INVALID_CALL",
            "Runtime call differs from preflighted call",
            stage="execution",
        )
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


def execute_batch_from_argv(argv: list[str]) -> int:
    parser = ExecuteBatchParser(
        prog="python -m cso_python execute-batch",
        description="Capture constrained source once and stream NDJSON batch execution evidence for core verification.",
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--function", required=True, action="append")
    parser.add_argument("--project-root", action="append", default=[], type=Path)
    parser.add_argument("--supported-execution-protocol", action="append", default=[])
    args = parser.parse_args(argv)

    stream, owns_stream = _open_ndjson_stdout()

    def emit(frame: Json) -> bool:
        try:
            stream.write(
                json.dumps(
                    frame,
                    ensure_ascii=False,
                    separators=(",", ":"),
                    allow_nan=False,
                )
                + "\n"
            )
            stream.flush()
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
        rows, on_error = _parse_batch_stdin(raw_stdin)
        supports_external = any(
            version in args.supported_execution_protocol for version in ("4", "5")
        )
        supports_booleans = "5" in args.supported_execution_protocol
        project_root = args.project_root[0] if args.project_root else None

        with authored_output_to_stderr():
            engine = Execution(
                args.source,
                function_name,
                {},
                supports_external=supports_external,
                supports_booleans=supports_booleans,
                root=project_root,
                batch=True,
            )
            if not emit(
                {
                    "kind": "header",
                    "sourceClosureHash": engine.planner.capture.closure_hash(),
                }
            ):
                return 1
            base_emitted = False
            base_supplied_keys: frozenset[str] = frozenset()
            for row_index, row_inputs in rows:
                row_supplied_keys = frozenset(row_inputs.keys())
                try:
                    engine.run_batch_row(row_inputs)
                    if not base_emitted:
                        row_frame: Json = {
                            "kind": "base",
                            "row": row_index,
                            "response": engine.build_response(),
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
                    engine._reset_run_state()
                    diagnostics = [error.diagnostic, *error.additional_diagnostics]
                    if _is_collectable_batch_row_error(error):
                        if not emit(
                            {
                                "kind": "row_error",
                                "row": row_index,
                                "diagnostics": diagnostics,
                            }
                        ):
                            return 1
                        if on_error == "fail-fast":
                            break
                        continue
                    emit(
                        {
                            "kind": "error",
                            "row": row_index,
                            "diagnostics": diagnostics,
                        }
                    )
                    return (
                        2
                        if any(d["stage"] == "usage" for d in diagnostics)
                        else 1
                    )
                if not emit(row_frame):
                    return 1
                if not base_emitted:
                    base_emitted = True
                    base_supplied_keys = row_supplied_keys
            if not emit({"kind": "done", "unchanged": engine.unchanged()}):
                return 1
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
