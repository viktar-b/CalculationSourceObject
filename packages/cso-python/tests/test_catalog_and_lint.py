from __future__ import annotations

from importlib.resources import files
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


def _run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", "-m", "cso_python", *args],
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )


def _write(path: Path, content: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")
    return path


class CatalogAndLintTest(unittest.TestCase):
    def test_catalog_list_and_callers_prune_generated_dirs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "shared" / "base.cso.py",
                """
from typing import Annotated, Literal
from cso_python import CalculationResults, bounds, calculation, section, symbol

@calculation(id="base-calc", title="Base calc")
@section(id="base", title="Base", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{el}", description="Width", unit="mm"), bounds(gt=0)] = 10.0,
    grade: Annotated[Literal[1, 2], symbol(glyph="g_{el}", description="Grade", unit="")] = 1,
) -> CalculationResults:
    area: Annotated[float, symbol(glyph="A_{el}", description="Area", unit="mm^2")] = width * width
    return {"area": area}
""".lstrip(),
            )
            _write(
                root / "caller_a.cso.py",
                """
from _cso_bindings.shared.base import calculate as base_calc
""".lstrip(),
            )
            _write(
                root / "caller_b.cso.py",
                """
from _cso_bindings.shared import base
""".lstrip(),
            )
            _write(root / "broken.cso.py", "def bad(:\n")
            _write(root / "_cso_bindings" / "ignored.cso.py", "x = 1\n")
            _write(root / ".venv" / "ignored.cso.py", "x = 1\n")
            _write(root / "venv" / "lib" / "python3.14" / "site-packages" / "pkg" / "ignored.cso.py", "x = 1\n")
            _write(root / "custom_env" / "pyvenv.cfg", "home = /usr/bin\n")
            _write(root / "custom_env" / "lib" / "python3.14" / "ignored.cso.py", "x = 1\n")
            _write(root / "node_modules" / "ignored.cso.py", "x = 1\n")

            listed = _run_cli("catalog", "list", str(root), "--project-root", str(root))
            self.assertEqual(listed.returncode, 0, listed.stderr)
            payload = json.loads(listed.stdout)
            self.assertTrue(payload["ok"])
            by_path = {item["path"]: item for item in payload["calculations"]}
            self.assertNotIn("_cso_bindings/ignored.cso.py", by_path)
            self.assertNotIn(".venv/ignored.cso.py", by_path)
            self.assertNotIn(
                "venv/lib/python3.14/site-packages/pkg/ignored.cso.py", by_path
            )
            self.assertNotIn("custom_env/lib/python3.14/ignored.cso.py", by_path)
            self.assertNotIn("node_modules/ignored.cso.py", by_path)
            self.assertIn("broken.cso.py", by_path)
            self.assertIn("error", by_path["broken.cso.py"])

            base = by_path["shared/base.cso.py"]
            self.assertEqual(base["id"], "base-calc")
            self.assertEqual(base["outputs"], ["area"])
            input_names = [inp["name"] for inp in base["inputs"]]
            self.assertEqual(input_names, ["width", "grade"])
            self.assertEqual(base["inputs"][0]["bounds"], {"gt": 0})
            self.assertEqual(
                [c["value"] for c in base["inputs"][1]["choices"]], [1, 2]
            )

            callers = _run_cli(
                "catalog",
                "callers",
                str(root / "shared" / "base.cso.py"),
                "--project-root",
                str(root),
            )
            self.assertEqual(callers.returncode, 0, callers.stderr)
            cp = json.loads(callers.stdout)
            self.assertTrue(cp["ok"])
            self.assertEqual(cp["bindingModule"], "_cso_bindings.shared.base")
            self.assertEqual(
                [c["path"] for c in cp["callers"]],
                ["caller_a.cso.py", "caller_b.cso.py"],
            )

            outside = _run_cli(
                "catalog",
                "callers",
                str(root / "shared" / "base.cso.py"),
                "--project-root",
                str(root / "shared" / "nope"),
            )
            self.assertEqual(outside.returncode, 2)

            # Bindings generation shares the same pruning and ignores venv/site-packages.
            (root / "broken.cso.py").unlink()
            (root / "caller_b.cso.py").unlink()
            (root / "_cso_bindings" / "ignored.cso.py").unlink()
            bound = _run_cli("bindings", str(root))
            self.assertEqual(bound.returncode, 0, bound.stdout + bound.stderr)

    def test_lint_packaged_examples_are_strict_clean(self) -> None:
        examples_dir = files("cso_python").joinpath("authoring", "examples")
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            for entry in examples_dir.iterdir():
                if entry.is_file() and entry.name.endswith(".cso.py"):
                    (dest / entry.name).write_text(
                        entry.read_text(encoding="utf-8"), encoding="utf-8"
                    )
            res = _run_cli("lint", str(dest), "--project-root", str(dest), "--strict")
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            payload = json.loads(res.stdout)
            self.assertEqual(payload["counts"]["error"], 0, payload["findings"])
            self.assertEqual(payload["counts"]["warning"], 0, payload["findings"])

    def test_lint_triggers_all_rules_and_strict_mode(self) -> None:
        shared_text = (
            "Applies only when lateral restraint prevents out-of-plane buckling "
            "along the entire span."
        )
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "callee.cso.py",
                f"""
from typing import Annotated
from cso_python import CalculationResults, bounds, calculation, section, symbol, text

@calculation(id="callee", title="Callee")
@section(id="callee", title="Callee", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{{el}}", description="Width", unit="mm"), bounds(gt=0)] = 10.0,
) -> CalculationResults:
    text(id="note", content={shared_text!r})
    return {{"width": width}}
""".lstrip(),
            )
            _write(
                root / "script.svg",
                '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
            )
            _write(
                root / "external.svg",
                '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/a.png"/></svg>',
            )
            _write(
                root / "mismatch.svg",
                '<svg xmlns="http://www.w3.org/2000/svg"><text>unrelated</text></svg>',
            )
            _write(
                root / "clean.svg",
                '<svg xmlns="http://www.w3.org/2000/svg"><text>w<tspan>el</tspan></text></svg>',
            )
            long_prose = " ".join(["assumption"] * 75)
            _write(
                root / "dirty.cso.py",
                f"""
from typing import Annotated, Literal
from _cso_bindings.callee import calculate as run_callee
from cso_python import CalculationResults, bounds, calculation, figure, section, symbol, text

@calculation(id="dirty", title="Dirty", metadata={{"keyOutputs": ["missing_key"]}})
@section(id="dirty", title="Dirty", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{{el}}", description="Element width", unit="mm"), bounds(gt=0, le=100)] = 10.0,
    depth: Annotated[float, symbol(glyph="h_{{el}}", description="Element depth", unit="mm")] = 20.0,
    mode: Annotated[Literal[1, 2], symbol(glyph="m_{{el}}", description="Mode", unit="", comment="Allowed values: 1 or 2")] = 1,
) -> CalculationResults:
    assert depth > 0
    figure(id="f1", path="script.svg", media_type="image/svg+xml", caption="s", alt="s")
    figure(id="f2", path="external.svg", media_type="image/svg+xml", caption="e", alt="e")
    figure(id="f3", path="mismatch.svg", media_type="image/svg+xml", caption="m", alt="m")
    figure(id="f4", path="clean.svg", media_type="image/svg+xml", caption="c", alt="c")
    text(id="t1", content="Valid values are 1 and 2.")
    text(id="t2", content="Width must be positive.")
    text(id="t3", content="Covers thickness up to 100 mm.")
    text(id="t4", content="Here el means element width.")
    text(id="t5", content={long_prose!r})
    text(id="t6", content={shared_text!r})
    area: Annotated[float, symbol(glyph="A_{{el}}", description="Area", unit="mm^2")] = width * depth
    return {{"area": area}}
""".lstrip(),
            )

            res = _run_cli("lint", str(root / "dirty.cso.py"), "--project-root", str(root))
            self.assertEqual(res.returncode, 1)
            payload = json.loads(res.stdout)
            codes = {item["code"] for item in payload["findings"]}
            for expected in (
                "UNKNOWN_KEY_OUTPUT",
                "SVG_NON_PASSIVE",
                "SVG_GLYPH_MISMATCH",
                "SINGLE_PARAM_ASSERT",
                "COMMENT_DUPLICATES_CHOICES",
                "TEXT_DUPLICATES_CHOICES",
                "TEXT_DUPLICATES_BOUNDS",
                "TEXT_GLOSSARY_REDUNDANT",
                "TEXT_OVERSIZED",
                "TEXT_DUPLICATES_CALLEE",
            ):
                self.assertIn(expected, codes, f"Missing {expected} in {sorted(codes)}")
            non_passive = [f for f in payload["findings"] if f["code"] == "SVG_NON_PASSIVE"]
            self.assertEqual(len(non_passive), 2)
            self.assertEqual(payload["counts"]["error"], 3)

            # Warning-only file passes without --strict and fails with --strict.
            _write(
                root / "warn_only.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="warn-only", title="Warn only")
@section(id="warn", title="Warn", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{el}", description="Width", unit="mm")] = 10.0,
) -> CalculationResults:
    assert width > 0
    return {"width": width}
""".lstrip(),
            )
            loose = _run_cli("lint", str(root / "warn_only.cso.py"))
            self.assertEqual(loose.returncode, 0, loose.stdout)
            self.assertTrue(json.loads(loose.stdout)["ok"])
            strict = _run_cli("lint", str(root / "warn_only.cso.py"), "--strict")
            self.assertEqual(strict.returncode, 1, strict.stdout)
            self.assertFalse(json.loads(strict.stdout)["ok"])

            # Broken syntax yields SOURCE_PARSE_ERROR.
            _write(root / "syntax.cso.py", "def oops(:\n")
            broken = _run_cli("lint", str(root / "syntax.cso.py"))
            self.assertEqual(broken.returncode, 1)
            self.assertEqual(
                json.loads(broken.stdout)["findings"][0]["code"], "SOURCE_PARSE_ERROR"
            )

    def test_catalog_and_lint_reuse_root_capture_across_functions_and_files(self) -> None:
        from unittest.mock import patch
        from cso_python.catalog import list_calculations
        from cso_python.linting import lint_target
        from cso_python.source import Capture

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "shared.py",
                """
from typing import Annotated, TypeAlias
from cso_python import symbol

Length: TypeAlias = Annotated[float, symbol(glyph="l_{el}", description="Length", unit="m")]
Area: TypeAlias = Annotated[float, symbol(glyph="A_{el}", description="Area", unit="m^2")]
""".lstrip(),
            )
            _write(
                root / "multi.cso.py",
                """
from cso_python import CalculationResults, calculation, section
from shared import Area, Length

@calculation(id="one", title="One")
@section(id="one", title="One", root=True)
def first(length: Length = 2.0) -> CalculationResults:
    area: Area = length * length
    return {"area": area}

@calculation(id="two", title="Two")
@section(id="two", title="Two", root=True)
def second(length: Length = 3.0) -> CalculationResults:
    area: Area = length * 2.0
    return {"area": area}
""".lstrip(),
            )
            _write(
                root / "other.cso.py",
                """
from cso_python import CalculationResults, calculation, section
from shared import Area, Length

@calculation(id="three", title="Three")
@section(id="three", title="Three", root=True)
def third(length: Length = 4.0) -> CalculationResults:
    area: Area = length * 3.0
    return {"area": area}
""".lstrip(),
            )

            original_uncached = Capture._load_uncached
            loaded_paths: list[Path] = []

            def spy(capture_self, path: Path, location):
                loaded_paths.append(path)
                return original_uncached(capture_self, path, location)

            with patch.object(Capture, "_load_uncached", spy):
                listed = list_calculations(root, project_root=root)
            self.assertTrue(listed["ok"])
            self.assertEqual(len(listed["calculations"]), 3)
            # Each file (shared.py, multi.cso.py, other.cso.py) is parsed once across all functions.
            self.assertEqual(len(loaded_paths), 3)

            loaded_paths.clear()
            with patch.object(Capture, "_load_uncached", spy):
                linted = lint_target(root, project_root=root)
            self.assertTrue(linted["ok"])
            self.assertEqual(len(loaded_paths), 3)

    def test_catalog_and_lint_cli_return_json_error_for_file_project_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            not_a_dir = root / "not_a_dir.txt"
            _write(not_a_dir, "plain file\n")
            calc = root / "calc.cso.py"
            _write(
                calc,
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="sample", title="Sample")
@section(id="sample", title="Sample", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")] = 1.0,
) -> CalculationResults:
    return {"x": x}
""".lstrip(),
            )

            list_res = _run_cli("catalog", "list", str(root), "--project-root", str(not_a_dir))
            self.assertEqual(list_res.returncode, 2, list_res.stderr)
            self.assertEqual(list_res.stderr, "")
            list_payload = json.loads(list_res.stdout)
            self.assertFalse(list_payload["ok"])
            self.assertEqual(list_payload["diagnostics"][0]["code"], "INVALID_PROJECT_ROOT")

            lint_res = _run_cli("lint", str(calc), "--project-root", str(not_a_dir))
            self.assertEqual(lint_res.returncode, 2, lint_res.stderr)
            self.assertEqual(lint_res.stderr, "")
            lint_payload = json.loads(lint_res.stdout)
            self.assertFalse(lint_payload["ok"])
            self.assertEqual(lint_payload["diagnostics"][0]["code"], "INVALID_PROJECT_ROOT")

    def test_lint_flags_small_conditional_tables_and_excessive_or_uncurated_key_outputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(
                root / "small_table.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="small-table", title="Small table")
@section(id="small-table", title="Small table", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x_{el}", description="Input", unit="mm")] = 10.0,
) -> CalculationResults:
    two_branch: Annotated[
        float,
        symbol(glyph="a_{el}", description="Two branch", unit="", conditional="table"),
    ] = 1.0 if x <= 10.0 else 2.0
    four_branch: Annotated[
        float,
        symbol(glyph="b_{el}", description="Four branch", unit="", conditional="table"),
    ] = 1.0 if x <= 10.0 else 2.0 if x <= 20.0 else 3.0 if x <= 30.0 else 4.0
    five_branch: Annotated[
        float,
        symbol(glyph="c_{el}", description="Five branch", unit="", conditional="table"),
    ] = (
        1.0
        if x <= 10.0
        else 2.0
        if x <= 20.0
        else 3.0
        if x <= 30.0
        else 4.0
        if x <= 40.0
        else 5.0
    )
    brace_small: Annotated[
        float,
        symbol(glyph="d_{el}", description="Brace small", unit=""),
    ] = 1.0 if x <= 10.0 else 2.0
    return {
        "two_branch": two_branch,
        "four_branch": four_branch,
        "five_branch": five_branch,
        "brace_small": brace_small,
    }
""".lstrip(),
            )
            res = _run_cli("lint", str(root / "small_table.cso.py"), "--strict")
            self.assertEqual(res.returncode, 1, res.stdout)
            payload = json.loads(res.stdout)
            small_findings = [
                f for f in payload["findings"] if f["code"] == "CONDITIONAL_TABLE_TOO_SMALL"
            ]
            self.assertEqual(len(small_findings), 2, payload["findings"])
            self.assertIn("two_branch", small_findings[0]["message"])
            self.assertIn("four_branch", small_findings[1]["message"])

            _write(
                root / "excessive_keys.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(
    id="excessive-keys",
    title="Excessive keys",
    metadata={"keyOutputs": ["a", "b", "c", "d", "e"]},
)
@section(id="excessive-keys", title="Excessive keys", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x_{el}", description="Input", unit="mm")] = 10.0,
) -> CalculationResults:
    a: Annotated[float, symbol(glyph="a_{el}", description="A", unit="mm")] = x + 1.0
    b: Annotated[float, symbol(glyph="b_{el}", description="B", unit="mm")] = x + 2.0
    c: Annotated[float, symbol(glyph="c_{el}", description="C", unit="mm")] = x + 3.0
    d: Annotated[float, symbol(glyph="d_{el}", description="D", unit="mm")] = x + 4.0
    e: Annotated[float, symbol(glyph="e_{el}", description="E", unit="mm")] = x + 5.0
    return {"a": a, "b": b, "c": c, "d": d, "e": e}
""".lstrip(),
            )
            res_ex = _run_cli("lint", str(root / "excessive_keys.cso.py"), "--strict")
            self.assertEqual(res_ex.returncode, 1, res_ex.stdout)
            codes_ex = [f["code"] for f in json.loads(res_ex.stdout)["findings"]]
            self.assertEqual(codes_ex, ["KEY_OUTPUTS_EXCESSIVE"])

            _write(
                root / "uncurated_keys.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="uncurated-keys", title="Uncurated keys")
@section(id="uncurated-keys", title="Uncurated keys", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x_{el}", description="Input", unit="mm")] = 10.0,
) -> CalculationResults:
    a: Annotated[float, symbol(glyph="a_{el}", description="A", unit="mm")] = x + 1.0
    b: Annotated[float, symbol(glyph="b_{el}", description="B", unit="mm")] = x + 2.0
    c: Annotated[float, symbol(glyph="c_{el}", description="C", unit="mm")] = x + 3.0
    d: Annotated[float, symbol(glyph="d_{el}", description="D", unit="mm")] = x + 4.0
    e: Annotated[float, symbol(glyph="e_{el}", description="E", unit="mm")] = x + 5.0
    return {"a": a, "b": b, "c": c, "d": d, "e": e}
""".lstrip(),
            )
            res_unc = _run_cli("lint", str(root / "uncurated_keys.cso.py"), "--strict")
            self.assertEqual(res_unc.returncode, 1, res_unc.stdout)
            codes_unc = [f["code"] for f in json.loads(res_unc.stdout)["findings"]]
            self.assertEqual(codes_unc, ["KEY_OUTPUTS_UNCURATED"])

            _write(
                root / "curated_keys.cso.py",
                """
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(
    id="curated-keys",
    title="Curated keys",
    metadata={"keyOutputs": ["a", "b", "c", "d"]},
)
@section(id="curated-keys", title="Curated keys", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x_{el}", description="Input", unit="mm")] = 10.0,
) -> CalculationResults:
    a: Annotated[float, symbol(glyph="a_{el}", description="A", unit="mm")] = x + 1.0
    b: Annotated[float, symbol(glyph="b_{el}", description="B", unit="mm")] = x + 2.0
    c: Annotated[float, symbol(glyph="c_{el}", description="C", unit="mm")] = x + 3.0
    d: Annotated[float, symbol(glyph="d_{el}", description="D", unit="mm")] = x + 4.0
    e: Annotated[float, symbol(glyph="e_{el}", description="E", unit="mm")] = x + 5.0
    return {"a": a, "b": b, "c": c, "d": d, "e": e}
""".lstrip(),
            )
            res_ok = _run_cli("lint", str(root / "curated_keys.cso.py"), "--strict")
            self.assertEqual(res_ok.returncode, 0, res_ok.stdout)
            self.assertEqual(json.loads(res_ok.stdout)["findings"], [])
