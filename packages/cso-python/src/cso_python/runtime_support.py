"""Shared lightweight runtime utilities decoupled from the legacy exporter."""

from __future__ import annotations

import hashlib
import importlib.metadata
import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager, redirect_stdout


def derived_section_id(source_id: str, function_name: str, title: str) -> str:
    digest = hashlib.sha1(
        f"{source_id}:{function_name}:{title}".encode("utf-8")
    ).hexdigest()
    return f"wss{digest[:10]}"


def package_version() -> str:
    try:
        return importlib.metadata.version("cs-object")
    except importlib.metadata.PackageNotFoundError:
        return "bundled"


@contextmanager
def authored_output_to_stderr() -> Iterator[None]:
    original_stdout = sys.stdout
    original_stdout.flush()
    saved_stdout = os.dup(1)
    try:
        os.dup2(2, 1)
        with redirect_stdout(sys.stderr):
            try:
                yield
            finally:
                original_stdout.flush()
    finally:
        try:
            os.dup2(saved_stdout, 1)
        finally:
            os.close(saved_stdout)
