---
name: author-calc
description: Author or update a constrained .cso.py calculation in this repository using the single-source authoring contract and repo CLI.
disable-model-invocation: true
---

# Author a calculation

Read the single-source [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md) starting with [Core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants) before editing `.cso.py` code. For library placement rules, also read [library/README.md](../../../library/README.md). Load disclosed topics from [Optional reference topics](../../../packages/cso-python/src/cso_python/authoring.md#optional-reference-topics) only when the calculation uses that feature.

## Repository boundaries

- Keep root `examples/` and `library/` data out of `packages/` and `apps/`.
- Never commit `_cso_bindings/` inside `library/calculations/`.

## Workflow

1. Discover existing reusable modules before writing formulas:
   - Library: `npm run lib -- list --scope core` or `npm run lib -- list --scope standards/en1993/gen1/cen/clauses` (or `npm run lib -- list`).
   - Standalone project: `npm run cso -- calc list <dir>`.
2. Check downstream callers before changing an existing interface or unit:
   - Library: `npm run lib -- callers <id-or-path>`.
   - Standalone project: `npm run cso -- calc callers <file.cso.py> --project-root <dir>`.
3. Scaffold a new file when creating one:
   - Library: `npm run lib -- new <relpath> [--id <id>] [--title <title>] [--with-svg]`.
   - Standalone project: `npm run cso -- calc new <file.cso.py> [--with-svg]`.
4. Implement the calculation per the [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md), keeping passive SVG diagrams aligned with the declared Python glyphs.
5. Run static lint and fix every error (and any avoidable warning):
   - Library: `npm run lib -- lint <id-or-path>` (use `--strict` on new files).
   - Standalone project: `npm run cso -- lint <file.cso.py> --strict`.
6. Verify execution, formulas, and layout against the target and affected callers, plus representative and boundary inputs across branches:
   - Library: `npm run lib -- verify <id-or-path> --layout` or `npm run lib -- verify --affected origin/main --layout`.
   - Standalone project: `npm run cso -- calc check <file.cso.py> --project-root <dir> --bindings --layout --lint --strict`.
7. When a visual check is needed or a figure changed, render PNG pages and inspect them directly against [Verification and completion](../../../packages/cso-python/src/cso_python/authoring.md#verification-and-completion):
   - Library: `npm run lib -- render <id-or-path> --out-dir .scratch/renders`.
