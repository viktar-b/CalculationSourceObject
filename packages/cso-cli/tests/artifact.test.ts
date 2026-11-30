import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { ArtifactPlanSchema } from '@cs-object/core';
import { expect, test } from 'vitest';
import { buildArtifactHtml, parseArtifactArgs } from '../src/artifact.ts';

test('the artifact command accepts compile options and requires a single source and destination', () => {
  const flags = ['--function', 'measure', '--out', 'out/report.html'];
  expect(parseArtifactArgs(['new report.cso.py', ...flags])).toMatchObject({
    sourcePath: resolve('new report.cso.py'),
    outPath: resolve('out/report.html'),
    functionName: 'measure',
  });
  for (const args of [
    flags,
    ['source.py', '--function', 'measure'],
    ['source.py', '--out', 'out.html'],
    ['source.py', ...flags, '--function', 'other'],
    ['source.py', ...flags, '--input', 'x=2'],
  ])
    expect(() => parseArtifactArgs(args)).toThrow();
});

test('a positional report list supplies the source and function for each calculation', () => {
  expect(
    parseArtifactArgs(['a project/reports.json', '--out', 'out.html']),
  ).toEqual({
    kind: 'manifest',
    sourcePath: resolve('a project/reports.json'),
    outPath: resolve('out.html'),
  });
  for (const flags of [
    [],
    ['--out'],
    ['--out', '--function'],
    ['--out', 'out.html', '--function', 'measure'],
    ['--out', 'a.html', '--out', 'b.html'],
  ])
    expect(() => parseArtifactArgs(['reports.json', ...flags])).toThrow();
});

test('HTML embeds authored markup as data and only allows the exact runtime to execute', () => {
  const content = '</script><script>alert(1)</script><!--';
  const title = '</title><img src=x>';
  const plan = ArtifactPlanSchema.parse({
    version: 1,
    title,
    sectionTitle: 'Sample',
    inputs: [
      {
        name: 'x',
        description: 'Value',
        glyph: 'x',
        unit: 'm',
        numericType: 'float',
        default: -0,
      },
    ],
    items: [{ kind: 'text', content }],
    outputs: [{ name: 'value', symbol: 'x' }],
  });
  const runtime = 'window.loaded = true;\r\n';
  const html = buildArtifactHtml(plan, runtime, 'body{margin:0}');
  expect(html).toContain('<title>&lt;/title&gt;&lt;img src=x&gt;</title>');
  expect(html).not.toContain(content);
  expect(html.match(/<script\b/g)).toHaveLength(2);
  expect(html).toContain(
    `script-src 'sha256-${createHash('sha256').update('window.loaded = true;\n').digest('base64')}'`,
  );
  const json =
    /<script id="cso-plan" type="application\/json">([^<]*)<\/script>/.exec(
      html,
    )?.[1];
  const decoded = ArtifactPlanSchema.parse(JSON.parse(json ?? ''));
  expect(decoded).toEqual(plan);
  expect(Object.is(decoded.inputs[0]?.default, -0)).toBe(true);
});
