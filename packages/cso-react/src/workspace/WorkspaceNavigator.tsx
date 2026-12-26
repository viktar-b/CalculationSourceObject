'use client';

import {
  memo,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_GROUP_ID,
  effectiveReportKind,
  filterAndGroupReports,
  hasMixedReportKinds,
  type OrganizedWorkspaceDiscipline,
  organizeWorkspaceCatalog,
  type ReportKindFilter,
  reportHashHref,
  reportSearchableText,
  type WorkspaceCatalogDiscipline,
  type WorkspaceCatalogGroup,
  type WorkspaceCatalogItem,
  type WorkspaceCatalogView,
  type WorkspaceCatalogViewLabels,
  type WorkspaceReportItem,
} from './navigation.ts';
import { isPlainLeftClick } from './router.ts';
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from './ui/accordion.tsx';
import { Button } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import {
  Drawer,
  DrawerContent,
  DrawerPopup,
  DrawerTitle,
} from './ui/drawer.tsx';
import { ChevronRightIcon, CloseIcon, SearchIcon } from './ui/icons.tsx';
import { Input } from './ui/input.tsx';
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from './ui/scroll-area.tsx';

export interface WorkspaceSurfaceSidebarContext {
  readonly closeMobileNav: () => void;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
}

export interface WorkspaceCustomSurface {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly railCode: string;
  readonly code?: string;
  /** Optional navigation href rendered as a native `<a href>` on the discipline rail item. */
  readonly href?: string;
  readonly parentDisciplineId?: string;
  readonly pinnedBottom?: boolean;
  readonly count?: number;
  /** Optional breadcrumb text displayed in the persistent top bar while active. */
  readonly breadcrumb?: string;
  /** Optional active title displayed after the breadcrumb in the persistent top bar while active. */
  readonly title?: string;
  /** Optional right-side toolbar actions rendered in the persistent top bar while active (replacing Inputs/API/Print). */
  readonly headerActions?: ReactNode;
  /** Content rendered inside the persistent sidebar body while active. */
  readonly renderSidebar: (
    context?: WorkspaceSurfaceSidebarContext,
  ) => ReactNode;
  /** Main workspace canvas rendered inside CalculationWorkspace while active. */
  readonly renderMain: () => ReactNode;
}

export interface WorkspaceCatalogConfig<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly disciplines: readonly WorkspaceCatalogDiscipline[];
  readonly classify: (
    report: Report,
  ) => WorkspaceCatalogItem<Report> | undefined;
  readonly renderIcon?: (iconKey: string) => ReactNode;
  readonly viewLabels?: WorkspaceCatalogViewLabels;
  /** Optional subtle placeholder tooltip in the rail when additional disciplines are planned. */
  readonly railGrowthHint?: string;
}

export interface WorkspaceSidebarProps<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  /** Optional href builder for report navigation links. Defaults to `#<report.id>`. */
  readonly buildReportHref?: (report: Report) => string;
  /** Optional multi-discipline taxonomy enabling the C2 discipline rail + section/topic/clause tree. */
  readonly catalog?: WorkspaceCatalogConfig<Report>;
  /** Optional custom workspace surfaces integrated into the discipline rail. */
  readonly surfaces?: readonly WorkspaceCustomSurface[];
  /** Active custom surface ID, or undefined when viewing calculation sheets. */
  readonly activeSurfaceId?: string;
  /** Callback invoked when activating a custom surface or returning to calculation sheets (`undefined`). */
  readonly onSelectSurface?: (surfaceId: string | undefined) => void;
  /** Desktop sidebar expanded state. Defaults to true. */
  readonly open?: boolean;
  /** Mobile drawer open state. */
  readonly mobileOpen?: boolean;
  /** Mobile drawer open state change callback. */
  readonly onMobileOpenChange?: (open: boolean) => void;
  /** Optional ref attached to the desktop sidebar filter input for keyboard focus. */
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  readonly className?: string;
}

function reportGroupKey(report?: WorkspaceReportItem): string | undefined {
  if (!report) return undefined;
  return report.group?.trim() || DEFAULT_GROUP_ID;
}

function standardsSummary(standards?: readonly string[]): string | undefined {
  if (!standards || standards.length === 0) return undefined;
  return standards.join(' · ');
}

function reportTooltip(report: WorkspaceReportItem): string {
  const standards = standardsSummary(report.standards);
  return standards ? `${report.title} — ${standards}` : report.title;
}

function matchedStandardsForQuery(
  report: WorkspaceReportItem,
  tokens: readonly string[],
  visibleText: string,
): string | undefined {
  if (!report.standards || report.standards.length === 0 || tokens.length === 0)
    return undefined;
  const lowerVisible = visibleText.toLowerCase();
  const matched = report.standards.filter((standard) => {
    const lowerStd = standard.toLowerCase();
    return tokens.some(
      (token) => lowerStd.includes(token) && !lowerVisible.includes(token),
    );
  });
  if (matched.length === 0) return undefined;
  return matched.slice(0, 2).join(' · ');
}

function resolveAvailableViews<Report extends WorkspaceReportItem>(
  discipline: OrganizedWorkspaceDiscipline<Report>,
): WorkspaceCatalogView[] {
  const views: WorkspaceCatalogView[] = [];
  if (discipline.hasSections) views.push('sections');
  if (discipline.hasTopics) views.push('topics');
  if (discipline.hasClauses) views.push('clauses');
  return views;
}

function defaultViewForEntry<Report extends WorkspaceReportItem>(
  discipline: OrganizedWorkspaceDiscipline<Report>,
  entry?: WorkspaceCatalogItem<Report>,
): WorkspaceCatalogView {
  if (
    entry &&
    entry.disciplineId === discipline.discipline.id &&
    entry.layer === 'reference' &&
    discipline.hasClauses
  ) {
    return 'clauses';
  }
  if (discipline.hasSections) return 'sections';
  if (discipline.hasClauses) return 'clauses';
  return 'topics';
}

function groupsForView<Report extends WorkspaceReportItem>(
  discipline: OrganizedWorkspaceDiscipline<Report>,
  view: WorkspaceCatalogView,
): readonly WorkspaceCatalogGroup<Report>[] {
  if (view === 'topics' && discipline.hasTopics) return discipline.topics;
  if (view === 'clauses' && discipline.hasClauses) return discipline.clauses;
  if (discipline.hasSections) return discipline.sections;
  return discipline.clauses;
}

function groupValueForEntry<Report extends WorkspaceReportItem>(
  discipline: OrganizedWorkspaceDiscipline<Report>,
  view: WorkspaceCatalogView,
  entry?: WorkspaceCatalogItem<Report>,
): string | undefined {
  if (!entry || entry.disciplineId !== discipline.discipline.id)
    return undefined;
  const groups = groupsForView(discipline, view);
  return groups.find((group) =>
    group.items.some((item) => item.report.id === entry.report.id),
  )?.value;
}

interface CatalogRowProps {
  readonly report: WorkspaceReportItem;
  readonly href: string;
  readonly label: string;
  readonly badge?: string;
  readonly subtext?: string;
  readonly active: boolean;
  readonly onActivate: (id: string) => void;
}

const CatalogRow = memo(function CatalogRow({
  report,
  href,
  label,
  badge,
  subtext,
  active,
  onActivate,
}: CatalogRowProps) {
  return (
    <li>
      <a
        href={href}
        aria-current={active ? 'page' : undefined}
        title={reportTooltip(report)}
        onClick={(event) => {
          if (isPlainLeftClick(event)) {
            event.preventDefault();
            onActivate(report.id);
          }
        }}
        className={cn(
          '-ml-px flex flex-col justify-center rounded-r-md border-l-2 py-1 pl-2.5 pr-2 text-xs leading-snug transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 focus-visible:ring-inset',
          active
            ? 'border-sidebar-primary bg-sidebar-primary/10 font-medium text-sidebar-foreground'
            : 'border-transparent text-muted-foreground hover:border-sidebar-border hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
        )}
      >
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {badge && (
            <span
              className={cn(
                'shrink-0 font-mono text-[10px] leading-none tabular-nums',
                active ? 'text-sidebar-primary' : 'text-muted-foreground/75',
              )}
            >
              {badge}
            </span>
          )}
        </span>
        {subtext && (
          <span className="mt-0.5 truncate font-mono text-[10px] leading-tight text-muted-foreground/80">
            {subtext}
          </span>
        )}
      </a>
    </li>
  );
});

const kindFilters: readonly {
  readonly value: ReportKindFilter;
  readonly label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'report', label: 'Reports' },
  { value: 'shared', label: 'Shared' },
];

function GenericNavigatorList<Report extends WorkspaceReportItem>({
  reports,
  selected,
  onSelect,
  buildReportHref,
  searchInputRef,
}: {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  readonly buildReportHref: (report: Report) => string;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<ReportKindFilter>('all');
  const [userOpenGroups, setUserOpenGroups] = useState<string[]>(() => {
    const activeGroup = reportGroupKey(selected);
    return activeGroup ? [activeGroup] : [];
  });
  const searchId = useId();
  const showKindTabs = useMemo(() => hasMixedReportKinds(reports), [reports]);

  const reportsById = useMemo(
    () => new Map(reports.map((report) => [report.id, report])),
    [reports],
  );

  const groups = useMemo(
    () => filterAndGroupReports(reports, { query, kind: kindFilter }),
    [reports, query, kindFilter],
  );

  const filteredCount = useMemo(
    () => groups.reduce((total, group) => total + group.items.length, 0),
    [groups],
  );

  const queryTokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0),
    [query],
  );

  const activeGroupKey = reportGroupKey(selected);

  useEffect(() => {
    if (!activeGroupKey) return;
    setUserOpenGroups((previous) =>
      previous.includes(activeGroupKey)
        ? previous
        : [...previous, activeGroupKey],
    );
  }, [activeGroupKey]);

  const isFiltering = query.trim().length > 0 || kindFilter !== 'all';
  const effectiveOpenGroups = isFiltering
    ? groups.map((group) => group.value)
    : userOpenGroups;

  function handleActivate(id: string) {
    const target = reportsById.get(id);
    if (target) onSelect(target);
  }

  const activeStandards = standardsSummary(selected?.standards);

  return (
    <nav
      aria-label="Calculations"
      className="flex min-h-0 flex-1 flex-col font-sans"
    >
      <div className="shrink-0 border-b border-sidebar-border">
        <div className="px-2.5 pt-2.5 pb-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
            <Input
              ref={searchInputRef}
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.preventDefault();
                  setQuery('');
                } else if (event.key === 'Enter' && query.trim()) {
                  const first = groups[0]?.items[0];
                  if (first) {
                    event.preventDefault();
                    onSelect(first);
                  }
                }
              }}
              placeholder="Filter calculations..."
              aria-label="Filter calculations"
              className="h-7 rounded-md border-sidebar-border/90 bg-background pl-7 pr-7 font-sans text-xs placeholder:text-muted-foreground/75 focus-visible:border-sidebar-primary/70 focus-visible:ring-1 focus-visible:ring-sidebar-primary/30 [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              >
                <CloseIcon className="size-3" />
              </button>
            ) : (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-sidebar-border/80 px-1 font-mono text-[9.5px] text-muted-foreground/70"
              >
                /
              </span>
            )}
          </div>
        </div>

        {showKindTabs && (
          <div
            role="tablist"
            aria-label="Filter by calculation kind"
            className="grid grid-cols-3 px-2"
          >
            {kindFilters.map((option) => {
              const active = kindFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setKindFilter(option.value)}
                  className={cn(
                    'relative cursor-pointer px-1.5 py-1.5 text-center text-[11.5px] font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60',
                    active
                      ? 'text-sidebar-foreground after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:bg-sidebar-primary'
                      : 'text-muted-foreground hover:text-sidebar-foreground',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}

        {isFiltering && (
          <div className="flex items-center justify-between gap-2 border-t border-sidebar-border/60 bg-sidebar-accent/35 px-3 py-1 font-mono text-[10.5px] text-muted-foreground tabular-nums">
            <span>
              {filteredCount} of {reports.length}{' '}
              {reports.length === 1 ? 'match' : 'matches'}
            </span>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setKindFilter('all');
              }}
              className="cursor-pointer font-sans text-[11px] font-medium text-sidebar-primary hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <ScrollAreaViewport>
          <ScrollAreaContent>
            {groups.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <p className="text-xs text-muted-foreground">
                  No matching calculations.
                </p>
                {isFiltering && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setQuery('');
                      setKindFilter('all');
                    }}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <Accordion
                multiple
                hiddenUntilFound
                value={effectiveOpenGroups}
                onValueChange={(next) => {
                  if (!isFiltering) {
                    setUserOpenGroups(next);
                  }
                }}
                className="py-1"
              >
                {groups.map((group) => {
                  const groupHasMixedKinds = hasMixedReportKinds(group.items);
                  const containsActive = group.items.some(
                    (report) => report.id === selected?.id,
                  );
                  const isOpen = effectiveOpenGroups.includes(group.value);
                  return (
                    <AccordionItem
                      key={group.value}
                      value={group.value}
                      className="border-b-0"
                    >
                      <AccordionHeader>
                        <AccordionTrigger className="px-2.5 py-1.5 text-xs font-medium tracking-normal text-sidebar-foreground/90 normal-case hover:bg-sidebar-accent/70">
                          <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground/75 transition-transform duration-150 group-data-panel-open:rotate-90" />
                          <span className="min-w-0 flex-1 truncate">
                            {group.label}
                          </span>
                          {containsActive && !isOpen && (
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 rounded-full bg-sidebar-primary"
                            />
                          )}
                          <span className="shrink-0 font-mono text-[10.5px] font-normal text-muted-foreground/75 tabular-nums">
                            {group.items.length}
                          </span>
                        </AccordionTrigger>
                      </AccordionHeader>
                      <AccordionPanel>
                        <ul className="mb-1 ml-[17px] border-l border-sidebar-border/90 py-0.5 pr-2">
                          {group.items.map((report) => {
                            const matchedStd =
                              queryTokens.length > 0
                                ? matchedStandardsForQuery(
                                    report,
                                    queryTokens,
                                    report.title,
                                  )
                                : undefined;
                            return (
                              <CatalogRow
                                key={report.id}
                                report={report}
                                href={buildReportHref(report)}
                                label={report.title}
                                badge={
                                  groupHasMixedKinds &&
                                  effectiveReportKind(report) === 'shared'
                                    ? 'shared'
                                    : undefined
                                }
                                subtext={matchedStd}
                                active={report.id === selected?.id}
                                onActivate={handleActivate}
                              />
                            );
                          })}
                        </ul>
                      </AccordionPanel>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>

      {activeStandards && (
        <div
          className="shrink-0 border-t border-sidebar-border/80 bg-sidebar px-3 py-2"
          title={activeStandards}
        >
          <p className="font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
            Governing standards
          </p>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
            {activeStandards}
          </p>
        </div>
      )}
    </nav>
  );
}

function DisciplineRailNavigator<Report extends WorkspaceReportItem>({
  reports,
  selected,
  onSelect,
  buildReportHref,
  catalog,
  surfaces,
  activeSurfaceId,
  onSelectSurface,
  onCloseMobileNav,
  searchInputRef,
}: {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  readonly buildReportHref: (report: Report) => string;
  readonly catalog: WorkspaceCatalogConfig<Report>;
  readonly surfaces?: readonly WorkspaceCustomSurface[];
  readonly activeSurfaceId?: string;
  readonly onSelectSurface?: (surfaceId: string | undefined) => void;
  readonly onCloseMobileNav?: () => void;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
}) {
  const searchId = useId();
  const [query, setQuery] = useState('');

  const activeSurface = useMemo(
    () =>
      activeSurfaceId
        ? surfaces?.find((surface) => surface.id === activeSurfaceId)
        : undefined,
    [activeSurfaceId, surfaces],
  );

  const organized = useMemo(
    () =>
      organizeWorkspaceCatalog(reports, {
        disciplines: catalog.disciplines,
        classify: catalog.classify,
      }),
    [reports, catalog],
  );

  const selectedEntry = selected
    ? organized.byReportId.get(selected.id)
    : undefined;

  const initialDiscipline =
    (selectedEntry
      ? organized.byDisciplineId.get(selectedEntry.disciplineId)
      : undefined) ?? organized.disciplines[0];

  const [activeDisciplineId, setActiveDisciplineId] = useState<string>(
    () => initialDiscipline?.discipline.id ?? '',
  );

  const resolvedDiscipline =
    organized.byDisciplineId.get(activeDisciplineId) ??
    initialDiscipline ??
    organized.disciplines[0];

  const [viewByDiscipline, setViewByDiscipline] = useState<
    Readonly<Record<string, WorkspaceCatalogView>>
  >(() => {
    if (!initialDiscipline) return {};
    return {
      [initialDiscipline.discipline.id]: defaultViewForEntry(
        initialDiscipline,
        selectedEntry,
      ),
    };
  });

  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    if (!initialDiscipline) return [];
    const view = defaultViewForEntry(initialDiscipline, selectedEntry);
    const activeGroup = groupValueForEntry(
      initialDiscipline,
      view,
      selectedEntry,
    );
    if (activeGroup) return [activeGroup];
    const firstGroup = groupsForView(initialDiscipline, view)[0];
    return firstGroup ? [firstGroup.value] : [];
  });

  useEffect(() => {
    if (!selectedEntry) return;
    const discipline = organized.byDisciplineId.get(selectedEntry.disciplineId);
    if (!discipline) return;
    const preferredView = defaultViewForEntry(discipline, selectedEntry);
    setActiveDisciplineId(discipline.discipline.id);
    setViewByDiscipline((previous) => {
      const current = previous[discipline.discipline.id];
      const compatible =
        (current === 'sections' &&
          selectedEntry.layer === 'primary' &&
          discipline.hasSections) ||
        (current === 'topics' &&
          selectedEntry.layer === 'primary' &&
          discipline.hasTopics) ||
        (current === 'clauses' &&
          selectedEntry.layer === 'reference' &&
          discipline.hasClauses);
      if (compatible) return previous;
      return { ...previous, [discipline.discipline.id]: preferredView };
    });
    setOpenGroups((previous) => {
      const targetViews: WorkspaceCatalogView[] = [
        preferredView,
        ...(selectedEntry.layer === 'primary' && discipline.hasTopics
          ? (['topics'] as const)
          : []),
      ];
      let next = previous;
      for (const view of targetViews) {
        const groupValue = groupValueForEntry(discipline, view, selectedEntry);
        if (groupValue && !next.includes(groupValue)) {
          next = [...next, groupValue];
        }
      }
      return next;
    });
  }, [selectedEntry, organized]);

  const topDisciplines = useMemo(
    () => organized.disciplines.filter((item) => !item.discipline.pinnedBottom),
    [organized.disciplines],
  );
  const bottomDisciplines = useMemo(
    () =>
      organized.disciplines.filter((item) =>
        Boolean(item.discipline.pinnedBottom),
      ),
    [organized.disciplines],
  );

  const surfacePartition = useMemo(() => {
    const byParent = new Map<string, WorkspaceCustomSurface[]>();
    const topStandalone: WorkspaceCustomSurface[] = [];
    const bottomStandalone: WorkspaceCustomSurface[] = [];
    for (const surface of surfaces ?? []) {
      if (
        surface.parentDisciplineId &&
        organized.byDisciplineId.has(surface.parentDisciplineId)
      ) {
        let bucket = byParent.get(surface.parentDisciplineId);
        if (!bucket) {
          bucket = [];
          byParent.set(surface.parentDisciplineId, bucket);
        }
        bucket.push(surface);
      } else if (surface.pinnedBottom) {
        bottomStandalone.push(surface);
      } else {
        topStandalone.push(surface);
      }
    }
    return { byParent, topStandalone, bottomStandalone };
  }, [surfaces, organized.byDisciplineId]);

  const activeView: WorkspaceCatalogView = useMemo(() => {
    if (!resolvedDiscipline) return 'sections';
    const stored = viewByDiscipline[resolvedDiscipline.discipline.id];
    const available = resolveAvailableViews(resolvedDiscipline);
    if (stored && available.includes(stored)) return stored;
    return defaultViewForEntry(resolvedDiscipline, selectedEntry);
  }, [resolvedDiscipline, viewByDiscipline, selectedEntry]);

  const availableViews = useMemo(
    () => (resolvedDiscipline ? resolveAvailableViews(resolvedDiscipline) : []),
    [resolvedDiscipline],
  );

  const visibleGroups = useMemo(
    () =>
      resolvedDiscipline ? groupsForView(resolvedDiscipline, activeView) : [],
    [resolvedDiscipline, activeView],
  );

  const queryTokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0),
    [query],
  );
  const isSearching = queryTokens.length > 0;

  const searchResults = useMemo(() => {
    if (!isSearching) {
      return {
        current: [] as WorkspaceCatalogItem<Report>[],
        other: [] as WorkspaceCatalogItem<Report>[],
      };
    }
    const current: WorkspaceCatalogItem<Report>[] = [];
    const other: WorkspaceCatalogItem<Report>[] = [];
    const currentDisciplineId = resolvedDiscipline?.discipline.id;

    for (const entry of organized.entries) {
      const discipline = organized.byDisciplineId.get(
        entry.disciplineId,
      )?.discipline;
      const haystack = [
        reportSearchableText(entry.report),
        entry.sectionLabel,
        entry.topicLabel,
        entry.shortLabel,
        entry.topicItemLabel,
        entry.badge,
        discipline?.label,
        discipline?.code,
        discipline?.railCode,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!queryTokens.every((token) => haystack.includes(token))) continue;

      if (entry.disciplineId === currentDisciplineId) {
        current.push(entry);
      } else {
        other.push(entry);
      }
    }
    return { current, other };
  }, [isSearching, queryTokens, organized, resolvedDiscipline]);

  function handleSelectDiscipline(disciplineId: string) {
    if (activeSurface) {
      onSelectSurface?.(undefined);
    }
    const discipline = organized.byDisciplineId.get(disciplineId);
    if (!discipline) return;
    setActiveDisciplineId(disciplineId);
    const nextView =
      viewByDiscipline[disciplineId] ??
      defaultViewForEntry(discipline, selectedEntry);
    const groups = groupsForView(discipline, nextView);
    setOpenGroups((previous) => {
      const hasAnyOpen = groups.some((group) => previous.includes(group.value));
      if (hasAnyOpen) return previous;
      const activeGroup = groupValueForEntry(
        discipline,
        nextView,
        selectedEntry,
      );
      const target = activeGroup ?? groups[0]?.value;
      return target ? [...previous, target] : previous;
    });
  }

  function handleSelectView(view: WorkspaceCatalogView) {
    if (!resolvedDiscipline) return;
    const disciplineId = resolvedDiscipline.discipline.id;
    setViewByDiscipline((previous) => ({ ...previous, [disciplineId]: view }));
    const groups = groupsForView(resolvedDiscipline, view);
    setOpenGroups((previous) => {
      const hasAnyOpen = groups.some((group) => previous.includes(group.value));
      if (hasAnyOpen) return previous;
      const activeGroup = groupValueForEntry(
        resolvedDiscipline,
        view,
        selectedEntry,
      );
      const target = activeGroup ?? groups[0]?.value;
      return target ? [...previous, target] : previous;
    });
  }

  function handleActivate(id: string) {
    const entry = organized.byReportId.get(id);
    if (!entry) return;
    const discipline = organized.byDisciplineId.get(entry.disciplineId);
    if (discipline) {
      setActiveDisciplineId(discipline.discipline.id);
    }
    onSelect(entry.report);
  }

  if (!resolvedDiscipline && !activeSurface) {
    return (
      <GenericNavigatorList
        reports={reports}
        selected={selected}
        onSelect={onSelect}
        buildReportHref={buildReportHref}
        searchInputRef={searchInputRef}
      />
    );
  }

  const viewLabels: Required<WorkspaceCatalogViewLabels> = {
    sections: catalog.viewLabels?.sections ?? 'Sections',
    topics: catalog.viewLabels?.topics ?? 'Topics',
    clauses: catalog.viewLabels?.clauses ?? 'Clauses',
  };

  const totalSearchMatches =
    searchResults.current.length + searchResults.other.length;

  function renderSurfaceRailButton(surface: WorkspaceCustomSurface) {
    const isActive = activeSurface?.id === surface.id;
    const codeSuffix = surface.code ? ` (${surface.code})` : '';
    const countSuffix =
      surface.count !== undefined ? ` (${surface.count})` : '';
    const title = `${surface.label}${codeSuffix}${
      surface.count !== undefined ? ` · ${surface.count}` : ''
    }`;
    const ariaLabel = `${surface.label}${codeSuffix}${countSuffix}`;
    const className = cn(
      'relative flex h-9 w-9 shrink-0 cursor-pointer flex-col items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/70',
      isActive
        ? 'bg-sidebar-primary/12 text-sidebar-foreground'
        : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
    );
    const content = (
      <>
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 bottom-1.5 -left-1 w-[2.5px] rounded-r bg-sidebar-primary"
          />
        )}
        <span
          className={cn(
            'font-mono text-[11px] leading-none tracking-tight',
            isActive ? 'font-semibold text-sidebar-foreground' : 'font-medium',
          )}
        >
          {surface.railCode}
        </span>
        <span className="mt-0.5 max-w-full truncate px-0.5 text-[8.5px] leading-none text-muted-foreground">
          {surface.shortLabel}
        </span>
      </>
    );

    if (surface.href) {
      return (
        <a
          key={`surface:${surface.id}`}
          href={surface.href}
          data-slot="rail-surface-button"
          data-surface-id={surface.id}
          aria-current={isActive ? 'page' : undefined}
          aria-label={ariaLabel}
          title={title}
          onClick={(event) => {
            if (isPlainLeftClick(event)) {
              event.preventDefault();
              onSelectSurface?.(surface.id);
            }
          }}
          className={className}
        >
          {content}
        </a>
      );
    }

    return (
      <button
        key={`surface:${surface.id}`}
        type="button"
        data-slot="rail-surface-button"
        data-surface-id={surface.id}
        aria-pressed={isActive}
        aria-label={ariaLabel}
        title={title}
        onClick={() => onSelectSurface?.(surface.id)}
        className={className}
      >
        {content}
      </button>
    );
  }

  function renderRailButton(item: OrganizedWorkspaceDiscipline<Report>) {
    const { discipline, totalCount } = item;
    const isActive =
      !activeSurface && discipline.id === resolvedDiscipline?.discipline.id;
    const title = `${discipline.label}${discipline.code ? ` (${discipline.code})` : ''} · ${totalCount}`;

    const button = (
      <button
        key={discipline.id}
        type="button"
        aria-pressed={isActive}
        aria-label={`${discipline.label}${discipline.code ? ` (${discipline.code})` : ''} (${totalCount})`}
        title={title}
        onClick={() => handleSelectDiscipline(discipline.id)}
        className={cn(
          'relative flex h-9 w-9 shrink-0 cursor-pointer flex-col items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/70',
          isActive
            ? 'bg-sidebar-primary/12 text-sidebar-foreground'
            : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
        )}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 bottom-1.5 -left-1 w-[2.5px] rounded-r bg-sidebar-primary"
          />
        )}
        <span
          className={cn(
            'font-mono text-[10px] leading-none tracking-tight',
            isActive ? 'font-semibold text-sidebar-foreground' : 'font-medium',
          )}
        >
          {discipline.railCode}
        </span>
        <span className="mt-0.5 max-w-full truncate px-0.5 text-[8.5px] leading-none text-muted-foreground">
          {discipline.shortLabel}
        </span>
      </button>
    );

    const childSurfaces = surfacePartition.byParent.get(discipline.id);
    if (!childSurfaces || childSurfaces.length === 0) {
      return button;
    }

    return (
      <div
        key={`group:${discipline.id}`}
        data-slot="rail-discipline-group"
        data-discipline-id={discipline.id}
        className="flex flex-col items-center gap-0.5 rounded-lg border border-sidebar-border/70 bg-sidebar-accent/35 p-0.5"
      >
        {button}
        {childSurfaces.map(renderSurfaceRailButton)}
      </div>
    );
  }

  const hasBottomRailItems =
    bottomDisciplines.length > 0 ||
    surfacePartition.bottomStandalone.length > 0;

  return (
    <nav
      aria-label="Calculations"
      className="flex min-h-0 flex-1 overflow-hidden font-sans"
    >
      <div
        role="toolbar"
        aria-label="Engineering disciplines"
        aria-orientation="vertical"
        className="flex w-[48px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar py-2"
      >
        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {topDisciplines.map(renderRailButton)}
          {surfacePartition.topStandalone.map(renderSurfaceRailButton)}
          {catalog.railGrowthHint && topDisciplines.length <= 3 && (
            <div
              aria-hidden="true"
              title={catalog.railGrowthHint}
              className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-dashed border-sidebar-border/80 font-mono text-xs text-muted-foreground/45 select-none"
            >
              +
            </div>
          )}
        </div>
        {hasBottomRailItems && (
          <div className="mt-1.5 flex w-full shrink-0 flex-col items-center gap-1 border-t border-sidebar-border/80 px-0.5 pt-1.5">
            {bottomDisciplines.map(renderRailButton)}
            {surfacePartition.bottomStandalone.map(renderSurfaceRailButton)}
          </div>
        )}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background/50 dark:bg-sidebar">
        {activeSurface ? (
          activeSurface.renderSidebar({
            closeMobileNav: () => onCloseMobileNav?.(),
            searchInputRef,
          })
        ) : resolvedDiscipline ? (
          <>
            <div className="shrink-0 border-b border-sidebar-border">
              <div className="flex items-baseline justify-between gap-2 px-3 pt-2.5 pb-1.5">
                <div className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate text-[13px] font-semibold tracking-tight text-sidebar-foreground">
                    {resolvedDiscipline.discipline.label}
                  </span>
                  {resolvedDiscipline.discipline.code && (
                    <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                      {resolvedDiscipline.discipline.code}
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground/80 tabular-nums">
                  {resolvedDiscipline.totalCount}
                </span>
              </div>

              <div className="px-2.5 pb-2">
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                  <Input
                    ref={searchInputRef}
                    id={searchId}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && query) {
                        event.preventDefault();
                        setQuery('');
                      } else if (event.key === 'Enter' && isSearching) {
                        const first =
                          searchResults.current[0] ?? searchResults.other[0];
                        if (first) {
                          event.preventDefault();
                          handleActivate(first.report.id);
                        }
                      }
                    }}
                    placeholder={`Filter ${resolvedDiscipline.discipline.label} / all…`}
                    aria-label="Filter calculations"
                    className="h-7 rounded-md border-sidebar-border/90 bg-background pl-7 pr-7 font-sans text-xs placeholder:text-muted-foreground/75 focus-visible:border-sidebar-primary/70 focus-visible:ring-1 focus-visible:ring-sidebar-primary/30 [&::-webkit-search-cancel-button]:hidden"
                  />
                  {query ? (
                    <button
                      type="button"
                      aria-label="Clear filter"
                      onClick={() => setQuery('')}
                      className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <CloseIcon className="size-3" />
                    </button>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-sidebar-border/80 px-1 font-mono text-[9.5px] text-muted-foreground/70"
                    >
                      /
                    </span>
                  )}
                </div>
              </div>

              {!isSearching && availableViews.length > 1 && (
                <div
                  role="tablist"
                  aria-label={`${resolvedDiscipline.discipline.label} views`}
                  className={cn(
                    'grid px-2',
                    availableViews.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
                  )}
                >
                  {availableViews.map((view) => {
                    const isActiveTab = activeView === view;
                    return (
                      <button
                        key={view}
                        type="button"
                        role="tab"
                        aria-selected={isActiveTab}
                        onClick={() => handleSelectView(view)}
                        className={cn(
                          'relative inline-flex cursor-pointer items-center justify-center gap-1 px-1.5 py-1.5 text-[11.5px] font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60',
                          isActiveTab
                            ? 'text-sidebar-foreground after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:bg-sidebar-primary'
                            : 'text-muted-foreground hover:text-sidebar-foreground',
                        )}
                      >
                        <span>{viewLabels[view]}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {isSearching && (
                <div className="flex items-center justify-between gap-2 border-t border-sidebar-border/60 bg-sidebar-accent/35 px-3 py-1 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  <span>
                    {totalSearchMatches}{' '}
                    {totalSearchMatches === 1 ? 'match' : 'matches'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="cursor-pointer font-sans text-[11px] font-medium text-sidebar-primary hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <ScrollAreaViewport>
                <ScrollAreaContent>
                  {isSearching ? (
                    totalSearchMatches === 0 ? (
                      <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                        <p className="text-xs text-muted-foreground">
                          No matching calculations.
                        </p>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => setQuery('')}
                        >
                          Clear filter
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-3 px-2 py-2">
                        {searchResults.current.length > 0 && (
                          <div>
                            {searchResults.other.length > 0 && (
                              <p className="mb-1 px-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                                {resolvedDiscipline.discipline.label} ·{' '}
                                {searchResults.current.length}
                              </p>
                            )}
                            <ul className="space-y-0.5 border-l border-sidebar-border/80 pl-0">
                              {searchResults.current.map((entry) => {
                                const label =
                                  entry.shortLabel ?? entry.report.title;
                                const matchedStd = matchedStandardsForQuery(
                                  entry.report,
                                  queryTokens,
                                  `${label} ${entry.sectionLabel}`,
                                );
                                return (
                                  <CatalogRow
                                    key={entry.report.id}
                                    report={entry.report}
                                    href={buildReportHref(entry.report)}
                                    label={label}
                                    badge={entry.badge}
                                    subtext={
                                      matchedStd
                                        ? `${entry.sectionLabel} · ${matchedStd}`
                                        : entry.sectionLabel
                                    }
                                    active={entry.report.id === selected?.id}
                                    onActivate={handleActivate}
                                  />
                                );
                              })}
                            </ul>
                          </div>
                        )}

                        {searchResults.other.length > 0 && (
                          <div
                            className={cn(
                              searchResults.current.length > 0 &&
                                'border-t border-sidebar-border/80 pt-2.5',
                            )}
                          >
                            <p className="mb-1 px-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                              Other disciplines · {searchResults.other.length}
                            </p>
                            <ul className="space-y-0.5 border-l border-sidebar-border/80 pl-0">
                              {searchResults.other.map((entry) => {
                                const disc = organized.byDisciplineId.get(
                                  entry.disciplineId,
                                )?.discipline;
                                const label =
                                  entry.shortLabel ?? entry.report.title;
                                const matchedStd = matchedStandardsForQuery(
                                  entry.report,
                                  queryTokens,
                                  `${label} ${entry.sectionLabel}`,
                                );
                                return (
                                  <CatalogRow
                                    key={entry.report.id}
                                    report={entry.report}
                                    href={buildReportHref(entry.report)}
                                    label={label}
                                    badge={disc?.railCode}
                                    subtext={
                                      matchedStd
                                        ? `${entry.sectionLabel} · ${matchedStd}`
                                        : entry.sectionLabel
                                    }
                                    active={entry.report.id === selected?.id}
                                    onActivate={handleActivate}
                                  />
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    )
                  ) : (
                    <Accordion
                      multiple
                      hiddenUntilFound
                      value={openGroups}
                      onValueChange={setOpenGroups}
                      className="py-1"
                    >
                      {visibleGroups.map((group) => {
                        const containsActive = group.items.some(
                          (entry) => entry.report.id === selected?.id,
                        );
                        const isOpen = openGroups.includes(group.value);
                        const iconNode =
                          activeView === 'sections' && group.icon
                            ? catalog.renderIcon?.(group.icon)
                            : undefined;
                        return (
                          <AccordionItem
                            key={group.value}
                            value={group.value}
                            className="border-b-0"
                          >
                            <AccordionHeader>
                              <AccordionTrigger className="px-2.5 py-1.5 text-xs font-medium tracking-normal text-sidebar-foreground/90 normal-case hover:bg-sidebar-accent/70">
                                <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground/75 transition-transform duration-150 group-data-panel-open:rotate-90" />
                                {iconNode && (
                                  <span
                                    className={cn(
                                      'inline-flex size-3.5 shrink-0 items-center justify-center',
                                      containsActive
                                        ? 'text-sidebar-primary'
                                        : 'text-muted-foreground/85',
                                    )}
                                  >
                                    {iconNode}
                                  </span>
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                  {group.label}
                                </span>
                                {containsActive && !isOpen && (
                                  <span
                                    aria-hidden="true"
                                    className="size-1.5 shrink-0 rounded-full bg-sidebar-primary"
                                  />
                                )}
                                <span className="shrink-0 font-mono text-[10.5px] font-normal text-muted-foreground/75 tabular-nums">
                                  {group.items.length}
                                </span>
                              </AccordionTrigger>
                            </AccordionHeader>
                            <AccordionPanel>
                              <ul className="mb-1 ml-[19px] border-l border-sidebar-border/90 py-0.5 pr-2">
                                {group.items.map((entry) => {
                                  const label =
                                    activeView === 'topics'
                                      ? (entry.topicItemLabel ??
                                        entry.shortLabel ??
                                        entry.report.title)
                                      : (entry.shortLabel ??
                                        entry.report.title);
                                  return (
                                    <CatalogRow
                                      key={entry.report.id}
                                      report={entry.report}
                                      href={buildReportHref(entry.report)}
                                      label={label}
                                      badge={
                                        activeView === 'clauses'
                                          ? entry.badge
                                          : undefined
                                      }
                                      active={entry.report.id === selected?.id}
                                      onActivate={handleActivate}
                                    />
                                  );
                                })}
                              </ul>
                            </AccordionPanel>
                          </AccordionItem>
                        );
                      })}
                    </Accordion>
                  )}
                </ScrollAreaContent>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar orientation="vertical">
                <ScrollAreaThumb />
              </ScrollAreaScrollbar>
            </ScrollArea>
          </>
        ) : null}
      </div>
    </nav>
  );
}

export function WorkspaceSidebar<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
>({
  reports,
  selected,
  onSelect,
  buildReportHref,
  catalog,
  surfaces,
  activeSurfaceId,
  onSelectSurface,
  open = true,
  mobileOpen = false,
  onMobileOpenChange,
  searchInputRef,
  className,
}: WorkspaceSidebarProps<Report>) {
  const resolveReportHref =
    buildReportHref ?? ((report: Report) => reportHashHref(report.id));
  const activeSurface = activeSurfaceId
    ? surfaces?.find((surface) => surface.id === activeSurfaceId)
    : undefined;
  const hasCatalog = Boolean(
    catalog && (reports.length > 0 || (surfaces && surfaces.length > 0)),
  );
  const renderNavigator = (
    selectHandler: (report: Report) => void,
    inputRef?: RefObject<HTMLInputElement | null>,
    closeMobileNav?: () => void,
  ) =>
    hasCatalog && catalog ? (
      <DisciplineRailNavigator
        reports={reports}
        selected={selected}
        onSelect={selectHandler}
        buildReportHref={resolveReportHref}
        catalog={catalog}
        surfaces={surfaces}
        activeSurfaceId={activeSurfaceId}
        onSelectSurface={onSelectSurface}
        onCloseMobileNav={closeMobileNav}
        searchInputRef={inputRef}
      />
    ) : activeSurface ? (
      activeSurface.renderSidebar({
        closeMobileNav: () => closeMobileNav?.(),
        searchInputRef: inputRef,
      })
    ) : (
      <GenericNavigatorList
        reports={reports}
        selected={selected}
        onSelect={selectHandler}
        buildReportHref={resolveReportHref}
        searchInputRef={inputRef}
      />
    );

  return (
    <>
      {open && (
        <aside
          aria-label="Calculation catalog"
          className={cn(
            'cso-workspace-sidebar hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar font-sans text-sidebar-foreground lg:flex',
            hasCatalog ? 'w-[298px] xl:w-[310px]' : 'w-72 xl:w-80',
            className,
          )}
        >
          {renderNavigator(onSelect, searchInputRef)}
        </aside>
      )}
      <Drawer
        swipeDirection="left"
        open={mobileOpen}
        onOpenChange={onMobileOpenChange}
      >
        <DrawerPopup
          aria-label="Calculations navigation"
          className={cn('font-sans', hasCatalog && 'w-[min(92vw,21rem)]')}
        >
          <div className="flex h-12 shrink-0 items-center border-b border-sidebar-border px-3 pr-11">
            <DrawerTitle>
              {activeSurface ? activeSurface.label : 'Calculations'}
            </DrawerTitle>
          </div>
          <DrawerContent>
            {renderNavigator(
              (report) => {
                onSelect(report);
                onMobileOpenChange?.(false);
              },
              undefined,
              () => onMobileOpenChange?.(false),
            )}
          </DrawerContent>
        </DrawerPopup>
      </Drawer>
    </>
  );
}
