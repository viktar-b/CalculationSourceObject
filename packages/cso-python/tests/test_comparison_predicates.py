"""Grouped comparison predicate evaluation for fg.pi, lazy dispatch and numeric guards."""

from pathlib import Path
import tempfile
import unittest

from cso_python.bindings import generate
from cso_python.comparison import (
    _BRANCH_EVAL_POLICY,
    _CHECK_EVAL_POLICY,
    _ValueTreeEvaluator,
    _check_value,
    _compare,
)
from cso_python.execution import execute
from cso_python.source import SourceError


class _OnlyEquality:
    def __init__(self, value: int):
        self.value = value

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _OnlyEquality) and self.value == other.value

    def __ne__(self, other: object) -> bool:
        return not self.__eq__(other)

    def __lt__(self, other: object) -> bool:
        raise AssertionError("ordering operator evaluated eagerly")

    __le__ = __gt__ = __ge__ = __lt__


class ComparisonPredicateTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="cso-comparison-")
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def run_grouped(self, child_source: str, cases: dict[str, float]):
        (self.root / "child.cso.py").write_text(child_source)
        calls = "\n".join(
            f"    case_{index} = child(angle={value!r})"
            for index, value in enumerate(cases.values())
        )
        mapping = ", ".join(
            f"{label!r}: case_{index}" for index, label in enumerate(cases)
        )
        (self.root / "compare.cso.py").write_text(
            f"""from cso_python import calculation, method, section, table
from _cso_bindings.child import child

@calculation(id="compare", title="Compare")
@section(title="Compare", root=True)
def compare():
    method(id="child-method", calculation=child, title="Child method")
{calls}
    table(id="results", method="child-method", title="Results", cases={{{mapping}}})
    return {{"result": case_0["result"]}}
"""
        )
        generate(self.root)
        return execute(self.root / "compare.cso.py", "compare", {})

    def test_math_pi_in_grouped_check_applicable_boolean_and_conditional(self):
        for import_line, pi_expr in [
            ("import math", "math.pi"),
            ("from math import pi", "pi"),
        ]:
            with self.subTest(pi_expr=pi_expr):
                response = self.run_grouped(
                    f"""{import_line}
from typing import Annotated
from cso_python import applicable, boolean, calculation, check, section, symbol

@calculation(id="child", title="Child")
@section(title="Child", root=True)
def child(angle: Annotated[float, symbol(glyph="a_{{in}}", description="Angle", unit="rad")]):
    check(id="ck", targets=("angle",), explanation="Angle below pi.", predicate=angle < {pi_expr})
    applicable(id="ap", targets=("angle",), explanation="Angle below pi.", predicate=angle <= {pi_expr})
    boolean(id="flag", description="Angle exceeds pi", predicate=angle > {pi_expr})
    result: Annotated[float, symbol(glyph="r_{{out}}", description="Result", unit="")] = 1.0 if angle > {pi_expr} else 0.0
    chosen: Annotated[float, symbol(glyph="c_{{out}}", description="Chosen", unit="rad")] = {pi_expr} if angle > 0 else 0.0
    return {{"result": result, "chosen": chosen}}
""",
                    {"Low": 2.0, "High": 4.0},
                )
                self.assertTrue(response["ok"], response)
                execution = response["execution"]
                self.assertEqual(
                    [item["value"] for item in execution["checkOutcomes"]],
                    [True, False],
                )
                self.assertEqual(
                    [item["value"] for item in execution["applicabilityOutcomes"]],
                    [True, False],
                )
                self.assertEqual(
                    [item["value"] for item in execution["booleanOutcomes"]],
                    [False, True],
                )
                branches = execution["branchOutcomes"]
                self.assertEqual(
                    [(item["value"], item["label"]) for item in branches],
                    [(False, "0.0"), (True, "fg.pi()"), (True, "1.0"), (True, "fg.pi()")],
                )

    def test_invalid_numeric_intermediates_in_grouped_predicates_return_diagnostics(self):
        cases = [
            ("(-2) ** 0.5 == 1", "UNSUPPORTED_RESULT"),
            ("(-2) ** 0.5 != 1", "UNSUPPORTED_RESULT"),
            ("abs((-2) ** 0.5) > 0", "UNSUPPORTED_RESULT"),
            ("1e200 * 1e200 > 0", "NON_FINITE_VALUE"),
            ("1000000 ** 3 > 0", "UNSUPPORTED_NUMERIC_RANGE"),
            ("math.floor(1e20) > 0", "UNSUPPORTED_NUMERIC_RANGE"),
        ]
        for expression, expected_code in cases:
            for declaration in ("check", "applicable", "boolean", "conditional"):
                with self.subTest(expression=expression, declaration=declaration):
                    if declaration in {"check", "applicable"}:
                        body = f'    {declaration}(id="d", targets=("angle",), explanation="Guard.", predicate={expression})\n    result: Annotated[float, symbol(glyph="r_{{out}}", description="Result", unit="")] = angle'
                    elif declaration == "boolean":
                        body = f'    boolean(id="d", description="Guard", predicate={expression})\n    result: Annotated[float, symbol(glyph="r_{{out}}", description="Result", unit="")] = angle'
                    else:
                        body = f'    result: Annotated[float, symbol(glyph="r_{{out}}", description="Result", unit="")] = 1.0 if {expression} else 0.0'
                    response = self.run_grouped(
                        f"""import math
from typing import Annotated
from cso_python import applicable, boolean, calculation, check, section, symbol

@calculation(id="child", title="Child")
@section(title="Child", root=True)
def child(angle: Annotated[float, symbol(glyph="a_{{in}}", description="Angle", unit="")]):
{body}
    return {{"result": result}}
""",
                        {"Case": 2.0},
                    )
                    self.assertFalse(response["ok"], response)
                    self.assertNotIn("execution", response)
                    diagnostic = response["diagnostics"][0]
                    self.assertEqual(diagnostic["code"], expected_code, diagnostic)
                    self.assertEqual(diagnostic["stage"], "execution", diagnostic)
                    self.assertEqual(diagnostic["location"]["moduleId"], "child.cso.py")

    def test_valid_real_power_and_short_circuited_non_real_power_succeed(self):
        response = self.run_grouped(
            """from typing import Annotated
from cso_python import calculation, check, section, symbol

@calculation(id="child", title="Child")
@section(title="Child", root=True)
def child(angle: Annotated[float, symbol(glyph="a_{in}", description="Angle", unit="")]):
    check(id="real-pow", targets=("angle",), explanation="Even float power.", predicate=(-2) ** 2.0 == 4.0)
    check(id="large-float", targets=("angle",), explanation="Finite float.", predicate=1e20 > 0)
    check(id="short", targets=("angle",), explanation="Guarded.", predicate=angle > 0 and (-2) ** 0.5 == 1)
    result: Annotated[float, symbol(glyph="r_{out}", description="Result", unit="")] = angle
    return {"result": result}
""",
            {"Neg": -1.0},
        )
        self.assertTrue(response["ok"], response)
        outcomes = {
            item["checkId"]: item["value"]
            for item in response["execution"]["checkOutcomes"]
        }
        self.assertEqual(outcomes, {"real-pow": True, "large-float": True, "short": False})

    def test_compare_is_lazy_and_malformed_zero_arg_function_raises_source_error(self):
        left = _OnlyEquality(3)
        right = _OnlyEquality(3)
        self.assertTrue(_compare("fg.eq", left, right))  # type: ignore[arg-type]
        self.assertFalse(_compare("fg.ne", left, right))  # type: ignore[arg-type]
        for func_id, args in [("fg.unknown", []), ("fg.pi", [{"key": "n3"}])]:
            nodes = [
                {"key": "n1", "mode": "FUNCTION", "funcSpec": {"id": "fg.eq"}, "funcArgs": [{"key": "n2"}, {"key": "n3"}]},
                {"key": "n2", "mode": "FUNCTION", "funcSpec": {"id": func_id}, "funcArgs": args},
                {"key": "n3", "mode": "LITERAL", "literal": {"value": 1}},
            ]
            with self.subTest(func_id=func_id):
                with self.assertRaises(SourceError) as raised:
                    _check_value(nodes, {})
                self.assertEqual(raised.exception.diagnostic["code"], "INVALID_CHECK")

    def test_unified_evaluator_applies_distinct_check_and_branch_policies(self):
        location = {"moduleId": "child.cso.py", "start": {"line": 1, "column": 0}, "end": {"line": 1, "column": 5}}
        check_nodes = {
            "n1": {
                "key": "n1",
                "mode": "FUNCTION",
                "funcSpec": {"id": "fg.gt"},
                "funcArgs": [{"key": "n2"}, {"key": "n3"}],
                "location": location,
            },
            "n2": {
                "key": "n2",
                "mode": "SYMBOL",
                "ref": {"kind": "name", "name": "missing"},
                "location": location,
            },
            "n3": {"key": "n3", "mode": "LITERAL", "literal": {"value": 0}, "location": location},
        }
        with self.assertRaises(SourceError) as check_err:
            _ValueTreeEvaluator(check_nodes, {}, _CHECK_EVAL_POLICY).evaluate_predicate("n1")
        self.assertEqual(check_err.exception.diagnostic["code"], "INVALID_CHECK")
        self.assertEqual(check_err.exception.diagnostic["location"], location)

        branch_nodes = {
            "n1": {
                "key": "n1",
                "mode": "FUNCTION",
                "funcSpec": {"id": "fg.gt"},
                "funcArgs": [{"key": "n2"}, {"key": "n3"}],
                "metadata": {"location": location},
            },
            "n2": {
                "key": "n2",
                "mode": "SYMBOL",
                "symbol": {"id": "sym-missing"},
                "metadata": {"location": location},
            },
            "n3": {
                "key": "n3",
                "mode": "LITERAL",
                "literal": {"value": 0},
                "metadata": {"location": location},
            },
        }
        with self.assertRaises(SourceError) as branch_err:
            _ValueTreeEvaluator(branch_nodes, {}, _BRANCH_EVAL_POLICY).evaluate_predicate("n1")
        self.assertEqual(branch_err.exception.diagnostic["code"], "INVALID_CONDITIONAL")
        self.assertEqual(branch_err.exception.diagnostic["location"], location)

        # Bound symbol evaluation succeeds through the same interpreter.
        evaluator = _ValueTreeEvaluator(
            branch_nodes, {"sym-missing": 5.0}, _BRANCH_EVAL_POLICY
        )
        self.assertTrue(evaluator.evaluate_predicate("n1"))
        self.assertEqual(evaluator.used, {"n1", "n2", "n3"})


if __name__ == "__main__":
    unittest.main()
