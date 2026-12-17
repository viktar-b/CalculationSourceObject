"""Describe a calculation's public interface without executing authored code."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .annotations import Annotation
from .definitions import Definitions, ParameterDefinition
from .source import Capture, Json, SourceError, numeric_kind, span


def _quantity(
    name: str, annotation: Annotation, *, location: Json, role: str
) -> Json:
    metadata = annotation.metadata
    if metadata is None:
        raise SourceError(
            "MISSING_METADATA",
            f"Definition manifest requires symbol metadata for {role} {name!r}",
            location=location,
        )
    return {
        "name": name,
        "numericType": annotation.numeric_type,
        "glyph": metadata["glyph"],
        "description": metadata["description"],
        "unit": metadata["unit"],
    }


def describe_input(name: str, parameter: ParameterDefinition, module_id: str) -> Json:
    item = _quantity(
        name,
        parameter.documented,
        location=span(module_id, parameter.node),
        role="input",
    )
    value_type = parameter.declared.value_type
    item["numericType"] = value_type.kind
    if parameter.default is not None:
        default_value = value_type.validate_default(
            parameter.default_value,
            location=span(module_id, parameter.default),
            name=name,
            unit=item["unit"],
        )
        item["default"] = default_value
        item["defaultNumericKind"] = numeric_kind(default_value)
    choices = value_type.describe_choices()
    if choices is not None:
        item["choices"] = choices
    bounds = value_type.describe_bounds()
    if bounds is not None:
        item["bounds"] = bounds
    return item


def describe(source: Path, function: str, *, root: Path | None = None) -> Json:
    try:
        if not function.isidentifier():
            raise SourceError(
                "INVALID_USAGE", "Function must be an identifier", stage="usage"
            )
        capture = Capture(source, root=root)
        definition = Definitions(capture).get(capture.entry, function)
        manifest = capture.manifest()
        entry = next(
            item for item in manifest if item["moduleId"] == definition.module.id
        )
        return {
            "ok": True,
            "definition": {
                "version": "1",
                "function": function,
                "fingerprint": definition.fingerprint,
                "entryModuleId": definition.module.id,
                "entrySourceHash": entry["sha256"],
                "sourceManifest": manifest,
                "sourceClosureHash": capture.closure_hash(),
                "inputs": [
                    describe_input(name, parameter, definition.module.id)
                    for name, parameter in definition.parameters.items()
                ],
                "outputs": [
                    _quantity(
                        name,
                        output.annotation,
                        location=span(definition.module.id, output.selection),
                        role="output",
                    )
                    for name, output in definition.outputs.items()
                ],
            },
            "diagnostics": [],
        }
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


class DescribeParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        print(
            json.dumps(
                {
                    "ok": False,
                    "diagnostics": [
                        {"code": "INVALID_USAGE", "message": message, "stage": "usage"}
                    ],
                }
            )
        )
        self.exit(2)


def describe_from_argv(argv: list[str]) -> int:
    parser = DescribeParser(
        prog="python -m cso_python describe",
        description="Describe a calculation interface without executing authored code.",
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--function", required=True, action="append")
    parser.add_argument("--project-root", action="append", default=[], type=Path)
    args = parser.parse_args(argv)
    if len(args.function) != 1 or len(args.project_root) > 1:
        response = {
            "ok": False,
            "diagnostics": [
                {
                    "code": "DUPLICATE_OPTION",
                    "message": "Duplicate --function or --project-root",
                    "stage": "usage",
                }
            ],
        }
    else:
        response = describe(
            args.source,
            args.function[0],
            root=args.project_root[0] if args.project_root else None,
        )
    print(json.dumps(response, ensure_ascii=False, allow_nan=False))
    return (
        0
        if response["ok"]
        else 2
        if any(item["stage"] == "usage" for item in response["diagnostics"])
        else 1
    )
