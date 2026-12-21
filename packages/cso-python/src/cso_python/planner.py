"""Preflight the entire invocation tree and lower independently parsed formulas."""

from __future__ import annotations

import ast
import hashlib
from collections.abc import Mapping
from pathlib import Path
from typing import Any, NoReturn

from .annotations import Annotation, symbol_annotation
from .definitions import Definitions
from .notation import parse_notation
from .runtime_support import derived_section_id
from .source_plan import (
    PlanStep,
    compile_source_plan,
    input_precondition_text,
    parameter_symbol_labels,
)
from .source import (
    Capture,
    CapturedModule,
    ConstantDeclaration,
    Invocation,
    Json,
    SourceError,
    Symbol,
    authoring_name,
    extract_string_subscript,
    identity,
    is_document_section_with,
    is_safe_relative_path,
    kwargs,
    literal,
    number,
    numeric_literal,
    numeric_kind,
    span,
)


class Planner:
    def __init__(self, entry: Path, *, root: Path | None = None):
        self.capture = Capture(entry, root=root)
        self.definitions = Definitions(self.capture)
        self.invocations: list[Invocation] = []
        self.sections: list[Json] = []
        self.assets: dict[str, Json] = {}
        self.asset_files: dict[Path, tuple[Path, bytes]] = {}
        self.source_plans = {}
        self.compiled_plan_keys: list[tuple[str, str, str]] = []
        self.methods: list[Json] = []
        self.tables: list[Json] = []
        self.method_index: dict[tuple[str, str], Json] = {}
        self.grouped_invocations: set[str] = set()
        self.external_calls: list[Json] = []
        self._pending_constants: dict[tuple[str, str], tuple[ConstantDeclaration, Symbol]] = {}

    def unchanged(self) -> bool:
        if not self.capture.unchanged():
            return False
        try:
            return all(
                requested.resolve(strict=True) == resolved
                and resolved.read_bytes() == data
                for requested, (resolved, data) in self.asset_files.items()
            )
        except (OSError, RuntimeError):
            return False

    def _call_chain(self, inv: Invocation) -> list[Json]:
        chain = []
        current = inv
        while current.parent is not None:
            chain.insert(0, span(current.parent.module.id, current.call_node))
            current = current.parent
        return chain

    def error_at(
        self, inv: Invocation, location: Json, code: str, message: str, **details: Any
    ) -> NoReturn:
        raise SourceError(
            code,
            message,
            location=location,
            callChain=self._call_chain(inv),
            **details,
        )

    def error(
        self, inv: Invocation, node: ast.AST, code: str, message: str, **details: Any
    ) -> NoReturn:
        self.error_at(inv, span(inv.module.id, node), code, message, **details)

    def metadata(
        self, inv: Invocation, local: str, node: ast.AST, extra: Json | None = None
    ) -> Json:
        return {
            **(extra or {}),
            "localId": local,
            "invocationId": inv.id,
            "location": span(inv.module.id, node),
        }

    def validate_symbol_notation(
        self,
        inv: Invocation,
        node: ast.AST | None,
        symbol_id: str,
        spec: Json,
        *,
        location: Json | None = None,
    ) -> None:
        for field in ("glyph", "unit"):
            source = spec[field]
            if field == "unit" and source == "":
                continue
            parsed = parse_notation(source)
            if not parsed.ok:
                diagnostic = parsed.diagnostic
                loc = location if location is not None else span(inv.module.id, node)
                self.error_at(
                    inv,
                    loc,
                    "INVALID_NOTATION",
                    f"Invalid {field} notation ({diagnostic.code}) at offset "
                    f"{diagnostic.offset}: {diagnostic.message}",
                    symbolId=symbol_id,
                )

    def plan(
        self,
        path: Path,
        function: str,
        invocation_id: str = "root",
        *,
        parent: Invocation | None = None,
        call_node: ast.Assign | None = None,
        call_path: str | None = None,
        binding: str | None = None,
        arguments: dict[str, ast.expr] | None = None,
        supplied: Json | None = None,
        batch: bool = False,
    ) -> Invocation:
        try:
            return self._plan(
                path,
                function,
                invocation_id,
                parent=parent,
                call_node=call_node,
                call_path=call_path,
                binding=binding,
                arguments=arguments,
                supplied=supplied,
                batch=batch,
            )
        except SourceError as error:
            if parent is not None:
                chain = [*self._call_chain(parent), span(parent.module.id, call_node)]
                if len(error.diagnostic.get("callChain", [])) < len(chain):
                    error.diagnostic["callChain"] = chain
                if error.diagnostic["code"] in {
                    "INVALID_CALL_INPUTS",
                    "MISSING_REFERENCE",
                    "UNSUPPORTED_SYNTAX",
                    "INPUT_OUT_OF_RANGE",
                }:
                    module = self.capture.modules.get(path.resolve())
                    fn = module.functions.get(function) if module else None
                    if fn and not error.diagnostic.get("relatedLocations"):
                        error.diagnostic["relatedLocations"] = [span(module.id, fn)]
            raise

    def _plan(
        self,
        path: Path,
        function: str,
        invocation_id: str = "root",
        *,
        parent: Invocation | None = None,
        call_node: ast.Assign | None = None,
        call_path: str | None = None,
        binding: str | None = None,
        arguments: dict[str, ast.expr] | None = None,
        supplied: Json | None = None,
        batch: bool = False,
    ) -> Invocation:
        location = span(parent.module.id, call_node) if parent else None
        module = self.capture.load(path, location)
        external = module.externals.get(function)
        if external is not None and parent is None:
            raise SourceError(
                "EXTERNAL_CONTEXT_REQUIRED",
                "External functions cannot be executed as the entry calculation",
                location=span(module.id, external.node),
            )
        fn = (
            self.definitions.get(path, function).function
            if external
            else module.functions.get(function)
        )
        if fn is None:
            raise SourceError(
                "MISSING_FUNCTION",
                f"{module.id}: missing function {function}",
                location=location,
            )
        current = parent
        while current:
            if current.module.path == module.path and current.function.name == function:
                self.error(
                    parent,
                    call_node,
                    "DEPENDENCY_CYCLE",
                    f"Recursive dependency: {module.id}:{function}",
                    related=[span(module.id, fn)],
                )
            current = current.parent
        definition = self.definitions.get(path, function)
        parameters = {name: p.node for name, p in definition.parameters.items()}
        defaults = {
            name: p.default
            for name, p in definition.parameters.items()
            if p.default is not None
        }
        decorators = {}
        for dec in fn.decorator_list:
            name = authoring_name(dec.func)
            if name in decorators:
                raise SourceError(
                    "DUPLICATE_IDENTITY",
                    "Duplicate calculation/section decorator",
                    location=span(module.id, dec),
                )
            decorators[name] = dec
        if external:
            decorators = {
                key: ast.copy_location(
                    ast.Call(
                        func=ast.Name(id=key, ctx=ast.Load()),
                        args=[],
                        keywords=[
                            ast.keyword(arg="id", value=ast.Constant(function)),
                            ast.keyword(arg="title", value=ast.Constant(function)),
                        ],
                    ),
                    external.node,
                )
                for key in ("calculation", "section")
            }
        if set(decorators) != {"calculation", "section"}:
            raise SourceError(
                "MISSING_METADATA",
                "Selected calculations require @calculation and @section",
                location=span(module.id, fn),
            )
        calculation = kwargs(
            decorators["calculation"],
            module.id,
            {"id", "title", "schema_version", "metadata"},
            {"id", "title"},
        )
        if calculation.get("schema_version", "1.0.0") != "1.0.0":
            raise SourceError(
                "INVALID_METADATA",
                "Only CSO 1.0.0 is supported",
                location=span(module.id, decorators["calculation"]),
            )
        section = kwargs(
            decorators["section"],
            module.id,
            {"id", "title", "root", "metadata"},
            {"title"},
        )
        section_local = section.get(
            "id", derived_section_id(calculation["id"], fn.name, section["title"])
        )
        section_obj = {
            "id": identity("section", invocation_id, section_local),
            "title": section["title"],
            "items": [],
        }
        record = {
            "id": invocation_id,
            "moduleId": module.id,
            "function": function,
            "resolvedInputs": {},
            "inputBindings": [],
            "symbols": [],
        }
        if parent:
            record.update(
                parentInvocationId=parent.id, callBindingName=binding, callSite=location
            )
        inv = Invocation(
            module,
            fn,
            invocation_id,
            calculation,
            parameters,
            defaults,
            record,
            section_obj,
            call_node=call_node,
            call_path=call_path,
            parent=parent,
            external=external,
        )
        section_obj["metadata"] = self.metadata(
            inv, section_local, decorators["section"], section.get("metadata")
        )
        provided = arguments if parent else supplied or {}
        provided = provided or {}
        if parent or not batch:
            unknown = provided.keys() - parameters.keys()
            missing = parameters.keys() - provided.keys() - defaults.keys()
            if unknown or missing:
                raise SourceError(
                    "INVALID_CALL_INPUTS" if parent else "INVALID_INPUTS",
                    f"{module.id}:{function}: unknown inputs {sorted(unknown)}; missing inputs {sorted(missing)}",
                    location=location or span(module.id, fn),
                    related=[span(module.id, fn)],
                    stage="source" if parent else "usage",
                )
        for name, param in parameters.items():
            rec = {"parameterName": name, "parameterLocation": span(module.id, param)}
            if name not in provided and (parent or not batch or name in defaults):
                value = definition.parameters[name].default_value
                rec.update(
                    kind="parsedDefault",
                    value=value,
                    defaultLocation=span(module.id, defaults[name]),
                )
                if not parent:
                    record["resolvedInputs"][name] = value
            elif not parent and batch and name not in provided:
                placeholder: int | float = (
                    0
                    if definition.parameters[name].declared.numeric_type == "int"
                    else 0.0
                )
                rec.update(kind="entrySupplied", value=placeholder)
                record["resolvedInputs"][name] = placeholder
            elif parent:
                arg = provided[name]
                if numeric_literal(arg):
                    caller_location = span(parent.module.id, arg)
                    parameter_location = span(module.id, param)
                    value = number(literal(arg, parent.module.id), caller_location)
                    parameter_def = definition.parameters[name]
                    if parameter_def.declared.value_type.has_bounds:
                        label, unit = parameter_def.label_and_unit(name)
                        value = parameter_def.declared.value_type.validate_value(
                            value,
                            location=caller_location,
                            stage="source",
                            type_code="INPUT_TYPE_MISMATCH",
                            subject=f"Parameter {name!r}",
                            bounds_stage="source",
                            bounds_label=label,
                            bounds_unit=unit,
                            related=[caller_location, parameter_location],
                        )
                    rec.update(
                        kind="callerLiteral",
                        value=value,
                        callerLocation=caller_location,
                    )
                else:
                    source = self.reference(parent, arg)
                    rec.update(
                        kind="callerSymbol",
                        source={
                            "symbolId": source.cso["id"],
                            "nodeKey": source.cso["valueTree"]["rootKey"],
                        },
                        callerLocation=span(parent.module.id, arg),
                    )
            else:
                value = number(provided[name], stage="usage")
                rec.update(kind="entrySupplied", value=value)
                record["resolvedInputs"][name] = value
            if "value" in rec:
                rec["numericKind"] = numeric_kind(rec["value"])
            record["inputBindings"].append(rec)
        record["resolvedInputKinds"] = {
            name: numeric_kind(value)
            for name, value in record["resolvedInputs"].items()
        }
        self.invocations.append(inv)
        self.sections.append(section_obj)
        for name, param in parameters.items():
            declared = definition.parameters[name].declared
            spec = declared.metadata
            if name in definition.given_parameters:
                continue
            binding_record = next(
                b for b in record["inputBindings"] if b["parameterName"] == name
            )
            if spec is not None:
                self.validate_symbol_notation(
                    inv, param, identity("symbol", inv.id, name), spec
                )
            if binding_record["kind"] == "callerSymbol":
                inherited = self.reference(parent, provided[name])
                if spec is not None and spec["unit"] != inherited.cso["unit"]:
                    self.error(
                        inv,
                        param,
                        "INPUT_UNIT_MISMATCH",
                        f"Expected {spec['unit']!r}, received {inherited.cso['unit']!r}",
                    )
                inv.parameter_symbols[name] = inherited
            elif spec is not None:
                self.signature_input(inv, name, declared, binding_record)
        if external:
            self.plan_external_outputs(inv)
        else:
            plan = self.ensure_plan(inv, module, function)
            inv.source_plan = plan
            self.body(
                inv,
                section_obj,
                {symbol.cso["id"] for symbol in inv.symbols.values()},
                False,
                plan.steps,
                parameter_symbol_labels(definition),
            )
        documented_parameters = {
            symbol.definition["givenSource"]["parameterName"]
            for symbol in inv.symbols.values()
            if symbol.definition["kind"] == "input"
            and symbol.definition["givenSource"]["kind"] == "parameter"
        }
        missing_inputs = (
            parameters.keys() - documented_parameters - inv.parameter_symbols.keys()
        )
        if missing_inputs:
            self.error(
                inv,
                fn,
                "UNDOCUMENTED_INPUT",
                f"Parameters need given(parameter) input symbols: {sorted(missing_inputs)}",
                related=[
                    span(module.id, parameters[name]) for name in sorted(missing_inputs)
                ],
            )
        for name, param in parameters.items():
            candidates = [
                symbol
                for symbol in inv.symbols.values()
                if symbol.definition["kind"] == "input"
                and symbol.definition["givenSource"]
                == {"kind": "parameter", "parameterName": name}
            ]
            symbol = inv.parameter_symbols.get(name) or candidates[0]
            inv.parameter_symbols[name] = symbol
            binding_record = next(
                b for b in record["inputBindings"] if b["parameterName"] == name
            )
            origin = {"kind": "local"}
            if symbol not in candidates:
                origin = self.origin(parent, provided[name])
            elif binding_record["kind"] == "callerSymbol":
                inherited = self.reference(parent, provided[name])
                if inherited.cso["unit"] != symbol.cso["unit"]:
                    self.error(
                        inv,
                        param,
                        "INPUT_UNIT_MISMATCH",
                        "Caller and callee input units differ",
                    )
            value_type = definition.parameters[name].declared.value_type
            described_choices = value_type.describe_choices()
            described_bounds = value_type.describe_bounds()
            inv.parameters_v2.append(
                {
                    "invocationId": inv.id,
                    "parameterName": name,
                    "symbolId": symbol.cso["id"],
                    "numericType": definition.parameters[name].declared.numeric_type,
                    "unit": symbol.cso["unit"],
                    "location": span(module.id, param),
                    "origin": origin,
                    **({"choices": described_choices} if described_choices else {}),
                    **(
                        {"bounds": described_bounds}
                        if described_bounds is not None
                        else {}
                    ),
                }
            )
        return inv

    def plan_external_outputs(self, inv: Invocation) -> None:
        external = inv.external
        inv.section["metadata"]["externalCallId"] = inv.id
        adapter = self.capture.modules[external.path]
        record = {
            "id": inv.id,
            "parentInvocationId": inv.parent.id,
            "callBindingName": inv.record["callBindingName"],
            "callSite": inv.record["callSite"],
            "declaration": {
                "moduleId": inv.module.id,
                "name": external.name,
                "fingerprint": external.fingerprint,
                "location": span(inv.module.id, external.node),
                "interface": external.interface,
            },
            "adapter": {
                "moduleId": adapter.id,
                "sha256": hashlib.sha256(adapter.data).hexdigest(),
                "function": external.function,
            },
            "description": external.description,
            "inputs": [],
            "outputs": [],
            "warnings": [],
        }
        self.external_calls.append(record)
        for index, (name, declared) in enumerate(external.outputs.items()):
            variable = f"__cso_result_{index}"
            sid = identity("symbol", inv.id, variable)
            spec = declared.metadata
            node = external.node
            self.validate_symbol_notation(inv, node, sid, spec)
            definition = {
                "symbolId": sid,
                "localId": variable,
                "variableName": variable,
                "definitionLocation": span(inv.module.id, node),
                "kind": "externalResult",
                "externalCallId": inv.id,
                "outputName": name,
            }
            cso = {
                "id": sid,
                "glyph": spec["glyph"],
                "glyphPlaintext": spec["glyph"],
                "description": spec["description"],
                "unit": spec["unit"],
                "comment": spec.get("comment", ""),
                **(
                    {"notationScope": spec["notation_scope"]}
                    if "notation_scope" in spec
                    else {}
                ),
                "valueTree": {
                    "rootKey": "n1",
                    "nodes": [
                        {
                            "key": "n1",
                            "mode": "LITERAL",
                            "literal": {
                                "kind": "number",
                                "value": 0,
                                "numericKind": "int",
                            },
                        }
                    ],
                },
                "metadata": self.metadata(inv, variable, node),
            }
            symbol = Symbol(
                variable, spec, node, definition, cso, declared.numeric_type
            )
            inv.symbols[variable] = symbol
            inv.record["symbols"].append(definition)
            inv.section["items"].append({"kind": "symbol", "symbol": cso})
            inv.outputs[name] = symbol
            inv.output_records.append(
                {
                    "invocationId": inv.id,
                    "name": name,
                    "symbolId": sid,
                    "source": {"kind": "symbol", "symbolId": sid},
                    "location": span(inv.module.id, external.output_nodes[name]),
                }
            )

    def signature_input(
        self, inv: Invocation, name: str, declared: Annotation, binding: Json
    ) -> None:
        spec = declared.metadata
        if "conditional" in spec:
            self.error(
                inv,
                inv.parameters[name],
                "INVALID_METADATA",
                "conditional is supported only on body symbol assignments",
            )
        if {"id", "root_key"} & spec.keys():
            self.error(
                inv,
                inv.parameters[name],
                "AMBIGUOUS_METADATA",
                "Signature input identity comes from its parameter name",
            )
        param = inv.parameters[name]
        sid = identity("symbol", inv.id, name)
        definition = {
            "symbolId": sid,
            "localId": name,
            "variableName": name,
            "definitionLocation": span(inv.module.id, param),
            "kind": "input",
            "givenSource": {"kind": "parameter", "parameterName": name},
        }
        described_choices = declared.value_type.describe_choices()
        described_bounds = declared.value_type.describe_bounds()
        cso = {
            "id": sid,
            **(
                {"notationScope": spec["notation_scope"]}
                if "notation_scope" in spec
                else {}
            ),
            "glyph": spec["glyph"],
            "glyphPlaintext": spec["glyph"],
            "description": spec["description"],
            "unit": spec["unit"],
            "comment": spec.get("comment", ""),
            **({"choices": described_choices} if described_choices else {}),
            **(
                {"bounds": described_bounds}
                if described_bounds is not None
                else {}
            ),
            "valueTree": {
                "rootKey": "n1",
                "nodes": [
                    {
                        "key": "n1",
                        "mode": "LITERAL",
                        "literal": {
                            "kind": "number",
                            "value": binding["value"],
                            "numericKind": binding["numericKind"],
                        },
                    }
                ],
            },
            "metadata": self.metadata(inv, name, param),
        }
        symbol = Symbol(name, spec, param, definition, cso, declared.numeric_type)
        inv.symbols[name] = symbol
        inv.parameter_symbols[name] = symbol
        inv.signature_inputs.add(name)
        inv.record["symbols"].append(definition)
        inv.section["items"].append({"kind": "symbol", "symbol": cso})

    def origin(self, inv: Invocation, expr: ast.expr) -> Json:
        if isinstance(expr, ast.Name) and expr.id in inv.parameters:
            return {
                "kind": "parameter",
                "invocationId": inv.id,
                "parameterName": expr.id,
            }
        if isinstance(expr, ast.Subscript) and isinstance(expr.value, ast.Name):
            return {
                "kind": "output",
                "invocationId": inv.calls[expr.value.id].id,
                "outputName": expr.slice.value,
            }
        return {"kind": "symbol", "symbolId": self.reference(inv, expr).cso["id"]}

    def resolve_ref(self, inv: Invocation, ref: Json, location: Json) -> Symbol:
        if ref["kind"] == "name":
            name = ref["name"]
            if name in inv.symbols:
                return inv.symbols[name]
            if name in inv.parameter_symbols:
                return inv.parameter_symbols[name]
            if name in inv.module.constants:
                decl, bind_loc = inv.module.constants[name]
                inv.constant_refs[name] = (decl, bind_loc)
                canon_key = (decl.declaring_module_id, decl.declared_name)
                pending = self._pending_constants.get(canon_key)
                if pending is None:
                    pending_sid = (
                        f"__cso_const_pending__:{decl.declaring_module_id}:{decl.declared_name}"
                    )
                    spec = decl.annotation.metadata
                    pending_cso: Json = {
                        "id": pending_sid,
                        "glyph": spec["glyph"],
                        "glyphPlaintext": spec["glyph"],
                        "description": spec["description"],
                        "unit": spec["unit"],
                        "comment": spec.get("comment", ""),
                        "valueTree": {"rootKey": "n1", "nodes": []},
                    }
                    pending_sym = Symbol(
                        decl.declared_name,
                        spec,
                        None,
                        {"symbolId": pending_sid, "kind": "constant"},
                        pending_cso,
                        decl.annotation.numeric_type,
                    )
                    self._pending_constants[canon_key] = (decl, pending_sym)
                    pending = (decl, pending_sym)
                return pending[1]
        elif ref["kind"] == "output":
            call_name = ref["call"]
            output_name = ref["output"]
            if call_name in inv.calls:
                child = inv.calls[call_name]
                if output_name in child.outputs:
                    return child.outputs[output_name]
                self.error_at(
                    inv,
                    location,
                    "MISSING_OUTPUT",
                    f"{call_name} has no output {output_name!r}",
                    related=[span(child.module.id, child.function)],
                )
        self.error_at(
            inv,
            location,
            "MISSING_REFERENCE",
            "Expected an earlier symbol or literal-key child result",
        )

    def reference(self, inv: Invocation, expr: ast.expr) -> Symbol:
        if isinstance(expr, ast.Name):
            return self.resolve_ref(
                inv, {"kind": "name", "name": expr.id}, span(inv.module.id, expr)
            )
        subscript = extract_string_subscript(expr)
        if subscript is not None:
            return self.resolve_ref(
                inv,
                {"kind": "output", "call": subscript[0], "output": subscript[1]},
                span(inv.module.id, expr),
            )
        self.error(
            inv,
            expr,
            "MISSING_REFERENCE",
            "Expected an earlier symbol or literal-key child result",
        )

    def ensure_plan(self, inv: Invocation, module, function: str):
        digest = hashlib.sha256(module.data).hexdigest()
        key = (module.id, function, digest)
        plan = self.source_plans.get(key)
        if plan is None:
            try:
                plan = compile_source_plan(self.definitions, module, function)
            except SourceError as error:
                if "callChain" not in error.diagnostic:
                    error.diagnostic["callChain"] = self._call_chain(inv)
                raise
            self.source_plans[key] = plan
            self.compiled_plan_keys.append(key)
        return plan

    def bind_expression(self, inv: Invocation, symbolic: list[Json]) -> list[Json]:
        bound: list[Json] = []
        for source in symbolic:
            item: Json = {
                "key": source["key"],
                "metadata": {
                    "invocationId": inv.id,
                    "location": source["location"],
                },
            }
            if "parameterName" in source:
                item["metadata"]["parameterName"] = source["parameterName"]
            mode = source["mode"]
            if mode == "GIVEN_PARAMETER":
                binding = next(
                    record
                    for record in inv.record["inputBindings"]
                    if record["parameterName"] == source["parameter"]
                )
                if binding["kind"] == "callerSymbol":
                    item.update(
                        mode="SYMBOL", symbol={"id": binding["source"]["symbolId"]}
                    )
                else:
                    item.update(
                        mode="LITERAL",
                        literal={
                            "kind": "number",
                            "value": binding["value"],
                            "numericKind": binding["numericKind"],
                        },
                    )
            elif mode == "SYMBOL":
                ref = source["ref"]
                symbol = self.resolve_ref(inv, ref, source["location"])
                item.update(mode="SYMBOL", symbol={"id": symbol.cso["id"]})
                if ref["kind"] == "output":
                    item["metadata"].update(
                        outputInvocationId=inv.calls[ref["call"]].id,
                        outputName=ref["output"],
                    )
            elif mode == "LITERAL":
                literal_node = {
                    "kind": "number",
                    "numericKind": source["literal"]["numericKind"],
                    "value": source["literal"]["value"],
                }
                if "draft" in source:
                    item["draft"] = source["draft"]
                item["mode"] = "LITERAL"
                item["literal"] = literal_node
            elif mode == "FUNCTION":
                item.update(
                    mode="FUNCTION",
                    funcSpec={"id": source["funcSpec"]["id"]},
                    funcArgs=[{"key": arg["key"]} for arg in source["funcArgs"]],
                )
            else:
                raise SourceError(
                    "UNSUPPORTED_SYNTAX",
                    f"Unsupported planned expression {mode}",
                    location=source["location"],
                )
            bound.append(item)
        return bound

    def _check_call_site(self, inv: Invocation, node: ast.Assign, binding: str) -> None:
        overlapping = [
            child.call_node
            for child in inv.calls.values()
            if child.call_node.lineno <= node.end_lineno
            and node.lineno <= child.call_node.end_lineno
        ]
        if overlapping:
            self.error(
                inv,
                node,
                "AMBIGUOUS_CALL_SITE",
                "Dependency call statements must occupy separate source lines",
                related=[span(inv.module.id, previous) for previous in overlapping],
            )
        if (
            binding in inv.symbols
            or binding in inv.calls
            or binding in inv.parameters
            or binding in inv.module.imported
            or binding in inv.module.constants
        ):
            self.error(
                inv,
                node,
                "DUPLICATE_IDENTITY",
                f"Duplicate call binding {binding}",
            )

    def _diagnose_invalid_assign(self, inv: Invocation, node: ast.Assign) -> NoReturn:
        if not (
            len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and isinstance(node.value, ast.Call)
            and authoring_name(node.value.func) == "calculation_call"
            and "calculation_call" in inv.module.imported
        ):
            self.error(
                inv,
                node,
                "UNSUPPORTED_SYNTAX",
                "Only calculation_call permits unannotated assignment",
            )
        self._check_call_site(inv, node, node.targets[0].id)
        call = node.value
        if (
            len(call.args) != 1
            or len(call.keywords) != 2
            or {kw.arg for kw in call.keywords} != {"function", "inputs"}
        ):
            self.error(
                inv,
                call,
                "INVALID_CALL",
                "calculation_call requires path, function and inputs",
            )
        path = literal(call.args[0], inv.module.id)
        kw = {k.arg: k.value for k in call.keywords}
        function = literal(kw["function"], inv.module.id)
        if (
            not is_safe_relative_path(path)
            or not isinstance(function, str)
            or not function.isidentifier()
        ):
            self.error(
                inv,
                call,
                "INVALID_CALL",
                "Use a static relative path and function name",
            )
        mapping = kw["inputs"]
        if not isinstance(mapping, ast.Dict):
            self.error(
                inv,
                mapping,
                "INVALID_CALL_INPUTS",
                "Call inputs must be a literal-key mapping",
            )
        seen: set[str] = set()
        for key in mapping.keys:
            if (
                not isinstance(key, ast.Constant)
                or not isinstance(key.value, str)
                or key.value in seen
            ):
                # Parse callee before rejecting, retaining both locations.
                child = self.capture.load(
                    inv.module.path.parent / path, span(inv.module.id, call)
                )
                callee = child.functions.get(function)
                self.error(
                    inv,
                    mapping,
                    "INVALID_CALL_INPUTS",
                    "Duplicate call input or nonliteral key",
                    related=[span(child.id, callee)] if callee else [],
                )
            seen.add(key.value)
        self.error(
            inv,
            node,
            "UNSUPPORTED_SYNTAX",
            "Only calculation_call permits unannotated assignment",
        )

    def body(
        self,
        inv: Invocation,
        section: Json,
        ids: set[str],
        grouped: bool,
        steps: list[PlanStep],
        labels: Mapping[str, str] | None = None,
    ) -> None:
        for step in steps:
            node = step.node
            if isinstance(node, ast.Assert):
                assert step.nodes is not None
                self.bind_expression(inv, step.nodes)
                local_id = f"input-precondition-{node.lineno}"
                item_id = identity("text", inv.id, local_id)
                ids.add(item_id)
                section["items"].append(
                    {
                        "kind": "text",
                        "id": item_id,
                        "metadata": self.metadata(inv, local_id, node),
                        "text": {"content": input_precondition_text(node, labels)},
                    }
                )
            elif isinstance(node, ast.AnnAssign):
                same_parameter_given = (
                    isinstance(node.target, ast.Name)
                    and isinstance(node.value, ast.Call)
                    and authoring_name(node.value.func) == "given"
                    and len(node.value.args) == 1
                    and not node.value.keywords
                    and isinstance(node.value.args[0], ast.Name)
                    and node.value.args[0].id == node.target.id
                )
                if (
                    not isinstance(node.target, ast.Name)
                    or node.value is None
                    or node.target.id in inv.symbols
                    or node.target.id in inv.calls
                    or node.target.id in inv.parameter_symbols
                    or (node.target.id in inv.parameters and not same_parameter_given)
                    or node.target.id in inv.module.imported
                    or node.target.id in inv.module.constants
                    or node.target.id.startswith("__cso_")
                ):
                    self.error(
                        inv,
                        node,
                        "DUPLICATE_IDENTITY",
                        "Symbols need unique simple names distinct from imports and constants",
                    )
                declared = symbol_annotation(node, inv.module.id, inv.module.aliases)
                if declared.is_final:
                    if "Final" not in inv.module.imported:
                        self.error(
                            inv,
                            node,
                            "UNSUPPORTED_SYNTAX",
                            "Import Final from typing for constant declarations",
                        )
                    if not numeric_literal(node.value):
                        self.error(
                            inv,
                            node.value,
                            "UNSUPPORTED_SYNTAX",
                            "Final constants must be initialized with a finite numeric literal",
                        )
                    declared.value_type.validate_value(
                        literal(node.value, inv.module.id),
                        location=span(inv.module.id, node.value),
                        stage="source",
                        type_code="CONSTANT_TYPE_MISMATCH",
                        subject=f"Constant {node.target.id!r}",
                    )
                spec = declared.metadata
                name = node.target.id
                local = spec.get("id", name)
                sid = identity("symbol", inv.id, local)
                self.validate_symbol_notation(inv, node, sid, spec)
                if sid in ids:
                    self.error(
                        inv, node, "DUPLICATE_IDENTITY", f"Duplicate symbol ID {local}"
                    )
                ids.add(sid)
                assert step.nodes is not None
                nodes = self.bind_expression(inv, step.nodes)
                if spec.get("conditional") == "table" and (
                    not nodes
                    or nodes[0].get("mode") != "FUNCTION"
                    or (nodes[0].get("funcSpec") or {}).get("id") != "fg.cnd"
                    or len(nodes[0].get("funcArgs") or ()) != 3
                ):
                    self.error(
                        inv,
                        node,
                        "INVALID_METADATA",
                        'conditional="table" requires a conditional (if/else) expression',
                    )
                root_key = spec.get("root_key", "n1")
                if root_key != "n1":
                    if any(n["key"] == root_key for n in nodes[1:]):
                        self.error(
                            inv,
                            node,
                            "DUPLICATE_IDENTITY",
                            "Root key collides with a formula node",
                        )
                    nodes[0]["key"] = root_key
                for operand in nodes:
                    if "parameterName" in operand.get("metadata", {}):
                        inv.uses.append(
                            {
                                "invocationId": inv.id,
                                "parameterName": operand["metadata"]["parameterName"],
                                "address": {"symbolId": sid, "nodeKey": operand["key"]},
                                "location": operand["metadata"]["location"],
                            }
                        )
                definition = {
                    "symbolId": sid,
                    "localId": local,
                    "variableName": name,
                    "definitionLocation": span(inv.module.id, node),
                }
                expr = node.value
                parameter_choices = None
                parameter_bounds = None
                if isinstance(expr, ast.Call) and authoring_name(expr.func) == "given":
                    arg = expr.args[0]
                    if isinstance(arg, ast.Name):
                        source = {"kind": "parameter", "parameterName": arg.id}
                        inv_def = self.definitions.get(
                            inv.module.path, inv.function.name
                        )
                        param_def = inv_def.parameters.get(arg.id)
                        if param_def is not None:
                            parameter_choices = (
                                param_def.declared.value_type.describe_choices()
                            )
                            parameter_bounds = (
                                param_def.declared.value_type.describe_bounds()
                            )
                    else:
                        source = {
                            "kind": "literal",
                            "value": literal(arg, inv.module.id),
                            "numericKind": numeric_kind(literal(arg, inv.module.id)),
                            "location": span(inv.module.id, arg),
                        }
                    definition.update(kind="input", givenSource=source)
                elif numeric_literal(expr):
                    definition.update(
                        kind="constant",
                        literal={
                            "value": literal(expr, inv.module.id),
                            "numericKind": numeric_kind(literal(expr, inv.module.id)),
                            "location": span(inv.module.id, expr),
                        },
                    )
                elif (
                    isinstance(expr, ast.Call)
                    and authoring_name(expr.func) == "documented_result"
                ):
                    definition.update(
                        kind="unsupported", reason="documented_result escape hatch"
                    )
                else:
                    definition.update(
                        kind="formula", address={"symbolId": sid, "nodeKey": root_key}
                    )
                symbol = {
                    "id": sid,
                    **(
                        {"notationScope": spec["notation_scope"]}
                        if "notation_scope" in spec
                        else {}
                    ),
                    "glyph": spec["glyph"],
                    "glyphPlaintext": spec["glyph"],
                    "description": spec["description"],
                    "unit": spec["unit"],
                    "comment": spec.get("comment", ""),
                    **({"choices": parameter_choices} if parameter_choices else {}),
                    **(
                        {"bounds": parameter_bounds}
                        if parameter_bounds is not None
                        else {}
                    ),
                    **(
                        {"conditional": "table"}
                        if spec.get("conditional") == "table"
                        else {}
                    ),
                    "valueTree": {"rootKey": root_key, "nodes": nodes},
                    "metadata": self.metadata(inv, local, node),
                }
                inv.symbols[name] = Symbol(
                    name, spec, node, definition, symbol, declared.numeric_type
                )
                inv.record["symbols"].append(definition)
                section["items"].append({"kind": "symbol", "symbol": symbol})
            elif isinstance(node, ast.Assign) and not grouped:
                planned_call = step.call
                if planned_call is None:
                    self._diagnose_invalid_assign(inv, node)
                self._check_call_site(inv, node, planned_call.binding)
                child = self.plan(
                    planned_call.target_path,
                    planned_call.function,
                    inv.id + "/" + planned_call.binding,
                    parent=inv,
                    call_node=node,
                    call_path=planned_call.path,
                    binding=planned_call.binding,
                    arguments=planned_call.arguments,
                )
                inv.calls[planned_call.binding] = child
                section["items"].append(
                    {
                        "kind": "section",
                        "id": child.section["id"],
                        "metadata": {
                            "invocationId": inv.id,
                            "location": span(inv.module.id, node),
                        },
                    }
                )
            elif isinstance(node, ast.With) and not grouped:
                if (
                    not is_document_section_with(node)
                    or "document_section" not in inv.module.imported
                ):
                    self.error(
                        inv,
                        node,
                        "UNSUPPORTED_SYNTAX",
                        "Only one unaliased document_section group is supported",
                    )
                config = kwargs(
                    node.items[0].context_expr,
                    inv.module.id,
                    {"id", "title", "metadata"},
                    {"id", "title"},
                )
                sid = identity("section", inv.id, config["id"])
                if sid == inv.section["id"] or sid in ids:
                    self.error(
                        inv, node, "DUPLICATE_IDENTITY", "Duplicate section identity"
                    )
                ids.add(sid)
                child = {
                    "id": sid,
                    "title": config["title"],
                    "metadata": self.metadata(
                        inv, config["id"], node, config.get("metadata")
                    ),
                    "items": [],
                }
                self.sections.append(child)
                section["items"].append(
                    {
                        "kind": "section",
                        "id": sid,
                        "metadata": self.metadata(inv, config["id"], node),
                    }
                )
                self.body(inv, child, ids, True, step.child_steps or [], labels)
            elif (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func) in {"method", "table"}
            ):
                from .comparison import place_comparison

                place_comparison(self, inv, node, section, ids)
            elif (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func)
                in {"check", "applicable", "boolean"}
            ):
                name = authoring_name(node.value.func)
                if name not in inv.module.imported:
                    self.error(
                        inv, node, "UNSUPPORTED_SYNTAX", f"Unimported helper {name}"
                    )
                continue
            elif (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func) in {"text", "figure"}
            ):
                self.content(inv, node, section, ids)
            elif isinstance(node, ast.Return) and not grouped:
                definition = self.definitions.get(inv.module.path, inv.function.name)
                for key, output in definition.outputs.items():
                    value = output.selection
                    self.bind_expression(inv, inv.source_plan.output_expressions[key])
                    symbol = (
                        inv.symbols[key]
                        if definition.legacy_return
                        else self.reference(inv, value)
                    )
                    source = (
                        {"kind": "symbol", "symbolId": symbol.cso["id"]}
                        if definition.legacy_return
                        else self.origin(inv, value)
                    )
                    inv.outputs[key] = symbol
                    inv.output_records.append(
                        {
                            "invocationId": inv.id,
                            "name": key,
                            "symbolId": symbol.cso["id"],
                            "source": source,
                            "location": span(inv.module.id, value),
                        }
                    )
            else:
                self.error(
                    inv,
                    node,
                    "UNSUPPORTED_SYNTAX",
                    f"Unsupported statement {type(node).__name__}",
                )

    def register_figure_asset(
        self,
        module: CapturedModule,
        data: Json,
        owner_id: str,
        node: ast.AST,
        *,
        inv: Invocation | None = None,
    ) -> str:
        def fail(code: str, message: str) -> NoReturn:
            if inv is not None and module is inv.module:
                self.error(inv, node, code, message)
            raise SourceError(code, message, location=span(module.id, node))

        path = data["path"]
        if not is_safe_relative_path(path):
            fail("INVALID_ASSET_PATH", "Figure needs a module-relative local path")
        try:
            requested_asset = module.path.parent / path
            asset_path = requested_asset.resolve(strict=True)
            asset_path.relative_to(self.capture.root)
            asset_bytes = asset_path.read_bytes()
        except (OSError, ValueError, RuntimeError) as error:
            fail("INVALID_ASSET_PATH", f"Missing or escaping asset: {path}: {error}")
        if data["media_type"] not in {"image/png", "image/jpeg", "image/svg+xml"}:
            fail("UNSUPPORTED_ASSET", "Unsupported figure media type")
        asset_id = identity("figure", owner_id, data["id"])
        self.asset_files[requested_asset.absolute()] = (asset_path, asset_bytes)
        self.assets[asset_id] = {
            "id": asset_id,
            "moduleId": module.id,
            "path": path,
            "mediaType": data["media_type"],
            "sha256": hashlib.sha256(asset_bytes).hexdigest(),
        }
        return asset_id

    def content(
        self, inv: Invocation, node: ast.Expr, section: Json, ids: set[str]
    ) -> None:
        kind = authoring_name(node.value.func)
        if kind not in inv.module.imported:
            self.error(inv, node, "UNSUPPORTED_SYNTAX", f"Unimported helper {kind}")
        fields = (
            {"id", "content"}
            if kind == "text"
            else {"id", "path", "media_type", "caption", "alt"}
        )
        data = kwargs(node.value, inv.module.id, fields, fields)
        item_id = identity(kind, inv.id, data["id"])
        if item_id in ids:
            self.error(inv, node, "DUPLICATE_IDENTITY", "Duplicate content ID")
        ids.add(item_id)
        item = {
            "kind": kind,
            "id": item_id,
            "metadata": self.metadata(inv, data["id"], node),
        }
        if kind == "text":
            item["text"] = {"content": data["content"]}
        else:
            asset_id = self.register_figure_asset(
                inv.module, data, inv.id, node, inv=inv
            )
            item["figure"] = {
                "assetId": asset_id,
                "caption": data["caption"],
                "alt": data["alt"],
            }
        section["items"].append(item)

    def finalize_module_constants(self) -> None:
        """Materialize each referenced module-level Final constant once at its LCA invocation."""
        if not self._pending_constants:
            return

        def is_replaced(inv_id: str) -> bool:
            return any(
                inv_id == case_id or inv_id.startswith(case_id + "/")
                for case_id in self.grouped_invocations
            )

        def ancestry(inv: Invocation) -> list[Invocation]:
            chain: list[Invocation] = []
            cur: Invocation | None = inv
            while cur is not None:
                chain.append(cur)
                cur = cur.parent
            chain.reverse()
            return chain

        def lca(users: list[Invocation]) -> Invocation:
            chains = [ancestry(u) for u in users]
            owner = chains[0][0]
            for depth in range(min(len(c) for c in chains)):
                candidate = chains[0][depth]
                if all(c[depth] is candidate for c in chains):
                    owner = candidate
                else:
                    break
            while owner.parent is not None and is_replaced(owner.id):
                owner = owner.parent
            return owner

        ordered = sorted(
            self._pending_constants.items(),
            key=lambda pair: (
                pair[1][0].declaring_module_id.encode("utf-8"),
                pair[1][0].declaration_location["start"]["line"],
                pair[1][0].declaration_location["start"]["column"],
            ),
        )

        id_map: dict[str, str] = {}
        final_by_pending_id: dict[str, Symbol] = {}
        per_owner_defs: dict[str, list[Json]] = {}
        per_owner_items: dict[str, list[Json]] = {}
        hoist_counter = 0

        for canon_key, (decl, pending_sym) in ordered:
            users = [
                inv
                for inv in self.invocations
                if any(
                    (d.declaring_module_id, d.declared_name) == canon_key
                    for d, _ in inv.constant_refs.values()
                )
            ]
            if not users:
                continue
            owner = lca(users)
            occupied = (
                set(owner.symbols)
                | set(owner.parameters)
                | set(owner.calls)
                | {d["localId"] for d in owner.record["symbols"]}
            )
            direct_local = next(
                (
                    lname
                    for lname, (d, _) in owner.constant_refs.items()
                    if (d.declaring_module_id, d.declared_name) == canon_key
                ),
                None,
            )
            if direct_local is not None and direct_local not in occupied:
                var_name = direct_local
                local_id = direct_local
            elif decl.declared_name not in occupied and decl.declared_name not in owner.module.imported:
                var_name = decl.declared_name
                local_id = decl.declared_name
            else:
                hoist_counter += 1
                var_name = f"__cso_const_{hoist_counter}_{decl.declared_name}"
                while var_name in occupied:
                    hoist_counter += 1
                    var_name = f"__cso_const_{hoist_counter}_{decl.declared_name}"
                local_id = var_name

            spec = decl.annotation.metadata
            final_sid = identity("symbol", owner.id, local_id)
            self.validate_symbol_notation(
                owner,
                None,
                final_sid,
                spec,
                location=decl.declaration_location,
            )
            definition: Json = {
                "symbolId": final_sid,
                "localId": local_id,
                "variableName": var_name,
                "definitionLocation": decl.declaration_location,
                "kind": "constant",
                "literal": {
                    "value": decl.value,
                    "numericKind": decl.numeric_kind,
                    "location": decl.literal_location,
                },
            }
            cso: Json = {
                "id": final_sid,
                **(
                    {"notationScope": spec["notation_scope"]}
                    if "notation_scope" in spec
                    else {}
                ),
                "glyph": spec["glyph"],
                "glyphPlaintext": spec["glyph"],
                "description": spec["description"],
                "unit": spec["unit"],
                "comment": spec.get("comment", ""),
                "valueTree": {
                    "rootKey": "n1",
                    "nodes": [
                        {
                            "key": "n1",
                            "mode": "LITERAL",
                            "draft": str(decl.value),
                            "literal": {
                                "kind": "number",
                                "numericKind": decl.numeric_kind,
                                "value": decl.value,
                            },
                            "metadata": {
                                "invocationId": owner.id,
                                "location": decl.literal_location,
                            },
                        }
                    ],
                },
                "metadata": {
                    "localId": local_id,
                    "invocationId": owner.id,
                    "location": decl.declaration_location,
                },
            }
            final_symbol = Symbol(
                var_name,
                spec,
                None,
                definition,
                cso,
                decl.annotation.numeric_type,
            )
            owner.symbols[var_name] = final_symbol
            owner.hoisted_constants.append((var_name, decl))
            per_owner_defs.setdefault(owner.id, []).append(definition)
            per_owner_items.setdefault(owner.id, []).append(
                {"kind": "symbol", "symbol": cso}
            )
            pending_sid = pending_sym.cso["id"]
            id_map[pending_sid] = final_sid
            final_by_pending_id[pending_sid] = final_symbol

            for user in users:
                bindings_list = user.record.setdefault("constantBindings", [])
                for lname, (d, bind_loc) in user.constant_refs.items():
                    if (d.declaring_module_id, d.declared_name) == canon_key:
                        user.constant_symbols[lname] = final_symbol
                        bindings_list.append(
                            {
                                "localName": lname,
                                "symbolId": final_sid,
                                "bindingLocation": bind_loc,
                            }
                        )

        # Insert definitions in canonical order at the front of each owner's record["symbols"]
        # (cross-module first, then same-module top-level constants, before parameters & body).
        for inv in self.invocations:
            defs = per_owner_defs.get(inv.id)
            if defs:
                cross_module = [
                    d
                    for d in defs
                    if d["definitionLocation"]["moduleId"] != inv.module.id
                ]
                same_module = [
                    d
                    for d in defs
                    if d["definitionLocation"]["moduleId"] == inv.module.id
                ]
                inv.record["symbols"] = [*cross_module, *same_module, *inv.record["symbols"]]

            items_to_insert = per_owner_items.get(inv.id)
            if items_to_insert:
                cross_items = [
                    it
                    for it in items_to_insert
                    if it["symbol"]["metadata"]["location"]["moduleId"] != inv.module.id
                ]
                same_items = [
                    it
                    for it in items_to_insert
                    if it["symbol"]["metadata"]["location"]["moduleId"] == inv.module.id
                ]
                ordered_items = [*cross_items, *same_items]
                sec_items = inv.section["items"]
                input_symbol_ids = {
                    s.cso["id"]
                    for s in inv.symbols.values()
                    if s.definition["kind"] == "input"
                }
                insert_at = 0
                while insert_at < len(sec_items):
                    entry = sec_items[insert_at]
                    if (
                        entry.get("kind") == "symbol"
                        and entry["symbol"]["id"] in input_symbol_ids
                    ):
                        insert_at += 1
                        continue
                    if (
                        entry.get("kind") == "text"
                        and isinstance(entry.get("metadata"), dict)
                        and str(entry["metadata"].get("localId", "")).startswith(
                            "input-precondition-"
                        )
                    ):
                        insert_at += 1
                        continue
                    break
                sec_items[insert_at:insert_at] = ordered_items

        # Rewrite all pending placeholder symbol IDs to final canonical symbol IDs.
        def rewrite_id(sid: str) -> str:
            return id_map.get(sid, sid)

        for section in self.sections:
            for item in section["items"]:
                if item.get("kind") == "symbol":
                    for node in item["symbol"]["valueTree"]["nodes"]:
                        if node.get("mode") == "SYMBOL" and "symbol" in node:
                            node["symbol"]["id"] = rewrite_id(node["symbol"]["id"])
        for inv in self.invocations:
            for binding in inv.record["inputBindings"]:
                if binding.get("kind") == "callerSymbol":
                    binding["source"]["symbolId"] = rewrite_id(
                        binding["source"]["symbolId"]
                    )
            for p in inv.parameters_v2:
                p["symbolId"] = rewrite_id(p["symbolId"])
                origin = p.get("origin")
                if isinstance(origin, dict) and origin.get("kind") == "symbol":
                    origin["symbolId"] = rewrite_id(origin["symbolId"])
            for out in inv.output_records:
                out["symbolId"] = rewrite_id(out["symbolId"])
                src = out.get("source")
                if isinstance(src, dict) and src.get("kind") == "symbol":
                    src["symbolId"] = rewrite_id(src["symbolId"])
            for k, sym in list(inv.outputs.items()):
                if sym.cso["id"] in final_by_pending_id:
                    inv.outputs[k] = final_by_pending_id[sym.cso["id"]]
            for k, sym in list(inv.parameter_symbols.items()):
                if sym.cso["id"] in final_by_pending_id:
                    inv.parameter_symbols[k] = final_by_pending_id[sym.cso["id"]]
