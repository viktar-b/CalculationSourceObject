---
name: review-calc
description: Run a blind visual and engineering audit on a rendered calculation report.
disable-model-invocation: true
---

# Review a Calculation

Invoke `$review-calc <calculations/file.cso.py>` to audit a calculation before delivery.

## 1. Run deterministic checks and render pages

```sh
npm run cso -- lint <file.cso.py> --project-root calculations
npm run cso -- calc check <file.cso.py> --project-root calculations --layout --pdf-dir output/review
npm run cso -- render-pages output/review/<id>.pdf --out-dir output/review/pages --dpi 140
```

## 2. Inspect rendered output first

Open every PNG in `output/review/pages/` before reading the Python source. Check:
- Every input has the right unit, default, and bound gauge or choice list.
- Every formula, substitution, and output is legible, unclipped, and free of unit mismatches.
- Any diagram matches the declared glyphs and sign conventions.
- Prose is absent unless stating an external assumption or exclusion that affects the result; flag duplicated bounds, choice lists, or tautological explanations.
- Any critical external assumption missing from the sheet (load basis, boundary condition, sign convention, applicability limit).

## 3. Cross-check numbers independently

Compute expected values for at least one representative case and one boundary case independently of the execution output. Compare against the displayed report values and note any discrepancy. Judge accuracy across allowable inputs and branches rather than flagging valid in-range defaults as calculation defects.

## 4. Report

List defects with page number, observed output, expected behavior, and severity. Report these three states separately:
1. Source-to-document consistency (from `cso verify` and `--check-layout`).
2. Independent numerical agreement (from your independent check or bound reference file).
3. Human engineering approval (always pending until a qualified engineer signs off).
