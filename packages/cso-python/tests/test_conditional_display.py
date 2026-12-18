"""Tests for explicit per-symbol conditional display (`conditional="brace" | "table"`)."""

import inspect
import tempfile
import textwrap
import unittest
from pathlib import Path
from typing import Any, cast

from cso_python import symbol
from cso_python.authoring import SymbolSpec
from cso_python.bindings import generate
from cso_python.describe import describe
from cso_python.execution import execute
from cso_python.exporter import ExportError, convert_annotated_python


def _symbols_by_local_id(result: dict) -> dict[str, dict]:
    symbols: dict[str, dict] = {}
    for section in result["execution"]["cso"]["sections"]:
        for item in section["items"]:
            if item["kind"] == "symbol":
                sym = item["symbol"]
                local_id = sym.get("metadata", {}).get("localId", sym["id"])
                symbols[local_id] = sym
    return symbols


class ConditionalDisplayTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="cso-conditional-")
        self.root = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, name: str, content: str) -> Path:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(content).lstrip("\n"), encoding="utf-8")
        return path

    def test_runtime_signature_and_validation(self) -> None:
        sig = inspect.signature(symbol)
        self.assertIn("conditional", sig.parameters)
        self.assertEqual(sig.parameters["conditional"].default, "brace")
        spec = symbol(glyph="k_a", description="Factor", unit="", conditional="table")
        self.assertEqual(spec.conditional, "table")
        with self.assertRaises(ValueError):
            symbol(glyph="k_a", description="Factor", unit="", conditional=cast(Any, "grid"))
        with self.assertRaises(ValueError):
            SymbolSpec(glyph="k_a", description="Factor", unit="", conditional=cast(Any, 123))

    def test_emits_table_only_and_omits_default_or_brace(self) -> None:
        source = self.write(
            "cond.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol

            @calculation(id="cond", title="Conditional display")
            @section(id="cond", title="Conditional", root=True)
            def calculate(
                t: Annotated[float, symbol(glyph="t", description="Thickness", unit="mm")] = 20.0,
            ) -> CalculationResults:
                default_cnd: Annotated[
                    float,
                    symbol(id="default_cnd", glyph="k_1", description="Default", unit=""),
                ] = 1.0 if t > 10.0 else 2.0
                brace_cnd: Annotated[
                    float,
                    symbol(id="brace_cnd", glyph="k_2", description="Brace", unit="", conditional="brace"),
                ] = 1.0 if t > 10.0 else 2.0
                two_branch: Annotated[
                    float,
                    symbol(id="two_branch", glyph="k_3", description="Two branch", unit="", conditional="table"),
                ] = (t + 5.0) if t > 10.0 else 2.0
                nine_branch: Annotated[
                    float,
                    symbol(id="nine_branch", glyph="k_4", description="Nine branch", unit="", conditional="table"),
                ] = (
                    1.0 if t > 80.0
                    else 2.0 if t > 70.0
                    else 3.0 if t > 60.0
                    else 4.0 if t > 50.0
                    else 5.0 if t > 40.0
                    else 6.0 if t > 30.0
                    else 7.0 if t > 20.0
                    else 8.0 if t > 10.0
                    else 9.0
                )
                return {
                    "default_cnd": default_cnd,
                    "brace_cnd": brace_cnd,
                    "two_branch": two_branch,
                    "nine_branch": nine_branch,
                }
            ''',
        )
        described = describe(source, "calculate", root=self.root)
        self.assertTrue(described["ok"], described)
        result = execute(source, "calculate", {}, root=self.root)
        self.assertTrue(result["ok"], result)
        syms = _symbols_by_local_id(result)
        self.assertNotIn("conditional", syms["default_cnd"])
        self.assertNotIn("conditional", syms["brace_cnd"])
        self.assertEqual(syms["two_branch"]["conditional"], "table")
        self.assertEqual(syms["nine_branch"]["conditional"], "table")

    def test_rejects_invalid_values(self) -> None:
        for bad in ('"grid"', "123", "True", "None"):
            with self.subTest(bad=bad):
                source = self.write(
                    f"bad_{abs(hash(bad))}.cso.py",
                    f'''
                    from typing import Annotated
                    from cso_python import CalculationResults, calculation, section, symbol

                    @calculation(id="bad", title="Bad")
                    @section(id="bad", title="Bad", root=True)
                    def calculate(
                        t: Annotated[float, symbol(glyph="t", description="T", unit="")] = 1.0,
                    ) -> CalculationResults:
                        x: Annotated[
                            float,
                            symbol(glyph="x", description="X", unit="", conditional={bad}),
                        ] = 1.0 if t > 0.0 else 2.0
                        return {{"x": x}}
                    ''',
                )
                res = execute(source, "calculate", {}, root=self.root)
                self.assertFalse(res["ok"])
                self.assertEqual(res["diagnostics"][0]["code"], "INVALID_METADATA")

    def test_rejects_non_body_locations(self) -> None:
        self.write("adapter.py", "def run(x):\n    return {'y': x * 2.0}\n")
        cases = {
            "signature_param": '''
                from typing import Annotated
                from cso_python import CalculationResults, calculation, section, symbol

                @calculation(id="p", title="P")
                @section(id="p", title="P", root=True)
                def calculate(
                    t: Annotated[float, symbol(glyph="t", description="T", unit="", conditional="table")] = 1.0,
                ) -> CalculationResults:
                    return {"t": t}
            ''',
            "signature_param_brace": '''
                from typing import Annotated
                from cso_python import CalculationResults, calculation, section, symbol

                @calculation(id="pb", title="PB")
                @section(id="pb", title="PB", root=True)
                def calculate(
                    t: Annotated[float, symbol(glyph="t", description="T", unit="", conditional="brace")] = 1.0,
                ) -> CalculationResults:
                    return {"t": t}
            ''',
            "type_alias": '''
                from typing import Annotated, TypeAlias
                from cso_python import CalculationResults, calculation, section, symbol

                Factor: TypeAlias = Annotated[
                    float,
                    symbol(glyph="k", description="K", unit="", conditional="table"),
                ]

                @calculation(id="a", title="A")
                @section(id="a", title="A", root=True)
                def calculate(
                    t: Annotated[float, symbol(glyph="t", description="T", unit="")] = 1.0,
                ) -> CalculationResults:
                    return {"t": t}
            ''',
            "return_annotation": '''
                from typing import Annotated
                from cso_python import CalculationResults, calculation, section, symbol

                def helper() -> Annotated[float, symbol(glyph="r", description="R", unit="", conditional="table")]:
                    return 1.0

                @calculation(id="r", title="R")
                @section(id="r", title="R", root=True)
                def calculate(
                    t: Annotated[float, symbol(glyph="t", description="T", unit="")] = 1.0,
                ) -> CalculationResults:
                    return {"t": t}
            ''',
            "external_function": '''
                from typing import Annotated
                from cso_python import CalculationResults, calculation, external_function, section, symbol

                EXT = external_function(
                    path="adapter.py",
                    function="run",
                    description="Double",
                    inputs={"x": Annotated[float, symbol(glyph="x", description="X", unit="", conditional="table")]},
                    outputs={"y": Annotated[float, symbol(glyph="y", description="Y", unit="")]},
                )

                @calculation(id="e", title="E")
                @section(id="e", title="E", root=True)
                def calculate(
                    t: Annotated[float, symbol(glyph="t", description="T", unit="")] = 1.0,
                ) -> CalculationResults:
                    return {"t": t}
            ''',
        }
        for name, body in cases.items():
            with self.subTest(name=name):
                source = self.write(f"loc_{name}.cso.py", body)
                res = describe(source, "calculate", root=self.root)
                self.assertFalse(res["ok"], res)
                expected_code = (
                    "INVALID_EXTERNAL_DECLARATION"
                    if name == "external_function"
                    else "INVALID_METADATA"
                )
                self.assertEqual(res["diagnostics"][0]["code"], expected_code)
                self.assertIn("conditional", res["diagnostics"][0]["message"].lower())

    def test_rejects_table_on_non_conditional_expressions(self) -> None:
        cases = {
            "literal": "42.0",
            "arithmetic": "t + 1.0",
            "given_param": "given(t)",
            "documented_result": "documented_result(1.0)",
            "documented_result_cnd": "documented_result(1.0 if t > 0.0 else 2.0)",
        }
        for name, expr in cases.items():
            with self.subTest(name=name):
                sig_param = (
                    "t: float = 1.0"
                    if name == "given_param"
                    else 't: Annotated[float, symbol(glyph="t", description="T", unit="")] = 1.0'
                )
                source = self.write(
                    f"expr_{name}.cso.py",
                    f'''
                    from typing import Annotated
                    from cso_python import CalculationResults, calculation, documented_result, given, section, symbol

                    @calculation(id="e", title="E")
                    @section(id="e", title="E", root=True)
                    def calculate({sig_param}) -> CalculationResults:
                        x: Annotated[
                            float,
                            symbol(glyph="x", description="X", unit="", conditional="table"),
                        ] = {expr}
                        return {{"x": x}}
                    ''',
                )
                described = describe(source, "calculate", root=self.root)
                self.assertFalse(described["ok"], described)
                self.assertEqual(described["diagnostics"][0]["code"], "INVALID_METADATA")

    def test_exporter_handles_conditional(self) -> None:
        source = self.write(
            "exp.py",
            '''
            from typing import Annotated
            from cso_python import calculation, section, symbol

            @calculation(id="exp", title="Exp")
            @section(id="exp", title="Exp", root=True)
            def calculate():
                b: Annotated[float, symbol(id="b", glyph="b", description="B", unit="", conditional="brace")] = 1.0
                return {"b": b}
            ''',
        )
        exported = convert_annotated_python(source, function_name="calculate", inputs={})
        syms = {
            item["symbol"]["id"]: item["symbol"]
            for sec in exported["sections"]
            for item in sec["items"]
            if item["kind"] == "symbol"
        }
        self.assertNotIn("conditional", syms["b"])

        for bad_cond in ('"table"', '"grid"', "None"):
            with self.subTest(bad_cond=bad_cond):
                bad = self.write(
                    f"exp_bad_{abs(hash(bad_cond))}.py",
                    f'''
                    from typing import Annotated
                    from cso_python import calculation, section, symbol

                    @calculation(id="exp_bad", title="Exp bad")
                    @section(id="exp_bad", title="Exp bad", root=True)
                    def calculate():
                        a: Annotated[float, symbol(id="a", glyph="a", description="A", unit="", conditional={bad_cond})] = 1.0
                        return {{"a": a}}
                    ''',
                )
                with self.assertRaises(ExportError):
                    convert_annotated_python(bad, function_name="calculate", inputs={})

        sig_cases = {
            "return_table": '() -> Annotated[float, symbol(id="r", glyph="r", description="R", unit="", conditional="table")]',
            "return_bad": '() -> Annotated[float, symbol(id="r", glyph="r", description="R", unit="", conditional="bad")]',
            "posonly_table": '(x: Annotated[float, symbol(id="x", glyph="x", description="X", unit="", conditional="table")] = 1.0, /)',
        }
        for name, signature in sig_cases.items():
            with self.subTest(signature=name):
                bad = self.write(
                    f"exp_sig_{name}.py",
                    f'''
                    from typing import Annotated
                    from cso_python import calculation, section, symbol

                    @calculation(id="exp_sig", title="Exp sig")
                    @section(id="exp_sig", title="Exp sig", root=True)
                    def calculate{signature}:
                        return {{}}
                    ''',
                )
                with self.assertRaises(ExportError):
                    convert_annotated_python(bad, function_name="calculate", inputs={})

    def test_fingerprint_ignores_conditional(self) -> None:
        def child_source(cond_kw: str) -> str:
            return f'''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol

            @calculation(id="child", title="Child")
            @section(id="child", title="Child", root=True)
            def calculate(
                t: Annotated[float, symbol(glyph="t", description="T", unit="mm")] = 20.0,
            ) -> CalculationResults:
                fy: Annotated[
                    float,
                    symbol(glyph="f_y", description="Yield", unit="MPa"{cond_kw}),
                ] = 275.0 if t <= 16.0 else 265.0
                return {{"fy": fy}}
            '''

        child = self.write("child.cso.py", child_source(""))
        self.assertTrue(generate(self.root)["ok"])
        parent = self.write(
            "parent.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol
            from _cso_bindings.child import calculate as child_calc

            @calculation(id="parent", title="Parent")
            @section(id="parent", title="Parent", root=True)
            def calculate(
                t: Annotated[float, symbol(glyph="t", description="T", unit="mm")] = 20.0,
            ) -> CalculationResults:
                res = child_calc(t=t)
                return {"fy": res["fy"]}
            ''',
        )
        self.assertTrue(generate(self.root)["ok"])
        base_fp = describe(child, "calculate", root=self.root)["definition"]["fingerprint"]
        for cond_kw in (', conditional="brace"', ', conditional="table"', ""):
            with self.subTest(cond_kw=cond_kw):
                self.write("child.cso.py", child_source(cond_kw))
                fp = describe(child, "calculate", root=self.root)["definition"]["fingerprint"]
                self.assertEqual(fp, base_fp)
                checked = generate(self.root, check=True)
                self.assertEqual(checked["stale"], [], checked)
                executed = execute(parent, "calculate", {}, root=self.root)
                self.assertTrue(executed["ok"], executed)


if __name__ == "__main__":
    unittest.main()
