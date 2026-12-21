"""Tests for python -m cso_python execute-batch NDJSON streaming."""

from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from typing import Any

from cso_python.bindings import generate
from cso_python.execution import execute


def run_execute_batch(
    source: Path,
    function: str,
    payload: dict[str, Any] | str,
    *,
    project_root: Path | None = None,
    protocols: tuple[str, ...] = ("4", "5"),
    delta_format: str | None = None,
) -> tuple[subprocess.CompletedProcess[str], list[dict[str, Any]]]:
    cmd = [
        sys.executable,
        "-I",
        "-X",
        "utf8",
        "-m",
        "cso_python",
        "execute-batch",
        str(source),
        "--function",
        function,
    ]
    if project_root is not None:
        cmd.extend(["--project-root", str(project_root)])
    for proto in protocols:
        cmd.extend(["--supported-execution-protocol", proto])
    if delta_format is not None:
        cmd.extend(["--delta-format", delta_format])
    stdin_text = (
        payload
        if isinstance(payload, str)
        else json.dumps(payload, ensure_ascii=False, allow_nan=False)
    )
    result = subprocess.run(
        cmd,
        input=stdin_text,
        text=True,
        capture_output=True,
        check=False,
    )
    frames = [
        json.loads(line)
        for line in result.stdout.splitlines()
        if line.strip() != ""
    ]
    return result, frames


class ExecuteBatchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="cso-execute-batch-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_help_lists_execute_batch(self) -> None:
        result = subprocess.run(
            [sys.executable, "-I", "-m", "cso_python", "--help"],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("execute-batch", result.stdout)

    def test_parity_omitted_defaults_signed_zero_and_numeric_kinds(self) -> None:
        source = self.root / "defaults.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="defaults", title="Defaults and kinds")
@section(title="Defaults", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = 2,
    z: Annotated[float, symbol(glyph="z", description="Z", unit="m")] = -0.0,
    n: Annotated[int, symbol(glyph="n", description="Count", unit="")] = 3,
):
    total: Annotated[float, symbol(glyph="T", description="Total", unit="m")] = x + y + z + n
    scaled: Annotated[float, symbol(glyph="S", description="Scaled", unit="m")] = x * z
    return {"total": total, "scaled": scaled}
''',
            encoding="utf-8",
        )
        payload = {
            "rows": [
                # Row 0 (base): omits y (int default=2), z (float default=-0.0), n (int default=3)
                {"row": 0, "inputs": {"x": 4}, "inputTokens": {"x": "4.0"}},
                # Row 1: same supplied subset as base -> root inputBindings omitted in delta
                {"row": 1, "inputs": {"x": 0}, "inputTokens": {"x": "-0.0"}},
                # Row 2: overrides y and n -> supplied subset differs -> root inputBindings included
                {
                    "row": 2,
                    "inputs": {"x": 5, "y": 2, "n": 4},
                    "inputTokens": {"x": "5", "y": "2.0", "n": "4"},
                },
                # Row 3: back to base supplied subset -> root inputBindings omitted again
                {"row": 3, "inputs": {"x": 10}, "inputTokens": {"x": "1e1"}},
            ],
            "onError": "collect",
        }
        proc, frames = run_execute_batch(source, "calculate", payload)
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(
            [f["kind"] for f in frames],
            ["header", "base", "delta", "delta", "delta", "done"],
        )
        self.assertTrue(frames[-1]["unchanged"])

        # Raw NDJSON preserves -0.0 spelling for negative zero
        raw_lines = proc.stdout.splitlines()
        self.assertIn("-0.0", raw_lines[1])  # base row has default z=-0.0
        self.assertIn("-0.0", raw_lines[2])  # row 1 has x=-0.0

        # Base row matches single-row execute() bit-for-bit
        single0 = execute(source, "calculate", {"x": 4.0})
        self.assertTrue(single0["ok"])
        self.assertEqual(frames[0]["sourceClosureHash"], single0["execution"]["sourceClosureHash"])
        self.assertEqual(frames[1]["row"], 0)
        self.assertEqual(frames[1]["response"], single0)

        # Row 1: same supplied subset -> no inputBindings on root
        delta1 = frames[2]["delta"]
        self.assertEqual(frames[2]["row"], 1)
        self.assertNotIn("inputBindings", delta1["invocations"][0])
        self.assertEqual(delta1["entry"]["resolvedInputKinds"], {
            "x": "float",
            "y": "int",
            "z": "float",
            "n": "int",
        })
        self.assertEqual(math.copysign(1.0, delta1["entry"]["resolvedInputs"]["x"]), -1.0)
        self.assertEqual(math.copysign(1.0, delta1["entry"]["resolvedInputs"]["z"]), -1.0)
        single1 = execute(source, "calculate", {"x": -0.0})
        self.assertEqual(
            [(o["name"], o["value"], o["numericKind"]) for o in delta1["outputs"]],
            [
                (o["name"], o["value"], o["numericKind"])
                for o in single1["execution"]["authoring"]["outputs"]
            ],
        )

        # Row 2: different supplied subset -> includes root inputBindings
        delta2 = frames[3]["delta"]
        self.assertEqual(frames[3]["row"], 2)
        self.assertIn("inputBindings", delta2["invocations"][0])
        bindings_by_name = {
            b["parameterName"]: b for b in delta2["invocations"][0]["inputBindings"]
        }
        self.assertEqual(bindings_by_name["x"]["kind"], "entrySupplied")
        self.assertEqual(bindings_by_name["x"]["numericKind"], "int")
        self.assertEqual(bindings_by_name["y"]["kind"], "entrySupplied")
        self.assertEqual(bindings_by_name["y"]["numericKind"], "float")
        self.assertEqual(bindings_by_name["z"]["kind"], "parsedDefault")
        self.assertEqual(bindings_by_name["n"]["kind"], "entrySupplied")
        single2 = execute(source, "calculate", {"x": 5, "y": 2.0, "n": 4})
        self.assertEqual(
            delta2["invocations"][0]["inputBindings"],
            single2["execution"]["invocations"][0]["inputBindings"],
        )

        # Row 3: matches base supplied subset again -> root inputBindings omitted
        delta3 = frames[4]["delta"]
        self.assertNotIn("inputBindings", delta3["invocations"][0])
        self.assertEqual(delta3["entry"]["resolvedInputKinds"]["x"], "float")

    def test_bounds_choices_preconditions_and_math_errors_collect_vs_fail_fast(self) -> None:
        source = self.root / "errors.cso.py"
        source.write_text(
            '''from typing import Annotated, Literal
from cso_python import bounds, calculation, section, symbol

@calculation(id="errors", title="Errors")
@section(title="Errors", root=True)
def calculate(
    x: Annotated[float, bounds(gt=0), symbol(glyph="x", description="X", unit="m")],
    grade: Annotated[Literal[235, 355], symbol(glyph="g", description="Grade", unit="MPa")] = 355,
    divisor: Annotated[float, symbol(glyph="d", description="Divisor", unit="")] = 1.0,
):
    assert x > divisor, "x must exceed divisor"
    ratio: Annotated[float, symbol(glyph="r", description="Ratio", unit="m")] = x / divisor
    scaled: Annotated[float, symbol(glyph="s", description="Scaled", unit="MPa")] = ratio * grade
    return {"scaled": scaled}
''',
            encoding="utf-8",
        )
        rows = [
            {"row": 0, "inputs": {"x": -1.0}},  # bounds error BEFORE first base
            {"row": 1, "inputs": {"x": 10.0, "grade": 275}},  # choice error
            {"row": 2, "inputs": {"x": 2.0, "divisor": 5.0}},  # precondition error
            {"row": 3, "inputs": {"x": 10.0, "divisor": 2.0}},  # first succeeding -> base!
            {"row": 4, "inputs": {"x": 10.0, "divisor": 0.0}},  # ZeroDivisionError
            {"row": 5, "inputs": {"x": 1e308, "divisor": 1e-10}},  # overflow -> NON_FINITE_VALUE
            {"row": 6, "inputs": {"x": 20.0, "divisor": 4.0}},  # second succeeding -> delta!
        ]
        proc, frames = run_execute_batch(
            source, "calculate", {"rows": rows, "onError": "collect"}
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames],
            [
                ("header", None),
                ("row_error", 0),
                ("row_error", 1),
                ("row_error", 2),
                ("base", 3),
                ("row_error", 4),
                ("row_error", 5),
                ("delta", 6),
                ("done", None),
            ],
        )
        self.assertEqual(frames[1]["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(frames[2]["diagnostics"][0]["code"], "INPUT_CHOICE_INVALID")
        self.assertEqual(frames[3]["diagnostics"][0]["code"], "INPUT_PRECONDITION_FAILED")
        self.assertEqual(frames[5]["diagnostics"][0]["code"], "EXECUTION_FAILED")
        self.assertEqual(frames[6]["diagnostics"][0]["code"], "NON_FINITE_VALUE")

        # fail-fast stops on the very first collectable error
        proc_ff, frames_ff = run_execute_batch(
            source, "calculate", {"rows": rows, "onError": "fail-fast"}
        )
        self.assertEqual(proc_ff.returncode, 0, proc_ff.stderr + proc_ff.stdout)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames_ff],
            [("header", None), ("row_error", 0), ("done", None)],
        )

    def test_external_calls_isolate_adapter_state_and_emit_unique_run_ids(self) -> None:
        (self.root / "methods.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Length: TypeAlias = Annotated[float, symbol(glyph="L", description="Length", unit="m")]
Area: TypeAlias = Annotated[float, symbol(glyph="A", description="Area", unit="m^2")]
Count: TypeAlias = Annotated[int, symbol(glyph="n", description="Calls", unit="")]

square = external_function(
    path="adapter.py",
    function="square",
    inputs={"length": Length},
    outputs={"area": Area, "count": Count},
    description="Square length with module-level counter.",
)
''',
            encoding="utf-8",
        )
        (self.root / "adapter.py").write_text(
            '''import warnings

calls = 0

def square(*, length):
    global calls
    calls += 1
    if length < 0:
        warnings.warn("negative length", UserWarning)
        raise ValueError("length must be nonnegative")
    if length == 0:
        warnings.warn("zero length", UserWarning)
    return {"area": length * length, "count": calls}
''',
            encoding="utf-8",
        )
        source = self.root / "root.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol
from methods import Length
from _cso_bindings._external.methods import square

@calculation(id="ext_batch", title="External batch")
@section(title="External", root=True)
def calculate(length: Length = 3.0):
    first = square(length=length)
    second = square(length=length)
    total: Annotated[float, symbol(glyph="T", description="Total", unit="m^2")] = first["area"] + second["area"]
    return {"total": total, "first_count": first["count"], "second_count": second["count"]}
''',
            encoding="utf-8",
        )
        generate(self.root)

        payload = {
            "rows": [
                {"row": 0, "inputs": {"length": 3.0}},
                {"row": 1, "inputs": {"length": -2.0}},
                {"row": 2, "inputs": {"length": 0.0}},
                {"row": 3, "inputs": {"length": 4.0}},
            ],
            "onError": "collect",
        }
        proc, frames = run_execute_batch(source, "calculate", payload)
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames],
            [
                ("header", None),
                ("base", 0),
                ("row_error", 1),
                ("delta", 2),
                ("delta", 3),
                ("done", None),
            ],
        )

        # Row 0 (base): calls within same run share adapter -> 1 then 2
        base_exec = frames[1]["response"]["execution"]
        run_id_0 = base_exec["runId"]
        uuid.UUID(run_id_0)
        base_outputs = {
            o["name"]: o["value"]
            for o in base_exec["authoring"]["outputs"]
            if o["invocationId"] == "root"
        }
        self.assertEqual(base_outputs, {"total": 18.0, "first_count": 1, "second_count": 2})

        # Row 1: adapter failure + warning collected
        row1_diags = frames[2]["diagnostics"]
        self.assertEqual(row1_diags[0]["code"], "EXTERNAL_EXECUTION_FAILED")
        self.assertEqual(row1_diags[1]["code"], "EXTERNAL_WARNING")

        # Row 2 & Row 3: ADR-0012 fresh adapter module per row -> counts reset to 1 and 2!
        delta2 = frames[3]["delta"]
        delta3 = frames[4]["delta"]
        run_id_2 = delta2["runId"]
        run_id_3 = delta3["runId"]
        self.assertEqual(len({run_id_0, run_id_2, run_id_3}), 3)
        self.assertEqual(delta2["externalCalls"][0]["warnings"], ["UserWarning: zero length"])
        self.assertEqual(delta3["externalCalls"][0]["warnings"], [])
        for delta, expected_total in ((delta2, 0.0), (delta3, 32.0)):
            root_out = {
                o["name"]: o["value"]
                for o in delta["outputs"]
                if o["invocationId"] == "root"
            }
            self.assertEqual(
                root_out,
                {"total": expected_total, "first_count": 1, "second_count": 2},
            )

    def test_protocol_3_and_5_outcomes_update_across_rows(self) -> None:
        (self.root / "case.cso.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import applicable, boolean, calculation, check, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w_{case}", description="Case width", unit="m")]

@calculation(id="case", title="Case")
@section(title="Case", root=True)
def case(width: Width):
    applicable(id="wide-enough", targets=("result",), explanation="Width at least 2 m", predicate=width >= 2.0)
    result: Annotated[float, symbol(glyph="r_{case}", description="Case result", unit="m")] = width * 2.0 if width >= 5.0 else width + 1.0
    check(id="limit", targets=("result",), explanation="Result within 12 m", predicate=result <= 12.0)
    boolean(id="large", description="Large width", predicate=width >= 5.0)
    return {"result": result}
''',
            encoding="utf-8",
        )
        source = self.root / "compare.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, method, section, symbol, table
from _cso_bindings.case import case

@calculation(id="compare", title="Compare")
@section(title="Compare", root=True)
def compare(
    w: Annotated[float, symbol(glyph="w", description="Width", unit="m")] = 1.0,
):
    method(id="case", calculation=case, title="Case method")
    first = case(width=w)
    second = case(width=10.0)
    table(id="cases", method="case", title="Cases", cases={"Input": first, "Fixed": second})
    return {"result": first["result"]}
''',
            encoding="utf-8",
        )
        generate(self.root)

        proc, frames = run_execute_batch(
            source,
            "compare",
            {
                "rows": [
                    {"row": 0, "inputs": {"w": 1.0}},
                    {"row": 1, "inputs": {"w": 7.0}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(frames[1]["response"]["protocolVersion"], "5")
        base_exec = frames[1]["response"]["execution"]
        delta1 = frames[2]["delta"]

        # Row 0 (w=1.0): branch=False, check=True, applicable=False, boolean=False
        base_branch = next(
            b for b in base_exec["branchOutcomes"] if b["invocationId"] == "root/first"
        )
        self.assertIs(base_branch["value"], False)
        base_bool = next(
            b for b in base_exec["booleanOutcomes"] if b["invocationId"] == "root/first"
        )
        self.assertIs(base_bool["value"], False)
        base_app = next(
            a
            for a in base_exec["applicabilityOutcomes"]
            if a["invocationId"] == "root/first"
        )
        self.assertIs(base_app["value"], False)

        # Row 1 (w=7.0): branch=True, result=14.0 -> check=False, applicable=True, boolean=True
        delta_branch = next(
            b for b in delta1["branchOutcomes"] if b["invocationId"] == "root/first"
        )
        self.assertIs(delta_branch["value"], True)
        delta_bool = next(
            b for b in delta1["booleanOutcomes"] if b["invocationId"] == "root/first"
        )
        self.assertIs(delta_bool["value"], True)
        delta_check = next(
            c for c in delta1["checkOutcomes"] if c["invocationId"] == "root/first"
        )
        self.assertIs(delta_check["value"], False)
        delta_app = next(
            a
            for a in delta1["applicabilityOutcomes"]
            if a["invocationId"] == "root/first"
        )
        self.assertIs(delta_app["value"], True)

    def test_authored_prints_go_to_stderr_without_corrupting_ndjson(self) -> None:
        (self.root / "methods.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Val: TypeAlias = Annotated[float, symbol(glyph="v", description="Value", unit="m")]
noisy_fn = external_function(
    path="adapter.py",
    function="noisy_fn",
    inputs={"x": Val},
    outputs={"y": Val},
    description="External adapter that writes to stdout and fd 1.",
)
''',
            encoding="utf-8",
        )
        (self.root / "adapter.py").write_text(
            '''import os
import sys

print("adapter load noise")

def noisy_fn(*, x):
    print("row noise", x)
    os.write(1, b"raw fd1 noise\\n")
    sys.__stdout__.write("sys stdout noise\\n")
    sys.__stdout__.flush()
    return x * 3.0
''',
            encoding="utf-8",
        )
        source = self.root / "noisy.cso.py"
        source.write_text(
            '''from cso_python import calculation, section
from methods import Val
from _cso_bindings._external.methods import noisy_fn

@calculation(id="noisy", title="Noisy")
@section(title="Noisy", root=True)
def calculate(x: Val = 2.0):
    res = noisy_fn(x=x)
    return {"y": res["y"]}
''',
            encoding="utf-8",
        )
        generate(self.root)
        proc, frames = run_execute_batch(
            source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"x": 2.0}},
                    {"row": 1, "inputs": {"x": 5.0}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual([f["kind"] for f in frames], ["header", "base", "delta", "done"])
        self.assertIn("adapter load noise", proc.stderr)
        self.assertIn("row noise 2.0", proc.stderr)
        self.assertIn("row noise 5.0", proc.stderr)
        self.assertIn("raw fd1 noise", proc.stderr)
        self.assertIn("sys stdout noise", proc.stderr)

    def test_source_edit_mid_batch_sets_unchanged_false(self) -> None:
        (self.root / "methods.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Val: TypeAlias = Annotated[float, symbol(glyph="v", description="Value", unit="")]
mutate = external_function(
    path="adapter.py",
    function="mutate",
    inputs={"x": Val},
    outputs={"y": Val},
    description="Mutate root source file during execution to simulate mid-batch edit.",
)
''',
            encoding="utf-8",
        )
        source = self.root / "root.cso.py"
        (self.root / "adapter.py").write_text(
            f'''from pathlib import Path

def mutate(*, x):
    target = Path({str(source)!r})
    target.write_text(target.read_text(encoding="utf-8") + "\\n# edited\\n", encoding="utf-8")
    return x + 1.0
''',
            encoding="utf-8",
        )
        source.write_text(
            '''from cso_python import calculation, section
from methods import Val
from _cso_bindings._external.methods import mutate

@calculation(id="drift", title="Drift")
@section(title="Drift", root=True)
def calculate(x: Val = 1.0):
    res = mutate(x=x)
    return {"y": res["y"]}
''',
            encoding="utf-8",
        )
        generate(self.root)
        proc, frames = run_execute_batch(
            source,
            "calculate",
            {"rows": [{"row": 0, "inputs": {"x": 1.0}}], "onError": "collect"},
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual([f["kind"] for f in frames], ["header", "base", "done"])
        self.assertIs(frames[-1]["unchanged"], False)

    def test_empty_rows_and_fatal_usage_errors(self) -> None:
        source = self.root / "simple.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="simple", title="Simple")
@section(title="Simple", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="m")]):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = x + 1.0
    return {"y": y}
''',
            encoding="utf-8",
        )
        proc_empty, frames_empty = run_execute_batch(
            source, "calculate", {"rows": [], "onError": "collect"}
        )
        self.assertEqual(proc_empty.returncode, 0, proc_empty.stderr)
        self.assertEqual([f["kind"] for f in frames_empty], ["header", "done"])
        self.assertTrue(frames_empty[-1]["unchanged"])

        # Missing required input is a fatal usage error (not collected)
        proc_missing, frames_missing = run_execute_batch(
            source, "calculate", {"rows": [{"row": 0, "inputs": {}}], "onError": "collect"}
        )
        self.assertEqual(proc_missing.returncode, 2)
        self.assertEqual(frames_missing[-1]["kind"], "error")
        self.assertEqual(frames_missing[-1]["diagnostics"][0]["code"], "INVALID_INPUTS")

        # Duplicate JSON key on stdin rejected
        proc_dup, frames_dup = run_execute_batch(
            source,
            "calculate",
            '{"rows":[{"row":0,"inputs":{"x":1,"x":2}}]}',
        )
        self.assertEqual(proc_dup.returncode, 2)
        self.assertEqual(frames_dup[0]["kind"], "error")
        self.assertEqual(frames_dup[0]["diagnostics"][0]["code"], "DUPLICATE_INPUT")

    def test_child_bounds_and_large_stdin_payload_over_64kib(self) -> None:
        (self.root / "child.cso.py").write_text(
            '''from typing import Annotated
from cso_python import bounds, calculation, section, symbol

@calculation(id="child", title="Child")
@section(title="Child", root=True)
def check_positive(
    v: Annotated[float, bounds(gt=0), symbol(glyph="v", description="Value", unit="m")],
):
    out: Annotated[float, symbol(glyph="o", description="Out", unit="m")] = v * 2.0
    return {"out": out}
''',
            encoding="utf-8",
        )
        source = self.root / "parent.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol
from _cso_bindings.child import check_positive

@calculation(id="parent", title="Parent")
@section(title="Parent", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
):
    shifted: Annotated[float, symbol(glyph="s", description="Shifted", unit="m")] = x - 5.0
    res = check_positive(v=shifted)
    return {"out": res["out"]}
''',
            encoding="utf-8",
        )
        generate(self.root)
        # Child bounds error when x <= 5.0 -> collected cleanly
        proc, frames = run_execute_batch(
            source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"x": 3.0}},
                    {"row": 1, "inputs": {"x": 8.0}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames],
            [("header", None), ("row_error", 0), ("base", 1), ("done", None)],
        )
        self.assertEqual(frames[1]["diagnostics"][0]["code"], "INPUT_OUT_OF_RANGE")
        self.assertEqual(frames[1]["diagnostics"][0]["stage"], "execution")

        # > 64 KiB stdin payload (1,200 rows) completes without OS pipe deadlock
        large_rows = [
            {"row": i, "inputs": {"x": float(6 + i)}, "inputTokens": {"x": f"{6 + i}.0"}}
            for i in range(1200)
        ]
        stdin_json = json.dumps({"rows": large_rows, "onError": "collect"})
        self.assertGreater(len(stdin_json.encode("utf-8")), 64 * 1024)
        proc_large, frames_large = run_execute_batch(source, "calculate", stdin_json)
        self.assertEqual(proc_large.returncode, 0, proc_large.stderr)
        self.assertEqual(len(frames_large), 1202)  # header + 1 base + 1199 delta + done
        self.assertEqual(frames_large[0]["kind"], "header")
        self.assertEqual(frames_large[1]["kind"], "base")
        self.assertEqual(frames_large[-1], {"kind": "done", "unchanged": True})

    def test_base_supplied_to_delta_default_emits_root_input_bindings(self) -> None:
        source = self.root / "defaults_dir.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="defaults_dir", title="Defaults Direction")
@section(title="Main", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
    k: Annotated[int, symbol(glyph="k", description="Factor", unit="")] = 3,
):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = x * k
    return {"y": y}
''',
            encoding="utf-8",
        )
        proc, frames = run_execute_batch(
            source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"x": 2.0, "k": 5}, "inputTokens": {"x": "2.0", "k": "5"}},
                    {"row": 1, "inputs": {"x": 4.0}, "inputTokens": {"x": "4.0"}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual([f["kind"] for f in frames], ["header", "base", "delta", "done"])
        base_root = frames[1]["response"]["execution"]["invocations"][0]
        self.assertEqual(
            {b["parameterName"]: b["kind"] for b in base_root["inputBindings"]},
            {"x": "entrySupplied", "k": "entrySupplied"},
        )
        delta_root = frames[2]["delta"]["invocations"][0]
        self.assertIn("inputBindings", delta_root)
        self.assertEqual(
            {b["parameterName"]: b["kind"] for b in delta_root["inputBindings"]},
            {"x": "entrySupplied", "k": "parsedDefault"},
        )
        self.assertEqual(delta_root["resolvedInputs"], {"x": 4.0, "k": 3})
        self.assertEqual(delta_root["resolvedInputKinds"], {"x": "float", "k": "int"})

    def test_predicate_overflow_in_outcome_collection_is_collected_as_row_error(self) -> None:
        (self.root / "helper.cso.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import calculation, check, section, symbol

Val: TypeAlias = Annotated[float, symbol(glyph="v", description="Val", unit="")]

@calculation(id="helper", title="Helper")
@section(title="Helper", root=True)
def helper(y: Val, x: Val):
    out: Annotated[float, symbol(glyph="o", description="Out", unit="")] = x + 1.0
    check(id="ratio", targets=("out",), explanation="y/x within limit", predicate=y / x <= 10.0)
    return {"out": out}
''',
            encoding="utf-8",
        )
        source = self.root / "driver.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, method, section, symbol, table
from _cso_bindings.helper import helper

@calculation(id="driver", title="Driver")
@section(title="Driver", root=True)
def calculate(
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")],
    x: Annotated[float, symbol(glyph="x", description="X", unit="")],
):
    method(id="helper", calculation=helper, title="Helper")
    res = helper(y=y, x=x)
    table(id="cases", method="helper", title="Cases", cases={"Main": res})
    return {"out": res["out"]}
''',
            encoding="utf-8",
        )
        generate(self.root)
        # Row 0 overflows in build_response(); Row 1 becomes base; Row 2 overflows in build_row_delta(); Row 3 succeeds.
        proc, frames = run_execute_batch(
            source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"y": 1e308, "x": 1e-10}},
                    {"row": 1, "inputs": {"y": 2.0, "x": 1.0}},
                    {"row": 2, "inputs": {"y": 1e308, "x": 1e-10}},
                    {"row": 3, "inputs": {"y": 4.0, "x": 2.0}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames],
            [
                ("header", None),
                ("row_error", 0),
                ("base", 1),
                ("row_error", 2),
                ("delta", 3),
                ("done", None),
            ],
        )
        self.assertEqual(frames[1]["diagnostics"][0]["code"], "NON_FINITE_VALUE")
        self.assertEqual(frames[3]["diagnostics"][0]["code"], "NON_FINITE_VALUE")

    def test_load_module_failure_evicts_partial_cache_and_is_non_collectable(self) -> None:
        from cso_python.execution import Execution
        from cso_python.source import SourceError

        source = self.root / "simple.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="simple", title="Simple")
@section(title="Simple", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="m")]):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = x * 2.0
    return {"y": y}
''',
            encoding="utf-8",
        )
        engine = Execution(source, "calculate", {}, batch=True)
        root_path = engine.root.module.path
        original_code = engine.code[root_path]
        engine.code[root_path] = compile(
            "raise RuntimeError('module init boom')\n", str(root_path), "exec"
        )
        with self.assertRaises(SourceError) as ctx:
            engine.run_batch_row({"x": 2.0})
        self.assertEqual(ctx.exception.diagnostic["code"], "MODULE_LOAD_FAILED")
        self.assertEqual(ctx.exception.diagnostic["stage"], "source")
        self.assertNotIn(root_path, engine.modules)

        # Restoring valid bytecode succeeds cleanly without poisoned namespace
        engine.code[root_path] = original_code
        engine.run_batch_row({"x": 3.0})
        resp = engine.build_response()
        self.assertTrue(resp["ok"])
        self.assertEqual(resp["execution"]["authoring"]["outputs"][0]["value"], 6.0)

    def test_invalid_utf8_and_huge_int_token_return_usage_invalid_inputs(self) -> None:
        source = self.root / "stdin_check.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="stdin_check", title="Stdin Check")
@section(title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")]):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x + 1.0
    return {"y": y}
''',
            encoding="utf-8",
        )
        cmd = [
            sys.executable,
            "-I",
            "-X",
            "utf8",
            "-m",
            "cso_python",
            "execute-batch",
            str(source),
            "--function",
            "calculate",
        ]
        # 1. Invalid UTF-8 bytes on stdin
        bad_utf8 = subprocess.run(
            cmd,
            input=b"\xff\xfe",
            capture_output=True,
            check=False,
        )
        self.assertEqual(bad_utf8.returncode, 2)
        utf8_frame = json.loads(bad_utf8.stdout.decode("utf-8").strip())
        self.assertEqual(utf8_frame["kind"], "error")
        self.assertEqual(utf8_frame["diagnostics"][0]["code"], "INVALID_INPUTS")
        self.assertEqual(utf8_frame["diagnostics"][0]["stage"], "usage")

        # 2. >4300-digit integer token in inputTokens
        huge_int = "9" * 5000
        proc_huge, frames_huge = run_execute_batch(
            source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"x": 1.0}, "inputTokens": {"x": huge_int}},
                ],
                "onError": "collect",
            },
        )
        self.assertEqual(proc_huge.returncode, 2)
        self.assertEqual(frames_huge[0]["kind"], "error")
        self.assertEqual(frames_huge[0]["diagnostics"][0]["code"], "INVALID_INPUTS")
        self.assertEqual(frames_huge[0]["diagnostics"][0]["stage"], "usage")

    def test_packed_delta_parity_multi_invocation_defaults_signed_zero_and_kinds(self) -> None:
        (self.root / "helper.cso.py").write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="helper", title="Helper")
@section(title="Helper", root=True)
def twice(
    a: Annotated[float, symbol(glyph="a", description="A", unit="m")],
    k: Annotated[int, symbol(glyph="k", description="K", unit="")] = 2,
):
    doubled: Annotated[float, symbol(glyph="d", description="Doubled", unit="m")] = a * k
    return {"doubled": doubled}
''',
            encoding="utf-8",
        )
        source = self.root / "interleaved.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol
from _cso_bindings.helper import twice

@calculation(id="interleaved", title="Interleaved")
@section(title="Main", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = 2,
    z: Annotated[float, symbol(glyph="z", description="Z", unit="m")] = -0.0,
    n: Annotated[int, symbol(glyph="n", description="Count", unit="")] = 3,
):
    before: Annotated[float, symbol(glyph="b", description="Before", unit="m")] = x + y
    sub = twice(a=before, k=n)
    after: Annotated[float, symbol(glyph="r", description="After", unit="m")] = sub["doubled"] + z
    scaled: Annotated[float, symbol(glyph="s", description="Scaled", unit="m")] = x * z
    return {"after": after, "scaled": scaled}
''',
            encoding="utf-8",
        )
        generate(self.root)
        payload = {
            "rows": [
                {"row": 0, "inputs": {"x": 4}, "inputTokens": {"x": "4.0"}},
                {"row": 1, "inputs": {"x": 0}, "inputTokens": {"x": "-0.0"}},
                {
                    "row": 2,
                    "inputs": {"x": 5, "y": 2, "n": 4},
                    "inputTokens": {"x": "5", "y": "2.0", "n": "4"},
                },
                {"row": 3, "inputs": {"x": 10}, "inputTokens": {"x": "1e1"}},
            ],
            "onError": "collect",
        }
        proc_obj, frames_obj = run_execute_batch(
            source, "calculate", payload, delta_format="object"
        )
        proc_pk, frames_pk = run_execute_batch(
            source, "calculate", payload, delta_format="packed"
        )
        self.assertEqual(proc_obj.returncode, 0, proc_obj.stderr + proc_obj.stdout)
        self.assertEqual(proc_pk.returncode, 0, proc_pk.stderr + proc_pk.stdout)
        self.assertEqual(
            [f["kind"] for f in frames_pk],
            ["header", "base", "packed_delta", "packed_delta", "packed_delta", "done"],
        )
        self.assertEqual(frames_pk[0], frames_obj[0])
        self.assertEqual(frames_pk[1], frames_obj[1])
        self.assertTrue(frames_pk[-1]["unchanged"])

        # Raw NDJSON preserves -0.0 spelling in packed deltas
        raw_pk_lines = proc_pk.stdout.splitlines()
        self.assertIn("-0.0", raw_pk_lines[1])
        self.assertIn("-0.0", raw_pk_lines[2])

        base_exec = frames_pk[1]["response"]["execution"]
        # Verify exact positional parity against object deltas for every row
        for idx in (2, 3, 4):
            obj_delta = frames_obj[idx]["delta"]
            pk_delta = frames_pk[idx]["delta"]
            self.assertEqual(frames_pk[idx]["row"], frames_obj[idx]["row"])
            for inv_i, base_inv in enumerate(base_exec["invocations"]):
                param_names = list(base_inv["resolvedInputs"].keys())
                obj_inv = obj_delta["invocations"][inv_i]
                self.assertEqual(
                    pk_delta["iv"][inv_i],
                    [obj_inv["resolvedInputs"][p] for p in param_names],
                )
                self.assertEqual(
                    pk_delta["ik"][inv_i],
                    "".join(
                        "i" if obj_inv["resolvedInputKinds"][p] == "int" else "f"
                        for p in param_names
                    ),
                )
            # Interleaved observation order matches base_exec["observations"] exactly
            self.assertEqual(
                pk_delta["ov"],
                [obs["value"] for obs in obj_delta["observations"]],
            )
            self.assertEqual(
                pk_delta["ok"],
                "".join(
                    "i" if obs["numericKind"] == "int" else "f"
                    for obs in obj_delta["observations"]
                ),
            )
            self.assertEqual(
                pk_delta["uv"],
                [out["value"] for out in obj_delta["outputs"]],
            )
            self.assertEqual(
                pk_delta["uk"],
                "".join(
                    "i" if out["numericKind"] == "int" else "f"
                    for out in obj_delta["outputs"]
                ),
            )
            if "inputBindings" in obj_delta["invocations"][0]:
                self.assertEqual(pk_delta["rb"], obj_delta["invocations"][0]["inputBindings"])
            else:
                self.assertNotIn("rb", pk_delta)
        # Signed zero preserved on row 1 (x=-0.0, z=-0.0)
        self.assertEqual(math.copysign(1.0, frames_pk[2]["delta"]["iv"][0][0]), -1.0)
        self.assertEqual(math.copysign(1.0, frames_pk[2]["delta"]["iv"][0][2]), -1.0)

    def test_packed_delta_protocol_3_5_and_protocol_4_external_adr0012(self) -> None:
        # 1. Protocol 3/5 outcomes
        (self.root / "case.cso.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import applicable, boolean, calculation, check, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w_{case}", description="Case width", unit="m")]

@calculation(id="case", title="Case")
@section(title="Case", root=True)
def case(width: Width):
    applicable(id="wide-enough", targets=("result",), explanation="Width at least 2 m", predicate=width >= 2.0)
    result: Annotated[float, symbol(glyph="r_{case}", description="Case result", unit="m")] = width * 2.0 if width >= 5.0 else width + 1.0
    check(id="limit", targets=("result",), explanation="Result within 12 m", predicate=result <= 12.0)
    boolean(id="large", description="Large width", predicate=width >= 5.0)
    return {"result": result}
''',
            encoding="utf-8",
        )
        p5_source = self.root / "compare.cso.py"
        p5_source.write_text(
            '''from typing import Annotated
from cso_python import calculation, method, section, symbol, table
from _cso_bindings.case import case

@calculation(id="compare", title="Compare")
@section(title="Compare", root=True)
def compare(
    w: Annotated[float, symbol(glyph="w", description="Width", unit="m")] = 1.0,
):
    method(id="case", calculation=case, title="Case method")
    first = case(width=w)
    second = case(width=10.0)
    table(id="cases", method="case", title="Cases", cases={"Input": first, "Fixed": second})
    return {"result": first["result"]}
''',
            encoding="utf-8",
        )
        generate(self.root)
        p5_payload = {
            "rows": [
                {"row": 0, "inputs": {"w": 1.0}},
                {"row": 1, "inputs": {"w": 7.0}},
            ],
            "onError": "collect",
        }
        proc_o5, frames_o5 = run_execute_batch(
            p5_source, "compare", p5_payload, delta_format="object"
        )
        proc_p5, frames_p5 = run_execute_batch(
            p5_source, "compare", p5_payload, delta_format="packed"
        )
        self.assertEqual(proc_o5.returncode, 0, proc_o5.stderr)
        self.assertEqual(proc_p5.returncode, 0, proc_p5.stderr)
        self.assertEqual(frames_p5[2]["kind"], "packed_delta")
        self.assertEqual(frames_p5[2]["delta"]["br"], frames_o5[2]["delta"]["branchOutcomes"])
        self.assertEqual(frames_p5[2]["delta"]["bl"], frames_o5[2]["delta"]["booleanOutcomes"])
        self.assertEqual(frames_p5[2]["delta"]["ck"], frames_o5[2]["delta"]["checkOutcomes"])
        self.assertEqual(frames_p5[2]["delta"]["ap"], frames_o5[2]["delta"]["applicabilityOutcomes"])

        # 2. Protocol 4 external with ADR-0012 fresh adapter module & unique UUID rid
        ext_root = self.root / "ext_case"
        ext_root.mkdir()
        (ext_root / "methods.py").write_text(
            '''from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Length: TypeAlias = Annotated[float, symbol(glyph="L", description="Length", unit="m")]
Area: TypeAlias = Annotated[float, symbol(glyph="A", description="Area", unit="m^2")]
Count: TypeAlias = Annotated[int, symbol(glyph="n", description="Calls", unit="")]

square = external_function(
    path="adapter.py",
    function="square",
    inputs={"length": Length},
    outputs={"area": Area, "count": Count},
    description="Square length with module-level counter.",
)
''',
            encoding="utf-8",
        )
        (ext_root / "adapter.py").write_text(
            '''import warnings

calls = 0

def square(*, length):
    global calls
    calls += 1
    if length == 0:
        warnings.warn("zero length", UserWarning)
    return {"area": length * length, "count": calls}
''',
            encoding="utf-8",
        )
        ext_source = ext_root / "root.cso.py"
        ext_source.write_text(
            '''from typing import Annotated
from cso_python import calculation, section, symbol
from methods import Length
from _cso_bindings._external.methods import square

@calculation(id="ext_packed", title="External packed")
@section(title="External", root=True)
def calculate(length: Length = 3.0):
    first = square(length=length)
    second = square(length=length)
    total: Annotated[float, symbol(glyph="T", description="Total", unit="m^2")] = first["area"] + second["area"]
    return {"total": total, "first_count": first["count"], "second_count": second["count"]}
''',
            encoding="utf-8",
        )
        generate(ext_root)
        proc_ext, frames_ext = run_execute_batch(
            ext_source,
            "calculate",
            {
                "rows": [
                    {"row": 0, "inputs": {"length": 3.0}},
                    {"row": 1, "inputs": {"length": 0.0}},
                    {"row": 2, "inputs": {"length": 4.0}},
                ],
                "onError": "collect",
            },
            delta_format="packed",
        )
        self.assertEqual(proc_ext.returncode, 0, proc_ext.stderr + proc_ext.stdout)
        self.assertEqual(
            [f["kind"] for f in frames_ext],
            ["header", "base", "packed_delta", "packed_delta", "done"],
        )
        rid0 = frames_ext[1]["response"]["execution"]["runId"]
        rid1 = frames_ext[2]["delta"]["rid"]
        rid2 = frames_ext[3]["delta"]["rid"]
        for rid in (rid0, rid1, rid2):
            uuid.UUID(rid)
        self.assertEqual(len({rid0, rid1, rid2}), 3)
        # ADR-0012 fresh adapter per row -> count is [1, 2] on every row!
        ex1 = frames_ext[2]["delta"]["ex"]
        ex2 = frames_ext[3]["delta"]["ex"]
        self.assertEqual(ex1[0], [[0.0], "f", [0.0, 1], "fi", ["UserWarning: zero length"]])
        self.assertEqual(ex1[1], [[0.0], "f", [0.0, 2], "fi", ["UserWarning: zero length"]])
        self.assertEqual(ex2[0], [[4.0], "f", [16.0, 1], "fi", []])
        self.assertEqual(ex2[1], [[4.0], "f", [16.0, 2], "fi", []])

    def test_packed_delta_fast_path_error_recovery(self) -> None:
        (self.root / "child_bounds.cso.py").write_text(
            '''from typing import Annotated
from cso_python import bounds, calculation, section, symbol

@calculation(id="child_bounds", title="Child bounds")
@section(title="Child", root=True)
def check_pos(
    v: Annotated[float, bounds(gt=0), symbol(glyph="v", description="V", unit="m")],
):
    out: Annotated[float, symbol(glyph="o", description="O", unit="m")] = v * 2.0
    return {"out": out}
''',
            encoding="utf-8",
        )
        source = self.root / "fast_errors.cso.py"
        source.write_text(
            '''from typing import Annotated, Literal
from cso_python import bounds, calculation, section, symbol
from _cso_bindings.child_bounds import check_pos

@calculation(id="fast_errors", title="Fast errors")
@section(title="Main", root=True)
def calculate(
    x: Annotated[float, bounds(gt=0), symbol(glyph="x", description="X", unit="m")],
    grade: Annotated[Literal[235, 355], symbol(glyph="g", description="Grade", unit="MPa")] = 355,
    divisor: Annotated[float, symbol(glyph="d", description="Divisor", unit="")] = 1.0,
):
    assert x > divisor, "x must exceed divisor"
    shifted: Annotated[float, symbol(glyph="p", description="Shifted", unit="m")] = x - 5.0
    child = check_pos(v=shifted)
    ratio: Annotated[float, symbol(glyph="r", description="Ratio", unit="m")] = child["out"] / divisor
    scaled: Annotated[float, symbol(glyph="s", description="Scaled", unit="MPa")] = ratio * grade
    return {"scaled": scaled}
''',
            encoding="utf-8",
        )
        generate(self.root)
        # Row 0 succeeds -> becomes base and enables fast_packed for ALL subsequent rows!
        payload = {
            "rows": [
                {"row": 0, "inputs": {"x": 10.0, "divisor": 2.0}},  # base
                {"row": 1, "inputs": {"x": -1.0}},  # root bounds error on fast path
                {"row": 2, "inputs": {"x": 10.0, "grade": 275}},  # choice error on fast path
                {"row": 3, "inputs": {"x": 2.0, "divisor": 5.0}},  # precondition error
                {"row": 4, "inputs": {"x": 4.0, "divisor": 1.0}},  # child bounds error (shifted=-1)
                {"row": 5, "inputs": {"x": 10.0, "divisor": 0.0}},  # ZeroDivisionError
                {"row": 6, "inputs": {"x": 1e308, "divisor": 1e-10}},  # NON_FINITE_VALUE
                {"row": 7, "inputs": {"x": 20.0, "divisor": 3.0}},  # clean recovery after all errors!
            ],
            "onError": "collect",
        }
        proc_obj, frames_obj = run_execute_batch(
            source, "calculate", payload, delta_format="object"
        )
        proc_pk, frames_pk = run_execute_batch(
            source, "calculate", payload, delta_format="packed"
        )
        self.assertEqual(proc_obj.returncode, 0, proc_obj.stderr)
        self.assertEqual(proc_pk.returncode, 0, proc_pk.stderr)
        self.assertEqual(
            [(f["kind"], f.get("row")) for f in frames_pk],
            [
                ("header", None),
                ("base", 0),
                ("row_error", 1),
                ("row_error", 2),
                ("row_error", 3),
                ("row_error", 4),
                ("row_error", 5),
                ("row_error", 6),
                ("packed_delta", 7),
                ("done", None),
            ],
        )
        # Diagnostic payloads on fast-path errors match object-path errors 100% identically!
        for err_idx in range(2, 8):
            self.assertEqual(frames_pk[err_idx], frames_obj[err_idx])
        # Recovery row 7 matches object delta bit-for-bit
        obj7 = frames_obj[8]["delta"]
        pk7 = frames_pk[8]["delta"]
        self.assertEqual(pk7["ov"], [obs["value"] for obs in obj7["observations"]])
        self.assertEqual(pk7["uv"], [out["value"] for out in obj7["outputs"]])

    def test_packed_standalone_checks_and_applicability(self) -> None:
        source = self.root / "standalone_checks.cso.py"
        source.write_text(
            '''from typing import Annotated
from cso_python import applicable, calculation, check, section, symbol

@calculation(id="standalone", title="Standalone checks")
@section(title="Main", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
):
    applicable(id="min-x", targets=("y",), explanation="x >= 2 m", predicate=x >= 2.0)
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = x * 2.0
    check(id="max-y", targets=("y",), explanation="y <= 10 m", predicate=y <= 10.0)
    return {"y": y}
''',
            encoding="utf-8",
        )
        payload = {
            "rows": [
                {"row": 0, "inputs": {"x": 3.0}},  # applicable=True, check=True
                {"row": 1, "inputs": {"x": 1.0}},  # applicable=False, check=True
                {"row": 2, "inputs": {"x": 6.0}},  # applicable=True, check=False
            ],
            "onError": "collect",
        }
        proc_obj, frames_obj = run_execute_batch(
            source, "calculate", payload, delta_format="object"
        )
        proc_pk, frames_pk = run_execute_batch(
            source, "calculate", payload, delta_format="packed"
        )
        self.assertEqual(proc_obj.returncode, 0, proc_obj.stderr)
        self.assertEqual(proc_pk.returncode, 0, proc_pk.stderr)
        self.assertEqual(
            [f["kind"] for f in frames_pk],
            ["header", "base", "packed_delta", "packed_delta", "done"],
        )
        for idx in (2, 3):
            obj_d = frames_obj[idx]["delta"]
            pk_d = frames_pk[idx]["delta"]
            self.assertEqual(pk_d["ck"], obj_d["checkOutcomes"])
            self.assertEqual(pk_d["ap"], obj_d["applicabilityOutcomes"])
        self.assertIs(frames_pk[2]["delta"]["ap"][0]["value"], False)
        self.assertIs(frames_pk[2]["delta"]["ck"][0]["value"], True)
        self.assertIs(frames_pk[3]["delta"]["ap"][0]["value"], True)
        self.assertIs(frames_pk[3]["delta"]["ck"][0]["value"], False)


if __name__ == "__main__":
    unittest.main()
