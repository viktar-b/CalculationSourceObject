# Author a browser calculator

Open `artifact.html` to try the starter. To change what it calculates, edit
`calculations/report.cso.py` and register each calculation in `reports.json`.
Run `npm run build` from this directory after editing. Building requires Node.js
24+ and Python 3.11+. The finished HTML runs offline in the browser.

## Write the calculation

Use one function decorated with `@calculation(id=..., title=...)` (no `metadata`)
and one `@section(title=..., root=True)`. Use descriptive Python names and
qualified variable glyphs (bare one-letter variable glyphs are banned). Annotate
every input and formula with its numeric type, glyph, description, and unit.
Give each glyph a distinct meaning. Return named outputs that point to inputs or
earlier named quantities. For example:

```python
from typing import Annotated
from cso_python import bounds, calculation, section, symbol, text


@calculation(id="fabric", title="Fabric for a curtain")
@section(title="Panel area", root=True)
def calculate(
    panel_width: Annotated[float, symbol(glyph="w_{pan}", description="Panel width", unit="m"), bounds(gt=0)] = 2.0,
    panel_height: Annotated[float, symbol(glyph="h_{pan}", description="Panel height", unit="m"), bounds(gt=0)] = 3.0,
):
    text(id="assumption", content="Panel dimensions include the hems.")
    fabric_area: Annotated[float, symbol(glyph="A_{pan}", description="Fabric area", unit="m^2")] = panel_width * panel_height
    return {"area": fabric_area}
```

The browser subset accepts `int` and `float` inputs, `bounds(...)`,
`typing.Literal[...]` choices with optional `symbol(labels={...})` dropdowns,
numeric literals, earlier quantity names, parentheses, `+`, `-`, `*`, `/`, `**`,
and unary minus. An input without a default starts blank.

Add `text(id=..., content=...)` only for external assumptions not already shown
by descriptions, bounds, or labels (for example, hem allowances). Omit `text()`
when none apply. Units label quantities; write conversions explicitly in the
formula.

The exporter rejects `@calculation(metadata=...)`, `symbol(...)` keywords
`conditional`, `id`, and `notation_scope`, `assert` preconditions, `if`/`else`
conditionals, math functions, helper calls, external functions, `figure`,
`document_section`, and `table`. If a requested condition is essential, explain
the limitation to the user or switch to a full `create-cs-object` project.
Removing the condition would change their calculation.

## Build and try it

Build from the project directory and open the resulting `artifact.html` as
an interactive HTML Artifact. Keep the Python sources and `reports.json` for
future edits.

The generated file includes the CSO calculation sheet and its input panel.
Open **Inputs**, change a value, and choose **Calculate**. For the curtain
example, a width of 4 m and a height of 3 m should give 12 m². Check the
substituted values under the formula and the named result on its quantity row.
If an input has no default, enter its value before choosing **Calculate**.
The browser clears the previous report when you edit a value and displays the
new report after a successful calculation.
Verification against an actual Python execution is a separate CLI workflow.
When asked to change the calculation itself, edit the Python source and rebuild.

## Put several calculations in one Artifact

Save each calculation under `calculations/` and list the entry functions in
`reports.json`, using the same format as a generated CSO project. For example,
the first entry below uses the curtain calculation above. The second could
calculate the length of tape needed to hem the curtain.

```json
[
  { "id": "fabric", "title": "Fabric area", "source": "calculations/curtain.cso.py", "function": "calculate" },
  { "id": "tape", "title": "Hem tape", "source": "calculations/tape.cso.py", "function": "calculate" }
]
```

Use a distinct ID for each entry. Paths are relative to `reports.json`. Run `npm run build` after updating the list.

The title dropdown follows the order in `reports.json`. Switching sheets
preserves inputs and results while the Artifact stays open. A single report
shows its title directly.
