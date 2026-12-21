"""Tests for explicit typing.Final constants across execution, bindings, describe, batch, artifact-plan, and lint."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from cso_python.artifact_plan import build_artifact_plan
from cso_python.bindings import generate as generate_bindings
from cso_python.describe import describe
from cso_python.execution import execute
from cso_python.linting import lint_target
from cso_python.source import identity


def _write(path: Path, content: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content.lstrip("\n"), encoding="utf-8", newline="\n")
    return path


def _run_cli(*args: str, stdin: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", *args],
        input=stdin,
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )


class FinalConstantsTest(unittest.TestCase):
    def test_module_and_body_final_constants_excluded_from_describe_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "constants.py",
                """
from typing import Annotated, Final
from cso_python import symbol

STEEL_E: Final[Annotated[
    float,
    symbol(glyph="E_{st}", description="Elastic modulus of steel", unit="N/mm^2"),
]] = 210000.0

UNUSED_NU: Final[Annotated[
    float,
    symbol(glyph="ν_{st}", description="Poisson ratio", unit=""),
]] = 0.3
""",
            )
            entry = _write(
                root / "bar.cso.py",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, bounds, calculation, section, symbol
from constants import STEEL_E, UNUSED_NU

LOCAL_DENSITY: Final[Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Steel density", unit="kg/m^3"),
]] = 7850.0

@calculation(id="bar-check", title="Steel bar axial stiffness")
@section(id="bar", title="Bar stiffness", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{bar}", description="Cross-sectional area", unit="mm^2"), bounds(gt=0)] = 1000.0,
    length: Annotated[float, symbol(glyph="L_{bar}", description="Bar length", unit="mm"), bounds(gt=0)] = 2000.0,
) -> CalculationResults:
    assert area * length > LOCAL_DENSITY * 0.0, "Positive volume required"
    stiffness: Annotated[float, symbol(glyph="k_{bar}", description="Axial stiffness", unit="N/mm")] = STEEL_E * area / length
    safety_factor: Final[Annotated[float, symbol(glyph="γ_{M0}", description="Partial safety factor", unit="")]] = 1.0
    design_stiffness: Annotated[float, symbol(glyph="k_{d}", description="Design stiffness", unit="N/mm")] = stiffness / safety_factor
    mass: Annotated[float, symbol(glyph="m_{bar}", description="Bar mass", unit="kg")] = area * length * LOCAL_DENSITY / 1e9
    return {"design_stiffness": design_stiffness, "mass": mass}
""",
            )
            described = describe(entry, "calculate", root=root)
            self.assertTrue(described["ok"], described)
            input_names = [item["name"] for item in described["definition"]["inputs"]]
            self.assertEqual(input_names, ["area", "length"])

            res = execute(entry, "calculate", {}, root=root)
            self.assertTrue(res["ok"], res)
            execution = res["execution"]
            root_inv = execution["invocations"][0]
            sym_by_name = {s["variableName"]: s for s in root_inv["symbols"]}
            self.assertIn("STEEL_E", sym_by_name)
            self.assertIn("LOCAL_DENSITY", sym_by_name)
            self.assertIn("safety_factor", sym_by_name)
            self.assertNotIn("UNUSED_NU", sym_by_name)
            self.assertEqual(sym_by_name["STEEL_E"]["kind"], "constant")
            self.assertEqual(sym_by_name["LOCAL_DENSITY"]["kind"], "constant")
            self.assertEqual(sym_by_name["safety_factor"]["kind"], "constant")
            # Cross-module constant appears before same-module constant in canonical leading order.
            const_names = [
                s["variableName"]
                for s in root_inv["symbols"]
                if s["kind"] == "constant"
            ]
            self.assertEqual(const_names[:2], ["STEEL_E", "LOCAL_DENSITY"])
            self.assertEqual(const_names[2], "safety_factor")
            # Check section ordering: leading inputs -> precondition text -> module constants -> formula -> body constant -> formulas.
            items = execution["cso"]["sections"][0]["items"]
            item_order = [
                (item["kind"], item["symbol"]["glyph"] if item["kind"] == "symbol" else item["id"])
                for item in items
            ]
            self.assertEqual(item_order[0], ("symbol", "A_{bar}"))
            self.assertEqual(item_order[1], ("symbol", "L_{bar}"))
            self.assertEqual(item_order[2][0], "text")
            self.assertEqual(item_order[3], ("symbol", "E_{st}"))
            self.assertEqual(item_order[4], ("symbol", "ρ_{st}"))
            self.assertEqual(item_order[5], ("symbol", "k_{bar}"))
            self.assertEqual(item_order[6], ("symbol", "γ_{M0}"))
            obs = {o["symbolId"]: o["value"] for o in execution["observations"]}
            self.assertAlmostEqual(obs[sym_by_name["design_stiffness"]["symbolId"]], 105000.0)
            self.assertAlmostEqual(obs[sym_by_name["mass"]["symbolId"]], 15.7)

    def test_lca_hoisting_across_children_barrel_reexport_and_batch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "shared" / "raw.py",
                """
from typing import Annotated, Final
from cso_python import symbol

STEEL_E: Final[Annotated[
    float,
    symbol(glyph="E_{st}", description="Elastic modulus", unit="N/mm^2"),
]] = 210000.0
""",
            )
            _write(
                root / "shared" / "constants.py",
                """
from .raw import STEEL_E
""",
            )
            _write(
                root / "child_a.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol
from shared.constants import STEEL_E as E_MOD

@calculation(id="child-a", title="Child A")
@section(id="child-a", title="Child A", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{a}", description="Area A", unit="mm^2"), bounds(gt=0)] = 100.0,
) -> CalculationResults:
    ea: Annotated[float, symbol(glyph="EA_{a}", description="Axial rigidity", unit="N")] = E_MOD * area
    return {"ea": ea}
""",
            )
            _write(
                root / "child_b.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol
from shared.constants import STEEL_E

@calculation(id="child-b", title="Child B")
@section(id="child-b", title="Child B", root=True)
def calculate(
    inertia: Annotated[float, symbol(glyph="I_{b}", description="Inertia B", unit="mm^4"), bounds(gt=0)] = 500.0,
) -> CalculationResults:
    ei: Annotated[float, symbol(glyph="EI_{b}", description="Flexural rigidity", unit="N*mm^2")] = STEEL_E * inertia
    return {"ei": ei}
""",
            )
            generate_bindings(root)
            parent = _write(
                root / "parent.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol
from _cso_bindings.child_a import calculate as run_a
from _cso_bindings.child_b import calculate as run_b

@calculation(id="parent", title="Parent")
@section(id="parent", title="Parent", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{p}", description="Area", unit="mm^2"), bounds(gt=0)] = 100.0,
    inertia: Annotated[float, symbol(glyph="I_{p}", description="Inertia", unit="mm^4"), bounds(gt=0)] = 500.0,
) -> CalculationResults:
    first = run_a(area=area)
    second = run_b(inertia=inertia)
    ratio: Annotated[float, symbol(glyph="r_{p}", description="Rigidity ratio", unit="mm^2")] = second["ei"] / first["ea"]
    return {"ratio": ratio}
""",
            )
            res = execute(parent, "calculate", {}, root=root)
            self.assertTrue(res["ok"], res)
            execution = res["execution"]
            by_id = {inv["id"]: inv for inv in execution["invocations"]}
            # Materialized ONCE on root invocation (LCA of child_a and child_b).
            root_consts = [s for s in by_id["root"]["symbols"] if s["kind"] == "constant"]
            self.assertEqual(len(root_consts), 1)
            hoisted_id = root_consts[0]["symbolId"]
            self.assertEqual(root_consts[0]["definitionLocation"]["moduleId"], "shared/raw.py")
            # Neither child defines its own copy; both bind to the hoisted symbol via constantBindings.
            for child_id, expected_local in (("root/first", "E_MOD"), ("root/second", "STEEL_E")):
                child = by_id[child_id]
                self.assertEqual([s for s in child["symbols"] if s["kind"] == "constant"], [])
                bindings = child.get("constantBindings", [])
                self.assertEqual(len(bindings), 1)
                self.assertEqual(bindings[0]["localName"], expected_local)
                self.assertEqual(bindings[0]["symbolId"], hoisted_id)
            # Glyph stays unmangled E_{st} on the hoisted symbol.
            root_syms = [
                item["symbol"]
                for item in execution["cso"]["sections"][0]["items"]
                if item["kind"] == "symbol"
            ]
            hoisted_sym = next(s for s in root_syms if s["id"] == hoisted_id)
            self.assertEqual(hoisted_sym["glyph"], "E_{st}")

            # Fast-packed execute-batch matches full execute observations.
            batch_stdin = json.dumps(
                {
                    "rows": [
                        {"row": 0, "inputs": {"area": 100.0, "inertia": 500.0}},
                        {"row": 1, "inputs": {"area": 200.0, "inertia": 800.0}},
                    ]
                }
            )
            proc = _run_cli(
                "execute-batch",
                str(parent),
                "--function",
                "calculate",
                "--project-root",
                str(root),
                "--delta-format",
                "packed",
                stdin=batch_stdin,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            frames = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
            kinds = [f["kind"] for f in frames]
            self.assertEqual(kinds, ["header", "base", "packed_delta", "done"])
            base_exec = frames[1]["response"]["execution"]
            obs_ids = [o["symbolId"] for o in base_exec["observations"]]
            ratio_idx = obs_ids.index(identity("symbol", "root", "ratio"))
            self.assertAlmostEqual(base_exec["observations"][ratio_idx]["value"], 5.0)
            packed_obs = frames[2]["delta"]["ov"]
            self.assertAlmostEqual(packed_obs[ratio_idx], 4.0)
            const_idx = obs_ids.index(hoisted_id)
            self.assertAlmostEqual(packed_obs[const_idx], 210000.0)

    def test_table_case_hoists_constant_above_grouped_invocations(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "constants.py",
                """
from typing import Annotated, Final
from cso_python import symbol

STEEL_E: Final[Annotated[
    float,
    symbol(glyph="E_{st}", description="Elastic modulus", unit="N/mm^2"),
]] = 210000.0
""",
            )
            _write(
                root / "member.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol
from constants import STEEL_E

@calculation(id="member", title="Member")
@section(id="member", title="Member", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{m}", description="Area", unit="mm^2"), bounds(gt=0)] = 100.0,
) -> CalculationResults:
    ea: Annotated[float, symbol(glyph="EA_{m}", description="Axial rigidity", unit="N")] = STEEL_E * area
    return {"ea": ea}
""",
            )
            generate_bindings(root)
            report = _write(
                root / "report.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.member import calculate as run_member

@calculation(id="cases", title="Cases")
@section(id="cases", title="Cases", root=True)
def calculate(
    a1: Annotated[float, symbol(glyph="A_{1}", description="Area 1", unit="mm^2")] = 100.0,
    a2: Annotated[float, symbol(glyph="A_{2}", description="Area 2", unit="mm^2")] = 200.0,
) -> CalculationResults:
    method(id="member-method", calculation=run_member, title="Member rigidity")
    c1 = run_member(area=a1)
    c2 = run_member(area=a2)
    table(
        id="rigidity-table",
        method="member-method",
        title="Comparison",
        cases={"Case 1": c1, "Case 2": c2},
        outputs=("ea",),
    )
    total: Annotated[float, symbol(glyph="EA_{tot}", description="Combined rigidity", unit="N")] = c1["ea"] + c2["ea"]
    return {"total": total}
""",
            )
            res = execute(report, "calculate", {}, root=root)
            self.assertTrue(res["ok"], res)
            execution = res["execution"]
            root_inv = next(inv for inv in execution["invocations"] if inv["id"] == "root")
            root_consts = [s for s in root_inv["symbols"] if s["kind"] == "constant"]
            self.assertEqual(len(root_consts), 1)
            self.assertEqual(root_consts[0]["variableName"], "STEEL_E")

    def test_direct_constant_return_and_type_alias_final(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "types.py",
                """
from typing import Annotated, TypeAlias
from cso_python import symbol

Factor: TypeAlias = Annotated[float, symbol(glyph="γ_{f}", description="Fixed factor", unit="")]
""",
            )
            entry = _write(
                root / "direct.cso.py",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol
from types import Factor

STEEL_DENSITY: Final[Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Steel density", unit="kg/m^3"),
]] = 7850.0

@calculation(id="direct", title="Direct constant return")
@section(id="direct", title="Constants", root=True)
def calculate() -> CalculationResults:
    factor: Final[Factor] = 1.25
    scaled: Annotated[float, symbol(glyph="ρ_{eff}", description="Scaled density", unit="kg/m^3")] = STEEL_DENSITY * factor
    return {"density": STEEL_DENSITY, "factor": factor, "scaled": scaled}
""",
            )
            res = execute(entry, "calculate", {}, root=root)
            self.assertTrue(res["ok"], res)
            outputs = {
                o["name"]: o["value"] for o in res["execution"]["authoring"]["outputs"]
            }
            self.assertEqual(outputs["density"], 7850.0)
            self.assertEqual(outputs["factor"], 1.25)
            self.assertEqual(outputs["scaled"], 7850.0 * 1.25)

    def test_artifact_plan_supports_final_constants_without_exposing_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "constants.py",
                """
from typing import Annotated, Final
from cso_python import symbol

STEEL_DENSITY: Final[Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Steel density", unit="kg/m^3"),
]] = 7850.0
""",
            )
            entry = _write(
                root / "plate.cso.py",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, bounds, calculation, section, symbol
from constants import STEEL_DENSITY

@calculation(id="plate", title="Plate mass")
@section(id="plate", title="Plate mass", root=True)
def calculate(
    volume: Annotated[float, symbol(glyph="V_{pl}", description="Plate volume", unit="m^3"), bounds(gt=0)] = 0.05,
) -> CalculationResults:
    allowance: Final[Annotated[float, symbol(glyph="k_{all}", description="Allowance factor", unit="")]] = 1.05
    mass: Annotated[float, symbol(glyph="m_{pl}", description="Plate mass", unit="kg")] = volume * STEEL_DENSITY * allowance
    return {"mass": mass}
""",
            )
            plan = build_artifact_plan(entry, "calculate")
            self.assertEqual([inp["name"] for inp in plan["inputs"]], ["volume"])
            item_names = [item["name"] for item in plan["items"] if item["kind"] == "formula"]
            self.assertEqual(item_names, ["STEEL_DENSITY", "allowance", "mass"])

    def test_rejects_invalid_final_declarations(self) -> None:
        cases = [
            (
                "final_on_parameter",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate(
    x: Final[Annotated[float, symbol(glyph="x_{1}", description="X", unit="")]] = 1.0,
) -> CalculationResults:
    return {"x": x}
""",
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "final_without_import",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    k: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit="")]] = 1.0
    return {"k": k}
""",
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "non_literal_module_final",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

K: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit="")]] = 2.0 * 3.0

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    return {"k": K}
""",
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "non_literal_body_final",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x_{1}", description="X", unit="")] = 2.0,
) -> CalculationResults:
    k: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit="")]] = x + 1.0
    return {"k": k}
""",
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "constant_type_mismatch_int_gets_float",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

COUNT: Final[Annotated[int, symbol(glyph="n_{c}", description="Count", unit="")]] = 1.5

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    return {"count": COUNT}
""",
                "CONSTANT_TYPE_MISMATCH",
            ),
            (
                "final_with_bounds",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, bounds, calculation, section, symbol

K: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit=""), bounds(gt=0)]] = 1.0

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    return {"k": K}
""",
                "INVALID_BOUNDS",
            ),
            (
                "final_with_conditional",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    k: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit="", conditional="table")]] = 1.0
    return {"k": k}
""",
                "INVALID_METADATA",
            ),
            (
                "final_after_def",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    y: Annotated[float, symbol(glyph="y_{1}", description="Y", unit="")] = 2.0
    return {"y": y}

K: Final[Annotated[float, symbol(glyph="k_{1}", description="K", unit="")]] = 1.0
""",
                "UNSUPPORTED_SYNTAX",
            ),
            (
                "parameter_shadows_constant",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

STEEL_E: Final[Annotated[float, symbol(glyph="E_{st}", description="E", unit="N/mm^2")]] = 210000.0

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate(
    STEEL_E: Annotated[float, symbol(glyph="E_{2}", description="E", unit="N/mm^2")] = 210000.0,
) -> CalculationResults:
    return {"e": STEEL_E}
""",
                "UNSUPPORTED_SIGNATURE",
            ),
            (
                "body_shadows_constant",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

STEEL_E: Final[Annotated[float, symbol(glyph="E_{st}", description="E", unit="N/mm^2")]] = 210000.0

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate() -> CalculationResults:
    STEEL_E: Annotated[float, symbol(glyph="E_{2}", description="E", unit="N/mm^2")] = 100.0
    return {"e": STEEL_E}
""",
                "DUPLICATE_IDENTITY",
            ),
            (
                "duplicate_glyph_with_constant",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, calculation, section, symbol

STEEL_E: Final[Annotated[float, symbol(glyph="E_{st}", description="E", unit="N/mm^2")]] = 210000.0

@calculation(id="bad", title="Bad")
@section(id="bad", title="Bad", root=True)
def calculate(
    other: Annotated[float, symbol(glyph="E_{st}", description="Other", unit="N/mm^2")] = 100.0,
) -> CalculationResults:
    total: Annotated[float, symbol(glyph="E_{tot}", description="Sum", unit="N/mm^2")] = STEEL_E + other
    return {"total": total}
""",
                "DUPLICATE_GLYPH",
            ),
        ]
        for label, source_code, expected_code in cases:
            with self.subTest(label=label):
                with tempfile.TemporaryDirectory() as tmp:
                    path = _write(Path(tmp) / "bad.cso.py", source_code)
                    res = execute(path, "calculate", {}, root=Path(tmp))
                    self.assertFalse(res["ok"], f"{label} unexpectedly succeeded")
                    codes = [d["code"] for d in res["diagnostics"]]
                    self.assertIn(expected_code, codes, f"{label}: got {res['diagnostics']}")

    def test_lint_flags_unmarked_body_literal_and_leaked_constant_input(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "shared" / "constants.py",
                """
from typing import Annotated, Final
from cso_python import symbol

STEEL_DENSITY: Final[Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Steel density", unit="kg/m^3"),
]] = 7850.0
""",
            )
            bad = _write(
                root / "leaked.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol

@calculation(id="leaked", title="Leaked constant")
@section(id="leaked", title="Leaked constant", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{sec}", description="Area", unit="mm^2"), bounds(gt=0)] = 1000.0,
    density: Annotated[float, symbol(glyph=r"\\rho_{st}", description="Density", unit="kg/m^3"), bounds(gt=0)] = 7850.0,
) -> CalculationResults:
    factor: Annotated[float, symbol(glyph="k_{f}", description="Fixed factor", unit="")] = 1.0
    mass: Annotated[float, symbol(glyph="m_{sec}", description="Mass", unit="kg/m")] = area * density * factor / 1e6
    return {"mass": mass}
""",
            )
            result = lint_target(bad, project_root=root)
            codes = {f["code"] for f in result["findings"]}
            self.assertIn("UNMARKED_CONSTANT_LITERAL", codes)
            self.assertIn("CONSTANT_EXPOSED_AS_INPUT", codes)

            clean = _write(
                root / "clean.cso.py",
                """
from typing import Annotated, Final
from cso_python import CalculationResults, bounds, calculation, section, symbol
from shared.constants import STEEL_DENSITY

@calculation(id="clean", title="Clean constant")
@section(id="clean", title="Clean constant", root=True)
def calculate(
    area: Annotated[float, symbol(glyph="A_{sec}", description="Area", unit="mm^2"), bounds(gt=0)] = 1000.0,
) -> CalculationResults:
    factor: Final[Annotated[float, symbol(glyph="k_{f}", description="Fixed factor", unit="")]] = 1.0
    mass: Annotated[float, symbol(glyph="m_{sec}", description="Mass", unit="kg/m")] = area * STEEL_DENSITY * factor / 1e6
    return {"mass": mass}
""",
            )
            clean_result = lint_target(clean, project_root=root)
            self.assertEqual(clean_result["findings"], [])


if __name__ == "__main__":
    unittest.main()
