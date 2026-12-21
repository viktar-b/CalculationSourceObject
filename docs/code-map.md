# Code map

Python captures source and runtime observations. Core validates that evidence,
evaluates the formulas independently, and prepares the ordered engineering
document. The CLI passes that prepared document to React for MathML rendering,
then publishes HTML or PDF and evidence.

## Follow a calculation

| Step | Implementation | Behavior checks |
| --- | --- | --- |
| Capture source bytes and resolve local dependencies | [Capture](../packages/cso-python/src/cso_python/source.py) | [execution tests](../packages/cso-python/tests/test_execution.py) |
| Interpret parameters, defaults and public outputs once for generation and planning | [Definitions](../packages/cso-python/src/cso_python/definitions.py), [annotations](../packages/cso-python/src/cso_python/annotations.py) | [definition tests](../packages/cso-python/tests/test_definitions.py) |
| Plan formulas, inherited inputs and document order | [Planner](../packages/cso-python/src/cso_python/planner.py), [source plan](../packages/cso-python/src/cso_python/source_plan.py), [comparison declarations](../packages/cso-python/src/cso_python/comparison.py), [annotations](../packages/cso-python/src/cso_python/annotations.py) | [source plan tests](../packages/cso-python/tests/test_source_plan.py), [method table tests](../packages/cso-python/tests/test_method_table.py), [authoring tests](../packages/cso-python/tests/test_authoring_v2.py) |
| Declare supported Python calls, imports and argument counts | [Function calls](../packages/cso-python/src/cso_python/function_calls.py) | [call preflight tests](../packages/cso-python/tests/test_function_calls.py), [function support contract](../tests/integration/function-support.test.ts) |
| Observe assignments and public returns from captured code | [Execution](../packages/cso-python/src/cso_python/execution.py) | [authoring protocol integration](../tests/integration/authoring-v2.test.ts) |
| Describe inputs and outputs without executing calculations | [describe](../packages/cso-python/src/cso_python/describe.py), [definition contract](../packages/cso-core/src/contracts/definition.ts) | [manifest integration](../tests/integration/definition-manifest.test.ts) |
| Generate runtime handles and editor types without executing calculations | [bindings](../packages/cso-python/src/cso_python/bindings.py), [handles](../packages/cso-python/src/cso_python/handles.py) | [authoring tests](../packages/cso-python/tests/test_authoring_v2.py) |
| Parse cross-language evidence | [execution schema](../packages/cso-core/src/contracts/execution.ts), [authoring schema](../packages/cso-core/src/contracts/authoring.ts) | [execution contract tests](../packages/cso-core/tests/execution-contract.test.ts) |
| Validate numeric evidence and retain input kinds in artifact bindings | [numeric contracts](../packages/cso-core/src/contracts/numbers.ts), [input evidence](../packages/cso-core/src/contracts/common.ts), `executionBindingFrom` in [execution contracts](../packages/cso-core/src/contracts/execution.ts) | [numeric contract tests](../packages/cso-core/tests/numeric-evidence-contract.test.ts), [cross-package evidence](../tests/integration/numeric-evidence.test.ts) |
| Parse notation and validate scoped Symbol display identity across documents | [notation parser](../packages/cso-core/src/notation/parse.ts), [Symbol display module](../packages/cso-core/src/contracts/glyphs.ts) | [display contract tests](../packages/cso-core/tests/symbol-display-contract.test.ts), [notation conformance](../tests/integration/notation-conformance.test.ts) |
| Validate whole Value tree structure and compare formulas, observations, outputs and references | [verifyExecution](../packages/cso-core/src/verification/verify.ts), [evaluator](../packages/cso-core/src/verification/evaluate.ts), [operation roles and numeric policy](../packages/cso-core/src/semantics/numeric.ts) | [verifier cases](../tests/fixtures/verifier-cases/check.mjs), [numeric tests](../packages/cso-core/tests/verifier-numeric.test.ts) |
| Prepare ordered content bound to that execution | [prepareExecutionDocument](../packages/cso-core/src/preparation/prepare-document.ts), [document schemas](../packages/cso-core/src/contracts/document.ts) | [prepared-document tests](../tests/integration/react/prepared-document.test.ts), [core preparation tests](../packages/cso-core/tests/document-preparation.test.ts) |
| Select engineering context, operand details and retained-source pointers | [context preparation](../packages/cso-core/src/preparation/prepare-context.ts) | [context tests](../packages/cso-react/tests/prepared-context.test.ts) |
| Capture assets, render and publish HTML/PDF | [document coordinator](../packages/cso-cli/src/document.ts), [shared HTML](../packages/cso-cli/src/prepared-html.ts), [browser inspection](../packages/cso-cli/src/pdf-rendering.ts), [evidence](../packages/cso-cli/src/evidence.ts) | [HTML and layout checks](../tests/integration/html-report.test.ts), [installed PDF cases](../tests/integration/installed/pdf-consumer.mjs), [evidence tests](../packages/cso-cli/tests/evidence.test.ts) |

Binding generation and invocation planning read the same static calculation
definitions. Generated `.py` modules create callable handles; adjacent `.pyi`
files describe their keyword arguments and public output keys. Importing a handle
does not execute the authored function. Calling it enters the capture, planning
and execution path above. See the [Python library](../packages/cso-python/README.md#generated-calculation-bindings)
for the developer workflow and the [authoring guide](authoring.md#reuse-a-calculation)
for composition.

The [CLI entry point](../packages/cso-cli/src/cli.ts) separates verified commands
from `dev-export` and `dev-render`. The local `cso dev` command uses the
[server](../packages/cso-cli/src/dev-server.ts) to validate requests and the
[runtime](../packages/cso-cli/src/dev-runtime.ts) to retain verified runs,
either for a single file (`cso dev <file.cso.py> --function <name>`) or for a
multi-report calculation project via `cso dev --manifest <reports.json>`
validated against [`ReportManifestSchema`](../packages/cso-core/src/contracts/project-manifest.ts).
In manifest mode, one multiplexed
loopback process initializes per-report runtimes lazily, shares a global
bounded run-retention budget, watches sources to refresh generated bindings,
and emits SSE reload events.
The standalone [CLI browser UI](../packages/cso-cli/src/dev-ui.ts) edits declared
inputs. Generated projects instead mount `@cs-object/react/workspace`
(`CalculationApp` and layered `@cs-object/react/workspace-theme.css` tokens)
through a thin editable [React shell](../packages/create-cs-object/template/src/App.tsx),
with [Vite](../packages/create-cs-object/template/vite.config.ts) proxying `/api`
to the single `cso dev --manifest` process started by
[their launcher](../packages/create-cs-object/template/scripts/dev.ts) from
[the report manifest](../packages/create-cs-object/template/reports.json).
The [legacy exporter](../packages/cso-python/src/cso_python/exporter.py)
still serves older single-file sources. Development output is not verification.

The interactive HTML exporter takes a separate, source-derived path. Python
[compiles an arithmetic plan](../packages/cso-python/src/cso_python/artifact_plan.py),
Core [validates it](../packages/cso-core/src/contracts/artifact.ts) and
[evaluates new inputs](../packages/cso-core/src/verification/artifact.ts),
and React [renders the resulting formula sheet](../packages/cso-react/src/ArtifactCalculator.tsx).
Both the artifact and generated projects build on React's
[workspace primitives](../packages/cso-react/src/workspace/CalculationWorkspace.tsx):
the default initializer template imports `@cs-object/react/workspace` and
`@cs-object/react/workspace-theme.css` directly rather than copying the full
app, keeping project-level layout slots, theme overrides, and shadcn components
editable. The Artifact starter includes a self-contained builder and the Python
source planner. The CLI [packages the runtime](../packages/cso-cli/src/artifact.ts)
with a single plan or the plans listed in `reports.json` (validated via
`ReportManifestSchema`). Switching reports selects a plan already in the HTML
file. Calculate applies the selected report's inputs in the browser. A verified
execution still comes from the Python capture and independent Core checks above.

## Ownership

Installable libraries and tools live in `packages/`. `apps/demo` is the
application that consumes them. The initializer keeps its template inside its
package and creates user projects outside this repository.

- Python owns source parsing, execution, generated handles, and the wheel-shipped
  authoring guidance (contract, disclosed references, exemplars, and downstream
  `.agents/skills/`). `python -m cso_python authoring` reads, exports, and verifies
  that installed bundle.
- Core owns public schemas (including `ReportManifestSchema`), reference identity,
  notation parsing, formula evaluation, document preparation (`prepareExecutionDocument`
  and `prepareLegacyDocument`), and conversion.
  It needs no Python, React, browser or filesystem access to verify or prepare supplied data.
- React owns MathML rendering, engineering presentation, and the
  `@cs-object/react/workspace` browser shell and layered theme tokens (and re-exports
  Core's document preparation functions for backward compatibility).
  It receives captured assets or API responses; it does not execute Python or read local files.
- CLI owns process and filesystem access, reports, asset policy, HTML/PDF
  publication, and `cso dev` (single-file and multiplexed `--manifest` modes).
- Initializer owns its synthetic project template, thin editable shell (`src/App.tsx`,
  theme overrides, project-owned shadcn components) and setup scripts; it delegates
  workspace UI to `@cs-object/react/workspace` and calculation, verification and
  report routes to the installed CLI.
  [Fresh-project acceptance](../tests/integration/installed/initializer-acceptance.ts)
  exercises published-style dependencies through actual archives.
- Demo consumes packages and explicit data directories through its
  [workspace launcher](../scripts/demo.ts). Root [example preparation](../scripts/prepare-demo-examples.ts)
  reuses CLI verification and asset capture to supply the canonical prepared document.
  It also supplies the Python files in a companion bundle. The demo's
  [source loader](../apps/demo/src/examples/python-source.ts) validates file
  hashes and the document's execution binding before exposing the code to React.
- Library ([library/README.md](../library/README.md)) is an in-repo calculation
  project workspace that dogfoods the `create-cs-object` thin shell, enriched
  `reports.json` manifest, and multiplexed `cso dev --manifest` server while
  staying outside `packages/` and `apps/demo` (nothing in `packages/` or
  `apps/demo` may import from `library/`).

See [ADR 0001](adr/0001-package-ownership-and-cso-handoff.md) for the dependency
decision, [ADR 0002](adr/0002-evidence-and-engineering-presentation.md) for
the distinction between evidence and the displayed calculation, and
[ADR 0006](adr/0006-local-calculation-projects.md) /
[ADR 0007](adr/0007-editable-generated-browser-ui.md) for multiplexed local
project serving and the thin browser shell.

## Other entry points

- [Core exports](../packages/cso-core/src/index.ts) and
  [React exports](../packages/cso-react/src/index.ts) define the public APIs.
- [Rendering](rendering.md) maps JSON adapters, sheet schemas and notation to code.
- [Authoring](authoring.md) points to the Python-owned contract for new `.cso.py` calculations.
- [Integration checks](../tests/integration/README.md) own canonical examples,
  synthetic fixtures and tests across installed packages.

Keep schema fields, function lists and option defaults in their implementations.
Update this map when responsibility or execution order changes.
