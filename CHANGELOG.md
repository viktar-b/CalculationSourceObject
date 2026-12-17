# Changelog

## 2.0.0 (unreleased)

Coordinated major bump for all five public packages (`@cs-object/core`, `@cs-object/react`, `@cs-object/cli`, `create-cs-object`, and `cs-object`) introducing the `scale-aware-typed-v1` numerical comparison policy and optional `referenceVersion: "3"` reference-case tolerances.

### Breaking changes

- Replace the fixed `1e-9` absolute tolerance and `1e-12` relative tolerance with `scale-aware-typed-v1` in `@cs-object/core` (`absoluteTolerance: 0`, `relativeTolerance: 1e-12`, exact `0` tolerance for copied values and `int`/`int` pairs, `Object.is` signed-zero checks on exact input bindings, and additive operand-magnitude widening for inexact cross-runtime addition and subtraction). Comparisons near zero or with sub-`1e-9` drift that previously passed under the global `1e-9` floor now fail unless covered by an explicit reference tolerance.
- Update `ComparisonSchema` and `NumericPolicySchema` to strict `policy`-discriminated unions accepting both legacy `1e-9`/`1e-12` reports and `scale-aware-typed-v1` records (`policy`, `purpose`, `rule`, optional `actualKind`/`expectedKind`, `scale`, `effectiveTolerance`, optional `observedValue`), enforcing `REPORT_COMPARISON_POLICY_MISMATCH` when a report mixes policies. Historical `reportVersion: "1"` fixtures remain readable.
- Change `REFERENCE_FORMULA_MISMATCH` so `comparison.actual` reports the evaluated formula value alongside `formulaValue`, optional `observedValue`, and `referenceRevision` instead of reporting the runtime observation as `actual`.
- Reject conflicting captured `numericKind` values with `NUMERIC_KIND_MISMATCH` (`INPUT_NUMERIC_KIND_MISMATCH` on input bindings) and require exact equality when either side is `int` and the other omits `numericKind`.

### Additions and fixes

- Export `NUMERIC_POLICY_ID`, `numericPolicy`, `compareNumbers`, `ReferenceToleranceSchema`, and `ReferenceTolerance` from `@cs-object/core`.
- Add `referenceVersion: "3"` in `ReferenceFileSchema` supporting optional per-case and per-entry `tolerance` objects (`absolute` and/or `relative`, finite non-negative numbers without `-0`, entry replacing case tolerance, ignored on `int`/`int` pairs), with overflow-safe evaluation (`effectiveTolerance: "overflow"`). Files marked `referenceVersion: "1"` or `"2"` remain readable and reject `tolerance` fields with `SCHEMA_UNRECOGNIZED_KEYS`.
- Record [ADR-0015](docs/adr/0015-scientific-evaluation-backend-assessment.md) retaining the TypeScript formula evaluator in `@cs-object/core`.
- Tighten `examples/vibration-isolation/helpers/equilibrium.py` to a relative `1e-15` bracket tolerance with finiteness guards and best-endpoint midpoint selection, and update `examples/vibration-isolation/methods.py` to match.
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
