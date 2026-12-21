# @cs-object/core

Core owns calculation schemas, formula verification, pure document preparation,
conversion and Python code generation. It does not require Python, React,
Next.js or Chromium at runtime. Generating Python source does not execute it.

Use [public exports](src/index.ts) for the API and [data contracts](../../docs/rendering.md)
for choosing between CSO, compact value-tree JSON, a mathematical sheet and a
prepared engineering document. Parse unknown data at these boundaries.

`verifyExecution` evaluates documented formulas from a captured execution and
compares them with observations, caches and public outputs. `parseExecutionResponse`
validates a raw Python execution response and deeply freezes its `execution` payload
so `verifyExecution` and `prepareExecutionVerifier` can verify it without re-running
schema validation. `prepareExecutionVerifier` runs static graph validation, dense flat-array indexing
and O(1) reference-case indexing once on a base `ExecutionPayload` and returns a
reusable verifier whose `verifyBase()`, `verifyRow(rowDelta)` (validated against
`BatchRowDeltaSchema`), and `verifyPackedRow(packedDelta)` (positional vectors matching
`PackedBatchRowDeltaSchema` in base-execution order) execute the same `scale-aware-typed-v1`
verification engine per row without mutating the base payload. Independent references are optional and checked separately.
`prepareExecutionDocument` and `prepareLegacyDocument` prepare ordered engineering
documents bound to captured executions or legacy CSO inputs without React or filesystem
dependencies (throwing `DocumentPreparationError` on contract violations). See
[verification](src/verification/verify.ts), [batch contracts](src/contracts/batch.ts),
[numeric policy](src/semantics/numeric.ts), [document preparation](src/preparation/prepare-document.ts)
and [CLI semantics](../../packages/cso-cli/README.md).

The [contracts](src/contracts/) define execution, references, prepared documents,
reports, `RunStepsSchema` step projections, project manifests, and `ArtifactPlan`
schemas for offline browser artifacts. `projectRunSteps` projects a bound
`PreparedDocument` and `ExecutionPayload` into a compact, agent-friendly step
record using the shared plaintext expression renderer (`formatValueTreePlaintext`,
`formatPlaintextNumber`) aligned with `sheetFunctionSpecsById`, preserving
`externalCall`, `applicability`, `engineeringChecks`, `method`, and `table`
disclosures while evaluating only active `fg.cnd` branches. Pure Python captures
use protocols 2/3 (CSO `1.0.0`/`1.1.0`), and Boolean table declarations use
protocol 5 (CSO `1.3.0`); Core also reads version 1 without inventing output
observations. CSO presentation data retains its separate schema, and math-only
conversions reject CSO `1.2.0` and `1.3.0` to avoid dropping external-call or
Boolean report evidence.

External captures use protocol 4 (CSO `1.2.0`) and retain explicit call/result
evidence. Core checks that boundary and uses its numeric authorities for downstream formulas;
it does not evaluate the external algorithm. `externalReferenceBindingFrom`
creates a source/input/environment identity for scoped `externalOutputs`
reference cases, separate from the exact-capture binding used by documents and
reports. Uncovered external outputs remain pending. External CSO cannot be
converted to math-only sheets or generated Python without losing evidence, so
those conversion routes reject it.

This package provides ESM, CommonJS and TypeScript declarations. Build/test
commands and archive contents are declared in [package.json](package.json).
[Local installation](../../docs/development.md#local-package-consumers) uses npm
archives. Package tests use synthetic cases; cross-package
checks belong in [workspace integration](../../tests/integration/README.md).
