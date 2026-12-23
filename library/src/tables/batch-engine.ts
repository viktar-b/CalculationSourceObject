import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
} from '@cs-object/core';
import { reportHashHref } from '@cs-object/react/workspace';
import {
  primarySectionDepthMm,
  projectPresetInputsForCalculation,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
} from '../catalog/api.ts';

export const MAX_HOSTED_BATCH_ROWS = 100;

export interface BatchRowErrorDto {
  readonly row: number;
  readonly error: string;
}

export interface BatchResponseDto {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (number | null)[] | null)[];
  readonly errors: readonly BatchRowErrorDto[];
  readonly summary: {
    readonly total: number;
    readonly succeeded: number;
    readonly failed: number;
    readonly verification: {
      readonly status: string;
    };
  };
}

export interface BatchProgress {
  readonly completedRows: number;
  readonly totalRows: number;
  readonly chunkIndex: number;
  readonly totalChunks: number;
}

export interface MergedBatchResult {
  readonly columns: readonly string[];
  readonly outputsByRow: readonly (
    | Readonly<Record<string, number>>
    | undefined
  )[];
  readonly errorsByRow: ReadonlyMap<number, string>;
  readonly succeeded: number;
  readonly failed: number;
  readonly verificationStatus: string;
}

export interface SeriesTableRow {
  readonly index: number;
  readonly entry: SectionCatalogEntryDto;
  readonly designation: string;
  readonly depthMm?: number;
  readonly massPerMetre?: number;
  readonly outputs: Readonly<Record<string, number>>;
  readonly error?: string;
}

export interface TableFilterState {
  readonly query: string;
  readonly maxDepthMm?: number;
  readonly maxMassKgM?: number;
  readonly passingOnly: boolean;
}

export interface TableSortState {
  readonly column: 'designation' | 'mass' | 'depth' | string;
  readonly direction: 'asc' | 'desc';
}

export interface SizingSummary {
  readonly lightest?: SeriesTableRow;
  readonly lowestUtilization?: SeriesTableRow;
  readonly passingCount: number;
  readonly failingCount: number;
  readonly errorCount: number;
  readonly totalCount: number;
}

export function chunkItems<T>(
  items: readonly T[],
  chunkSize = MAX_HOSTED_BATCH_ROWS,
): readonly (readonly T[])[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new Error('chunkSize must be a positive integer');
  }
  const chunks: (readonly T[])[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export function buildBatchCacheKey(
  seriesId: SectionSeriesId,
  reportId: string,
  fixedParams: Readonly<Record<string, number>>,
  outputs?: readonly string[],
): string {
  const sortedFixed = Object.keys(fixedParams)
    .sort()
    .map((key) => [key, fixedParams[key]]);
  const sortedOutputs = outputs ? [...outputs].sort() : [];
  return JSON.stringify([seriesId, reportId, sortedFixed, sortedOutputs]);
}

const definitionCache = new Map<string, Promise<CalculationDefinition>>();
const seriesBatchCache = new Map<string, MergedBatchResult>();
const seriesMassCache = new Map<SectionSeriesId, ReadonlyMap<string, number>>();

export function clearSeriesTablesCaches(): void {
  definitionCache.clear();
  seriesBatchCache.clear();
  seriesMassCache.clear();
}

export function getCachedBatchResult(
  cacheKey: string,
): MergedBatchResult | undefined {
  return seriesBatchCache.get(cacheKey);
}

export function setCachedBatchResult(
  cacheKey: string,
  result: MergedBatchResult,
): void {
  seriesBatchCache.set(cacheKey, result);
}

export function getCachedSeriesMass(
  seriesId: SectionSeriesId,
): ReadonlyMap<string, number> | undefined {
  return seriesMassCache.get(seriesId);
}

export function setCachedSeriesMass(
  seriesId: SectionSeriesId,
  massById: ReadonlyMap<string, number>,
): void {
  seriesMassCache.set(seriesId, massById);
}

export async function fetchReportDefinition(
  reportId: string,
  apiBaseUrl = '',
  fetchImpl: typeof fetch = fetch,
): Promise<CalculationDefinition> {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const key = `${base}::${reportId}`;
  const existing = definitionCache.get(key);
  if (existing) return existing;
  const promise = fetchImpl(
    `${base}/api/v1/reports/${encodeURIComponent(reportId)}/definition`,
  )
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(
          `Failed to load definition for ${reportId} (${response.status})`,
        );
      }
      return CalculationDefinitionSchema.parse(await response.json());
    })
    .catch((error: unknown) => {
      definitionCache.delete(key);
      throw error;
    });
  definitionCache.set(key, promise);
  return promise;
}

export function prepareBatchInputRows(
  entries: readonly SectionCatalogEntryDto[],
  reportId: string,
  declaredInputNames: ReadonlySet<string>,
): readonly Record<string, number>[] {
  return entries.map((entry) =>
    projectPresetInputsForCalculation(entry, reportId, declaredInputNames),
  );
}

export async function executeChunkedBatch(options: {
  readonly reportId: string;
  readonly rows: readonly Readonly<Record<string, number>>[];
  readonly fixed?: Readonly<Record<string, number>>;
  readonly outputs?: readonly string[];
  readonly chunkSize?: number;
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly onProgress?: (progress: BatchProgress) => void;
  readonly signal?: AbortSignal;
}): Promise<MergedBatchResult> {
  const {
    reportId,
    rows,
    fixed,
    outputs,
    chunkSize = MAX_HOSTED_BATCH_ROWS,
    apiBaseUrl = '',
    fetchImpl = fetch,
    onProgress,
    signal,
  } = options;

  if (rows.length === 0) {
    return {
      columns: outputs ? [...outputs] : [],
      outputsByRow: [],
      errorsByRow: new Map(),
      succeeded: 0,
      failed: 0,
      verificationStatus: 'passed',
    };
  }

  const base = apiBaseUrl.replace(/\/+$/, '');
  const endpoint = `${base}/api/v1/reports/${encodeURIComponent(reportId)}/calculate/batch`;
  const chunks = chunkItems(rows, chunkSize);
  const outputsByRow: (Readonly<Record<string, number>> | undefined)[] =
    new Array(rows.length);
  const errorsByRow = new Map<number, string>();
  let columns: readonly string[] = outputs ? [...outputs] : [];
  let succeeded = 0;
  let failed = 0;
  let verificationStatus = 'passed';
  let offset = 0;

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    if (signal?.aborted) {
      throw new DOMException('Batch calculation aborted', 'AbortError');
    }
    const chunk = chunks[chunkIndex];
    onProgress?.({
      completedRows: offset,
      totalRows: rows.length,
      chunkIndex,
      totalChunks: chunks.length,
    });

    const payload: Record<string, unknown> = {
      rows: chunk,
      onError: 'collect',
    };
    if (fixed && Object.keys(fixed).length > 0) {
      payload.fixed = fixed;
    }
    if (outputs && outputs.length > 0) {
      payload.outputs = outputs;
    }

    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      let detail = `Batch request failed (${response.status})`;
      try {
        const errBody = (await response.json()) as {
          error?: string;
          detail?: string;
        };
        if (typeof errBody.error === 'string' && errBody.error) {
          detail = errBody.error;
        } else if (typeof errBody.detail === 'string' && errBody.detail) {
          detail = errBody.detail;
        }
      } catch {
        // Keep status-based fallback message.
      }
      throw new Error(detail);
    }

    const body = (await response.json()) as BatchResponseDto;
    columns = body.columns;
    succeeded += body.summary.succeeded;
    failed += body.summary.failed;
    if (body.summary.verification.status !== 'passed') {
      verificationStatus = body.summary.verification.status;
    }

    for (const err of body.errors) {
      errorsByRow.set(offset + err.row, err.error);
    }

    for (let i = 0; i < chunk.length; i += 1) {
      const rowValues = body.rows[i];
      if (!rowValues) continue;
      const mapped: Record<string, number> = {};
      for (let colIdx = 0; colIdx < body.columns.length; colIdx += 1) {
        const val = rowValues[colIdx];
        if (typeof val === 'number' && Number.isFinite(val)) {
          mapped[body.columns[colIdx]] = val;
        }
      }
      outputsByRow[offset + i] = mapped;
    }

    offset += chunk.length;
    onProgress?.({
      completedRows: offset,
      totalRows: rows.length,
      chunkIndex: chunkIndex + 1,
      totalChunks: chunks.length,
    });
  }

  return {
    columns,
    outputsByRow,
    errorsByRow,
    succeeded,
    failed,
    verificationStatus,
  };
}

export function buildSeriesTableRows(
  entries: readonly SectionCatalogEntryDto[],
  batchResult: MergedBatchResult,
  massBySectionId?: ReadonlyMap<string, number>,
): readonly SeriesTableRow[] {
  return entries.map((entry, index) => {
    const outputs = batchResult.outputsByRow[index] ?? {};
    const error = batchResult.errorsByRow.get(index);
    const massPerMetre =
      outputs.mass_per_metre ?? massBySectionId?.get(entry.id);
    return {
      index,
      entry,
      designation: entry.designation,
      depthMm: primarySectionDepthMm(entry),
      massPerMetre,
      outputs,
      error,
    };
  });
}

export function selectLightestPassingSection(
  rows: readonly SeriesTableRow[],
  utilizationKey = 'governing_utilization',
): SizingSummary {
  let lightest: SeriesTableRow | undefined;
  let lowestUtilization: SeriesTableRow | undefined;
  let passingCount = 0;
  let failingCount = 0;
  let errorCount = 0;

  for (const row of rows) {
    const util = row.outputs[utilizationKey];
    if (row.error || util === undefined || !Number.isFinite(util)) {
      errorCount += 1;
      continue;
    }
    if (
      !lowestUtilization ||
      util <
        (lowestUtilization.outputs[utilizationKey] ?? Number.POSITIVE_INFINITY)
    ) {
      lowestUtilization = row;
    }
    if (util <= 1.0) {
      passingCount += 1;
      if (!lightest) {
        lightest = row;
      } else {
        const rowMass =
          row.massPerMetre ?? row.depthMm ?? Number.POSITIVE_INFINITY;
        const bestMass =
          lightest.massPerMetre ?? lightest.depthMm ?? Number.POSITIVE_INFINITY;
        if (
          rowMass < bestMass - 1e-9 ||
          (Math.abs(rowMass - bestMass) <= 1e-9 &&
            (row.depthMm ?? Number.POSITIVE_INFINITY) <
              (lightest.depthMm ?? Number.POSITIVE_INFINITY))
        ) {
          lightest = row;
        }
      }
    } else {
      failingCount += 1;
    }
  }

  return {
    lightest,
    lowestUtilization,
    passingCount,
    failingCount,
    errorCount,
    totalCount: rows.length,
  };
}

export function filterAndSortTableRows(
  rows: readonly SeriesTableRow[],
  filter: TableFilterState,
  sort: TableSortState,
  utilizationKey?: string,
): readonly SeriesTableRow[] {
  const tokens = filter.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  const filtered = rows.filter((row) => {
    if (tokens.length > 0) {
      const haystack = `${row.designation} ${row.entry.id}`.toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    if (
      filter.maxDepthMm !== undefined &&
      Number.isFinite(filter.maxDepthMm) &&
      row.depthMm !== undefined &&
      row.depthMm > filter.maxDepthMm
    ) {
      return false;
    }
    if (
      filter.maxMassKgM !== undefined &&
      Number.isFinite(filter.maxMassKgM) &&
      row.massPerMetre !== undefined &&
      row.massPerMetre > filter.maxMassKgM
    ) {
      return false;
    }
    if (filter.passingOnly && utilizationKey) {
      const util = row.outputs[utilizationKey];
      if (
        row.error ||
        util === undefined ||
        !Number.isFinite(util) ||
        util > 1.0
      ) {
        return false;
      }
    }
    return true;
  });

  const dir = sort.direction === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    if (sort.column === 'designation') {
      const cmp = a.designation.localeCompare(b.designation, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return cmp !== 0 ? cmp * dir : a.index - b.index;
    }
    const readNumeric = (row: SeriesTableRow): number | undefined => {
      if (sort.column === 'mass') return row.massPerMetre;
      if (sort.column === 'depth') return row.depthMm;
      return row.outputs[sort.column];
    };
    const va = readNumeric(a);
    const vb = readNumeric(b);
    const aValid = va !== undefined && Number.isFinite(va);
    const bValid = vb !== undefined && Number.isFinite(vb);
    if (!aValid && !bValid) return a.index - b.index;
    if (!aValid) return 1;
    if (!bValid) return -1;
    if (va !== vb) return (va - vb) * dir;
    return a.index - b.index;
  });
}

export function buildDrilldownHref(
  reportId: string,
  entry: SectionCatalogEntryDto,
  activeParams: Readonly<Record<string, number>>,
  declaredInputNames?: ReadonlySet<string>,
): string {
  const projected = projectPresetInputsForCalculation(
    entry,
    reportId,
    declaredInputNames,
  );
  const combined: Record<string, number> = { ...projected };
  for (const [key, value] of Object.entries(activeParams)) {
    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (!declaredInputNames || declaredInputNames.has(key))
    ) {
      combined[key] = value;
    }
  }
  return `/${reportHashHref(reportId, combined)}`;
}
