# Tables, checks, applicability, and booleans

Read this topic when recording pass/fail verdicts (`check`), validity limits (`applicable`), comparing multiple calls of one reusable calculation (`method`, `table`), or emitting true/false table facts (`boolean`).

## Explain one method and compare its cases

Declare `method(id=..., calculation=..., title=...)` before the calls it explains, then `table(...)` after those calls. Prefer "Calculation procedure" to "method" in user-facing titles; the Python call remains `method(...)`.

- The method and every case share one symbolic plan from that source revision. Core checks every case's captured formula structure against the method's formulas; changing an operation, constant, or referenced quantity fails verification even when numbers agree.
- The report identifies the original source module and Python function on the reusable definition and every table using it.
- Definition rows retain the value column and display `—` where no case value is defined. Conditionals inside symbolic `method(...)` blocks render as vertical braces (`"brace"`).
- `cases` maps a heading string to an earlier call result; each call belongs to at most one table.
- `cases_axis="columns"` (default) places cases in columns (fits few cases with many quantities). `cases_axis="rows"` places cases in rows (fits many cases with fewer quantities).
- `column_cap` (optional positive integer) limits data columns per printed part; measured layout fit still decides splits.
- `inputs` and `outputs` select table rows by quantity name (omit either tuple to include all). Selection does not remove formulas, nested calls, text, or figures from the method definition. For a smaller comparison, extract a narrower reusable calculation and call it from both places.
- Select all inputs needed to review the cases, including shared dimensions. Direct output forwarding keeps the helper's captured symbol identity without a copied assignment.
- An empty table does not execute a representative calculation and renders `"No cases evaluated"`, not a passing verdict.

## Engineering checks and applicability

```python
check(
    id="util-limit",
    targets=("util_ratio",),
    explanation="Utilization ratio does not exceed 1.0",
    predicate=util_ratio <= 1.0,
)
applicable(
    id="slenderness-limit",
    targets=("buckling_factor",),
    explanation="Slenderness ratio does not exceed 3.0",
    predicate=slenderness <= 3.0,
)
```

- `check(...)` records an engineering criterion and displays `Pass` or `Fail` beside the unchanged numeric result. Write `explanation` as the criterion, since it appears for both outcomes.
- `applicable(...)` records when a result may be used. When `False`, dependent results show `Not applicable` with the originating explanation while retaining the computed number. Propagation follows only used dependencies, and a failed `check` does not make a value inapplicable.
- Both `check(...)` and `applicable(...)` work directly inside standalone calculations (including root entry `@calculation` functions, `document_section(...)` blocks, and child helpers) without requiring an enclosing `method(...)`, as well as inside declared `method(...)` definitions and comparison tables. Standalone declarations render their verified `Pass`/`Fail` or `Applicable`/`Not applicable` outcomes on their owning section, and propagate inapplicability to dependent quantities and checks across sections. Unlike `boolean(...)`, neither standalone calls nor ungrouped calls of a declared method require a `table(...)`.
- Nested helper outcomes inside a `method(...)` / `table(...)` identify their call path and remain visible even when their quantities are omitted from the table.

## Boolean table rows

Use `boolean(...)` inside a reusable calculation for a `True`/`False` fact that a table should show without implying acceptance:

```python
boolean(
    id="cubic-spring",
    description="Cubic spring included",
    predicate=cubic_coefficient > 0,
)
```

- `predicate` accepts supported numeric comparisons with `and`/`or`, or literal `True`/`False`. It does not create a numeric parameter or public output.
- `table(..., booleans=("cubic-spring",))` selects Boolean rows by ID. Omit `booleans` to include all, or pass `()` to hide optional root Boolean rows. Nested helper Booleans, required checks, applicability, and selected rules remain visible regardless of selection.
- Boolean facts require grouped table cases. An ungrouped invocation fails before execution with `BOOLEAN_REQUIRES_TABLE`. Static procedures and empty comparisons remain supported.

## Table cell meanings

| Cell | Meaning and display |
| --- | --- |
| Number | Recorded number with its declared unit, retained beside any qualification |
| Undefined reusable value | `—` with the absent-value note in that function's scope |
| Boolean | `True` or `False`, without implying acceptance |
| Engineering check | `Pass` or `Fail` against the authored criterion; `Not applicable` when qualified |
| Applicability | `Applicable` or `Not applicable`, with its condition and originating reason |
| Selected rule | Chosen expression and recorded `True`/`False` outcome |

When adding `method` or `table` to an existing run, rebuild the prepared document from the retained execution with `prepareExecutionDocument`; do not rebind an older execution to a new numerical run.
