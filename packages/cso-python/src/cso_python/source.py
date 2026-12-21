"""Static, entry-bounded source capture for trusted local calculations."""

from __future__ import annotations

import ast
import hashlib
import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .function_calls import MATH_FUNCTION_NAMES

Json = dict[str, Any]
HELPERS = {
    "CalculationResults",
    "calculation",
    "section",
    "symbol",
    "bounds",
    "given",
    "load_calculation",
    "external_function",
    "load_external",
    "method",
    "table",
    "check",
    "applicable",
    "boolean",
    "documented_result",
    "calculation_call",
    "text",
    "figure",
    "document_section",
}
IMPORTS = {
    "__future__": {"annotations"},
    "typing": {"Annotated", "Any", "Final", "Literal", "TypeAlias"},
    "math": MATH_FUNCTION_NAMES | {"pi", "isclose"},
    "cso_python": HELPERS,
}


def authoring_name(node: ast.AST) -> str | None:
    """Recognize bare imports and supported qualified math names."""
    if isinstance(node, ast.Name):
        return node.id
    if (
        isinstance(node, ast.Attribute)
        and isinstance(node.value, ast.Name)
        and node.value.id == "math"
        and node.attr in MATH_FUNCTION_NAMES | {"pi"}
    ):
        return "math." + node.attr
    return None


def numeric_kind(value: int | float) -> str:
    return "int" if type(value) is int else "float"


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def identity(kind: str, invocation: str, local: str) -> str:
    return compact([kind, invocation, local])


def span(module: str, node: ast.AST) -> Json:
    return {
        "moduleId": module,
        "start": {"line": node.lineno, "column": node.col_offset},
        "end": {"line": node.end_lineno, "column": node.end_col_offset},
    }


def syntax_location(module: str, data: bytes, error: SyntaxError) -> Json | None:
    """Locate the complete offending source line using exact byte columns."""
    lines = data.splitlines()
    if error.lineno is None or not 1 <= error.lineno <= len(lines):
        return None
    return {
        "moduleId": module,
        "start": {"line": error.lineno, "column": 0},
        "end": {"line": error.lineno, "column": len(lines[error.lineno - 1])},
    }


class SourceError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        *,
        location: Json | None = None,
        stage: str = "source",
        related: list[Json] | None = None,
        **details: Any,
    ):
        super().__init__(message)
        self.diagnostic = {"code": code, "message": message, "stage": stage, **details}
        self.additional_diagnostics: list[Json] = []
        if location is not None:
            self.diagnostic["location"] = location
        if related:
            self.diagnostic["relatedLocations"] = related


def number(
    value: Any, location: Json | None = None, stage: str = "source"
) -> int | float:
    code = None
    if type(value) not in (int, float):
        code = "UNSUPPORTED_RESULT"
    elif isinstance(value, float) and not math.isfinite(value):
        code = "NON_FINITE_VALUE"
    elif isinstance(value, int) and abs(value) > 2**53 - 1:
        code = "UNSUPPORTED_NUMERIC_RANGE"
    if code:
        kind = (
            "python-int"
            if type(value) is int
            else "python-float" if type(value) is float else "unsupported"
        )
        display = (
            hex(value)
            if type(value) is int and value.bit_length() > 13000
            else repr(value)
        )
        raise SourceError(
            code,
            f"Unsupported numeric value: {display}",
            location=location,
            stage=stage,
            valueDisplay={"kind": kind, "text": display},
        )
    return value


def json_native(value: Any) -> bool:
    if value is None or type(value) in (bool, str):
        return True
    if type(value) is int:
        return abs(value) <= 2**53 - 1
    if type(value) is float:
        return math.isfinite(value) and (
            not value.is_integer() or abs(value) <= 2**53 - 1
        )
    if type(value) is list:
        return all(json_native(item) for item in value)
    if type(value) is dict:
        return all(
            type(key) is str and json_native(item) for key, item in value.items()
        )
    return False


def literal(node: ast.AST, module: str, *, json_only: bool = False) -> Any:
    for child in ast.walk(node):
        if isinstance(child, ast.Dict):
            keys = [literal(k, module) for k in child.keys if k is not None]
            if len(keys) != len(child.keys) or len({compact(k) for k in keys}) != len(
                keys
            ):
                raise SourceError(
                    "DUPLICATE_MAPPING_KEY",
                    "Duplicate keys or dictionary expansion",
                    location=span(module, child),
                )
    try:
        value = ast.literal_eval(node)
        if json_only and not json_native(value):
            raise SourceError(
                "INVALID_METADATA",
                "Metadata requires string object keys and JSON-native finite values with safe integers",
                location=span(module, node),
            )
        compact(value).encode("utf-8")
        return value
    except (ValueError, TypeError, SyntaxError, UnicodeError) as error:
        raise SourceError(
            "INVALID_LITERAL",
            "Expected a finite JSON literal",
            location=span(module, node),
        ) from error


def numeric_literal(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Constant)
        and type(node.value) in (int, float)
        or isinstance(node, ast.UnaryOp)
        and isinstance(node.op, ast.USub)
        and isinstance(node.operand, ast.Constant)
        and type(node.operand.value) in (int, float)
    )


def numeric_literal_value(node: ast.AST) -> int | float | None:
    """Return finite numeric literal value, or None if node is not a finite numeric literal."""
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        if isinstance(node.value, float) and not math.isfinite(node.value):
            return None
        return node.value
    if (
        isinstance(node, ast.UnaryOp)
        and isinstance(node.op, ast.USub)
        and isinstance(node.operand, ast.Constant)
        and type(node.operand.value) in (int, float)
    ):
        value = -node.operand.value
        if isinstance(value, float) and not math.isfinite(value):
            return None
        return value
    return None


def find_decorator(fn: ast.FunctionDef, name: str) -> ast.Call | None:
    for decorator in fn.decorator_list:
        if isinstance(decorator, ast.Call) and authoring_name(decorator.func) == name:
            return decorator
    return None


def is_docstring_stmt(node: ast.stmt) -> bool:
    return (
        isinstance(node, ast.Expr)
        and isinstance(node.value, ast.Constant)
        and isinstance(node.value.value, str)
    )


def is_document_section_with(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.With)
        and len(node.items) == 1
        and node.items[0].optional_vars is None
        and isinstance(node.items[0].context_expr, ast.Call)
        and authoring_name(node.items[0].context_expr.func) == "document_section"
    )


def extract_string_subscript(node: ast.AST) -> tuple[str, str] | None:
    if (
        isinstance(node, ast.Subscript)
        and isinstance(node.value, ast.Name)
        and isinstance(node.slice, ast.Constant)
        and isinstance(node.slice.value, str)
    ):
        return node.value.id, node.slice.value
    return None


def is_safe_relative_path(path: Any) -> bool:
    return (
        isinstance(path, str)
        and bool(path)
        and not Path(path).is_absolute()
        and "\\" not in path
        and ":" not in path
        and "\0" not in path
    )


def all_parameter_nodes(fn: ast.FunctionDef) -> list[ast.arg]:
    return [*fn.args.posonlyargs, *fn.args.args, *fn.args.kwonlyargs]


def parameter_defaults(fn: ast.FunctionDef) -> dict[str, ast.expr]:
    defaults: dict[str, ast.expr] = (
        dict(
            zip(
                [a.arg for a in fn.args.args][-len(fn.args.defaults) :],
                fn.args.defaults,
            )
        )
        if fn.args.defaults
        else {}
    )
    defaults.update(
        {
            a.arg: d
            for a, d in zip(fn.args.kwonlyargs, fn.args.kw_defaults)
            if d is not None
        }
    )
    return defaults


def kwargs(call: ast.Call, module: str, allowed: set[str], required: set[str]) -> Json:
    if call.args:
        raise SourceError(
            "INVALID_METADATA",
            "Metadata accepts keyword arguments only",
            location=span(module, call),
        )
    result = {}
    for kw in call.keywords:
        if kw.arg not in allowed or kw.arg in result:
            raise SourceError(
                "INVALID_METADATA",
                f"Unknown or duplicate keyword {kw.arg!r}",
                location=span(module, kw),
            )
        result[kw.arg] = literal(kw.value, module, json_only=kw.arg == "metadata")
    if not required <= result.keys():
        raise SourceError(
            "MISSING_METADATA",
            f"Missing metadata: {sorted(required - result.keys())}",
            location=span(module, call),
        )
    for key, value in result.items():
        if key == "metadata":
            valid = isinstance(value, dict)
            if valid and {"localId", "invocationId", "location"} & value.keys():
                valid = False
        elif key == "root":
            valid = type(value) is bool
        elif key == "labels":
            valid = isinstance(value, dict)
        elif key == "conditional":
            valid = isinstance(value, str) and value in {"brace", "table"}
        else:
            valid = isinstance(value, str) and (
                bool(value) or key in {"comment", "unit"}
            )
        if not valid:
            raise SourceError(
                "INVALID_METADATA", f"Invalid {key}", location=span(module, call)
            )
    return result


@dataclass(frozen=True)
class ConstantDeclaration:
    declaring_module_id: str
    declaring_path: Path
    declared_name: str
    value: int | float
    numeric_kind: str
    annotation: Any
    declaration_location: Json
    literal_location: Json


@dataclass
class CapturedModule:
    path: Path
    id: str
    data: bytes
    tree: ast.Module
    functions: dict[str, ast.FunctionDef]
    imported: set[str]
    aliases: dict[str, Any] = field(default_factory=dict)
    constants: dict[str, tuple[ConstantDeclaration, Json]] = field(default_factory=dict)
    handles: dict[str, Any] = field(default_factory=dict)
    local_imports: dict[tuple[int, str], Path] = field(default_factory=dict)
    externals: dict[str, Any] = field(default_factory=dict)
    adapter: bool = False


@dataclass
class Symbol:
    name: str
    spec: Json
    node: ast.AnnAssign | None
    definition: Json
    cso: Json
    numeric_type: str


@dataclass
class Invocation:
    module: CapturedModule
    function: ast.FunctionDef
    id: str
    calculation: Json
    parameters: dict[str, ast.arg]
    defaults: dict[str, ast.expr]
    record: Json
    section: Json
    symbols: dict[str, Symbol] = field(default_factory=dict)
    calls: dict[str, Invocation] = field(default_factory=dict)
    call_node: ast.Assign | None = None
    call_path: str | None = None
    parent: Invocation | None = None
    parameters_v2: list[Json] = field(default_factory=list)
    uses: list[Json] = field(default_factory=list)
    outputs: dict[str, Any] = field(default_factory=dict)
    output_records: list[Json] = field(default_factory=list)
    signature_inputs: set[str] = field(default_factory=set)
    parameter_symbols: dict[str, Symbol] = field(default_factory=dict)
    constant_refs: dict[str, tuple[ConstantDeclaration, Json]] = field(
        default_factory=dict
    )
    constant_symbols: dict[str, Symbol] = field(default_factory=dict)
    hoisted_constants: list[tuple[str, ConstantDeclaration]] = field(
        default_factory=list
    )
    external: Any = None
    source_plan: Any = None


class Capture:
    @staticmethod
    def _resolve_root(root: Path) -> tuple[Path, Path]:
        requested_root = root.absolute()
        try:
            resolved_root = root.resolve(strict=True)
        except (OSError, RuntimeError) as error:
            raise SourceError(
                "INVALID_PROJECT_ROOT",
                f"Project root is missing or unreadable: {root}",
                stage="usage",
            ) from error
        if not resolved_root.is_dir():
            raise SourceError(
                "INVALID_PROJECT_ROOT",
                f"Project root must be a directory: {root}",
                stage="usage",
            )
        return requested_root, resolved_root

    @classmethod
    def for_root(cls, root: Path, *, for_bindings: bool = False) -> Capture:
        """Create a root-scoped Capture for loading multiple sources under one directory."""
        instance = cls.__new__(cls)
        requested_root, resolved_root = cls._resolve_root(root)
        instance.entry = resolved_root
        instance.root = resolved_root
        instance._explicit_root = True
        instance.resolutions = {requested_root: resolved_root}
        instance.modules = {}
        instance.loading = set()
        instance.for_bindings = for_bindings
        return instance

    def __init__(self, entry: Path, root: Path | None = None):
        requested_entry = entry.absolute()
        self.entry = entry.resolve(strict=True)
        self.resolutions = {requested_entry: self.entry}
        self._explicit_root = root is not None
        if root is None:
            self.root = self.entry.parent
        else:
            requested_root, resolved_root = self._resolve_root(root)
            try:
                self.entry.relative_to(resolved_root)
            except ValueError as error:
                raise SourceError(
                    "INVALID_PROJECT_ROOT",
                    f"Entry file {entry} must be inside project root {root}",
                    stage="usage",
                ) from error
            self.root = resolved_root
            self.resolutions[requested_root] = resolved_root
        self.modules: dict[Path, CapturedModule] = {}
        self.loading: set[Path] = set()
        self.for_bindings = False

    def resolve(self, path: Path, location: Json | None = None) -> Path:
        requested = path.absolute()
        try:
            resolved = path.resolve(strict=True)
            relative = resolved.relative_to(self.root).as_posix()
            relative.encode("utf-8")
        except (OSError, ValueError, RuntimeError, UnicodeError) as error:
            boundary = "project root" if self._explicit_root else "entry directory"
            raise SourceError(
                "INVALID_DEPENDENCY_PATH",
                f"Dependency is missing or outside {boundary}: {path}",
                location=location,
            ) from error
        if (
            not resolved.is_file()
            or not relative.endswith(".py")
            or "\\" in relative
            or ":" in relative
            or "\0" in relative
        ):
            raise SourceError(
                "INVALID_DEPENDENCY_PATH",
                f"Expected a local .cso.py file: {path}",
                location=location,
            )
        self.resolutions[requested] = resolved
        return resolved

    def unchanged(self) -> bool:
        try:
            if any(
                requested.resolve(strict=True) != resolved
                for requested, resolved in self.resolutions.items()
            ):
                return False
            return all(
                module.path.read_bytes() == module.data
                for module in self.modules.values()
            )
        except (OSError, RuntimeError):
            return False

    def load(self, path: Path, location: Json | None = None) -> CapturedModule:
        path = self.resolve(path, location)
        if path in self.modules:
            return self.modules[path]
        if path in self.loading:
            raise SourceError(
                "DEPENDENCY_CYCLE", "Local import cycle", location=location
            )
        self.loading.add(path)
        try:
            captured = self._load_uncached(path, location)
        finally:
            self.loading.discard(path)
        self.modules[path] = captured
        return captured

    def _load_uncached(self, path: Path, location: Json | None) -> CapturedModule:
        module = path.relative_to(self.root).as_posix()
        data = path.read_bytes()
        try:
            source = data.decode("utf-8")
            tree = ast.parse(source, filename=str(path))
        except SyntaxError as error:
            raise SourceError(
                "INVALID_SOURCE",
                f"{module}: {error}",
                location=syntax_location(module, data, error),
                related=[location] if location else None,
            ) from error
        except UnicodeError as error:
            raise SourceError(
                "INVALID_SOURCE", f"{module}: {error}", location=location
            ) from error
        from .annotations import annotation, unwrap_final

        functions = {}
        aliases = {}
        constants: dict[str, tuple[ConstantDeclaration, Json]] = {}
        handles = {}
        externals = {}
        local_imports: dict[tuple[int, str], Path] = {}
        imported = set()
        bound = set()
        seen_function = False
        for node in tree.body:
            names: list[str] = []
            if (
                isinstance(node, ast.ImportFrom)
                and node.level == 0
                and node.module in IMPORTS
            ):
                if any(
                    a.asname or a.name not in IMPORTS[node.module] for a in node.names
                ):
                    self.unsupported(module, node, "Unapproved or aliased import")
                names = [a.name for a in node.names]
                imported.update(names)
            elif isinstance(node, ast.ImportFrom):
                if (node.module or "").startswith("cso_python."):
                    self.unsupported(module, node, "Unapproved or aliased import")
                if node.module is None or any(a.name == "*" for a in node.names):
                    self.unsupported(module, node, "Use explicit local imports")
                folder = path.parent if node.level else self.root
                for _ in range(max(0, node.level - 1)):
                    folder = folder.parent
                module_path = folder.joinpath(*node.module.split("."))
                target = module_path.with_suffix(".py")
                if not target.exists() and (module_path / "__init__.py").exists():
                    target = module_path / "__init__.py"
                if self.for_bindings and node.module.startswith("_cso_bindings."):
                    external = node.module.startswith("_cso_bindings._external.")
                    target_source = self.root.joinpath(
                        *node.module.split(".")[2 if external else 1 :]
                    ).with_suffix(".py" if external else ".cso.py")
                    if external and not target_source.exists():
                        initializer = target_source.with_suffix("") / "__init__.py"
                        if initializer.exists():
                            target_source = initializer
                    self.resolve(target_source, span(module, node))
                    for entry in node.names:
                        handles[entry.asname or entry.name] = {
                            "path": target_source,
                            "function": entry.name,
                            "fingerprint": None,
                            **({"kind": "external"} if external else {}),
                        }
                else:
                    # Python imports package initializers too. Capture and preflight
                    # them so direct and captured imports cannot hide module effects.
                    for folder in reversed(target.parents):
                        if folder == self.root or not folder.is_relative_to(self.root):
                            continue
                        initializer = folder / "__init__.py"
                        if initializer.exists():
                            self.load(initializer, span(module, node))
                    dependency = self.load(target, span(module, node))
                    local_imports[(node.level, node.module)] = dependency.path
                    for entry in node.names:
                        name = entry.asname or entry.name
                        if entry.name in dependency.aliases:
                            aliases[name] = dependency.aliases[entry.name]
                        elif entry.name in dependency.constants:
                            if seen_function:
                                self.unsupported(
                                    module,
                                    node,
                                    "Constant imports must precede function definitions",
                                )
                            decl, _ = dependency.constants[entry.name]
                            bind_loc = (
                                span(module, entry)
                                if getattr(entry, "lineno", None) is not None
                                else span(module, node)
                            )
                            constants[name] = (decl, bind_loc)
                        elif entry.name in dependency.handles:
                            handles[name] = dependency.handles[entry.name]
                        else:
                            self.unsupported(
                                module,
                                node,
                                "Local imports expose only metadata aliases, constants, and calculation handles",
                            )
                names = [entry.asname or entry.name for entry in node.names]
                imported.update(names)
            elif isinstance(node, ast.AnnAssign):
                is_type_alias = (
                    isinstance(node.target, ast.Name)
                    and isinstance(node.annotation, ast.Name)
                    and node.annotation.id == "TypeAlias"
                    and "TypeAlias" in imported
                    and node.value is not None
                )
                is_final_decl = (
                    isinstance(node.annotation, ast.Subscript)
                    and authoring_name(node.annotation.value) == "Final"
                ) or (
                    isinstance(node.annotation, ast.Name)
                    and node.annotation.id == "Final"
                )
                if is_type_alias:
                    declared = annotation(node.value, module, aliases)
                    if declared.metadata is not None and "conditional" in declared.metadata:
                        raise SourceError(
                            "INVALID_METADATA",
                            "conditional is supported only on body symbol assignments",
                            location=span(module, node),
                        )
                    if (
                        declared.metadata is None
                        and not declared.value_type.has_bounds
                        or declared.metadata is not None
                        and {"id", "root_key"} & declared.metadata.keys()
                    ):
                        self.unsupported(
                            module,
                            node,
                            "Shared metadata requires symbol metadata or bounds without local identity fields",
                        )
                    self._require_annotation_imports(module, node, node.value, imported)
                    aliases[node.target.id] = declared
                    names = [node.target.id]
                elif is_final_decl:
                    if seen_function:
                        self.unsupported(
                            module,
                            node,
                            "Module constants must precede function definitions",
                        )
                    if "Final" not in imported:
                        self.unsupported(
                            module,
                            node,
                            "Import Final from typing for constant declarations",
                        )
                    if not isinstance(node.target, ast.Name) or node.value is None:
                        self.unsupported(
                            module,
                            node,
                            "Module constants require a simple name and literal value",
                        )
                    _, inner = unwrap_final(node.annotation, module)
                    declared = annotation(inner, module, aliases)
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
                            "Constants require symbol metadata",
                            location=span(module, node),
                        )
                    if "conditional" in declared.metadata:
                        raise SourceError(
                            "INVALID_METADATA",
                            "conditional is supported only on body symbol assignments",
                            location=span(module, node),
                        )
                    if {"id", "root_key"} & declared.metadata.keys():
                        self.unsupported(
                            module,
                            node,
                            "Module constants cannot declare local id or root_key metadata",
                        )
                    self._require_annotation_imports(module, node, inner, imported)
                    if not numeric_literal(node.value):
                        self.unsupported(
                            module,
                            node.value,
                            "Constants must be initialized with a finite numeric literal",
                        )
                    val = declared.value_type.validate_value(
                        literal(node.value, module),
                        location=span(module, node.value),
                        stage="source",
                        type_code="CONSTANT_TYPE_MISMATCH",
                        subject=f"Constant {node.target.id!r}",
                    )
                    decl_loc = span(module, node)
                    lit_loc = span(module, node.value)
                    decl = ConstantDeclaration(
                        declaring_module_id=module,
                        declaring_path=path,
                        declared_name=node.target.id,
                        value=val,
                        numeric_kind=numeric_kind(val),
                        annotation=declared,
                        declaration_location=decl_loc,
                        literal_location=lit_loc,
                    )
                    constants[node.target.id] = (decl, decl_loc)
                    names = [node.target.id]
                else:
                    self.unsupported(
                        module,
                        node,
                        "Module annotations must declare TypeAlias metadata or Final constants",
                    )
            elif (
                isinstance(node, ast.Assign)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func)
                in {"load_calculation", "load_external"}
            ):
                if not (
                    len(node.targets) == 1
                    and isinstance(node.targets[0], ast.Name)
                    and authoring_name(node.value.func) in imported
                    and len(node.value.args) == 1
                ):
                    self.unsupported(module, node, "Bind one named calculation handle")
                target = literal(node.value.args[0], module)
                is_external = authoring_name(node.value.func) == "load_external"
                allowed_keys = {"function", "fingerprint", "project_root"}
                settings = kwargs(
                    ast.copy_location(
                        ast.Call(
                            func=node.value.func, args=[], keywords=node.value.keywords
                        ),
                        node.value,
                    ),
                    module,
                    allowed_keys,
                    {"function"},
                )
                if "project_root" in settings:
                    handle_label = "External handle" if is_external else "Calculation handle"
                    handle_root = settings["project_root"]
                    if not isinstance(handle_root, str) or Path(handle_root).is_absolute():
                        self.unsupported(
                            module,
                            node,
                            f"{handle_label} project_root requires a relative directory path",
                        )
                    try:
                        resolved_handle_root = (path.parent / handle_root).resolve(
                            strict=True
                        )
                        resolved_handle_root.relative_to(self.root)
                    except (OSError, ValueError, RuntimeError) as error:
                        boundary = (
                            "project root" if self._explicit_root else "entry directory"
                        )
                        raise SourceError(
                            "INVALID_DEPENDENCY_PATH",
                            f"{handle_label} project_root is missing or outside {boundary}: {handle_root}",
                            location=span(module, node),
                        ) from error
                    if not resolved_handle_root.is_dir():
                        raise SourceError(
                            "INVALID_DEPENDENCY_PATH",
                            f"{handle_label} project_root must be a directory: {handle_root}",
                            location=span(module, node),
                        )
                if (
                    not isinstance(target, str)
                    or Path(target).is_absolute()
                    or not target.endswith(".py" if is_external else ".cso.py")
                ):
                    self.unsupported(
                        module,
                        node,
                        "External handles require a relative .py path"
                        if is_external
                        else "Calculation handles require a relative .cso.py path",
                    )
                handles[node.targets[0].id] = {
                    "path": self.resolve(path.parent / target, span(module, node)),
                    "function": settings["function"],
                    "fingerprint": settings.get("fingerprint"),
                    **({"kind": "external"} if is_external else {}),
                }
                names = [node.targets[0].id]
            elif (
                isinstance(node, ast.Assign)
                and isinstance(node.value, ast.Call)
                and authoring_name(node.value.func) == "external_function"
            ):
                if "external_function" not in imported:
                    self.unsupported(
                        module,
                        node,
                        "Import external_function before declaring an adapter",
                    )
                from .external import read_declaration

                declaration = read_declaration(self, path, node, aliases)
                externals[declaration.name] = declaration
                names = [declaration.name]
            elif (
                isinstance(node, ast.Import)
                and len(node.names) == 1
                and node.names[0].name == "math"
                and node.names[0].asname is None
            ):
                names = ["math"]
                imported.add("math")
            elif is_docstring_stmt(node):
                pass
            elif (
                isinstance(node, ast.Assign)
                and len(node.targets) == 1
                and isinstance(node.targets[0], ast.Name)
            ):
                literal(node.value, module)
                names = [node.targets[0].id]
            elif isinstance(node, ast.FunctionDef):
                seen_function = True
                names = [node.name]
                self.safe_signature(module, node, imported, aliases)
                for decorator in node.decorator_list:
                    if not isinstance(decorator, ast.Call) or authoring_name(
                        decorator.func
                    ) not in {"calculation", "section"}:
                        self.unsupported(module, decorator, "Unsupported decorator")
                    name = authoring_name(decorator.func)
                    if name not in imported:
                        self.unsupported(
                            module, decorator, "Unimported authoring helper"
                        )
                    if name == "calculation":
                        kwargs(
                            decorator,
                            module,
                            {"id", "title", "schema_version", "metadata"},
                            {"id", "title"},
                        )
                    else:
                        kwargs(
                            decorator,
                            module,
                            {"id", "title", "root", "metadata"},
                            {"title"},
                        )
                functions[node.name] = node
            elif self.main_guard(node):
                # Never run this branch: captured modules use a non-main name.
                pass
            else:
                self.unsupported(module, node, "Unsupported module statement")
            for name in names:
                if (
                    name.startswith("__")
                    or name in bound
                    or (name in HELPERS and name not in imported)
                ):
                    self.unsupported(
                        module, node, f"Duplicate or reserved module binding {name}"
                    )
                bound.add(name)
        if not path.name.endswith(".cso.py") and functions:
            raise SourceError(
                "UNSUPPORTED_SYNTAX",
                "Local metadata and binding modules cannot contain executable functions",
            )
        return CapturedModule(
            path,
            module,
            data,
            tree,
            functions,
            imported,
            aliases,
            constants,
            handles,
            local_imports,
            externals,
        )

    def capture_adapter(self, path: Path, location: Json) -> CapturedModule:
        path = self.resolve(path, location)
        if path in self.loading or path.name.endswith(".cso.py"):
            raise SourceError(
                "INVALID_ADAPTER",
                "Use a separate ordinary Python adapter file",
                location=location,
            )
        if path in self.modules:
            if not self.modules[path].adapter:
                raise SourceError(
                    "INVALID_ADAPTER",
                    "An adapter cannot also be a metadata or calculation module",
                    location=location,
                )
            return self.modules[path]
        data = path.read_bytes()
        try:
            tree = ast.parse(data.decode("utf-8"), filename=str(path))
        except (SyntaxError, UnicodeError) as error:
            raise SourceError(
                "INVALID_ADAPTER", str(error), location=location
            ) from error
        for node in ast.walk(tree):
            if isinstance(node, (ast.Import, ast.ImportFrom)):
                imported_names = (
                    [entry.name for entry in node.names]
                    if isinstance(node, ast.Import)
                    else [node.module or ""]
                )
                if isinstance(node, ast.ImportFrom) and node.level:
                    raise SourceError(
                        "UNSUPPORTED_ADAPTER_IMPORT",
                        "Project-local adapter imports are unsupported; install a package or use one file",
                        location=location,
                    )
                for name in imported_names:
                    parts = name.split(".")
                    for folder in (self.root, path.parent):
                        for length in range(1, len(parts) + 1):
                            candidate = folder.joinpath(*parts[:length])
                            if (
                                candidate.with_suffix(".py").exists()
                                or candidate.is_dir()
                            ):
                                raise SourceError(
                                    "UNSUPPORTED_ADAPTER_IMPORT",
                                    f"Project-local adapter import {name!r} is unsupported",
                                    location=location,
                                )
        module = CapturedModule(
            path,
            path.relative_to(self.root).as_posix(),
            data,
            tree,
            {},
            set(),
            adapter=True,
        )
        self.modules[path] = module
        return module

    @staticmethod
    def main_guard(node: ast.AST) -> bool:
        return (
            isinstance(node, ast.If)
            and not node.orelse
            and ast.dump(node.test)
            == ast.dump(ast.parse('__name__ == "__main__"', mode="eval").body)
        )

    @staticmethod
    def unsupported(module: str, node: ast.AST, message: str) -> None:
        raise SourceError("UNSUPPORTED_SYNTAX", message, location=span(module, node))

    def _require_annotation_imports(
        self, module: str, node: ast.AST, expr: ast.AST, imported: set[str]
    ) -> None:
        from .annotations import uses_annotated, uses_bounds, uses_literal, uses_symbol

        if uses_annotated(expr) and "Annotated" not in imported:
            self.unsupported(
                module, node, "Import Annotated from typing for input metadata"
            )
        if uses_symbol(expr) and "symbol" not in imported:
            self.unsupported(
                module, node, "Import symbol from cso_python for input metadata"
            )
        if uses_bounds(expr) and "bounds" not in imported:
            self.unsupported(
                module, node, "Import bounds from cso_python for bounded inputs"
            )
        if uses_literal(expr) and "Literal" not in imported:
            self.unsupported(
                module, node, "Import Literal from typing for choice inputs"
            )

    def safe_signature(
        self,
        module: str,
        fn: ast.FunctionDef,
        imported: set[str],
        aliases: dict | None = None,
    ) -> None:
        if getattr(fn, "type_params", []):
            self.unsupported(module, fn, "Generic function parameters are unsupported")
        for node, is_return in [
            *(
                (a.annotation, False)
                for a in [*fn.args.posonlyargs, *fn.args.args, *fn.args.kwonlyargs]
                if a.annotation
            ),
            *([(fn.returns, True)] if fn.returns else []),
        ]:
            if not (
                isinstance(node, ast.Name)
                and node.id in {"float", "int", "CalculationResults", "Any"}
                or isinstance(node, ast.Constant)
                and node.value is None
            ):
                from .annotations import annotation, uses_final

                if uses_final(node):
                    self.unsupported(
                        module,
                        node,
                        "Final constants must be declared at module scope or in the calculation body, not in function signatures",
                    )
                declared = annotation(node, module, aliases or {})
                if is_return and declared.value_type.has_choices:
                    self.unsupported(
                        module,
                        node,
                        "Literal choices are supported only on calculation input parameters",
                    )
                if is_return and declared.value_type.has_bounds:
                    self.unsupported(
                        module,
                        node,
                        "Input bounds are supported only on calculation input parameters",
                    )
                if declared.metadata is not None and "conditional" in declared.metadata:
                    raise SourceError(
                        "INVALID_METADATA",
                        "conditional is supported only on body symbol assignments",
                        location=span(module, node),
                    )
                self._require_annotation_imports(module, node, node, imported)
            if (
                isinstance(node, ast.Name)
                and node.id in {"CalculationResults", "Any"}
                and node.id not in imported
            ):
                self.unsupported(module, node, "Unimported type annotation")
        for default in [
            *fn.args.defaults,
            *(d for d in fn.args.kw_defaults if d is not None),
        ]:
            if not numeric_literal(default):
                self.unsupported(
                    module, default, "Function defaults must be finite numeric literals"
                )
            number(literal(default, module), span(module, default))

    def manifest(self) -> list[Json]:
        return sorted(
            [
                {"moduleId": m.id, "sha256": hashlib.sha256(m.data).hexdigest()}
                for m in self.modules.values()
            ],
            key=lambda m: m["moduleId"].encode("utf-8"),
        )

    def closure_hash(self) -> str:
        return hashlib.sha256(
            compact([[m["moduleId"], m["sha256"]] for m in self.manifest()]).encode(
                "utf-8"
            )
        ).hexdigest()
