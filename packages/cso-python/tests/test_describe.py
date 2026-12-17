from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from cso_python.bindings import generate
from cso_python.execution import execute


class DescribeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="cso-describe-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        fixtures = Path(__file__).parent / "fixtures/authoring-api"
        for name in ("metadata.py", "defaulted_step.cso.py"):
            shutil.copy(fixtures / name, self.root / name)
        self.source = self.root / "defaulted_step.cso.py"

    def run_describe(
        self, source: Path | None = None, function: str = "adjust"
    ) -> tuple[subprocess.CompletedProcess[str], dict]:
        result = subprocess.run(
            [
                sys.executable,
                "-m",
                "cso_python",
                "describe",
                str(source or self.source),
                "--function",
                function,
            ],
            cwd=self.root,
            text=True,
            capture_output=True,
            check=False,
        )
        try:
            response = json.loads(result.stdout)
        except json.JSONDecodeError:
            self.fail(
                f"describe returned invalid JSON (exit {result.returncode})\n"
                f"stdout: {result.stdout}\nstderr: {result.stderr}"
            )
        return result, response

    def test_describes_composed_interface_without_executing_calculation(self) -> None:
        original = self.source.read_text()
        self.assertEqual(original.count("amount + increment"), 1)
        self.source.write_text(original.replace("amount + increment", "amount / 0"))
        fixtures = Path(__file__).parent / "fixtures/authoring-api"
        parent = self.root / "forwarded_output.cso.py"
        parent.write_text(
            (fixtures / parent.name)
            .read_text()
            .replace(
                "from _cso_bindings.defaulted_step import adjust",
                'from cso_python import load_calculation\nadjust = load_calculation("defaulted_step.cso.py", function="adjust")',
            )
            .replace(
                'return {"total": total}',
                'return {"adjusted": first["adjusted"], "original": first["original"]}',
            )
            .replace("increment: Increment = 3", "increment: Increment = 1e100")
        )

        result, response = self.run_describe(parent, "forward")

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(response["diagnostics"], [])
        definition = response["definition"]
        self.assertEqual(
            definition["inputs"],
            [
                {
                    "name": "amount",
                    "numericType": "float",
                    "glyph": "Q",
                    "description": "Amount",
                    "unit": "m",
                    "default": 2,
                    "defaultNumericKind": "int",
                },
                {
                    "name": "increment",
                    "numericType": "float",
                    "glyph": "D",
                    "description": "Increment",
                    "unit": "m",
                    "default": 1e100,
                    "defaultNumericKind": "float",
                },
            ],
        )
        self.assertEqual(
            definition["outputs"],
            [
                {
                    "name": "adjusted",
                    "numericType": "float",
                    "glyph": "R",
                    "description": "Adjusted amount",
                    "unit": "m",
                },
                {
                    "name": "original",
                    "numericType": "float",
                    "glyph": "Q",
                    "description": "Amount",
                    "unit": "m",
                },
            ],
        )
        self.assertEqual(
            [item["moduleId"] for item in definition["sourceManifest"]],
            ["defaulted_step.cso.py", "forwarded_output.cso.py", "metadata.py"],
        )
        self.assertEqual(definition["entryModuleId"], "forwarded_output.cso.py")
        self.assertEqual(
            definition["entrySourceHash"],
            next(
                item["sha256"]
                for item in definition["sourceManifest"]
                if item["moduleId"] == definition["entryModuleId"]
            ),
        )

    def test_describe_matches_execute_closure_for_uncalled_method(self) -> None:
        parent = self.root / "empty_method.cso.py"
        parent.write_text("""from typing import Annotated
from cso_python import calculation, load_calculation, method, section, symbol, table

adjust = load_calculation("defaulted_step.cso.py", function="adjust")

@calculation(id="empty", title="Empty comparison")
@section(title="Empty comparison", root=True)
def calc(x: Annotated[float, symbol(glyph="x_{1}", description="X", unit="m")] = 1.0):
    method(id="adj", calculation=adjust, title="Adjust")
    table(id="t", method="adj", title="Cases", cases={})
    return {"x": x}
""")
        result, described = self.run_describe(parent, "calc")
        self.assertEqual(result.returncode, 0, result.stderr)
        executed = execute(parent, "calc", {})
        self.assertTrue(executed["ok"], executed)
        definition = described["definition"]
        execution = executed["execution"]
        self.assertEqual(
            definition["sourceClosureHash"], execution["sourceClosureHash"]
        )
        self.assertEqual(definition["sourceManifest"], execution["sourceManifest"])
        self.assertEqual(
            [item["moduleId"] for item in definition["sourceManifest"]],
            ["defaulted_step.cso.py", "empty_method.cso.py", "metadata.py"],
        )

        self.source.write_text(
            self.source.read_text().replace("amount + increment", "amount + increment * 1")
        )
        result, updated = self.run_describe(parent, "calc")
        self.assertEqual(result.returncode, 0, result.stderr)
        updated_exec = execute(parent, "calc", {})
        self.assertTrue(updated_exec["ok"], updated_exec)
        self.assertEqual(
            updated["definition"]["fingerprint"], definition["fingerprint"]
        )
        self.assertNotEqual(
            updated["definition"]["sourceClosureHash"], definition["sourceClosureHash"]
        )
        self.assertEqual(
            updated["definition"]["sourceClosureHash"],
            updated_exec["execution"]["sourceClosureHash"],
        )

    def test_legacy_given_keeps_declared_input_type(self) -> None:
        self.source.write_text("""from typing import Annotated
from cso_python import calculation, given, section, symbol

@calculation(id="legacy", title="Legacy")
@section(title="Legacy", root=True)
def adjust(amount: float = 1.5):
    supplied: Annotated[int, symbol(glyph="Q", description="Amount", unit="m")] = given(amount)
    return {"supplied": supplied}
""")

        result, response = self.run_describe()

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            response["definition"]["inputs"],
            [
                {
                    "name": "amount",
                    "numericType": "float",
                    "glyph": "Q",
                    "description": "Amount",
                    "unit": "m",
                    "default": 1.5,
                    "defaultNumericKind": "float",
                }
            ],
        )

        generate(self.root)
        stub = self.root / "_cso_bindings/defaulted_step.pyi"
        self.assertIn("amount: float = 1.5", stub.read_text())
        original = self.source.read_text().replace("= 1.5", "= 1")
        self.source.write_text(original)
        _, before = self.run_describe()
        generate(self.root)
        before_binding = (self.root / "_cso_bindings/defaulted_step.py").read_text()
        self.assertEqual(original.count("amount: float"), 1)
        self.source.write_text(original.replace("amount: float", "amount: int"))
        result, after = self.run_describe()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(after["definition"]["inputs"][0]["numericType"], "int")
        self.assertNotEqual(
            before["definition"]["fingerprint"], after["definition"]["fingerprint"]
        )
        generate(self.root)
        self.assertIn("amount: int = 1", stub.read_text())
        self.assertNotEqual(
            before_binding, (self.root / "_cso_bindings/defaulted_step.py").read_text()
        )

    def test_emits_default_numeric_kind_only_when_default_present(self) -> None:
        self.source.write_text("""from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="kinds", title="Kinds")
@section(title="Kinds", root=True)
def calc(
    required: Annotated[float, symbol(glyph="r", description="Required", unit="")],
    modulus: Annotated[float, symbol(glyph="E", description="Modulus", unit="Pa")] = 200e9,
    ratio: Annotated[float, symbol(glyph="k", description="Ratio", unit="")] = 2,
    count: Annotated[int, symbol(glyph="n", description="Count", unit="")] = 0,
):
    out: Annotated[float, symbol(glyph="y", description="Out", unit="")] = required + modulus + ratio + count
    return {"out": out}
""")
        result, response = self.run_describe(function="calc")
        self.assertEqual(result.returncode, 0, result.stderr)
        inputs = {item["name"]: item for item in response["definition"]["inputs"]}
        self.assertNotIn("default", inputs["required"])
        self.assertNotIn("defaultNumericKind", inputs["required"])
        self.assertEqual(inputs["modulus"]["defaultNumericKind"], "float")
        self.assertEqual(inputs["ratio"]["defaultNumericKind"], "int")
        self.assertEqual(inputs["count"]["defaultNumericKind"], "int")

    def test_reports_static_definition_failures(self) -> None:
        original = self.source.read_text()
        cases = [
            ("def adjust(:", "adjust", "INVALID_SOURCE"),
            (original, "missing", "MISSING_FUNCTION"),
            (original.replace("amount: Amount", "amount: float"), "adjust", "MISSING_METADATA"),
            (
                original.replace(
                    "increment: Increment = 3",
                    'increment: Annotated[int, symbol(glyph="D", description="Increment", unit="m")] = 1.5',
                ),
                "adjust",
                "DEFAULT_TYPE_MISMATCH",
            ),
            (
                original.replace(
                    "increment: Increment = 3",
                    "increment: Increment = 9007199254740993",
                ),
                "adjust",
                "UNSUPPORTED_NUMERIC_RANGE",
            ),
        ]
        for source, function, code in cases:
            with self.subTest(code=code):
                self.source.write_text(source)
                result, response = self.run_describe(function=function)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertFalse(response["ok"])
                self.assertEqual(response["diagnostics"][0]["code"], code)


if __name__ == "__main__":
    unittest.main()
