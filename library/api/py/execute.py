"""Authenticated Vercel Python runtime for executing bundled CSO library calculations."""

from __future__ import annotations

import contextlib
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any

LIBRARY_ROOT = Path(__file__).resolve().parents[2]
VENDOR_DIR = LIBRARY_ROOT / "api" / "_py_vendor"
if str(VENDOR_DIR) not in sys.path:
    sys.path.insert(0, str(VENDOR_DIR))

from cso_python.execution import (  # noqa: E402
    Execution,
    _is_collectable_batch_row_error,
    _parse_raw_numeric_token,
    _reject_json_constant,
    execute,
)
from cso_python.source import SourceError, number  # noqa: E402

MAX_REQUEST_BODY_BYTES = 5 * 1024 * 1024
_JSON_ENCODER = json.JSONEncoder(
    ensure_ascii=False, separators=(",", ":"), allow_nan=False
).encode


def _load_reports() -> dict[str, dict[str, Any]]:
    manifest_path = LIBRARY_ROOT / "reports.json"
    entries = json.loads(manifest_path.read_text("utf-8"))
    by_id: dict[str, dict[str, Any]] = {}
    for entry in entries:
        report_id = entry.get("id")
        if isinstance(report_id, str):
            by_id[report_id] = entry
    return by_id


REPORTS_BY_ID = _load_reports()


def _parse_inputs(
    raw_inputs: Any, raw_tokens: Any
) -> dict[str, int | float]:
    if not isinstance(raw_inputs, dict):
        raise SourceError("INVALID_INPUTS", "inputs must be an object", stage="usage")
    if raw_tokens is not None and not isinstance(raw_tokens, dict):
        raise SourceError(
            "INVALID_INPUTS", "inputTokens must be an object", stage="usage"
        )
    if raw_tokens is not None:
        extra_tokens = set(raw_tokens.keys()) - set(raw_inputs.keys())
        if extra_tokens:
            raise SourceError(
                "INVALID_INPUTS",
                f"inputTokens contains unknown parameter(s): {sorted(extra_tokens)}",
                stage="usage",
            )
    parsed: dict[str, int | float] = {}
    for name, raw_val in raw_inputs.items():
        if type(name) is not str or not name.isidentifier():
            raise SourceError(
                "INVALID_INPUTS", f"Invalid parameter {name!r}", stage="usage"
            )
        if raw_tokens is not None and name in raw_tokens:
            parsed_val = _parse_raw_numeric_token(raw_tokens[name], name)
            if type(raw_val) not in (int, float) or parsed_val != raw_val:
                raise SourceError(
                    "INVALID_INPUTS",
                    f"inputTokens[{name!r}] does not match inputs[{name!r}]",
                    stage="usage",
                )
            parsed[name] = parsed_val
        else:
            parsed[name] = number(raw_val, stage="usage")
    return parsed


def _resolve_target(report_id: Any) -> tuple[Path, str, Path | None]:
    if not isinstance(report_id, str) or report_id not in REPORTS_BY_ID:
        raise KeyError("Unknown report ID")
    entry = REPORTS_BY_ID[report_id]
    source = (LIBRARY_ROOT / entry["source"]).resolve()
    project_root_rel = entry.get("projectRoot")
    project_root = (
        (LIBRARY_ROOT / project_root_rel).resolve()
        if isinstance(project_root_rel, str) and project_root_rel
        else None
    )
    return source, str(entry["function"]), project_root


def _run_single(payload: dict[str, Any]) -> tuple[int, str, bytes]:
    try:
        source, function_name, project_root = _resolve_target(payload.get("reportId"))
    except KeyError:
        return (
            404,
            "application/json; charset=utf-8",
            _JSON_ENCODER({"error": "Unknown report"}).encode("utf-8"),
        )
    try:
        inputs = _parse_inputs(
            payload.get("inputs", {}), payload.get("inputTokens")
        )
        with contextlib.redirect_stdout(sys.stderr):
            response = execute(
                source,
                function_name,
                inputs,
                supports_external=True,
                supports_booleans=True,
                root=project_root,
            )
    except (SourceError, ValueError) as error:
        diagnostic = (
            error.diagnostic
            if isinstance(error, SourceError)
            else {"code": "INVALID_INPUTS", "message": str(error), "stage": "usage"}
        )
        response = {
            "protocolVersion": "2",
            "ok": False,
            "diagnostics": [diagnostic],
        }
    return (
        200,
        "application/json; charset=utf-8",
        _JSON_ENCODER(response).encode("utf-8"),
    )


def _run_batch(payload: dict[str, Any]) -> tuple[int, str, bytes]:
    try:
        source, function_name, project_root = _resolve_target(payload.get("reportId"))
    except KeyError:
        return (
            404,
            "application/json; charset=utf-8",
            _JSON_ENCODER({"error": "Unknown report"}).encode("utf-8"),
        )

    lines: list[str] = []

    def emit(frame: dict[str, Any]) -> None:
        lines.append(_JSON_ENCODER(frame))

    try:
        raw_rows = payload.get("rows")
        if not isinstance(raw_rows, list):
            raise SourceError("INVALID_INPUTS", "rows must be an array", stage="usage")
        on_error = payload.get("onError", "collect")
        if on_error not in ("collect", "fail-fast"):
            raise SourceError(
                "INVALID_INPUTS",
                'onError must be "collect" or "fail-fast"',
                stage="usage",
            )
        parsed_rows: list[tuple[int, dict[str, int | float]]] = []
        for idx, item in enumerate(raw_rows):
            if not isinstance(item, dict):
                raise SourceError(
                    "INVALID_INPUTS", f"Row {idx} must be an object", stage="usage"
                )
            row_index = item.get("row")
            if type(row_index) is not int or row_index < 0:
                raise SourceError(
                    "INVALID_INPUTS",
                    f"Row {idx} must include a non-negative integer row index",
                    stage="usage",
                )
            row_inputs = _parse_inputs(
                item.get("inputs", {}), item.get("inputTokens")
            )
            parsed_rows.append((row_index, row_inputs))

        with contextlib.redirect_stdout(sys.stderr):
            engine = Execution(
                source,
                function_name,
                {},
                supports_external=True,
                supports_booleans=True,
                root=project_root,
                batch=True,
            )
            emit(
                {
                    "kind": "header",
                    "sourceClosureHash": engine.planner.capture.closure_hash(),
                }
            )
            can_fast_packed = not engine.has_comparisons and not engine.has_external
            base_emitted = False
            base_supplied_keys: frozenset[str] = frozenset()
            for row_index, row_inputs in parsed_rows:
                row_supplied_keys = frozenset(row_inputs.keys())
                fast_row = base_emitted and can_fast_packed
                try:
                    engine.run_batch_row(row_inputs, fast_packed=fast_row)
                    if not base_emitted:
                        row_frame: dict[str, Any] = {
                            "kind": "base",
                            "row": row_index,
                            "response": engine.build_response(),
                        }
                    else:
                        row_frame = {
                            "kind": "packed_delta",
                            "row": row_index,
                            "delta": engine.build_packed_row_delta(
                                row_supplied_keys, base_supplied_keys
                            ),
                        }
                except SourceError as error:
                    engine._reset_run_state(fast_only=fast_row)
                    diagnostics = [error.diagnostic, *error.additional_diagnostics]
                    if _is_collectable_batch_row_error(error):
                        emit(
                            {
                                "kind": "row_error",
                                "row": row_index,
                                "diagnostics": diagnostics,
                            }
                        )
                        if on_error == "fail-fast":
                            break
                        continue
                    emit(
                        {
                            "kind": "error",
                            "row": row_index,
                            "diagnostics": diagnostics,
                        }
                    )
                    return (
                        200,
                        "application/x-ndjson; charset=utf-8",
                        ("\n".join(lines) + "\n").encode("utf-8"),
                    )
                emit(row_frame)
                if not base_emitted:
                    base_emitted = True
                    base_supplied_keys = row_supplied_keys
                    engine.prepare_packed_layout()
            emit({"kind": "done", "unchanged": engine.unchanged()})
    except (SourceError, OSError, ValueError, UnicodeError, RuntimeError) as error:
        diagnostic = (
            error.diagnostic
            if isinstance(error, SourceError)
            else {
                "code": "SOURCE_READ_FAILED",
                "message": str(error),
                "stage": "source",
            }
        )
        diagnostics = [
            diagnostic,
            *(
                error.additional_diagnostics
                if isinstance(error, SourceError)
                else []
            ),
        ]
        emit({"kind": "error", "diagnostics": diagnostics})

    return (
        200,
        "application/x-ndjson; charset=utf-8",
        ("\n".join(lines) + "\n").encode("utf-8"),
    )


def _authorize(headers: Any) -> tuple[bool, int]:
    expected = os.environ.get("CSO_INTERNAL_SECRET", "")
    if not expected:
        return False, 503
    provided = headers.get("x-cso-internal-secret") or ""
    if not provided or not hmac.compare_digest(provided, expected):
        return False, 404
    return True, 200


class handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _send(self, status: int, content_type: str, body: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _reject_unauthenticated(self) -> None:
        self._send(
            404,
            "application/json; charset=utf-8",
            b'{"error":"Not found"}',
        )

    def do_GET(self) -> None:
        self._reject_unauthenticated()

    def do_OPTIONS(self) -> None:
        self._reject_unauthenticated()

    def do_POST(self) -> None:
        authorized, reject_status = _authorize(self.headers)
        if not authorized:
            message = (
                b'{"error":"Internal runtime not configured"}'
                if reject_status == 503
                else b'{"error":"Not found"}'
            )
            self._send(reject_status, "application/json; charset=utf-8", message)
            return

        content_length_raw = self.headers.get("Content-Length")
        try:
            content_length = int(content_length_raw or "0")
        except ValueError:
            self._send(
                400,
                "application/json; charset=utf-8",
                b'{"error":"Invalid Content-Length"}',
            )
            return
        if content_length <= 0 or content_length > MAX_REQUEST_BODY_BYTES:
            self._send(
                413 if content_length > MAX_REQUEST_BODY_BYTES else 400,
                "application/json; charset=utf-8",
                b'{"error":"Invalid request body size"}',
            )
            return

        raw_body = self.rfile.read(content_length)
        try:
            payload = json.loads(
                raw_body.decode("utf-8"), parse_constant=_reject_json_constant
            )
        except (SourceError, UnicodeDecodeError, json.JSONDecodeError):
            self._send(
                400,
                "application/json; charset=utf-8",
                b'{"error":"Request body must be valid UTF-8 JSON"}',
            )
            return

        if not isinstance(payload, dict):
            self._send(
                400,
                "application/json; charset=utf-8",
                b'{"error":"Request body must be a JSON object"}',
            )
            return

        mode = payload.get("mode", "execute")
        if mode == "execute":
            status, content_type, body = _run_single(payload)
            self._send(status, content_type, body)
            return
        if mode == "batch":
            status, content_type, body = _run_batch(payload)
            self._send(status, content_type, body)
            return

        self._send(
            400,
            "application/json; charset=utf-8",
            b'{"error":"Unsupported execution mode"}',
        )
