---
name: author-calc
description: Author or update a constrained .cso.py calculation in this repository using the single-source authoring contract and repo CLI.
disable-model-invocation: true
---

# Author a calculation

Read the single-source [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md) before editing `.cso.py` code. For library placement rules, also read [library/README.md](../../../library/README.md). Load topic files under `packages/cso-python/src/cso_python/authoring/references/` only when the calculation uses that feature (`tables-and-checks`, `external-functions`, `browser-artifacts`, `metadata-and-layout`).

## Core rules

- Stop at the brief. Do not add extra outputs, checks, or clauses outside the requested scope.
- Design each `.cso.py` file as a general function covering all branches and allowable cases for future compositions and prints. Any default literal within declared `bounds(...)` or `Literal[...]` choices is valid; keep defaults unannotated and verify representative and boundary cases across branches.
- Keep calculations self-explanatory without `text()`. Encode limits with `bounds(...)`, discrete options with `Literal[...]` plus `labels=...`, standard identifiers with `metadata={"standard": ..., "reference": ..., "keyOutputs": [...]}`, and definitions with `symbol(description=...)`. Add `text()` only when an assumption made outside this calculation affects the result.
- Never use bare one-letter variable glyphs. Every variable symbol needs a qualified glyph (for example `w_{rect}`, `t_{el}`). Define a qualifier in `text()` only when a reader cannot infer it from `symbol(description=...)` and the figure.
- Put one-line facts in the single owning place instead of duplicating choices, bounds, or callee assumptions in prose or comments.
- Keep root `examples/` and `library/` data out of `packages/` and `apps/`. Never commit `_cso_bindings/` inside `library/calculations/`.

## Workflow

1. Discover existing reusable modules before writing formulas:
   - Library: `npm run lib -- list --scope shared` (or `npm run lib -- list`).
   - Standalone project: `npm run cso -- calc list <dir>`.
2. Check downstream callers before changing an existing interface or unit:
   - Library: `npm run lib -- callers <id-or-path>`.
   - Standalone project: `npm run cso -- calc callers <file.cso.py> --project-root <dir>`.
3. Scaffold a new file when creating one:
   - Library: `npm run lib -- new <relpath> [--id <id>] [--title <title>] [--with-svg]`.
   - Standalone project: `npm run cso -- calc new <file.cso.py> [--with-svg]`.
4. Implement the calculation, keeping passive SVG diagrams aligned with the exact symbol glyphs used in Python.
5. Run static lint and fix every error (and any avoidable warning):
   - Library: `npm run lib -- lint <id-or-path>` (use `--strict` on new files).
   - Standalone project: `npm run cso -- lint <file.cso.py> --strict`.
6. Verify execution, formulas, and layout against the target and affected callers:
   - Library: `npm run lib -- verify <id-or-path> --layout` or `npm run lib -- verify --affected origin/main --layout`.
   - Standalone project: `npm run cso -- calc check <file.cso.py> --project-root <dir> --bindings --layout --lint --strict`.
7. When a visual check is needed or a figure changed, render PNG pages and inspect them directly:
   - Library: `npm run lib -- render <id-or-path> --out-dir .scratch/renders`.
