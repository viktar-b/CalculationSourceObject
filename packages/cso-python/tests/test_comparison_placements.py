"""Standalone and method-bound check(), applicable(), and boolean() placements."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from cso_python.bindings import generate
from cso_python.execution import Execution, execute

CASES = (
    ("check", "checks", "checkOutcomes", "checkId"),
    ("applicable", "applicability", "applicabilityOutcomes", "applicabilityId"),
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

    def test_standalone_root_check_and_applicable_succeed_for_pass_fail_and_sections(self) -> None:
        for helper, inv_field, outcome_key, id_field in CASES:
            for grouped in (False, True):
                for width, expected in ((2.0, True), (-2.0, False)):
                    with self.subTest(helper=helper, grouped=grouped, width=width):
                        source = self.root / "case.cso.py"
                        source.write_text(_case_source(helper, grouped=grouped), encoding="utf-8")
                        response = execute(source, "case", {"width": width})
                        self.assertTrue(response["ok"], response)
                        self.assertEqual(response["protocolVersion"], "2")
                        execution = response["execution"]
                        self.assertEqual(execution["cso"]["schemaVersion"], "1.0.0")
                        self.assertNotIn("methods", execution)
                        self.assertNotIn("tables", execution)
                        root_inv = execution["invocations"][0]
                        self.assertEqual(len(root_inv[inv_field]), 1)
                        decl = root_inv[inv_field][0]
                        self.assertEqual(decl["id"], "positive")
                        self.assertEqual(decl["targets"], ["result"])
                        self.assertEqual(decl["predicateText"], "w_{case} > 0")
                        expected_section_id = (
                            '["section","root","checks"]'
                            if grouped
                            else execution["cso"]["rootSectionIds"][0]
                        )
                        self.assertEqual(decl["sectionId"], expected_section_id)
                        outcomes = execution[outcome_key]
                        self.assertEqual(len(outcomes), 1)
                        self.assertNotIn("methodId", outcomes[0])
                        self.assertEqual(outcomes[0]["invocationId"], "root")
                        self.assertEqual(outcomes[0][id_field], "positive")
                        self.assertIs(outcomes[0]["value"], expected)

    def test_standalone_batch_emits_check_and_applicability_outcomes(self) -> None:
        source = self.root / "batch_check.cso.py"
        source.write_text(
            "from typing import Annotated, TypeAlias\n"
            "from cso_python import applicable, calculation, check, section, symbol\n"
            'Ratio: TypeAlias = Annotated[float, symbol(glyph="u_{util}", description="Utilization", unit="")]\n'
            '@calculation(id="batch_check", title="Batch check")\n'
            '@section(title="Batch check", root=True)\n'
            "def batch_check(ratio: Ratio = 0.5):\n"
            '    margin: Annotated[float, symbol(glyph="m_{res}", description="Margin", unit="")] = 1.0 - ratio\n'
            '    applicable(id="nonneg", targets=("margin",), explanation="Ratio must be nonnegative", predicate=ratio >= 0)\n'
            '    check(id="util", targets=("margin",), explanation="Utilization <= 1.0", predicate=ratio <= 1.0)\n'
            '    return {"margin": margin}\n',
            encoding="utf-8",
        )
        result = subprocess.run(
            [
                sys.executable,
                "-I",
                "-X",
                "utf8",
                "-m",
                "cso_python",
                "execute-batch",
                str(source),
                "--function",
                "batch_check",
            ],
            input=json.dumps(
                {
                    "rows": [
                        {"row": 0, "inputs": {"ratio": 0.5}},
                        {"row": 1, "inputs": {"ratio": 1.2}},
                        {"row": 2, "inputs": {"ratio": -0.1}},
                    ]
                }
            ),
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        frames = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        self.assertEqual([f["kind"] for f in frames], ["header", "base", "delta", "delta", "done"])
        base_exec = frames[1]["response"]["execution"]
        self.assertEqual(frames[1]["response"]["protocolVersion"], "2")
        self.assertIs(base_exec["checkOutcomes"][0]["value"], True)
        self.assertIs(base_exec["applicabilityOutcomes"][0]["value"], True)
        self.assertNotIn("methodId", base_exec["checkOutcomes"][0])
        self.assertNotIn("methodId", base_exec["applicabilityOutcomes"][0])
        delta_frames = [frame for frame in frames if frame["kind"] == "delta"]
        self.assertEqual(
            [row["delta"]["checkOutcomes"][0]["value"] for row in delta_frames],
            [False, True],
        )
        self.assertEqual(
            [row["delta"]["applicabilityOutcomes"][0]["value"] for row in delta_frames],
            [True, False],
        )
        for row in delta_frames:
            self.assertNotIn("methodId", row["delta"]["checkOutcomes"][0])
            self.assertNotIn("methodId", row["delta"]["applicabilityOutcomes"][0])

    def test_malformed_standalone_calls_are_rejected_without_side_effects(self) -> None:
        marker = self.root / "side-effect.txt"
        cases = [
            ("check", 'check(id="bad", targets=("nonexistent",), explanation="e", predicate=[1, 2, 3])', "UNKNOWN_QUANTITY"),
            ("applicable", f'applicable(id="bad", targets=("result",), explanation="e", predicate=open({str(marker)!r}, "w").write("ran"))', "UNSUPPORTED_SYNTAX"),
            ("check", f'check(predicate=open({str(marker)!r}, "w").write("ran"))', "INVALID_METHOD"),
            ("check", 'check(id="missing_ref", targets=("result",), explanation="e", predicate=unknown_var > 0)', "MISSING_REFERENCE"),
            ("check", 'check(id="dup", targets=("result",), explanation="e", predicate=width > 0)\n    check(id="dup", targets=("result",), explanation="e2", predicate=width < 5)', "DUPLICATE_IDENTITY"),
        ]
        for helper, statement, expected_code in cases:
            with self.subTest(helper=helper, expected_code=expected_code):
                source = self.root / "case.cso.py"
                source.write_text(_case_source(helper, statement), encoding="utf-8")
                self.assert_rejected_before_execution(source, "case", expected_code)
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

    def test_standalone_child_helper_and_mixed_root_with_unrelated_method_succeed(self) -> None:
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
        for helper, inv_field, outcome_key, id_field in CASES:
            with self.subTest(helper=helper, mode="wrapper"):
                (self.root / "case.cso.py").write_text(_case_source(helper), encoding="utf-8")
                wrapper = self.write_wrapper()
                generate(self.root)
                response = execute(wrapper, "wrapper", {"width": -2.0})
                self.assertTrue(response["ok"], response)
                execution = response["execution"]
                child_inv = next(inv for inv in execution["invocations"] if inv["id"] == "root/child")
                self.assertEqual(len(child_inv[inv_field]), 1)
                self.assertEqual(
                    execution[outcome_key],
                    [
                        {
                            "invocationId": "root/child",
                            id_field: "positive",
                            "value": False,
                            "usedKeys": execution[outcome_key][0]["usedKeys"],
                        }
                    ],
                )
            with self.subTest(helper=helper, mode="unrelated-method-and-root-check"):
                (self.root / "case.cso.py").write_text(_case_source(helper), encoding="utf-8")
                compare = self.root / "compare.cso.py"
                compare.write_text(
                    "from typing import Annotated\n"
                    f"from cso_python import calculation, {helper}, method, section, symbol, table\n"
                    "from _cso_bindings.other import other\n"
                    "from _cso_bindings.case import case\n"
                    '@calculation(id="compare", title="Compare")\n'
                    '@section(title="Compare", root=True)\n'
                    "def compare():\n"
                    '    method(id="other", calculation=other, title="Other")\n'
                    "    first = other(width=2.0)\n"
                    "    uncovered = case(width=-1.0)\n"
                    '    table(id="cases", method="other", title="Cases", cases={"One": first})\n'
                    '    total: Annotated[float, symbol(glyph="t_{sum}", description="Total", unit="m")] = first["result"] + uncovered["result"]\n'
                    f'    {helper}(id="root-limit", targets=("total",), explanation="Total nonnegative", predicate=total >= 0)\n'
                    '    return {"total": total}\n',
                    encoding="utf-8",
                )
                generate(self.root)
                response = execute(compare, "compare", {})
                self.assertTrue(response["ok"], response)
                outcomes = {
                    (item["invocationId"], item[id_field]): item["value"]
                    for item in response["execution"][outcome_key]
                }
                self.assertEqual(
                    outcomes,
                    {("root", "root-limit"): True, ("root/uncovered", "positive"): False},
                )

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
        for helper, inv_field, outcome_key, _ in CASES:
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
                    # Method-covered invocations keep outcomes bound to methodId without duplicating standalone fields.
                    for inv in response["execution"]["invocations"]:
                        self.assertNotIn(inv_field, inv)
                    outcomes = {item["invocationId"]: item["value"] for item in response["execution"][outcome_key]}
                    self.assertIs(outcomes[invocation_id], False)
                    self.assertTrue(all("methodId" in item for item in response["execution"][outcome_key]))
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
                self.assertTrue(all("methodId" in item for item in response["execution"][outcome_key]))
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
