# Calculation CLI

`cso verify` captures one Python execution and independently checks its formulas.
`cso html` and `cso pdf` verify that same execution before preparing a document.
`cso bindings` generates typed calculation handles. `cso authoring`, `cso calc`,
`cso lint`, and `cso render-pages` export or verify the authoring contract and
downstream `.agents/skills/` (`--out-dir . --check`), discover/scaffold/check
calculations, run static quality checks, and rasterize PDF pages to PNG.
`dev-export` and `dev-render` retain the unverified development paths.

`dev-render` is a math-only preview. It omits standalone text, figures, methods,
tables and unknown document items, and warns on stderr when these are present.
Assumptions and reference text therefore require `cso html` or `cso pdf` for a
complete report. The omission warning is separate from the command's unverified
numerical status; a successful development render establishes neither numerical
verification nor full document retention.

## Run

Follow [setup](../../docs/development.md#setup). In the workspace use
`node packages/cso-cli/dist/cli.js`; an installed consumer uses `cso`.
`PYTHON` selects the interpreter with the installed `cs-object` wheel.

```sh
cso bindings examples/two-panel
cso verify examples/two-panel/estimate.cso.py \
  --function estimate --input width=2 --reference examples/two-panel/reference.json --format json
cso html examples/two-panel/estimate.cso.py \
  --function estimate --input width=2 --out output/panels.html --check-layout --format json
cso pdf examples/two-panel/estimate.cso.py \
  --function estimate --input width=2 --reference examples/two-panel/reference.json \
  --out output/panels.pdf --format json
```

Use `cso <command> --help` for current options. Source, reference and output paths
resolve against the invoking directory. Repeat `--input name=value` for distinct
parameters. Duplicate/unknown inputs and invalid numeric values are usage errors.
The [argument parser](src/verified-arguments.ts) is authoritative for syntax.

Verified commands write one structured JSON report to stdout and operational
messages to stderr. Exit 0 means success, 1 means verification/generation failure,
and 2 means invalid usage. Reports retain known source hashes, function, inputs,
versions and diagnostics; successful HTML/PDF reports include output path and hash.
Unknown provenance is not fabricated. See [report schemas](../../packages/cso-core/src/contracts/reports.ts).

### PowerShell 5.1 and 7

Complete [repository setup](../../docs/development.md#setup), then run these
commands from its root. They use the local CLI wrapper and the installed wheel
in `.venv`. A generated project's corresponding commands are in its `authoring.md`.

<!-- docs:canonical-report:start -->
```powershell
$env:PYTHON = Join-Path $PWD '.venv\Scripts\python.exe'
$cso = Join-Path $PWD 'packages\cso-cli\dist\cli.js'
$source = Join-Path $PWD 'examples\two-panel\estimate.cso.py'
$reference = Join-Path $PWD 'examples\two-panel\reference.json'
& node.exe $cso bindings (Join-Path $PWD 'examples\two-panel')
if ($LASTEXITCODE -ne 0) { throw 'Binding generation failed.' }
& node.exe $cso verify $source --function estimate --input width=2 --reference $reference --format json
if ($LASTEXITCODE -ne 0) { throw 'Calculation verification failed.' }
New-Item -ItemType Directory -Force (Join-Path $PWD 'output') | Out-Null
& node.exe $cso html $source --function estimate --input width=2 --reference $reference --out (Join-Path $PWD 'output\panels.html') --check-layout --format json
if ($LASTEXITCODE -ne 0) { throw 'Checked HTML generation failed.' }
& node.exe $cso pdf $source --function estimate --input width=2 --reference $reference --out (Join-Path $PWD 'output\panels.pdf') --format json
if ($LASTEXITCODE -ne 0) { throw 'PDF generation failed.' }
```
<!-- docs:canonical-report:end -->

Keep `PYTHON` as one executable path and invoke path variables with `&`.
For a standalone install, point it at the environment containing `cs-object`.
Use `--input name=value` to avoid shell-dependent JSON quoting.
If you save stdout, select UTF-8 explicitly; the generated project's
[reference recipe](../create-cs-object/template/references/README.md#bind-an-independent-case)
shows a PowerShell 5.1/7 capture and BOM-free UTF-8/LF write. Do not use
PowerShell 5.1 redirection to write source or JSON files.

## Numerical checks

[verifyExecution](../../packages/cso-core/src/verification/verify.ts) checks inputs,
constants, formulas, caches and v2 public outputs. It evaluates formulas without
using cached results as operands and compares them with actual Python observations.
Hidden documented intermediates remain covered. V1 has no public-output evidence,
so its output check is not applicable.

The [numeric implementation](../../packages/cso-core/src/semantics/numeric.ts)
uses finite binary64 floats and exact Python integers within the safe integer
range. New captures retain actual numeric kinds through literals, bindings,
observations and public outputs. Core propagates kinds independently through
formulas; division and square roots produce floats. Older captures without kind
evidence retain the conservative integer-valued range limit. Conditional formulas
evaluate only their selected branch after checking the complete graph structure.
The [authoring guide](../../docs/authoring.md#supported-source-and-document-content)
lists supported functions. Comparison policy `scale-aware-typed-v1` drops the
global `1e-9` absolute floor and chooses the rule by comparison purpose and
numeric kind:

- Copied literal values, non-formula bindings, and pairs where both values have
  `numericKind: "int"` require exact equality (`0` tolerance). Captured values
  with a conflicting `numericKind` fail with `NUMERIC_KIND_MISMATCH`
  (`INPUT_NUMERIC_KIND_MISMATCH` on input bindings), and untyped captures
  compared against an authoritative `int` require exact equality.
- Floating-point, mixed `int`/`float`, and untyped reference comparisons
  (entries omitting `numericKind`) use `abs(actual - expected) <= 1e-12 * scale`,
  with `scale = max(abs(actual), abs(expected))`.
- Cross-runtime addition and subtraction in formula verification widen `scale`
  to the largest operand magnitude whenever at least one operand depends on an
  inexact cross-runtime function (rather than exact literals, constants,
  non-formula bindings, external results, integers, or IEEE-754 correctly
  rounded arithmetic), propagating through negation, absolute value, finite
  multiplication, division (from the numerator only), and `min`/`max` when a
  scaled operand sits within its additive tolerance of the result.
- Positive and negative zero match in numeric result comparisons (`+0 == -0`),
  while staying distinct in execution and reference binding keys and in exact
  input-binding checks.

An absolute difference outside the finite binary64 range is reported as
`absoluteError: "overflow"` and fails agreement unless an explicit reference
tolerance yields `effectiveTolerance: "overflow"` with `relative >= 2` or the
halved check `abs(actual * 0.5 - expected * 0.5) <= relative * 0.5 * scale`
succeeds. Reference expected values may
include `numericKind: "float"` for finite values beyond the safe integer range.

Mismatch diagnostics retain policy identity, purpose, rule, compared values and
available numeric kinds, error, tolerances, scale, effective tolerance, symbol,
and available source location. `REFERENCE_FORMULA_MISMATCH` reports the
evaluated formula value as `actual` alongside `formulaValue`, optional
`observedValue`, and `referenceRevision`. Historical reports recorded under the earlier
fixed `1e-9` and `1e-12` policy remain readable. Tolerance agreement does not
establish solver accuracy, measurement confidence, or human engineering approval.
There is no automatic unit conversion or dimensional/capacity assessment.
Unsupported formulas, invalid intermediate values and `documented_result` cannot
pass verified generation. Rendering supports more notation than this evaluator.

An explicit `--reference` file supplies independently established expected values.
An optional `--project-root <dir>` on `verify`, `html`, `pdf`, and `dev` sets
the containment directory for `_cso_bindings`, local imports, and figure assets
so nested calculations can compose siblings beneath a shared generation root
(default: the entry source file's directory).
Reference file version 2 also supports explicitly scoped `externalOutputs` cases.
Use Core's `externalReferenceBindingFrom(execution)` to bind their independently
authored expectations to captured source, adapter, inputs and environment.
Select each expected output by external call ID and output name. The binding
excludes observed answers and run IDs. Matching failures block success; unchecked
external outputs remain listed as pending coverage. Version 3 adds optional
`tolerance` objects (`{ "absolute"?: number, "relative"?: number }`, requiring
at least one non-negative finite field without `-0`) on individual cases and
`expected` entries, checking
`abs(actual - expected) <= max(absolute, relative * max(abs(actual), abs(expected)))`.
An entry `tolerance` replaces the case `tolerance` for that entry, any omitted
component defaults to `0`, `absolute` applies in the entry's declared unit, and
comparisons where both values have `numericKind: "int"` stay exact. Versions 1
and 2 reject `tolerance` fields, and version 1 keeps its complete
formula-coverage semantics. See the
[external examples](../../examples/external-functions/README.md)
and [reference schema](../cso-core/src/contracts/reference.ts).

[Reference binding](../../packages/cso-core/src/contracts/reference.ts) uses the
complete source closure, selected function and resolved inputs. Positive and
negative zero have distinct identities; input-key order does not affect identity.
A matching complete formula-reference case must cover every calculated symbol
and match its declared unit. Scoped external cases check only their selected
outputs and report the remaining external outputs as uncovered.
No match is `not_applicable`, never a pass. A failed matching reference blocks
success; absence of a match alone does not block an otherwise consistent PDF.

The CLI captures reference bytes once. Source edits, including numerically
equivalent edits, invalidate reference bindings until an explicit reviewed
revision. Never regenerate expected numbers from the execution being verified.

## HTML preview

`cso html` writes a standalone page with embedded CSS and captured images. Open it
directly in a browser. Its screen layout uses the 190 mm print content width and
the same prepared document renderer as PDF. It contains the full calculation
narrative, including formulas, substitutions, units, explanations and results.

Without `--check-layout`, no browser runs. Execution and prepared-document checks
must pass; `rendering` is `not_applicable` and `visualInspection` is `pending`.
This mode permits inspection of a layout that needs repair. Image signatures are checked during capture and
source bindings during document preparation; image decoding, passive SVG policy
and browser presentation checks require `--check-layout`.

`--check-layout` uses Chromium to check assets, presentation and MathML bounds in
screen and print media. Failures report `DOCUMENT_LAYOUT_OVERFLOW` with placement,
selector, bounds, media and overflow distance under `diagnostics[].layout`.
A failed check preserves existing HTML. Both modes retain evidence by default;
`--no-evidence` writes only the page. The evidence manifest uses `html` for the
output binding and records automatic presentation as `not_applicable` when no
browser check ran. Geometry checks do not certify pagination or visual acceptance.

See the [HTML workflow](../../docs/rendering.md#html-iteration) for development
and the [check selection](../../docs/rendering.md#choose-verification-by-change)
for when PDF inspection is needed.

## Document and evidence publication

The [document coordinator](src/document.ts) uses one execution for verification and
preparation. A pure-CSO source that declares `method` and `table` publishes
protocol 3 evidence and a version 3 prepared document from that same execution.
Pure-CSO sources without those declarations stay on protocol 2. External calls
or static external method boundaries use protocol/document 4 and preserve their
call evidence through checked HTML/PDF. See
[authoring](../../docs/authoring.md#explain-one-method-and-compare-its-cases)
and [comparison layout](../../docs/rendering.md#engineering-presentation). [Asset capture](src/assets.ts) checks module-relative containment,
hashes and media signatures. Browser checks for PDF and checked HTML additionally
require PNG/JPEG decode and passive SVG policy. Symlink escapes and active or
external SVG content fail those checks. The browser uses captured data URLs,
waits for fonts/images and checks mathematical descendants against row and sheet
bounds. [HTML construction](src/prepared-html.ts) and
[browser inspection](src/pdf-rendering.ts) are shared by both commands.

For output P, [evidence publication](src/evidence.ts) writes `P.evidence/H/`,
where H hashes the exact manifest bytes. Stderr reports its location/hash.
Payloads retain raw execution and supplied reference bytes, verification,
prepared data with captured assets, and a field/disposition mapping. Generated
JSON preserves negative zero. Source hashes identify captured Python files;
the bundle does not contain their original source bytes.

The manifest binds payloads, the document and prospective successful stdout bytes. Complete
evidence is published before the final atomic output replacement. Verification,
preparation, rendering or evidence-write failure preserves an existing output and
cleans owned temporary files. A failed final rename can leave an unused complete
bundle; require an actual successful report and matching output before treating it
as a receipt. Stdout failure after replacement cannot roll back that commit.
`--no-evidence` retains verification and atomic replacement but creates no
sibling evidence bundle.

New document reports leave visual inspection `pending`. Use the
[delivery guide](../../docs/rendering.md#printing-and-inspection). Keep source consistency, independent
agreement, content retention, rendering and visual inspection separate.
Generation and historical source reviews do not establish human approval.

## Check the implementation

[App tests](tests/) cover arguments, reports and evidence behavior.
[Installed verification](../../tests/integration/installed/verify-consumer.mjs),
[PDF failures](../../tests/integration/installed/pdf-consumer.mjs) and
[signed-zero cases](../../tests/integration/installed/signed-zero-consumer.mjs)
exercise actual packages. See [integration commands](../../tests/integration/README.md)
for fresh archive/wheel consumers and retained acceptance records.

## Work on a localhost calculation

Start one fixed source path and function with `cso dev calculations/report.cso.py
--function calculate --port 3000`, or serve a multi-report project with
`cso dev --manifest reports.json --port 3000`. Port `0` selects an available port.
The server prints its `http://127.0.0.1:<port>` address. It uses the installed
interpreter selected by `PYTHON` and the CLI's Playwright Chromium for PDF output.

The browser builds its input form from the static Python definition. It shows
verified outputs, an embedded report, a curl request and PDF/evidence downloads.
Edit formulas in the source file and calculate again to capture the changes.
Editing browser inputs immediately clears the previous report and download link.
Reload the page after changing input declarations, names, defaults or metadata.

### API discovery

`GET /api` returns the server `mode` (`"single"` or `"manifest"`), `apiVersion`,
and a `routes` object containing the active route URLs or templates (`api`,
`definition`, `calculate`, `calculateBatch`, `runs`, `run`, `reportHtml`,
`reportPdf`, `evidence`, and `steps`, plus `reports`, `report`, and `events` in
manifest mode).

In manifest mode, `GET /api/reports` returns catalog summaries conforming
strictly to `CatalogReportListSchema` (without per-item `links`). Request
`GET /api/reports/:id` to inspect a single report summary together with explicit
per-report `links` (`definition`, `calculate`, `calculateBatch`, and `runs`)
without eagerly invoking Python; unknown report IDs return `404`.

For a rectangle calculation with `width` and `height` inputs:

```sh
curl -sS --fail-with-body http://127.0.0.1:3000/api/calculate \
  -H 'Content-Type: application/json' \
  -d '{"inputs":{"width":4,"height":3}}'
```

A successful calculation response contains only named public outputs, such as
`{"area":12}`. Requests contain exactly one `inputs` object. Inputs may omit
parameters with defaults. Unknown fields, duplicate JSON keys, booleans,
nonfinite numbers and invalid integer values fail before execution. Finite
floating-point inputs may use the full binary64 range. Use a decimal or exponent
for floats outside the safe integer range; bare unsafe integer tokens are rejected.
Requests cannot select source paths, functions or server configuration.

`POST /api/calculate/batch` (or `POST /api/reports/:id/calculate/batch` in
manifest mode) evaluates up to 10,000 verified rows in a single stateless
request (body limit 4 MiB, 60-second default deadline overridden by `--timeout`,
one active batch at a time returning `429` when busy). Supply either columnar
arrays (`columns` + `rows: [[...], ...]`) or row objects (`rows: [{ ... }, ...]`
without `columns`), with optional `fixed` inputs disjoint from row keys,
optional `outputs` selection, and `onError` (`"collect"` default or
`"fail-fast"`):

```sh
curl -sS --fail-with-body http://127.0.0.1:3000/api/calculate/batch \
  -H 'Content-Type: application/json' \
  -d '{"columns":["width","height"],"rows":[[4,3],[5,2]]}'
```

Python plans and compiles the source closure once via `python -m cso_python
execute-batch --delta-format packed` and streams NDJSON frames (`header`, `base`,
per-row positional `packed_delta` or backward-compatible `delta`, `row_error`, and
`done`) that `@cs-object/core` verifies incrementally with `prepareExecutionVerifier`
(`verifyPackedRow` / `verifyRow`). Structural/type errors fail immediately with `400`,
source drift fails with `409`, and any verification, contract, or `--reference`
mismatch fails closed with `422` and zero partial results. Collectable per-row
domain, precondition, or math errors return `null` entries in `rows` alongside
`errors[]` under `"collect"` (or abort immediately under `"fail-fast"`). Client
disconnects terminate the active Python worker immediately. Responses are always
columnar (`{ "columns", "rows", "errors", "summary" }`) and are never stored in
`runs`. When a calculation invokes external functions, `summary.verification`
also includes `formulaConsistency` and `externalCoverage`
(`{ calls, results, algorithmVerification: "excluded" }`) per ADR-0011.

`POST /api/runs` (or `POST /api/reports/:id/runs` in manifest mode) accepts the
same request and returns an opaque run ID, outputs, review checks and
report/PDF/evidence/steps URLs. Each run captures execution, assets,
the prepared document and HTML once. `GET .../runs/:id/steps.json` projects a
lightweight readable JSON trace (inputs, ordered sections with plaintext
symbolic formulas and active-branch substitutions, external-call boundaries,
engineering checks, applicability notes, methods/tables, and outputs) lazily on
demand from the retained run without retaining additional memory. PDF generation
uses that exact HTML, including
its captured CSS, and memoizes the result. Source edits never change an earlier
run's report or PDF. The PDF response includes `X-CSO-PDF-SHA256`. Its evidence JSON
binds the retained execution and document to the HTML/PDF hashes and automated
presentation findings. Browser evidence is an ephemeral download, separate from
the filesystem evidence bundles published by `cso html` and `cso pdf`.

Matching independent reference failures block success, and independent reference
and inspection states remain recorded in the downloaded verification evidence
report. A PDF download succeeds only after the maintained automatic presentation
checks pass.

The server binds only to IPv4 loopback and rejects foreign Host/Origin headers.
It executes trusted local calculation sources. Python requests have a 30-second
default deadline and bounded output. `--timeout <seconds>` overrides the whole
calculation deadline for `dev`, `verify`, `html` and `pdf`; zero disables it.
One-shot commands have no deadline unless supplied. Invalid or negative durations
fail before execution. A timed-out run leaves an earlier successful artifact
unchanged. Browser-rendering deadlines remain separate. Python execution in `dev` runs asynchronously so
concurrent HTTP requests and SSE streams stay responsive. One PDF renders at a time, with a 90-second deadline. Retention is limited to 10 runs, 128 MiB of serialized report data, and 30 minutes. Expired or evicted
run URLs return 404. Request bodies are limited to 64 KiB (4 MiB for `/calculate/batch`). Stop with Ctrl+C;
restarting creates a new session and releases earlier run URLs.
