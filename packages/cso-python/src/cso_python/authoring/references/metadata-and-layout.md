# Metadata, layout, and linting

Read this topic when curating a report's summary card, header metadata, diagrams, or addressing `cso lint` findings.

## Curated calculation metadata

Use `@calculation(metadata={...})` with these three keys (all JSON-native; omit what is not needed):

```python
@calculation(
    id="beam-bending",
    title="Simply supported beam bending",
    metadata={
        "standard": "BS EN 1993-1-1:2005 Cl. 6.2.5",
        "reference": "https://example.org/worked-example",
        "keyOutputs": ["moment_max", "utilization"],
    },
)
@section(id="beam-bending", title="Bending check", root=True)
def calculate():
    ...
```

- **`standard`** and **`reference`** render in the document header strip below the title. Do not repeat them as the first sentence of a `text()` block.
- **`keyOutputs`** lists the **1–4** headline public return-dictionary keys to pin into the `Key results` summary card at the top of the sheet. Every name must match a key in the final return dictionary (checked by `cso lint`). Keep `keyOutputs` tightly curated to final engineering answers (governing resistance, governing utilization, primary section properties) — omit intermediate calculation steps, upstream inputs/properties already shown earlier, and `Final` constants already shown in the `Constants` band. Always declare `keyOutputs` when a calculation returns more than 4 outputs.
- When `keyOutputs` is omitted, `Key results` excludes `Final` constants (when at least one derived output exists) and displays up to 4 derived outputs (or the last 4 if more than 4 exist).

## Automatic report layout features

You do not need to hand-author these structures in `text()`:
- **Input bounds** render inline in the `NOTES` column as a MathML ray or range gauge with the optional `reason`.
- **Discrete choices** (`Literal` + `labels`) render as a vertical left-bordered domain sub-row directly beneath the input row (`glyph ∈ ...`), with the active choice highlighted.
- **Leading `assert` preconditions** render as an `INPUT CONSTRAINTS` block with MathML predicates and messages.
- **Explicit `Final` constants** render in a dedicated `Constants` (`Fixed basis (non-input)`) sub-band below leading inputs when declared at module scope or before the first formula, or inline with a `Const` badge when declared mid-body.
- **Key results** appear automatically above the first section (curated via `keyOutputs`).
- **Contents TOC** appears automatically when a report has 5 or more sections.
- **Hero figure** is hoisted automatically above the first root section's body when a figure is placed inside it.
- **Long additions** (more than 4 left-associated terms) wrap across aligned lines automatically.
- **Trivial pass-through aliases** outside `method(...)` collapse automatically; direct forwarding shows its origin inline (`From <glyph>`).
- **Output rows** show the pale-blue highlight on the header row only, with derivations on white inside the navy left rule.

## Diagrams (passive SVG)

When adding a figure as `diagram.svg` next to `calculate.cso.py`:
- Use passive SVG 1.1 only (no `<!DOCTYPE>`, `<!ENTITY>`, `<script>`, `<foreignObject>`, inline `on*` event handlers, or external URLs).
- Match every diagram label to the exact qualified glyph declared in Python (for example, `<tspan baseline-shift="sub">`).
- Use a white background and clean high-contrast palette (`#dbeaf4` section fill, `#1e3a5f` stroke, `#667085` dimension lines, `#101828` labels).

## Static quality checks (`cso lint`)

Run `cso lint <path-or-dir> [--project-root <dir>] [--strict] [--json]` to catch redundant prose and structural drift before review:

| Code | Severity | Meaning and fix |
| --- | --- | --- |
| `UNKNOWN_KEY_OUTPUT` | error | Entry in `metadata["keyOutputs"]` is not in the final return dictionary. Fix or remove the key. |
| `KEY_OUTPUTS_EXCESSIVE` | warning | `metadata["keyOutputs"]` lists more than 4 entries. Trim to the 1–4 headline engineering results. |
| `KEY_OUTPUTS_UNCURATED` | warning | Calculation returns more than 4 outputs without declaring `metadata["keyOutputs"]`. Declare the 1–4 headline results explicitly. |
| `CONDITIONAL_TABLE_TOO_SMALL` | warning | `symbol(..., conditional="table")` is attached to an `if`/`else` chain with fewer than 5 branches. Remove `conditional="table"` to render a piecewise brace. |
| `SVG_NON_PASSIVE` | error | Co-located `figure()` SVG contains active or external markup. Replace with passive SVG 1.1. |
| `SINGLE_PARAM_ASSERT` | warning | Leading `assert` checks a single parameter against a literal bound. Move to `bounds(...)`. |
| `UNMARKED_CONSTANT_LITERAL` | warning | Body annotated assignment holds a fixed numeric literal without `Final[...]`. Wrap in `Final[...]` or import a shared module-level `Final` constant. |
| `CONSTANT_EXPOSED_AS_INPUT` | warning | Calculation parameter duplicates a project-declared `Final` constant's glyph or name. Import the `Final` constant instead of exposing it as a mutable input. |
| `COMMENT_DUPLICATES_CHOICES` | warning | `symbol(comment=...)` repeats values already declared in `Literal`/`labels`. Remove the duplicate list. |
| `TEXT_DUPLICATES_CHOICES` | warning | `text()` enumerates `Allowed values: ...` already declared in `Literal`/`labels`. Remove the duplicate list. |
| `TEXT_DUPLICATES_BOUNDS` | warning | `text()` restates a numeric interval already captured by `bounds(...)`. Remove the duplicate line. |
| `TEXT_GLOSSARY_REDUNDANT` | warning | `text()` writes `"<x> means <desc>"` matching a symbol's own `description`. Remove it. |
| `TEXT_OVERSIZED` | warning | Single `text()` exceeds 600 characters or 6 bullet items. Trim to external assumptions only. |
| `TEXT_DUPLICATES_CALLEE` | warning | Parent `text()` duplicates a direct callee's `text()` content. Keep it only in the owning calculation. |
| `SVG_GLYPH_MISMATCH` | info | SVG text does not include any declared qualified glyph base from the calculation. Align diagram labels. |

Advisory findings exit `0` unless `--strict` is passed; `error` findings exit `1`.
