# ADR-0017: Annotation-level numeric input bounds

**Status**: Accepted
**Date**: 2026-12-17
**Authors**: viktar-b

## Context

Engineering calculations frequently constrain numeric inputs to continuous or
integer intervals (for example `h_t > 0`, `r_t >= 0`, `0 <= nu_t < 0.5`,
`0 < t_el <= 150 mm`). Expressing those single-parameter bounds as leading
`assert` statements produces a wall of detached `Input requirement:` lines below
the input table, obscures which row owns each limit, and prevents browser
`ArtifactCalculator` exports (which reject `ast.Assert`) from validating them.

An audit of `library/calculations/` and `examples/` found 316 single-parameter
constant bounds and 3 legacy choice `or`-assertions in `library/` alongside 116
multi-parameter relational `assert`s, while 93.2% of parameters leave the
`23.5%` comment column empty.

## Decision

Model a **Bounded input** as an `int` or `float` calculation parameter (or
shared `TypeAlias` used for one) carrying an optional sibling
`bounds(gt=None, ge=None, lt=None, le=None, reason=None)` specifier (returning
`BoundsSpec`) inside `Annotated[...]` alongside `symbol(...)`, in either order.

### Static rules and scoping

- Require at least one of `gt`, `ge`, `lt`, `le`; forbid combining `gt` with
  `ge`, `lt` with `le`, or `bounds(...)` with `Literal[...]` choices.
- Accept only finite numeric literals (reject `bool`, `NaN`, `Infinity`, and
  expressions). Require `int` bounds (within the safe-integer range) for `int`
  parameters per [ADR-0003](0003-runtime-numeric-declarations.md); accept `int`
  or `float` bounds for `float` parameters. Normalize `-0.0` to `0.0`.
- Reject empty or single-point intervals (`lower > upper`, `lower == upper`, and
  empty discrete integer intervals such as `gt=1, lt=2`). Single-value inputs
  use `Literal[...]` ([ADR-0016](0016-numeric-choice-inputs.md)).
- Reject `bounds(...)` on computed body assignments, return annotations, and
  `external_function` parameters
  ([ADR-0008](0008-static-external-function-declarations.md)). Computed results
  continue to use `check(...)` and `applicable(...)`
  ([ADR-0010](0010-applicability-and-numerical-execution.md)).
- Validate defaults against `bounds` (`INVALID_DEFAULT_BOUNDS`, `stage: "source"`),
  and include normalized `bounds` (including `reason`) in
  `Definition.fingerprint` so `STALE_BINDINGS` fires on edits. Generated `.pyi`
  stubs stay `int` / `float`.
- Retain leading `assert` statements for multi-parameter relational
  preconditions and backwards compatibility.

### Serialization and versioning (ADR-0016 precedent)

Emit optional `bounds` (`{ gt?, ge?, lt?, le?, reason? }`) only when declared,
as an explicit top-level optional field (never inside `symbol.metadata`, so it
does not leak into `historicalReviews` or perturb external-call
`exactCaptureHash` per [ADR-0002](0002-evidence-and-engineering-presentation.md)):

- `CalculationDefinition.inputs[].bounds` and `ArtifactPlan.inputs[].bounds`
- `AuthoringEvidence.parameters[].bounds` for **every** invocation parameter
  (including forwarded `callerSymbol` parameters, which reuse the caller's
  `CalculationSourceSymbol`)
- `CalculationSourceSymbol.bounds` and `SheetSymbol.bounds` (with an
  `ExecutionPayloadSchema` refinement requiring `origin.kind === "local"`
  parameters to match their owned symbol's `bounds`)
- `PreparedDocumentSection.inheritedBounds` for non-root invocation-root
  sections when a forwarded `callerSymbol` carries bounds not already implied by
  the referenced symbol's bounds (deduplicated across earlier sections)

Following [ADR-0016](0016-numeric-choice-inputs.md), omit these optional fields
when absent and keep existing version numbers (`definition.version: "1"`,
`ArtifactPlanSchema.version: 1`, `AuthoringEvidenceSchema.version: "2"`,
`protocolVersion: "5"`, `schemaVersion: "1.0.0"–"1.3.0"`,
`documentVersion: "2"|"4"|"6"`) for the coordinated `1.2.0` line rather than
introducing a new version tier under
[ADR-0014](0014-external-evidence-compatibility.md). Calculations without
`bounds` remain byte-identical; older strict readers reject payloads that
populate `bounds` until upgraded together.

### Enforcement

Validation runs in order: finite non-bool `number()` → `int`/`float` kind
(`INPUT_TYPE_MISMATCH`) → `choices` (`INPUT_CHOICE_INVALID`) → `bounds`
(`INPUT_OUT_OF_RANGE`) → body `assert` (`INPUT_PRECONDITION_FAILED`) →
arithmetic. Comparisons use standard order operators (`-0.0 == 0.0`).

- **Static parse & child literal calls:** `annotations.py`, `definitions.py`,
  `bounds(...)` constructor, and `planner.py` (`callerLiteral` calls,
  `stage: "source"`).
- **Python runtime:** `Execution._run` before `load_module`, `observe`, or body
  execution (survives `python -O`), covering CLI commands, `cso dev`, child
  calls, `table` cases, `invoke()`, and cached `CalculationHandle` calls.
  `stage: "usage"` on root (CLI exit `2`, HTTP `400`); `stage: "execution"` on
  child (CLI exit `1` with `callChain` and `relatedLocations`).
- **Direct Python calls:** `@calculation` wraps `fn` with a lazy guard active
  only when `ACTIVE.get() is None`, validating `bounds` via
  `typing.get_type_hints(..., include_extras=True)` and raising
  `SourceError("INPUT_OUT_OF_RANGE", stage="usage")`.
- **CLI `dev-server`:** `matchesInputBounds` returns HTTP `400` before spawning
  Python.
- **Core verifier:** `verifyExecution` (`checkBinding`) verifies both
  `invocation.resolvedInputs[name]` and independently evaluated `expected.value`
  against `execution.authoring.parameters` (`stage: "verification"`,
  `check: "inputConsistency"`), including unused and inherited child parameters.
- **Browser engine:** `evaluateArtifactPlan` checks `matchesInputBounds` beside
  `matchesInputChoice` before evaluating formulas.

### Presentation

Render bounds inline in the existing `23.5%` comment column of
`FormulaSheetSymbolRow` using pure CSS, MathML, and passive inline `<svg>`
(`aria-hidden="true"`), checked by `inspectLayoutInPage`:

- **Two-sided finite bounds:** MathML inequality above a hairline number-line
  micro-gauge with open (`○`) / filled (`●`) endpoint circles and a
  midpoint-scaled diamond pin (`◆`) clamped strictly inside open/interior
  endpoints (omitted when `symbolicOnly` is true; red out-of-range state for
  direct callers while preserving `ArtifactCalculator`'s no-stale-report rule).
- **One-sided bounds:** uniform `○─▸` / `●─▸` / `◂─●` ray aligned to the same
  left vertical axis as two-sided endpoint dots, omitting units when the bound
  is `0`.
- **Relational preconditions & narrowed inherited bounds:** group consecutive
  leading `input-precondition-*` text items into a compact **Input constraints**
  strip with MathML-rendered conditions (preserving the full retained text for
  presentation checks), and show deduped non-implied `callerSymbol` child bounds
  in the child section while keeping root rows showing the root's own bounds.
- **Interactive inputs:** `WorkspaceInputs` and `dev-ui` display a right-aligned
  range hint and set native HTML `min`/`max` for `ge`/`le` and shifted `int`
  `gt`/`lt` (`gt=0` → `min=1`), leaving strict `float` bounds to JS/Core/server
  validation.

## Consequences

### Positive

- Replaces 316 detached single-parameter `assert` lines across `library/` with
  scannable, grayscale-safe inline domain indicators and collapses remaining
  relational `assert`s into a compact strip.
- Enforces bounds consistently across static planning, Python execution, direct
  Python calls, `cso dev`, Core verification, and offline browser artifacts.
- Preserves byte-identical outputs for calculations that do not declare bounds.

### Negative / Trade-offs

- Older strict readers of `ExecutionPayload`, `AuthoringEvidence`,
  `CalculationSourceObject`, `PreparedDocument`, `CalculationDefinition`, or
  `ArtifactPlan` reject files containing `bounds` with unrecognized-key errors
  rather than a version-negotiation diagnostic until upgraded.
- Migrating a root `assert` to `bounds(...)` changes CLI exit code for an
  out-of-range root argument from `1` (`execution`) to `2` (`usage`), matching
  [ADR-0016](0016-numeric-choice-inputs.md).
- `MethodQuantitySchema` does not carry `bounds` in this pass (methods still
  enforce `bounds` at runtime when invoked).
- Direct-call `Literal[...]` enforcement inside `@calculation` remains a
  separate follow-up.

## Related

- [ADR-0002: Evidence and engineering presentation](0002-evidence-and-engineering-presentation.md)
- [ADR-0003: Enforce numeric declarations during Python execution](0003-runtime-numeric-declarations.md)
- [ADR-0008: Static external function declarations](0008-static-external-function-declarations.md)
- [ADR-0010: Keep applicability separate from numerical execution](0010-applicability-and-numerical-execution.md)
- [ADR-0014: External evidence compatibility](0014-external-evidence-compatibility.md)
- [ADR-0016: Numeric choice inputs with optional labels](0016-numeric-choice-inputs.md)
- [CONTEXT.md](../../CONTEXT.md)
