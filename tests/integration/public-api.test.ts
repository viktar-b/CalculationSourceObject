import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createSheetFromValueTreeJson,
  parseValueTreeJson,
  SheetDocumentSchema,
  safeParseValueTreeJson,
} from '@cs-object/core';
import { describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = resolvePython(root);

interface PublicApiSurface {
  readonly packageExports: Record<string, string[]>;
  readonly runtimeExports: Record<string, string[]>;
}

const minimalValueTreeDocument = {
  title: 'Minimal API sheet',
  sections: [
    {
      title: 'Calculations',
      symbols: [
        {
          id: 'area',
          glyph: 'A',
          unit: 'mm^2',
          description: 'Area',
          result: 12,
          valueTree: [{ key: 'area-value', literal: 12 }],
        },
      ],
    },
  ],
};

function diffSortedLists(
  label: string,
  expected: readonly string[],
  actual: readonly string[],
): string | null {
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  const removed = expected.filter((item) => !actualSet.has(item));
  const added = actual.filter((item) => !expectedSet.has(item));
  if (removed.length === 0 && added.length === 0) return null;
  const parts: string[] = [];
  if (removed.length > 0) {
    parts.push(
      `REMOVED (breaking under CONTRIBUTING.md — requires major version or CHANGELOG waiver): ${removed.join(', ')}`,
    );
  }
  if (added.length > 0) {
    parts.push(
      `ADDED (update tests/integration/public-api-surface.json if intentional): ${added.join(', ')}`,
    );
  }
  return `${label}: ${parts.join('; ')}`;
}

describe('public API', () => {
  test('converts value-tree JSON into a FormulaSheet render contract', () => {
    const parsed = parseValueTreeJson(minimalValueTreeDocument);
    const example = createSheetFromValueTreeJson(parsed, {
      id: 'minimal-api-sheet',
      label: 'Minimal API sheet',
      flattenSingleSection: true,
    });

    expect(SheetDocumentSchema.safeParse(example.sheet).success).toBe(true);
    expect(example.sheet.symbols[0]?.id).toBe('area');
    expect(example.diagnostics).toMatchObject({
      compactSections: 1,
      compactSymbols: 1,
      formulaCount: 0,
    });
  });

  test('rejects unknown value-tree function ids', () => {
    const result = safeParseValueTreeJson({
      sections: [
        {
          symbols: [
            {
              id: 'bad',
              valueTree: [
                { key: 'root', function: 'missing.fn', arguments: [] },
              ],
            },
          ],
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  test('published package export maps and runtime API surfaces match public-api-surface.json', async () => {
    const baseline = JSON.parse(
      readFileSync(
        join(root, 'tests/integration/public-api-surface.json'),
        'utf8',
      ),
    ) as PublicApiSurface;
    const diffs: string[] = [];

    const packageManifests: Record<string, string> = {
      '@cs-object/core': 'packages/cso-core/package.json',
      '@cs-object/react': 'packages/cso-react/package.json',
      '@cs-object/cli': 'packages/cso-cli/package.json',
    };
    for (const [pkgName, relManifest] of Object.entries(packageManifests)) {
      const manifest = JSON.parse(
        readFileSync(join(root, relManifest), 'utf8'),
      ) as { exports?: Record<string, unknown> };
      const actualKeys = Object.keys(manifest.exports ?? {}).sort();
      const expectedKeys = [...(baseline.packageExports[pkgName] ?? [])].sort();
      const diff = diffSortedLists(
        `${pkgName} package.json exports`,
        expectedKeys,
        actualKeys,
      );
      if (diff) diffs.push(diff);
    }

    const entrypoints: Record<string, string> = {
      '@cs-object/core': 'packages/cso-core/dist/index.js',
      '@cs-object/react': 'packages/cso-react/dist/index.js',
      '@cs-object/react/print': 'packages/cso-react/dist/print.js',
      '@cs-object/react/artifact': 'packages/cso-react/dist/artifact.js',
      '@cs-object/react/workspace': 'packages/cso-react/dist/workspace.js',
      '@cs-object/cli': 'packages/cso-cli/dist/development.js',
      '@cs-object/cli/artifact': 'packages/cso-cli/dist/artifact.js',
      '@cs-object/cli/pdf': 'packages/cso-cli/dist/pdf-api.js',
      '@cs-object/cli/server': 'packages/cso-cli/dist/server.js',
    };
    for (const [specifier, relDist] of Object.entries(entrypoints)) {
      const mod = (await import(
        pathToFileURL(join(root, relDist)).href
      )) as Record<string, unknown>;
      const actualNames = Object.keys(mod)
        .filter((name) => name !== 'default' && name !== '__esModule')
        .sort();
      const expectedNames = [
        ...(baseline.runtimeExports[specifier] ?? []),
      ].sort();
      const diff = diffSortedLists(specifier, expectedNames, actualNames);
      if (diff) diffs.push(diff);
    }

    const pyResult = spawnSync(
      python,
      [
        '-I',
        '-c',
        'import json, cso_python; print(json.dumps(sorted(cso_python.__all__)))',
      ],
      { encoding: 'utf8' },
    );
    expect(pyResult.status, pyResult.stderr).toBe(0);
    const actualPyExports = JSON.parse(pyResult.stdout) as string[];
    const pyDiff = diffSortedLists(
      'cso_python.__all__',
      [...(baseline.runtimeExports.cso_python ?? [])].sort(),
      actualPyExports,
    );
    if (pyDiff) diffs.push(pyDiff);

    expect(diffs).toEqual([]);
  });
});
