import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactCollectionSchema, ArtifactPlanSchema } from '@cs-object/core';
import { afterEach, expect, test } from 'vitest';
import { buildArtifactHtml, compileManifest } from '../src/artifact.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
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

test('compileManifest rejects source symlinks that resolve outside the project directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'cso-artifact-symlink-'));
  roots.push(root);
  const outside = join(root, 'outside');
  const project = join(root, 'project');
  mkdirSync(outside, { recursive: true });
  mkdirSync(join(project, 'calculations'), { recursive: true });
  const secret = join(outside, 'secret.cso.py');
  writeFileSync(secret, 'pass\n');
  symlinkSync(secret, join(project, 'calculations', 'esc.cso.py'));
  const manifest = join(project, 'reports.json');
  writeFileSync(
    manifest,
    JSON.stringify([
      {
        id: 'esc',
        title: 'Esc',
        source: 'calculations/esc.cso.py',
        function: 'f',
      },
    ]),
  );
  expect(() => compileManifest(manifest, join(project, 'artifact.html'))).toThrow(
    'Source resolves outside the project directory',
  );

  const dirProject = join(root, 'dir-project');
  mkdirSync(dirProject, { recursive: true });
  symlinkSync(
    outside,
    join(dirProject, 'calculations'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const dirManifest = join(dirProject, 'reports.json');
  writeFileSync(
    dirManifest,
    JSON.stringify([
      {
        id: 'esc',
        title: 'Esc',
        source: 'calculations/secret.cso.py',
        function: 'f',
      },
    ]),
  );
  expect(() =>
    compileManifest(dirManifest, join(dirProject, 'artifact.html')),
  ).toThrow('Source resolves outside the project directory');

  const rootEscProject = join(root, 'root-esc-project');
  mkdirSync(join(rootEscProject, 'calculations'), { recursive: true });
  writeFileSync(join(rootEscProject, 'calculations', 'a.cso.py'), 'pass\n');
  symlinkSync(
    outside,
    join(rootEscProject, 'linked-root'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const rootEscManifest = join(rootEscProject, 'reports.json');
  writeFileSync(
    rootEscManifest,
    JSON.stringify([
      {
        id: 'esc',
        title: 'Esc',
        source: 'calculations/a.cso.py',
        function: 'f',
        projectRoot: 'linked-root',
      },
    ]),
  );
  expect(() =>
    compileManifest(rootEscManifest, join(rootEscProject, 'artifact.html')),
  ).toThrow('Project root resolves outside the project directory');

  const travManifest = join(rootEscProject, 'trav.json');
  writeFileSync(
    travManifest,
    JSON.stringify([
      {
        id: 'trav',
        title: 'Trav',
        source: 'calculations/a.cso.py',
        function: 'f',
        projectRoot: '../outside',
      },
    ]),
  );
  expect(() =>
    compileManifest(travManifest, join(rootEscProject, 'artifact.html')),
  ).toThrow('Use a project-relative directory path with forward slashes');
});
