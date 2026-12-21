import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { type Node, SyntaxKind } from 'typescript/ast';
import {
  isCallExpression,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isStringLiteral,
} from 'typescript/ast/is';
import { API } from 'typescript/sync';
import { describe, expect, test } from 'vitest';

const repoRoot = new URL('../..', import.meta.url).pathname;
const sourceExtensionPattern = /\.tsx?$/;
const coreExternalPattern = /^(?:zod(?:\/|$)|@noble\/hashes\/sha2\.js$)/;
const reactExternalPattern = /^(?:react(?:\/.*)?|@cs-object\/core)$/;
const workspaceControlImports = new Set([
  '@base-ui/react/accordion',
  '@base-ui/react/button',
  '@base-ui/react/dialog',
  '@base-ui/react/drawer',
  '@base-ui/react/input',
  '@base-ui/react/menu',
  '@base-ui/react/scroll-area',
  'class-variance-authority',
  'cn',
]);
const privateLibrarySourcePattern =
  /^(?:packages\/cso-(?:core|react)\/src\/|@cs-object\/(?:core|react)\/src\/)/;

const collectSourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? collectSourceFiles(path)
      : sourceExtensionPattern.test(entry.name)
        ? [path]
        : [];
  });

const moduleSpecifiers = (api: API, file: string): string[] => {
  const retained = api.createSourceFileFromFile(file);
  const imports: string[] = [];
  const visit = (node: Node): void => {
    if (
      (isImportDeclaration(node) || isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      isStringLiteral(node.moduleSpecifier)
    ) {
      imports.push(node.moduleSpecifier.text);
    }
    if (
      isCallExpression(node) &&
      (node.expression.kind === SyntaxKind.ImportKeyword ||
        (isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const argument = node.arguments[0];
      if (argument && isStringLiteral(argument)) {
        imports.push(argument.text);
      }
    }
    node.forEachChild(visit);
  };
  try {
    visit(retained.sourceFile);
  } finally {
    retained.dispose();
  }
  return imports;
};

const collectFileSpecifiers = (
  files: readonly string[],
): [string, string[]][] => {
  const api = new API();
  try {
    return files.map((file) => [file, moduleSpecifiers(api, file)]);
  } finally {
    api[Symbol.dispose]();
  }
};

const packageImportViolations = (
  packageName: string,
  allowedExternal: (specifier: string, file: string) => boolean,
): string[] => {
  const sourceRoot = join(repoRoot, 'packages', packageName, 'src');
  return collectFileSpecifiers(collectSourceFiles(sourceRoot)).flatMap(
    ([file, specifiers]) =>
      specifiers.flatMap((specifier) => {
        const allowed = specifier.startsWith('.')
          ? !relative(sourceRoot, resolve(dirname(file), specifier)).startsWith(
              '..',
            )
          : allowedExternal(
              specifier,
              relative(sourceRoot, file).split('\\').join('/'),
            );
        return allowed ? [] : [`${relative(repoRoot, file)}: ${specifier}`];
      }),
  );
};

describe('FormulaSheet package boundaries', () => {
  test('core imports only its own source, Zod and the pure SHA implementation', () => {
    expect(
      packageImportViolations('cso-core', (specifier) =>
        coreExternalPattern.test(specifier),
      ),
    ).toEqual([]);
  });

  test('only the editable workspace controls import UI dependencies in the React library', () => {
    expect(
      packageImportViolations(
        'cso-react',
        (specifier, file) =>
          reactExternalPattern.test(specifier) ||
          (file.startsWith('workspace/ui/') &&
            workspaceControlImports.has(specifier)),
      ),
    ).toEqual([]);
  });

  test('demo and development consumers do not import private library source', () => {
    const files = [
      ...collectSourceFiles(join(repoRoot, 'apps/demo/app')),
      ...collectSourceFiles(join(repoRoot, 'apps/demo/src')),
      ...collectSourceFiles(join(repoRoot, 'scripts')),
    ];
    const violations = collectFileSpecifiers(files).flatMap(
      ([file, specifiers]) =>
        specifiers.flatMap((specifier) => {
          const target = specifier.startsWith('.')
            ? relative(repoRoot, resolve(dirname(file), specifier))
            : specifier;
          const forbidden = privateLibrarySourcePattern.test(target);
          return forbidden ? [`${relative(repoRoot, file)}: ${specifier}`] : [];
        }),
    );
    expect(violations).toEqual([]);
  });
});
