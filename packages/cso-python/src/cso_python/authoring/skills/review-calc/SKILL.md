---
name: review-calc
description: Audit a rendered .cso.py calculation visually and numerically before reading its Python source. Use when reviewing calculation accuracy, notation, diagrams, layout, or HTML/PDF reports.
---

# Review a calculation

Apply [Core invariants](../../../authoring-contract.md#core-invariants) and the visual checklist in [Verification and completion](../../../authoring-contract.md#verification-and-completion). Inspect rendered pages before reading the `.cso.py` source.

In a `create-cs-object` project, run `npm run cso -- ...` for every `cso` command below.

## Workflow

1. Run deterministic lint, verification, layout checks, and PDF page rendering:

```sh
cso lint <file.cso.py> --project-root <project-root>
cso calc check <file.cso.py> --project-root <project-root> --layout --pdf-dir output/review
cso render-pages output/review/<id>.pdf --out-dir output/review/pages --dpi 140
```

2. Open every PNG in `output/review/pages/` before reading the Python source and verify every item in [Verification and completion](../../../authoring-contract.md#verification-and-completion).
3. Cross-check expected outputs independently of the execution under test across at least one representative case and one boundary case (using `cso verify ... --input name=value` as needed).
4. Open the `.cso.py` source only after steps 2 and 3 if needed to pinpoint the exact line behind a defect.

## Report

List exact rendered artifacts inspected (page paths and DPI) and findings with page number, observed output, expected behavior, and severity (`defect`, `clarity`, `nit`). Report verification, independent numerical agreement, and human engineering approval separately per [Core invariants](../../../authoring-contract.md#core-invariants).
