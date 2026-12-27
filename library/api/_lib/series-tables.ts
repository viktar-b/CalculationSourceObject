import {
  type BatchRowError,
  type BatchRowInput,
  type CacheOutcome,
  canonicalizeNumericToken,
  type DevBatchSummary,
  HttpError,
  type ParsedDevBatchRequest,
  validateJsonInputNumber,
} from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  type Diagnostic,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
  type ReportManifestEntry,
} from '@cs-object/core';
import type {
  SectionCatalogEntry,
  SectionCatalogId,
  SectionSeriesId,
  SectionSeriesSummary,
} from '../../catalog/index.ts';
import {
  DESIGN_BASIS_IDS,
  type DesignBasisId,
  getPropertiesReportIdForShape,
  getReportIdForShapeMode,
  getSupportedModesForShape,
  isDesignBasisId,
  isTableModeId,
  resolveBatchOutputKeys,
  resolveEffectiveFixedInputs,
  resolveParameterControls,
  type TableModeId,
} from '../../src/tables/table-config.ts';
import {
  getDefinition,
  getHostedRuntimeVersion,
  getManifestEntry,
  getPrecomputedSeriesProperties,
} from './manifest.ts';
import { executeBatchVerified } from './runtime.ts';
import {
  getHostedSectionSeriesSummary,
  getHostedSeriesSections,
  projectInputsForReport,
} from './sections.ts';

export { isDesignBasisId, isTableModeId };

export interface HostedSeriesTablePayload {
  readonly catalog: SectionCatalogId;
  readonly series: SectionSeriesSummary;
  readonly mode: TableModeId;
  readonly basis: DesignBasisId;
  readonly reportId: string;
  readonly reportTitle: string;
  readonly sourceClosureHash: string;
  readonly fixedParams: Readonly<Record<string, number>>;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly number[] | null)[];
  readonly errors: readonly BatchRowError[];
  readonly summary: DevBatchSummary;
  readonly massBySectionId: Readonly<Record<string, number>>;
}

export interface HostedSeriesTableResult {
  readonly payload: HostedSeriesTablePayload;
  readonly cacheStatus: CacheOutcome;
}

const MAX_TABLE_CACHE_ENTRIES = 64;
const TABLE_CACHE_TTL_MS = 15 * 60_000;

interface TableCacheBucket {
  readonly payload: HostedSeriesTablePayload;
  readonly expiresAt: number;
}

const seriesTableCache = new Map<string, TableCacheBucket>();

export function resetSeriesTableCache(): void {
  seriesTableCache.clear();
}

function readTableCache(key: string): HostedSeriesTablePayload | undefined {
  const entry = seriesTableCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    seriesTableCache.delete(key);
    return undefined;
  }
  seriesTableCache.delete(key);
  seriesTableCache.set(key, entry);
  return entry.payload;
}

function writeTableCache(key: string, payload: HostedSeriesTablePayload): void {
  const now = Date.now();
  for (const [existingKey, existing] of seriesTableCache) {
    if (existing.expiresAt <= now) {
      seriesTableCache.delete(existingKey);
    }
  }
  if (seriesTableCache.has(key)) {
    seriesTableCache.delete(key);
  } else {
    while (seriesTableCache.size >= MAX_TABLE_CACHE_ENTRIES) {
      const oldest = seriesTableCache.keys().next().value;
      if (oldest === undefined) break;
      seriesTableCache.delete(oldest);
    }
  }
  seriesTableCache.set(key, {
    payload,
    expiresAt: now + TABLE_CACHE_TTL_MS,
  });
}

function requireHostedReport(reportId: string): {
  readonly entry: ReportManifestEntry;
  readonly definition: CalculationDefinition;
} {
  const entry = getManifestEntry(reportId);
  const definition = getDefinition(reportId);
  if (!entry || !definition) {
    throw new HttpError(404, `Unknown report ${reportId}`);
  }
  return { entry, definition };
}

export function parseTableDesignBasis(
  searchParams: URLSearchParams,
): DesignBasisId {
  const values = searchParams.getAll('basis');
  if (values.length === 0) return 'cen';
  if (values.length > 1) {
    throw new HttpError(400, 'Duplicate query parameter "basis"');
  }
  const normalized = values[0].trim().toLowerCase();
  if (!normalized || !isDesignBasisId(normalized)) {
    throw new HttpError(
      400,
      `Query parameter "basis" must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
    );
  }
  return normalized;
}

function buildSectionBatchRequest(
  sections: readonly SectionCatalogEntry[],
  definition: CalculationDefinition,
  fixedInputs: Readonly<Record<string, number>>,
  fixedTokens: Readonly<Record<string, string>>,
  outputColumns: readonly string[],
): ParsedDevBatchRequest {
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const declaredInputNames = new Set(parameters.keys());
  const validRows: BatchRowInput[] = [];
  const prevalidationErrors: BatchRowError[] = [];

  for (let rowIndex = 0; rowIndex < sections.length; rowIndex += 1) {
    // Project section geometry against declared calculation inputs BEFORE overlaying fixed design inputs.
    const projected = projectInputsForReport(
      sections[rowIndex],
      declaredInputNames,
    );
    const inputs: Record<string, number> = Object.create(null);
    const inputTokens: Record<string, string> = Object.create(null);
    const diagnostics: Diagnostic[] = [];

    for (const [name, value] of Object.entries(projected)) {
      const param = parameters.get(name);
      if (!param) continue;
      const token = canonicalizeNumericToken(value, param.numericType);
      inputs[name] = value;
      inputTokens[name] = token;
      if (param.choices && !matchesInputChoice(value, param.choices)) {
        diagnostics.push({
          code: 'INPUT_CHOICE_INVALID',
          stage: 'usage',
          message: `${param.name} must be one of: ${formatInputChoices(param.choices)}`,
        });
      }
      if (param.bounds && !matchesInputBounds(value, param.bounds)) {
        diagnostics.push({
          code: 'INPUT_OUT_OF_RANGE',
          stage: 'usage',
          message: `${param.name} must satisfy ${formatInputBounds(param.bounds, { unit: param.unit })}${param.bounds.reason ? ` (${param.bounds.reason})` : ''}`,
        });
      }
    }

    for (const [name, value] of Object.entries(fixedInputs)) {
      inputs[name] = value;
      inputTokens[name] = fixedTokens[name];
    }

    if (diagnostics.length > 0) {
      prevalidationErrors.push({
        row: rowIndex,
        stage: diagnostics[0].stage,
        code: diagnostics[0].code,
        message: diagnostics[0].message,
        diagnostics,
      });
    } else {
      validRows.push({
        row: rowIndex,
        inputs,
        inputTokens,
      });
    }
  }

  return {
    totalRows: sections.length,
    outputColumns,
    onError: 'collect',
    validRows,
    prevalidationErrors,
  };
}

function parseTableDesignParams(
  searchParams: URLSearchParams,
  mode: TableModeId,
  basis: DesignBasisId,
  definition: CalculationDefinition,
  seriesSummary: SectionSeriesSummary,
  ignoreParams?: ReadonlySet<string>,
): {
  readonly fixedParams: Record<string, number>;
  readonly fixedTokens: Record<string, string>;
  readonly hasNonDefaultOverride: boolean;
} {
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const geometryKeys = new Set(seriesSummary.inputKeys);
  const controls = resolveParameterControls(
    mode,
    definition,
    seriesSummary.shape,
  );

  const controlDefaults: Record<string, number> = {};
  for (const control of controls) {
    if (parameters.has(control.name)) {
      controlDefaults[control.name] = control.defaultValue;
    }
  }

  const userOverrides: Record<string, number> = {};
  const userOverriddenKeys = new Set<string>();
  const seen = new Set<string>();

  for (const [name, rawValue] of searchParams.entries()) {
    if (name === 'basis' || ignoreParams?.has(name)) continue;
    if (seen.has(name)) {
      throw new HttpError(400, `Duplicate input ${name}`);
    }
    seen.add(name);
    const param = parameters.get(name);
    if (!param) {
      throw new HttpError(400, `Unknown input ${name}`);
    }
    if (geometryKeys.has(name)) {
      throw new HttpError(
        400,
        `Input ${name} is supplied per section and cannot be overridden as a series table parameter`,
      );
    }
    const trimmed = rawValue.trim();
    if (!trimmed) {
      throw new HttpError(
        400,
        `${name} requires a finite ${param.numericType === 'int' ? 'safe integer' : 'number'}`,
      );
    }
    const checked = validateJsonInputNumber(
      name,
      Number(trimmed),
      trimmed,
      param.numericType,
    );
    if (!checked.ok) {
      throw new HttpError(400, checked.message);
    }
    if (param.choices && !matchesInputChoice(checked.value, param.choices)) {
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(param.choices)}`,
      );
    }
    if (param.bounds && !matchesInputBounds(checked.value, param.bounds)) {
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(param.bounds, { unit: param.unit })}${param.bounds.reason ? ` (${param.bounds.reason})` : ''}`,
      );
    }
    userOverrides[name] = checked.value;
    userOverriddenKeys.add(name);
  }

  const fixedParams = resolveEffectiveFixedInputs({
    basis,
    definition,
    params: { ...controlDefaults, ...userOverrides },
    userOverriddenKeys,
  });

  const fixedTokens: Record<string, string> = {};
  for (const [name, value] of Object.entries(fixedParams)) {
    const param = parameters.get(name);
    if (!param) continue;
    fixedTokens[name] = canonicalizeNumericToken(value, param.numericType);
  }

  const defaultCenFixed = resolveEffectiveFixedInputs({
    basis: 'cen',
    definition,
    params: controlDefaults,
  });
  let hasNonDefaultOverride = false;
  const allFixedKeys = new Set([
    ...Object.keys(fixedParams),
    ...Object.keys(defaultCenFixed),
  ]);
  for (const key of allFixedKeys) {
    const param = parameters.get(key);
    if (!param) continue;
    const actualVal = fixedParams[key];
    const defaultVal = defaultCenFixed[key];
    if (actualVal === undefined || defaultVal === undefined) {
      hasNonDefaultOverride = true;
      break;
    }
    if (
      canonicalizeNumericToken(actualVal, param.numericType) !==
      canonicalizeNumericToken(defaultVal, param.numericType)
    ) {
      hasNonDefaultOverride = true;
      break;
    }
  }

  return { fixedParams, fixedTokens, hasNonDefaultOverride };
}

function projectRowsToColumns(
  sourceColumns: readonly string[],
  sourceRows: readonly (readonly number[] | null)[],
  targetColumns: readonly string[],
): (number[] | null)[] | undefined {
  const indexByName = new Map(
    sourceColumns.map((col, idx) => [col, idx] as const),
  );
  const indices: number[] = [];
  for (const col of targetColumns) {
    const idx = indexByName.get(col);
    if (idx === undefined) return undefined;
    indices.push(idx);
  }
  return sourceRows.map((row) =>
    row === null ? null : indices.map((idx) => row[idx]),
  );
}

export async function resolveHostedSeriesTable(options: {
  readonly catalogId: SectionCatalogId;
  readonly seriesId: SectionSeriesId;
  readonly mode: TableModeId;
  readonly searchParams: URLSearchParams;
  readonly ignoreParams?: ReadonlySet<string>;
}): Promise<HostedSeriesTableResult> {
  const { catalogId, seriesId, mode, searchParams, ignoreParams } = options;
  const basis = parseTableDesignBasis(searchParams);
  const seriesSummary = getHostedSectionSeriesSummary(catalogId, seriesId);
  if (!seriesSummary) {
    throw new HttpError(
      404,
      `Unknown section series ${seriesId} in catalog ${catalogId}`,
    );
  }
  const supported = getSupportedModesForShape(seriesSummary.shape);
  const reportId = getReportIdForShapeMode(seriesSummary.shape, mode, basis);
  if (!reportId || !supported.some((item) => item.id === mode)) {
    throw new HttpError(
      400,
      `Table mode "${mode}" is not supported for series ${catalogId}/${seriesId}; supported modes: ${supported.map((item) => item.id).join(', ')}`,
    );
  }

  const { entry, definition } = requireHostedReport(reportId);
  const sections = getHostedSeriesSections(catalogId, seriesId);
  const outputKeys = resolveBatchOutputKeys(mode, definition);
  const { fixedParams, fixedTokens, hasNonDefaultOverride } =
    parseTableDesignParams(
      searchParams,
      mode,
      basis,
      definition,
      seriesSummary,
      ignoreParams,
    );

  const runtimeVersion = getHostedRuntimeVersion();
  const sortedFixedEntries = Object.keys(fixedTokens)
    .sort()
    .map((key) => [key, fixedTokens[key]]);
  const tableCacheKey = JSON.stringify([
    catalogId,
    seriesId,
    mode,
    basis,
    reportId,
    definition.sourceClosureHash,
    runtimeVersion,
    sortedFixedEntries,
    outputKeys,
  ]);

  const cached = readTableCache(tableCacheKey);
  if (cached) {
    return { payload: cached, cacheStatus: 'hit' };
  }

  const precomputedCatalog = getPrecomputedSeriesProperties();
  if (
    mode === 'properties' &&
    !hasNonDefaultOverride &&
    precomputedCatalog &&
    precomputedCatalog.runtimeVersion === runtimeVersion
  ) {
    const preEntry = precomputedCatalog.series[seriesId];
    if (
      preEntry &&
      preEntry.catalog === catalogId &&
      preEntry.series === seriesId &&
      preEntry.reportId === reportId &&
      preEntry.sourceClosureHash === definition.sourceClosureHash &&
      preEntry.runtimeVersion === runtimeVersion &&
      preEntry.rows.length === sections.length
    ) {
      const projectedRows = projectRowsToColumns(
        preEntry.columns,
        preEntry.rows,
        outputKeys,
      );
      if (projectedRows !== undefined) {
        const payload: HostedSeriesTablePayload = {
          catalog: catalogId,
          series: seriesSummary,
          mode,
          basis,
          reportId,
          reportTitle: entry.title,
          sourceClosureHash: definition.sourceClosureHash,
          fixedParams,
          columns: outputKeys,
          rows: projectedRows,
          errors: preEntry.errors,
          summary: preEntry.summary,
          massBySectionId: preEntry.massBySectionId,
        };
        writeTableCache(tableCacheKey, payload);
        return { payload, cacheStatus: 'precomputed' };
      }
    }
  }

  const batchRequest = buildSectionBatchRequest(
    sections,
    definition,
    fixedParams,
    fixedTokens,
    outputKeys,
  );

  let batchCacheStatus: CacheOutcome = 'miss';
  const batchResult = await executeBatchVerified(
    entry,
    definition,
    batchRequest,
    (status) => {
      batchCacheStatus = status;
    },
  );

  const massBySectionId: Record<string, number> = {};
  const massColIdx = batchResult.columns.indexOf('mass_per_metre');
  if (massColIdx >= 0) {
    for (let i = 0; i < sections.length; i += 1) {
      const val = batchResult.rows[i]?.[massColIdx];
      if (typeof val === 'number' && Number.isFinite(val)) {
        massBySectionId[sections[i].id] = val;
      }
    }
  } else {
    const propsReportId = getPropertiesReportIdForShape(seriesSummary.shape);
    if (propsReportId) {
      const propsEntry = getManifestEntry(propsReportId);
      const propsDef = getDefinition(propsReportId);
      const preEntry =
        precomputedCatalog?.runtimeVersion === runtimeVersion
          ? precomputedCatalog.series[seriesId]
          : undefined;
      if (
        preEntry &&
        propsDef &&
        preEntry.catalog === catalogId &&
        preEntry.series === seriesId &&
        preEntry.reportId === propsReportId &&
        preEntry.sourceClosureHash === propsDef.sourceClosureHash &&
        preEntry.runtimeVersion === runtimeVersion &&
        preEntry.rows.length === sections.length
      ) {
        Object.assign(massBySectionId, preEntry.massBySectionId);
      } else if (propsEntry && propsDef) {
        const propsBatch = buildSectionBatchRequest(
          sections,
          propsDef,
          {},
          {},
          ['mass_per_metre'],
        );
        const massBatch = await executeBatchVerified(
          propsEntry,
          propsDef,
          propsBatch,
        );
        const colIdx = massBatch.columns.indexOf('mass_per_metre');
        if (colIdx >= 0) {
          for (let i = 0; i < sections.length; i += 1) {
            const val = massBatch.rows[i]?.[colIdx];
            if (typeof val === 'number' && Number.isFinite(val)) {
              massBySectionId[sections[i].id] = val;
            }
          }
        }
      }
    }
  }

  const payload: HostedSeriesTablePayload = {
    catalog: catalogId,
    series: seriesSummary,
    mode,
    basis,
    reportId,
    reportTitle: entry.title,
    sourceClosureHash: definition.sourceClosureHash,
    fixedParams,
    columns: batchResult.columns,
    rows: batchResult.rows,
    errors: batchResult.errors,
    summary: batchResult.summary,
    massBySectionId,
  };
  writeTableCache(tableCacheKey, payload);
  return { payload, cacheStatus: batchCacheStatus };
}
