"""Run the CSO authoring kit from its ZIP file or an extracted directory."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import venv
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
RUNTIME_FILES = ("artifact-cli.mjs", "browser/artifact.js", "browser/artifact.css")


def runtime_directory(work: Path) -> Path:
    if ROOT.is_dir():
        return ROOT
    with ZipFile(ROOT) as archive:
        for filename in RUNTIME_FILES:
            archive.extract(filename, work)
    return work


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("guide", help="Print the bundled artifact authoring guide.")
    build = commands.add_parser("build", help="Export calculations to one HTML file.")
    build.add_argument("source", help="A .cso.py calculation or the project's reports.json.")
    build.add_argument("--function", help="Entry function for a single .cso.py source.")
    build.add_argument("--out", required=True)
    args = parser.parse_args()
    if args.command == "guide":
        if ROOT.is_dir():
            guide = (ROOT / "artifact-authoring.md").read_bytes()
        else:
            with ZipFile(ROOT) as archive:
                guide = archive.read("artifact-authoring.md")
        sys.stdout.buffer.write(guide)
        return 0

    node = shutil.which("node")
    if node is None:
        parser.exit(1, "The authoring environment needs Node.js to build the HTML.\n")
    # The CLI runs its Python subprocess in isolated mode. Put the kit on that
    # interpreter's site path without pip, registry access, or a global install.
    with tempfile.TemporaryDirectory(prefix="cso-artifact-") as temp:
        work = Path(temp)
        env_path = work / "venv"
        venv.EnvBuilder(with_pip=False, symlinks=os.name != "nt").create(env_path)
        python = env_path / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        site_path = subprocess.check_output(
            [python, "-I", "-c", "import sysconfig;print(sysconfig.get_path('purelib'))"],
            text=True,
        ).strip()
        (Path(site_path) / "cso-artifact.pth").write_text(str(ROOT) + "\n", encoding="utf-8")
        runtime = runtime_directory(work)
        function_args = ["--function", args.function] if args.function is not None else []
        return subprocess.run(
            [node, runtime / "artifact-cli.mjs", args.source, *function_args, "--out", args.out],
            env={**os.environ, "PYTHON": str(python)},
        ).returncode


if __name__ == "__main__":
    sys.exit(main())
