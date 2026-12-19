import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import {
  type CatalogReportSummary,
  PythonIdentifierSchema,
  type ReportManifestEntry,
  ReportManifestSchema,
  toCatalogReportSummary,
} from '@cs-object/core';
import { parseStrictJson } from './strict-json.ts';

export interface ResolvedManifestReport {
  readonly entry: ReportManifestEntry;
  readonly summary: CatalogReportSummary;
  readonly sourcePath: string;
  readonly functionName: string;
  readonly projectRoot?: string;
  readonly referencePath?: string;
}

export interface LoadedReportManifest {
  readonly manifestPath: string;
  readonly manifestRoot: string;
  readonly entries: readonly ResolvedManifestReport[];
  readonly byId: ReadonlyMap<string, ResolvedManifestReport>;
  readonly projectRoots: readonly string[];
}

export function assertContainedPath(
  root: string,
  candidate: string,
  label: string,
): void {
  const within = relative(root, candidate);
  if (within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) {
    throw new Error(`${label} resolves outside the project directory`);
  }
}

function assertProjectRelativePath(value: string, label: string): void {
  if (
    value.length === 0 ||
    /^[a-z]:|^\/|\\/i.test(value) ||
    value.split('/').includes('..')
  ) {
    throw new Error(
      `${label} must be a project-relative path with forward slashes`,
    );
  }
}

export function loadReportManifest(manifestPath: string): LoadedReportManifest {
  const absoluteManifestPath = resolve(manifestPath);
  const raw = parseStrictJson(
    new TextDecoder('utf-8', { fatal: true }).decode(
      readFileSync(absoluteManifestPath),
    ),
  );
  const parsedEntries = ReportManifestSchema.parse(raw);
  const manifestDir = dirname(absoluteManifestPath);
  const manifestRoot = realpathSync(manifestDir);
  const realManifestPath = realpathSync(absoluteManifestPath);

  function resolveContainedFile(relativePath: string, label: string): string {
    assertProjectRelativePath(relativePath, label);
    assertContainedPath(
      manifestRoot,
      resolve(manifestRoot, relativePath),
      label,
    );
    const resolved = realpathSync(resolve(manifestDir, relativePath));
    assertContainedPath(manifestRoot, resolved, label);
    if (!statSync(resolved).isFile()) {
      throw new Error(`${label} is not a regular file`);
    }
    return resolved;
  }

  function resolveContainedDirectory(
    relativePath: string,
    label: string,
  ): string {
    assertProjectRelativePath(relativePath, label);
    assertContainedPath(
      manifestRoot,
      resolve(manifestRoot, relativePath),
      label,
    );
    const resolved = realpathSync(resolve(manifestDir, relativePath));
    assertContainedPath(manifestRoot, resolved, label);
    if (!statSync(resolved).isDirectory()) {
      throw new Error(`${label} is not a directory`);
    }
    return resolved;
  }

  const entries: ResolvedManifestReport[] = [];
  const byId = new Map<string, ResolvedManifestReport>();
  const projectRootSet = new Set<string>();

  for (const entry of parsedEntries) {
    try {
      const normalizedFunction = entry.function.normalize('NFKC');
      if (!PythonIdentifierSchema.safeParse(normalizedFunction).success) {
        throw new Error(
          'Function does not normalize to a valid Python identifier',
        );
      }
      const sourcePath = resolveContainedFile(entry.source, 'Source');
      const projectRoot =
        entry.projectRoot !== undefined
          ? resolveContainedDirectory(entry.projectRoot, 'Project root')
          : undefined;
      const referencePath =
        entry.reference !== undefined
          ? resolveContainedFile(entry.reference, 'Reference')
          : undefined;
      const resolved: ResolvedManifestReport = {
        entry,
        summary: toCatalogReportSummary(entry),
        sourcePath,
        functionName: normalizedFunction,
        ...(projectRoot ? { projectRoot } : {}),
        ...(referencePath ? { referencePath } : {}),
      };
      entries.push(resolved);
      byId.set(entry.id, resolved);
      if (projectRoot) projectRootSet.add(projectRoot);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Report "${entry.id}" (${entry.source}, ${entry.function}): ${detail}`,
      );
    }
  }

  return {
    manifestPath: realManifestPath,
    manifestRoot,
    entries,
    byId,
    projectRoots: [...projectRootSet],
  };
}
