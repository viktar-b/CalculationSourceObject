"""Verify modern Python modules and non-export CLI commands never import legacy exporter.py."""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from cso_python import exporter, runtime_support


SAMPLE_CALC = """\
from typing import Annotated
from cso_python import CalculationResults, calculation, section, symbol

@calculation(id="sample", title="Sample")
@section(id="sample", title="Sample", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{el}", description="Width", unit="m")] = 2.0,
) -> CalculationResults:
    area: Annotated[float, symbol(glyph="A_{el}", description="Area", unit="m^2")] = width * width
    return {"area": area}
"""


class ExporterDecouplingTest(unittest.TestCase):
    def _run_isolated(self, script: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-I", "-c", script],
            text=True,
            capture_output=True,
            check=False,
        )

    def test_modern_modules_do_not_import_legacy_exporter(self) -> None:
        modules = (
            "cso_python",
            "cso_python.execution",
            "cso_python.planner",
            "cso_python.describe",
            "cso_python.bindings",
            "cso_python.catalog",
            "cso_python.linting",
            "cso_python.guidance",
            "cso_python.artifact_plan",
            "cso_python.source_plan",
            "cso_python.comparison",
        )
        script = (
            "import importlib, sys\n"
            f"for name in {modules!r}:\n"
            "    importlib.import_module(name)\n"
            "    assert 'cso_python.exporter' not in sys.modules, f'{name} imported exporter'\n"
        )
        result = self._run_isolated(script)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)

    def test_non_export_cli_commands_never_import_legacy_exporter(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cso-decouple-") as tmp:
            root = Path(tmp)
            source = root / "sample.cso.py"
            source.write_text(SAMPLE_CALC, encoding="utf-8")

            commands: list[list[str]] = [
                ["execute", str(source), "--function", "calculate"],
                ["describe", str(source), "--function", "calculate"],
                ["bindings", str(root)],
                ["catalog", "list", str(root)],
                ["lint", str(source)],
                ["authoring", "--list"],
                ["artifact-plan", str(source), "--function", "calculate"],
            ]
            for argv in commands:
                with self.subTest(command=argv[0]):
                    script = (
                        "import sys\n"
                        "from cso_python.__main__ import main\n"
                        "assert 'cso_python.exporter' not in sys.modules\n"
                        f"code = main({argv!r})\n"
                        "assert code == 0, f'exit {code}'\n"
                        f"assert 'cso_python.exporter' not in sys.modules, {f'command {argv[0]} imported exporter'!r}\n"
                    )
                    result = self._run_isolated(script)
                    self.assertEqual(result.returncode, 0, result.stderr + result.stdout)

    def test_exporter_reexports_runtime_support_helpers_for_backwards_compatibility(
        self,
    ) -> None:
        self.assertIs(exporter.derived_section_id, runtime_support.derived_section_id)
        self.assertIs(
            exporter.authored_output_to_stderr,
            runtime_support.authored_output_to_stderr,
        )


if __name__ == "__main__":
    unittest.main()
