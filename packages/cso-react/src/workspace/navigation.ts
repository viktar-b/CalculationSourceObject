export interface WorkspaceReportItem {
  readonly id: string;
  readonly title: string;
  readonly source?: string;
  readonly group?: string;
  readonly description?: string;
  readonly standards?: readonly string[];
  readonly tags?: readonly string[];
  readonly kind?: 'report' | 'shared';
}

export type WorkspaceNavigationMode = 'auto' | 'dropdown' | 'sidebar';
export type ResolvedNavigationMode = 'dropdown' | 'sidebar';
export type ReportKindFilter = 'all' | 'report' | 'shared';
export type WorkspaceCatalogLayer = 'primary' | 'reference';
export type WorkspaceCatalogView = 'sections' | 'topics' | 'clauses';

export interface ReportGroup<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  /** Stable key used for accordion state grouping. */
  readonly value: string;
  /** Human-readable group heading. */
  readonly label: string;
  /** Reports belonging to this group in catalog order. */
  readonly items: readonly Report[];
}

export interface WorkspaceCatalogDiscipline {
  /** Stable identifier (e.g. "steel", "concrete", "geometry"). */
  readonly id: string;
  /** Full human-readable discipline heading (e.g. "Steel"). */
  readonly label: string;
  /** Compact micro-label rendered under the rail code (e.g. "Steel", "Conc"). */
  readonly shortLabel: string;
  /** Short 2-3 character badge displayed in the discipline rail (e.g. "EC3", "2D"). */
  readonly railCode: string;
  /** Optional standard or domain subtitle displayed beside the heading (e.g. "EN 1993"). */
  readonly code?: string;
  /** Pin this discipline to the floor of the rail beneath a hairline divider. */
  readonly pinnedBottom?: boolean;
}

export interface WorkspaceCatalogItem<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly report: Report;
  readonly disciplineId: string;
  readonly layer: WorkspaceCatalogLayer;
  readonly sectionKey: string;
  readonly sectionLabel: string;
  readonly sectionOrder?: number;
  readonly sectionIcon?: string;
  readonly topicKey?: string;
  readonly topicLabel?: string;
  readonly topicOrder?: number;
  /** Clean de-noised label displayed inside its section or clause group. */
  readonly shortLabel?: string;
  /** Clean de-noised label displayed inside the Topics view. */
  readonly topicItemLabel?: string;
  /** Quiet right-aligned mono code (e.g. clause part "1-1", "1-8", "NA"). */
  readonly badge?: string;
  readonly order?: number;
}

export interface WorkspaceCatalogViewLabels {
  readonly sections?: string;
  readonly topics?: string;
  readonly clauses?: string;
}

export interface WorkspaceCatalogGroup<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly value: string;
  readonly label: string;
  readonly icon?: string;
  readonly order: number;
  readonly items: readonly WorkspaceCatalogItem<Report>[];
}

export interface OrganizedWorkspaceDiscipline<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly discipline: WorkspaceCatalogDiscipline;
  readonly totalCount: number;
  readonly primaryCount: number;
  readonly referenceCount: number;
  readonly hasSections: boolean;
  readonly hasTopics: boolean;
  readonly hasClauses: boolean;
  readonly sections: readonly WorkspaceCatalogGroup<Report>[];
  readonly topics: readonly WorkspaceCatalogGroup<Report>[];
  readonly clauses: readonly WorkspaceCatalogGroup<Report>[];
}

export interface OrganizedWorkspaceCatalog<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly disciplines: readonly OrganizedWorkspaceDiscipline<Report>[];
  readonly entries: readonly WorkspaceCatalogItem<Report>[];
  readonly byReportId: ReadonlyMap<string, WorkspaceCatalogItem<Report>>;
  readonly byDisciplineId: ReadonlyMap<
    string,
    OrganizedWorkspaceDiscipline<Report>
  >;
}

export const SIDEBAR_REPORT_THRESHOLD = 5;
export const DEFAULT_GROUP_ID = 'Calculations';

export function resolveNavigationMode(
  reports: readonly WorkspaceReportItem[],
  navigation: WorkspaceNavigationMode = 'auto',
): ResolvedNavigationMode {
  if (navigation === 'dropdown' || navigation === 'sidebar') {
    return navigation;
  }
  if (
    reports.length > SIDEBAR_REPORT_THRESHOLD ||
    reports.some((report) => Boolean(report.group))
  ) {
    return 'sidebar';
  }
  return 'dropdown';
}

export function effectiveReportKind(
  report: Pick<WorkspaceReportItem, 'kind'>,
): 'report' | 'shared' {
  return report.kind === 'shared' ? 'shared' : 'report';
}

export function hasMixedReportKinds(
  reports: readonly WorkspaceReportItem[],
): boolean {
  let hasReport = false;
  let hasShared = false;
  for (const report of reports) {
    if (effectiveReportKind(report) === 'shared') {
      hasShared = true;
    } else {
      hasReport = true;
    }
    if (hasReport && hasShared) return true;
  }
  return false;
}

export function formatGroupLabel(group: string): string {
  const trimmed = group.trim();
  if (!trimmed) return DEFAULT_GROUP_ID;
  if (/[A-Z\s]/.test(trimmed)) return trimmed;
  return trimmed
    .split('/')
    .filter(Boolean)
    .map((segment) =>
      segment
        .split(/[-_]+/)
        .filter(Boolean)
        .map((word) =>
          /^en\d+$/i.test(word)
            ? word.toUpperCase()
            : word.charAt(0).toUpperCase() + word.slice(1),
        )
        .join(' '),
    )
    .join(' / ');
}

export function reportSearchableText(report: WorkspaceReportItem): string {
  const parts: string[] = [report.title, report.id];
  if (report.group) {
    parts.push(report.group, formatGroupLabel(report.group));
  }
  if (report.description) parts.push(report.description);
  if (report.standards && report.standards.length > 0) {
    parts.push(...report.standards);
  }
  if (report.tags && report.tags.length > 0) {
    parts.push(...report.tags);
  }
  if (report.kind) parts.push(report.kind);
  return parts.join(' ');
}

export function matchesReportQuery(
  report: WorkspaceReportItem,
  query: string,
  contains?: (item: string, query: string) => boolean,
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/);
  const haystack = reportSearchableText(report);
  if (contains) {
    return tokens.every((token) => contains(haystack, token));
  }
  const lowerHaystack = haystack.toLowerCase();
  return tokens.every((token) => lowerHaystack.includes(token.toLowerCase()));
}

export function filterAndGroupReports<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
>(
  reports: readonly Report[],
  options?: {
    readonly query?: string;
    readonly kind?: ReportKindFilter;
    readonly contains?: (item: string, query: string) => boolean;
  },
): ReportGroup<Report>[] {
  const query = options?.query ?? '';
  const kind = options?.kind ?? 'all';
  const contains = options?.contains;
  const byGroup = new Map<string, Report[]>();

  for (const report of reports) {
    if (kind !== 'all' && effectiveReportKind(report) !== kind) {
      continue;
    }
    if (!matchesReportQuery(report, query, contains)) {
      continue;
    }
    const key = report.group?.trim() || DEFAULT_GROUP_ID;
    let items = byGroup.get(key);
    if (!items) {
      items = [];
      byGroup.set(key, items);
    }
    items.push(report);
  }

  const groups: ReportGroup<Report>[] = [];
  for (const [key, items] of byGroup) {
    groups.push({
      value: key,
      label:
        key === DEFAULT_GROUP_ID ? DEFAULT_GROUP_ID : formatGroupLabel(key),
      items,
    });
  }
  return groups;
}

function buildCatalogGroups<Report extends WorkspaceReportItem>(
  items: readonly WorkspaceCatalogItem<Report>[],
  prefix: string,
  keyOf: (entry: WorkspaceCatalogItem<Report>) => string,
  labelOf: (entry: WorkspaceCatalogItem<Report>) => string,
  orderOf: (entry: WorkspaceCatalogItem<Report>, index: number) => number,
  iconOf?: (entry: WorkspaceCatalogItem<Report>) => string | undefined,
): WorkspaceCatalogGroup<Report>[] {
  const buckets = new Map<
    string,
    {
      label: string;
      icon?: string;
      order: number;
      firstIndex: number;
      entries: { entry: WorkspaceCatalogItem<Report>; index: number }[];
    }
  >();

  for (let index = 0; index < items.length; index += 1) {
    const entry = items[index];
    if (!entry) continue;
    const rawKey = keyOf(entry);
    const value = `${prefix}:${rawKey}`;
    let bucket = buckets.get(value);
    if (!bucket) {
      bucket = {
        label: labelOf(entry),
        icon: iconOf?.(entry),
        order: orderOf(entry, index),
        firstIndex: index,
        entries: [],
      };
      buckets.set(value, bucket);
    }
    bucket.entries.push({ entry, index });
  }

  const sortedBuckets = [...buckets.entries()].sort((a, b) => {
    const orderDiff = a[1].order - b[1].order;
    return orderDiff !== 0 ? orderDiff : a[1].firstIndex - b[1].firstIndex;
  });

  return sortedBuckets.map(([value, bucket]) => {
    bucket.entries.sort((a, b) => {
      const aOrder = a.entry.order ?? a.index;
      const bOrder = b.entry.order ?? b.index;
      return aOrder !== bOrder ? aOrder - bOrder : a.index - b.index;
    });
    return {
      value,
      label: bucket.label,
      ...(bucket.icon !== undefined ? { icon: bucket.icon } : {}),
      order: bucket.order,
      items: bucket.entries.map((item) => item.entry),
    };
  });
}

const FALLBACK_DISCIPLINE: WorkspaceCatalogDiscipline = {
  id: 'other',
  label: DEFAULT_GROUP_ID,
  shortLabel: 'Other',
  railCode: 'All',
};

export function organizeWorkspaceCatalog<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
>(
  reports: readonly Report[],
  options: {
    readonly disciplines: readonly WorkspaceCatalogDiscipline[];
    readonly classify: (
      report: Report,
    ) => WorkspaceCatalogItem<Report> | undefined;
  },
): OrganizedWorkspaceCatalog<Report> {
  const disciplineMap = new Map(
    options.disciplines.map((discipline) => [discipline.id, discipline]),
  );
  const entries: WorkspaceCatalogItem<Report>[] = [];
  const byReportId = new Map<string, WorkspaceCatalogItem<Report>>();
  const perDiscipline = new Map<string, WorkspaceCatalogItem<Report>[]>();

  for (let index = 0; index < reports.length; index += 1) {
    const report = reports[index];
    if (!report) continue;
    const classified = options.classify(report);
    const groupKey = report.group?.trim() || DEFAULT_GROUP_ID;
    const entry: WorkspaceCatalogItem<Report> = classified ?? {
      report,
      disciplineId: FALLBACK_DISCIPLINE.id,
      layer: effectiveReportKind(report) === 'shared' ? 'reference' : 'primary',
      sectionKey: groupKey,
      sectionLabel:
        groupKey === DEFAULT_GROUP_ID
          ? DEFAULT_GROUP_ID
          : formatGroupLabel(groupKey),
      topicKey: groupKey,
      topicLabel:
        groupKey === DEFAULT_GROUP_ID
          ? DEFAULT_GROUP_ID
          : formatGroupLabel(groupKey),
      shortLabel: report.title,
      topicItemLabel: report.title,
      order: index,
    };

    entries.push(entry);
    byReportId.set(report.id, entry);

    let bucket = perDiscipline.get(entry.disciplineId);
    if (!bucket) {
      bucket = [];
      perDiscipline.set(entry.disciplineId, bucket);
    }
    bucket.push(entry);
  }

  const orderedDisciplineIds: string[] = [];
  for (const discipline of options.disciplines) {
    if (perDiscipline.has(discipline.id)) {
      orderedDisciplineIds.push(discipline.id);
    }
  }
  for (const disciplineId of perDiscipline.keys()) {
    if (!disciplineMap.has(disciplineId)) {
      orderedDisciplineIds.push(disciplineId);
    }
  }

  const disciplines: OrganizedWorkspaceDiscipline<Report>[] = [];
  const byDisciplineId = new Map<
    string,
    OrganizedWorkspaceDiscipline<Report>
  >();

  for (const disciplineId of orderedDisciplineIds) {
    const items = perDiscipline.get(disciplineId);
    if (!items || items.length === 0) continue;
    const discipline =
      disciplineMap.get(disciplineId) ??
      (disciplineId === FALLBACK_DISCIPLINE.id
        ? FALLBACK_DISCIPLINE
        : {
            id: disciplineId,
            label: formatGroupLabel(disciplineId),
            shortLabel: formatGroupLabel(disciplineId).slice(0, 5),
            railCode: disciplineId.slice(0, 3).toUpperCase(),
          });

    const primaryItems = items.filter((item) => item.layer === 'primary');
    const referenceItems = items.filter((item) => item.layer === 'reference');

    const sections = buildCatalogGroups(
      primaryItems,
      `${disciplineId}:sec`,
      (item) => item.sectionKey,
      (item) => item.sectionLabel,
      (item, index) => item.sectionOrder ?? index,
      (item) => item.sectionIcon,
    );

    const topics = buildCatalogGroups(
      primaryItems,
      `${disciplineId}:top`,
      (item) => item.topicKey ?? item.sectionKey,
      (item) => item.topicLabel ?? item.sectionLabel,
      (item, index) => item.topicOrder ?? index,
    );

    const clauses = buildCatalogGroups(
      referenceItems,
      `${disciplineId}:cls`,
      (item) => item.sectionKey,
      (item) => item.sectionLabel,
      (item, index) => item.sectionOrder ?? index,
    );

    const hasDistinctTopics =
      primaryItems.length > 0 &&
      primaryItems.some(
        (item) => item.topicKey && item.topicKey !== item.sectionKey,
      );

    const organized: OrganizedWorkspaceDiscipline<Report> = {
      discipline,
      totalCount: items.length,
      primaryCount: primaryItems.length,
      referenceCount: referenceItems.length,
      hasSections: sections.length > 0,
      hasTopics: hasDistinctTopics && topics.length > 0,
      hasClauses: clauses.length > 0,
      sections,
      topics,
      clauses,
    };
    disciplines.push(organized);
    byDisciplineId.set(disciplineId, organized);
  }

  return {
    disciplines,
    entries,
    byReportId,
    byDisciplineId,
  };
}

export function readReportIdFromHash(hash: string): string | undefined {
  const withoutHash = hash.replace(/^#/, '');
  const queryIndex = withoutHash.indexOf('?');
  const raw = (
    queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex)
  ).trim();
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const RESERVED_INPUT_URL_KEYS = new Set([
  'report',
  'inputs',
  '__proto__',
  'constructor',
  'prototype',
]);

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
            !RESERVED_INPUT_URL_KEYS.has(key) &&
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
    if (RESERVED_INPUT_URL_KEYS.has(key)) continue;
    const trimmed = rawValue.trim();
    if (!trimmed) continue;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      target[key] = numeric;
    }
  }
}

export function readInputOverridesFromUrl(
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

export function reportHashHref(
  reportId: string,
  inputs?: Readonly<Record<string, number>>,
): string {
  const base = `#${encodeURIComponent(reportId)}`;
  if (!inputs) return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(inputs)) {
    if (
      RESERVED_INPUT_URL_KEYS.has(key) ||
      typeof value !== 'number' ||
      !Number.isFinite(value)
    ) {
      continue;
    }
    params.set(key, Object.is(value, -0) ? '0' : String(value));
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}
