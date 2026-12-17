# ADR-0016: Numeric choice inputs with optional labels

**Status**: Accepted
**Date**: 2026-12-17
**Authors**: viktar-b

## Context

Engineering calculations frequently select from a finite, ordered set of
discrete options — such as steel grade and product-standard part, buckling
curve, or standard fastener size — and interactive interfaces benefit from
rendering those inputs as a dropdown rather than an unconstrained numeric field.

Existing execution contracts, `Numeric evidence`, `Value tree` evaluators, and
`FormulaSheet` rendering are numeric-only (`int` and `float`) and enforce exact
Python runtime types without coercion ([ADR-0003](0003-runtime-numeric-declarations.md),
[ADR-0005](0005-python-numeric-kind-evidence.md)). [ADR-0014](0014-boolean-report-values.md)
establishes that introducing a new non-numeric value domain requires coordinated
protocol, schema, and prepared-document version bumps.

## Decision

Model a **Choice input** as a numeric `int` or `float` parameter restricted to a
finite, ordered set of allowed values declared via `typing.Literal[...]`
(homogeneous `int` or homogeneous `float`, rejecting `bool`, duplicates, and
non-finite or out-of-range values), with optional human-readable display labels
supplied via `labels={...}` on `symbol(...)`. When `labels` is supplied, every
declared choice must be labeled with a nonempty string and unknown keys are
rejected.

Restrict choice declarations to calculation input parameters (and shared
`TypeAlias` definitions used for them). Reject them on computed body
assignments, return annotations, and `external_function` parameters
([ADR-0008](0008-static-external-function-declarations.md)).

Keep `ValueType` as the single Python module owning annotation parsing, default
and runtime validation, choice projection, stub emission (`Literal[...]` for
`int`; `float` for `float` because PEP 586 forbids `float` in `Literal` for
static type checkers), runtime `inspect.Parameter` annotation (reading the
declared type), and fingerprint inclusion (so `STALE_BINDINGS` fires when
choices or labels change).

Unify the Core input-parameter schema and default/choice validation helper
across `CalculationDefinitionSchema` and `ArtifactPlanSchema`, and reuse
`NumericKindSchema` in authoring and external contracts. Emit optional `choices`
(`[{ value, label? }]`) only when declared so existing numeric-only definitions
and plans remain byte-identical, keeping `definition.version: "1"` and
`ArtifactPlanSchema.version: 1` for the coordinated `1.2.0` release.

Enforce choice membership at intake and execution:

- Python `definitions` (default must belong to `choices`, raising
  `INVALID_DEFAULT_CHOICE`).
- Python `execution` on every invocation including cached `CalculationHandle`
  calls (raising `INPUT_CHOICE_INVALID` with `stage: "usage"`, so CLI commands
  exit `2` and `cso dev` returns HTTP `400`).
- CLI `dev-server` request parsing (HTTP `400`).
- Core `evaluateArtifactPlan`.

Leave `ExecutionPayloadSchema` and `verifyExecution` unchanged on protocol `5`,
matching how `assert` input preconditions are enforced today.

Render choice inputs as a styled native `<select>` (with built-in `required`
validation and an empty placeholder when no default is declared) in
`WorkspaceInputs` (shared by `ArtifactCalculator` and `create-cs-object`) and in
the standalone CLI `dev-ui`. Keep rendered `FormulaSheet` quantity rows showing
the plain numeric value until a separate follow-up adds display-label support to
prepared documents.

## Consequences

### Positive

- Delivers real dropdown controls, static default checks, and `mypy --strict`
  `Literal[...]` checking on generated `int` bindings without expanding
  `Numeric evidence` or bumping execution protocol `5`.
- Consolidates Python type validation behind one module (fixing `handles.py`
  reading `documented` instead of `declared`) and eliminates duplicated Core
  input-parameter schema rules.
- Preserves byte-identical definitions, artifact plans, bindings, and
  fingerprints for calculations without choice inputs.

### Negative / Trade-offs

- Core `verifyExecution` alone does not reject a crafted `ExecutionPayload`
  containing an out-of-domain numeric input; it relies on intake/execution
  checks and source-hash binding (revisit if untrusted payload verification of
  choice membership is required under [ADR-0001](0001-package-ownership-and-cso-handoff.md)).
- `FormulaSheet` rows still display the underlying numeric value rather than its
  label, and browser `ArtifactCalculator` still lacks `==` / `if-else` branching
  until the evaluator subset is widened.
- Existing strict readers of `CalculationDefinitionSchema` or
  `ArtifactPlanSchema` reject calculations that populate `choices` until
  upgraded together. Existing scaffolded `create-cs-object` projects own their
  copied `CalculationWorkspace.tsx` and do not gain `<select>` automatically
  ([ADR-0007](0007-editable-generated-browser-ui.md)).
- `float` choice inputs still require runtime enforcement rather than `Literal`
  checking in generated `.pyi` stubs because of PEP 586.

## Alternatives Considered

### String values (`str`, `Literal["S355"]`, `StrEnum`)

Requires a new value domain across Python capture/planning, Core contracts and
evaluators, `executionBindingKey` (which uses `"-0"` as a negative-zero marker),
CLI tokenizers, and `FormulaSheet` rendering, plus protocol `6` / CSO `1.4.0` /
prepared document `7`. Disproportionate for discrete selectors.

### `IntEnum` or bare `Enum`

Requires allowing `class` statements, cross-module non-alias imports, and
`ast.Attribute` literals in `.cso.py`, making bare `Enum` JSON-serializable, and
amending [ADR-0003](0003-runtime-numeric-declarations.md) because `IntEnum`
subclasses fail exact `type(v) is int`.

### `choices=((value, label), ...)` inside `symbol(...)` on plain `int`/`float`

Avoids repeating numeric keys when every option is labeled, but mixes the value
domain into display metadata and loses native `typing.Literal` type checking in
authored Python functions.

### Portaled Base UI `Select`

Requires adding a new UI primitive and handling style scoping outside
`.cso-workspace` without native `required` form validation.

## Related

- [ADR-0001: Package ownership and CSO handoff](0001-package-ownership-and-cso-handoff.md)
- [ADR-0003: Enforce numeric declarations during Python execution](0003-runtime-numeric-declarations.md)
- [ADR-0005: Preserve Python numeric kind evidence](0005-python-numeric-kind-evidence.md)
- [ADR-0007: Give generated projects an editable browser UI](0007-editable-generated-browser-ui.md)
- [ADR-0014: Keep Boolean report values separate from numerical quantities](0014-boolean-report-values.md)
- [CONTEXT.md](../../CONTEXT.md)
