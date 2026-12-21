import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  ExecutionPayloadSchema,
  namespacedId,
  sourceClosureHash,
} from '@cs-object/core';
import { afterEach, expect, test } from 'vitest';
import { captureAssets, resolveProjectRoot } from '../src/assets.ts';
import {
  assertContainedPath,
  isPathContained,
} from '../src/path-containment.ts';

const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const dataUrl =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(assetPath = 'diagram.svg', content = svg) {
  const directory = mkdtempSync(join(tmpdir(), 'cso-assets-'));
  roots.push(directory);
  const root = join(directory, 'calculation');
  const sourcePath = join(root, 'report.cso.py');
  const imagePath = join(root, assetPath);
  mkdirSync(dirname(imagePath), { recursive: true });
  writeFileSync(sourcePath, 'pass\n');
  writeFileSync(imagePath, content);
  const hash = (path: string) =>
    createHash('sha256').update(readFileSync(path)).digest('hex');
  const moduleId = 'report.cso.py';
  const sectionId = namespacedId('section', 'root', 'main');
  const sourceManifest = [{ moduleId, sha256: hash(sourcePath) }];
  const execution = ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Asset capture',
      source: { id: 'asset-capture', metadata: {} },
      rootSectionIds: [sectionId],
      sections: [{ id: sectionId, title: 'Assets', items: [] }],
    },
    entry: {
      moduleId,
      function: 'calculate',
      sourceHash: hash(sourcePath),
      invocationId: 'root',
      resolvedInputs: {},
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'calculate',
        resolvedInputs: {},
        inputBindings: [],
        symbols: [],
      },
    ],
    observations: [],
    assets: [
      {
        id: 'diagram',
        moduleId,
        path: assetPath,
        mediaType: 'image/svg+xml',
        sha256: hash(imagePath),
      },
    ],
    versions: {
      pythonPackage: '0.1.0',
      pythonInterpreter: 'python',
      pythonVersion: '3.11.0',
    },
  });
  return { directory, root, sourcePath, imagePath, execution };
}

test.each(['..notes/diagram.svg', '..diagram.svg'])(
  'captures a contained asset named %s',
  (path) => {
    const { sourcePath, execution } = fixture(path);
    expect(captureAssets(sourcePath, execution)).toEqual([
      { asset: execution.assets[0], dataUrl },
    ]);
  },
);

test('rejects a directory link retargeted to a sibling after its asset hash was captured', () => {
  const { directory, root, sourcePath, imagePath, execution } =
    fixture('linked/diagram.svg');
  const inside = join(root, 'images');
  const link = dirname(imagePath);
  const outside = join(directory, 'calculation-sibling');
  renameSync(link, inside);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(inside, link, linkType);
  expect(captureAssets(sourcePath, execution)).toEqual([
    { asset: execution.assets[0], dataUrl },
  ]);

  mkdirSync(outside);
  writeFileSync(join(outside, 'diagram.svg'), svg);
  unlinkSync(link);
  symlinkSync(outside, link, linkType);
  expect(() => captureAssets(sourcePath, execution)).toThrow(
    'Asset resolves outside the entry source directory',
  );
});

test('retains copied asset bytes and rejects changes after the recorded hash', () => {
  const { sourcePath, imagePath, execution } = fixture();
  const captured = captureAssets(sourcePath, execution);
  writeFileSync(
    imagePath,
    '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>',
  );
  expect(captured).toEqual([{ asset: execution.assets[0], dataUrl }]);
  expect(() => captureAssets(sourcePath, execution)).toThrow(
    'Asset bytes changed since Python capture',
  );
});

test('rejects a matching hash with an incorrect declared media signature', () => {
  const { sourcePath, execution } = fixture();
  execution.assets[0].mediaType = 'image/png';
  expect(() => captureAssets(sourcePath, execution)).toThrow(
    'Declared PNG has the wrong media signature',
  );
});

test('allows XML declaration and prolog comments while rejecting extra processing instructions', () => {
  const commented =
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- header --><!-- a-b -->\n<svg xmlns="http://www.w3.org/2000/svg"/>';
  const valid = fixture('commented.svg', commented);
  expect(captureAssets(valid.sourcePath, valid.execution)).toHaveLength(1);

  for (const invalid of [
    '<?xml-custom a="1"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    ' <?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    '<?xml version="1.0"?><?custom?><svg xmlns="http://www.w3.org/2000/svg"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><?custom?></svg>',
    '<!-- bad -- comment --><svg xmlns="http://www.w3.org/2000/svg"/>',
  ]) {
    const entry = fixture('bad.svg', invalid);
    expect(() => captureAssets(entry.sourcePath, entry.execution)).toThrow(
      'SVG requires UTF-8 SVG markup without document types or entities',
    );
  }

  const manyComments = `${'<!---->'.repeat(5000)}x`;
  const entry = fixture('many.svg', manyComments);
  const started = performance.now();
  expect(() => captureAssets(entry.sourcePath, entry.execution)).toThrow(
    'SVG requires UTF-8 SVG markup without document types or entities',
  );
  expect(performance.now() - started).toBeLessThan(1000);
});

test('resolves assets inside an explicit projectRoot and rejects escapes or non-ancestors', () => {
  const { root, sourcePath, execution } = fixture('diagram.svg', svg);
  const project = dirname(root);
  const nestedDir = join(project, 'theme', 'nested');
  const nestedSource = join(nestedDir, 'parent.cso.py');
  mkdirSync(nestedDir, { recursive: true });
  writeFileSync(nestedSource, 'pass\n');
  const nestedExecution = {
    ...execution,
    assets: [
      {
        ...execution.assets[0],
        moduleId: 'calculation/report.cso.py',
      },
    ],
  };
  expect(captureAssets(nestedSource, nestedExecution, project)).toEqual([
    { asset: nestedExecution.assets[0], dataUrl },
  ]);

  const siblingOutside = mkdtempSync(join(tmpdir(), 'cso-assets-outside-'));
  roots.push(siblingOutside);
  expect(() => resolveProjectRoot(nestedSource, siblingOutside)).toThrow(
    'Entry source resolves outside the project root',
  );
  expect(() => resolveProjectRoot(nestedSource, sourcePath)).toThrow(
    'Project root must be a directory',
  );
  const escaping = {
    ...nestedExecution,
    assets: [
      {
        ...nestedExecution.assets[0],
        path: '../../outside.svg',
      },
    ],
  };
  const innerProject = join(project, 'inner');
  const innerSub = join(innerProject, 'sub');
  const innerEntry = join(innerSub, 'entry.cso.py');
  mkdirSync(innerSub, { recursive: true });
  writeFileSync(innerEntry, 'pass\n');
  writeFileSync(join(project, 'outside.svg'), svg);
  expect(() =>
    captureAssets(
      innerEntry,
      {
        ...escaping,
        assets: [
          {
            ...escaping.assets[0],
            moduleId: 'sub/entry.cso.py',
            path: '../../outside.svg',
          },
        ],
      },
      innerProject,
    ),
  ).toThrow('Asset resolves outside the project root');
});

test('path containment distinguishes nested paths from sibling prefixes and parent traversal', () => {
  const root = join(tmpdir(), 'cso-contain-root');
  expect(isPathContained(root, root)).toBe(true);
  expect(isPathContained(root, join(root, 'nested', 'file.py'))).toBe(true);
  expect(isPathContained(root, `${root}-sibling`)).toBe(false);
  expect(isPathContained(root, dirname(root))).toBe(false);
  expect(() => assertContainedPath(root, `${root}-sibling`, 'Source')).toThrow(
    'Source resolves outside the project directory',
  );
  expect(() =>
    assertContainedPath(root, dirname(root), 'Asset', 'the project root'),
  ).toThrow('Asset resolves outside the project root');
});
