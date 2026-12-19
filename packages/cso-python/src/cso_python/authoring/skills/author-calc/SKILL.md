---
name: author-calc
description: Author, edit, or compose .cso.py calculations. Use when creating formulas, changing inputs, bounds, choices, or units, or scaffolding a calculation in a CSO project.
---

# Author a calculation

Read `brief.md` (if present) and the exported [authoring contract](../../../authoring-contract.md) before editing `.cso.py` code. Follow [Core invariants](../../../authoring-contract.md#core-invariants), and load topic files from [Optional reference topics](../../../authoring-contract.md#optional-reference-topics) only when the calculation uses that feature.

In a `create-cs-object` project, run `npm run cso -- ...` for every `cso` command below. In a Python-only environment without the Node CLI, use `python -m cso_python <catalog|bindings|lint|execute>`.

## Workflow

1. Discover existing calculations before writing new formulas and reuse matching interfaces via `_cso_bindings`:

```sh
cso calc list <project-root> --json
```

2. Check downstream callers before changing an existing interface or unit:

```sh
cso calc callers <file.cso.py> --project-root <project-root> --json
```

3. Scaffold a new calculation when creating one (add `--with-svg` when a diagram is needed, and `--register reports.json` when `reports.json` is present):

```sh
cso calc new <project-root>/<name>.cso.py --title "<Title>"
```

4. Implement the calculation per [authoring-contract.md](../../../authoring-contract.md), then run bindings, lint, layout, and PDF checks:

```sh
cso calc check <file.cso.py> --project-root <project-root> --bindings --layout --lint --strict --pdf-dir output
cso render-pages output/<id>.pdf --out-dir output/pages --dpi 140
```

5. Exercise representative and boundary inputs across branches with `cso verify ... --input name=value`. Open every rendered PNG and check it against [Verification and completion](../../../authoring-contract.md#verification-and-completion).
6. Report outcomes using the three separate judgments in [Core invariants](../../../authoring-contract.md#core-invariants), plus any unchecked or failed step.
