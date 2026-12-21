import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  type CatalogReportSummary,
  type ReportManifestEntry,
  ReportManifestSchema,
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
let cachedStyleCss: string | undefined;
let cachedPrintHelper: string | undefined;
let cachedPdfFontsCss: string | undefined;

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
  cachedData = {
    catalog,
    catalogById: new Map(catalog.map((item) => [item.id, item])),
    manifestById: new Map(manifest.map((item) => [item.id, item])),
    definitionsById,
  };
  return cachedData;
}

export function getCatalog(): readonly CatalogReportSummary[] {
  return loadGeneratedData().catalog;
}

export function getCatalogEntry(id: string): CatalogReportSummary | undefined {
  return loadGeneratedData().catalogById.get(id);
}

export function getManifestEntry(id: string): ReportManifestEntry | undefined {
  return loadGeneratedData().manifestById.get(id);
}

export function getDefinition(id: string): CalculationDefinition | undefined {
  return loadGeneratedData().definitionsById.get(id);
}

export function getCompiledStyleCss(): string {
  if (cachedStyleCss !== undefined) return cachedStyleCss;
  cachedStyleCss = readFileSync(join(GENERATED_DIR, 'style.css'), 'utf8');
  return cachedStyleCss;
}

export function getPrintHelperScript(): string {
  if (cachedPrintHelper !== undefined) return cachedPrintHelper;
  cachedPrintHelper = readFileSync(
    join(GENERATED_DIR, 'print-helper.js'),
    'utf8',
  );
  return cachedPrintHelper;
}

export function getPdfFontsCss(): string {
  if (cachedPdfFontsCss !== undefined) return cachedPdfFontsCss;
  cachedPdfFontsCss = readFileSync(
    join(GENERATED_DIR, 'pdf-fonts.css'),
    'utf8',
  );
  return cachedPdfFontsCss;
}
