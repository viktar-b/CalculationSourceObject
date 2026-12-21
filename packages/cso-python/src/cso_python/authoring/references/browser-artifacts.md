# Browser artifacts

Read this topic when targeting a standalone offline HTML calculator built with `create-cs-object <name> --artifact` or `python -m cso_python artifact-plan`.

## Supported subset

- Exactly one `@calculation(id=..., title=...)` (no `metadata` or `schema_version`) and one `@section(title=..., id=..., root=True)`.
- Input parameters annotated with `Annotated[float | int, symbol(glyph=..., description=..., unit=..., comment=...)]` (or `TypeAlias`), plus optional:
  - `bounds(gt=/ge=/lt=/le=, reason=...)`
  - `typing.Literal[...]` with optional `symbol(labels={...})` (renders as `<select>`).
  - An input without a default starts blank in the UI.
- Optional explicit constants declared with `typing.Final[Annotated[float | int, symbol(...)]] = <literal>` (at module scope, imported from a local `.py` module, or in the function body); constants are rendered as fixed quantities and never exposed as editable inputs.
- Optional `text(id=..., content=...)` calls with unique IDs in reading order (add only for external assumptions not already visible in descriptions, bounds, or labels).
- Annotated assignments using `+`, `-`, `*`, `/`, `**`, unary minus, parentheses, finite numeric literals, and earlier quantity names.
- One final return dictionary mapping at least one unique key to a named quantity.
- Multiple calculations in one Artifact listed in `reports.json` (`id`, `title`, `source`, `function`).

## Rejected by `artifact-plan`

The exporter fails with `UNSUPPORTED_ARTIFACT_FEATURE` (or duplicate/missing diagnostics) for:
- `@calculation(metadata=...)` (including `standard`, `reference`, and `keyOutputs`).
- `symbol(...)` keywords `conditional` (even `"brace"`), `id`, and `notation_scope`.
- `assert` preconditions, `if`/`else` conditionals, and all `math.*` / builtin math calls (`sqrt`, `min`, `max`, `round`, `abs`, trig, etc.).
- Helper calculation calls, `_cso_bindings` imports, `external_function`, `documented_result`, `figure`, `document_section`, `method`, `table`, `check`, `applicable`, and `boolean`.

If a user's calculation requires an unsupported condition or call, explain the limitation instead of silently removing it, or switch to a full local CSO project (`create-cs-object <name>`).

## Command

```sh
python -m cso_python artifact-plan calculations/report.cso.py --function calculate
```

`artifact-plan` compiles formulas, order, defaults, bounds, and choices without running Python arithmetic. Browser edits evaluate the plan; verification against Python execution remains a separate `cso verify` workflow.
