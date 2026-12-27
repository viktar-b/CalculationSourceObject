export interface WorkspaceReportItem {
  readonly id: string;
  readonly title: string;
  readonly shortTitle?: string;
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
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' '),
    )
    .join(' / ');
}

export function reportSearchableText(report: WorkspaceReportItem): string {
  const parts: string[] = [report.title, report.id];
  if (report.shortTitle) parts.push(report.shortTitle);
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

export function reportHashHref(reportId: string): string {
  return `#${encodeURIComponent(reportId)}`;
}
