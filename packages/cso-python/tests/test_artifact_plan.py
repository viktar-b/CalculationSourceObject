import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from cso_python.__main__ import main
from cso_python.artifact_plan import build_artifact_plan
from cso_python.source import SourceError

SOURCE = """from typing import Annotated, TypeAlias
from cso_python import calculation, section, symbol, text, documented_result
Ratio: TypeAlias = Annotated[float, symbol(glyph="r", description="Ratio", unit="")]
Count: TypeAlias = Annotated[int, symbol(glyph="n", description="Count", unit="")]
Scaled: TypeAlias = Annotated[float, symbol(glyph="s", description="Scaled count", unit="")]
Adjusted: TypeAlias = Annotated[float, symbol(glyph="a", description="Adjusted count", unit="")]

@calculation(id="example", title="Scaling")
@section(title="Inputs and scale", root=True)
def calculate(count: Count, ratio: Ratio = 2):
    text(id="assume", content="Assume a fixed ratio.")
    scaled: Scaled = count * ratio
    adjusted: Adjusted = -scaled / 2.0
    return {"total": adjusted, "factor": ratio}
"""


class ArtifactPlanTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.source = Path(temporary.name) / "example.cso.py"
        self.source.write_text(SOURCE)

    def test_plan_keeps_source_order_input_kinds_and_output_selections(self):
        plan = build_artifact_plan(self.source, "calculate")
        self.assertEqual(
            (plan["version"], plan["title"], plan["sectionTitle"]),
            (1, "Scaling", "Inputs and scale"),
        )
        self.assertNotIn("default", plan["inputs"][0])
        self.assertEqual(
            plan["inputs"][1],
            {
                "name": "ratio",
                "description": "Ratio",
                "glyph": "r",
                "unit": "",
                "numericType": "float",
                "default": 2,
                "defaultNumericKind": "int",
            },
        )
        prose, first, second = plan["items"]
        self.assertEqual(prose, {"kind": "text", "content": "Assume a fixed ratio."})
        self.assertEqual(
            (first["name"], first["description"], first["numericType"]),
            ("scaled", "Scaled count", "float"),
        )
        self.assertEqual(first["nodes"][0]["functionId"], "fg.multiply")
        self.assertEqual(
            second["nodes"],
            [
                {
                    "key": "n1",
                    "mode": "FUNCTION",
                    "functionId": "fg.divide",
                    "args": ["n2", "n4"],
                },
                {
                    "key": "n2",
                    "mode": "FUNCTION",
                    "functionId": "fg.uminus",
                    "args": ["n3"],
                },
                {"key": "n3", "mode": "SYMBOL", "name": "scaled"},
                {"key": "n4", "mode": "LITERAL", "value": 2.0, "numericKind": "float"},
            ],
        )
        self.assertEqual(second["rootKey"], second["nodes"][0]["key"])
        self.assertEqual(
            plan["outputs"],
            [
                {"name": "total", "symbol": "adjusted"},
                {"name": "factor", "symbol": "ratio"},
            ],
        )

    def test_rejects_unsupported_source_without_silently_losing_its_meaning(self):
        for before, after, code in [
            (
                "count * ratio",
                "documented_result(count * ratio)",
                "UNSUPPORTED_ARTIFACT_FEATURE",
            ),
            (
                "count * ratio",
                "count if ratio > 2 else ratio",
                "UNSUPPORTED_ARTIFACT_FEATURE",
            ),
            ("count * ratio", "count + adjusted", "MISSING_REFERENCE"),
            (
                "    scaled:",
                "    assert count > 0, 'Positive count only'\n    scaled:",
                "UNSUPPORTED_ARTIFACT_FEATURE",
            ),
            (
                'description="Scaled count"',
                'comment="Review this", description="Scaled count"',
                "UNSUPPORTED_ARTIFACT_FEATURE",
            ),
            (
                'title="Scaling"',
                'title="Scaling", metadata={"scope": "test only"}',
                "INVALID_METADATA",
            ),
            ("root=True", "root=False", "UNSUPPORTED_ARTIFACT_FEATURE"),
            ('glyph="s"', 'glyph="r"', "DUPLICATE_GLYPH"),
            ("text(id=", "figure(id=", "UNSUPPORTED_ARTIFACT_FEATURE"),
            ("count: Count,", "count: Count = 2.0,", "DEFAULT_TYPE_MISMATCH"),
        ]:
            with self.subTest(source=after):
                self.source.write_text(SOURCE.replace(before, after))
                with self.assertRaises(SourceError) as caught:
                    build_artifact_plan(self.source, "calculate")
                self.assertEqual(caught.exception.diagnostic["code"], code)
                self.assertIn("location", caught.exception.diagnostic)

    def test_planning_does_not_execute_arithmetic(self):
        self.source.write_text(SOURCE.replace("count * ratio", "1 / 0"))
        plan = build_artifact_plan(self.source, "calculate")
        self.assertEqual(plan["items"][1]["nodes"][0]["functionId"], "fg.divide")

    def test_rejects_legacy_return_with_conflicting_symbol_binding(self):
        self.source.write_text(
            SOURCE.replace("count: Count, ratio: Ratio = 2", "")
            .replace("count * ratio", "3.0")
            .replace(
                '{"total": adjusted, "factor": ratio}',
                '{"scaled": adjusted, "adjusted": scaled}',
            )
        )
        with self.assertRaisesRegex(SourceError, "Legacy output maps"):
            build_artifact_plan(self.source, "calculate")

    def test_cli_emits_machine_readable_diagnostics_on_stderr(self):
        for args, expected_code, status in [
            ([], "INVALID_USAGE", 2),
            (["--function", "absent"], "MISSING_FUNCTION", 1),
            (
                ["--function", "calculate", "--function", "calculate"],
                "DUPLICATE_OPTION",
                2,
            ),
        ]:
            with self.subTest(args=args):
                out, err = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    self.assertEqual(
                        main(["artifact-plan", str(self.source), *args]), status
                    )
                self.assertEqual(out.getvalue(), "")
                self.assertEqual(
                    json.loads(err.getvalue())["diagnostics"][0]["code"], expected_code
                )
