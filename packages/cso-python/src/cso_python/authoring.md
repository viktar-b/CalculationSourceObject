# Calculation authoring

Language contract for `.cso.py` calculations shipped by `cs-object`.
Read or export the guide matching your installed package with:

```sh
cso authoring --out-dir .
cso authoring --out-dir . --check
cso authoring --list
cso authoring <topic>
```

Python-only equivalent: `python -m cso_python authoring`. Generated projects export `authoring-contract.md`, `authoring/`, and `.agents/skills/` during `npm run setup`. Write files as UTF-8 with LF line endings.

Python 3.11+ executes trusted local calculations; the matching CSO CLI and core independently verify formulas and render reports. Python execution alone does not establish numerical consistency or human engineering approval.

## Core invariants

Every `.cso.py` calculation and review follows these four rules:

1. **General functions over the declared domain.** Design every entry function to evaluate accurately across all inputs permitted by its `bounds`, `Literal` choices, and leading `assert` checks. Treat each calculation as a reusable function serving downstream compositions, case sweeps, and printed reports across every branch. Keep defaults valid and unremarkable within the declared domain, and judge accuracy across representative and boundary cases rather than tuning defaults, flagging valid in-range defaults as defects, or writing "illustrative default" caveats.
2. **Scoped and self-explanatory without `text()`.** Implement only what the brief requests. Put each fact once in the narrowest typed field (`bounds`, `Literal` + `labels`, leading `assert`, `symbol(description=...)`, `metadata`). Add `text()` only when an assumption made outside this calculation changes how its result is used or trusted.
3. **Qualified variable glyphs everywhere.** Use compact qualified glyphs (for example `w_{rect}`, `t_{el}`, `r"\rho_{mat}"`) for every variable symbol and match them exactly in diagram labels. Bare one-letter variable glyphs are disallowed in new calculations; preserve bare published glyphs only when reproducing an identified external calculation recorded via `@calculation(metadata={"reference": ...})`.
4. **Three separate judgments.** Report source-to-document consistency (`cso verify` and `--check-layout`), independent numerical agreement (established independently of the execution under test), and human engineering approval (always pending until a qualified engineer signs off) separately.

## Self-explanatory by default

Place each fact in the narrowest typed field below instead of repeating it in prose:

| Fact | Put it here |
| --- | --- |
| Single-input numeric interval | `bounds(gt=/ge=/lt=/le=, reason=...)` |
| Fixed discrete input set | `typing.Literal[...]` + `symbol(labels={...})` |
| Fixed engineering constant (non-input) | `typing.Final[Annotated[float \| int, symbol(...)]] = <literal>` |
| Multi-input precondition | Leading `assert comparison, "Requirement"` |
| Quantity meaning | `symbol(description=...)` |
| Short clause citation or per-row caveat | `symbol(comment=...)` (keep concise; omit when already shown by `bounds`/`labels`) |
| Standard, reference URL, headline summary | `@calculation(metadata={"standard": ..., "reference": ..., "keyOutputs": [...]})` (1–4 headline results) |
| Large `if`/`else` lookup table (5+ branches) | `symbol(..., conditional="table")` on a body `if`/`else` chain with 5+ branches (use default brace for 2–4 branches) |
| External assumption affecting this calculation | `text(id=..., content=...)` |
| Pass/fail check, applicability, or case comparison | `check`, `applicable` (standalone or inside `method`), `method`, `table`, `boolean` |

When an external assumption applies (upstream idealization, sign convention, exclusion, or code caveat), state it once in `text()` as one short sentence or bullet. Check existing calculations with `cso calc list --json` before creating a new one.

## Names, notation, and prose

Use descriptive Python identifiers for parameters, intermediates, outputs, and calls (such as `first_panel`, `total_area`); avoid one-letter Python identifiers and arbitrary abbreviations.

Declare displayed notation with `symbol(glyph=...)` and match it in diagram labels:
- Keep standard units unchanged (`m`, `mm`, `N/mm^2`, `kg`). Use `""` for dimensionless quantities.
- Wrap multi-character subscripts and superscripts in braces, and use raw strings for Greek names (`r"\rho_{mat}"`). The notation parser is not LaTeX; `\mathrm` and `\frac` are unsupported.
- Define a qualifier in `text()` only when a reader cannot infer it from `symbol(description=...)` and the figure.

Inside `text(id=..., content=...)`, blank lines separate paragraphs, `- ` or `• ` start bullet items, `<=`/`>=`/`!=` render as `≤`/`≥`/`≠`, and inline `A_x`, `A_{x}`, and `x^2` format subscripts and superscripts. Place `text(...)` and `figure(...)` calls in reading order.

## Parameters, constraints, and outputs

Each entry function carries `@calculation(id=..., title=..., metadata=...)`, `@section(title=..., id=..., root=True)`, typed numeric parameters, and one final return dictionary mapping nonempty string keys to documented local quantities, inherited parameters, or earlier child outputs. Put arithmetic in an annotated assignment before returning it.

Share reusable `Annotated` / `TypeAlias` definitions in a local metadata module containing only literal declarations (no runtime side effects):

- **Numeric types are runtime promises.** `int` accepts Python `int` only (rejects `1.0` and booleans) within `±(2**53 - 1)`. `float` accepts finite `int` and `float` without coercion (use `float` whenever division can produce a fraction). Defaults must be finite numeric literals.
- **Discrete choices (`Literal` + `labels`).** Restrict an input to a finite ordered set with `typing.Literal[...]` (all `int` or all `float`, no booleans or duplicates). Add optional `labels={...}` on `symbol(...)` mapping **every** declared choice to a display string. Choices render as a dropdown in interactive UIs and as a vertical domain sub-row in reports. Defaults must belong to the set (`INVALID_DEFAULT_CHOICE`); invalid inputs fail with `INPUT_CHOICE_INVALID`.
- **Numeric intervals (`bounds`).** Import `bounds` from `cso_python` and place `bounds(gt=..., ge=..., lt=..., le=..., reason=...)` beside `symbol(...)` in `Annotated[...]` (or in a `TypeAlias`). Specify at least one endpoint; combine neither `gt` with `ge`, `lt` with `le`, duplicate `bounds`, nor `bounds` with `Literal`. Endpoints must be finite literals (integers for `int` parameters; `-0.0` normalizes to `0.0`); `lower < upper` and non-empty discrete `int` intervals are required. Optional `reason` is a nonempty string literal. Bounds enforce at planning, runtime (including direct Python calls and `python -O`), and in browser UIs, and render as an inline gauge or ray. Bounds are valid only on input parameters and `TypeAlias` declarations.
- **Multi-parameter preconditions (`assert`).** Put leading `assert comparison, "Actionable requirement"` statements before any calculation content, referencing parameters and module-level `Final` constants only. Failed assertions raise `INPUT_PRECONDITION_FAILED` and render in an `INPUT CONSTRAINTS` block. Use `bounds` for single-parameter intervals and `assert` for relational checks between parameters.
- **Explicit constants (`typing.Final`).** Declare fixed engineering constants (such as material elastic modulus `E = 210000.0` or density `ρ = 7850.0`) with `typing.Final[Annotated[float | int, symbol(...)]] = <finite numeric literal>`, either at module scope (before `def`, importable directly from local `.py` modules without `_cso_bindings`) or inside a calculation body for single-calculation constants. `Final` constants are strictly excluded from mutable calculation inputs (`describe`, UI forms, and hosted APIs), cannot be shadowed by parameters or body assignments, and disallow `bounds`, `Literal`, `conditional`, `id`, `root_key`, non-literal expressions, and `int`/`float` mismatches (`CONSTANT_TYPE_MISMATCH`). Referenced module constants are materialized lazily once at the lowest common ancestor across composed calculations and render in a dedicated `Constants` (`Fixed basis (non-input)`) sub-band below leading inputs; inline mid-body constants render in reading order with a `Const` badge.
- **Conditional display (`conditional`).** Inline `a if cond else b` renders as a vertical piecewise brace by default (`conditional="brace"`). **Use the default piecewise brace whenever it fits cleanly, and always for conditionals with fewer than 5 branches (2–4 cases).** Reserve `conditional="table"` strictly for lookup chains with **5 or more branches** (4+ `if` clauses plus `else`) on a body `symbol(...)` whose root expression is an `if`/`else` chain; using `conditional="table"` for fewer than 5 branches is flagged by `cso lint`. `conditional` is rejected on parameters, return annotations, `TypeAlias` declarations, `external_function` quantities (`INVALID_EXTERNAL_DECLARATION`), `Final` constants, and non-conditional roots (`INVALID_METADATA`). It does not affect the definition fingerprint. Symbolic `method(...)` blocks always render as `"brace"`.

## Formulas and document items

Supported operations: numeric literals, references, unary minus, `+`, `-`, `*`, `/`, `**`, `math.pi` (or imported `pi`), and the 22 calls below (`abs`, `round`, `min`, `max` as builtins; all others as `math.<name>` or `from math import <name>`):

`abs`, `sqrt`, `ceil`, `floor`, `round`, `min`, `max`, `exp`, `log`, `radians`, `degrees`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `hypot`.

Key semantics and gotchas:
- `abs` preserves numeric kind and turns `-0.0` into `0.0`.
- `min` and `max` take 2+ positional arguments, evaluate **all** operands eagerly (no keyword/iterable/starred forms), and return the first operand on ties.
- `round(x)` uses ties-to-even and returns `int`; `round(x, digits)` preserves numeric kind (binary64: `round(2.675, 2) == 2.67`) and keeps the sign of `-0.0`.
- `log(x)` is natural log; `log(x, base)` requires positive `base != 1`. Trig calls use radians and return `float`; `asin`/`acos` require `[-1, 1]`. `hypot()` takes 0+ positional coordinates (`hypot() == 0.0`).
- Conditional expressions `a if cond else b` support `<`, `<=`, `>`, `>=`, `==`, `!=`, chained comparisons (shared operand evaluated once), `and`, `or`, `not`, and Boolean-only `^` (parenthesize around `^`: `(x > 0) ^ (y > 0)`). Untaken branches skip arithmetic at runtime, but every dormant node and literal is still validated statically.
- Units are labels only; write unit conversions in explicit annotated assignments.
- `document_section(id=..., title=...)` groups one child level of symbols, text, and figures (no nested groups, calls, or returns).
- `figure(id=..., path=..., media_type=..., caption=..., alt=...)` embeds a module-relative PNG, JPEG, or passive SVG asset. Missing assets fail.
- `documented_result(value)` marks an explicitly unverified result and blocks verified PDF publication.

## Bindings, composition, and repeated symbols

Every `.cso.py` path beneath the generation root must use valid Python identifiers (use `hot_formed_i/calculate.cso.py`, not hyphens). Generate typed `_cso_bindings` handles before importing another calculation, and never edit `_cso_bindings/`:

```sh
cso bindings calculations
cso bindings calculations --check
```

Regenerate bindings after a fresh checkout or interface change (parameter names, types, defaults, bounds, choices, metadata, or selected output). Formula-only edits and `conditional` edits keep bindings current.

When a nested calculation imports sibling modules through `_cso_bindings`, pass `--project-root <generation-root>` to `cso verify`, `cso html`, `cso pdf`, `cso dev`, or `cso calc check` (or set `"projectRoot"` in `reports.json`). Omitting `--project-root` defaults to the entry file's directory.

- Each call runs once, places its child section at the call site, and occupies its own source line. Forward documented caller quantities directly; callee units must match exactly.
- Repeated calls sharing a glyph are automatically qualified by call-binding initials (`first_panel`, `second_panel` -> `A_{rect,fp}`, `A_{rect,sp}`). Duplicate glyphs in one invocation fail.
- To reuse a glyph intentionally in distinct contexts, set `symbol(..., notation_scope="x-axis")` and `notation_scope="y-axis"`.

## Optional reference topics

Read only the topic your calculation uses (via the file links below or `cso authoring <topic>`):

- **Comparing cases, checks, applicability, or Boolean rows (`method`, `table`, `check`, `applicable`, `boolean`):** [tables-and-checks.md](authoring/references/tables-and-checks.md)
- **Wrapping an external Python adapter (`external_function`):** [external-functions.md](authoring/references/external-functions.md)
- **Building a standalone offline browser Artifact (`artifact-plan`):** [browser-artifacts.md](authoring/references/browser-artifacts.md)
- **Curating `KEY RESULTS`, header metadata, TOC, layout, and `cso lint`:** [metadata-and-layout.md](authoring/references/metadata-and-layout.md)

Runnable exemplars (verified and lint-clean):
- Self-explanatory calculation with zero `text()`: [minimal.cso.py](authoring/examples/minimal.cso.py)
- Discrete choices, bounds, relational `assert`, `conditional="table"`, and `keyOutputs`: [choices_and_table.cso.py](authoring/examples/choices_and_table.cso.py)
- Recording one external assumption in `text()`: [external_assumption.cso.py](authoring/examples/external_assumption.cso.py)

## Verification and completion

A calculation is complete when:
1. Only the inputs, constraints, formulas, figures, and outputs requested by the brief are present, and no `text()` repeats information already captured by `bounds`, `labels`, `assert`, `description`, or formulas.
2. `cso bindings <dir> --check` (if composed), `cso lint <file>`, and `cso verify <file> --function <name>` pass for representative and boundary inputs across branches.
3. `cso html <file> --function <name> --out output/<name>.html --check-layout` passes for content or layout changes; `cso pdf` passes when delivering a PDF, and every delivered page is inspected visually at normal size before reading source code during audits:
   - Every input shows clear description, qualified glyph, value, unit, and any bound gauge or choice list.
   - Formulas, substitutions, tables, and units have no overflow, clipping, double highlights, or awkward page splits, and small conditionals (< 5 branches) render as piecewise braces rather than lookup tables.
   - Diagrams are crisp, unobstructed, match declared glyphs, and reflect sign conventions.
   - Any `text()` states only external assumptions or exclusions, and every critical external assumption affecting the result appears on the sheet.
   - Key results show only the 1–4 headline outputs for the stated scope (not intermediate steps, upstream properties, or fixed constants), with correct units and pass/fail status where applicable.
4. Expected reference numbers are established independently of the execution under test and reported using the three separate judgments in [Core invariants](#core-invariants). Note any unchecked or failed step.

## Author a composed report

From a fresh project root, create these UTF-8/LF files. `calculations/quantities.py` defines shared metadata:

```python
from typing import Annotated, TypeAlias
from cso_python import bounds, symbol

Length: TypeAlias = Annotated[
    float,
    symbol(glyph="l_{edge}", description="Edge length", unit="m"),
    bounds(gt=0),
]
Width: TypeAlias = Annotated[
    float,
    symbol(glyph="w_{rect}", description="Rectangle width", unit="m"),
    bounds(gt=0),
]
Area: TypeAlias = Annotated[
    float,
    symbol(glyph="A_{rect}", description="Rectangle area", unit="m^2"),
]
```

`calculations/geometry.cso.py` defines the reusable rectangle:

```python
from cso_python import calculation, section
from quantities import Area, Length, Width


@calculation(id="rectangle", title="Rectangle area")
@section(title="Rectangle procedure", root=True)
def rectangle(length: Length, width: Width):
    area: Area = length * width
    return {"area": area}
```

Generate bindings with `python -m cso_python bindings calculations`, then write `calculations/composed.cso.py`:

```python
from typing import Annotated
from cso_python import calculation, figure, section, symbol
from quantities import Length, Width
from _cso_bindings.geometry import rectangle


@calculation(id="pair", title="Two equal rectangles")
@section(title="Combined area", root=True)
def calculate(length: Length = 3.0, width: Width = 2.0):
    figure(
        id="pair-sketch",
        path="assets/pair.svg",
        media_type="image/svg+xml",
        caption="Rectangle dimensions",
        alt="Rectangle labelled l_edge and w_rect",
    )
    single = rectangle(length=length, width=width)
    total_area: Annotated[
        float,
        symbol(glyph="A_{pair}", description="Combined area", unit="m^2"),
    ] = 2.0 * single["area"]
    return {"total_area": total_area}
```

`calculations/assets/pair.svg` supplies the figure using the exact declared glyphs:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
  <rect x="70" y="40" width="180" height="100" fill="none" stroke="black"/>
  <text x="130" y="165">l_edge</text><text x="10" y="95">w_rect</text>
</svg>
```

Regenerate bindings and verify from the project root (in a generated project, `npm run cso -- ...` supplies `.venv` Python automatically):

```sh
cso bindings calculations
cso verify calculations/composed.cso.py --function calculate --format json
mkdir -p output
cso html calculations/composed.cso.py --function calculate --out output/composed.html --check-layout --format json
```

Independent basis: 3 m times 2 m equals 6 m² per rectangle; two rectangles equal 12 m². Compare both the intermediate and total (these values are not a bound reference file; bind expected cases using the project's `references/README.md` recipe).
