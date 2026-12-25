import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  type CatalogReportSummary,
  type ReportManifestEntry,
  ReportManifestSchema,
  toCatalogReportSummary,
} from '@cs-object/core';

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

function extractFunctionParamNames(
  source: string,
  functionName: string,
): readonly string[] | undefined {
  const escaped = functionName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const defRegex = new RegExp(`^def\\s+${escaped}\\s*\\(`, 'mu');
  const match = defRegex.exec(source);
  if (!match) return undefined;

  let i = match.index + match[0].length;
  let depth = 1;
  let quote: string | null = null;
  let inComment = false;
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
    if (inComment) {
      if (ch === '\n') inComment = false;
      i += 1;
      continue;
    }
    if (quote !== null) {
      if (quote.length === 1 && ch === '\\') {
        i += 2;
        continue;
      }
      if (source.startsWith(quote, i)) {
        i += quote.length;
        quote = null;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === '#') {
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      if (source.startsWith(ch.repeat(3), i)) {
        quote = ch.repeat(3);
        i += 3;
      } else {
        quote = ch;
        i += 1;
      }
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      if (depth > 1) buf += ch;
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
