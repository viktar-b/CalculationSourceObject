import type { SectionSeriesId, SectionShape } from '../catalog/api.ts';
import {
  type DesignBasisId,
  isDesignBasisId,
  isTableModeId,
  resolveModeForReportId,
  SHAPE_MODE_REPORTS,
  TABLE_MODE_ORDER,
  type TableModeId,
} from '../tables/table-config.ts';

export const CANONICAL_SERIES_SHAPES: Readonly<
  Record<SectionSeriesId, SectionShape>
> = {
  ipe: 'hot_rolled_i',
  hea: 'hot_rolled_i',
  heb: 'hot_rolled_i',
  hem: 'hot_rolled_i',
  upe: 'pfc',
  ub: 'hot_rolled_i',
  uc: 'hot_rolled_i',
  ubp: 'hot_rolled_i',
  pfc: 'pfc',
  'tee-ub': 'tee_split_from_i',
  'tee-uc': 'tee_split_from_i',
  'chs-hf': 'chs',
  'chs-cf': 'chs',
  'shs-hf': 'shs',
  'shs-cf': 'shs',
  'rhs-hf': 'rhs',
  'rhs-cf': 'rhs',
  'ehs-hf': 'ehs',
  'equal-angle': 'equal_leg_angle',
  'unequal-angle': 'unequal_angle',
};

export const CANONICAL_SERIES_ORDER: readonly SectionSeriesId[] = [
  'ipe',
  'hea',
  'heb',
  'hem',
  'upe',
  'ub',
  'uc',
  'ubp',
  'pfc',
  'tee-ub',
  'tee-uc',
  'chs-hf',
  'chs-cf',
  'shs-hf',
  'shs-cf',
  'rhs-hf',
  'rhs-cf',
  'ehs-hf',
  'equal-angle',
  'unequal-angle',
];

export const DEFAULT_TABLE_SERIES: SectionSeriesId = 'ipe';
export const DEFAULT_TABLE_MODE: TableModeId = 'properties';

/** Supported non-CEN design bases eligible for Class 1 HTTP 302 fallback to CEN `?basis={cc}`. */
export const SUPPORTED_FALLBACK_BASES: ReadonlySet<DesignBasisId> = new Set([
  'uk',
  'de',
]);

export interface RouteReportEntry {
  readonly id: string;
  readonly source?: string;
}

export interface CanonicalReportRouteEntry {
  readonly id: string;
  readonly source: string;
  readonly canonicalPath: string;
  readonly changesPath: string;
}

export interface LibraryRouteIndex {
  readonly pathById: ReadonlyMap<string, string>;
  readonly idByPath: ReadonlyMap<string, string>;
  readonly changesPathById: ReadonlyMap<string, string>;
  readonly idByChangesPath: ReadonlyMap<string, string>;
  readonly entries: readonly CanonicalReportRouteEntry[];
  readonly errors: readonly string[];
}

export interface CanonicalTablePathEntry {
  readonly catalog: 'en';
  readonly series: SectionSeriesId;
  readonly mode: TableModeId;
  readonly path: string;
}

export type ResolvedLibraryRoute =
  | { readonly kind: 'home' }
  | { readonly kind: 'changes-index' }
  | { readonly kind: 'tables-index' }
  | {
      readonly kind: 'tables';
      readonly catalog: 'en';
      readonly series: SectionSeriesId;
      readonly mode: TableModeId;
    }
  | {
      readonly kind: 'calc';
      readonly reportId: string;
      readonly canonicalPath: string;
    }
  | {
      readonly kind: 'calc-changes';
      readonly reportId: string;
      readonly canonicalPath: string;
      readonly changesPath: string;
    }
  | {
      readonly kind: 'redirect';
      readonly status: 302 | 308;
      readonly location: string;
    }
  | { readonly kind: 'not-found' };

const STANDARDS_ASSEMBLY_SOURCE_RE =
  /^calculations\/standards\/([^/]+)\/([^/]+)\/([^/]+)\/assemblies\/([^/]+)\/([^/]+)\.cso\.py$/u;
const STANDARDS_CLAUSE_SOURCE_RE =
  /^calculations\/standards\/([^/]+)\/([^/]+)\/([^/]+)\/clauses\/(?:([^/]+)\/)?([^/]+)\.cso\.py$/u;
const CORE_SECTION_SOURCE_RE =
  /^calculations\/core\/geometry\/sections\/([^/]+)\/calculate\.cso\.py$/u;
const CORE_PRIMITIVE_SOURCE_RE =
  /^calculations\/core\/geometry\/primitives\/([^/]+)\.cso\.py$/u;

const STANDARDS_ASSEMBLY_PATH_RE =
  /^\/standards\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/u;
const TABLES_PATH_RE = /^\/tables\/([^/]+)\/([^/]+)\/([^/]+)$/u;
const LEGACY_CALC_CHANGES_RE = /^\/calc\/([^/]+)\/changes$/u;
const LEGACY_CALC_RE = /^\/calc\/([^/]+)$/u;

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function toKebabSlug(segment: string): string {
  return segment.replaceAll('_', '-').toLowerCase();
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const trimmed = withSlash.replace(/\/+$/u, '');
  return trimmed || '/';
}

function safeDecodeSegment(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function deriveCanonicalCalcPath(source: string): string | undefined {
  const normalized = source.replaceAll('\\', '/').trim();

  const assembly = STANDARDS_ASSEMBLY_SOURCE_RE.exec(normalized);
  if (assembly) {
    return `/standards/${toKebabSlug(assembly[1])}/${toKebabSlug(assembly[2])}/${toKebabSlug(assembly[3])}/${toKebabSlug(assembly[4])}/${toKebabSlug(assembly[5])}`;
  }

  const clause = STANDARDS_CLAUSE_SOURCE_RE.exec(normalized);
  if (clause) {
    return `/standards/${toKebabSlug(clause[1])}/${toKebabSlug(clause[2])}/${toKebabSlug(clause[3])}/clauses/${toKebabSlug(clause[5])}`;
  }

  const section = CORE_SECTION_SOURCE_RE.exec(normalized);
  if (section) {
    return `/geometry/sections/${toKebabSlug(section[1])}`;
  }

  const primitive = CORE_PRIMITIVE_SOURCE_RE.exec(normalized);
  if (primitive) {
    return `/geometry/primitives/${toKebabSlug(primitive[1])}`;
  }

  return undefined;
}

export function deriveCanonicalCalcChangesPath(
  source: string,
): string | undefined {
  const canonical = deriveCanonicalCalcPath(source);
  return canonical ? `${canonical}/changes` : undefined;
}

export function detectJurisdictionFromPath(pathname: string): DesignBasisId {
  const normalized = normalizePathname(pathname);
  const match = /^\/standards\/[^/]+\/[^/]+\/([^/]+)\//u.exec(normalized);
  const candidate = match?.[1]?.toLowerCase();
  if (candidate && isDesignBasisId(candidate)) {
    return candidate;
  }
  return 'cen';
}

export function detectJurisdictionFromReportId(
  reportId: string,
): DesignBasisId {
  const lower = reportId.toLowerCase();
  if (lower.startsWith('uk-')) return 'uk';
  if (lower.startsWith('de-')) return 'de';
  return 'cen';
}

export function buildLibraryRouteIndex(
  reports: readonly RouteReportEntry[],
): LibraryRouteIndex {
  const pathById = new Map<string, string>();
  const idByPath = new Map<string, string>();
  const changesPathById = new Map<string, string>();
  const idByChangesPath = new Map<string, string>();
  const entries: CanonicalReportRouteEntry[] = [];
  const errors: string[] = [];

  for (const report of reports) {
    if (pathById.has(report.id)) {
      errors.push(`Duplicate report id "${report.id}" in route index`);
      continue;
    }
    if (!report.source) {
      errors.push(
        `Report "${report.id}" is missing source path required to derive canonical URL`,
      );
      continue;
    }
    const canonicalPath = deriveCanonicalCalcPath(report.source);
    if (!canonicalPath) {
      errors.push(
        `Report "${report.id}" source "${report.source}" does not match any Option 2 canonical path pattern`,
      );
      continue;
    }
    const existingId = idByPath.get(canonicalPath);
    if (existingId) {
      errors.push(
        `Canonical path collision on "${canonicalPath}" between "${existingId}" and "${report.id}"`,
      );
      continue;
    }
    const changesPath = `${canonicalPath}/changes`;
    pathById.set(report.id, canonicalPath);
    idByPath.set(canonicalPath, report.id);
    changesPathById.set(report.id, changesPath);
    idByChangesPath.set(changesPath, report.id);
    entries.push({
      id: report.id,
      source: report.source,
      canonicalPath,
      changesPath,
    });
  }

  return {
    pathById,
    idByPath,
    changesPathById,
    idByChangesPath,
    entries,
    errors,
  };
}

export function buildLibraryRouteIndexFromCanonical(
  items: readonly {
    readonly id: string;
    readonly canonicalPath: string;
    readonly source?: string;
  }[],
): LibraryRouteIndex {
  const pathById = new Map<string, string>();
  const idByPath = new Map<string, string>();
  const changesPathById = new Map<string, string>();
  const idByChangesPath = new Map<string, string>();
  const entries: CanonicalReportRouteEntry[] = [];
  const errors: string[] = [];

  for (const item of items) {
    const canonicalPath = normalizePathname(item.canonicalPath);
    if (pathById.has(item.id)) {
      errors.push(`Duplicate report id "${item.id}" in canonical route index`);
      continue;
    }
    const existingId = idByPath.get(canonicalPath);
    if (existingId) {
      errors.push(
        `Canonical path collision on "${canonicalPath}" between "${existingId}" and "${item.id}"`,
      );
      continue;
    }
    const changesPath = `${canonicalPath}/changes`;
    pathById.set(item.id, canonicalPath);
    idByPath.set(canonicalPath, item.id);
    changesPathById.set(item.id, changesPath);
    idByChangesPath.set(changesPath, item.id);
    entries.push({
      id: item.id,
      source: item.source ?? '',
      canonicalPath,
      changesPath,
    });
  }

  return {
    pathById,
    idByPath,
    changesPathById,
    idByChangesPath,
    entries,
    errors,
  };
}

export function assertLibraryRouteIndexComplete(
  reports: readonly RouteReportEntry[],
): LibraryRouteIndex {
  const index = buildLibraryRouteIndex(reports);
  if (
    index.errors.length > 0 ||
    index.pathById.size !== reports.length ||
    index.idByPath.size !== reports.length
  ) {
    throw new Error(
      `Canonical route index validation failed (${index.idByPath.size}/${reports.length} mapped):\n${index.errors.map((err) => `  - ${err}`).join('\n')}`,
    );
  }
  return index;
}

export function isCanonicalSeriesId(value: string): value is SectionSeriesId {
  return Object.hasOwn(CANONICAL_SERIES_SHAPES, value);
}

export function getSeriesShape(seriesId: SectionSeriesId): SectionShape {
  return CANONICAL_SERIES_SHAPES[seriesId];
}

export function isValidTableRoute(
  catalog: string,
  series: string,
  mode: string,
): boolean {
  if (catalog !== 'en') return false;
  if (!isCanonicalSeriesId(series)) return false;
  if (!isTableModeId(mode)) return false;
  const shape = CANONICAL_SERIES_SHAPES[series];
  return Boolean(SHAPE_MODE_REPORTS[shape][mode]);
}

export function listAllValidTablePaths(): readonly CanonicalTablePathEntry[] {
  const paths: CanonicalTablePathEntry[] = [];
  for (const series of CANONICAL_SERIES_ORDER) {
    const shape = CANONICAL_SERIES_SHAPES[series];
    const modeMap = SHAPE_MODE_REPORTS[shape];
    for (const mode of TABLE_MODE_ORDER) {
      if (modeMap[mode]) {
        paths.push({
          catalog: 'en',
          series,
          mode,
          path: `/tables/en/${series}/${mode}`,
        });
      }
    }
  }
  return paths;
}

export function buildCanonicalTablePath(
  series: SectionSeriesId,
  mode: TableModeId,
): string {
  return `/tables/en/${series}/${mode}`;
}

export function buildCanonicalTableHref(
  series: SectionSeriesId,
  mode: TableModeId,
  basis?: DesignBasisId,
  extraQuery?: Readonly<Record<string, string>>,
): string {
  const path = buildCanonicalTablePath(series, mode);
  const params = new URLSearchParams();
  if (basis) {
    params.set('basis', basis);
  }
  if (extraQuery) {
    for (const key of Object.keys(extraQuery).sort()) {
      if (UNSAFE_KEYS.has(key) || key === 'basis') continue;
      const value = extraQuery[key];
      if (typeof value === 'string') {
        params.set(key, value);
      }
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function parseTablePathname(pathname: string):
  | {
      readonly catalog: 'en';
      readonly series: SectionSeriesId;
      readonly mode: TableModeId;
    }
  | undefined {
  const normalized = normalizePathname(pathname);
  const match = TABLES_PATH_RE.exec(normalized);
  if (!match) return undefined;
  const catalog = safeDecodeSegment(match[1])?.toLowerCase();
  const series = safeDecodeSegment(match[2])?.toLowerCase();
  const mode = safeDecodeSegment(match[3])?.toLowerCase();
  if (!catalog || !series || !mode) return undefined;
  if (!isValidTableRoute(catalog, series, mode)) return undefined;
  return {
    catalog: 'en',
    series: series as SectionSeriesId,
    mode: mode as TableModeId,
  };
}

export function resolveSeriesAlias(
  rawSeries?: string,
): SectionSeriesId | undefined {
  if (!rawSeries) return undefined;
  const normalized = rawSeries.trim().toLowerCase();
  if (!normalized) return undefined;
  if (isCanonicalSeriesId(normalized)) return normalized;
  const hfCandidate = `${normalized}-hf`;
  if (isCanonicalSeriesId(hfCandidate)) return hfCandidate;
  for (const seriesId of CANONICAL_SERIES_ORDER) {
    if (CANONICAL_SERIES_SHAPES[seriesId] === normalized) {
      return seriesId;
    }
  }
  return undefined;
}

export function resolveLegacyTablesTarget(search: string): {
  readonly series: SectionSeriesId;
  readonly mode: TableModeId;
  readonly basis?: DesignBasisId;
  readonly extraQuery: Record<string, string>;
} {
  const params = new URLSearchParams(search.replace(/^\?/u, ''));
  const rawSeries = params.get('series')?.trim().toLowerCase() || undefined;
  const rawMode = params.get('mode')?.trim().toLowerCase() || undefined;
  const rawReport = params.get('report')?.trim() || undefined;
  const rawBasis = params.get('basis')?.trim().toLowerCase() || undefined;

  const series = resolveSeriesAlias(rawSeries) ?? DEFAULT_TABLE_SERIES;
  const shape = CANONICAL_SERIES_SHAPES[series];

  let mode: TableModeId;
  if (rawMode && isTableModeId(rawMode) && SHAPE_MODE_REPORTS[shape][rawMode]) {
    mode = rawMode;
  } else if (rawReport) {
    mode = resolveModeForReportId(shape, rawReport);
  } else {
    mode = DEFAULT_TABLE_MODE;
  }

  const basis: DesignBasisId | undefined =
    rawBasis && isDesignBasisId(rawBasis)
      ? rawBasis
      : rawReport?.startsWith('uk-')
        ? 'uk'
        : rawReport?.startsWith('de-')
          ? 'de'
          : undefined;

  const extraQuery: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    if (
      UNSAFE_KEYS.has(key) ||
      key === 'series' ||
      key === 'mode' ||
      key === 'report' ||
      key === 'basis' ||
      key === '__path'
    ) {
      continue;
    }
    extraQuery[key] = value;
  }

  return { series, mode, basis, extraQuery };
}

export function stripSyntheticQueryParams(
  searchParams: URLSearchParams,
): URLSearchParams {
  const next = new URLSearchParams();
  for (const [key, value] of searchParams.entries()) {
    if (key === '__path') continue;
    next.append(key, value);
  }
  return next;
}

export function resolveLibraryRoute(
  rawPathname: string,
  searchParams: URLSearchParams,
  index: LibraryRouteIndex,
): ResolvedLibraryRoute {
  const pathname = normalizePathname(rawPathname);
  const forwardedParams = stripSyntheticQueryParams(searchParams);

  if (pathname === '/') {
    return { kind: 'home' };
  }

  if (pathname === '/changes') {
    return { kind: 'changes-index' };
  }

  if (pathname === '/tables') {
    return { kind: 'tables-index' };
  }

  if (pathname.startsWith('/tables/')) {
    const parsedTable = parseTablePathname(pathname);
    if (parsedTable) {
      return { kind: 'tables', ...parsedTable };
    }
    return { kind: 'not-found' };
  }

  const directReportId = index.idByPath.get(pathname);
  if (directReportId) {
    return {
      kind: 'calc',
      reportId: directReportId,
      canonicalPath: pathname,
    };
  }

  const directChangesId = index.idByChangesPath.get(pathname);
  if (directChangesId) {
    const canonicalPath = index.pathById.get(directChangesId);
    if (canonicalPath) {
      return {
        kind: 'calc-changes',
        reportId: directChangesId,
        canonicalPath,
        changesPath: pathname,
      };
    }
  }

  const legacyChanges = LEGACY_CALC_CHANGES_RE.exec(pathname);
  if (legacyChanges?.[1]) {
    const id = safeDecodeSegment(legacyChanges[1]);
    const target = id ? index.changesPathById.get(id) : undefined;
    if (!target) return { kind: 'not-found' };
    const qs = forwardedParams.toString();
    return {
      kind: 'redirect',
      status: 308,
      location: qs ? `${target}?${qs}` : target,
    };
  }

  const legacyCalc = LEGACY_CALC_RE.exec(pathname);
  if (legacyCalc?.[1]) {
    const id = safeDecodeSegment(legacyCalc[1]);
    const target = id ? index.pathById.get(id) : undefined;
    if (!target) return { kind: 'not-found' };
    const qs = forwardedParams.toString();
    return {
      kind: 'redirect',
      status: 308,
      location: qs ? `${target}?${qs}` : target,
    };
  }

  // Class 1 jurisdiction fallback: /standards/{std}/{ed}/{cc}/{profile}/{calc}
  // where {cc} is a supported non-CEN design basis (uk, de) with no Class 3
  // overlay, while /standards/{std}/{ed}/cen/{profile}/{calc} exists.
  const stdMatch = STANDARDS_ASSEMBLY_PATH_RE.exec(pathname);
  if (stdMatch) {
    const std = safeDecodeSegment(stdMatch[1])?.toLowerCase();
    const edition = safeDecodeSegment(stdMatch[2])?.toLowerCase();
    const cc = safeDecodeSegment(stdMatch[3])?.toLowerCase();
    const profile = safeDecodeSegment(stdMatch[4])?.toLowerCase();
    const calc = safeDecodeSegment(stdMatch[5])?.toLowerCase();
    if (
      std &&
      edition &&
      cc &&
      profile &&
      calc &&
      profile !== 'clauses' &&
      isDesignBasisId(cc) &&
      SUPPORTED_FALLBACK_BASES.has(cc)
    ) {
      const normalizedCandidate = `/standards/${std}/${edition}/${cc}/${profile}/${calc}`;
      if (
        pathname !== normalizedCandidate ||
        index.idByPath.has(normalizedCandidate)
      ) {
        return { kind: 'not-found' };
      }
      const cenPath = `/standards/${std}/${edition}/cen/${profile}/${calc}`;
      if (index.idByPath.has(cenPath)) {
        const nextParams = new URLSearchParams(forwardedParams);
        nextParams.set('basis', cc);
        return {
          kind: 'redirect',
          status: 302,
          location: `${cenPath}?${nextParams.toString()}`,
        };
      }
    }
  }

  return { kind: 'not-found' };
}

/**
 * Client-side legacy URL upgrader (mount & popstate/hashchange `replaceState`):
 * - Root-only `/#<validReportId>` and `/#<validReportId>?k=v` -> `<canonicalCalcPath>`
 *   ONLY when `pathname === '/'` and the hash prefix matches an exact valid `report.id`
 *   in the 174-report map. NEVER hijacks `#organization`, `#website`, `#app`, `#api`,
 *   unknown hashes, `/docs#rate-limits`, or in-sheet `#cso-key-results` / `#section` anchors.
 * - Legacy `/calc/{validId}` and `/calc/{validId}/changes` -> canonical path (defense in depth).
 * - Legacy `/tables` and `/tables?series=&mode=&report=&basis=` -> `/tables/en/{series}/{mode}[?basis=...]`.
 */
export function upgradeLegacyClientUrl(
  url: {
    readonly pathname: string;
    readonly search: string;
    readonly hash: string;
  },
  index: LibraryRouteIndex,
): string | undefined {
  const pathname = normalizePathname(url.pathname);

  if (pathname === '/' && url.hash.length > 1) {
    const withoutHash = url.hash.slice(1);
    const qIndex = withoutHash.indexOf('?');
    const rawId = qIndex === -1 ? withoutHash : withoutHash.slice(0, qIndex);
    const rawHashQuery = qIndex === -1 ? '' : withoutHash.slice(qIndex + 1);
    const decodedId = safeDecodeSegment(rawId);
    const canonicalPath = decodedId ? index.pathById.get(decodedId) : undefined;
    if (canonicalPath) {
      const merged = new URLSearchParams(url.search.replace(/^\?/u, ''));
      if (rawHashQuery) {
        for (const [key, value] of new URLSearchParams(
          rawHashQuery,
        ).entries()) {
          merged.set(key, value);
        }
      }
      const qs = merged.toString();
      return qs ? `${canonicalPath}?${qs}` : canonicalPath;
    }
    return undefined;
  }

  if (pathname === '/tables') {
    const target = resolveLegacyTablesTarget(url.search);
    return buildCanonicalTableHref(
      target.series,
      target.mode,
      target.basis,
      target.extraQuery,
    );
  }

  const legacyChanges = LEGACY_CALC_CHANGES_RE.exec(pathname);
  if (legacyChanges?.[1]) {
    const id = safeDecodeSegment(legacyChanges[1]);
    const target = id ? index.changesPathById.get(id) : undefined;
    if (target) {
      const search = url.search.replace(/^\?/u, '');
      return search ? `${target}?${search}` : target;
    }
  }

  const legacyCalc = LEGACY_CALC_RE.exec(pathname);
  if (legacyCalc?.[1]) {
    const id = safeDecodeSegment(legacyCalc[1]);
    const target = id ? index.pathById.get(id) : undefined;
    if (target) {
      const search = url.search.replace(/^\?/u, '');
      const hash = url.hash.length > 1 ? url.hash : '';
      return `${target}${search ? `?${search}` : ''}${hash}`;
    }
  }

  return undefined;
}
