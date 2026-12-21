# Wire contracts and capture internals

Contributor reference for execution protocols, serialized schema versions, and internal capture mechanics moved out of the user-facing [authoring guide](../packages/cso-python/src/cso_python/authoring.md).

## Protocol, schema, and document versions

| Feature set | Execution `protocolVersion` | CSO `schemaVersion` | Prepared `documentVersion` |
| --- | --- | --- | --- |
| Legacy capture without public-output evidence | `1` | `1.0.0` | `2` |
| Standard annotated calculation (including additive `bounds`, `choices`, `conditional`, standalone `check`/`applicable`) | `2` | `1.0.0` | `2` |
| `method` and `table` (with `check` and `applicable`) | `3` | `1.1.0` | `6` (with mandatory captured function identity) |
| External function captures | `4` | `1.2.0` | `4` (`6` when combined with `method` or `table`) |
| Boolean table declarations (`boolean(...)`) | `5` | `1.3.0` | `6` |

- `ExecutionResponseSchema` accepts `protocolVersion` `1` through `5` (wrapping `ExecutionPayloadSchema`, [execution.ts](../packages/cso-core/src/contracts/execution.ts)).
- `PreparedDocumentSchema` accepts `documentVersion` `2`, `4`, or `6` ([document.ts](../packages/cso-core/src/contracts/document.ts)).
- Older captures retain their existing versions and meaning. Consumers supporting only an earlier protocol reject newer captures before numerical execution. Update Python, core, React, and CLI together before adopting a higher protocol.
- `conditional` is omitted on the wire when absent or `"brace"` and excluded from the interface fingerprint. `bounds` (including `reason`) and `choices` (including `labels`) are emitted only when declared and participate in the fingerprint.
- Module-level `typing.Final` constants are lazily materialized as `kind: "constant"` symbol definitions at the lowest common ancestor invocation (walking above table-replaced case invocations) and referenced via additive `constantBindings` (`localName`, `symbolId`, `bindingLocation`) on referencing invocations; `PreparedDocumentSchema` carries optional `constantSymbolIds` verified by `BoundPreparedDocumentSchema` against retained `kind: "constant"` definitions. Both remain strictly additive within existing protocol and document versions and never enter `CalculationDefinition.inputs`.
- Rebuild a prepared document from a retained execution with `prepareExecutionDocument`. Do not rebind an older execution to a new numerical run to add a `method` or `table`.

## Capture and execution mechanics

- Captured execution reads original UTF-8 source bytes. Instrumentation runs on a copied AST; source hashes and locations describe the original files. Source columns are UTF-8 byte offsets.
- Assignment observations and public outputs are recorded separately from parsed formulas and cached results.
- Execution records actual runtime `numericKind` separately from the declared annotation. Older captures without kind evidence retain the conservative safe-integer range limit (`±(2**53 - 1)`). Large floating-point reference inputs require explicit kind evidence.
- `python -m cso_python describe` emits a static interface validated by core's `CalculationDefinitionResponseSchema` (for forms and validators) without executing authored code.
- Formula-only edits keep generated `_cso_bindings` current while invalidating numerical reference bindings. Review changed formulas, source hashes, and coverage before rebinding a reference, preserving independently established expected values.

## Internal nodes and legacy helpers

- `noop` and `stub` are FormulaSheet grouping and placeholder nodes used by rendering and Python export. They are not Python authoring functions and are outside numerical verification.
- Legacy `given`, `calculation_call`, `documented_result`, and `symbol(root_key=...)` remain readable for existing sources. `documented_result` marks an unverified value and blocks verified PDF publication.
- Legacy math-only CSO export (`cso_python export`) rejects external calculations, Boolean report evidence, and `conditional="table"`.

## Context metadata whitelist

`prepare-context.ts` ([prepare-context.ts](../packages/cso-core/src/preparation/prepare-context.ts)) lifts 20 top-level metadata keys into `PreparedContextField` entries (`purpose`, `explanation`, `method`, `criteria`, `applicability`, `tolerances`, `description`, `assumptions`, `assumption`, `designBasis`, `limitations`, `designStandard`, `standard`, `references`, `reference`, `notes`, `note`, `comment`, `credit`, `license`). For new calculations, the authoring guide intentionally recommends only `standard`, `reference`, and `keyOutputs`.
