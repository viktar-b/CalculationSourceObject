---
name: author-calc
description: Author or update a constrained .cso.py calculation in a CSO project using the exported authoring contract, deterministic CLI, and visual inspection.
disable-model-invocation: true
---

# Author a Calculation

Read `brief.md` (if present) and the exported [authoring contract](../../../authoring-contract.md) before editing `.cso.py` code. Follow its [core invariants](../../../authoring-contract.md#core-invariants), and load topic references under `authoring/references/` only when the calculation uses that feature (`tables-and-checks`, `external-functions`, `browser-artifacts`, `metadata-and-layout`).

## Workflow

1. Discover existing calculations before writing new formulas and reuse matching interfaces via `_cso_bindings`:

```sh
npm run cso -- calc list calculations --json
```

2. Check downstream callers before changing an existing interface or unit:

```sh
npm run cso -- calc callers calculations/<name>.cso.py --project-root calculations --json
```

3. Scaffold a new calculation when creating one (add `--with-svg` only when a diagram is needed):

```sh
npm run cso -- calc new calculations/<name>.cso.py --title "<Title>" --register reports.json
```

4. Implement the calculation per [authoring-contract.md](../../../authoring-contract.md), then run bindings, lint, layout, and PDF checks:

```sh
npm run cso -- calc check calculations/<name>.cso.py --project-root calculations --bindings --layout --lint --strict --pdf-dir output
npm run cso -- render-pages output/<id>.pdf --out-dir output/pages --dpi 140
```

5. Exercise representative and boundary inputs across branches with `npm run cso -- verify ... --input name=value`. Open every rendered PNG to inspect notation, units, substitutions, figures, and pagination.
6. Report source-to-document consistency, independent numerical agreement, and human engineering approval separately, along with any unchecked or failed step.
