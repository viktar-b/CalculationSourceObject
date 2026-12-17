"""Tests for numeric choice inputs (typing.Literal + optional symbol labels)."""

import inspect
import json
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

from cso_python.artifact_plan import build_artifact_plan
from cso_python.bindings import generate
from cso_python.definitions import Definitions
from cso_python.describe import describe
from cso_python.execution import execute
from cso_python.handles import CalculationHandle
from cso_python.source import Capture, SourceError


class ChoiceInputsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="cso-choice-inputs-")
        self.root = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, name: str, content: str) -> Path:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(content).lstrip("\n"), encoding="utf-8")
        return path

    def test_int_and_float_choices_describe_artifact_and_execute(self) -> None:
        self.write(
            "shared/grades.py",
            '''
            from typing import Annotated, Literal, TypeAlias
            from cso_python import symbol

            Grade: TypeAlias = Annotated[
                Literal[235, 355, 460],
                symbol(
                    glyph="g_{st}",
                    description="Steel grade",
                    unit="",
                    labels={235: "S235", 355: "S355", 460: "S460"},
                ),
            ]
            ''',
        )
        source = self.write(
            "nested/member.cso.py",
            '''
            from typing import Annotated, Literal
            from cso_python import CalculationResults, calculation, section, symbol
            from shared.grades import Grade

            @calculation(id="member", title="Member capacity")
            @section(id="member", title="Member", root=True)
            def calculate(
                grade: Grade = 355,
                factor: Annotated[
                    Literal[1.0, 1.1],
                    symbol(glyph="k_{f}", description="Factor", unit=""),
                ] = 1.0,
                area: Annotated[
                    float,
                    symbol(glyph="A_{sec}", description="Area", unit="mm^2"),
                ] = 100.0,
            ) -> CalculationResults:
                capacity: Annotated[
                    float,
                    symbol(glyph="N_{cap}", description="Capacity", unit="N"),
                ] = grade * area / factor
                return {"capacity": capacity}
            ''',
        )

        described = describe(source, "calculate", root=self.root)
        self.assertTrue(described["ok"], described)
        inputs = {item["name"]: item for item in described["definition"]["inputs"]}
        self.assertEqual(
            inputs["grade"]["choices"],
            [
                {"value": 235, "label": "S235"},
                {"value": 355, "label": "S355"},
                {"value": 460, "label": "S460"},
            ],
        )
        self.assertEqual(
            inputs["factor"]["choices"],
            [{"value": 1.0}, {"value": 1.1}],
        )
        self.assertNotIn("choices", inputs["area"])

        planned = build_artifact_plan(source, "calculate", root=self.root)
        plan_inputs = {item["name"]: item for item in planned["inputs"]}
        self.assertEqual(plan_inputs["grade"]["choices"], inputs["grade"]["choices"])
        self.assertEqual(plan_inputs["factor"]["choices"], inputs["factor"]["choices"])
        self.assertNotIn("choices", plan_inputs["area"])

        ok_response = execute(
            source, "calculate", {"grade": 235, "factor": 1.1}, root=self.root
        )
        self.assertTrue(ok_response["ok"], ok_response)

        execution = ok_response["execution"]
        params_by_name = {
            param["parameterName"]: param
            for param in execution["authoring"]["parameters"]
        }
        self.assertEqual(params_by_name["grade"]["choices"], inputs["grade"]["choices"])
        self.assertEqual(
            params_by_name["factor"]["choices"], inputs["factor"]["choices"]
        )
        self.assertNotIn("choices", params_by_name["area"])

        symbols_by_id = {
            item["symbol"]["id"]: item["symbol"]
            for section in execution["cso"]["sections"]
            for item in section["items"]
            if item["kind"] == "symbol"
        }
        self.assertEqual(
            symbols_by_id[params_by_name["grade"]["symbolId"]]["choices"],
            inputs["grade"]["choices"],
        )
        self.assertEqual(
            symbols_by_id[params_by_name["factor"]["symbolId"]]["choices"],
            inputs["factor"]["choices"],
        )
        self.assertNotIn("choices", symbols_by_id[params_by_name["area"]["symbolId"]])

        # Valid int passed to float choice preserves ADR-0003 behavior.
        int_for_float = execute(
            source, "calculate", {"grade": 355, "factor": 1}, root=self.root
        )
        self.assertTrue(int_for_float["ok"], int_for_float)

        bad_response = execute(
            source, "calculate", {"grade": 275}, root=self.root
        )
        self.assertFalse(bad_response["ok"])
        diag = bad_response["diagnostics"][0]
        self.assertEqual(diag["code"], "INPUT_CHOICE_INVALID")
        self.assertEqual(diag["stage"], "usage")
        self.assertIn("S355", diag["message"])

        # CLI exits 2 on root usage-stage invalid choice.
        cli = subprocess.run(
            [
                sys.executable,
                "-I",
                "-m",
                "cso_python",
                "execute",
                str(source),
                "--function",
                "calculate",
                "--project-root",
                str(self.root),
                "--input",
                "grade=275",
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(cli.returncode, 2, cli.stdout + cli.stderr)
        payload = json.loads(cli.stdout)
        self.assertEqual(payload["diagnostics"][0]["code"], "INPUT_CHOICE_INVALID")

        # Cached handle validates on repeated call with same input_names.
        handle = CalculationHandle(source, "calculate", None, root=self.root)
        self.assertAlmostEqual(handle(grade=355)["capacity"], 35500.0)
        with self.assertRaises(SourceError) as raised:
            handle(grade=275)
        self.assertEqual(raised.exception.diagnostic["code"], "INPUT_CHOICE_INVALID")
        self.assertEqual(raised.exception.diagnostic["stage"], "usage")

    def test_bindings_stubs_fingerprint_and_handle_signature(self) -> None:
        source = self.write(
            "choose.cso.py",
            '''
            from typing import Annotated, Literal
            from cso_python import CalculationResults, calculation, section, symbol

            @calculation(id="choose", title="Choose")
            @section(id="choose", title="Choose", root=True)
            def calculate(
                code: Annotated[
                    Literal[1, 2],
                    symbol(glyph="c_{in}", description="Code", unit="", labels={1: "One", 2: "Two"}),
                ] = 1,
                ratio: Annotated[
                    Literal[0.5, 1.5],
                    symbol(glyph="r_{in}", description="Ratio", unit=""),
                ] = 0.5,
            ) -> CalculationResults:
                total: Annotated[float, symbol(id="t_out", glyph="t_{out}", description="Total", unit="")] = code * ratio
                return {"total": total}
            ''',
        )
        plain = self.write(
            "plain.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol

            @calculation(id="plain", title="Plain")
            @section(id="plain", title="Plain", root=True)
            def calculate(
                count: Annotated[int, symbol(glyph="n_{in}", description="Count", unit="")] = 1,
            ) -> CalculationResults:
                return {"count": count}
            ''',
        )
        self.assertTrue(generate(self.root)["ok"])
        choose_stub = (self.root / "_cso_bindings/choose.pyi").read_text(encoding="utf-8")
        plain_stub = (self.root / "_cso_bindings/plain.pyi").read_text(encoding="utf-8")
        self.assertIn("from typing import Literal, TypedDict", choose_stub)
        self.assertIn("code: Literal[1, 2] = 1", choose_stub)
        self.assertIn("ratio: float = 0.5", choose_stub)
        self.assertIn("from typing import TypedDict\n", plain_stub)
        self.assertNotIn("Literal", plain_stub)

        # mypy --strict accepts valid Literal and rejects out-of-domain int literal.
        self.write(
            "ok_consumer.py",
            """
            from _cso_bindings.choose import calculate
            calculate(code=2, ratio=1.5)
            """,
        )
        self.write(
            "bad_consumer.py",
            """
            from _cso_bindings.choose import calculate
            calculate(code=3, ratio=1.5)
            """,
        )
        ok_mypy = subprocess.run(
            [sys.executable, "-I", "-m", "mypy", "--strict", "--no-incremental", "ok_consumer.py"],
            cwd=self.root,
            capture_output=True,
            text=True,
        )
        self.assertEqual(ok_mypy.returncode, 0, ok_mypy.stdout + ok_mypy.stderr)
        bad_mypy = subprocess.run(
            [sys.executable, "-I", "-m", "mypy", "--strict", "--no-incremental", "bad_consumer.py"],
            cwd=self.root,
            capture_output=True,
            text=True,
        )
        self.assertEqual(bad_mypy.returncode, 1, bad_mypy.stdout + bad_mypy.stderr)

        # Fingerprint changes when label changes.
        fp_before = Definitions(Capture(source)).get(source, "calculate").fingerprint
        source.write_text(
            source.read_text(encoding="utf-8").replace('"Two"', '"Second"'),
            encoding="utf-8",
        )
        fp_after = Definitions(Capture(source)).get(source, "calculate").fingerprint
        self.assertNotEqual(fp_before, fp_after)

        # Handle __signature__ uses declared type (not documented) on legacy given().
        legacy = self.write(
            "legacy.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, given, section, symbol

            @calculation(id="legacy", title="Legacy")
            @section(id="legacy", title="Legacy", root=True)
            def calculate(count: int) -> CalculationResults:
                documented: Annotated[float, symbol(glyph="n_{in}", description="Count", unit="")] = given(count)
                return {"documented": documented}
            ''',
        )
        sig = inspect.signature(CalculationHandle(legacy, "calculate", None))
        self.assertIs(sig.parameters["count"].annotation, int)
        _ = plain

    def test_parent_to_child_invalid_choice_is_execution_stage(self) -> None:
        self.write(
            "child.cso.py",
            '''
            from typing import Annotated, Literal
            from cso_python import CalculationResults, calculation, section, symbol

            @calculation(id="child", title="Child")
            @section(id="child", title="Child", root=True)
            def calculate(
                code: Annotated[Literal[1, 2], symbol(glyph="c_{in}", description="Code", unit="")],
            ) -> CalculationResults:
                return {"code": code}
            ''',
        )
        parent = self.write(
            "parent.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol
            from _cso_bindings.child import calculate as run_child

            @calculation(id="parent", title="Parent")
            @section(id="parent", title="Parent", root=True)
            def calculate(
                raw: Annotated[int, symbol(glyph="r_{in}", description="Raw", unit="")] = 9,
            ) -> CalculationResults:
                res = run_child(code=raw)
                return {"code": res["code"]}
            ''',
        )
        generate(self.root)
        response = execute(parent, "calculate", {})
        self.assertFalse(response["ok"])
        diag = response["diagnostics"][0]
        self.assertEqual(diag["code"], "INPUT_CHOICE_INVALID")
        self.assertEqual(diag["stage"], "execution")

    def test_rejects_invalid_choice_declarations(self) -> None:
        cases = [
            (
                "unimported_literal",
                '''
                from typing import Annotated
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 2], symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "string_literal",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal["S355"], symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "bool_literal",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[True], symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "mixed_int_float",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 2.0], symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "duplicate_choice",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 1], symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "labels_without_literal",
                '''
                from typing import Annotated
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit="", labels={1: "One"})]):
                    return {"a": a}
                ''',
                "INVALID_METADATA",
            ),
            (
                "labels_missing_key",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 2], symbol(glyph="a_{x}", description="A", unit="", labels={1: "One"})]):
                    return {"a": a}
                ''',
                "INVALID_METADATA",
            ),
            (
                "labels_unknown_key",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1], symbol(glyph="a_{x}", description="A", unit="", labels={2: "Two"})]):
                    return {"a": a}
                ''',
                "INVALID_METADATA",
            ),
            (
                "labels_wrong_key_type",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1], symbol(glyph="a_{x}", description="A", unit="", labels={True: "One"})]):
                    return {"a": a}
                ''',
                "INVALID_METADATA",
            ),
            (
                "default_outside_choices",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 2], symbol(glyph="a_{x}", description="A", unit="")] = 3):
                    return {"a": a}
                ''',
                "INVALID_DEFAULT_CHOICE",
            ),
            (
                "body_assignment_literal",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit="")]):
                    b: Annotated[Literal[1, 2], symbol(glyph="b_{x}", description="B", unit="")] = 1
                    return {"b": b}
                ''',
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "return_annotation_literal",
                '''
                from typing import Annotated, Literal
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit="")]) -> Literal[1, 2]:
                    return {"a": a}
                ''',
                "UNSUPPORTED_SYNTAX",
            ),
        ]
        for name, content, expected_code in cases:
            with self.subTest(case=name):
                src = self.write(f"bad_{name}.cso.py", content)
                response = execute(src, "f", {"a": 1})
                self.assertFalse(response["ok"], f"{name}: {response}")
                self.assertEqual(
                    response["diagnostics"][0]["code"],
                    expected_code,
                    f"{name}: {response}",
                )

    def test_legacy_given_emits_choices_on_symbol_and_parameter(self) -> None:
        source = self.write(
            "legacy_choices.cso.py",
            '''
            from typing import Annotated, Literal
            from cso_python import CalculationResults, calculation, given, section, symbol

            @calculation(id="legacy_choices", title="Legacy choices")
            @section(id="legacy_choices", title="Legacy choices", root=True)
            def calculate(code: Literal[1, 2], plain: int) -> CalculationResults:
                c: Annotated[int, symbol(glyph="c_{in}", description="Code", unit="")] = given(code)
                p: Annotated[int, symbol(glyph="p_{in}", description="Plain", unit="")] = given(plain)
                total: Annotated[int, symbol(glyph="t_{out}", description="Total", unit="")] = c + p
                return {"total": total}
            ''',
        )
        response = execute(source, "calculate", {"code": 2, "plain": 3}, root=self.root)
        self.assertTrue(response["ok"], response)
        execution = response["execution"]
        params = {
            param["parameterName"]: param
            for param in execution["authoring"]["parameters"]
        }
        symbols = {
            item["symbol"]["id"]: item["symbol"]
            for section in execution["cso"]["sections"]
            for item in section["items"]
            if item["kind"] == "symbol"
        }
        self.assertEqual(params["code"]["choices"], [{"value": 1}, {"value": 2}])
        self.assertEqual(
            symbols[params["code"]["symbolId"]]["choices"],
            [{"value": 1}, {"value": 2}],
        )
        self.assertNotIn("choices", params["plain"])
        self.assertNotIn("choices", symbols[params["plain"]["symbolId"]])

    def test_rejects_external_function_choice_parameter(self) -> None:
        self.write("adapter.py", "def helper(*, a):\n    return {'out': a}\n")
        ext = self.write(
            "ext.py",
            '''
            from typing import Annotated, Literal
            from cso_python import external_function, symbol

            helper = external_function(
                path="adapter.py",
                function="helper",
                description="Helper",
                inputs={"a": Annotated[Literal[1, 2], symbol(glyph="a_{x}", description="A", unit="")]},
                outputs={"out": Annotated[int, symbol(glyph="o_{x}", description="Out", unit="")]},
            )
            ''',
        )
        with self.assertRaises(SourceError) as raised:
            Capture(ext).load(ext)
        self.assertEqual(
            raised.exception.diagnostic["code"], "INVALID_EXTERNAL_DECLARATION"
        )


if __name__ == "__main__":
    unittest.main()
