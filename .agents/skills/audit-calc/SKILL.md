---
name: audit-calc
description: Audit rendered calculation HTML, PDF, and PNG pages before reading Python source, keeping visual, numerical, and engineering judgments separate.
disable-model-invocation: true
---

# Audit a calculation

Apply [Core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants) and the visual checklist in [Verification and completion](../../../packages/cso-python/src/cso_python/authoring.md#verification-and-completion) from the single-source [authoring contract](../../../packages/cso-python/src/cso_python/authoring.md). Inspect the rendered document from a reviewer's perspective first, then read source only to confirm discrepancies.

## Workflow

1. Render fresh pages without reading the `.cso.py` body first:
   - Library: `npm run lib -- render <id-or-path> --out-dir .scratch/renders --dpi 140`.
   - Standalone file: run `npm run cso -- calc check <file.cso.py> --bindings --layout --pdf-dir .scratch/renders/<slug>` followed by `npm run cso -- render-pages .scratch/renders/<slug>/<slug>.pdf --out-dir .scratch/renders/<slug> --dpi 140`.
2. Open every generated PNG page with `read_file` and verify every item in [Verification and completion](../../../packages/cso-python/src/cso_python/authoring.md#verification-and-completion).
3. Run static lint:
   - Library: `npm run lib -- lint <id-or-path>`.
   - Standalone file: `npm run cso -- lint <file.cso.py>`.
4. Perform an independent numerical spot-check of the rendered formulas and key outputs using the inputs printed on the page (not by reading Python cached values). Judge accuracy across allowable inputs and branches per [Core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants).
5. Only after completing steps 2 to 4, open the `.cso.py` source if needed to pinpoint the exact line behind any defect.

## Report format

- List exact rendered artifacts inspected (page paths and DPI).
- Separate findings by severity (`defect`, `clarity`, `nit`) and state whether each affects numerical correctness, notation, or layout.
- Report `cso verify`, lint, and layout results separately from the independent spot-check and human engineering approval per [Core invariants](../../../packages/cso-python/src/cso_python/authoring.md#core-invariants).
