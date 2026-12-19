---
name: review-calc
description: Audit a rendered CSO calculation visually and numerically before reading its Python source.
disable-model-invocation: true
---

# Review a Calculation

Apply the [core invariants](../../../authoring-contract.md#core-invariants) and [verification rules](../../../authoring-contract.md#verification-and-completion) from the exported [authoring contract](../../../authoring-contract.md). Inspect rendered pages before reading the `.cso.py` source.

## Workflow

1. Run deterministic lint, verification, layout checks, and PDF page rendering:

```sh
npm run cso -- lint <file.cso.py> --project-root calculations
npm run cso -- calc check <file.cso.py> --project-root calculations --layout --pdf-dir output/review
npm run cso -- render-pages output/review/<id>.pdf --out-dir output/review/pages --dpi 140
```

2. Open every PNG in `output/review/pages/` before reading the Python source and check:
   - Every input, unit, bound gauge, choice list, formula, substitution, figure, and key result is legible, unobstructed, and unclipped.
   - Diagrams use the exact glyphs shown in formulas and match sign conventions.
   - Any `text()` states only external assumptions or exclusions rather than repeating typed fields or formulas.
   - No critical external assumption is missing from the sheet.
3. Cross-check expected outputs independently of the execution under test across at least one representative case and one boundary case (using `npm run cso -- verify ... --input name=value` as needed).
4. Open the `.cso.py` source only after steps 2–3 if needed to pinpoint the exact line behind a defect.

## Report

List findings with page number, observed output, expected behavior, and severity (`defect`, `clarity`, `nit`). Report separately:
1. Source-to-document consistency (`cso verify`, `cso lint`, and `--check-layout`).
2. Independent numerical agreement (independent check or bound reference file).
3. Human engineering approval (always pending until a qualified engineer signs off).
