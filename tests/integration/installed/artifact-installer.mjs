// Exercise the packed npm initializer from an empty directory, without installed CSO packages.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const archive = resolve(process.argv[2]);
const python = process.env.PYTHON || 'python3';
const work = await mkdtemp(join(tmpdir(), 'new CSO calculator '));
const project = join(work, 'my-calculation');
const source = join(project, 'calculations', 'curtain.cso.py');
const html = join(project, 'artifact.html');
const referenceHtml = join(work, 'verified.html');
const cli = fileURLToPath(
  new URL('../../../packages/cso-cli/dist/cli.js', import.meta.url),
);
const build = () =>
  execFileSync('npm', ['run', 'build'], {
    cwd: project,
    encoding: 'utf8',
  });

// Compare visible rows and mathematical structure. A power or subscript can
// have the same textContent as two adjacent numbers or letters.
async function reportContent(page) {
  return page.locator('article[data-formula-sheet]').evaluate((report) => {
    function mathTree(node) {
      return [
        node.localName,
        node.childElementCount
          ? Array.from(node.children, mathTree)
          : node.textContent,
      ];
    }
    return {
      title: report.querySelector('header h1').textContent,
      section: report.querySelector('.cso-section-heading').textContent,
      items: Array.from(
        report.querySelectorAll(
          '.cso-section .cso-text, .cso-section .cso-symbol-row',
        ),
        (item) => ({
          kind: item.matches('.cso-text') ? 'text' : 'quantity',
          text: item.textContent.trim(),
          math: Array.from(item.querySelectorAll('math'), mathTree),
          derivation: !!item.querySelector('[data-derivation]'),
        }),
      ),
    };
  });
}

async function compareWithVerifiedReport(artifact, reference, inputs = []) {
  execFileSync(
    process.execPath,
    [
      cli,
      'html',
      source,
      '--function',
      'calculate',
      '--out',
      referenceHtml,
      '--no-evidence',
      ...inputs.flatMap((input) => ['--input', input]),
    ],
    {
      cwd: work,
      env: { ...process.env, PYTHON: python },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  await reference.goto(pathToFileURL(referenceHtml).href);
  const expected = await reportContent(reference);
  assert.deepEqual(
    await reportContent(artifact),
    expected,
    'Calculator must show the same rows, text, notation and substitutions as cso html',
  );
  return expected.items;
}

async function assertNoStaleReport(page) {
  assert.equal(
    await page
      .locator('article[data-formula-sheet], [data-output], .cso-symbol-row')
      .count(),
    0,
    'Draft input values must not appear beside a report from an earlier calculation',
  );
}

async function checkReportSwitching(page, curtainSource, guide) {
  const calculations = join(project, 'calculations');
  const manifest = join(project, 'reports.json');
  const result = html;
  const registryExample = /```json\r?\n([\s\S]+?)\r?\n```/.exec(guide);
  assert.ok(registryExample, 'The guide needs a reports.json example');
  const reports = JSON.parse(registryExample[1]);
  await mkdir(calculations, { recursive: true });
  await writeFile(join(calculations, 'curtain.cso.py'), curtainSource);
  await writeFile(
    join(calculations, 'tape.cso.py'),
    `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="hem", title="Tape for a curtain")
@section(title="Two hems", root=True)
def calculate(
    panel_width: Annotated[float, symbol(glyph="w_{pan}", description="Panel width", unit="m")] = 3.0,
):
    tape_length: Annotated[float, symbol(glyph="l_{tape}", description="Total tape length", unit="m")] = 2.0 * panel_width
    return {"length": tape_length}
`,
  );
  await writeFile(manifest, JSON.stringify(reports));
  build();
  await page.goto(pathToFileURL(result).href);
  const picker = page.getByRole('button', { name: 'Choose report' });
  const panel = page.getByRole('dialog', { name: 'Inputs' });
  const inputs = page.getByRole('button', { name: 'Inputs', exact: true });
  const width = panel.getByRole('spinbutton', { name: /Panel width/ });
  const calculate = panel.getByRole('button', { name: 'Calculate' });
  const area = page.locator('output[data-output="area"]');
  const length = page.locator('output[data-output="length"]');

  async function choose(title) {
    await picker.click();
    await page.getByRole('menuitem', { name: title, exact: true }).click();
  }

  assert.match(await picker.textContent(), /Fabric area/);
  assert.equal(await area.textContent(), '6');
  await inputs.click();
  await width.fill('5');
  await calculate.click();
  assert.equal(await area.textContent(), '15');

  await picker.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await menu.waitFor();
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), [
    'Fabric area',
    'Hem tape',
  ]);
  const bounds = await menu.boundingBox();
  assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= 361);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page
    .getByRole('heading', { level: 1, name: 'Tape for a curtain' })
    .waitFor();
  assert.equal(await length.textContent(), '6');
  assert.equal(await area.count(), 0);
  await inputs.click();
  assert.equal(await width.inputValue(), '3.0');
  await width.fill('7');
  await assertNoStaleReport(page);

  await choose('Fabric area');
  assert.equal(await area.textContent(), '15');
  assert.equal(await length.count(), 0);
  await choose('Hem tape');
  await assertNoStaleReport(page);
  if (!(await panel.isVisible())) await inputs.click();
  assert.equal(await width.inputValue(), '7');
  await calculate.click();
  assert.equal(await length.textContent(), '14');
  await choose('Fabric area');
  assert.equal(await area.textContent(), '15');

  const previous = await readFile(result);
  await rm(join(calculations, 'tape.cso.py'));
  assert.throws(build, /tape/i);
  assert.deepEqual(await readFile(result), previous);
  await writeFile(manifest, JSON.stringify([reports[0]]));
  build();
  await page.reload();
  await page
    .getByRole('heading', { level: 1, name: 'Fabric for a curtain' })
    .waitFor();
  assert.equal(await picker.count(), 0);
  assert.match(
    await page.locator('.cso-workspace-toolbar').textContent(),
    /Fabric area/,
  );
}

let browser;
try {
  execFileSync(
    'npx',
    [
      '--yes',
      '--offline',
      '--package',
      archive,
      'create-cs-object',
      'my-calculation',
      '--artifact',
    ],
    {
      cwd: work,
      env: { ...process.env, npm_config_cache: join(work, 'empty-cache') },
    },
  );
  const guide = await readFile(join(project, 'README.md'), 'utf8');
  await writeFile(
    join(project, 'reports.json'),
    JSON.stringify([
      {
        id: 'fabric',
        title: 'Fabric area',
        source: 'calculations/curtain.cso.py',
        function: 'calculate',
      },
    ]),
  );
  const example = /```python\r?\n([\s\S]+?)\r?\n```/.exec(guide);
  assert.ok(example, 'The guide needs an executable example');
  await writeFile(source, example[1]);
  build();

  browser = await chromium.launch();
  const context = await browser.newContext({ offline: true });
  const external = [];
  const errors = [];
  await context.route(/^https?:/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  const reference = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(pathToFileURL(html).href);
  const width = page.getByRole('spinbutton', { name: /Panel width/ });
  const output = page.locator('output[data-output="area"]');
  const inputs = page.getByRole('button', { name: 'Inputs', exact: true });
  const panel = page.getByRole('dialog', { name: 'Inputs' });
  const calculate = panel.getByRole('button', {
    name: 'Calculate',
    exact: true,
  });
  assert.equal(await output.textContent(), '6');
  assert.ok(await page.locator('article[data-formula-sheet]').isVisible());
  assert.equal(
    await page.getByRole('heading', { name: 'Results', exact: true }).count(),
    0,
  );
  assert.equal(
    await page
      .getByRole('heading', { level: 1, name: 'Fabric for a curtain' })
      .count(),
    1,
  );
  const serverControls = page.getByText(
    /\b(API|PDF|WIP)\b|work in progress|download evidence/i,
  );
  assert.equal(await serverControls.filter({ visible: true }).count(), 0);
  assert.equal(await width.isVisible(), false);
  const originalItems = await compareWithVerifiedReport(page, reference);
  // Desktop report columns align with the generated project's 190 mm content area.
  const columnWidths = (view) =>
    view
      .locator('.cso-quantity-cells')
      .first()
      .locator(':scope > *')
      .evaluateAll((cells) =>
        cells.map((cell) => cell.getBoundingClientRect().width),
      );
  const expectedWidths = await columnWidths(reference);
  const actualWidths = await columnWidths(page);
  assert.equal(actualWidths.length, expectedWidths.length);
  assert.ok(
    actualWidths.every((width, i) => Math.abs(width - expectedWidths[i]) < 1),
  );
  await inputs.click();
  assert.ok(await panel.isVisible());
  await width.fill('4');
  await assertNoStaleReport(page);
  await calculate.click();
  assert.equal(await output.textContent(), '12');
  await compareWithVerifiedReport(page, reference, ['panel_width=4']);
  await width.fill('');
  await calculate.click();
  assert.equal(
    await width.evaluate((field) => field.validity.valueMissing),
    true,
  );
  await assertNoStaleReport(page);
  await width.fill('2.0');
  await assertNoStaleReport(page);
  await width.press('Enter');
  assert.equal(await output.textContent(), '6');
  assert.deepEqual((await reportContent(page)).items, originalItems);

  // Rebuild a revised source with an integer input, a constant and a dependent
  // calculation. The extra paragraph must remain between the authored rows.
  const revised = example[1]
    .replace(
      '\n):',
      '\n    panels: Annotated[int, symbol(glyph="n_{pan}", description="Number of panels", unit="1", comment="Count each finished panel.")] = 2,\n):',
    )
    .replace(
      '    return {"area": fabric_area}',
      [
        '    allowance: Annotated[float, symbol(glyph="k_{fab}", description="Allowance fraction", unit="1", comment="Allow for cutting waste.")] = 0.25',
        '    text(id="allowance-note", content="Include the fabric allowance for each panel.")',
        '    total_fabric: Annotated[float, symbol(glyph="A_{tot}", description="Total fabric", unit="m^2")] = fabric_area * panels * (1.0 + allowance)',
        '    return {"area": fabric_area, "total": total_fabric, "order_total": total_fabric}',
      ].join('\n'),
    );
  await writeFile(source, revised);
  build();
  await page.reload();
  const total = page.locator('output[data-output="total"]');
  assert.equal(await total.textContent(), '15');
  const rowOutputs = page.locator(
    '[data-symbol-id="total_fabric"] [data-output]',
  );
  assert.deepEqual(
    await rowOutputs.evaluateAll((outputs) =>
      outputs.map((element) => [element.dataset.output, element.textContent]),
    ),
    [
      ['total', '15'],
      ['order_total', '15'],
    ],
  );
  assert.equal(await page.locator('[data-output]').count(), 3);
  const revisedItems = await compareWithVerifiedReport(page, reference);
  assert.ok(
    revisedItems.some((item) =>
      item.text.includes('Count each finished panel.'),
    ),
  );
  assert.ok(
    revisedItems.some((item) => item.text.includes('Allow for cutting waste.')),
  );
  const literals = await page
    .locator('[data-formula="total_fabric"] [data-derivation] mtext')
    .allTextContents();
  assert.ok(
    literals.includes('1'),
    'Show the normalized literal spelling matching the rendered report',
  );
  assert.deepEqual(
    revisedItems.map(
      (item) => item.kind + (item.derivation ? ' with working' : ''),
    ),
    [
      'quantity',
      'quantity',
      'quantity',
      'text',
      'quantity with working',
      'quantity',
      'text',
      'quantity with working',
    ],
  );
  await inputs.click();
  await page.getByRole('spinbutton', { name: /Number of panels/ }).fill('3');
  await assertNoStaleReport(page);
  await calculate.click();
  assert.equal(await total.textContent(), '22.5');
  await compareWithVerifiedReport(page, reference, ['panels=3']);
  const previous = await readFile(html);
  await writeFile(
    source,
    revised.replace(
      '    text(',
      '    assert panels > 0, "Positive panel count required"\n    text(',
    ),
  );
  assert.throws(build, /UNSUPPORTED_ARTIFACT_FEATURE/);
  assert.deepEqual(await readFile(html), previous);

  // A tall report must lengthen the paper, so ordinary page scrolling reaches
  // every row. A fixed A4 aspect ratio previously clipped the final results.
  await page.setViewportSize({ width: 360, height: 740 });
  const pageExtent = await page
    .locator('.cso-artifact-report')
    .evaluate((paper) => {
      const bounds = paper.getBoundingClientRect();
      return {
        height: bounds.height,
        onePage: (bounds.width * 297) / 210,
        bottom: bounds.bottom,
        footerBottom: paper.querySelector('footer').getBoundingClientRect()
          .bottom,
        innerScroll: paper.scrollHeight - paper.clientHeight,
      };
    });
  assert.ok(pageExtent.height > pageExtent.onePage + 1);
  assert.ok(pageExtent.footerBottom <= pageExtent.bottom + 1);
  assert.ok(pageExtent.innerScroll <= 1);

  // A fresh project may declare a required input without a default. The
  // first report must come from the values the reader enters.
  await writeFile(source, example[1].replace('] = 2.0,', '],'));
  build();
  await page.reload();
  await panel.waitFor({ state: 'visible' });
  assert.equal(await width.inputValue(), '');
  assert.match(await panel.getByRole('alert').textContent(), /Panel width/i);
  await assertNoStaleReport(page);
  // Valid browser number syntax can still exceed CSO's integer domain.
  await width.fill('9007199254740992');
  await calculate.click();
  assert.ok(await panel.getByRole('alert').isVisible());
  await assertNoStaleReport(page);
  await width.fill('5');
  await assertNoStaleReport(page);
  const mobilePanel = await panel.boundingBox();
  assert.ok(
    mobilePanel &&
      mobilePanel.x >= -1 &&
      mobilePanel.x + mobilePanel.width <= 361,
  );
  await calculate.click();
  assert.equal(await output.textContent(), '15');
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await panel.isVisible(), false);
  assert.ok(await page.locator('article[data-formula-sheet]').isVisible());
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    'At phone width the page must stay within the viewport',
  );
  await checkReportSwitching(page, example[1], guide);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log(
    'Installed Artifact project matched verified HTML and switched between calculations with independent inputs in offline Chromium.',
  );
} finally {
  await browser?.close();
  await rm(work, { recursive: true, force: true });
}
