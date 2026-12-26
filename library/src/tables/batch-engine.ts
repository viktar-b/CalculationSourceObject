import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
} from '@cs-object/core';
import {
  diffInputValuesFromDefaults,
  reportHashHref,
} from '@cs-object/react/workspace';
import {
  primarySectionDepthMm,
  projectPresetInputsForCalculation,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
} from '../catalog/api.ts';
import { LIBRARY_ROUTE_INDEX } from '../lib/browser-route-index.ts';
import { detectJurisdictionFromPath } from '../lib/routes.ts';
import {
  type DesignBasisId,
  TABLE_MODES,
  type TableModeId,
} from './table-config.ts';

export const MAX_HOSTED_BATCH_ROWS = 100;

const RESERVED_DRILLDOWN_URL_KEYS = new Set([
  'report',
  'inputs',
  'basis',
  '__proto__',
  'constructor',
  'prototype',
]);

export interface BatchRowErrorDto {
  readonly row: number;
  readonly message?: string;
  readonly error?: string;
  readonly stage?: string;
  readonly code?: string;
}

export type BatchErrorItem = BatchRowErrorDto;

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

export type RowSizingStatus = 'pass' | 'fail' | 'not-applicable';

export interface RowSizingEvaluation {
  readonly status: RowSizingStatus;
  readonly governingUtilization?: number;
  readonly reason?: string;
}

export interface SizingEvaluationContext {
  readonly mode?: TableModeId;
  readonly reportId?: string;
  readonly utilizationKey?: string;
  readonly utilizationKeys?: readonly string[];
}

export interface SizingSummary {
  readonly lightest?: SeriesTableRow;
  readonly lightestUtilization?: number;
  readonly lowestUtilization?: SeriesTableRow;
  readonly lowestUtilizationValue?: number;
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
  basis: DesignBasisId = 'cen',
): string {
  const sortedFixed = Object.keys(fixedParams)
    .sort()
    .map((key) => [key, fixedParams[key]]);
  const sortedOutputs = outputs ? [...outputs].sort() : [];
  return JSON.stringify([
    seriesId,
    basis,
    reportId,
    sortedFixed,
    sortedOutputs,
  ]);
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
  declaredInputNames: ReadonlySet<string>,
): readonly Record<string, number>[] {
  return entries.map((entry) =>
    projectPresetInputsForCalculation(entry, declaredInputNames),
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
          message?: string;
          detail?: string;
        };
        if (typeof errBody.error === 'string' && errBody.error) {
          detail = errBody.error;
        } else if (typeof errBody.message === 'string' && errBody.message) {
          detail = errBody.message;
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
      const detail =
        (typeof err.message === 'string' && err.message.trim()) ||
        (typeof err.error === 'string' && err.error.trim()) ||
        'Row calculation failed';
      errorsByRow.set(offset + err.row, detail);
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

function inferSizingMode(
  context: SizingEvaluationContext,
): TableModeId | undefined {
  if (context.mode) return context.mode;
  if (!context.reportId) return undefined;
  if (context.reportId.endsWith('-beam-column-check')) {
    return 'beam-column-check';
  }
  if (context.reportId.endsWith('-beam-check')) {
    return 'beam-check';
  }
  return undefined;
}

export function evaluateSizingRow(
  row: SeriesTableRow,
  context: SizingEvaluationContext | string = 'governing_utilization',
): RowSizingEvaluation {
  if (row.error) {
    return { status: 'not-applicable', reason: row.error };
  }

  const ctx: SizingEvaluationContext =
    typeof context === 'string' ? { utilizationKey: context } : context;
  const mode = inferSizingMode(ctx);
  const modeMeta = mode ? TABLE_MODES[mode] : undefined;

  const utilizationKeys: readonly string[] =
    ctx.utilizationKeys && ctx.utilizationKeys.length > 0
      ? ctx.utilizationKeys
      : modeMeta?.utilizationKeys && modeMeta.utilizationKeys.length > 0
        ? modeMeta.utilizationKeys
        : ctx.utilizationKey
          ? [ctx.utilizationKey]
          : modeMeta?.utilizationKey
            ? [modeMeta.utilizationKey]
            : ['governing_utilization'];

  let governingUtilization: number | undefined;
  let missingUtilKey: string | undefined;
  for (const key of utilizationKeys) {
    const val = row.outputs[key];
    if (val === undefined || !Number.isFinite(val)) {
      missingUtilKey = key;
      break;
    }
    governingUtilization =
      governingUtilization === undefined
        ? val
        : Math.max(governingUtilization, val);
  }

  const webSlenderness = row.outputs.web_slenderness_ratio;
  const shearBucklingLimit = row.outputs.shear_buckling_slenderness_limit;
  const hasWebSlenderness =
    webSlenderness !== undefined && Number.isFinite(webSlenderness);
  const hasShearBucklingLimit =
    shearBucklingLimit !== undefined && Number.isFinite(shearBucklingLimit);

  if (mode === 'beam-column-check') {
    const shearUtil = row.outputs.shear_utilization;
    if (shearUtil === undefined || !Number.isFinite(shearUtil)) {
      return {
        status: 'not-applicable',
        reason:
          'Missing shear utilization output required to verify low-shear interaction applicability (V_Ed <= 0.5 V_pl,Rd)',
      };
    }
    if (shearUtil > 0.5) {
      return {
        status: 'not-applicable',
        governingUtilization,
        reason: `High shear (V_Ed/V_pl,Rd = ${shearUtil.toFixed(2)} > 0.50): low-shear interaction not applicable (EN 1993-1-1 Cl. 6.2.8)`,
      };
    }
    const sectionClass = row.outputs.section_class;
    if (
      sectionClass !== undefined &&
      Number.isFinite(sectionClass) &&
      sectionClass > 3
    ) {
      return {
        status: 'not-applicable',
        governingUtilization,
        reason:
          'Class 4 cross-section outside Cl. 6.2.9 / Cl. 6.3.3 beam-column interaction scope',
      };
    }
    if (
      hasWebSlenderness &&
      hasShearBucklingLimit &&
      webSlenderness > shearBucklingLimit
    ) {
      return {
        status: 'not-applicable',
        governingUtilization,
        reason: `Web slenderness exceeds shear-buckling exemption (h_w/t_w = ${webSlenderness.toFixed(1)} > ${shearBucklingLimit.toFixed(1)}): EN 1993-1-5 Cl. 5 verification required`,
      };
    }
  } else if (mode === 'beam-check') {
    const isChs =
      ctx.reportId === 'en1993-chs-beam-check' || row.entry.shape === 'chs';
    if (isChs) {
      const sectionClass = row.outputs.section_class;
      if (sectionClass === undefined || !Number.isFinite(sectionClass)) {
        return {
          status: 'not-applicable',
          reason:
            'Missing section class output required to verify CHS shell shear exemption',
        };
      }
      if (sectionClass > 3) {
        return {
          status: 'not-applicable',
          governingUtilization,
          reason:
            'Class 4 CHS (d_out/t > 90ε²): EN 1993-1-6 shell shear buckling verification required',
        };
      }
    } else {
      if (!hasWebSlenderness || !hasShearBucklingLimit) {
        return {
          status: 'not-applicable',
          reason:
            'Missing web slenderness outputs required to verify shear-buckling exemption (h_w/t_w <= 72ε/η)',
        };
      }
      if (webSlenderness > shearBucklingLimit) {
        return {
          status: 'not-applicable',
          governingUtilization,
          reason: `Web slenderness exceeds shear-buckling exemption (h_w/t_w = ${webSlenderness.toFixed(1)} > ${shearBucklingLimit.toFixed(1)}): EN 1993-1-5 Cl. 5 verification required`,
        };
      }
    }
  } else if (
    hasWebSlenderness &&
    hasShearBucklingLimit &&
    webSlenderness > shearBucklingLimit
  ) {
    return {
      status: 'not-applicable',
      governingUtilization,
      reason: `Web slenderness exceeds shear-buckling exemption (h_w/t_w = ${webSlenderness.toFixed(1)} > ${shearBucklingLimit.toFixed(1)}): EN 1993-1-5 Cl. 5 verification required`,
    };
  }

  if (missingUtilKey !== undefined || governingUtilization === undefined) {
    return {
      status: 'not-applicable',
      reason: `Missing required utilization output (${missingUtilKey ?? utilizationKeys[0]})`,
    };
  }

  return {
    status: governingUtilization <= 1.0 ? 'pass' : 'fail',
    governingUtilization,
  };
}

export function selectLightestPassingSection(
  rows: readonly SeriesTableRow[],
  context: SizingEvaluationContext | string = 'governing_utilization',
): SizingSummary {
  let lightest: SeriesTableRow | undefined;
  let lightestUtilization: number | undefined;
  let lowestUtilization: SeriesTableRow | undefined;
  let lowestUtilizationValue: number | undefined;
  let passingCount = 0;
  let failingCount = 0;
  let errorCount = 0;

  for (const row of rows) {
    const evaluation = evaluateSizingRow(row, context);
    const util = evaluation.governingUtilization;
    if (
      evaluation.status === 'not-applicable' ||
      util === undefined ||
      !Number.isFinite(util)
    ) {
      errorCount += 1;
      continue;
    }
    if (lowestUtilizationValue === undefined || util < lowestUtilizationValue) {
      lowestUtilization = row;
      lowestUtilizationValue = util;
    }
    if (evaluation.status === 'pass') {
      passingCount += 1;
      if (!lightest) {
        lightest = row;
        lightestUtilization = util;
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
          lightestUtilization = util;
        }
      }
    } else {
      failingCount += 1;
    }
  }

  return {
    lightest,
    lightestUtilization,
    lowestUtilization,
    lowestUtilizationValue,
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
  sizingContext?: SizingEvaluationContext | string,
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
    if (filter.passingOnly && sizingContext) {
      if (evaluateSizingRow(row, sizingContext).status !== 'pass') {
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

function assignNumericUrlParams(
  target: Record<string, number>,
  params: URLSearchParams,
): void {
  const rawJsonInputs = params.get('inputs');
  if (rawJsonInputs) {
    try {
      const parsed: unknown = JSON.parse(rawJsonInputs);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        for (const [key, value] of Object.entries(parsed)) {
          if (
            !RESERVED_DRILLDOWN_URL_KEYS.has(key) &&
            typeof value === 'number' &&
            Number.isFinite(value)
          ) {
            target[key] = value;
          }
        }
      }
    } catch {
      // Ignore malformed JSON inputs parameter.
    }
  }
  for (const [key, rawValue] of params.entries()) {
    if (RESERVED_DRILLDOWN_URL_KEYS.has(key)) continue;
    const trimmed = rawValue.trim();
    if (!trimmed) continue;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      target[key] = numeric;
    }
  }
}

export function readInputOverridesFromLocation(
  search: string,
  hash = '',
): Record<string, number> {
  const overrides: Record<string, number> = {};
  const trimmedSearch = search.replace(/^\?/, '').trim();
  if (trimmedSearch) {
    assignNumericUrlParams(overrides, new URLSearchParams(trimmedSearch));
  }
  const withoutHash = hash.replace(/^#/, '');
  const hashQueryIndex = withoutHash.indexOf('?');
  if (hashQueryIndex !== -1) {
    const hashQuery = withoutHash.slice(hashQueryIndex + 1).trim();
    if (hashQuery) {
      assignNumericUrlParams(overrides, new URLSearchParams(hashQuery));
    }
  }
  return overrides;
}

export interface BuildDrilldownHrefOptions {
  readonly basis?: DesignBasisId;
  readonly definitionInputs?: CalculationDefinition['inputs'];
  readonly canonicalPath?: string;
}

function formatNumericForDiff(
  value: number,
  numericType: 'int' | 'float',
): string {
  if (Object.is(value, -0)) return numericType === 'int' ? '0' : '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return value.toExponential();
  }
  const text = String(value);
  return numericType === 'float' && !/[.eE]/u.test(text) ? `${text}.0` : text;
}

export function buildReportDrilldownHref(
  reportId: string,
  inputs?: Readonly<Record<string, number>>,
  options?: BuildDrilldownHrefOptions,
): string {
  const canonicalPath =
    options?.canonicalPath ?? LIBRARY_ROUTE_INDEX.pathById.get(reportId);
  const base = canonicalPath ?? `/${reportHashHref(reportId)}`;
  const params = new URLSearchParams();

  if (options?.basis && canonicalPath) {
    const pathBasis = detectJurisdictionFromPath(canonicalPath);
    if (options.basis !== pathBasis) {
      params.set('basis', options.basis);
    }
  }

  if (inputs) {
    if (options?.definitionInputs) {
      const stringValues: Record<string, string> = {};
      for (const field of options.definitionInputs) {
        if (!Object.hasOwn(inputs, field.name)) continue;
        const value = inputs[field.name];
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        stringValues[field.name] = formatNumericForDiff(
          value,
          field.numericType,
        );
      }
      const diff = diffInputValuesFromDefaults(
        options.definitionInputs,
        stringValues,
      );
      for (const key of Object.keys(diff).sort()) {
        params.set(key, diff[key]);
      }
    } else {
      for (const key of Object.keys(inputs).sort()) {
        const value = inputs[key];
        if (
          RESERVED_DRILLDOWN_URL_KEYS.has(key) ||
          typeof value !== 'number' ||
          !Number.isFinite(value)
        ) {
          continue;
        }
        params.set(key, Object.is(value, -0) ? '-0.0' : String(value));
      }
    }
  }

  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function buildDrilldownHref(
  reportId: string,
  entry: Pick<SectionCatalogEntryDto, 'inputs'>,
  activeParams: Readonly<Record<string, number>>,
  declaredInputNames?: ReadonlySet<string>,
  options?: BuildDrilldownHrefOptions,
): string {
  const projected = projectPresetInputsForCalculation(
    entry,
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
  return buildReportDrilldownHref(reportId, combined, options);
}
