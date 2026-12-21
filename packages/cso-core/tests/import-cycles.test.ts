import { readdirSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Node, SyntaxKind } from 'typescript/ast';
import {
  isCallExpression,
  isExportDeclaration,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isStringLiteral,
} from 'typescript/ast/is';
import { API } from 'typescript/sync';
import { describe, expect, test } from 'vitest';

const srcRoot = fileURLToPath(new URL('../src', import.meta.url));

const collectTsFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) return collectTsFiles(fullPath);
    return entry.name.endsWith('.ts') ? [fullPath] : [];
  });

const staticRelativeImports = (api: API, filePath: string): string[] => {
  const retained = api.createSourceFileFromFile(filePath);
  const resolved = new Set<string>();
  const addSpecifier = (specifier: string): void => {
    if (!specifier.startsWith('.')) return;
    let target = normalize(join(dirname(filePath), specifier));
    if (!target.endsWith('.ts')) target += '.ts';
    resolved.add(target);
  };
  const visit = (node: Node): void => {
    if (
      (isImportDeclaration(node) || isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      isStringLiteral(node.moduleSpecifier)
    ) {
      addSpecifier(node.moduleSpecifier.text);
    } else if (
      isCallExpression(node) &&
      node.expression.kind === SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      isStringLiteral(node.arguments[0])
    ) {
      addSpecifier(node.arguments[0].text);
    } else if (
      isImportTypeNode(node) &&
      isLiteralTypeNode(node.argument) &&
      isStringLiteral(node.argument.literal)
    ) {
      addSpecifier(node.argument.literal.text);
    }
    node.forEachChild(visit);
  };
  try {
    visit(retained.sourceFile);
  } finally {
    retained.dispose();
  }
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

const buildDependencyGraph = (
  files: readonly string[],
): Map<string, string[]> => {
  const api = new API();
  try {
    return new Map(
      files.map((file) => [file, staticRelativeImports(api, file)] as const),
    );
  } finally {
    api[Symbol.dispose]();
  }
};

describe('@cs-object/core module dependency graph', () => {
  const files = collectTsFiles(srcRoot);
  const graph = buildDependencyGraph(files);

  test('has zero static ESM import cycles across src/**/*.ts', () => {
    expect(files.length).toBeGreaterThan(0);
    const unresolved: string[] = [];
    for (const [file, imports] of graph) {
      for (const target of imports) {
        if (!graph.has(target)) {
          unresolved.push(`${toRel(file)} -> ${toRel(target)}`);
        }
      }
    }
    expect(unresolved).toEqual([]);
    expect(findCycles(graph)).toEqual([]);
    expect(
      findCycles(
        new Map([
          [join(srcRoot, 'a.ts'), [join(srcRoot, 'b.ts')]],
          [join(srcRoot, 'b.ts'), [join(srcRoot, 'a.ts')]],
        ]),
      ),
    ).toEqual([['a.ts', 'b.ts']]);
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
