"""Assemble the same Python wheel and compiled CLI used by the editable HTML exporter."""

from __future__ import annotations

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheel", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.out.parent) as temp:
        archive_path = Path(temp) / "kit.zip"
        with ZipFile(archive_path, "w", compression=ZIP_DEFLATED) as kit:
            with ZipFile(args.wheel) as wheel:
                for name in wheel.namelist():
                    kit.writestr(name, wheel.read(name))
            kit.write(ROOT / "scripts/artifact-kit/__main__.py", "__main__.py")
            kit.write(ROOT / "docs/artifact-authoring.md", "artifact-authoring.md")
            for name in ("artifact-cli.mjs", "browser/artifact.js", "browser/artifact.css"):
                kit.write(ROOT / "packages/cso-cli/dist" / name, name)
            for name in ("LICENSE", "NOTICE"):
                kit.write(ROOT / name, name)
        archive_path.replace(args.out)


if __name__ == "__main__":
    main()
