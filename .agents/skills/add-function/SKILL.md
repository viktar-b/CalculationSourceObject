---
name: add-function
description: Add a supported math function or operator, or change its numerical semantics across Python capture, core verification, React MathML, and docs.
disable-model-invocation: true
---

# Add a function or operator

Use this skill for a new function/operator or a change to its numerical semantics. The single-source [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md) defines user syntax; [rendering.md](../../../docs/rendering.md#notation) owns extension points.

## Steps

1. Specify accepted syntax, argument roles and count, result kind, domain failures, and evaluation order. For a conditional or Boolean operator, identify which operands evaluate lazily. Done when an authored example and its edge cases have explicit expected behavior.
2. Locate the owner through [docs/code-map.md](../../../docs/code-map.md):
   - Ordinary calls belong in [function_calls.py](../../../packages/cso-python/src/cso_python/function_calls.py). Operators and control flow also need AST lowering.
   - Core's [numeric.ts](../../../packages/cso-core/src/verification/numeric.ts) owns independent evaluation and operand roles.
   - Done when each change has one owning module and no caller keeps a parallel rule list.
3. Check React rendering and Python export separately (their vocabulary can be broader than verified authoring support):
   - Inspect [functions.ts](../../../packages/cso-core/src/sheet-model/functions.ts) and [ValueTreeMathmlRenderer.tsx](../../../packages/cso-react/src/mathml/symbol-value/ValueTreeMathmlRenderer.tsx).
   - Reuse generic named-call rendering when its notation is sufficient; extend [function-renderers.tsx](../../../packages/cso-react/src/mathml/function-renderers.tsx) when mathematical structure is required (such as absolute-value bars).
   - Display-only or export-only support does not require admission to verified authoring.
4. Extend [function-support.test.ts](../../../tests/integration/function-support.test.ts) for calls, or the relevant graph integration cases for operators, using independently authored expected values. Cover numeric kinds, signed zero, domain edges, wrong arity/roles, and dormant graph structure. For notation changes, add regressions to [formula-sheet-render.test.ts](../../../packages/cso-react/tests/formula-sheet-render.test.ts) using schema-parsed `SheetDocument` fixtures (covering argument counts, operand order, separators, grouping of negative or compound operands, and symbolic and substituted forms).
5. Update the supported-function list in [authoring.md](../../../packages/cso-python/src/cso_python/authoring.md) (and `artifact_plan.py` plus [browser-artifacts.md](../../../packages/cso-python/src/cso_python/authoring/references/browser-artifacts.md) when browser support changes).
6. Run [verify-repo](../verify-repo/SKILL.md) and inspect affected formula output using [execution-evidence.md](../../workflows/execution-evidence.md).

## Shared owners

Inspect the shared owner before adding a local check: [numbers.ts](../../../packages/cso-core/src/contracts/numbers.ts) for numeric evidence, [glyphs.ts](../../../packages/cso-core/src/contracts/glyphs.ts) for symbol display identity, and [numeric.ts](../../../packages/cso-core/src/verification/numeric.ts) for the operation registry. [ADR-0005](../../../docs/adr/0005-python-numeric-kind-evidence.md) explains why Python execution and core evaluation stay independent.
