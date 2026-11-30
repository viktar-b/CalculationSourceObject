// Exercise the distributable ZIP from an empty directory, without installed CSO packages.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const kit = resolve(process.argv[2]);
const python = process.env.PYTHON || 'python3';
const work = await mkdtemp(join(tmpdir(), 'new CSO calculator '));
const source = join(work, 'curtain.cso.py');
const html = join(work, 'curtain.html');
const run = (...args) =>
  execFileSync(python, ['-I', kit, ...args], { cwd: work, encoding: 'utf8' });
const build = () => run('build', source, '--function', 'calculate', '--out', html);

let browser;
try {
  const guide = run('guide');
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
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(pathToFileURL(html).href);
  const width = page.getByRole('spinbutton', { name: /Panel width/ });
  const output = page.locator('output[data-output="area"]');
  assert.equal(await output.textContent(), '6');
  await width.fill('4');
  assert.equal(await output.textContent(), '12');
  const working = page.locator('[data-formula="fabric_area"] math');
  assert.ok((await working.allTextContents()).some((math) => math.includes('4') && math.includes('3')));
  await width.fill('');
  assert.ok(await page.getByRole('alert').isVisible());
  assert.equal(await output.count(), 0);
  await width.fill('2');
  assert.equal(await output.textContent(), '6');

  // This changes the calculation itself. The second export now has a third input.
  const revised = example[1]
    .replace('\n):', '\n    panels: Annotated[int, symbol(glyph="n_{pan}", description="Number of panels", unit="1")] = 2,\n):')
    .replace('= panel_width * panel_height', '= panel_width * panel_height * panels');
  await writeFile(source, revised);
  build();
  await page.reload();
  assert.equal(await output.textContent(), '12');
  await page.getByRole('spinbutton', { name: /Number of panels/ }).fill('3');
  assert.equal(await output.textContent(), '18');
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);

  const previous = await readFile(html);
  await writeFile(source, revised.replace('    text(', '    assert panels > 0, "Positive panel count required"\n    text('));
  assert.throws(build, /UNSUPPORTED_ARTIFACT_FEATURE/);
  assert.deepEqual(await readFile(html), previous);
  console.log('Installed kit: build, edit, clear, revise and rebuild passed in offline Chromium.');
} finally {
  await browser?.close();
  await rm(work, { recursive: true, force: true });
}
