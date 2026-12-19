---
name: author-calc
description: Author or update a scoped, self-explanatory .cso.py calculation with verification and PDF inspection.
disable-model-invocation: true
---

# Author a Calculation

Invoke `$author-calc` when creating or updating a calculation in this project.

## 1. Read the brief and inspect existing calculations

1. Read [brief.md](../../../brief.md) and [authoring-contract.md](../../../authoring-contract.md).
2. List existing calculations before writing anything new:

```sh
npm run cso -- calc list calculations --json
```

Reuse any existing calculation whose interface matches via `_cso_bindings`. Ask the user before inventing an assumption that changes the result.

## 2. Scaffold (for a new file)

```sh
npm run cso -- calc new calculations/<name>.cso.py --title "<Title>" --register reports.json
```

Add `--with-svg` only when the brief requires a diagram.

## 3. Write minimal, self-explanatory Python

- Author each `.cso.py` file as a general function covering all branches and allowable cases for future compositions and prints; any default literal inside the declared bounds or choices is valid without "illustrative default" caveats.
- Use descriptive Python identifiers and qualified variable glyphs (bare one-letter variable glyphs are banned; see `authoring-contract.md`).
- Put every fact in the narrowest typed field: `bounds(...)` for single-input intervals, `Literal[...]` + `symbol(labels=...)` for fixed sets, leading `assert` for multi-parameter rules, `symbol(description=...)` for meaning, `@calculation(metadata={"standard": ..., "reference": ..., "keyOutputs": [...]})` for citations and summary selection, and `conditional="table"` for horizontal `if`/`else` tables.
- Omit `text()` by default. Add `text()` only for an assumption made outside this calculation that affects how its result is used or trusted. State each once as one short sentence or bullet.
- Stop once the inputs, constraints, formulas, and outputs requested by `brief.md` are implemented.

## 4. Verify and inspect

```sh
npm run cso -- calc check calculations/<name>.cso.py --project-root calculations --bindings --layout --lint --strict --pdf-dir output
npm run cso -- render-pages output/<id>.pdf --out-dir output/pages --dpi 140
```

Test representative and boundary inputs with `npm run cso -- verify ... --input name=value`. Open every rendered PNG and check notation, units, substitutions, and pagination.

Report source-to-document consistency, independent numerical agreement, and human engineering approval separately, plus any unchecked or failed step.
