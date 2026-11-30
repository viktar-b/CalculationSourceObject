import { createHash } from 'node:crypto';
import { ArtifactCollectionSchema, ArtifactPlanSchema } from '@cs-object/core';
import { expect, test } from 'vitest';
import { buildArtifactHtml } from '../src/artifact.ts';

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
  const collection = ArtifactCollectionSchema.parse({
    reports: [{ id: 'report', title, plan }],
  });
  const html = buildArtifactHtml(collection, runtime, 'body{margin:0}');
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
  const decoded = ArtifactCollectionSchema.parse(JSON.parse(json ?? ''));
  expect(decoded).toEqual(collection);
  expect(Object.is(decoded.reports[0].plan.inputs[0]?.default, -0)).toBe(true);
});
