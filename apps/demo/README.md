# CSO demo

This Next.js app explains constrained Python authoring, the
CalculationSourceObject and its FormulaSheet / prepared-document presentations.
Source-to-document consistency, independent numerical agreement, document
preservation and visual inspection are separate checks. Rendering and printing
do not establish human engineering approval. See the [domain terms](../../CONTEXT.md)
and [rendering guide](../../docs/rendering.md) for the owning definitions.

The app consumes public exports from `@cs-object/core` and
`@cs-object/react`. It builds and tests with its own files and declared
dependencies. Install the local package archives together using
[consumer setup](../../docs/development.md#local-package-consumers), then run
these commands from this app directory:

```sh
npm install
npm run build
npm run typecheck
npm run lint
npm test
```

Supply optional data directories when starting or building the app:

- `CSO_GALLERY_DIRECTORY`: CSO `.json` files. Files beginning with `_` or `.`
  are auxiliary files and are ignored. Every selected document is validated.
- `CSO_EXAMPLES_DIRECTORY`: validated `.prepared.json` files for Examples,
  with optional matching `.source.json` files containing their original Python.

An explicit `CSO_GALLERY_DIRECTORY` selects the mathematical viewer for Examples,
including when it is an empty string. Otherwise Examples reads prepared documents
from `CSO_EXAMPLES_DIRECTORY`.

Without these inputs the gallery and prepared-document viewer show empty states.
The statically generated pages read these directories at build time; rebuild
after changing production data. The loaders accept any supplied directory and
reject invalid documents. The app owns no engineering catalog and its source,
configuration and tests contain no paths into the workspace examples or fixtures.

From the repository root, `npm run dev` and `npm run build:demo` use the
[launcher](../../scripts/demo.ts). Examples defaults to the maintained
[two-panel calculation](../../examples/two-panel/README.md) at a shared width of
2 m. Root [preparation](../../scripts/prepare-demo-examples.ts) copies the source
to a temporary directory and invokes the public `@cs-object/cli` `bindings` and
`html` commands to verify the execution, check the independent reference, capture
assets, and retain the prepared document and execution receipts. Source
consistency and matching independent reference agreement must pass. Stale
references stop generation and are never silently rebound.

This path needs the installed Python wheel selected by `PYTHON`. Follow
[development setup](../../docs/development.md#setup). It does not produce a PDF
or require Chromium. Generated data and receipts stay in temporary directories
and are removed when the launcher exits. `generated/` directories are ignored;
there is no committed snapshot or refresh command. Each build regenerates from
the current source. Restart development after changing the example.

[Vercel configuration](../../vercel.json) installs the current Python package
into a virtual environment before building. The hosted build therefore has the
same generation prerequisite as local development.

The launcher preserves explicit directory overrides; empty values select empty
states. An explicit Examples or CSO gallery directory skips canonical generation.

Examples shows Python and the calculation side by side from 1024 px, with
Calculation/Python tabs below that width. A file selector exposes the entry and
its local dependencies. Empty `__init__.py` files are omitted from the selector
and retained in the validated source bundle. Execution summaries, hashes,
copy/download controls and printing controls are omitted. The document retains
its input rows, units, formulas, prose and figures.
An explicit CSO gallery is a mathematical projection and omits figures and
standalone prose.

To attach Python to `name.prepared.json`, supply `name.source.json` in the same
directory. The app-owned [source schema](src/examples/python-source.ts) defines
its version, execution binding and UTF-8 file contents. The loader checks every
file hash, the complete source closure and the document's execution binding.
A missing companion keeps the document-only view; an invalid or mismatched
companion fails loading. The root preparation script captures these files from
the temporary source used for the verified execution. Rebuild after source
changes. No engineering source snapshot is committed to the app.

The responsive layout was selected from the prototype retained on branch
`codex/prototype-examples-python` at commit `e1265e4`.

For verified PDF publication and evidence, use [cso pdf](../../packages/cso-cli/README.md).
It verifies one captured execution and prepares the document from that same
execution. Independent references are optional; inspecting every PDF page is a
separate check. Core Python sheet-to-code generation is also available, but
does not execute or verify the generated source. `cs-object` (PyPI) and
`@cs-object/core`, `@cs-object/react`, `@cs-object/cli`, and `create-cs-object`
(npm) are published; C# / TypeScript export and NuGet packaging remain planned.
