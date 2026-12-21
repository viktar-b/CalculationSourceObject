import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

const srcRoot = fileURLToPath(new URL('../src', import.meta.url));

const collectTsFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) return collectTsFiles(fullPath);
    return entry.name.endsWith('.ts') ? [fullPath] : [];
  });

const staticRelativeImports = (filePath: string): string[] => {
  const source = ts.createSourceFile(
    filePath,
    readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const resolved = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const specifier = node.moduleSpecifier.text;
      if (specifier.startsWith('.')) {
        let target = normalize(join(dirname(filePath), specifier));
        if (!target.endsWith('.ts')) target += '.ts';
        resolved.add(target);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...resolved];
};

const toRel = (filePath: string): string =>
  relative(srcRoot, filePath).split('\\').join('/');

const findCycles = (graph: ReadonlyMap<string, readonly string[]>): string[][] => {
  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (node: string): void => {
    indices.set(node, nextIndex);
    lowlink.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const neighbor of graph.get(node) ?? []) {
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        lowlink.set(
          node,
          Math.min(lowlink.get(node) ?? 0, lowlink.get(neighbor) ?? 0),
        );
      } else if (onStack.has(neighbor)) {
        lowlink.set(
          node,
          Math.min(lowlink.get(node) ?? 0, indices.get(neighbor) ?? 0),
        );
      }
    }

    if (lowlink.get(node) === indices.get(node)) {
      const component: string[] = [];
      let current: string | undefined;
      do {
        current = stack.pop();
        if (current !== undefined) {
          onStack.delete(current);
          component.push(current);
        }
      } while (current !== node && current !== undefined);
      if (
        component.length > 1 ||
        (graph.get(node) ?? []).includes(node)
      ) {
        cycles.push(component.map(toRel).sort());
      }
    }
  };

  for (const node of graph.keys()) {
    if (!indices.has(node)) strongConnect(node);
  }
  return cycles;
};

describe('@cs-object/core module dependency graph', () => {
  const files = collectTsFiles(srcRoot);
  const graph = new Map(
    files.map((file) => [file, staticRelativeImports(file)] as const),
  );

  test('has zero static ESM import cycles across src/**/*.ts', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(findCycles(graph)).toEqual([]);
  });

  test('has zero imports from contracts/ into verification/', () => {
    const backwardEdges: string[] = [];
    for (const [file, imports] of graph) {
      const from = toRel(file);
      if (!from.startsWith('contracts/')) continue;
      for (const target of imports) {
        const to = toRel(target);
        if (to.startsWith('verification/')) {
          backwardEdges.push(`${from} -> ${to}`);
        }
      }
    }
    expect(backwardEdges).toEqual([]);
  });
});
