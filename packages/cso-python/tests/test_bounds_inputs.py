"""Tests for annotation-level numeric input bounds (bounds(...) / BoundsSpec)."""

import importlib.util
import inspect
import json
import math
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest.mock import patch

import cso_python
from cso_python import BoundsSpec, bounds
from cso_python.annotations import format_bounds
from cso_python.artifact_plan import build_artifact_plan
from cso_python.bindings import generate
from cso_python.definitions import Definitions
from cso_python.describe import describe
from cso_python.execution import ACTIVE, execute
from cso_python.exporter import ExportError, convert_annotated_python
from cso_python.handles import CalculationHandle
from cso_python.source import Capture, SourceError


def _all_cso_symbols(execution: dict) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for section in execution["cso"]["sections"]:
        for item in section["items"]:
            if item["kind"] == "symbol":
                found[item["symbol"]["id"]] = item["symbol"]
    return found


class BoundsInputsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="cso-bounds-inputs-")
        self.root = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, name: str, content: str) -> Path:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(content).lstrip("\n"), encoding="utf-8")
        return path

    def test_exports_and_runtime_constructor_validation(self) -> None:
        self.assertIn("BoundsSpec", cso_python.__all__)
        self.assertIn("bounds", cso_python.__all__)
        self.assertIs(cso_python.BoundsSpec, BoundsSpec)
        self.assertIs(cso_python.bounds, bounds)

        spec = bounds(gt=0, le=150.0, reason="  plate thickness  ")
        self.assertEqual(spec, BoundsSpec(gt=0, le=150.0, reason="plate thickness"))

        neg_zero = bounds(ge=-0.0, lt=1.0)
        self.assertEqual(neg_zero.ge, 0.0)
        self.assertGreater(math.copysign(1.0, neg_zero.ge), 0.0)

        tiny = bounds(gt=1e-300)
        self.assertEqual(tiny.gt, 1e-300)

        max_safe = 2**53 - 1
        self.assertEqual(bounds(le=max_safe).le, max_safe)
        self.assertEqual(bounds(le=float(max_safe)).le, float(max_safe))
        self.assertEqual(bounds(gt=None, ge=0).ge, 0)

        with self.assertRaises(TypeError):
            bounds(0)  # type: ignore[misc]

        invalid_kwargs = [
            {},
            {"gt": None, "ge": None, "lt": None, "le": None},
            {"reason": "missing endpoint"},
            {"gt": 0, "ge": 0},
            {"lt": 1, "le": 1},
            {"gt": True},
            {"le": False},
            {"gt": "1"},
            {"gt": float("nan")},
            {"gt": float("inf")},
            {"lt": float("-inf")},
            {"gt": 2**53},
            {"lt": -(2**53)},
            {"le": 1e20},
            {"le": float(2**53)},
            {"gt": 2, "lt": 1},
            {"ge": 2, "le": 2},
            {"gt": 2, "lt": 2},
            {"ge": -0.0, "le": 0},
            {"gt": 0, "reason": ""},
            {"gt": 0, "reason": "   "},
            {"gt": 0, "reason": 42},
            {"gt": 0, "reason": "\ud800"},
        ]
        for kw in invalid_kwargs:
            with self.subTest(kwargs=kw):
                with self.assertRaises(SourceError) as raised:
                    bounds(**kw)  # type: ignore[arg-type]
                self.assertEqual(raised.exception.diagnostic["code"], "INVALID_BOUNDS")
                self.assertEqual(raised.exception.diagnostic["stage"], "source")

    def test_format_bounds_variants(self) -> None:
        self.assertEqual(format_bounds(bounds(gt=0)), "> 0")
        self.assertEqual(format_bounds(bounds(gt=0), "mm"), "> 0")
        self.assertEqual(format_bounds(bounds(ge=0), "mm"), "≥ 0")
        self.assertEqual(format_bounds(bounds(ge=1.1)), "≥ 1.1")
        self.assertEqual(format_bounds(bounds(le=150.0), "mm"), "≤ 150 mm")
        self.assertEqual(format_bounds(bounds(lt=-3.0), "m"), "< -3 m")
        self.assertEqual(format_bounds(bounds(ge=0, lt=0.5)), "[0, 0.5)")
        self.assertEqual(format_bounds(bounds(gt=0, le=150.0), "mm"), "(0, 150] mm")
        self.assertEqual(
            format_bounds(bounds(ge=0, lt=0.5), "", symbol="nu"),
            "0 ≤ nu < 0.5",
        )
        self.assertEqual(
            format_bounds(bounds(gt=0, le=150.0), "mm", symbol="t"),
            "0 < t ≤ 150 mm",
        )

    def test_aliases_order_describe_artifact_execute_cli_and_handle(self) -> None:
        self.write(
            "shared/pos_only.py",
            '''
            from typing import Annotated, TypeAlias
            from cso_python import bounds

            Positive: TypeAlias = Annotated[float, bounds(gt=0)]
            ''',
        )
        self.write(
            "shared/types.py",
            '''
            from typing import Annotated, TypeAlias
            from cso_python import bounds, symbol

            BaseLength: TypeAlias = Annotated[
                float,
                symbol(glyph="l_{base}", description="Base length", unit="mm"),
            ]
            Thickness: TypeAlias = Annotated[
                float,
                symbol(glyph="t_{pl}", description="Thickness", unit="mm"),
                bounds(gt=0, le=150.0, reason="covered by plate table"),
            ]
            ''',
        )
        self.write(
            "shared/wrap_symbol.py",
            '''
            from typing import Annotated, TypeAlias
            from cso_python import symbol
            from shared.pos_only import Positive

            Width: TypeAlias = Annotated[
                Positive,
                symbol(glyph="w_{pl}", description="Width", unit="mm"),
            ]
            ''',
        )
        self.write(
            "shared/wrap_bounds.py",
            '''
            from typing import Annotated, TypeAlias
            from cso_python import bounds
            from shared.types import BaseLength

            Length: TypeAlias = Annotated[BaseLength, bounds(gt=0, le=5000)]
            ''',
        )
        source = self.write(
            "nested/plate.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, section, symbol
            from shared.wrap_bounds import Length
            from shared.wrap_symbol import Width
            from shared.types import Thickness

            @calculation(id="plate", title="Plate check")
            @section(id="plate", title="Plate", root=True)
            def calculate(
                thickness: Thickness = 12.0,
                width: Width = 100.0,
                length: Length = 200.0,
                count: Annotated[
                    int,
                    bounds(ge=1, lt=10),
                    symbol(glyph="n_{pl}", description="Count", unit=""),
                ] = 2,
                ratio: Annotated[
                    float,
                    symbol(glyph="r_{pl}", description="Ratio", unit=""),
                    bounds(ge=0, lt=0.5),
                ] = 0.25,
                offset: Annotated[
                    float,
                    symbol(glyph="d_{off}", description="Offset", unit="mm"),
                ] = 0.0,
            ) -> CalculationResults:
                volume: Annotated[
                    float,
                    symbol(glyph="V_{pl}", description="Volume", unit="mm^3"),
                ] = thickness * width * length * count * (1.0 + ratio) + offset
                return {"volume": volume}
            ''',
        )

        described = describe(source, "calculate", root=self.root)
        self.assertTrue(described["ok"], described)
        inputs = {item["name"]: item for item in described["definition"]["inputs"]}
        self.assertEqual(
            inputs["thickness"]["bounds"],
            {"gt": 0, "le": 150.0, "reason": "covered by plate table"},
        )
        self.assertEqual(inputs["width"]["bounds"], {"gt": 0})
        self.assertEqual(inputs["length"]["bounds"], {"gt": 0, "le": 5000})
        self.assertEqual(inputs["count"]["bounds"], {"ge": 1, "lt": 10})
        self.assertEqual(inputs["ratio"]["bounds"], {"ge": 0, "lt": 0.5})
        self.assertNotIn("bounds", inputs["offset"])

        planned = build_artifact_plan(source, "calculate", root=self.root)
        plan_inputs = {item["name"]: item for item in planned["inputs"]}
        for name in ("thickness", "width", "length", "count", "ratio"):
            self.assertEqual(plan_inputs[name]["bounds"], inputs[name]["bounds"])
        self.assertNotIn("bounds", plan_inputs["offset"])

        ok_response = execute(
            source, "calculate", {"thickness": 150, "count": 9}, root=self.root
        )
        self.assertTrue(ok_response["ok"], ok_response)
        self.assertEqual(ok_response["protocolVersion"], "2")

        # Verify signature_input symbol bounds and authoring.parameters bounds.
        execution = ok_response["execution"]
        symbols = _all_cso_symbols(execution)
        params = {p["parameterName"]: p for p in execution["authoring"]["parameters"]}
        for name in ("thickness", "width", "length", "count", "ratio"):
            self.assertEqual(params[name]["bounds"], inputs[name]["bounds"])
            self.assertEqual(
                symbols[params[name]["symbolId"]]["bounds"], inputs[name]["bounds"]
            )
        self.assertNotIn("bounds", params["offset"])
        self.assertNotIn("bounds", symbols[params["offset"]["symbolId"]])

        # Root out-of-range fails at usage stage with formatted message and reason.
        bad = execute(source, "calculate", {"thickness": 200.0}, root=self.root)
        self.assertFalse(bad["ok"])
        diag = bad["diagnostics"][0]
        self.assertEqual(diag["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(diag["stage"], "usage")
        self.assertEqual(
            diag["message"],
            "Thickness must be (0, 150] mm (covered by plate table)",
        )

        # CLI exits 2 on root usage-stage out-of-range (including under -O).
        for flags in (["-I"], ["-I", "-O"]):
            with self.subTest(flags=flags):
                cli = subprocess.run(
                    [
                        sys.executable,
                        *flags,
                        "-m",
                        "cso_python",
                        "execute",
                        str(source),
                        "--function",
                        "calculate",
                        "--project-root",
                        str(self.root),
                        "--input",
                        "thickness=0",
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(cli.returncode, 2, cli.stdout + cli.stderr)
                payload = json.loads(cli.stdout)
                self.assertEqual(payload["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")
                self.assertEqual(payload["diagnostics"][0]["stage"], "usage")

        # Validation order: int type mismatch takes precedence over bounds.
        wrong_type = execute(source, "calculate", {"count": 0.5}, root=self.root)
        self.assertFalse(wrong_type["ok"])
        self.assertEqual(wrong_type["diagnostics"][0]["code"], "INPUT_TYPE_MISMATCH")

        # Cached handle validates on repeated call with identical input names.
        handle = CalculationHandle(source, "calculate", None, root=self.root)
        self.assertGreater(handle(thickness=10.0)["volume"], 0)
        with self.assertRaises(SourceError) as raised:
            handle(thickness=-1.0)
        self.assertEqual(raised.exception.diagnostic["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(raised.exception.diagnostic["stage"], "usage")
        self.assertGreater(handle(thickness=15.0)["volume"], 0)

    def test_validation_order_bounds_before_assert(self) -> None:
        source = self.write(
            "order.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, section, symbol

            @calculation(id="order", title="Order")
            @section(id="order", title="Order", root=True)
            def calculate(
                a: Annotated[float, symbol(glyph="a_{in}", description="A", unit=""), bounds(gt=0)] = 1.0,
                b: Annotated[float, symbol(glyph="b_{in}", description="B", unit="")] = 2.0,
            ) -> CalculationResults:
                assert a > 0, "assert should not win"
                out: Annotated[float, symbol(glyph="y_{out}", description="Out", unit="")] = b / a
                return {"out": out}
            ''',
        )
        response = execute(source, "calculate", {"a": 0.0})
        self.assertFalse(response["ok"])
        self.assertEqual(response["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(response["diagnostics"][0]["stage"], "usage")

    def test_legacy_given_parameter_and_exporter_delegation(self) -> None:
        source = self.write(
            "legacy_bounds.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, given, section, symbol

            @calculation(id="legacy", title="Legacy bounds")
            @section(id="legacy", title="Legacy", root=True)
            def calculate(width: Annotated[float, bounds(gt=0, le=50)] = 10.0) -> CalculationResults:
                documented: Annotated[
                    float,
                    symbol(glyph="w_{in}", description="Width", unit="mm"),
                ] = given(width)
                return {"documented": documented}
            ''',
        )
        ok = execute(source, "calculate", {})
        self.assertTrue(ok["ok"], ok)
        execution = ok["execution"]
        params = {p["parameterName"]: p for p in execution["authoring"]["parameters"]}
        symbols = _all_cso_symbols(execution)
        self.assertEqual(params["width"]["bounds"], {"gt": 0, "le": 50})
        self.assertEqual(
            symbols[params["width"]["symbolId"]]["bounds"], {"gt": 0, "le": 50}
        )

        bad = execute(source, "calculate", {"width": 60.0})
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(bad["diagnostics"][0]["message"], "Width must be (0, 50] mm")

        exported = convert_annotated_python(
            source, function_name="calculate", inputs={"width": 20.0}
        )
        exported_syms = [
            item["symbol"]
            for sec in exported["sections"]
            for item in sec["items"]
            if item["kind"] == "symbol"
        ]
        self.assertEqual(exported_syms[0]["bounds"], {"gt": 0, "le": 50})
        with self.assertRaises(ExportError):
            convert_annotated_python(
                source, function_name="calculate", inputs={"width": 0.0}
            )

    def test_child_caller_symbol_and_static_caller_literal(self) -> None:
        self.write(
            "child.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, section, symbol

            @calculation(id="child", title="Child")
            @section(id="child", title="Child", root=True)
            def calculate(
                depth: Annotated[
                    float,
                    symbol(glyph="d_{ch}", description="Depth", unit="mm"),
                    bounds(gt=0, le=100),
                ] = 10.0,
                extra: Annotated[
                    float,
                    symbol(glyph="e_{ch}", description="Extra", unit="mm"),
                    bounds(ge=0),
                ] = 5.0,
            ) -> CalculationResults:
                total: Annotated[float, symbol(glyph="t_{ch}", description="Total", unit="mm")] = depth + extra
                return {"total": total}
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
                raw_depth: Annotated[
                    float,
                    symbol(glyph="d_{par}", description="Raw depth", unit="mm"),
                ] = 25.0,
            ) -> CalculationResults:
                res = run_child(depth=raw_depth, extra=2.0)
                res_default = run_child(depth=raw_depth)
                combined: Annotated[float, symbol(glyph="c_{par}", description="Combined", unit="mm")] = res["total"] + res_default["total"]
                return {"total": combined}
            ''',
        )
        self.assertTrue(generate(self.root)["ok"])

        ok = execute(parent, "calculate", {})
        self.assertTrue(ok["ok"], ok)
        execution = ok["execution"]
        symbols = _all_cso_symbols(execution)
        params = execution["authoring"]["parameters"]
        root_depth = next(
            p for p in params if p["invocationId"] == "root" and p["parameterName"] == "raw_depth"
        )
        child_depth = next(
            p for p in params if p["invocationId"] == "root/res" and p["parameterName"] == "depth"
        )
        child_extra = next(
            p for p in params if p["invocationId"] == "root/res" and p["parameterName"] == "extra"
        )
        child_default_extra = next(
            p for p in params if p["invocationId"] == "root/res_default" and p["parameterName"] == "extra"
        )
        self.assertNotIn("bounds", root_depth)
        self.assertEqual(child_depth["bounds"], {"gt": 0, "le": 100})
        self.assertNotEqual(child_depth["origin"]["kind"], "local")
        self.assertEqual(child_depth["symbolId"], root_depth["symbolId"])
        # Parent's shared symbol must NOT be mutated with the callee's bounds.
        self.assertNotIn("bounds", symbols[root_depth["symbolId"]])
        self.assertEqual(child_extra["bounds"], {"ge": 0})
        self.assertEqual(symbols[child_extra["symbolId"]]["bounds"], {"ge": 0})
        self.assertEqual(child_default_extra["bounds"], {"ge": 0})
        self.assertEqual(symbols[child_default_extra["symbolId"]]["bounds"], {"ge": 0})

        # Runtime child callerSymbol violation is execution stage with callChain & relatedLocations.
        bad_child = execute(parent, "calculate", {"raw_depth": 150.0})
        self.assertFalse(bad_child["ok"])
        diag = bad_child["diagnostics"][0]
        self.assertEqual(diag["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(diag["stage"], "execution")
        self.assertTrue(diag.get("callChain"), diag)
        self.assertEqual(diag["callChain"][0]["moduleId"], "parent.cso.py")
        self.assertTrue(diag.get("relatedLocations"), diag)

        # CLI exits 1 on child execution-stage violation.
        cli = subprocess.run(
            [
                sys.executable,
                "-I",
                "-m",
                "cso_python",
                "execute",
                str(parent),
                "--function",
                "calculate",
                "--input",
                "raw_depth=150",
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(cli.returncode, 1, cli.stdout + cli.stderr)

        # Static callerLiteral violation fails at source stage with caller + parameter locations.
        bad_literal = self.write(
            "bad_literal.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, calculation, section, symbol
            from _cso_bindings.child import calculate as run_child

            @calculation(id="badlit", title="Bad literal")
            @section(id="badlit", title="Bad literal", root=True)
            def calculate(
                raw_depth: Annotated[
                    float,
                    symbol(glyph="d_{par}", description="Raw depth", unit="mm"),
                ] = 25.0,
            ) -> CalculationResults:
                res = run_child(depth=raw_depth, extra=-1.0)
                return {"total": res["total"]}
            ''',
        )
        self.assertTrue(generate(self.root)["ok"])
        lit_resp = execute(bad_literal, "calculate", {})
        self.assertFalse(lit_resp["ok"])
        lit_diag = lit_resp["diagnostics"][0]
        self.assertEqual(lit_diag["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(lit_diag["stage"], "source")
        self.assertEqual(lit_diag["location"]["moduleId"], "bad_literal.cso.py")
        related_modules = [loc["moduleId"] for loc in lit_diag["relatedLocations"]]
        self.assertIn("bad_literal.cso.py", related_modules)
        self.assertIn("child.cso.py", related_modules)
        self.assertTrue(lit_diag.get("callChain"), lit_diag)

    def test_signed_zero_semantics_and_normalization(self) -> None:
        source = self.write(
            "zero.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, section, symbol

            @calculation(id="zero", title="Zero")
            @section(id="zero", title="Zero", root=True)
            def calculate(
                nonneg: Annotated[
                    float,
                    symbol(glyph="a_{z}", description="Nonneg", unit=""),
                    bounds(ge=-0.0),
                ] = 0.0,
                pos: Annotated[
                    float,
                    symbol(glyph="b_{z}", description="Pos", unit=""),
                    bounds(gt=-0.0),
                ] = 1.0,
            ) -> CalculationResults:
                return {"nonneg": nonneg, "pos": pos}
            ''',
        )
        described = describe(source, "calculate")
        self.assertTrue(described["ok"], described)
        serialized = json.dumps(described)
        self.assertNotIn("-0.0", serialized)
        inputs = {item["name"]: item for item in described["definition"]["inputs"]}
        self.assertGreater(math.copysign(1.0, inputs["nonneg"]["bounds"]["ge"]), 0.0)
        self.assertGreater(math.copysign(1.0, inputs["pos"]["bounds"]["gt"]), 0.0)

        ok = execute(source, "calculate", {"nonneg": -0.0, "pos": 0.1})
        self.assertTrue(ok["ok"], ok)
        self.assertEqual(ok["execution"]["entry"]["resolvedInputs"]["nonneg"], 0.0)

        bad = execute(source, "calculate", {"nonneg": 0.0, "pos": -0.0})
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")

    def test_direct_python_call_guard_decorators_futures_and_fast_path(self) -> None:
        for use_future in (False, True):
            header = "from __future__ import annotations\n" if use_future else ""
            module_code = header + textwrap.dedent(
                '''
                from typing import Annotated, Literal, TypeAlias
                from cso_python import CalculationResults, bounds, calculation, section, symbol

                Positive: TypeAlias = Annotated[float, bounds(gt=0)]

                @calculation(id="a", title="A")
                @section(title="S")
                def calc_first(
                    thickness: Annotated[
                        Positive,
                        symbol(glyph="t_{a}", description="Thickness", unit="mm"),
                    ] = 5.0,
                ) -> CalculationResults:
                    return {"thickness": thickness}

                @section(title="S")
                @calculation(id="b", title="B")
                def section_first(
                    count: Annotated[
                        int,
                        bounds(ge=1, le=4, reason="1 to 4"),
                        symbol(glyph="n_{b}", description="Count", unit=""),
                    ],
                ) -> CalculationResults:
                    return {"count": float(count)}

                @calculation(id="c", title="C")
                @section(title="S")
                def bare_bounds(x: Annotated[float, bounds(ge=0)]) -> CalculationResults:
                    return {"x": x}

                @calculation(id="d", title="D")
                @section(title="S")
                def bad_default(x: Annotated[float, bounds(gt=0)] = -2.0) -> CalculationResults:
                    return {"x": x}

                @calculation(id="e", title="E")
                @section(title="S")
                def literal_only(
                    code: Annotated[Literal[1, 2], symbol(glyph="c_{e}", description="Code", unit="")],
                ) -> CalculationResults:
                    return {"code": float(code)}

                @calculation(id="f", title="F")
                @section(title="S")
                def unbounded(x: float) -> CalculationResults:
                    return {"x": x}
                '''
            )
            ns: dict = {}
            exec(compile(module_code, f"direct_{use_future}.py", "exec"), ns)

            with self.subTest(future=use_future):
                calc_first = ns["calc_first"]
                section_first = ns["section_first"]
                for fn in (calc_first, section_first):
                    self.assertTrue(hasattr(fn, "__calculation_source__"))
                    self.assertTrue(hasattr(fn, "__calculation_section__"))
                    self.assertTrue(hasattr(fn, "__wrapped__"))

                self.assertEqual(calc_first(3.0), {"thickness": 3.0})
                self.assertEqual(calc_first(), {"thickness": 5.0})
                with self.assertRaises(SourceError) as raised:
                    calc_first(0.0)
                self.assertEqual(raised.exception.diagnostic["code"], "INPUT_OUT_OF_RANGE")
                self.assertEqual(raised.exception.diagnostic["stage"], "usage")
                self.assertEqual(
                    raised.exception.diagnostic["message"], "Thickness must be > 0"
                )

                self.assertEqual(section_first(count=4), {"count": 4.0})
                with self.assertRaises(SourceError) as raised:
                    section_first(5)
                self.assertEqual(raised.exception.diagnostic["code"], "INPUT_OUT_OF_RANGE")
                self.assertEqual(
                    raised.exception.diagnostic["message"], "Count must be [1, 4] (1 to 4)"
                )
                with self.assertRaises(SourceError) as raised:
                    section_first(2.0)
                self.assertEqual(raised.exception.diagnostic["code"], "INPUT_TYPE_MISMATCH")

                with self.assertRaises(SourceError) as raised:
                    ns["bare_bounds"](-0.1)
                self.assertEqual(raised.exception.diagnostic["message"], "x must be ≥ 0")

                with self.assertRaises(SourceError) as raised:
                    ns["bad_default"]()
                self.assertEqual(raised.exception.diagnostic["code"], "INPUT_OUT_OF_RANGE")

                # Literal-only is intentionally not enforced on direct call.
                self.assertEqual(ns["literal_only"](99), {"code": 99.0})

                # Unbounded function skips sig.bind after initial inspection.
                self.assertEqual(ns["unbounded"](1.0), {"x": 1.0})
                with patch.object(inspect.Signature, "bind") as bind_mock:
                    self.assertEqual(ns["unbounded"](2.0), {"x": 2.0})
                    bind_mock.assert_not_called()

                # ACTIVE fast path bypasses guard completely.
                token = ACTIVE.set(("sentinel",))
                try:
                    self.assertEqual(calc_first(-99.0), {"thickness": -99.0})
                finally:
                    ACTIVE.reset(token)

        # Direct-call guard survives python -O.
        script = textwrap.dedent(
            '''
            from typing import Annotated
            from cso_python import bounds, calculation, section
            from cso_python.source import SourceError

            @calculation(id="opt", title="Opt")
            @section(title="Opt")
            def f(x: Annotated[float, bounds(gt=0)]):
                return {"x": 1.0 / x}

            try:
                f(0.0)
            except SourceError as err:
                print(err.diagnostic["code"])
            else:
                raise SystemExit("expected SourceError")
            '''
        )
        proc = subprocess.run(
            [sys.executable, "-I", "-O", "-c", script],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertEqual(proc.stdout.strip(), "INPUT_OUT_OF_RANGE")

    def test_bindings_stubs_fingerprint_and_mypy(self) -> None:
        source = self.write(
            "bounded.cso.py",
            '''
            from typing import Annotated
            from cso_python import CalculationResults, bounds, calculation, section, symbol

            @calculation(id="bounded", title="Bounded")
            @section(id="bounded", title="Bounded", root=True)
            def calculate(
                count: Annotated[
                    int,
                    symbol(glyph="n_{in}", description="Count", unit=""),
                    bounds(ge=1, le=10, reason="small"),
                ] = 2,
                ratio: Annotated[
                    float,
                    symbol(glyph="r_{in}", description="Ratio", unit=""),
                    bounds(gt=0, lt=1),
                ] = 0.5,
            ) -> CalculationResults:
                total: Annotated[float, symbol(glyph="t_{out}", description="Total", unit="")] = count * ratio
                return {"total": total}
            ''',
        )
        self.assertTrue(generate(self.root)["ok"])
        stub = (self.root / "_cso_bindings/bounded.pyi").read_text(encoding="utf-8")
        self.assertIn("from typing import TypedDict\n", stub)
        self.assertNotIn("Literal", stub)
        self.assertIn("count: int = 2", stub)
        self.assertIn("ratio: float = 0.5", stub)

        fp1 = Definitions(Capture(source)).get(source, "calculate").fingerprint
        text = source.read_text(encoding="utf-8")
        source.write_text(text.replace('"small"', '"updated"'), encoding="utf-8")
        fp2 = Definitions(Capture(source)).get(source, "calculate").fingerprint
        self.assertNotEqual(fp1, fp2)

        source.write_text(text.replace("ge=1", "gt=1"), encoding="utf-8")
        fp3 = Definitions(Capture(source)).get(source, "calculate").fingerprint
        self.assertNotEqual(fp1, fp3)

        source.write_text(text.replace("le=10", "le=20"), encoding="utf-8")
        fp4 = Definitions(Capture(source)).get(source, "calculate").fingerprint
        self.assertNotEqual(fp1, fp4)

        if importlib.util.find_spec("mypy") is not None:
            self.write(
                "ok_consumer.py",
                """
                from typing import Annotated, TypeAlias
                from cso_python import BoundsSpec, bounds
                from _cso_bindings.bounded import calculate

                spec: BoundsSpec = bounds(gt=0, le=10, reason="ok")
                Positive: TypeAlias = Annotated[float, spec]
                calculate(count=2, ratio=0.5)
                """,
            )
            self.write(
                "bad_consumer.py",
                """
                from _cso_bindings.bounded import calculate
                calculate(count=2.5, ratio=0.5)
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

    def test_rejects_invalid_bounds_declarations(self) -> None:
        cases = [
            (
                "unimported_bounds_sig",
                '''
                from typing import Annotated
                from cso_python import calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0)]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "unimported_bounds_alias",
                '''
                from typing import Annotated, TypeAlias
                from cso_python import calculation, section, symbol
                Pos: TypeAlias = Annotated[float, bounds(gt=0)]
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Pos, symbol(glyph="a_{x}", description="A", unit="")]):
                    return {"a": a}
                ''',
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "empty_bounds",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds()]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "only_reason",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(reason="x")]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "gt_and_ge",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0, ge=0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "lt_and_le",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(lt=1, le=1)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "bounds_and_choices",
                '''
                from typing import Annotated, Literal
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Literal[1, 2], symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "bool_bound",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=True)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "nan_bound",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=float("nan"))]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "inf_bound",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(lt=float("inf"))]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "overflow_1e309",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(lt=1e309)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "neg_overflow_1e309",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=-1e309)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "unsafe_int_bound",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit=""), bounds(le=9007199254740992)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "json_native_huge_float_1e20",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(le=1e20)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "json_native_huge_float_2p53",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(le=9007199254740992.0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "float_zero_bound_on_int",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0.0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "float_frac_bound_on_int",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=1.5)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "lo_gt_hi",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=5, lt=2)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "lo_eq_hi",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(ge=5, le=5)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "empty_int_interval",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[int, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=1, lt=2)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "blank_reason",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0, reason="   ")]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "positional_arg",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "kwargs_expansion",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(**{"gt": 0})]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "unknown_keyword",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(min=0)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "expression_bound",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=1 + 1)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "duplicate_bounds_inline",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, bounds(gt=0), symbol(glyph="a_{x}", description="A", unit=""), bounds(lt=10)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "duplicate_bounds_rewrapped_alias",
                '''
                from typing import Annotated, TypeAlias
                from cso_python import bounds, calculation, section, symbol
                Pos: TypeAlias = Annotated[float, bounds(gt=0)]
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[Pos, symbol(glyph="a_{x}", description="A", unit=""), bounds(lt=10)]):
                    return {"a": a}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "duplicate_symbol_with_bounds",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0), symbol(glyph="b_{x}", description="B", unit="")]):
                    return {"a": a}
                ''',
                "AMBIGUOUS_METADATA",
            ),
            (
                "invalid_default",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0)] = 0.0):
                    return {"a": a}
                ''',
                "INVALID_DEFAULT_BOUNDS",
            ),
            (
                "body_assignment_bounds",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]):
                    b: Annotated[float, symbol(glyph="b_{x}", description="B", unit=""), bounds(gt=0)] = a
                    return {"b": b}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "body_assignment_invalid_bounds",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]):
                    b: Annotated[float, symbol(glyph="b_{x}", description="B", unit=""), bounds()] = a
                    return {"b": b}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "body_assignment_bounds_alias",
                '''
                from typing import Annotated, TypeAlias
                from cso_python import bounds, calculation, section, symbol
                Pos: TypeAlias = Annotated[float, bounds(gt=0)]
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]):
                    b: Pos = a
                    return {"b": b}
                ''',
                "INVALID_BOUNDS",
            ),
            (
                "return_annotation_bounds",
                '''
                from typing import Annotated
                from cso_python import bounds, calculation, section, symbol
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]) -> Annotated[float, bounds(gt=0)]:
                    return {"a": a}
                ''',
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "return_annotation_bounds_alias",
                '''
                from typing import Annotated, TypeAlias
                from cso_python import bounds, calculation, section, symbol
                Pos: TypeAlias = Annotated[float, bounds(gt=0)]
                @calculation(id="x", title="X")
                @section(id="x", title="X")
                def f(a: Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]) -> Pos:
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

    def test_rejects_external_function_bounded_parameter(self) -> None:
        self.write("adapter.py", "def helper(*, a):\n    return {'out': a}\n")
        for role, field_name in (("input", "inputs"), ("output", "outputs")):
            with self.subTest(role=role):
                if field_name == "inputs":
                    in_ann = 'Annotated[float, symbol(glyph="a_{x}", description="A", unit=""), bounds(gt=0)]'
                    out_ann = 'Annotated[float, symbol(glyph="o_{x}", description="Out", unit="")]'
                else:
                    in_ann = 'Annotated[float, symbol(glyph="a_{x}", description="A", unit="")]'
                    out_ann = 'Annotated[float, symbol(glyph="o_{x}", description="Out", unit=""), bounds(gt=0)]'
                ext = self.write(
                    f"ext_{role}.py",
                    f'''
                    from typing import Annotated
                    from cso_python import bounds, external_function, symbol

                    helper = external_function(
                        path="adapter.py",
                        function="helper",
                        description="Helper",
                        inputs={{"a": {in_ann}}},
                        outputs={{"out": {out_ann}}},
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
