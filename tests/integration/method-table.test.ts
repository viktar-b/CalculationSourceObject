import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BoundPreparedDocumentSchema,
  PreparedDocumentSchema,
  applicabilityConditionKey,
  deriveApplicability,
  ExecutionResponseSchema,
  verifyExecution,
} from '@cs-object/core';
import {
  PreparedFormulaSheet,
  prepareExecutionDocument,
} from '@cs-object/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';
import { writeExternalMethodProject } from './fixtures/method-external-project.ts';

const repoRoot = join(import.meta.dirname, '../..');
const hostPython = resolvePython(repoRoot);
const directory = mkdtempSync(join(tmpdir(), 'cso-method-table-'));
const python = join(
  directory,
  'venv',
  process.platform === 'win32' ? 'Scripts' : 'bin',
  process.platform === 'win32' ? 'python.exe' : 'python',
);
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');

const rectangle = `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, calculation, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]
Height: TypeAlias = Annotated[float, symbol(glyph="h", description="Height", unit="m")]
Allowance: TypeAlias = Annotated[float, symbol(glyph="c", description="Allowance", unit="m")]

@calculation(id="rectangle", title="Rectangle geometry")
@section(id="geometry", title="Rectangle geometry", root=True)
def rectangle(width: Width, height: Height, allowance: Allowance = 0.0) -> CalculationResults:
    area: Annotated[float, symbol(glyph="A", description="Area", unit="m^2")] = width * height
    perimeter: Annotated[float, symbol(glyph="P", description="Perimeter", unit="m")] = 2 * (width + height)
    return {"area": area, "perimeter": perimeter}
`;

const compare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.rectangle import rectangle

@calculation(id="compare", title="Rectangle comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="rectangle-method", calculation=rectangle, title="How rectangle results are calculated")
    first_panel = rectangle(width=2.0, height=3.0)
    second_panel = rectangle(width=1.0, height=6.0)
    extra_panel = rectangle(width=4.0, height=5.0)
    table(id="rectangle-results", method="rectangle-method", title="Rectangle comparison", cases={"Case A": first_panel, "Case B": second_panel})
    compared: Annotated[float, symbol(glyph="R", description="Compared area", unit="m^2")] = first_panel["area"]
    return {"compared": compared}
`;

const empty = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.rectangle import rectangle

@calculation(id="empty", title="Empty comparison")
@section(id="empty", title="Empty", root=True)
def empty_cases() -> CalculationResults:
    method(id="rectangle-method", calculation=rectangle, title="How rectangle results are calculated")
    table(id="rectangle-results", method="rectangle-method", title="Rectangle comparison", cases={})
    ready: Annotated[float, symbol(glyph="r", description="Ready", unit="")] = 1
    return {"ready": ready}
`;

const publication = compare.replace(
  '    extra_panel = rectangle(width=4.0, height=5.0)\n',
  '',
);
const invalidAxis = compare.replace(
  'cases={"Case A": first_panel, "Case B": second_panel}',
  'cases={"Case A": first_panel}, cases_axis="diagonal"',
);
const rowPublication = publication.replace(
  'cases={"Case A": first_panel, "Case B": second_panel}',
  'cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="rows"',
);

const route = `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, calculation, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]
Height: TypeAlias = Annotated[float, symbol(glyph="h", description="Height", unit="m")]

@calculation(id="route", title="Route")
@section(id="route-section", title="Route", root=True)
def route(width: Width, height: Height) -> CalculationResults:
    chosen: Annotated[float, symbol(glyph="c", description="Chosen", unit="m")] = width if width > height else height
    guarded: Annotated[float, symbol(glyph="g", description="Guarded", unit="m")] = width if width > 0 else 1 / width
    return {"chosen": chosen, "guarded": guarded}
`;

const branchCompare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.route import route

@calculation(id="compare", title="Route comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="route-method", calculation=route, title="How the route is calculated")
    narrow = route(width=4, height=1)
    wide = route(width=1, height=4)
    spare = route(width=2, height=2)
    table(id="route-results", method="route-method", title="Route comparison", cases={"Narrow": narrow, "Wide": wide}, cases_axis="rows")
    compared: Annotated[float, symbol(glyph="R", description="Compared", unit="m")] = narrow["chosen"]
    return {"compared": compared}
`;

const checkedRectangle = rectangle
  .replace(
    'from cso_python import CalculationResults, calculation, section, symbol',
    'from cso_python import CalculationResults, calculation, check, section, symbol',
  )
  .replace(
    '    return {"area": area, "perimeter": perimeter}',
    `    check(id="area-limit", targets=("area",), explanation="Area exceeds 20 square metres.", predicate=area <= 20)
    check(id="perimeter-limit", targets=("perimeter",), explanation="Perimeter stays under 100 metres.", predicate=perimeter < 100)
    return {"area": area, "perimeter": perimeter}`,
  );

const checkedCompare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.checked import rectangle

@calculation(id="compare", title="Checked comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="rectangle-method", calculation=rectangle, title="How rectangle results are calculated")
    first_panel = rectangle(width=2.0, height=3.0)
    second_panel = rectangle(width=8.0, height=3.0)
    extra_panel = rectangle(width=4.0, height=6.0)
    table(id="rectangle-results", method="rectangle-method", title="Rectangle comparison", cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="rows")
    compared: Annotated[float, symbol(glyph="R", description="Compared area", unit="m^2")] = first_panel["area"]
    return {"compared": compared}
`;

const checkedHidden = checkedCompare.replace(
  'cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="rows"',
  'cases={"Case A": first_panel, "Case B": second_panel}, outputs=(), cases_axis="rows"',
);

const box = `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, applicable, calculation, check, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]
Height: TypeAlias = Annotated[float, symbol(glyph="h", description="Height", unit="m")]
Depth: TypeAlias = Annotated[float, symbol(glyph="d", description="Depth", unit="m")]

@calculation(id="box", title="Box volume")
@section(id="box-section", title="Box", root=True)
def box(width: Width, height: Height, depth: Depth) -> CalculationResults:
    area: Annotated[float, symbol(glyph="A", description="Area", unit="m^2")] = width * height
    volume: Annotated[float, symbol(glyph="V", description="Volume", unit="m^3")] = area * depth
    applicable(id="area-limit", targets=("area",), explanation="Area exceeds the method limit.", predicate=area <= 20)
    applicable(id="second-limit", targets=("area",), explanation="Area also exceeds the second limit.", predicate=area <= 10)
    applicable(id="passing-limit", targets=("area",), explanation="This passing condition does not clear the others.", predicate=area > 0)
    check(id="volume-check", targets=("volume",), explanation="Volume exceeds 100 cubic metres.", predicate=volume <= 100)
    chosen: Annotated[float, symbol(glyph="s", description="Chosen side", unit="m")] = width if width > 0 else area
    guard: Annotated[float, symbol(glyph="g", description="Guard", unit="")] = 1 if width > 0 and area > 10 else 0
    return {"area": area, "volume": volume, "chosen": chosen, "guard": guard}
`;

const limitCompare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.box import box

@calculation(id="compare", title="Box comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="box-method", calculation=box, title="How box results are calculated")
    first_panel = box(width=2.0, height=3.0, depth=2.0)
    second_panel = box(width=8.0, height=3.0, depth=2.0)
    extra_panel = box(width=-8.0, height=-3.0, depth=2.0)
    table(id="box-results", method="box-method", title="Box comparison", cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="rows")
    compared: Annotated[float, symbol(glyph="R", description="Compared volume", unit="m^3")] = first_panel["volume"]
    return {"compared": compared}
`;

const limitHidden = limitCompare.replace(
  'cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="rows"',
  'cases={"Case A": first_panel, "Case B": second_panel}, outputs=(), cases_axis="rows"',
);

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const margin = `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, calculation, section, symbol, text

Length: TypeAlias = Annotated[float, symbol(glyph="L", description="Length", unit="m")]

@calculation(id="margin", title="Add a margin")
@section(id="margin-section", title="Margin")
def margin(length: Length) -> CalculationResults:
    """Add one metre of margin."""
    text(id="assumption", content="The margin is one metre.")
    grown: Annotated[float, symbol(glyph="G", description="Grown length", unit="m")] = length + 1.0
    return {"grown": grown}
`;

const panel = `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, calculation, document_section, figure, section, symbol, text
from _cso_bindings.margin import margin

Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]
Height: TypeAlias = Annotated[float, symbol(glyph="h", description="Height", unit="m")]

@calculation(id="panel", title="Panel area")
@section(id="panel-section", title="Panel")
def panel(width: Width, height: Height) -> CalculationResults:
    """Grow each side, then multiply."""
    with document_section(id="assumptions", title="Assumptions"):
        text(id="note", content="Panel sides are grown independently.")
    figure(id="sketch", path="sketch.png", media_type="image/png", caption="Panel sketch", alt="A rectangle")
    wider = margin(length=width)
    taller = margin(length=height)
    product: Annotated[float, symbol(glyph="Q", description="Grown product", unit="m^2")] = wider["grown"] * taller["grown"]
    area: Annotated[float, symbol(glyph="A", description="Area", unit="m^2")] = product
    return {"area": area}
`;

const panelCompare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table, text
from _cso_bindings.panel import panel

@calculation(id="compare", title="Panel comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="panel-method", calculation=panel, title="How panel area is calculated")
    text(id="case-a", content="Case A is the narrow panel")
    first_panel = panel(width=2.0, height=3.0)
    text(id="case-b", content="Case B is the wide panel")
    second_panel = panel(width=1.0, height=6.0)
    table(id="panel-results", method="panel-method", title="Panel comparison", cases={"Case A": first_panel, "Case B": second_panel}, inputs=(), outputs=("area",))
    compared: Annotated[float, symbol(glyph="R", description="Compared area", unit="m^2")] = first_panel["area"]
    return {"compared": compared}
`;

const limitedMargin = margin
  .replace(
    'from cso_python import CalculationResults, calculation, section, symbol, text',
    'from cso_python import CalculationResults, applicable, calculation, section, symbol, text',
  )
  .replace(
    '    text(id="assumption", content="The margin is one metre.")',
    `    applicable(id="length-limit", targets=("length",), explanation="Length exceeds the margin limit.", predicate=length <= 5)
    text(id="assumption", content="The margin is one metre.")`,
  );

const limitedPanel = panel.replace(
  'from _cso_bindings.margin import margin',
  'from _cso_bindings.limited_margin import margin',
);

const limitedCompare = `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.limited_panel import panel

@calculation(id="compare", title="Limited panel comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="panel-method", calculation=panel, title="How panel area is calculated")
    narrow = panel(width=2.0, height=3.0)
    wide = panel(width=8.0, height=3.0)
    table(id="panel-results", method="panel-method", title="Panel comparison", cases={"Narrow": narrow, "Wide": wide}, cases_axis="rows", inputs=(), outputs=("area",))
    compared: Annotated[float, symbol(glyph="R", description="Compared area", unit="m^2")] = narrow["area"]
    return {"compared": compared}
`;

beforeAll(() => {
  const created = spawnSync(
    hostPython,
    ['-m', 'venv', join(directory, 'venv')],
    {
      encoding: 'utf8',
    },
  );
  expect(created.status).toBe(0);
  const installed = spawnSync(
    python,
    [
      '-m',
      'pip',
      'install',
      '--no-deps',
      join(repoRoot, 'packages/cso-python'),
    ],
    { encoding: 'utf8' },
  );
  expect(installed.status, installed.stderr).toBe(0);
  writeFileSync(
    join(directory, 'aliased_compare.cso.py'),
    publication
      .replace(
        'import rectangle\n',
        'import rectangle as renamed_calculation\n',
      )
      .replace('calculation=rectangle', 'calculation=renamed_calculation')
      .replaceAll('= rectangle(', '= renamed_calculation('),
  );
  writeFileSync(
    join(directory, 'forwarded.cso.py'),
    `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, calculation, section, symbol
from _cso_bindings.rectangle import rectangle
Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]
Height: TypeAlias = Annotated[float, symbol(glyph="h", description="Height", unit="m")]
@calculation(id="forwarded", title="Composed rectangle")
@section(id="forwarded", title="Composed rectangle")
def forwarded(width: Width, height: Height) -> CalculationResults:
    geometry = rectangle(width=width, height=height)
    return {"area": geometry["area"], "perimeter": geometry["perimeter"]}
`,
  );
  for (const axis of ['rows', 'columns']) {
    writeFileSync(
      join(directory, `forwarded_${axis}.cso.py`),
      publication
        .replace(
          'from _cso_bindings.rectangle import rectangle',
          'from _cso_bindings.forwarded import forwarded as rectangle',
        )
        .replace(
          'cases={"Case A": first_panel, "Case B": second_panel}',
          `cases={"Case A": first_panel, "Case B": second_panel}, cases_axis="${axis}"`,
        ),
    );
  }
  writeFileSync(join(directory, 'rectangle.cso.py'), rectangle);
  writeFileSync(join(directory, 'compare.cso.py'), compare);
  writeFileSync(join(directory, 'publish.cso.py'), publication);
  writeFileSync(join(directory, 'empty.cso.py'), empty);
  writeFileSync(join(directory, 'invalid_axis.cso.py'), invalidAxis);
  writeFileSync(join(directory, 'rows_publish.cso.py'), rowPublication);
  writeFileSync(join(directory, 'sketch.png'), png);
  writeFileSync(join(directory, 'margin.cso.py'), margin);
  writeFileSync(join(directory, 'panel.cso.py'), panel);
  writeFileSync(join(directory, 'panel_compare.cso.py'), panelCompare);
  writeFileSync(join(directory, 'panel_publish.cso.py'), panelCompare);
  writeFileSync(join(directory, 'route.cso.py'), route);
  writeFileSync(join(directory, 'branch_compare.cso.py'), branchCompare);
  writeFileSync(
    join(directory, 'boolean_route.cso.py'),
    route
      .replace(
        'from cso_python import CalculationResults, calculation, section, symbol',
        'from cso_python import CalculationResults, applicable, calculation, check, section, symbol',
      )
      .replace(
        '    return {"chosen": chosen, "guarded": guarded}',
        `    check(id="nonnegative", targets=("chosen",), explanation="The chosen value is nonnegative.", predicate=not (chosen < 0) ^ (guarded < 0))
    applicable(id="positive", targets=("chosen",), explanation="Exactly one dimension must be positive.", predicate=not ((width <= 0) ^ (height > 0)))
    return {"chosen": chosen, "guarded": guarded}`,
      )
      .replace('width > height', 'not ((width > height) ^ (width == height))')
      .replace('width > 0', 'not (width <= 0)')
      .replace('glyph="w"', 'glyph="w_{in}"')
      .replace('glyph="h"', 'glyph="h_{in}"')
      .replace('glyph="c"', 'glyph="c_{sel}"')
      .replace('glyph="g"', 'glyph="g_{sel}"'),
  );
  writeFileSync(
    join(directory, 'boolean_compare.cso.py'),
    branchCompare.replace(
      'from _cso_bindings.route import route',
      'from _cso_bindings.boolean_route import route',
    ),
  );

  writeFileSync(join(directory, 'checked.cso.py'), checkedRectangle);
  writeFileSync(join(directory, 'checked_compare.cso.py'), checkedCompare);
  writeFileSync(join(directory, 'checked_hidden.cso.py'), checkedHidden);
  writeFileSync(join(directory, 'box.cso.py'), box);
  writeFileSync(join(directory, 'limit_compare.cso.py'), limitCompare);
  writeFileSync(join(directory, 'limit_hidden.cso.py'), limitHidden);
  writeFileSync(join(directory, 'limited_margin.cso.py'), limitedMargin);
  writeFileSync(join(directory, 'limited_panel.cso.py'), limitedPanel);
  writeFileSync(join(directory, 'limited_compare.cso.py'), limitedCompare);
  const wideRectangle = rectangle
    .replace(
      'from cso_python import CalculationResults, calculation, section, symbol',
      'from cso_python import CalculationResults, applicable, calculation, check, section, symbol',
    )
    .replace(
      'return {"area": area, "perimeter": perimeter}',
      `applicable(id="area-limit", targets=("area",), explanation="Area exceeds the method limit.", predicate=area <= 10)
    check(id="perimeter-check", targets=("perimeter",), explanation="Perimeter exceeds twelve metres.", predicate=perimeter <= 12)
    return {"area": area, "perimeter": perimeter}`,
    );
  writeFileSync(join(directory, 'wide_checked.cso.py'), wideRectangle);
  const wideCompare = compare
    .replace(
      'from _cso_bindings.rectangle import rectangle',
      'from _cso_bindings.wide_checked import rectangle',
    )
    .replace(
      'cases={"Case A": first_panel, "Case B": second_panel}',
      'cases={"Case A north": first_panel, "Case B south": second_panel, "Case C east": extra_panel}, column_cap=1',
    );
  const wideRows = wideCompare.replace(
    'column_cap=1)',
    'column_cap=1, cases_axis="rows")',
  );
  writeFileSync(join(directory, 'wide_compare.cso.py'), wideCompare);
  writeFileSync(join(directory, 'wide_rows.cso.py'), wideRows);
  writeFileSync(
    join(directory, 'wide_glyph.cso.py'),
    rectangle.replace('glyph="w"', `glyph="${'W'.repeat(180)}"`),
  );
  writeFileSync(
    join(directory, 'unfit_compare.cso.py'),
    compare.replace(
      'from _cso_bindings.rectangle import rectangle',
      'from _cso_bindings.wide_glyph import rectangle',
    ),
  );
  const tallCases = Array.from({ length: 64 }, (_, index) => {
    const name = `row${String(index + 1).padStart(2, '0')}`;
    return `    ${name} = rectangle(width=${index + 1}.0, height=2.0)`;
  });
  const tallMap = Array.from({ length: 64 }, (_, index) => {
    const name = `row${String(index + 1).padStart(2, '0')}`;
    const heading =
      index === 0
        ? 'North elevation panel with a long wrapped heading'
        : `Case ${String(index + 1).padStart(2, '0')}`;
    return `"${heading}": ${name}`;
  }).join(', ');
  const tallStory = Array.from(
    { length: 60 },
    (_, index) => `Authored method paragraph ${index + 1} remains visible.`,
  ).join(' ');
  const tallRectangle = `${rectangle
    .replace(
      'from cso_python import CalculationResults, calculation, section, symbol',
      'from cso_python import CalculationResults, applicable, calculation, check, figure, section, symbol, text',
    )
    .replace(
      'return {"area": area, "perimeter": perimeter}',
      `text(id="method-story", content="${tallStory}")
    figure(id="sketch", path="sketch.png", media_type="image/png", caption="Panel sketch", alt="A rectangle")
    applicable(id="area-limit", targets=("area",), explanation="Area exceeds the method limit.", predicate=area <= 20)
    check(id="perimeter-check", targets=("perimeter",), explanation="Perimeter exceeds twelve metres.", predicate=perimeter <= 12)
    return {"area": area, "perimeter": perimeter}`,
    )}`;
  writeFileSync(join(directory, 'tall_rectangle.cso.py'), tallRectangle);
  writeFileSync(
    join(directory, 'tall_rows.cso.py'),
    `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.tall_rectangle import rectangle

@calculation(id="compare", title="Tall row comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="rectangle-method", calculation=rectangle, title="How rectangle results are calculated")
${tallCases.join('\n')}
    table(id="rectangle-results", method="rectangle-method", title="Tall rows", cases={${tallMap}}, cases_axis="rows")
    ready: Annotated[float, symbol(glyph="r", description="Ready", unit="")] = 1
    return {"ready": ready}
`,
  );
  const quantityLines = Array.from({ length: 48 }, (_, index) => {
    const name = `extra_${String(index + 1).padStart(2, '0')}`;
    return `    ${name}: Annotated[float, symbol(glyph="e${index + 1}", description="Extra ${index + 1}", unit="m")] = width`;
  });
  writeFileSync(
    join(directory, 'tall_columns.cso.py'),
    `from typing import Annotated, TypeAlias
from cso_python import CalculationResults, applicable, calculation, check, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w", description="Width", unit="m")]

@calculation(id="series", title="Series")
@section(id="series-section", title="Series", root=True)
def series(width: Width) -> CalculationResults:
${quantityLines.join('\n')}
    applicable(id="width-limit", targets=("extra_48",), explanation="Width exceeds the series limit.", predicate=width <= 1)
    check(id="width-check", targets=("extra_01",), explanation="Width exceeds one metre.", predicate=width <= 1)
    return {${Array.from({ length: 48 }, (_, index) => `"extra_${String(index + 1).padStart(2, '0')}": extra_${String(index + 1).padStart(2, '0')}`).join(', ')}}
`,
  );
  writeFileSync(
    join(directory, 'tall_columns_compare.cso.py'),
    `from typing import Annotated
from cso_python import CalculationResults, calculation, method, section, symbol, table
from _cso_bindings.tall_columns import series

@calculation(id="compare", title="Tall column comparison")
@section(id="comparison", title="Comparison", root=True)
def compare() -> CalculationResults:
    method(id="series-method", calculation=series, title="How the series is calculated")
    first = series(width=2.0)
    second = series(width=3.0)
    table(id="series-results", method="series-method", title="Series comparison", cases={"Case A": first, "Case B": second}, column_cap=1)
    ready: Annotated[float, symbol(glyph="r", description="Ready", unit="")] = 1
    return {"ready": ready}
`,
  );
  const oversizedDescription = Array.from(
    { length: 140 },
    () => 'oversized row',
  ).join('\n');
  writeFileSync(
    join(directory, 'oversized_row.cso.py'),
    rectangle.replace(
      'description="Width", unit="m"',
      `description=${JSON.stringify(oversizedDescription)}, unit="m"`,
    ),
  );
  writeFileSync(
    join(directory, 'oversized_compare.cso.py'),
    compare.replace(
      'from _cso_bindings.rectangle import rectangle',
      'from _cso_bindings.oversized_row import rectangle',
    ),
  );
  writeFileSync(
    join(directory, 'quoted_rows.cso.py'),
    readFileSync(join(directory, 'tall_rows.cso.py'), 'utf8').replaceAll(
      'Case 64',
      JSON.stringify('Case "64"').slice(1, -1),
    ),
  );
  const bindings = spawnSync(
    python,
    ['-I', '-m', 'cso_python', 'bindings', directory],
    {
      encoding: 'utf8',
    },
  );
  expect(bindings.status, bindings.stderr).toBe(0);
}, 120_000);

afterAll(() => rmSync(directory, { recursive: true, force: true }));

function capture(source: string, name: string) {
  const result = spawnSync(
    python,
    [
      '-I',
      '-m',
      'cso_python',
      'execute',
      source,
      '--function',
      name,
      '--supported-execution-protocol',
      '4',
    ],
    { cwd: directory, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  expect(result.status, result.stderr).toBe(0);
  const response = ExecutionResponseSchema.parse(JSON.parse(result.stdout));
  if (!response.ok) throw new Error(response.diagnostics[0]?.message);
  return response.execution;
}

function elementWith(html: string, marker: string): string {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error(`Missing ${marker}`);
  const start = html.lastIndexOf('<', at);
  const tag = /^<([a-z0-9]+)/.exec(html.slice(start))?.[1];
  if (!tag) throw new Error(`No element carries ${marker}`);
  const tags = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g');
  tags.lastIndex = start;
  let depth = 0;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return html.slice(start, tags.lastIndex);
  }
  throw new Error(`Unclosed ${tag} carrying ${marker}`);
}

const visibleText = (html: string): string => html.replace(/<[^>]*>/g, ' ');

function publish(
  command: 'html' | 'pdf',
  source: string,
  name: string,
  output: string,
  extra: string[] = [],
) {
  return spawnSync(
    process.execPath,
    [
      cli,
      command,
      source,
      '--function',
      name,
      '--out',
      output,
      '--format',
      'json',
      ...extra,
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, PYTHON: python },
    },
  );
}

test('requires captured function identification on definitions and tables', () => {
  const execution = capture('aliased_compare.cso.py', 'compare');
  const document = prepareExecutionDocument({ execution, assets: [] });
  const items = document.sections.flatMap((section) => section.items);
  const definition = items.find((item) => item.kind === 'method');
  const table = items.find((item) => item.kind === 'table');
  const method = execution.methods?.[0];
  if (definition?.kind !== 'method' || table?.kind !== 'table' || !method)
    throw new Error('Missing comparison');
  const expected = {
    moduleId: 'rectangle.cso.py',
    function: 'rectangle',
    sourceHash: method.sourceHash,
    revision: method.revision,
  };
  expect(document.documentVersion).toBe('6');
  expect(definition.functionIdentity).toEqual(expected);
  expect(table.functionIdentity).toEqual(expected);
  expect(table.methodId).toBe(definition.id);
  expect(
    BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
  ).toBe(true);
  const html = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document, showSourceDetails: false }),
  );
  expect(elementWith(html, 'data-method-id=')).toContain('Function:');
  expect(elementWith(html, 'data-method-id=')).toContain(
    'rectangle.cso.py::rectangle',
  );
  expect(elementWith(html, 'data-comparison-id=')).toContain(
    'rectangle.cso.py::rectangle',
  );
  expect(html).toContain('id="cso-procedure-P1"');
  expect(html).toContain('href="#cso-procedure-P1"');
  expect(html).toContain('Uses procedure P1');
  expect(html).not.toContain('::renamed_calculation');

  for (const target of ['method', 'table']) {
    const candidate = {
      ...document,
      sections: document.sections.map((section) => ({
        ...section,
        items: section.items.map((item) => {
          if (
            item.kind !== target ||
            (item.kind !== 'method' && item.kind !== 'table')
          )
            return item;
          const { functionIdentity: _, ...withoutIdentity } = item;
          return withoutIdentity;
        }),
      })),
    };
    expect(PreparedDocumentSchema.safeParse(candidate).success).toBe(false);
  }
  for (const field of ['moduleId', 'function', 'sourceHash', 'revision']) {
    const tampered = structuredClone(document);
    for (const item of tampered.sections.flatMap((section) => section.items)) {
      if (item.kind !== 'method' && item.kind !== 'table') continue;
      if (field === 'moduleId')
        item.functionIdentity.moduleId = 'unrelated.cso.py';
      if (field === 'function') item.functionIdentity.function = 'unrelated';
      if (field === 'sourceHash')
        item.functionIdentity.sourceHash = '0'.repeat(64);
      if (field === 'revision') item.functionIdentity.revision = '0'.repeat(64);
    }
    // Altering both copies consistently must still fail against captured evidence.
    expect(PreparedDocumentSchema.safeParse(tampered).success).toBe(true);
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document: tampered })
        .success,
    ).toBe(false);
  }
  const withoutDefinition = {
    ...document,
    sections: document.sections.map((section) => ({
      ...section,
      items: section.items.filter((item) => item.kind !== 'method'),
    })),
  };
  expect(PreparedDocumentSchema.safeParse(withoutDefinition).success).toBe(
    false,
  );
  const wrongBinding = structuredClone(document);
  const wrongTable = wrongBinding.sections
    .flatMap((section) => section.items)
    .find((item) => item.kind === 'table');
  if (wrongTable?.kind !== 'table') throw new Error('Missing table');
  wrongTable.methodId = 'unrelated-method';
  expect(PreparedDocumentSchema.safeParse(wrongBinding).success).toBe(false);
  for (const documentVersion of ['3', '4', '5']) {
    expect(
      PreparedDocumentSchema.safeParse({ ...document, documentVersion })
        .success,
    ).toBe(false);
  }
});

test('publishes one straight-line method and bound case columns', async () => {
  const execution = capture('compare.cso.py', 'compare');
  expect(execution.cso.schemaVersion).toBe('1.1.0');
  expect(verifyExecution({ execution }).ok).toBe(true);
  const first = prepareExecutionDocument({ execution, assets: [] });
  const second = prepareExecutionDocument({ execution, assets: [] });
  expect(second).toEqual(first);
  expect(first.documentVersion).toBe('6');
  const root = first.sections[0];
  expect(root?.items.map((item) => item.kind)).toEqual([
    'method',
    'section',
    'table',
    'symbol',
  ]);
  const table = root?.items.find((item) => item.kind === 'table');
  if (table?.kind !== 'table') throw new Error('Missing table');
  const areas = table.groups
    .flatMap((group) => group.rows)
    .find((row) => row.quantity === 'area');
  expect(areas?.cells.map((cell) => cell.value)).toEqual([6, 6]);
  const perimeters = table.groups
    .flatMap((group) => group.rows)
    .find((row) => row.quantity === 'perimeter');
  expect(perimeters?.cells.map((cell) => cell.value)).toEqual([10, 14]);
  expect(
    first.sections.some(
      (section) =>
        section.invocationId === 'root/first_panel' ||
        section.invocationId === 'root/second_panel',
    ),
  ).toBe(false);
  expect(
    first.sections.some(
      (section) => section.invocationId === 'root/extra_panel',
    ),
  ).toBe(true);

  const emptyExecution = capture('empty.cso.py', 'empty_cases');
  expect(emptyExecution.invocations.map((item) => item.function)).toEqual([
    'empty_cases',
  ]);
  const emptyDocument = prepareExecutionDocument({
    execution: emptyExecution,
    assets: [],
  });
  const emptyTable = emptyDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (emptyTable?.kind !== 'table') throw new Error('Missing empty table');
  expect(emptyTable.emptyState).toBe('No cases evaluated');
  expect(emptyTable.cases).toEqual([]);
  expect(
    emptyDocument.sections[0]?.items.some((item) => item.kind === 'method'),
  ).toBe(true);

  const swapped = structuredClone(execution);
  const areaCells =
    swapped.tables?.[0]?.cells.filter((cell) => cell.quantity === 'area') ?? [];
  const firstSymbol = areaCells[0]?.symbolId;
  const secondSymbol = areaCells[1]?.symbolId;
  if (!areaCells[0] || !areaCells[1] || !firstSymbol || !secondSymbol) {
    throw new Error('Missing area cells');
  }
  areaCells[0].symbolId = secondSymbol;
  areaCells[1].symbolId = firstSymbol;
  expect(
    verifyExecution({ execution: swapped }).diagnostics.some(
      (item) => item.code === 'CELL_BINDING_MISMATCH',
    ),
  ).toBe(true);
  const retargeted = structuredClone(execution);
  const method = retargeted.methods?.[0];
  if (!method) throw new Error('Missing method');
  method.sourceHash = 'a'.repeat(64);
  expect(
    verifyExecution({ execution: retargeted }).diagnostics.some(
      (item) => item.code === 'METHOD_SOURCE_MISMATCH',
    ),
  ).toBe(true);
  const retargetedUnit = structuredClone(execution);
  const widthCell = retargetedUnit.tables?.[0]?.cells.find(
    (cell) => cell.quantity === 'width',
  );
  if (!widthCell) throw new Error('Missing width cell');
  widthCell.unit = 'mm';
  expect(
    verifyExecution({ execution: retargetedUnit }).diagnostics.some(
      (item) => item.code === 'CELL_BINDING_MISMATCH',
    ),
  ).toBe(true);

  const htmlPath = join(directory, 'compare.html');
  const html = publish('html', 'publish.cso.py', 'compare', htmlPath, [
    '--check-layout',
  ]);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText.match(/How rectangle results are calculated/g)).toHaveLength(
    1,
  );
  expect(htmlText).toContain('data-case-heading="Case A"');
  expect(htmlText).toContain('data-case-heading="Case B"');
  expect(elementWith(htmlText, 'data-case-heading="Case A"')).toContain(
    'data-case-qualifier="fp"',
  );
  expect(elementWith(htmlText, 'data-case-heading="Case B"')).toContain(
    'data-case-qualifier="sp"',
  );
  expect(htmlText).toContain('(w * h)');

  const sentinelPath = join(directory, 'sentinel.pdf');
  writeFileSync(sentinelPath, Buffer.from('existing-output'));
  const failed = publish('pdf', 'invalid_axis.cso.py', 'compare', sentinelPath);
  expect(failed.status).not.toBe(0);
  expect(readFileSync(sentinelPath, 'utf8')).toBe('existing-output');

  const pdfPath = join(directory, 'compare.pdf');
  const pdf = publish('pdf', 'publish.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const info = spawnSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  expect(info.stdout).toContain('Pages:           1');
  expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(
    false,
  );

  const rowExecution = capture('rows_publish.cso.py', 'compare');
  expect(rowExecution.tables?.[0]?.casesAxis).toBe('rows');
  expect(rowExecution.tables?.[0]?.cells).toHaveLength(10);
  expect(verifyExecution({ execution: rowExecution }).ok).toBe(true);
  const rowDocument = prepareExecutionDocument({
    execution: rowExecution,
    assets: [],
  });
  const rowTable = rowDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (rowTable?.kind !== 'table') throw new Error('Missing row table');
  expect(rowTable.casesAxis).toBe('rows');
  expect(
    rowTable.groups.flatMap((group) =>
      group.rows.flatMap((row) => row.cells.map((cell) => cell.value)),
    ),
  ).toEqual([2, 1, 3, 6, 0, 0, 6, 6, 10, 14]);
  const rowHtmlPath = join(directory, 'rows.html');
  const rowHtml = publish(
    'html',
    'rows_publish.cso.py',
    'compare',
    rowHtmlPath,
    ['--check-layout'],
  );
  expect(rowHtml.status, rowHtml.stdout || rowHtml.stderr).toBe(0);
  const rowHtmlText = readFileSync(rowHtmlPath, 'utf8');
  expect(rowHtmlText).toContain('data-cases-axis="rows"');
  expect(rowHtmlText).toContain(
    'scope="row" data-comparison-label="" data-case-heading="Case A"',
  );
  expect(rowHtmlText).toContain('scope="col" data-quantity="area"');
  expect(elementWith(rowHtmlText, 'data-case-heading="Case A"')).toContain(
    'data-case-qualifier="fp"',
  );
  const rowPdfPath = join(directory, 'rows.pdf');
  const rowPdf = publish('pdf', 'rows_publish.cso.py', 'compare', rowPdfPath);
  expect(rowPdf.status, rowPdf.stdout || rowPdf.stderr).toBe(0);
  const rowInfo = spawnSync('pdfinfo', [rowPdfPath], { encoding: 'utf8' });
  expect(rowInfo.status, rowInfo.stderr).toBe(0);
  expect(rowInfo.stdout).toContain('Pages:           1');
}, 180_000);

test('typesets methods, notes and table values like ordinary formula rows', () => {
  const execution = capture('compare.cso.py', 'compare');
  const document = prepareExecutionDocument({ execution, assets: [] });
  const root = document.sections[0];
  const method = root?.items.find((item) => item.kind === 'method');
  if (method?.kind !== 'method') throw new Error('Missing method');
  const area = method.content.find(
    (item) => item.kind === 'quantity' && item.selectionName === 'area',
  );
  if (area?.kind !== 'quantity') throw new Error('Missing area');
  const symbols = new Map(method.symbols.map((symbol) => [symbol.id, symbol]));
  const areaSymbol = symbols.get(area.symbolId);
  const product = areaSymbol?.valueTree.nodes.find(
    (node) => node.key === areaSymbol.valueTree.rootKey,
  );
  expect(product?.funcSpec?.id).toBe('fg.multiply');
  expect(
    areaSymbol?.valueTree.nodes.flatMap((node) =>
      node.symbol ? [symbols.get(node.symbol.id)?.glyph] : [],
    ),
  ).toEqual(['w', 'h']);
  const compared = root?.items.find(
    (item) => item.kind === 'symbol' && item.symbol.glyph === 'R',
  );
  if (compared?.kind !== 'symbol') throw new Error('Missing compared row');
  expect(compared.operands).toEqual([]);

  const html = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document }),
  );
  expect(visibleText(html)).not.toContain('(w * h)');
  const areaRow = elementWith(html, 'data-quantity="area"');
  expect(areaRow).toContain('cso-symbol-row');
  expect(areaRow).not.toContain('<mn>6</mn>');
  expect(areaRow).toContain('<math');
  expect(areaRow).toContain('<msup');
  expect(html).toMatch(/data-quantity="area"[^>]*data-value="6"[^>]*>6</);
  expect(html).toMatch(/data-quantity="width"[^>]*data-value="2"[^>]*>2</);
  const areaHeading = elementWith(html, 'scope="row" data-quantity="area"');
  expect(areaHeading).toContain('<msup');
  expect(areaHeading).not.toContain('m^2');
  const firstCase = elementWith(html, 'data-case-heading="Case A"');
  expect(firstCase).toContain('Subscript:');
  expect(firstCase).toContain('data-case-qualifier="fp"');
  expect(firstCase).toContain('<math');
  // Captured downstream notation uses the same suffix as the header.
  expect(
    document.detachedSymbols.some((symbol) => symbol.glyph === 'A_{fp}'),
  ).toBe(true);

  const branchDocument = prepareExecutionDocument({
    execution: capture('branch_compare.cso.py', 'compare'),
    assets: [],
  });
  const branchHtml = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document: branchDocument }),
  );
  for (const heading of ['Narrow', 'Wide']) {
    const note = elementWith(branchHtml, `data-branch-note="${heading}"`);
    expect(note).toContain('<math');
    expect(visibleText(branchHtml)).toContain('Chosen');
    expect(visibleText(note)).toMatch(/Condition holds|Otherwise/);
    expect(visibleText(note)).not.toContain(' if ');
  }

  const panelExecution = capture('panel_compare.cso.py', 'compare');
  const panelDocument = prepareExecutionDocument({
    execution: panelExecution,
    assets: panelExecution.assets.map((asset) => ({
      asset,
      dataUrl: `data:${asset.mediaType};base64,${png.toString('base64')}`,
    })),
  });
  const panelHtml = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document: panelDocument }),
  );
  const call = elementWith(panelHtml, 'data-call="wider"');
  expect(call).toContain('<math');
  expect(visibleText(call)).not.toContain('length = w');
  expect(visibleText(panelHtml)).not.toContain('wider.grown');

  const checkedDocument = prepareExecutionDocument({
    execution: capture('checked_compare.cso.py', 'compare'),
    assets: [],
  });
  const checkedHtml = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document: checkedDocument }),
  );
  const check = elementWith(
    checkedHtml,
    'class="cso-branch-note" data-check="area-limit" data-formula',
  );
  expect(check).toContain('<math');
  expect(visibleText(check)).not.toContain('&lt;=');
}, 120_000);

test('publishes nested helper explanations without pruning authored context', async () => {
  const execution = capture('panel_compare.cso.py', 'compare');
  expect(verifyExecution({ execution }).ok).toBe(true);
  const assets = execution.assets.map((asset) => ({
    asset,
    dataUrl: `data:${asset.mediaType};base64,${png.toString('base64')}`,
  }));
  const first = prepareExecutionDocument({ execution, assets });
  const second = prepareExecutionDocument({ execution, assets });
  expect(second).toEqual(first);
  const method = first.sections[0]?.items.find(
    (item) => item.kind === 'method',
  );
  if (method?.kind !== 'method') throw new Error('Missing method');
  expect(method.helpers).toHaveLength(1);
  expect(method.helpers[0]?.function).toBe('margin');
  expect(
    method.content.flatMap((item) =>
      item.kind === 'call' ? [item.binding] : [],
    ),
  ).toEqual(['wider', 'taller']);
  expect(
    method.content.some(
      (item) => item.kind === 'quantity' && item.selectionName === 'product',
    ),
  ).toBe(true);
  const table = first.sections[0]?.items.find((item) => item.kind === 'table');
  if (table?.kind !== 'table') throw new Error('Missing table');
  expect(
    table.groups.flatMap((group) => group.rows).map((row) => row.quantity),
  ).toEqual(['area']);
  expect(
    first.sections[0]?.items
      .filter((item) => item.kind === 'text')
      .map((item) => (item.kind === 'text' ? item.text.content : '')),
  ).toEqual(['Case A is the narrow panel', 'Case B is the wide panel']);
  expect(
    first.sections.some(
      (section) => section.invocationId === 'root/first_panel',
    ),
  ).toBe(false);
  expect(
    execution.cso.sections.some(
      (section) => section.metadata?.invocationId === 'root/first_panel',
    ),
  ).toBe(true);

  const tampered = structuredClone(execution);
  const call = tampered.methods?.[0]?.content.find(
    (item) => item.kind === 'call',
  );
  if (call?.kind !== 'call') throw new Error('Missing call');
  const input = call.inputs[0];
  if (!input) throw new Error('Missing call input');
  input.name = 'width';
  expect(
    verifyExecution({ execution: tampered }).diagnostics.some(
      (item) => item.code === 'CALL_MAPPING_MISMATCH',
    ),
  ).toBe(true);
  const edited = structuredClone(execution);
  const helper = edited.methods?.[0]?.helpers[0];
  if (!helper) throw new Error('Missing helper');
  helper.sourceHash = 'b'.repeat(64);
  expect(
    verifyExecution({ execution: edited }).diagnostics.some(
      (item) => item.code === 'DEPENDENCY_SOURCE_MISMATCH',
    ),
  ).toBe(true);

  const htmlPath = join(directory, 'panel.html');
  const html = publish('html', 'panel_publish.cso.py', 'compare', htmlPath, [
    '--check-layout',
  ]);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText.match(/data-helper="margin"/g)).toHaveLength(1);
  expect(htmlText).toContain('data-call="wider"');
  expect(htmlText).toContain('data-call="taller"');
  const helperInputs = elementWith(htmlText, 'data-helper="margin"');
  expect(elementWith(helperInputs, 'data-binding-call="Wider"')).toContain(
    '<mi>w</mi>',
  );
  expect(elementWith(helperInputs, 'data-binding-call="Taller"')).toContain(
    '<mi>h</mi>',
  );
  expect(htmlText).toContain('The margin is one metre.');
  expect(htmlText).toContain('Panel sides are grown independently.');
  expect(htmlText).toContain('alt="A rectangle"');
  const product = elementWith(htmlText, 'data-quantity="product"');
  expect(product).toContain('data-formula="(wider.grown * taller.grown)"');
  expect(product.match(/<msub[\s>]/g)?.length).toBeGreaterThanOrEqual(2);
  expect(htmlText).toContain('Case A is the narrow panel');
  expect(htmlText.match(/The margin is one metre\./g)).toHaveLength(1);

  const pdfPath = join(directory, 'panel.pdf');
  const pdf = publish('pdf', 'panel_publish.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const info = spawnSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  // Each reusable function now retains its own scope and absent-value context.
  expect(info.stdout).toMatch(/Pages:\s+[12]\b/);
}, 180_000);

test('publishes verified conditional notes without rerunning dormant branches', async () => {
  const execution = capture('branch_compare.cso.py', 'compare');
  expect(verifyExecution({ execution }).ok).toBe(true);
  const method = execution.methods?.[0];
  if (!method) throw new Error('Missing method');
  const chosen = method.quantities.find(
    (item) => item.variableName === 'chosen',
  );
  const guarded = method.quantities.find(
    (item) => item.variableName === 'guarded',
  );
  expect(chosen?.formulaText).toBe('(w if w > h else h)');
  expect(guarded?.formulaText).toContain('else');
  const divide = guarded?.nodes.find(
    (node) => node.mode === 'FUNCTION' && node.funcSpec?.id === 'fg.divide',
  );
  if (!divide) throw new Error('Missing dormant division');
  const outcomes = execution.branchOutcomes ?? [];
  expect(outcomes.map((item) => item.label)).toEqual(['w', 'w', 'h', 'w']);
  const guardedOutcomes = outcomes.filter((item) =>
    item.symbolId.includes('"guarded"'),
  );
  expect(guardedOutcomes).toHaveLength(2);
  for (const outcome of guardedOutcomes) {
    expect(outcome.usedKeys).not.toContain(divide.key);
  }
  expect(outcomes.some((item) => item.invocationId === 'root/spare')).toBe(
    false,
  );
  const document = prepareExecutionDocument({ execution, assets: [] });
  const table = document.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (table?.kind !== 'table') throw new Error('Missing table');
  expect(table.casesAxis).toBe('rows');
  expect(table.branchNotes?.map((note) => note.label)).toEqual(['w', 'h']);
  expect(
    document.sections.some((section) => section.invocationId === 'root/spare'),
  ).toBe(true);
  expect(
    document.sections.some((section) => section.invocationId === 'root/narrow'),
  ).toBe(false);

  const flipped = structuredClone(execution);
  const first = flipped.branchOutcomes?.[0];
  if (!first) throw new Error('Missing branch outcome');
  first.value = !first.value;
  expect(
    verifyExecution({ execution: flipped }).diagnostics.some(
      (item) => item.code === 'BRANCH_OUTCOME_MISMATCH',
    ),
  ).toBe(true);
  const widened = structuredClone(execution);
  widened.branchOutcomes?.[0]?.usedKeys.push(divide.key);
  expect(
    verifyExecution({ execution: widened }).diagnostics.some(
      (item) => item.code === 'BRANCH_OUTCOME_MISMATCH',
    ),
  ).toBe(true);

  const htmlPath = join(directory, 'branch.html');
  const html = publish('html', 'branch_compare.cso.py', 'compare', htmlPath, [
    '--check-layout',
  ]);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText).toContain('data-cases-axis="rows"');
  expect(htmlText).toContain('data-branch-note="Narrow"');
  expect(htmlText).toContain('data-formula="w"');
  expect(htmlText).toContain('data-branch-note="Wide"');
  expect(htmlText).toContain('data-formula="h"');
  expect(htmlText.match(/<mtext>otherwise<\/mtext>/g)).toHaveLength(6);
  expect(htmlText).not.toContain('otherwise.');
  expect(htmlText).toContain(
    'scope="row" data-comparison-label="" data-case-heading="Narrow"',
  );
  const pdfPath = join(directory, 'branch.pdf');
  const pdf = publish('pdf', 'branch_compare.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const info = spawnSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  // Readable branch spacing may continue the final result onto a second page.
  expect(info.stdout).toMatch(/Pages:\s+[12]\b/);
  const extracted = spawnSync('pdftotext', ['-layout', pdfPath, '-'], {
    encoding: 'utf8',
  });
  expect(extracted.status, extracted.stderr).toBe(0);
  const pages = extracted.stdout.split('\f').filter((page) => page.trim());
  expect(pages.length).toBe(Number(info.stdout.match(/Pages:\s+(\d+)/)?.[1]));
  for (const content of ['Chosen', 'Guarded', 'Narrow', 'Wide', 'Compared']) {
    expect(extracted.stdout).toContain(content);
  }
}, 180_000);

test('keeps a failed engineering check beside the unchanged number', async () => {
  const execution = capture('checked_compare.cso.py', 'compare');
  expect(verifyExecution({ execution }).ok).toBe(true);
  const areaLimit = (execution.checkOutcomes ?? []).filter(
    (item) => item.checkId === 'area-limit',
  );
  expect(areaLimit.map((item) => item.value)).toEqual([true, false, false]);
  const document = prepareExecutionDocument({ execution, assets: [] });
  const table = document.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (table?.kind !== 'table') throw new Error('Missing table');
  const area = table.groups
    .flatMap((group) => group.rows)
    .find((row) => row.quantity === 'area');
  expect(area?.cells.map((cell) => cell.value)).toEqual([6, 24]);
  expect(
    table.engineeringChecks?.find((item) => item.id === 'area-limit')?.results,
  ).toEqual([
    { heading: 'Case A', invocationId: 'root/first_panel', value: true },
    { heading: 'Case B', invocationId: 'root/second_panel', value: false },
  ]);
  const spare = document.sections.find(
    (section) => section.invocationId === 'root/extra_panel',
  );
  expect(spare?.engineeringChecks?.map((item) => item.value)).toEqual([
    false,
    true,
  ]);

  const flipped = structuredClone(execution);
  const failed = flipped.checkOutcomes?.find((item) => item.value === false);
  if (!failed) throw new Error('Missing failed check');
  failed.value = true;
  expect(
    verifyExecution({ execution: flipped }).diagnostics.some(
      (item) => item.code === 'CHECK_OUTCOME_MISMATCH',
    ),
  ).toBe(true);

  const hidden = capture('checked_hidden.cso.py', 'compare');
  expect(verifyExecution({ execution: hidden }).ok).toBe(true);
  const hiddenDocument = prepareExecutionDocument({
    execution: hidden,
    assets: [],
  });
  const hiddenTable = hiddenDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (hiddenTable?.kind !== 'table') throw new Error('Missing hidden table');
  expect(
    hiddenTable.groups
      .flatMap((group) => group.rows)
      .some((row) => row.quantity === 'area'),
  ).toBe(false);
  expect(
    hiddenTable.engineeringChecks?.some(
      (item) =>
        item.id === 'area-limit' &&
        item.results.some((result) => result.value === false),
    ),
  ).toBe(true);

  const htmlPath = join(directory, 'checked.html');
  const html = publish('html', 'checked_compare.cso.py', 'compare', htmlPath, [
    '--check-layout',
  ]);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText).toContain('data-cases-axis="rows"');
  expect(htmlText).toContain('data-check="area-limit"');
  expect(htmlText).toContain('data-check-result="fail"');
  expect(htmlText).toContain('data-check-result="pass"');
  expect(htmlText).toContain('Area exceeds 20 square metres.');
  expect(htmlText).toContain('data-value="24"');
  expect(htmlText).toContain('>24<');
  const pdfPath = join(directory, 'checked.pdf');
  const pdf = publish('pdf', 'checked_compare.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const info = spawnSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  expect(info.stdout).toMatch(/Pages:\s+[12]/);
}, 180_000);

test('marks results outside their applicability without changing the number', async () => {
  const execution = capture('limit_compare.cso.py', 'compare');
  const again = capture('limit_compare.cso.py', 'compare');
  expect(again.applicabilityOutcomes).toEqual(execution.applicabilityOutcomes);
  expect(verifyExecution({ execution }).ok).toBe(true);
  const areaOutcomes = (execution.applicabilityOutcomes ?? []).filter(
    (item) => item.applicabilityId === 'area-limit',
  );
  expect(areaOutcomes.map((item) => item.value)).toEqual([true, false, false]);
  const document = prepareExecutionDocument({ execution, assets: [] });
  expect(prepareExecutionDocument({ execution, assets: [] })).toEqual(document);
  const table = document.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (table?.kind !== 'table') throw new Error('Missing table');
  const cell = (quantity: string, heading: string) => {
    const row = table.groups
      .flatMap((group) => group.rows)
      .find((item) => item.quantity === quantity);
    return row?.cells.find((item) => item.heading === heading);
  };
  expect(cell('area', 'Case A')?.value).toBe(6);
  expect(cell('area', 'Case A')?.applicability).toBeUndefined();
  expect(cell('area', 'Case B')).toMatchObject({
    value: 24,
    applicability: {
      state: 'not-applicable',
      reasons: [
        'Area exceeds the method limit.',
        'Area also exceeds the second limit.',
      ],
    },
  });
  expect(cell('volume', 'Case B')?.value).toBe(48);
  expect(cell('volume', 'Case B')?.applicability?.reasons).toEqual([
    'Area exceeds the method limit.',
    'Area also exceeds the second limit.',
  ]);
  expect(cell('depth', 'Case B')?.applicability).toBeUndefined();
  expect(cell('chosen', 'Case B')?.value).toBe(8);
  expect(cell('chosen', 'Case B')?.applicability).toBeUndefined();
  expect(cell('guard', 'Case B')?.applicability?.state).toBe('not-applicable');
  expect(
    table.engineeringChecks
      ?.find((item) => item.id === 'volume-check')
      ?.results.map((result) => ({
        heading: result.heading,
        value: result.value,
        reasons: result.reasons,
      })),
  ).toEqual([
    { heading: 'Case A', value: true, reasons: undefined },
    {
      heading: 'Case B',
      value: true,
      reasons: [
        'Area exceeds the method limit.',
        'Area also exceeds the second limit.',
      ],
    },
  ]);
  const extra = document.sections.find(
    (section) => section.invocationId === 'root/extra_panel',
  );
  const extraSymbol = (description: string) =>
    extra?.items.find(
      (item) =>
        item.kind === 'symbol' && item.symbol.description === description,
    );
  const chosen = extraSymbol('Chosen side');
  const guard = extraSymbol('Guard');
  if (chosen?.kind !== 'symbol' || guard?.kind !== 'symbol') {
    throw new Error('Missing ordinary symbols');
  }
  expect(chosen.applicability?.state).toBe('not-applicable');
  expect(guard.applicability).toBeUndefined();

  const checked = capture('checked_compare.cso.py', 'compare');
  expect(checked.applicabilityOutcomes).toBeUndefined();
  const checkedDocument = prepareExecutionDocument({
    execution: checked,
    assets: [],
  });
  const checkedTable = checkedDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (checkedTable?.kind !== 'table') throw new Error('Missing checked table');
  expect(
    checkedTable.groups
      .flatMap((group) => group.rows)
      .flatMap((row) => row.cells)
      .every((item) => item.applicability === undefined),
  ).toBe(true);

  const flipped = structuredClone(execution);
  const failed = flipped.applicabilityOutcomes?.find(
    (item) => item.value === false,
  );
  if (!failed) throw new Error('Missing applicability outcome');
  failed.value = true;
  expect(
    verifyExecution({ execution: flipped }).diagnostics.some(
      (item) => item.code === 'APPLICABILITY_OUTCOME_MISMATCH',
    ),
  ).toBe(true);

  const hidden = capture('limit_hidden.cso.py', 'compare');
  const hiddenDocument = prepareExecutionDocument({
    execution: hidden,
    assets: [],
  });
  const hiddenTable = hiddenDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (hiddenTable?.kind !== 'table') throw new Error('Missing hidden table');
  expect(
    hiddenTable.groups
      .flatMap((group) => group.rows)
      .some((row) => row.quantity === 'area'),
  ).toBe(false);
  expect(
    hiddenTable.applicabilityNotes?.some(
      (item) =>
        item.id === 'area-limit' &&
        item.results.some((result) => result.value === false),
    ),
  ).toBe(true);

  const nested = capture('limited_compare.cso.py', 'compare');
  expect(verifyExecution({ execution: nested }).ok).toBe(true);
  const nestedAssets = nested.assets.map((asset) => ({
    asset,
    dataUrl: `data:${asset.mediaType};base64,${png.toString('base64')}`,
  }));
  const derived = deriveApplicability(nested);
  const grownOutcomes = nested.invocations
    .filter((item) => item.function === 'margin')
    .flatMap((item) => {
      const grown = item.symbols.find(
        (symbol) => symbol.variableName === 'grown',
      );
      return grown && derived.reasonsBySymbolId.has(grown.symbolId)
        ? [item.resolvedInputs.length]
        : [];
    });
  expect(grownOutcomes).toEqual([8]);
  const nestedDocument = prepareExecutionDocument({
    execution: nested,
    assets: nestedAssets,
  });
  const nestedTable = nestedDocument.sections[0]?.items.find(
    (item) => item.kind === 'table',
  );
  if (nestedTable?.kind !== 'table') throw new Error('Missing nested table');
  const areas = nestedTable.groups
    .flatMap((group) => group.rows)
    .find((row) => row.quantity === 'area');
  expect(areas?.cells.map((item) => item.value)).toEqual([12, 36]);
  expect(areas?.cells.map((item) => item.applicability?.state)).toEqual([
    undefined,
    'not-applicable',
  ]);
  expect(areas?.cells[1]?.applicability?.reasons).toEqual([
    'Length exceeds the margin limit.',
  ]);

  const htmlPath = join(directory, 'applicability.html');
  const html = publish('html', 'limit_compare.cso.py', 'compare', htmlPath, [
    '--check-layout',
  ]);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText).toContain('data-cases-axis="rows"');
  expect(htmlText).toContain('data-applicability="not-applicable"');
  expect(htmlText).toContain('Not applicable');
  expect(htmlText).toContain('data-value="24"');
  expect(htmlText).toContain('data-check-result="not-applicable"');
  expect(htmlText).toContain('data-check-result="pass"');
  expect(htmlText).toContain('Area exceeds the method limit.');
  const pdfPath = join(directory, 'applicability.pdf');
  const pdf = publish('pdf', 'limit_compare.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const info = spawnSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  // Font metrics can add a width partition for the required outcome columns.
  // Bound the small fixture and require case and limit context on every part.
  expect(info.stdout).toMatch(/Pages:\s+[1-4]\b/);
  const comparisonPages = pdfPageTexts(pdfPath).filter((page) =>
    /Part \d+ of/u.test(page),
  );
  expect(comparisonPages.length).toBeGreaterThan(0);
  for (const page of comparisonPages) {
    expect(page).toContain('Case A');
    expect(page).toContain('Case B');
    expect(page.replace(/\s+/gu, ' ')).toContain(
      'Area exceeds the method limit.',
    );
  }
}, 180_000);

test('continues a wide comparison across measured column groups', () => {
  const execution = capture('wide_compare.cso.py', 'compare');
  expect(execution.tables?.[0]?.columnCap).toBe(1);
  expect(execution.tables?.[0]?.cells).toHaveLength(15);
  const prepared = prepareExecutionDocument({ execution, assets: [] });
  const table = prepared.sections
    .flatMap((section) => section.items)
    .find((item) => item.kind === 'table');
  expect(table?.kind === 'table' ? table.columnCap : undefined).toBe(1);

  const htmlPath = join(directory, 'wide.html');
  const html = publish('html', 'wide_compare.cso.py', 'compare', htmlPath);
  expect(html.status, html.stdout || html.stderr).toBe(0);
  const htmlText = readFileSync(htmlPath, 'utf8');
  expect(htmlText).toContain('data-comparison-scroll');
  expect(htmlText).toContain('data-comparison-label');
  expect(htmlText).toContain('data-column-cap="1"');

  const pdfPath = join(directory, 'wide.pdf');
  const pdf = publish('pdf', 'wide_compare.cso.py', 'compare', pdfPath);
  expect(pdf.status, pdf.stdout || pdf.stderr).toBe(0);
  const text = spawnSync('pdftotext', ['-layout', pdfPath, '-'], {
    encoding: 'utf8',
  });
  expect(text.status, text.stderr).toBe(0);
  expect(text.stdout).toContain('Part 1 of 3');
  expect(text.stdout).toContain('Part 3 of 3');
  expect(text.stdout.match(/Subscript:/g)?.length).toBeGreaterThanOrEqual(3);
  expect(
    text.stdout.replace(/\s+/g, '').match(/wide_checked.cso.py::rectangle/g)
      ?.length,
  ).toBeGreaterThanOrEqual(4);
  expect(text.stdout).toContain('Not applicable');
  expect(text.stdout).toContain('Perimeter exceeds twelve metres.');
  expect(text.stdout).toContain('m2');
  expect(text.stdout.match(/Width/g)?.length).toBeGreaterThan(1);

  const rowsPdf = join(directory, 'wide-rows.pdf');
  const rows = publish('pdf', 'wide_rows.cso.py', 'compare', rowsPdf);
  expect(rows.status, rows.stdout || rows.stderr).toBe(0);
  const rowsText = spawnSync('pdftotext', ['-layout', rowsPdf, '-'], {
    encoding: 'utf8',
  });
  expect(rowsText.status, rowsText.stderr).toBe(0);
  expect(rowsText.stdout).toContain('Part 1 of');
  expect(rowsText.stdout).toContain('Not applicable');
  expect(rowsText.stdout.match(/Case A/g)?.length).toBeGreaterThan(1);
  expect(rowsText.stdout.match(/Subscript:/g)?.length).toBeGreaterThan(1);
  expect(
    rowsText.stdout.replace(/\s+/g, '').match(/wide_checked.cso.py::rectangle/g)
      ?.length,
  ).toBeGreaterThan(1);

  const sentinel = join(directory, 'unfit-sentinel.pdf');
  writeFileSync(sentinel, 'keep');
  const unfit = publish('pdf', 'unfit_compare.cso.py', 'compare', sentinel);
  expect(unfit.status).not.toBe(0);
  expect(unfit.stdout).toContain('DOCUMENT_LAYOUT_OVERFLOW');
  expect(readFileSync(sentinel, 'utf8')).toBe('keep');
}, 180_000);

function pdfPageTexts(path: string): string[] {
  const info = spawnSync('pdfinfo', [path], { encoding: 'utf8' });
  expect(info.status, info.stderr).toBe(0);
  const count = Number(info.stdout.match(/Pages:\s+(\d+)/)?.[1]);
  expect(count).toBeGreaterThan(0);
  return Array.from({ length: count }, (_, index) => {
    const page = spawnSync(
      'pdftotext',
      ['-f', String(index + 1), '-l', String(index + 1), '-layout', path, '-'],
      { encoding: 'utf8' },
    );
    expect(page.status, page.stderr).toBe(0);
    return page.stdout;
  });
}

test('repeats comparison context across vertical page breaks', () => {
  const rowsPdf = join(directory, 'tall-rows.pdf');
  const rows = publish('pdf', 'tall_rows.cso.py', 'compare', rowsPdf);
  expect(rows.status, rows.stdout || rows.stderr).toBe(0);
  const rowPages = pdfPageTexts(rowsPdf);
  expect(rowPages.length).toBeGreaterThan(1);
  expect(rowPages.join('\n')).toContain('Panel sketch');
  expect(rowPages.join('\n')).toContain('Authored method paragraph 60');
  expect(rowPages.join('\n')).toContain(
    'North elevation panel with a long wrapped heading',
  );
  expect(
    rowPages.filter((page) => page.includes('Tall rows')).length,
  ).toBeGreaterThan(1);
  for (const page of rowPages) {
    if (page.includes('Case ')) {
      expect(page).toMatch(/Inputs|Outputs|Checks and conditions/);
    }
  }
  const casePages = rowPages.filter((page) => page.includes('Case '));
  expect(casePages.at(-1)).toContain('Case 64');
  for (const page of casePages)
    expect(page).toContain('tall_rectangle.cso.py::rectangle');
  expect(rowPages.join('\n')).toContain('Not applicable');
  expect(rowPages.join('\n')).toContain('Perimeter exceeds twelve metres.');
  const rowHash = createHash('sha256')
    .update(readFileSync(rowsPdf))
    .digest('hex');
  expect(rowHash).toMatch(/^[a-f0-9]{64}$/);

  const quotedPdf = join(directory, 'quoted-rows.pdf');
  const quoted = publish('pdf', 'quoted_rows.cso.py', 'compare', quotedPdf);
  expect(quoted.status, quoted.stdout || quoted.stderr).toBe(0);
  expect(pdfPageTexts(quotedPdf).join('\n')).toContain('Case "64"');

  const columnsPdf = join(directory, 'tall-columns.pdf');
  const columns = publish(
    'pdf',
    'tall_columns_compare.cso.py',
    'compare',
    columnsPdf,
  );
  expect(columns.status, columns.stdout || columns.stderr).toBe(0);
  const columnPages = pdfPageTexts(columnsPdf);
  expect(columnPages.join('\n')).toContain('Part 1 of 2');
  expect(columnPages.join('\n')).toContain('Part 2 of 2');
  expect(
    columnPages.filter((page) => page.includes('Series comparison')).length,
  ).toBeGreaterThan(1);
  expect(columnPages.join('\n')).toContain('Width exceeds the series limit.');
  for (const page of columnPages) {
    if (page.includes('Series comparison')) {
      expect(page).toMatch(/Inputs|Outputs|Checks and conditions/);
      expect(page).toContain('Width exceeds the series limit.');
    }
  }

  const sentinel = join(directory, 'oversized-sentinel.pdf');
  writeFileSync(sentinel, 'keep');
  const oversized = publish(
    'pdf',
    'oversized_compare.cso.py',
    'compare',
    sentinel,
  );
  expect(oversized.status).not.toBe(0);
  expect(oversized.stdout).toContain('cannot fit with its repeated headings');
  expect(oversized.stdout).toContain('DOCUMENT_LAYOUT_OVERFLOW');
  expect(readFileSync(sentinel, 'utf8')).toBe('keep');
}, 180_000);

test('composed method returns keep exact case bindings in both orientations', () => {
  const captures = ['rows', 'columns'].map((axis) =>
    capture(`forwarded_${axis}.cso.py`, 'compare'),
  );
  for (const execution of captures) {
    expect(verifyExecution({ execution }).ok).toBe(true);
    const cells = execution.tables?.[0]?.cells.filter(
      (cell) => cell.role === 'output' && cell.quantity === 'area',
    );
    expect(cells).toHaveLength(2);
    const [first, second] = cells ?? [];
    if (!first || !second) throw new Error('Missing area cells');
    expect(first.symbolId).not.toBe(second.symbolId);
    for (const cell of cells ?? []) {
      const output = execution.authoring?.outputs.find(
        (output) =>
          output.invocationId === cell.caseInvocationId &&
          output.name === cell.quantity,
      );
      expect(output?.symbolId).toBe(cell.symbolId);
      expect(output?.value).toBe(6);
    }
    const document = prepareExecutionDocument({ execution, assets: [] });
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document }),
    );
    expect(html).toContain('cso-symbol-row');
    expect(html).toContain('data-quantity="area"');
    expect(html).toContain('forwarded.cso.py::forwarded');
    expect(html).toContain('rectangle.cso.py::rectangle');
    const renamedHelper = structuredClone(document);
    const helperMethod = renamedHelper.sections
      .flatMap((section) => section.items)
      .find((item) => item.kind === 'method');
    const helper =
      helperMethod?.kind === 'method' ? helperMethod.helpers[0] : undefined;
    if (!helper) throw new Error('Missing reusable helper');
    helper.functionIdentity.function = 'different_function';
    expect(PreparedDocumentSchema.safeParse(renamedHelper).success).toBe(false);
    helper.function = 'different_function';
    expect(
      BoundPreparedDocumentSchema.safeParse({
        execution,
        document: renamedHelper,
      }).success,
    ).toBe(false);
    const tampered = structuredClone(execution);
    const cell = tampered.tables?.[0]?.cells.find(
      (cell) => cell.symbolId === first.symbolId,
    );
    if (!cell) throw new Error('Missing cell');
    cell.symbolId = second.symbolId;
    expect(
      verifyExecution({ execution: tampered }).diagnostics.some(
        (diagnostic) => diagnostic.code === 'CELL_BINDING_MISMATCH',
      ),
    ).toBe(true);
  }
  expect(captures[0].tables?.[0]?.cells).toEqual(
    captures[1].tables?.[0]?.cells,
  );
});

function writeExternalComparison(
  axis: 'columns' | 'rows',
  empty = false,
  firstLength = 3,
  target = 'external_case',
) {
  writeExternalMethodProject(directory, axis, empty, firstLength, target);
  const generated = spawnSync(
    python,
    ['-I', '-m', 'cso_python', 'bindings', directory],
    { encoding: 'utf8' },
  );
  expect(generated.status, generated.stdout + generated.stderr).toBe(0);
}

test('mixed external methods retain complete case-specific indexed blocks in both orientations', () => {
  for (const axis of ['columns', 'rows'] as const) {
    writeExternalComparison(axis, false, 3, 'outer');
    const execution = capture('external_compare.cso.py', 'compare');
    expect(execution.cso.schemaVersion).toBe('1.2.0');
    const report = verifyExecution({ execution });
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(
      execution.externalCalls?.map(
        (call) => call.outputs.find((output) => output.name === 'count')?.value,
      ),
    ).toEqual([1, 2]);
    const document = prepareExecutionDocument({
      execution,
      assets: [],
      verificationReport: report,
    });
    expect(document.documentVersion).toBe('6');
    const blocks = document.sections.flatMap((section) =>
      section.items.filter((item) => item.kind === 'externalCall'),
    );
    expect(blocks.map((block) => block.title)).toEqual([
      'First / inner_case / searched',
      'Second / inner_case / searched',
    ]);
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document }),
    );
    expect(html.match(/data-external-quantity="count"/gu)).toHaveLength(2);
    expect(html).toContain(
      'Keep this diagnostic even when the comparison omits it.',
    );
    expect(html).toContain(
      'Return the diagnostic call count as a separate output.',
    );
    expect(html).toContain('data-method-external="searched"');
    expect(html).toContain('cso-symbol-row');
    expect(execution.externalCalls).toHaveLength(2);
    const changed = structuredClone(document);
    const block = changed.sections
      .flatMap((section) => section.items)
      .find((item) => item.kind === 'externalCall');
    if (!block || block.kind !== 'externalCall')
      throw new Error('Missing external block');
    block.title = 'Wrong case';
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document: changed })
        .success,
    ).toBe(false);
    for (const mutation of ['formula', 'notation'] as const) {
      const changedInput = structuredClone(document);
      const method = changedInput.sections
        .flatMap((section) => section.items)
        .find((item) => item.kind === 'method');
      const leaf = method?.helpers
        .flatMap((helper) => helper.content)
        .find((item) => item.kind === 'external');
      if (!method || !leaf || leaf.kind !== 'external' || !leaf.inputs[0])
        throw new Error('Missing prepared external input');
      if (mutation === 'formula') leaf.inputs[0].formulaText = '999.0';
      else {
        const symbol = method.symbols?.find(
          (symbol) => symbol.id === leaf.inputs[0]?.symbolId,
        );
        if (!symbol)
          throw new Error('Missing prepared external input notation');
        symbol.valueTree = {
          rootKey: 'value',
          nodes: [
            {
              key: 'value',
              mode: 'LITERAL',
              literal: { kind: 'number', value: 999, numericKind: 'float' },
            },
          ],
        };
      }
      expect(
        BoundPreparedDocumentSchema.safeParse({
          execution,
          document: changedInput,
        }).success,
      ).toBe(false);
    }
    const calls = execution.externalCalls ?? [];
    const first = calls[0];
    const second = calls[1];
    const area = first?.outputs.find((output) => output.name === 'area');
    const otherArea = second?.outputs.find((output) => output.name === 'area');
    if (!area || !otherArea)
      throw new Error('Missing equal-valued external results');
    const swapped = structuredClone(execution);
    const formula = swapped.cso.sections
      .flatMap((section) => section.items)
      .find(
        (item) =>
          item.kind === 'symbol' && item.symbol.description === 'Double area',
      );
    if (!formula || formula.kind !== 'symbol')
      throw new Error('Missing downstream formula');
    const reference = formula.symbol.valueTree.nodes.find(
      (node) => node.mode === 'SYMBOL' && node.symbol?.id === area.symbolId,
    );
    if (!reference?.symbol)
      throw new Error('Missing external formula reference');
    reference.symbol.id = otherArea.symbolId;
    expect(verifyExecution({ execution: swapped }).ok).toBe(false);
    const changedMethod = structuredClone(execution);
    const leaf = changedMethod.methods?.[0]?.helpers
      .flatMap((helper) => helper.content)
      .find((item) => item.kind === 'external');
    if (!leaf || leaf.kind !== 'external')
      throw new Error('Missing static external leaf');
    leaf.adapter.function = 'different_callable';
    expect(verifyExecution({ execution: changedMethod }).ok).toBe(false);
  }
});

test('empty external tables describe unimportable adapters without running representative cases', () => {
  writeExternalComparison('columns', true);
  writeFileSync(
    join(directory, 'external_adapter.py'),
    'import missing_optional_scientific_library\nraise RuntimeError("must not execute")\n',
  );
  const execution = capture('external_compare.cso.py', 'compare');
  expect(execution.externalCalls).toEqual([]);
  expect(execution.invocations).toHaveLength(1);
  const report = verifyExecution({ execution });
  expect(report.ok, JSON.stringify(report)).toBe(true);
  expect(report.externalCoverage?.calls).toBe(0);
  const document = prepareExecutionDocument({
    execution,
    assets: [],
    verificationReport: report,
  });
  const html = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document }),
  );
  expect(html).toContain('data-method-external="searched"');
  expect(html).toContain('Unused diagnostic count');
  expect(html).toContain('No cases evaluated');
  expect(document.documentVersion).toBe('6');
  const methodsPath = join(directory, 'external_methods.py');
  writeFileSync(
    methodsPath,
    readFileSync(methodsPath, 'utf8').replace(
      'description="""Square',
      'defaults={"length": 3.0}, description="""Square',
    ),
  );
  const casePath = join(directory, 'external_case.cso.py');
  writeFileSync(
    casePath,
    readFileSync(casePath, 'utf8').replace(
      'square(length=limited)',
      'square()',
    ),
  );
  const regenerated = spawnSync(
    python,
    ['-I', '-m', 'cso_python', 'bindings', directory],
    { encoding: 'utf8' },
  );
  expect(regenerated.status, regenerated.stdout + regenerated.stderr).toBe(0);
  const defaultExecution = capture('external_compare.cso.py', 'compare');
  const withDefault = prepareExecutionDocument({
    execution: defaultExecution,
    assets: [],
  });
  expect(
    BoundPreparedDocumentSchema.safeParse({
      execution: defaultExecution,
      document: withDefault,
    }).success,
  ).toBe(true);
  expect(
    withDefault.sections
      .flatMap((section) => section.items)
      .find((item) => item.kind === 'method')
      ?.content.find((item) => item.kind === 'external')?.inputs[0]
      ?.formulaText,
  ).toBe('3');
});

test('external applicability propagates across every input and follows downstream used branches', () => {
  writeExternalComparison('rows', false, -3);
  const execution = capture('external_compare.cso.py', 'compare');
  const report = verifyExecution({ execution });
  expect(report.ok, JSON.stringify(report)).toBe(true);
  const reasons = deriveApplicability(execution).reasonsBySymbolId;
  const firstCall = execution.externalCalls?.[0];
  if (!firstCall) throw new Error('Missing external call');
  for (const output of firstCall.outputs)
    expect(reasons.get(output.symbolId)).toContain('Length must be positive.');
  const firstSelected = execution.authoring?.outputs.find(
    (output) =>
      output.invocationId === 'root/first_case' && output.name === 'selected',
  );
  if (!firstSelected) throw new Error('Missing selected output');
  expect(firstSelected.value).toBe(42);
  expect(reasons.get(firstSelected.symbolId)).toBeUndefined();
  const document = prepareExecutionDocument({
    execution,
    assets: [],
    verificationReport: report,
  });
  const html = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document }),
  );
  const firstBlock = elementWith(
    html,
    'data-external-call="root/first_case/searched"',
  );
  expect(firstBlock).toContain('Not applicable. Length must be positive.');
  expect(html).toContain('Double area must be below one square metre.');
  expect(html).toContain('data-check-result="fail"');
  writeFileSync(
    join(directory, 'external_adapter.py'),
    'raise RuntimeError("changed adapter must not run during preparation")\n',
  );
  const retained = prepareExecutionDocument({
    execution,
    assets: [],
    verificationReport: report,
  });
  expect(
    renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: retained }),
    ),
  ).toBe(html);
  const fresh = spawnSync(
    python,
    [
      '-I',
      '-m',
      'cso_python',
      'execute',
      'external_compare.cso.py',
      '--function',
      'compare',
      '--supported-execution-protocol',
      '4',
    ],
    { cwd: directory, encoding: 'utf8' },
  );
  expect(JSON.parse(fresh.stdout).ok).toBe(false);
});

test('NOT/XOR method branches retain matching selection, used operands and formula text', () => {
  const execution = capture('boolean_compare.cso.py', 'compare');
  const report = verifyExecution({ execution });
  expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true);
  expect(execution.branchOutcomes?.map((outcome) => outcome.value)).toEqual([
    false,
    true,
    true,
    true,
  ]);
  expect(execution.checkOutcomes?.map((outcome) => outcome.value)).toEqual([
    true,
    true,
    true,
  ]);
  expect(
    execution.applicabilityOutcomes?.map((outcome) => outcome.value),
  ).toEqual([false, false, false]);
  const chosen = execution.methods?.[0]?.quantities.find(
    (quantity) => quantity.variableName === 'chosen',
  );
  expect(chosen?.formulaText).toContain(
    'not (((w_{in} > h_{in}) xor (w_{in} == h_{in})))',
  );
  const xor = chosen?.nodes.find((node) => node.funcSpec?.id === 'fg.xor');
  if (!xor?.funcArgs) throw new Error('Missing XOR operands');
  for (const outcome of execution.branchOutcomes?.filter((outcome) =>
    outcome.symbolId.includes('"chosen"'),
  ) ?? []) {
    expect(outcome.usedKeys).toEqual(
      expect.arrayContaining(xor.funcArgs.map((arg) => arg.key)),
    );
  }
  const html = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, {
      document: prepareExecutionDocument({ execution, assets: [] }),
    }),
  );
  expect(html).toContain('>not</mo>');
  expect(html).toContain('>xor</mo>');
  const tampered = structuredClone(execution);
  const outcome = tampered.branchOutcomes?.[0];
  if (!outcome) throw new Error('Missing branch outcome');
  outcome.value = !outcome.value;
  expect(verifyExecution({ execution: tampered }).ok).toBe(false);
});

test('scopes forwarded-parameter applicability, keeps passing sibling limits applicable, and rejects callerSymbol literal rebinds', () => {
  const scopedDir = mkdtempSync(join(tmpdir(), 'cso-applicability-scope-'));
  try {
    writeFileSync(
      join(scopedDir, 'ha.cso.py'),
      `from typing import Annotated
from cso_python import applicable, calculation, section, symbol
@calculation(id="ha", title="HA")
@section(id="s", title="S", root=True)
def ha(x: Annotated[float, symbol(glyph="x_{a}", description="X", unit="m")]):
    r: Annotated[float, symbol(glyph="r_{a}", description="R", unit="m")] = x + 1.0
    applicable(id="lim_a", targets=("x",), explanation="HA requires x < 10", predicate=x < 10.0)
    return {"r": r}
`,
    );
    writeFileSync(
      join(scopedDir, 'hb.cso.py'),
      `from typing import Annotated
from cso_python import applicable, calculation, section, symbol
@calculation(id="hb", title="HB")
@section(id="s", title="S", root=True)
def hb(y: Annotated[float, symbol(glyph="y_{b}", description="Y", unit="m")]):
    r: Annotated[float, symbol(glyph="r_{b}", description="R", unit="m")] = y + 2.0
    applicable(id="lim_b", targets=("y",), explanation="HB requires y < 100", predicate=y < 100.0)
    return {"r": r}
`,
    );
    writeFileSync(
      join(scopedDir, 'sp.cso.py'),
      `from typing import Annotated
from cso_python import applicable, calculation, section, symbol
from _cso_bindings.ha import ha
from _cso_bindings.hb import hb
@calculation(id="sp", title="SP")
@section(id="s", title="S", root=True)
def sp(w: Annotated[float, symbol(glyph="w", description="W", unit="m")]):
    a = ha(x=w)
    b = hb(y=w)
    own: Annotated[float, symbol(glyph="o", description="Own", unit="m")] = w * 3.0
    z: Annotated[float, symbol(glyph="z", description="Z", unit="m")] = w * 2.0
    dep: Annotated[float, symbol(glyph="d", description="Dep", unit="m")] = a["r"] + 1.0
    applicable(id="a1", targets=("z",), explanation="Lower bound w > 0", predicate=w > 0.0)
    applicable(id="a2", targets=("z",), explanation="Upper bound w < 10", predicate=w < 10.0)
    return {"ra": a["r"], "rb": b["r"], "own": own, "z": z, "dep": dep}
`,
    );
    writeFileSync(
      join(scopedDir, 'cmp.cso.py'),
      `from typing import Annotated
from cso_python import calculation, method, section, symbol, table
from _cso_bindings.sp import sp
from _cso_bindings.ha import ha
from _cso_bindings.hb import hb
@calculation(id="cmp", title="Cmp")
@section(id="s", title="S", root=True)
def cmp():
    method(id="m", calculation=sp, title="M")
    method(id="ma", calculation=ha, title="MA")
    method(id="mb", calculation=hb, title="MB")
    c = sp(w=15.0)
    shared: Annotated[float, symbol(glyph="s_{w}", description="Shared", unit="m")] = 15.0
    ca = ha(x=shared)
    cb = hb(y=shared)
    table(id="t", method="m", title="T", cases={"C": c}, inputs=("w",), outputs=("ra", "rb", "own", "dep"))
    table(id="ta", method="ma", title="TA", cases={"A": ca}, outputs=("r",))
    table(id="tb", method="mb", title="TB", cases={"B": cb}, outputs=("r",))
    return {"ok": c["own"]}
`,
    );
    const bind = spawnSync(
      python,
      ['-I', '-m', 'cso_python', 'bindings', scopedDir],
      { encoding: 'utf8' },
    );
    expect(bind.status, bind.stderr).toBe(0);
    const execRes = spawnSync(
      python,
      [
        '-I',
        '-X',
        'utf8',
        '-m',
        'cso_python',
        'execute',
        'cmp.cso.py',
        '--function',
        'cmp',
        '--supported-execution-protocol',
        '5',
      ],
      { cwd: scopedDir, encoding: 'utf8' },
    );
    expect(execRes.status, execRes.stderr).toBe(0);
    const parsed = ExecutionResponseSchema.parse(JSON.parse(execRes.stdout));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const execution = parsed.execution;
    expect(verifyExecution({ execution }).ok).toBe(true);
    const derived = deriveApplicability(execution);
    expect(
      derived.reasonsBySymbolId.get('["symbol","root/c","w"]'),
    ).toBeUndefined();
    expect(derived.reasonsBySymbolId.get('["symbol","root/c/a","r"]')).toEqual([
      'HA requires x < 10',
    ]);
    expect(
      derived.reasonsBySymbolId.get('["symbol","root/c/b","r"]'),
    ).toBeUndefined();
    expect(derived.reasonsBySymbolId.get('["symbol","root/c","dep"]')).toEqual([
      'HA requires x < 10',
    ]);
    expect(
      derived.reasonsBySymbolId.get('["symbol","root/c","own"]'),
    ).toBeUndefined();
    expect(derived.reasonsBySymbolId.get('["symbol","root/c","z"]')).toEqual([
      'Upper bound w < 10',
    ]);
    expect(
      derived.reasonsBySymbolId.get('["symbol","root","shared"]'),
    ).toBeUndefined();
    expect(derived.reasonsBySymbolId.get('["symbol","root/ca","r"]')).toEqual([
      'HA requires x < 10',
    ]);
    expect(
      derived.reasonsBySymbolId.get('["symbol","root/cb","r"]'),
    ).toBeUndefined();
    expect(
      derived.reasonsByApplicability.get(
        applicabilityConditionKey('root/c/b', 'lim_b'),
      ),
    ).toBeUndefined();
    expect(
      derived.reasonsByApplicability.get(
        applicabilityConditionKey('root/c', 'a1'),
      ),
    ).toBeUndefined();
    const document = prepareExecutionDocument({ execution, assets: [] });
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document }),
    );
    expect(
      elementWith(
        html,
        'data-invocation-id="root/c" data-value="true" data-applicability="a1"',
      ),
    ).toContain('data-applicability-result="applicable"');
    expect(
      elementWith(
        html,
        'data-invocation-id="root/c" data-value="false" data-applicability="a2"',
      ),
    ).toContain('data-applicability-result="not-applicable"');
    expect(
      elementWith(
        html,
        'data-invocation-id="root/c/b" data-value="true" data-applicability="lim_b"',
      ),
    ).toContain('data-applicability-result="applicable"');
    expect(
      elementWith(
        html,
        'data-invocation-id="root/cb" data-value="true" data-applicability="lim_b"',
      ),
    ).toContain('data-applicability-result="applicable"');

    const legacyDir = mkdtempSync(join(tmpdir(), 'cso-legacy-given-'));
    try {
      writeFileSync(
        join(legacyDir, 'child.cso.py'),
        `from typing import Annotated
from cso_python import calculation, given, section, symbol
@calculation(id="ch", title="Ch")
@section(id="s", title="S", root=True)
def ch(v: float = 2.0):
    a: Annotated[float, symbol(glyph="a", description="A", unit="m")] = given(v)
    out: Annotated[float, symbol(glyph="o", description="O", unit="m")] = a + 1.0
    return {"out": out}
`,
      );
      writeFileSync(
        join(legacyDir, 'root.cso.py'),
        `from typing import Annotated
from cso_python import calculation, calculation_call, given, section, symbol
@calculation(id="rt", title="Rt")
@section(id="s", title="S", root=True)
def rt(w: float = 2.0):
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")] = given(w)
    c = calculation_call("child.cso.py", function="ch", inputs={"v": x})
    return {"out": c["out"]}
`,
      );
      const legacyExec = spawnSync(
        python,
        [
          '-I',
          '-X',
          'utf8',
          '-m',
          'cso_python',
          'execute',
          'root.cso.py',
          '--function',
          'rt',
          '--supported-execution-protocol',
          '2',
        ],
        { cwd: legacyDir, encoding: 'utf8' },
      );
      expect(legacyExec.status, legacyExec.stderr).toBe(0);
      const legacyParsed = ExecutionResponseSchema.parse(
        JSON.parse(legacyExec.stdout),
      );
      if (!legacyParsed.ok)
        throw new Error(JSON.stringify(legacyParsed.diagnostics));
      expect(verifyExecution({ execution: legacyParsed.execution }).ok).toBe(
        true,
      );
      const literalRebind = structuredClone(legacyParsed.execution);
      const childSym = literalRebind.cso.sections
        .flatMap((section) => section.items)
        .find(
          (item) =>
            item.kind === 'symbol' &&
            item.symbol.id === '["symbol","root/c","a"]',
        );
      if (childSym?.kind !== 'symbol') throw new Error('Missing child input');
      const rootNode = childSym.symbol.valueTree.nodes.find(
        (node) => node.key === childSym.symbol.valueTree.rootKey,
      );
      if (!rootNode) throw new Error('Missing root node');
      rootNode.mode = 'LITERAL';
      delete rootNode.symbol;
      rootNode.literal = { kind: 'number', value: 2.0, numericKind: 'float' };
      const rebindReport = verifyExecution({ execution: literalRebind });
      expect(rebindReport.ok).toBe(false);
      expect(
        rebindReport.diagnostics.some(
          (item) =>
            item.code === 'SOURCE_VALUE_GRAPH_MISMATCH' &&
            item.symbolId === '["symbol","root/c","a"]',
        ),
      ).toBe(true);
    } finally {
      rmSync(legacyDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(scopedDir, { recursive: true, force: true });
  }
});
