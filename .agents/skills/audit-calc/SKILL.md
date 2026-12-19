---
name: audit-calc
description: Audit rendered calculation HTML, PDF, and PNG pages before reading Python source, keeping visual, numerical, and engineering judgments separate.
disable-model-invocation: true
---

# Audit a calculation

Apply the [core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants) and [verification rules](../../../packages/cso-python/src/cso_python/authoring.md#verification-and-completion) from the single-source [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md). Inspect the rendered document from a reviewer's perspective first, then read source only to confirm discrepancies.

## Workflow

1. Render fresh pages without reading the `.cso.py` body first:
   - Library: `npm run lib -- render <id-or-path> --out-dir .scratch/renders --dpi 140`.
   - Standalone file: run `npm run cso -- calc check <file.cso.py> --bindings --layout --pdf-dir .scratch/renders/<slug>` followed by `npm run cso -- render-pages .scratch/renders/<slug>/<slug>.pdf --out-dir .scratch/renders/<slug> --dpi 140`.
2. Open every generated PNG page with `read_file` and check:
   - Every input, unit, bound gauge, choice list, formula, substitution, table, figure, and key result is legible, unobstructed, and free of overflow, clipping, double highlights, or awkward page splits.
   - Figures are crisp and use the exact glyphs shown in formulas.
   - Any `text()` states only assumptions made outside this calculation rather than repeating typed fields or formulas.
   - Key results match the stated scope and carry correct units and pass/fail status where applicable.
3. Run static lint:
   - Library: `npm run lib -- lint <id-or-path>`.
   - Standalone file: `npm run cso -- lint <file.cso.py>`.
4. Perform an independent numerical spot-check of the rendered formulas and key outputs using the inputs printed on the page (not by reading Python cached values), judging accuracy across allowable inputs and branches per [Core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants).
5. Only after completing steps 2 to 4, open the `.cso.py` source if needed to pinpoint the exact line behind any defect.

## Report format

- List exact rendered artifacts inspected (page paths and DPI).
- Separate findings by severity (`defect`, `clarity`, `nit`) and state whether each affects numerical correctness, notation, or layout.
- Report `cso verify` / lint / layout results separately from the independent spot-check, and note clearly that human engineering approval remains required.
