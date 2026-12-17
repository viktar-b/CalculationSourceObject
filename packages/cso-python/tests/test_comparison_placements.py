"""check() and applicable() declarations require a declared method placement."""
from __future__ import annotations

from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from cso_python.bindings import generate
from cso_python.execution import Execution, execute
from cso_python.exporter import ExportError, convert_annotated_python

CASES = (
    ("check", "CHECK_REQUIRES_METHOD", "checkOutcomes"),
    ("applicable", "APPLICABLE_REQUIRES_METHOD", "applicabilityOutcomes"),
)


def _case_source(helper: str, statement: str | None = None, *, imported: bool = True, grouped: bool = False) -> str:
    imports = ["calculation", "section", "symbol"]
    if imported:
        imports.append(helper)
    if grouped:
        imports.append("document_section")
    if statement is None:
        if helper == "boolean":
            statement = 'boolean(id="positive", description="Positive width", predicate=width > 0)'
        else:
            statement = (
                f'{helper}(id="positive", targets=("result",), '
                'explanation="Width must be positive", predicate=width > 0)'
            )
    body = f'    with document_section(id="checks", title="Checks"):\n        {statement}' if grouped else f"    {statement}"
    return (
        "from typing import Annotated, TypeAlias\n"
        f"from cso_python import {', '.join(imports)}\n"
        'Width: TypeAlias = Annotated[float, symbol(glyph="w_{case}", description="Case width", unit="m")]\n'
        '@calculation(id="case", title="Case")\n'
        '@section(title="Case", root=True)\n'
        "def case(width: Width = -1.0):\n"
        '    result: Annotated[float, symbol(glyph="r_{case}", description="Case result", unit="m")] = width + 0\n'
        f"{body}\n"
        '    return {"result": result}\n'
    )


class ComparisonPlacementTest(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory(prefix="cso-placement-")
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def assert_rejected_before_execution(
        self, source: Path, function: str, code: str, inputs: dict | None = None
    ) -> dict:
        with (
            patch.object(Execution, "run", side_effect=AssertionError("Authored execution started")) as authored,
            patch.object(Execution, "run_external", side_effect=AssertionError("External execution started")) as external,
        ):
            response = execute(source, function, inputs or {})
        self.assertFalse(response["ok"], response)
        self.assertEqual(response["diagnostics"][0]["code"], code)
        self.assertIn("location", response["diagnostics"][0])
        authored.assert_not_called()
        external.assert_not_called()
        return response

    def write_wrapper(self, *, marker: Path | None = None) -> Path:
        extra_import = ""
        call = "    child = case(width=width)"
        if marker is not None:
            (self.root / "metadata.py").write_text(
                "from typing import Annotated, TypeAlias\n"
                "from cso_python import external_function, symbol\n"
                'Width: TypeAlias = Annotated[float, symbol(glyph="w_{ext}", description="Width", unit="m")]\n'
                'identity = external_function(path="adapter.py", function="identity", '
                'inputs={"width": Width}, outputs={"width": Width}, description="Retain width.")\n',
                encoding="utf-8",
            )
            (self.root / "adapter.py").write_text(
                f"from pathlib import Path\nPath({str(marker)!r}).write_text('ran')\n"
                "def identity(*, width):\n    return width\n",
                encoding="utf-8",
            )
            extra_import = "from _cso_bindings._external.metadata import identity\n"
            call = '    supplied = identity(width=width)\n    child = case(width=supplied["width"])'
        wrapper = self.root / "wrapper.cso.py"
        wrapper.write_text(
            "from typing import Annotated, TypeAlias\n"
            "from cso_python import calculation, section, symbol\n"
            "from _cso_bindings.case import case\n"
            f"{extra_import}"
            'Width: TypeAlias = Annotated[float, symbol(glyph="w_{wrap}", description="Width", unit="m")]\n'
            '@calculation(id="wrapper", title="Wrapper")\n'
            '@section(title="Wrapper", root=True)\n'
            "def wrapper(width: Width):\n"
            f"{call}\n"
            '    return {"result": child["result"]}\n',
            encoding="utf-8",
        )
        return wrapper

    def test_standalone_check_and_applicable_rejected_before_execution_and_export(self) -> None:
        for helper, code, _ in CASES:
            for grouped in (False, True):
                with self.subTest(helper=helper, grouped=grouped):
                    source = self.root / "case.cso.py"
                    source.write_text(_case_source(helper, grouped=grouped), encoding="utf-8")
                    response = self.assert_rejected_before_execution(source, "case", code, {"width": -2.0})
                    self.assertIn("declared method", response["diagnostics"][0]["message"])
                    with self.assertRaisesRegex(ExportError, "declared method"):
                        convert_annotated_python(source, function_name="case", inputs={"width": -2.0})

    def test_malformed_uncovered_calls_are_rejected_without_side_effects(self) -> None:
        marker = self.root / "side-effect.txt"
        statements = {
            "check": 'check(id="bad", targets=("nonexistent",), explanation="e", predicate=[1, 2, 3])',
            "applicable": f'applicable(id="bad", targets=("result",), explanation="e", predicate=open({str(marker)!r}, "w").write("ran"))',
        }
        for helper, code, _ in CASES:
            with self.subTest(helper=helper):
                source = self.root / "case.cso.py"
                source.write_text(_case_source(helper, statements[helper]), encoding="utf-8")
                self.assert_rejected_before_execution(source, "case", code)
                self.assertFalse(marker.exists())
        source = self.root / "case.cso.py"
        source.write_text(
            _case_source("check", f'check(predicate=open({str(marker)!r}, "w").write("ran"))'),
            encoding="utf-8",
        )
        self.assert_rejected_before_execution(source, "case", "CHECK_REQUIRES_METHOD")
        self.assertFalse(marker.exists())

    def test_unimported_helpers_rejected_before_execution(self) -> None:
        for helper in ("check", "applicable", "boolean"):
            with self.subTest(helper=helper, mode="standalone"):
                source = self.root / "case.cso.py"
                source.write_text(_case_source(helper, imported=False), encoding="utf-8")
                response = self.assert_rejected_before_execution(source, "case", "UNSUPPORTED_SYNTAX")
                self.assertIn(f"Unimported helper {helper}", response["diagnostics"][0]["message"])
            with self.subTest(helper=helper, mode="empty-table"):
                source = self.root / "case.cso.py"
                source.write_text(_case_source(helper, imported=False), encoding="utf-8")
                compare = self.root / "compare.cso.py"
                compare.write_text(
                    "from typing import Annotated\n"
                    "from cso_python import calculation, method, section, symbol, table\n"
                    "from _cso_bindings.case import case\n"
                    '@calculation(id="compare", title="Compare")\n'
                    '@section(title="Compare", root=True)\n'
                    "def compare():\n"
                    '    method(id="case", calculation=case, title="Case")\n'
                    '    table(id="cases", method="case", title="Cases", cases={})\n'
                    '    ready: Annotated[int, symbol(glyph="n_{ready}", description="Ready", unit="")] = 0\n'
                    '    return {"ready": ready}\n',
                    encoding="utf-8",
                )
                generate(self.root)
                response = self.assert_rejected_before_execution(compare, "compare", "UNSUPPORTED_SYNTAX")
                self.assertIn(f"Unimported helper {helper}", response["diagnostics"][0]["message"])

    def test_uncovered_wrapper_and_unrelated_method_are_rejected(self) -> None:
        (self.root / "other.cso.py").write_text(
            "from typing import Annotated\n"
            "from cso_python import calculation, section, symbol\n"
            '@calculation(id="other", title="Other")\n'
            '@section(title="Other", root=True)\n'
            'def other(width: Annotated[float, symbol(glyph="w_{oth}", description="Width", unit="m")] = 1.0):\n'
            '    result: Annotated[float, symbol(glyph="r_{oth}", description="Result", unit="m")] = width + 0\n'
            '    return {"result": result}\n',
            encoding="utf-8",
        )
        for helper, code, _ in CASES:
            with self.subTest(helper=helper, mode="wrapper"):
                marker = self.root / f"adapter-{helper}.txt"
                (self.root / "case.cso.py").write_text(_case_source(helper), encoding="utf-8")
                wrapper = self.write_wrapper(marker=marker)
                generate(self.root)
                response = self.assert_rejected_before_execution(wrapper, "wrapper", code, {"width": 2.0})
                self.assertEqual(len(response["diagnostics"][0]["callChain"]), 1)
                self.assertFalse(marker.exists())
            with self.subTest(helper=helper, mode="unrelated-method"):
                (self.root / "case.cso.py").write_text(_case_source(helper), encoding="utf-8")
                compare = self.root / "compare.cso.py"
                compare.write_text(
                    "from cso_python import calculation, method, section, table\n"
                    "from _cso_bindings.other import other\n"
                    "from _cso_bindings.case import case\n"
                    '@calculation(id="compare", title="Compare")\n'
                    '@section(title="Compare", root=True)\n'
                    "def compare():\n"
                    '    method(id="other", calculation=other, title="Other")\n'
                    "    first = other(width=2.0)\n"
                    "    uncovered = case(width=-1.0)\n"
                    '    table(id="cases", method="other", title="Cases", cases={"One": first})\n'
                    '    return {"result": uncovered["result"]}\n',
                    encoding="utf-8",
                )
                generate(self.root)
                response = self.assert_rejected_before_execution(compare, "compare", code)
                self.assertEqual(response["diagnostics"][0]["location"]["moduleId"], "case.cso.py")

    def test_extra_call_with_check_and_boolean_still_rejects_boolean(self) -> None:
        (self.root / "case.cso.py").write_text(
            "from typing import Annotated\n"
            "from cso_python import boolean, calculation, check, section, symbol\n"
            '@calculation(id="case", title="Case")\n'
            '@section(title="Case", root=True)\n'
            'def case(width: Annotated[float, symbol(glyph="w_{case}", description="Width", unit="m")] = 1.0):\n'
            '    result: Annotated[float, symbol(glyph="r_{case}", description="Result", unit="m")] = width + 0\n'
            '    check(id="pos", targets=("result",), explanation="Positive", predicate=width > 0)\n'
            '    boolean(id="flag", description="Positive flag", predicate=width > 0)\n'
            '    return {"result": result}\n',
            encoding="utf-8",
        )
        compare = self.root / "compare.cso.py"
        compare.write_text(
            "from cso_python import calculation, method, section, table\n"
            "from _cso_bindings.case import case\n"
            '@calculation(id="compare", title="Compare")\n'
            '@section(title="Compare", root=True)\n'
            "def compare():\n"
            '    method(id="case", calculation=case, title="Case")\n'
            "    first = case(width=2.0)\n"
            "    spare = case(width=-1.0)\n"
            '    table(id="cases", method="case", title="Cases", cases={"One": first})\n'
            '    return {"result": first["result"]}\n',
            encoding="utf-8",
        )
        generate(self.root)
        self.assert_rejected_before_execution(compare, "compare", "BOOLEAN_REQUIRES_TABLE")

    def test_grouped_helper_method_only_and_empty_table_remain_supported(self) -> None:
        for helper, _, outcome_key in CASES:
            (self.root / "case.cso.py").write_text(_case_source(helper), encoding="utf-8")
            self.write_wrapper()
            for target_module, target_fn, invocation_id in (
                ("case", "case", "root/first"),
                ("wrapper", "wrapper", "root/first/child"),
            ):
                with self.subTest(helper=helper, target=target_module):
                    compare = self.root / "compare.cso.py"
                    compare.write_text(
                        "from cso_python import calculation, method, section, table\n"
                        f"from _cso_bindings.{target_module} import {target_fn} as entry\n"
                        '@calculation(id="compare", title="Compare")\n'
                        '@section(title="Compare", root=True)\n'
                        "def compare():\n"
                        '    method(id="entry", calculation=entry, title="Entry")\n'
                        "    first = entry(width=-1.0)\n"
                        "    second = entry(width=2.0)\n"
                        '    table(id="cases", method="entry", title="Cases", cases={"Neg": first, "Pos": second})\n'
                        '    return {"result": second["result"]}\n',
                        encoding="utf-8",
                    )
                    generate(self.root)
                    response = execute(compare, "compare", {})
                    self.assertTrue(response["ok"], response)
                    outcomes = {item["invocationId"]: item["value"] for item in response["execution"][outcome_key]}
                    self.assertIs(outcomes[invocation_id], False)
            with self.subTest(helper=helper, target="method-only"):
                compare = self.root / "compare.cso.py"
                compare.write_text(
                    "from cso_python import calculation, method, section\n"
                    "from _cso_bindings.case import case\n"
                    '@calculation(id="compare", title="Compare")\n'
                    '@section(title="Compare", root=True)\n'
                    "def compare():\n"
                    '    method(id="case", calculation=case, title="Case")\n'
                    "    single = case(width=-1.0)\n"
                    '    return {"result": single["result"]}\n',
                    encoding="utf-8",
                )
                generate(self.root)
                response = execute(compare, "compare", {})
                self.assertTrue(response["ok"], response)
                outcomes = {item["invocationId"]: item["value"] for item in response["execution"][outcome_key]}
                self.assertEqual(outcomes, {"root/single": False})
            with self.subTest(helper=helper, target="empty-table"):
                compare = self.root / "compare.cso.py"
                compare.write_text(
                    "from typing import Annotated\n"
                    "from cso_python import calculation, method, section, symbol, table\n"
                    "from _cso_bindings.case import case\n"
                    '@calculation(id="compare", title="Compare")\n'
                    '@section(title="Compare", root=True)\n'
                    "def compare():\n"
                    '    method(id="case", calculation=case, title="Case")\n'
                    '    table(id="cases", method="case", title="Cases", cases={})\n'
                    '    ready: Annotated[int, symbol(glyph="n_{ready}", description="Ready", unit="")] = 0\n'
                    '    return {"ready": ready}\n',
                    encoding="utf-8",
                )
                generate(self.root)
                response = execute(compare, "compare", {})
                self.assertTrue(response["ok"], response)
                self.assertNotIn(outcome_key, response["execution"])


if __name__ == "__main__":
    unittest.main()
