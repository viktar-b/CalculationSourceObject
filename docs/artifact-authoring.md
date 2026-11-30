# Author a browser calculator

The CSO artifact kit builds one editable HTML file from one or more calculations.
Ask the user what they want to calculate, which inputs they want to change,
and which assumptions to show. Save each calculation as a UTF-8 `.cso.py` file.

## Write the calculation

Use one function decorated with `@calculation(id=..., title=...)` and one
`@section(title=..., root=True)`. Use descriptive Python names. Annotate every
input and formula with its numeric type, display glyph, description and unit.
Give each glyph a distinct meaning. Return named outputs that point to inputs or
earlier named quantities. For example:

```python
from typing import Annotated
from cso_python import calculation, section, symbol, text


@calculation(id="fabric", title="Fabric for a curtain")
@section(title="Panel area", root=True)
def calculate(
    panel_width: Annotated[float, symbol(glyph="w_{pan}", description="Panel width", unit="m")] = 2.0,
    panel_height: Annotated[float, symbol(glyph="h_{pan}", description="Panel height", unit="m")] = 3.0,
):
    text(id="assumption", content="The panel is rectangular. The dimensions include the hems.")
    fabric_area: Annotated[float, symbol(glyph="A_{pan}", description="Fabric area", unit="m^2")] = panel_width * panel_height
    return {"area": fabric_area}
```

The browser subset accepts `int` and `float` inputs, numeric literals, earlier
quantity names, parentheses, `+`, `-`, `*`, `/`, `**` and unary minus. Put
assumptions and explanations in `text(id=..., content=...)` in reading order.
Units label quantities. Write any required conversion explicitly in the formula.
An input without a default starts blank. The exporter reports unsupported
features such as assertions, helper calls, external functions, figures and
tables. If a requested condition is essential, explain the limitation to the
user. Removing the condition would change their calculation.

## Build and try it

The kit includes the CSO Python library, CLI, browser runtime and styles. Its
build environment needs Python 3.11+ with the standard `venv` module and Node.js
24+. Package downloads and a local server are unnecessary. Run these commands
in the authoring environment, substituting the paths and function name you used:

```sh
python cso-artifact-kit.zip guide
python cso-artifact-kit.zip build curtain.cso.py --function calculate --out curtain.html
```

If the environment extracted the ZIP, use `python path/to/__main__.py` in place of
`python cso-artifact-kit.zip`. Present the **generated HTML** as an interactive
HTML Artifact and return the Python source. Preserve the HTML, embedded runtime
and formulas when passing the file to the Artifact viewer. If the viewer cannot
run the generated file, return it as a download and describe what happened.

The generated file includes the CSO calculation sheet and its input panel.
Open **Inputs**, change a value and choose **Calculate**. For the curtain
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

Use a distinct ID for each entry. Paths are relative to `reports.json`. Pass
that file to the same builder.

```sh
python cso-artifact-kit.zip build reports.json --out curtain.html
```

Open the **generated HTML** as one Artifact and return all source files and
`reports.json` for revisions. The toolbar lists the reports in the order given.
Switching reports preserves each one's inputs and working for as long as the
Artifact stays open. A single report displays its title directly.
