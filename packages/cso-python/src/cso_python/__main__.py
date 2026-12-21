from __future__ import annotations

import argparse
import sys


def main(argv: list[str] | None = None) -> int:
    arguments = sys.argv[1:] if argv is None else argv
    if arguments and arguments[0] == "authoring":
        from .guidance import authoring_from_argv

        return authoring_from_argv(arguments[1:])
    if arguments and arguments[0] == "catalog":
        from .catalog import catalog_from_argv

        return catalog_from_argv(arguments[1:])
    if arguments and arguments[0] == "lint":
        from .linting import lint_from_argv

        return lint_from_argv(arguments[1:])
    if arguments and arguments[0] == "bindings":
        from .bindings import bindings_from_argv

        return bindings_from_argv(arguments[1:])
    if arguments and arguments[0] == "execute":
        from .execution import execute_from_argv

        return execute_from_argv(arguments[1:])
    if arguments and arguments[0] == "execute-batch":
        from .execution import execute_batch_from_argv

        return execute_batch_from_argv(arguments[1:])
    if arguments and arguments[0] == "describe":
        from .describe import describe_from_argv

        return describe_from_argv(arguments[1:])
    if arguments and arguments[0] == "artifact-plan":
        from .artifact_plan import artifact_plan_from_argv

        return artifact_plan_from_argv(arguments[1:])
    from .exporter import add_export_arguments, export_from_args

    parser = argparse.ArgumentParser(
        prog="python -m cso_python",
        description="Author and export constrained Python calculations. Export is not numerical verification.",
    )
    commands = parser.add_subparsers(dest="command", required=True)
    export = commands.add_parser(
        "export",
        help="Export CalculationSourceObject JSON without numerical verification.",
        description="Export formulas and runtime results as CSO JSON; does not independently verify formulas.",
    )
    commands.add_parser(
        "execute",
        help="Capture source and emit execution evidence for core verification.",
    )
    commands.add_parser(
        "execute-batch",
        help="Capture source once and stream NDJSON batch execution evidence for core verification.",
    )
    commands.add_parser(
        "describe", help="Describe a calculation without executing authored code."
    )
    commands.add_parser("artifact-plan", help="Compile a browser calculation plan.")
    commands.add_parser(
        "authoring",
        help="Read, export, or verify version-matched authoring guidance and agent skills.",
    )
    commands.add_parser("catalog", help="List .cso.py calculations and downstream callers.")
    commands.add_parser("lint", help="Run static authoring quality checks on .cso.py files.")
    commands.add_parser("bindings", help="Generate typed calculation handles")
    add_export_arguments(export)
    return export_from_args(parser.parse_args(argv))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
