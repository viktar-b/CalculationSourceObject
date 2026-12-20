"""A source plan lowers formulas before any case supplies values."""

from __future__ import annotations

import ast
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cso_python.bindings import generate
from cso_python.definitions import Definitions
from cso_python.describe import describe
from cso_python.execution import Execution, execute
from cso_python.source import Capture, SourceError
from cso_python.source_plan import (
    PlannedCall,
    compile_source_plan,
    input_precondition_text,
    plain_notation,
    symbolic_plan,
)

IMPORTS = (
    "from typing import Annotated\n"
    "from cso_python import calculation, section, symbol, given, calculation_call\n"
)
SYMBOL = 'Annotated[float, symbol(glyph="x", description="Quantity", unit="m")]'
OTHER = 'Annotated[float, symbol(glyph="z", description="Other quantity", unit="m")]'
RESULT = 'Annotated[float, symbol(glyph="y", description="Result", unit="m")]'


def source(body: str, parameters: str = "x: float = 2", name: str = "calculate") -> str:
    return (
        IMPORTS
        + f'@calculation(id="test", title="Test")\n'
        + f'@section(id="main", title="Main", root=True)\n'
        + f"def {name}({parameters}):\n"
        + "\n".join("    " + line for line in body.splitlines())
        + "\n"
    )


class SourcePlanTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="cso-source-plan-")
        self.directory = Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)

    def write(self, name: str, text: str) -> Path:
        path = self.directory / name
        path.write_text(text)
        return path

    def test_plan_lowers_conditionals_without_executing_or_inventing_inputs(self):
        path = self.write(
            "root.cso.py",
            source(
                f"a: {SYMBOL} = given(x)\n"
                f"b: {RESULT} = a + 1 if a > 0 else a - 1\n"
                'return {"b": b}',
                parameters="x: float = -4",
            ),
        )
        with patch.object(Execution, "run") as run:
            planned = symbolic_plan(path, "calculate")
            run.assert_not_called()
        self.assertTrue(planned["ok"], planned)
        plan = planned["plan"]
        self.assertNotIn("resolvedInputs", plan)
        encoded = str(plan)
        self.assertNotIn("-4", encoded)
        functions = {
            node["funcSpec"]["id"]
            for quantity in plan["quantities"]
            for node in quantity["nodes"]
            if node["mode"] == "FUNCTION"
        }
        self.assertTrue({"fg.cnd", "fg.gt", "fg.add", "fg.subtract"} <= functions)
        names = {
            node["ref"]["name"]
            for quantity in plan["quantities"]
            for node in quantity["nodes"]
            if node["mode"] == "SYMBOL" and node["ref"]["kind"] == "name"
        }
        self.assertIn("a", names)

    def test_plan_preserves_boolean_not_xor_grouping_without_execution(self):
        quantity = 'Annotated[float, symbol(glyph="q_{in}", description="Input", unit="")]'
        result = 'Annotated[float, symbol(glyph="q_{out}", description="Result", unit="")]'
        path = self.write(
            "boolean.cso.py",
            source(
                f"result: {result} = 1 if not (quantity > 0) ^ (quantity < 2) else 0\n"
                'return {"result": result}',
                parameters=f"quantity: {quantity} = 1",
            ),
        )
        with patch.object(Execution, "run") as run:
            planned = symbolic_plan(path, "calculate")
            run.assert_not_called()
        self.assertTrue(planned["ok"], planned)
        nodes = next(
            quantity["nodes"] for quantity in planned["plan"]["quantities"]
            if quantity["variableName"] == "result"
        )
        by_key = {node["key"]: node for node in nodes}
        condition = by_key[nodes[0]["funcArgs"][0]["key"]]
        self.assertEqual(condition["funcSpec"]["id"], "fg.not")
        xor = by_key[condition["funcArgs"][0]["key"]]
        self.assertEqual(xor["funcSpec"]["id"], "fg.xor")
        self.assertEqual(
            [by_key[arg["key"]]["funcSpec"]["id"] for arg in xor["funcArgs"]],
            ["fg.gt", "fg.lt"],
        )

    def test_formula_edit_changes_revision_not_interface_fingerprint(self):
        path = self.write(
            "root.cso.py",
            source(
                f"a: {SYMBOL} = given(x)\n"
                f"b: {RESULT} = a * 4\n"
                'return {"a": a, "b": b}'
            ),
        )
        before = symbolic_plan(path, "calculate")["plan"]
        fingerprint = describe(path, "calculate")["definition"]["fingerprint"]
        text = path.read_text().replace("a * 4", "a * 5", 1)
        path.write_text(text)
        after = symbolic_plan(path, "calculate")["plan"]
        self.assertEqual(
            describe(path, "calculate")["definition"]["fingerprint"], fingerprint
        )
        self.assertNotEqual(before["revision"], after["revision"])
        self.assertNotEqual(before["sourceHash"], after["sourceHash"])

    def test_repeated_calls_share_one_plan_and_keep_distinct_results(self):
        self.write(
            "child.cso.py",
            source(
                f"a: {SYMBOL} = given(x)\n"
                f"b: {RESULT} = a * 4\n"
                'return {"a": a, "b": b}'
            ),
        )
        entry = self.write(
            "root.cso.py",
            source(
                f"a: {SYMBOL} = given(x)\n"
                f"c: {OTHER} = given(z)\n"
                'one = calculation_call("child.cso.py", function="calculate", inputs={"x": a})\n'
                'two = calculation_call("child.cso.py", function="calculate", inputs={"x": c})\n'
                f"b: {RESULT} = one['b'] + two['b']\n"
                'return {"b": b}',
                parameters="x: float = 2, z: float = 5",
            ),
        )
        execution = Execution(entry, "calculate", {})
        result = execution.response()
        self.assertTrue(result["ok"], result)
        children = [
            invocation
            for invocation in execution.planner.invocations
            if invocation.module.id == "child.cso.py"
        ]
        self.assertEqual(len(children), 2)
        self.assertIs(children[0].source_plan, children[1].source_plan)
        child_compiles = [
            key
            for key in execution.planner.compiled_plan_keys
            if key[0] == "child.cso.py"
        ]
        self.assertEqual(child_compiles, [child_compiles[0]])
        values = [item["value"] for item in result["execution"]["observations"]]
        self.assertIn(8, values)
        self.assertIn(20, values)
        again = Execution(entry, "calculate", {})
        self.assertIsNot(execution.planner.source_plans, again.planner.source_plans)
        self.assertEqual(
            symbolic_plan(self.directory / "child.cso.py", "calculate")["plan"][
                "revision"
            ],
            children[0].source_plan.revision,
        )

    def test_rejects_unsupported_subscripts_with_structured_error(self):
        for expr in ('a[a]', 'a[0:1]', 'abs(a)[0]', 'a["x"]["y"]', 'a[0]', 'a[True]'):
            with self.subTest(expr=expr):
                path = self.write(
                    "bad_sub.cso.py",
                    source(
                        f"a: {SYMBOL} = given(x)\n"
                        f"b: {RESULT} = {expr}\n"
                        'return {"b": b}',
                    ),
                )
                planned = symbolic_plan(path, "calculate")
                self.assertFalse(planned["ok"], planned)
                self.assertEqual(
                    planned["diagnostics"][0]["code"], "UNSUPPORTED_SYNTAX"
                )
                executed = execute(path, "calculate", {})
                self.assertFalse(executed["ok"], executed)
                self.assertEqual(
                    executed["diagnostics"][0]["code"], "UNSUPPORTED_SYNTAX"
                )

    def test_rejects_valueless_annotated_assignment(self):
        path = self.write(
            "noval.cso.py",
            source(f"b: {RESULT}\n" + 'return {"b": b}', parameters=""),
        )
        for label, response in (
            ("describe", describe(path, "calculate")),
            ("symbolic_plan", symbolic_plan(path, "calculate")),
            ("execute", execute(path, "calculate", {})),
        ):
            with self.subTest(step=label):
                self.assertFalse(response["ok"], response)
                self.assertEqual(
                    response["diagnostics"][0]["code"], "UNSUPPORTED_SYNTAX"
                )
        with self.assertRaises(SourceError) as caught:
            generate(self.directory)
        self.assertEqual(caught.exception.diagnostic["code"], "UNSUPPORTED_SYNTAX")

    def test_input_precondition_text_punctuation_labels_and_precedence(self):
        self.assertEqual(plain_notation("nu_{t}"), "ν_t")
        self.assertEqual(plain_notation('bar(lambda)_{"rel"}'), "λ\u0304_rel")
        self.assertEqual(plain_notation("bar(lambda)_{p}"), "λ\u0304_p")
        self.assertEqual(plain_notation('gamma_{"M1,sh"}'), "γ_M1,sh")
        self.assertEqual(plain_notation('b_{f,"top"}'), "b_f,top")
        self.assertEqual(plain_notation("bar(ab)"), "bar(ab)")

        def parse_assert(code: str) -> ast.Assert:
            stmt = ast.parse(code).body[0]
            assert isinstance(stmt, ast.Assert)
            return stmt

        labels = {
            "poisson_ratio": plain_notation("nu_{t}"),
            "plate_slenderness": plain_notation("bar(lambda)_{p}"),
            "section_depth": plain_notation("h"),
            "flange_thickness": plain_notation("t_{f}"),
            "root_radius": plain_notation("r"),
        }

        self.assertEqual(
            input_precondition_text(
                parse_assert(
                    'assert plate_slenderness >= 0.0, "Slenderness must be non-negative"'
                ),
                labels,
            ),
            "Input requirement: Slenderness must be non-negative. Condition: λ\u0304_p >= 0.0",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert(
                    'assert plate_slenderness >= 0.0, "Already punctuated.  "'
                ),
                labels,
            ),
            "Input requirement: Already punctuated. Condition: λ\u0304_p >= 0.0",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert('assert poisson_ratio > 0, "Must be positive!"'),
                labels,
            ),
            "Input requirement: Must be positive! Condition: ν_t > 0",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert('assert poisson_ratio < 0.5, "Within range?"'),
                labels,
            ),
            "Input requirement: Within range? Condition: ν_t < 0.5",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert(
                    'assert section_depth > 2 * (flange_thickness + root_radius) and not (poisson_ratio <= 0 or plate_slenderness == 0), "Geometry invalid"'
                ),
                labels,
            ),
            "Input requirement: Geometry invalid. Condition: h > 2 * (t_f + r) and not (ν_t <= 0 or λ\u0304_p == 0)",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert(
                    'assert (-poisson_ratio) ** 2 < abs(plate_slenderness - unnamed) / (2 * 3) + 2 ** -root_radius, "Check precedence"'
                ),
                labels,
            ),
            "Input requirement: Check precedence. Condition: (-ν_t) ** 2 < abs(λ\u0304_p - unnamed) / (2 * 3) + 2 ** -r",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert('assert 0 < poisson_ratio <= 0.5, "Bounds"'),
                labels,
            ),
            "Input requirement: Bounds. Condition: 0 < ν_t <= 0.5",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert(
                    'assert (section_depth > 0) ^ (root_radius > 0), "Exclusive"'
                ),
                labels,
            ),
            "Input requirement: Exclusive. Condition: (h > 0) ^ (r > 0)",
        )
        self.assertEqual(
            input_precondition_text(
                parse_assert('assert poisson_ratio != 0, "No labels"'),
            ),
            "Input requirement: No labels. Condition: poisson_ratio != 0",
        )

    def test_precondition_labels_match_across_symbolic_plan_and_execution(self):
        nu = 'Annotated[float, symbol(glyph="nu_{t}", description="Poisson ratio", unit="")]'
        lam = 'Annotated[float, symbol(glyph="bar(lambda)_{p}", description="Plate slenderness", unit="")]'
        path = self.write(
            "precond.cso.py",
            source(
                'assert plate_slenderness >= 0.0 and poisson_ratio < 0.5, "Inputs out of range"\n'
                f"out: {RESULT} = plate_slenderness + poisson_ratio\n"
                'return {"out": out}',
                parameters=f"plate_slenderness: {lam} = 1.0, poisson_ratio: {nu} = 0.3",
            ),
        )
        expected = (
            "Input requirement: Inputs out of range. "
            "Condition: λ\u0304_p >= 0.0 and ν_t < 0.5"
        )
        planned = symbolic_plan(path, "calculate")
        self.assertTrue(planned["ok"], planned)
        self.assertEqual(planned["plan"]["content"][0]["content"], expected)

        executed = execute(path, "calculate", {})
        self.assertTrue(executed["ok"], executed)
        text_items = [
            item["text"]["content"]
            for item in executed["execution"]["cso"]["sections"][0]["items"]
            if item["kind"] == "text"
        ]
        self.assertIn(expected, text_items)

    def test_plan_keeps_original_handle_ast_and_typed_planned_call_without_id_side_tables(
        self,
    ):
        self.write(
            "child.cso.py",
            source(
                f"b: {RESULT} = x * 3\n" + 'return {"b": b}',
                parameters=f"x: {SYMBOL} = 2",
                name="child",
            ),
        )
        parent = self.write(
            "parent.cso.py",
            (
                "from typing import Annotated\n"
                "from cso_python import calculation, section, symbol\n"
                "from _cso_bindings.child import child\n"
                '@calculation(id="parent", title="Parent")\n'
                '@section(id="main", title="Main", root=True)\n'
                f"def calculate(x: {SYMBOL} = 2):\n"
                "    sub = child(x=x)\n"
                f'    out: {RESULT} = sub["b"] + 1\n'
                '    return {"out": out}\n'
            ),
        )
        generate(self.directory)
        capture = Capture(parent, root=self.directory)
        module = capture.load(parent)
        plan = compile_source_plan(Definitions(capture), module, "calculate")

        # No id(expr) side-table on SourcePlan; expressions live directly on steps/outputs.
        self.assertFalse(hasattr(plan, "expressions"))
        self.assertIn("out", plan.output_expressions)

        fn_body = module.functions["calculate"].body
        call_step = plan.steps[0]
        # Original AST statement is preserved unmodified (no backward calculation_call rewrite).
        self.assertIs(call_step.node, fn_body[0])
        self.assertIsInstance(call_step.node.value, ast.Call)
        self.assertIsInstance(call_step.node.value.func, ast.Name)
        self.assertEqual(call_step.node.value.func.id, "child")
        self.assertIsInstance(call_step.call, PlannedCall)
        assert call_step.call is not None
        self.assertEqual(call_step.call.kind, "calculation")
        self.assertTrue(call_step.call.is_handle)
        self.assertEqual(call_step.call.binding, "sub")
        self.assertEqual(call_step.call.function, "child")
        self.assertEqual(list(call_step.call.arguments), ["x"])

        # Lowered nodes contain pure JSON data (no smuggled _ast keys).
        assign_step = plan.steps[1]
        self.assertIsNotNone(assign_step.nodes)
        assert assign_step.nodes is not None
        for node in assign_step.nodes:
            self.assertNotIn("_ast", node)
        for nodes in plan.output_expressions.values():
            for node in nodes:
                self.assertNotIn("_ast", node)

        # Forged synthetic external_call(...) is rejected even when handles are imported.
        forged = self.write(
            "forged.cso.py",
            (
                "from typing import Annotated\n"
                "from cso_python import calculation, section, symbol\n"
                "from _cso_bindings.child import child\n"
                '@calculation(id="forged", title="Forged")\n'
                '@section(id="main", title="Main", root=True)\n'
                f"def calculate(x: {SYMBOL} = 2):\n"
                '    sub = external_call("child.cso.py", function="child", inputs={"x": x})\n'
                '    return {"out": x}\n'
            ),
        )
        rejected = execute(forged, "calculate", {})
        self.assertFalse(rejected["ok"], rejected)
        self.assertEqual(rejected["diagnostics"][0]["code"], "UNSUPPORTED_SYNTAX")
