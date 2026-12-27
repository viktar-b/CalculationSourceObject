import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BatchRowError, DevBatchSummary } from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  type CatalogReportSummary,
  type NumericKind,
  type ReportManifestEntry,
  ReportManifestSchema,
  toCatalogReportSummary,
} from '@cs-object/core';
import type {
  SectionCatalogId,
  SectionSeriesId,
} from '../../catalog/schema.ts';
import {
  buildLibraryRouteIndex,
  buildLibraryRouteIndexFromCanonical,
  type LibraryRouteIndex,
} from '../../src/lib/routes.ts';

export interface HostedRuntimeMeta {
  readonly csoPythonVersion: string;
  readonly coreVersion: string;
  readonly runtimeVersion: string;
}

export interface PrecomputedSeriesPropertiesEntry {
  readonly catalog: SectionCatalogId;
  readonly series: SectionSeriesId;
  readonly reportId: string;
  readonly sourceClosureHash: string;
  readonly runtimeVersion: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly number[] | null)[];
  readonly errors: readonly BatchRowError[];
  readonly summary: DevBatchSummary;
  readonly massBySectionId: Readonly<Record<string, number>>;
}

export interface PrecomputedSeriesPropertiesCatalog {
  readonly version: 1;
  readonly runtimeVersion: string;
  readonly series: Readonly<
    Partial<Record<SectionSeriesId, PrecomputedSeriesPropertiesEntry>>
  >;
}

export interface RouteMetaInputSummary {
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly numericType: NumericKind;
  readonly default?: number;
}

export interface RouteMetaEntry {
  readonly id: string;
  readonly canonicalPath: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly description?: string;
  readonly group?: string;
  readonly kind?: 'report' | 'shared';
  readonly standards?: readonly string[];
  readonly tags?: readonly string[];
  readonly inputs: readonly RouteMetaInputSummary[];
}

export const LIBRARY_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GENERATED_DIR = join(LIBRARY_ROOT, 'api', '_generated');

interface LoadedData {
  readonly catalog: readonly CatalogReportSummary[];
  readonly catalogById: ReadonlyMap<string, CatalogReportSummary>;
  readonly manifestById: ReadonlyMap<string, ReportManifestEntry>;
  readonly definitionsById: ReadonlyMap<string, CalculationDefinition>;
}

let cachedData: LoadedData | undefined;
let cachedCatalogOnly: readonly CatalogReportSummary[] | undefined;
let cachedCatalogById: ReadonlyMap<string, CatalogReportSummary> | undefined;
let cachedSourceManifestById:
  | ReadonlyMap<string, ReportManifestEntry>
  | undefined;
const cachedSourceInputNamesById = new Map<string, readonly string[]>();
let cachedHomeHtml: string | undefined;
let cachedStyleCss: string | undefined;
let cachedRouteMeta: readonly RouteMetaEntry[] | undefined;
let cachedRouteMetaById: ReadonlyMap<string, RouteMetaEntry> | undefined;
let cachedRouteIndex: LibraryRouteIndex | undefined;
let cachedRuntimeMeta: HostedRuntimeMeta | null | undefined;
let cachedPrecomputedSeriesProperties:
  | PrecomputedSeriesPropertiesCatalog
  | null
  | undefined;

function skipPythonQuotedString(source: string, startIndex: number): number {
  const quoteChar = source[startIndex] ?? '';
  const isTriple =
    source[startIndex + 1] === quoteChar &&
    source[startIndex + 2] === quoteChar;
  let i = startIndex + (isTriple ? 3 : 1);
  while (i < source.length) {
    const ch = source[i] ?? '';
    if (ch === '\\') {
      if (source[i + 1] === '\r' && source[i + 2] === '\n') {
        i += 3;
      } else {
        i += 2;
      }
      continue;
    }
    if (isTriple) {
      if (
        ch === quoteChar &&
        source[i + 1] === quoteChar &&
        source[i + 2] === quoteChar
      ) {
        return i + 3;
      }
    } else {
      if (ch === quoteChar) return i + 1;
      if (ch === '\n') return i;
    }
    i += 1;
  }
  return source.length;
}

export function extractFunctionParamNames(
  source: string,
  functionName: string,
): readonly string[] | undefined {
  const escaped = functionName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const defRegex = new RegExp(`^def[ \\t]+${escaped}[ \\t]*\\(`, 'u');

  let paramStart = -1;
  let scanIndex = 0;
  let atLineStart = true;

  while (scanIndex < source.length) {
    const ch = source[scanIndex] ?? '';
    if (ch === '#') {
      const nl = source.indexOf('\n', scanIndex);
      if (nl === -1) return undefined;
      scanIndex = nl + 1;
      atLineStart = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      scanIndex = skipPythonQuotedString(source, scanIndex);
      atLineStart = false;
      continue;
    }
    if (atLineStart && ch === 'd') {
      const match = defRegex.exec(source.slice(scanIndex));
      if (match) {
        paramStart = scanIndex + match[0].length;
        break;
      }
    }
    atLineStart = ch === '\n';
    scanIndex += 1;
  }

  if (paramStart === -1) return undefined;

  let i = paramStart;
  let depth = 1;
  let buf = '';
  const names: string[] = [];

  const flush = () => {
    const cleaned = buf.replace(/^\s*\*+/u, '').trim();
    const idMatch = /^([A-Za-z_][A-Za-z0-9_]*)/u.exec(cleaned);
    if (idMatch?.[1] && idMatch[1] !== 'self') {
      names.push(idMatch[1]);
    }
    buf = '';
  };

  while (i < source.length && depth > 0) {
    const ch = source[i] ?? '';
    if (ch === '#') {
      const nl = source.indexOf('\n', i);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      i = skipPythonQuotedString(source, i);
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      buf += ch;
      i += 1;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0) {
        flush();
        break;
      }
      buf += ch;
      i += 1;
      continue;
    }
    if (ch === ',' && depth === 1) {
      flush();
      i += 1;
      continue;
    }
    if (depth === 1) buf += ch;
    i += 1;
  }

  return names;
}

function getSourceManifestEntry(id: string): ReportManifestEntry | undefined {
  if (!cachedSourceManifestById) {
    const manifest = ReportManifestSchema.parse(
      JSON.parse(readFileSync(join(LIBRARY_ROOT, 'reports.json'), 'utf8')),
    );
    cachedSourceManifestById = new Map(
      manifest.map((entry) => [entry.id, entry]),
    );
  }
  return cachedSourceManifestById.get(id);
}

function loadGeneratedData(): LoadedData {
  if (cachedData) return cachedData;
  const catalog = CatalogReportListSchema.parse(
    JSON.parse(readFileSync(join(GENERATED_DIR, 'catalog.json'), 'utf8')),
  );
  const manifest = ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(GENERATED_DIR, 'manifest.json'), 'utf8')),
  );
  const rawDefs = JSON.parse(
    readFileSync(join(GENERATED_DIR, 'definitions.json'), 'utf8'),
  ) as Record<string, unknown>;
  const definitionsById = new Map<string, CalculationDefinition>();
  for (const entry of manifest) {
    const raw = rawDefs[entry.id];
    if (raw !== undefined) {
      definitionsById.set(entry.id, CalculationDefinitionSchema.parse(raw));
    }
  }
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  cachedCatalogOnly = catalog;
  cachedCatalogById = catalogById;
  cachedData = {
    catalog,
    catalogById,
    manifestById: new Map(manifest.map((item) => [item.id, item])),
    definitionsById,
  };
  return cachedData;
}

export function getCatalog(): readonly CatalogReportSummary[] {
  if (cachedCatalogOnly) return cachedCatalogOnly;
  const generatedPath = join(GENERATED_DIR, 'catalog.json');
  if (existsSync(generatedPath)) {
    cachedCatalogOnly = CatalogReportListSchema.parse(
      JSON.parse(readFileSync(generatedPath, 'utf8')),
    );
    cachedCatalogById = new Map(
      cachedCatalogOnly.map((item) => [item.id, item]),
    );
    return cachedCatalogOnly;
  }
  const manifest = ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(LIBRARY_ROOT, 'reports.json'), 'utf8')),
  );
  cachedCatalogOnly = CatalogReportListSchema.parse(
    manifest.map((entry) => toCatalogReportSummary(entry)),
  );
  cachedCatalogById = new Map(cachedCatalogOnly.map((item) => [item.id, item]));
  return cachedCatalogOnly;
}

export function getHomeHtmlTemplate(): string {
  if (cachedHomeHtml !== undefined) return cachedHomeHtml;
  const generatedPath = join(GENERATED_DIR, 'index.html');
  const filePath = existsSync(generatedPath)
    ? generatedPath
    : join(LIBRARY_ROOT, 'index.html');
  cachedHomeHtml = readFileSync(filePath, 'utf8');
  return cachedHomeHtml;
}

export function getCatalogEntry(id: string): CatalogReportSummary | undefined {
  if (!cachedCatalogById) {
    getCatalog();
  }
  return cachedCatalogById?.get(id);
}

export function getRouteMeta(): readonly RouteMetaEntry[] {
  if (cachedRouteMeta) return cachedRouteMeta;
  const generatedPath = join(GENERATED_DIR, 'route-meta.json');
  if (existsSync(generatedPath)) {
    const parsed = JSON.parse(
      readFileSync(generatedPath, 'utf8'),
    ) as RouteMetaEntry[];
    cachedRouteMeta = parsed;
    cachedRouteMetaById = new Map(parsed.map((item) => [item.id, item]));
    cachedRouteIndex = buildLibraryRouteIndexFromCanonical(parsed);
    return cachedRouteMeta;
  }
  const catalog = getCatalog();
  const routeIndex = buildLibraryRouteIndex(catalog);
  const synthesized: RouteMetaEntry[] = catalog.map((item) => ({
    id: item.id,
    canonicalPath:
      routeIndex.pathById.get(item.id) ??
      `/calc/${encodeURIComponent(item.id)}`,
    title: item.title,
    ...(item.shortTitle !== undefined ? { shortTitle: item.shortTitle } : {}),
    ...(item.description !== undefined
      ? { description: item.description }
      : {}),
    ...(item.group !== undefined ? { group: item.group } : {}),
    ...(item.kind !== undefined ? { kind: item.kind } : {}),
    ...(item.standards !== undefined ? { standards: item.standards } : {}),
    ...(item.tags !== undefined ? { tags: item.tags } : {}),
    inputs: [],
  }));
  cachedRouteMeta = synthesized;
  cachedRouteMetaById = new Map(synthesized.map((item) => [item.id, item]));
  cachedRouteIndex = routeIndex;
  return cachedRouteMeta;
}

export function getRouteMetaEntry(id: string): RouteMetaEntry | undefined {
  if (!cachedRouteMetaById) {
    getRouteMeta();
  }
  return cachedRouteMetaById?.get(id);
}

export function getRouteIndex(): LibraryRouteIndex {
  if (!cachedRouteIndex) {
    getRouteMeta();
  }
  return cachedRouteIndex as LibraryRouteIndex;
}

export function getManifestEntry(id: string): ReportManifestEntry | undefined {
  return loadGeneratedData().manifestById.get(id);
}

export function getDefinition(id: string): CalculationDefinition | undefined {
  return loadGeneratedData().definitionsById.get(id);
}

export function getReportDeclaredInputNames(
  id: string,
): readonly string[] | undefined {
  if (existsSync(join(GENERATED_DIR, 'definitions.json'))) {
    const def = getDefinition(id);
    return def ? def.inputs.map((inp) => inp.name) : undefined;
  }
  const cached = cachedSourceInputNamesById.get(id);
  if (cached) return cached;
  const entry = getSourceManifestEntry(id);
  if (!entry) return undefined;
  const sourcePath = join(LIBRARY_ROOT, entry.source);
  if (!existsSync(sourcePath)) return undefined;
  const names = extractFunctionParamNames(
    readFileSync(sourcePath, 'utf8'),
    entry.function,
  );
  if (names) {
    cachedSourceInputNamesById.set(id, names);
  }
  return names;
}

export function getCompiledStyleCss(): string {
  if (cachedStyleCss !== undefined) return cachedStyleCss;
  cachedStyleCss = readFileSync(join(GENERATED_DIR, 'style.css'), 'utf8');
  return cachedStyleCss;
}

export function getHostedRuntimeVersion(): string {
  if (cachedRuntimeMeta === undefined) {
    const metaPath = join(GENERATED_DIR, 'runtime-meta.json');
    if (existsSync(metaPath)) {
      try {
        const parsed = JSON.parse(
          readFileSync(metaPath, 'utf8'),
        ) as Partial<HostedRuntimeMeta>;
        if (
          typeof parsed.runtimeVersion === 'string' &&
          parsed.runtimeVersion
        ) {
          cachedRuntimeMeta = {
            csoPythonVersion: String(parsed.csoPythonVersion ?? ''),
            coreVersion: String(parsed.coreVersion ?? ''),
            runtimeVersion: parsed.runtimeVersion,
          };
        } else {
          cachedRuntimeMeta = null;
        }
      } catch {
        cachedRuntimeMeta = null;
      }
    } else {
      cachedRuntimeMeta = null;
    }
  }
  return cachedRuntimeMeta?.runtimeVersion ?? 'dev';
}

export function getPrecomputedSeriesProperties():
  | PrecomputedSeriesPropertiesCatalog
  | undefined {
  if (cachedPrecomputedSeriesProperties === undefined) {
    const filePath = join(GENERATED_DIR, 'series-properties.json');
    if (existsSync(filePath)) {
      try {
        const parsed = JSON.parse(
          readFileSync(filePath, 'utf8'),
        ) as Partial<PrecomputedSeriesPropertiesCatalog>;
        if (
          parsed.version === 1 &&
          typeof parsed.runtimeVersion === 'string' &&
          parsed.series &&
          typeof parsed.series === 'object'
        ) {
          cachedPrecomputedSeriesProperties =
            parsed as PrecomputedSeriesPropertiesCatalog;
        } else {
          cachedPrecomputedSeriesProperties = null;
        }
      } catch {
        cachedPrecomputedSeriesProperties = null;
      }
    } else {
      cachedPrecomputedSeriesProperties = null;
    }
  }
  return cachedPrecomputedSeriesProperties ?? undefined;
}

export function resetGeneratedArtifactCaches(): void {
  cachedRuntimeMeta = undefined;
  cachedPrecomputedSeriesProperties = undefined;
}
