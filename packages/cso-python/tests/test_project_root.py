from __future__ import annotations

import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from cso_python.artifact_plan import artifact_plan_from_argv
from cso_python.describe import describe
from cso_python.execution import execute


LEAF_SOURCE = """\
from typing import Annotated
from cso_python import CalculationResults, calculation, figure, section, symbol

@calculation(id="leaf", title="Leaf")
@section(id="leaf", title="Leaf", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{l}", description="Width", unit="m")] = 2.0,
) -> CalculationResults:
    figure(id="fig", path="diagram.svg", media_type="image/svg+xml", caption="Leaf", alt="Leaf")
    area: Annotated[float, symbol(glyph="A_{l}", description="Area", unit="m^2")] = width * width
    return {"area": area}
"""

NESTED_PARENT_SOURCE = """\
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol
from _cso_bindings.shared.leaf import calculate as leaf_calc

@calculation(id="parent", title="Parent")
@section(id="parent", title="Parent", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{p}", description="Width", unit="m")] = 3.0,
) -> CalculationResults:
    part = leaf_calc(width=width)
    doubled: Annotated[float, symbol(glyph="A_{p}", description="Doubled", unit="m^2")] = 2.0 * part["area"]
    return {"doubled": doubled}
"""

SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>\n'


def _run_cli(*args: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", "-m", "cso_python", *args],
        cwd=cwd,
        text=True,
        capture_output=True,
        check=False,
    )


class ProjectRootTest(unittest.TestCase):
    def _make_tree(self, base: Path) -> tuple[Path, Path, Path]:
        project = base / "calculations"
        shared = project / "shared"
        theme = project / "theme" / "nested"
        shared.mkdir(parents=True)
        theme.mkdir(parents=True)
        leaf = shared / "leaf.cso.py"
        leaf.write_text(LEAF_SOURCE, encoding="utf-8")
        (shared / "diagram.svg").write_text(SVG, encoding="utf-8")
        parent = theme / "parent.cso.py"
        parent.write_text(NESTED_PARENT_SOURCE, encoding="utf-8")
        generated = _run_cli("bindings", str(project), cwd=base)
        self.assertEqual(generated.returncode, 0, generated.stdout + generated.stderr)
        return project, leaf, parent

    def test_nested_parent_resolves_siblings_and_assets_with_project_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            project, leaf, parent = self._make_tree(base)

            without = execute(parent, "calculate", {})
            self.assertFalse(without["ok"])
            self.assertEqual(without["diagnostics"][0]["code"], "INVALID_DEPENDENCY_PATH")

            desc = describe(parent, "calculate", root=project)
            self.assertTrue(desc["ok"], desc)
            self.assertEqual(desc["definition"]["entryModuleId"], "theme/nested/parent.cso.py")

            ran = _run_cli(
                "execute",
                str(parent),
                "--function",
                "calculate",
                "--project-root",
                str(project),
                cwd=base,
            )
            self.assertEqual(ran.returncode, 0, ran.stdout + ran.stderr)
            payload = json.loads(ran.stdout)
            self.assertTrue(payload["ok"], payload)
            self.assertEqual(payload["execution"]["entry"]["moduleId"], "theme/nested/parent.cso.py")
            self.assertEqual(
                payload["execution"]["sourceClosureHash"],
                desc["definition"]["sourceClosureHash"],
            )
            self.assertEqual(
                payload["execution"]["authoring"]["outputs"][0]["value"],
                18.0,
            )
            self.assertEqual(
                payload["execution"]["assets"][0]["moduleId"],
                "shared/leaf.cso.py",
            )

            # Leaf without project_root keeps unchanged entry-relative moduleId.
            leaf_ran = execute(leaf, "calculate", {})
            self.assertTrue(leaf_ran["ok"], leaf_ran)
            self.assertEqual(leaf_ran["execution"]["entry"]["moduleId"], "leaf.cso.py")

            # Generated nested binding executes directly in ordinary Python.
            env = {**os.environ, "PYTHONPATH": str(project)}
            direct = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    "from _cso_bindings.theme.nested.parent import calculate; "
                    "import json; print(json.dumps(calculate(width=4.0)))",
                ],
                cwd=base,
                env=env,
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(direct.returncode, 0, direct.stdout + direct.stderr)
            self.assertEqual(json.loads(direct.stdout), {"doubled": 32.0})

    def test_rejects_invalid_and_duplicate_project_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            project, leaf, parent = self._make_tree(base)
            outside = base / "outside"
            outside.mkdir()
            not_dir = base / "file.txt"
            not_dir.write_text("x", encoding="utf-8")

            for bad_root in (base / "missing", not_dir, outside):
                with self.subTest(bad_root=bad_root.name):
                    res = _run_cli(
                        "execute",
                        str(parent),
                        "--function",
                        "calculate",
                        "--project-root",
                        str(bad_root),
                        cwd=base,
                    )
                    self.assertEqual(res.returncode, 2, res.stdout)
                    self.assertEqual(
                        json.loads(res.stdout)["diagnostics"][0]["code"],
                        "INVALID_PROJECT_ROOT",
                    )

            for cmd in ("execute", "describe"):
                dup = _run_cli(
                    cmd,
                    str(leaf),
                    "--function",
                    "calculate",
                    "--project-root",
                    str(project),
                    "--project-root",
                    str(project),
                    cwd=base,
                )
                self.assertEqual(dup.returncode, 2, dup.stdout)
                self.assertEqual(
                    json.loads(dup.stdout)["diagnostics"][0]["code"],
                    "DUPLICATE_OPTION",
                )

            dup_plan = _run_cli(
                "artifact-plan",
                str(leaf),
                "--function",
                "calculate",
                "--project-root",
                str(project),
                "--project-root",
                str(project),
                cwd=base,
            )
            self.assertEqual(dup_plan.returncode, 2)
            self.assertEqual(
                json.loads(dup_plan.stderr)["diagnostics"][0]["code"],
                "DUPLICATE_OPTION",
            )

    def test_rejects_escaping_symlink_and_widened_handle_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            project = base / "project"
            sub = project / "sub"
            outside = base / "outside"
            sub.mkdir(parents=True)
            outside.mkdir()
            secret = outside / "secret.cso.py"
            secret.write_text(
                'from typing import Annotated\n'
                'from cso_python import CalculationResults, calculation, section, symbol\n'
                '@calculation(id="s", title="S")\n'
                '@section(id="s", title="S", root=True)\n'
                'def f() -> CalculationResults:\n'
                '    x: Annotated[float, symbol(glyph="x", description="x", unit="")] = 1.0\n'
                '    return {"x": x}\n',
                encoding="utf-8",
            )
            link = project / "secret.cso.py"
            try:
                os.symlink(secret, link)
            except OSError:
                self.skipTest("symlinks unavailable")
            res = execute(link, "f", {}, root=project)
            self.assertFalse(res["ok"])
            self.assertEqual(res["diagnostics"][0]["code"], "INVALID_PROJECT_ROOT")

            # A child handle cannot declare root above Capture.root.
            caller = sub / "caller.cso.py"
            caller.write_text(
                'from cso_python import CalculationResults, calculation, load_calculation, section\n'
                'child = load_calculation("child.cso.py", function="g", project_root="../..")\n'
                '@calculation(id="c", title="C")\n'
                '@section(id="c", title="C", root=True)\n'
                'def f() -> CalculationResults:\n'
                '    return child()\n',
                encoding="utf-8",
            )
            (sub / "child.cso.py").write_text(
                'from typing import Annotated\n'
                'from cso_python import CalculationResults, calculation, section, symbol\n'
                '@calculation(id="g", title="G")\n'
                '@section(id="g", title="G", root=True)\n'
                'def g() -> CalculationResults:\n'
                '    x: Annotated[float, symbol(glyph="x", description="x", unit="")] = 1.0\n'
                '    return {"x": x}\n',
                encoding="utf-8",
            )
            widened = execute(caller, "f", {}, root=project)
            self.assertFalse(widened["ok"])
            self.assertEqual(widened["diagnostics"][0]["code"], "INVALID_DEPENDENCY_PATH")

    def test_artifact_plan_accepts_project_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            project = base / "calc"
            sub = project / "sub"
            sub.mkdir(parents=True)
            src = sub / "pure.cso.py"
            src.write_text(
                'from typing import Annotated\n'
                'from cso_python import calculation, section, symbol\n'
                '@calculation(id="p", title="P")\n'
                '@section(title="P", root=True)\n'
                'def f(x: Annotated[float, symbol(glyph="x", description="x", unit="")] = 2.0):\n'
                '    y: Annotated[float, symbol(glyph="y", description="y", unit="")] = x * 3.0\n'
                '    return {"y": y}\n',
                encoding="utf-8",
            )
            res = _run_cli(
                "artifact-plan",
                str(src),
                "--function",
                "f",
                "--project-root",
                str(project),
                cwd=base,
            )
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertTrue(json.loads(res.stdout)["ok"])
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(
                    artifact_plan_from_argv(
                        [
                            str(src),
                            "--function",
                            "f",
                            "--project-root",
                            str(base / "nope"),
                        ]
                    ),
                    2,
                )


if __name__ == "__main__":
    unittest.main()
