# Changelog

## 1.2.0 (unreleased)

Coordinated minor release for all five public packages (`@cs-object/core`, `@cs-object/react`, `@cs-object/cli`, `create-cs-object`, and `cs-object`) introducing the `scale-aware-typed-v1` numerical comparison policy, optional `referenceVersion: "3"` reference-case tolerances, contract and parser hardening, and tighter asset, symlink, and local dev-proxy checks.

> **Versioning note (one-time semver waiver):** These changes were temporarily staged on `main` as `2.0.0`, which was never published. This release intentionally waives the major-version rule in [CONTRIBUTING.md](CONTRIBUTING.md#compatibility-and-versioning) so the unreleased changes ship as `1.2.0`; the breaking behavior changes are listed below.

### Breaking changes

- Replace the fixed `1e-9` absolute tolerance and `1e-12` relative tolerance with `scale-aware-typed-v1` in `@cs-object/core` (`absoluteTolerance: 0`, `relativeTolerance: 1e-12`, exact `0` tolerance for copied values and `int`/`int` pairs, `Object.is` signed-zero checks on exact input bindings, and additive operand-magnitude widening for inexact cross-runtime addition and subtraction). Comparisons near zero or with sub-`1e-9` drift that previously passed under the global `1e-9` floor now fail unless covered by an explicit reference tolerance.
- Update `ComparisonSchema` and `NumericPolicySchema` to strict `policy`-discriminated unions accepting both legacy `1e-9`/`1e-12` reports and `scale-aware-typed-v1` records (`policy`, `purpose`, `rule`, optional `actualKind`/`expectedKind`, `scale`, `effectiveTolerance`, optional `observedValue`), enforcing `REPORT_COMPARISON_POLICY_MISMATCH` when a report mixes policies. Historical `reportVersion: "1"` fixtures remain readable.
- Change `REFERENCE_FORMULA_MISMATCH` so `comparison.actual` reports the evaluated formula value alongside `formulaValue`, optional `observedValue`, and `referenceRevision` instead of reporting the runtime observation as `actual`.
- Reject conflicting captured `numericKind` values with `NUMERIC_KIND_MISMATCH` (`INPUT_NUMERIC_KIND_MISMATCH` on input bindings) and require exact equality when either side is `int` and the other omits `numericKind`.
- Reject unimported `check`, `applicable`, and `boolean` calls (`UNSUPPORTED_SYNTAX`), and keep `boolean()` scoped to `table(...)` (`BOOLEAN_REQUIRES_TABLE`) while allowing `check()` and `applicable()` standalone in root or uncovered calculations as well as inside declared `method(...)` blocks.
- Externalize `@base-ui/react` (`>=1.8.0 <2`, optional peer dependency) in `@cs-object/react/artifact` to match `@cs-object/react/workspace` and remove the phantom `use-sync-external-store` dependency. Direct consumers importing `@cs-object/react/artifact` must install `@base-ui/react`; root `@cs-object/react` consumers remain unaffected.
- Replace `|`-delimited composite map keys (`${invocationId}|${id}`) in `deriveApplicability()` (`reasonsByCheck`, `reasonsByApplicability`, `reasonSourcesByCheck`, `reasonSourcesByApplicability`) with collision-safe JSON-tuple keys via the newly exported `applicabilityConditionKey(invocationId, id)` helper, and remove the unreleased internal helpers `PlaintextPrecedence` and `uniqueReportIds` from the `@cs-object/core` root barrel.

### Upgrade note

- `create-cs-object` copies `template/vite.config.ts` into each generated project at scaffold time, so upgrading `create-cs-object` does not update existing `1.0.0` or `1.1.0` projects. Update their copied `vite.config.ts` to match the `1.2.0` template (disabling Vite default CORS, validating `Host`/`Origin` on `/api/reports`, and removing upstream `Origin` forwarding).

### Additions and fixes

- Add `python -m cso_python execute-batch` in `cs-object` and the verified stateless batch table endpoint `POST /api/calculate/batch` / `POST /api/reports/:id/calculate/batch` (advertised as `calculateBatch` in `GET /api` and `GET /api/reports/:id`) in `@cs-object/cli`, together with a **Batch** curl snippet tab in `@cs-object/react`. Python plans and compiles once, isolates per-row runtime and external-adapter state (ADR-0012), resolves omitted defaults natively, and streams NDJSON `header`/`base`/`delta` (or `--delta-format packed` positional `packed_delta` frames used by `@cs-object/cli`)/`row_error`/`done` frames verified row-by-row with `@cs-object/core`'s `prepareExecutionVerifier` and O(1) `--reference` matching (failing closed with `422` on any verification/contract/reference mismatch, `409` on source drift, `429` on concurrent batch contention, and immediate `SIGKILL` on timeout, runtime retirement, or client disconnect; 4 MiB body limit, up to 10,000 rows, columnar or row-object inputs with optional `fixed`, `outputs`, and `"collect"` / `"fail-fast"` error handling).
- Add packed positional batch row deltas (`PackedBatchRowDeltaSchema`, `PackedExternalCallDeltaSchema`, `PackedBatchRowDelta`, `PackedExternalCallDelta`, and `verifier.verifyPackedRow(packedDelta)` in `@cs-object/core`), a flat typed-array non-allocating formula evaluation and dense verification fast path in `@cs-object/core` (zero new dependencies, CSP-safe, preserving exact `scale-aware-typed-v1` parity and lazy `fg.cnd` branching), and pre-indexed dense Python batch slots with `--delta-format packed` in `cs-object` (keeping `--delta-format object` as the backward-compatible default).
- Export `NUMERIC_POLICY_ID`, `numericPolicy`, `compareNumbers`, `parseExecutionResponse`, `prepareExecutionVerifier`, `BatchRowDeltaSchema` (and its component delta schemas and TypeScript types), `ReferenceToleranceSchema`, and `ReferenceTolerance` from `@cs-object/core` (`parseExecutionResponse` validates an `ExecutionResponse` and deeply freezes its `execution` payload so `verifyExecution` and `prepareExecutionVerifier` skip redundant schema re-parsing safely; `prepareExecutionVerifier` factors `verifyExecution` into a single reusable two-phase engine with O(1) pre-indexed reference matching and per-row `verifyRow(rowDelta)` contract and formula verification).
- Export `RunStepsSchema` (plus step/section/check item schemas and types), `projectRunSteps`, `formatValueTreePlaintext`, and `formatPlaintextNumber` from `@cs-object/core`, and expose lazy `GET /api/runs/:id/steps.json` / `GET /api/reports/:id/runs/:id/steps.json` (plus `"steps"` links on run summaries and `GET /api`) in `@cs-object/cli`. `projectRunSteps` validates document/execution/verification bindings and projects inputs, active-branch substituted formulas, `externalCall` adapter identity and coverage, `applicability`, `engineeringChecks`, `method`, and `table` items without base64 figure payloads.
- Replace regex duplicate-key and numeric-token scans in `@cs-object/cli` (`strict-json.ts` and `dev-http.ts`) with a single-pass linear recursive-descent strict JSON parser (`parseStrictJson`, `parseStrictJsonWithTokens`, `validateJsonInputNumber`) that rejects duplicate keys at every nesting depth, enforces a nesting depth guard, and preserves raw numeric tokens across nested objects and arrays without wrapper objects.
- Add `referenceVersion: "3"` in `ReferenceFileSchema` supporting optional per-case and per-entry `tolerance` objects (`absolute` and/or `relative`, finite non-negative numbers without `-0`, entry replacing case tolerance, ignored on `int`/`int` pairs), with overflow-safe evaluation (`effectiveTolerance: "overflow"`). Files marked `referenceVersion: "1"` or `"2"` remain readable and reject `tolerance` fields with `SCHEMA_UNRECOGNIZED_KEYS`.
- Remove the redundant `_` alternative from `PythonIdentifierSchema` to eliminate exponential regex backtracking on invalid underscore-heavy inputs.
- Harden `@cs-object/core` and `@cs-object/react` contracts and verification: thread `numericKind`, active-stack cycle guards, and `Map` lookups in branch evaluation; reject `LITERAL` roots on `callerSymbol` inputs; isolate parameter-targeted helper `applicable()` taints across shared caller symbols, preserve passing sibling row labels, and link duplicate-text applicability reasons by originating row ID (`reasonSources`) without rendering empty status spans; reject duplicate method/table IDs and placements, `helper.id === method.id`, duplicate table inputs/outputs, mismatched `cell.heading`, invalid `literal.draft`, and shared-parent artifact DAG nodes; reject duplicate `section.id`, `symbol.id`, `varname`, and cross-symbol `id`/`varname` collisions plus cyclic or repeated section placements in `ValueTreeJsonDocumentSchema`, `SheetDocumentSchema`, and `getRootSectionItems`; cap shared-node expansion and fix nested `fg.cnd` parenthesization, 2-argument `fg.min`/`fg.max` arity, and direct self-dependencies in `createPythonFromSheetDocument`; prevent uncaught throws in external reference binding, `safeParse`, and `verifyExecution`; reject `-0` integers in `NumericValueSchema`; guard cycles in value-tree helpers; and preserve float formatting (including `-0.0` and unsafe integer floats) for `ArtifactCalculator` defaults.
- Harden `cs-object` capture, planning, and comparisons: support `fg.pi` and lazy comparison dispatch with numeric guards; resolve imported `method()` handles in source closures; key relative local imports by `(level, module)`; reject annotated rebinding of parameters unless legacy `x = given(x)`; emit optional `defaultNumericKind` in `describe`; reject unsupported subscripts and valueless annotated assignments with `UNSUPPORTED_SYNTAX`; and reject executing an `external_function` directly as root with `EXTERNAL_CONTEXT_REQUIRED`.
- Preserve numeric token spelling across `@cs-object/cli`, `cso dev`, and UI helpers (accepting finite floats `>= 2^53` while rejecting bare unsafe integers; CLI bare `-0` behavior remains unchanged).
- Add optional `--project-root <dir>` on `cs-object` (`execute`, `describe`, `artifact-plan`) and `@cs-object/cli` (`verify`, `html`, `pdf`, `dev`), optional `project_root` on captured `load_calculation(...)` calls (emitted by `cso bindings` only when the source sits below the root), and optional relative POSIX `projectRoot` on `ArtifactManifestSchema` entries in `@cs-object/core` and `reports.json` in `create-cs-object`. Nested calculations can compose sibling `_cso_bindings` modules and assets beneath a shared generation root while keeping the entry file's directory as the default (flat bindings remain byte-identical) and rejecting missing/non-directory roots, entries outside the root after symlink resolution, or widened paths.
- Add numeric choice inputs (`typing.Literal[...]` of homogeneous `int` or `float`, rejecting `bool` and duplicates, with optional `labels={...}` on `symbol(...)` covering every declared choice) on calculation input parameters and their `TypeAlias` aliases (recorded in [ADR-0016](docs/adr/0016-numeric-choice-inputs.md)). `cs-object` consolidates parsing, validation, `.pyi` stub emission (`Literal[...]` for `int`, `float` for `float`), runtime `inspect.Parameter` annotation (fixing `handles.py` reading `documented` instead of `declared`), and fingerprinting in `ValueType`; `@cs-object/core` unifies `DefinitionInputSchema` and `ArtifactPlanSchema` input-parameter validation and reuses `NumericKindSchema` in authoring and external contracts (omitting `choices` when absent to keep existing definitions, plans, and execution protocol `5` compatible); Python `definitions`/`execution` (including cached handles, `INPUT_CHOICE_INVALID` with `stage: "usage"`), `cso dev` (HTTP `400`), and `evaluateArtifactPlan` enforce choice membership; and `WorkspaceInputs` and CLI `dev-ui` render choice inputs as styled native `<select>` controls.
- Tighten `@cs-object/cli` and `create-cs-object` checks: anchor SVG XML declarations and reject unexpected processing instructions, disallowed DOM nodes, and CSS escape/comment syntax in unnamespaced SVG attributes while allowing XML prolog comments; disable default Vite CORS, enforce same-origin `127.0.0.1` `Host`/`Origin` checks on `/api/reports`, and omit upstream `Origin` in the template Vite config; refuse to overwrite `--source`, `--reference`, transitive source modules, assets, or evidence directories; reject escaping `reports.json` `source` symlinks and symlinked `<out>.evidence` directories; treat empty/whitespace `PYTHON` as unset without uncaught `spawnSync` throws in `cso bindings`; and normalize CRLF/CR newlines in presentation inspection and external-description paragraph splitting.
- Clarify the trusted-local-author trust boundary in [SECURITY.md](SECURITY.md) and [CONTEXT.md](CONTEXT.md), and support standalone `check()` and `applicable()` declarations in root or uncovered calculations (as well as inside `method(...)` blocks, with section-scoped rendering, inapplicability propagation, batch verification, and `RunSteps` projection) while keeping `boolean()` scoped to `table(...)`.
- Record [ADR-0015](docs/adr/0015-scientific-evaluation-backend-assessment.md) retaining the TypeScript formula evaluator in `@cs-object/core`.
- Tighten `examples/vibration-isolation/helpers/equilibrium.py` to a relative `1e-15` bracket tolerance with finiteness guards and best-endpoint midpoint selection, update `examples/vibration-isolation/methods.py`, and replace two dead standalone `applicable()` calls in `examples/section-properties/unequal_tapered_i_beam/calculate.cso.py` with `text()` notes.
- Centralize calculation-authoring invariants and downstream agent skills (`author-calc`, `review-calc`) inside `cs-object` (`cso_python.guidance`), exporting `.agents/skills/` alongside `authoring-contract.md` and `authoring/` during `cso authoring --out-dir` and `npm run setup` (with frontmatter-safe stamping, stale generated-file pruning, non-generated collision protection via `--force`, symlink safety, and `--check` drift verification). Remove static `.agents/skills/` copies from `create-cs-object/template/`, enforce `*.md text eol=lf` in `.gitattributes`, exclude generated exemplars from `cso_python.catalog` directory discovery, add `CLAUDE.md` bridges and `artifact-template/AGENTS.md`, and omit full-CLI skills/examples from offline `--artifact` bundles.
- Update workspace npm and GitHub Actions dependencies.

## 1.1.0 (2026-11-30)

All five public packages shipped on npm and PyPI in the [1.1.0 release workflow](https://github.com/viktar-b/CalculationSourceObject/actions/runs/46466024272).

- Create a browser-only calculation project with `--artifact`. Build one
  standalone HTML file with editable inputs, formulas and results. Register
  multiple calculations in `reports.json` to switch sheets in the same file.
- Keep the shadcn Tailwind utilities in the generated template with MIT
  attribution, removing the full shadcn CLI dependency and its audit findings.
- Audit generated projects during installed-package acceptance, failing on
  low-or-higher dependency findings.

## 1.0.0 (2026-11-07)

This coordinated v1 release covers all five packages, published to npm and PyPI.
See the [GitHub release](https://github.com/viktar-b/CalculationSourceObject/releases/tag/v1.0.0).

| Package | Registry | Version | Responsibility |
| --- | --- | --- | --- |
| `@cs-object/core` | npm | `1.0.0` | Schemas, formula verification, conversion and code generation |
| `@cs-object/react` | npm | `1.0.0` | Mathematical sheets and engineering report rendering |
| `@cs-object/cli` | npm | `1.0.0` | Captured execution, verification, HTML/PDF and local report APIs |
| `create-cs-object` | npm | `1.0.0` | Standalone local report projects |
| `cs-object` | PyPI | `1.0.0` | Constrained Python authoring, execution and generated bindings |

### Supported workflow

- Author calculations using the documented Python subset, descriptive names,
  shared quantity metadata and qualified mathematical notation. The installed
  Python package ships the matching authoring contract.
- Compose reusable calculations through generated typed bindings. Reports retain
  inputs, formulas, units, intermediates, public results, prose and figures.
- Explain reusable procedures and compare captured cases in tables, including
  engineering checks, applicability conditions and Boolean facts.
- Call declared external Python adapters while retaining their inputs, method,
  outputs and verification coverage. Scientific dependencies remain optional and
  are installed by the calculation author.
- Verify documented formulas against captured Python results, with optional
  independent reference cases. Generate checked HTML and PDF with verification
  records tied to the delivered artifact.
- Create a local report project with editable browser inputs and HTML/PDF
  downloads. Project creation requires Node 24+ and Python 3.11+.

The [authoring contract](packages/cso-python/src/cso_python/authoring.md),
[CLI guide](packages/cso-cli/README.md) and
[data contracts](docs/rendering.md) define the supported behavior and limits.
The [compatibility policy](CONTRIBUTING.md#compatibility-and-versioning) defines
versioning from v1; the [security policy](SECURITY.md#supported-versions) defines
which published versions receive fixes.

### Verification limits

V1 retains the distinction between source-to-document consistency, independent
numerical agreement and human engineering approval. Formula checks do not
establish that the engineering inputs, units, assumptions or method are
appropriate. External algorithms remain outside formula verification; uncovered
external outputs remain pending. Automated layout checks do not replace visual
inspection of delivered pages.

Execution, prepared-document and other format versions are independent of
package version `1.0.0`. Readers accept their documented formats, and older
captures retain their original evidence and verification claims.
External calculations require full execution evidence or prepared HTML/PDF;
exports that would discard their external-call evidence are rejected.
