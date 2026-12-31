'use client';

import {
  Fragment,
  memo,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  effectiveReportKind,
  filterAndGroupReports,
  hasMixedReportKinds,
  type ReportKindFilter,
  reportHashHref,
  reportSearchableText,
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

export interface WorkspaceNavItem<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly report: Report;
  /** Clean de-noised label displayed inside its group or section. Defaults to `report.shortTitle ?? report.title`. */
  readonly label?: string;
  /** Optional non-collapsible uppercase micro-label rendered above the first item of each contiguous run. */
  readonly subGroup?: string;
  /** Render a subtle hairline divider before this item when not already preceded by a subGroup header. */
  readonly separatorBefore?: boolean;
  /** Optional compact right-aligned badge (e.g. an active regional override marker). */
  readonly badge?: string;
  /** Visual emphasis for `badge`: `'accent'` highlights active overrides, `'muted'` stays quiet. */
  readonly badgeTone?: 'accent' | 'muted';
  /** Optional href override for this item. Defaults to `buildReportHref(report)`. */
  readonly href?: string;
  /** Optional extra searchable terms matched by the built-in search fallback. */
  readonly searchText?: string;
  /** Optional secondary metadata shown in built-in search results. */
  readonly searchSubtext?: string;
  /** Optional custom click handler replacing default report selection. */
  readonly onSelect?: () => void;
}

export interface WorkspaceNavGroup<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  /** Stable key for accordion open/closed state. */
  readonly id: string;
  /** Human-readable group heading. */
  readonly label: string;
  /** Optional icon rendered before the group label. */
  readonly icon?: ReactNode;
  /** Optional compact right-aligned badge on the group header. */
  readonly badge?: string;
  /** Visual emphasis for `badge`. */
  readonly badgeTone?: 'accent' | 'muted';
  /** Report items belonging to this group. */
  readonly items: readonly WorkspaceNavItem<Report>[];
}

export interface WorkspaceNavTreeSection<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  /** Stable key for top-level collapsible section state. */
  readonly id: string;
  /** Collapsible section heading. */
  readonly label: string;
  /** Whether expanded initially. Defaults to `true`. */
  readonly defaultOpen?: boolean;
  /** Optional explicit item count displayed on the section header. */
  readonly count?: number;
  /** Nested accordion groups inside this collapsible section. */
  readonly groups?: readonly WorkspaceNavGroup<Report>[];
  /** Direct flat report items inside this collapsible section. */
  readonly items?: readonly WorkspaceNavItem<Report>[];
}

export interface WorkspaceNavSearchResult {
  readonly id: string;
  readonly label: string;
  readonly href?: string;
  readonly badge?: string;
  readonly badgeTone?: 'accent' | 'muted';
  readonly subtext?: string;
  readonly active?: boolean;
  readonly title?: string;
  readonly onSelect: () => void;
}

export interface WorkspaceNavSearchGroup {
  readonly id: string;
  readonly label: string;
  readonly count?: number;
  readonly items: readonly WorkspaceNavSearchResult[];
}

export interface WorkspaceSurfaceSidebarContext {
  readonly closeMobileNav: () => void;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  readonly searchQuery: string;
  readonly setSearchQuery: (query: string) => void;
}

interface WorkspaceNavSectionBase {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly railCode: string;
  readonly code?: string;
  readonly count?: number;
  readonly pinnedBottom?: boolean;
  /** Optional parent section ID to group this rail item inside its parent's rail pill. */
  readonly parentId?: string;
  /** Optional custom header content rendered above the search bar in the main sidebar panel. */
  readonly headerSlot?: ReactNode;
  /** Optional placeholder for the sidebar search input. */
  readonly searchPlaceholder?: string;
  /** Optional custom search handler returning grouped results across the whole workspace. */
  readonly search?: (query: string) => readonly WorkspaceNavSearchGroup[];
}

export interface WorkspaceReportsNavSection<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> extends WorkspaceNavSectionBase {
  readonly kind: 'reports';
  /** Optional collapsible top-level sections containing nested groups and/or direct items. */
  readonly treeSections?: readonly WorkspaceNavTreeSection<Report>[];
  /** Optional direct accordion groups when collapsible top-level sections are not needed. */
  readonly groups?: readonly WorkspaceNavGroup<Report>[];
  /** Optional footer slot rendered below the scroller (e.g. governing standards). */
  readonly footerSlot?: ReactNode;
  /** Optional custom breadcrumb text for a selected report owned by this section. */
  readonly getReportBreadcrumb?: (report: Report) => string | undefined;
  /** Optional ownership predicate used to auto-select this section when a report route activates. */
  readonly ownsReport?: (report: Report) => boolean;
  /** Enable All / Reports / Shared kind filter tabs when mixed report kinds exist. */
  readonly showKindTabs?: boolean;
}

export interface WorkspaceSurfaceNavSection extends WorkspaceNavSectionBase {
  readonly kind: 'surface';
  /** Optional navigation href rendered as a native `<a href>` on the rail button. */
  readonly href?: string;
  /** Optional breadcrumb text displayed in the persistent top bar while active. */
  readonly breadcrumb?: string;
  /** Optional active title displayed after the breadcrumb in the persistent top bar while active. */
  readonly title?: string;
  /** Optional right-side toolbar actions rendered in the persistent top bar while active. */
  readonly headerActions?: ReactNode;
  /** Content rendered inside the sidebar body while active. */
  readonly renderSidebar: (
    context: WorkspaceSurfaceSidebarContext,
  ) => ReactNode;
  /** Main workspace canvas rendered inside CalculationWorkspace while active. */
  readonly renderMain: () => ReactNode;
}

export type WorkspaceNavSection<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> = WorkspaceReportsNavSection<Report> | WorkspaceSurfaceNavSection;

export interface WorkspaceSidebarProps<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  /** Optional href builder for report navigation links. Defaults to `#<report.id>`. */
  readonly buildReportHref?: (report: Report) => string;
  /** Optional declarative navigation sections (reports trees and custom surfaces). Omit for zero-config auto-grouping. */
  readonly sections?: readonly WorkspaceNavSection<Report>[];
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

const SIDEBAR_SCROLLER_CLASS =
  'min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable]';

const TITLE_WRAP_CLASS =
  'min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] line-clamp-2';

const kindFilters: readonly {
  readonly value: ReportKindFilter;
  readonly label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'report', label: 'Reports' },
  { value: 'shared', label: 'Shared' },
];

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

function treeSectionItemCount<Report extends WorkspaceReportItem>(
  section: WorkspaceNavTreeSection<Report>,
): number {
  if (section.count !== undefined) return section.count;
  const groupTotal = (section.groups ?? []).reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
  return groupTotal + (section.items?.length ?? 0);
}

function reportsSectionItemCount<Report extends WorkspaceReportItem>(
  section: WorkspaceReportsNavSection<Report>,
): number {
  if (section.count !== undefined) return section.count;
  if (section.treeSections) {
    return section.treeSections.reduce(
      (sum, tree) => sum + treeSectionItemCount(tree),
      0,
    );
  }
  return (section.groups ?? []).reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
}

function treeSectionContainsReport<Report extends WorkspaceReportItem>(
  tree: WorkspaceNavTreeSection<Report>,
  reportId: string | undefined,
): boolean {
  if (!reportId) return false;
  if (tree.items?.some((item) => item.report.id === reportId)) return true;
  return (
    tree.groups?.some((group) =>
      group.items.some((item) => item.report.id === reportId),
    ) ?? false
  );
}

function reportsSectionContainsReport<Report extends WorkspaceReportItem>(
  section: WorkspaceReportsNavSection<Report>,
  report: Report | undefined,
): boolean {
  if (!report) return false;
  if (section.ownsReport) return section.ownsReport(report);
  if (section.treeSections) {
    return section.treeSections.some((tree) =>
      treeSectionContainsReport(tree, report.id),
    );
  }
  return (
    section.groups?.some((group) =>
      group.items.some((item) => item.report.id === report.id),
    ) ?? false
  );
}

function findContainingLocation<Report extends WorkspaceReportItem>(
  section: WorkspaceReportsNavSection<Report>,
  reportId: string | undefined,
): { readonly treeSectionId?: string; readonly groupId?: string } {
  if (!reportId) return {};
  if (section.treeSections) {
    for (const tree of section.treeSections) {
      if (tree.items?.some((item) => item.report.id === reportId)) {
        return { treeSectionId: tree.id };
      }
      for (const group of tree.groups ?? []) {
        if (group.items.some((item) => item.report.id === reportId)) {
          return { treeSectionId: tree.id, groupId: group.id };
        }
      }
    }
  }
  for (const group of section.groups ?? []) {
    if (group.items.some((item) => item.report.id === reportId)) {
      return { groupId: group.id };
    }
  }
  return {};
}

function firstGroupIdInSection<Report extends WorkspaceReportItem>(
  section: WorkspaceReportsNavSection<Report>,
  openTreeIds: ReadonlySet<string>,
): string | undefined {
  if (section.treeSections) {
    for (const tree of section.treeSections) {
      if (!openTreeIds.has(tree.id)) continue;
      if (tree.groups && tree.groups.length > 0) {
        return tree.groups[0].id;
      }
    }
    for (const tree of section.treeSections) {
      if (tree.groups && tree.groups.length > 0) {
        return tree.groups[0].id;
      }
    }
  }
  return section.groups?.[0]?.id;
}

interface NavRowProps {
  readonly href?: string;
  readonly label: string;
  readonly title?: string;
  readonly badge?: string;
  readonly badgeTone?: 'accent' | 'muted';
  readonly subtext?: string;
  readonly active: boolean;
  readonly onActivate: () => void;
}

const NavRow = memo(function NavRow({
  href,
  label,
  title,
  badge,
  badgeTone = 'muted',
  subtext,
  active,
  onActivate,
}: NavRowProps) {
  const rowClassName = cn(
    'flex w-full min-w-0 cursor-pointer select-none flex-col justify-center rounded-r-md border-l-2 py-1 pl-2 pr-1.5 text-left text-xs leading-snug transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 focus-visible:ring-inset',
    active
      ? 'border-sidebar-primary bg-sidebar-primary/10 font-medium text-sidebar-foreground'
      : 'border-transparent text-muted-foreground hover:border-sidebar-border hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
  );

  const inner = (
    <>
      <span className="flex w-full min-w-0 items-start justify-between gap-1.5">
        <span className={TITLE_WRAP_CLASS}>{label}</span>
        {badge && (
          <span
            className={cn(
              'mt-0.5 shrink-0 rounded px-1 py-px font-mono text-[9.5px] leading-none tabular-nums',
              badgeTone === 'accent'
                ? 'border border-sidebar-primary/50 font-semibold text-sidebar-primary'
                : active
                  ? 'text-sidebar-primary'
                  : 'text-muted-foreground/75',
            )}
          >
            {badge}
          </span>
        )}
      </span>
      {subtext && (
        <span className="mt-0.5 block w-full min-w-0 max-w-full truncate font-mono text-[10px] leading-tight text-muted-foreground/80">
          {subtext}
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <li className="min-w-0">
        <a
          href={href}
          draggable={false}
          aria-current={active ? 'page' : undefined}
          title={title ?? label}
          onClick={(event) => {
            if (isPlainLeftClick(event)) {
              event.preventDefault();
              onActivate();
            }
          }}
          className={rowClassName}
        >
          {inner}
        </a>
      </li>
    );
  }

  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        title={title ?? label}
        onClick={onActivate}
        className={rowClassName}
      >
        {inner}
      </button>
    </li>
  );
});

interface WorkspaceRailProps<Report extends WorkspaceReportItem> {
  readonly sections: readonly WorkspaceNavSection<Report>[];
  readonly activeSectionId: string;
  readonly onSelectSection: (section: WorkspaceNavSection<Report>) => void;
}

function WorkspaceRail<Report extends WorkspaceReportItem>({
  sections,
  activeSectionId,
  onSelectSection,
}: WorkspaceRailProps<Report>) {
  const layout = useMemo(() => {
    const byId = new Map(sections.map((section) => [section.id, section]));
    const childrenByParent = new Map<string, WorkspaceNavSection<Report>[]>();
    const topItems: WorkspaceNavSection<Report>[] = [];
    const bottomItems: WorkspaceNavSection<Report>[] = [];

    for (const section of sections) {
      if (section.parentId && byId.has(section.parentId)) {
        let bucket = childrenByParent.get(section.parentId);
        if (!bucket) {
          bucket = [];
          childrenByParent.set(section.parentId, bucket);
        }
        bucket.push(section);
      } else if (section.pinnedBottom) {
        bottomItems.push(section);
      } else {
        topItems.push(section);
      }
    }

    return { childrenByParent, topItems, bottomItems };
  }, [sections]);

  function renderRailControl(section: WorkspaceNavSection<Report>) {
    const isActive = section.id === activeSectionId;
    const count =
      section.kind === 'reports'
        ? reportsSectionItemCount(section)
        : section.count;
    const codeSuffix = section.code ? ` (${section.code})` : '';
    const countSuffix = count !== undefined ? ` (${count})` : '';
    const title = `${section.label}${codeSuffix}${count !== undefined ? ` · ${count}` : ''}`;
    const ariaLabel = `${section.label}${codeSuffix}${countSuffix}`;

    const buttonClassName = cn(
      'flex w-full min-w-0 shrink-0 cursor-pointer select-none flex-col items-center justify-center gap-0.5 rounded-[6px] border px-0.5 py-[5px] transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/70',
      isActive
        ? 'border-sidebar-primary/45 bg-sidebar-primary/12 text-sidebar-primary shadow-2xs'
        : 'border-transparent bg-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
    );

    const content = (
      <>
        <span
          className={cn(
            'font-mono text-[11px] leading-[1.05] tracking-tight',
            isActive ? 'font-bold text-sidebar-primary' : 'font-semibold',
          )}
        >
          {section.railCode}
        </span>
        <span className="max-w-full truncate text-[8.5px] leading-[1.05] opacity-90">
          {section.shortLabel}
        </span>
      </>
    );

    if (section.kind === 'surface' && section.href) {
      return (
        <a
          key={section.id}
          href={section.href}
          draggable={false}
          data-slot="rail-section-button"
          data-section-id={section.id}
          aria-current={isActive ? 'page' : undefined}
          aria-label={ariaLabel}
          title={title}
          onClick={(event) => {
            if (isPlainLeftClick(event)) {
              event.preventDefault();
              onSelectSection(section);
            }
          }}
          className={buttonClassName}
        >
          {content}
        </a>
      );
    }

    return (
      <button
        key={section.id}
        type="button"
        data-slot="rail-section-button"
        data-section-id={section.id}
        aria-pressed={isActive}
        aria-label={ariaLabel}
        title={title}
        onClick={() => onSelectSection(section)}
        className={buttonClassName}
      >
        {content}
      </button>
    );
  }

  function renderRailEntry(section: WorkspaceNavSection<Report>) {
    const children = layout.childrenByParent.get(section.id);
    if (!children || children.length === 0) {
      return renderRailControl(section);
    }

    return (
      <div
        key={`group:${section.id}`}
        data-slot="rail-section-group"
        data-section-id={section.id}
        className="flex w-full min-w-0 flex-col items-center gap-0.5 rounded-[9px] border border-sidebar-border/80 bg-background/60 px-0.5 py-[3px] dark:bg-sidebar-accent/35"
      >
        {renderRailControl(section)}
        {children.map((child) => (
          <div
            key={`child:${child.id}`}
            className="flex w-full min-w-0 flex-col items-center gap-0.5"
          >
            <span
              aria-hidden="true"
              className="my-px h-px w-[22px] bg-sidebar-border/80"
            />
            {renderRailControl(child)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label="Workspace sections"
      aria-orientation="vertical"
      data-slot="workspace-rail"
      className="flex w-[46px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar py-2"
    >
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden px-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {layout.topItems.map(renderRailEntry)}
      </div>
      {layout.bottomItems.length > 0 && (
        <div className="mt-1.5 flex w-full shrink-0 flex-col items-center gap-1 border-t border-sidebar-border/80 px-[3px] pt-1.5">
          {layout.bottomItems.map(renderRailEntry)}
        </div>
      )}
    </div>
  );
}

interface NavigatorPaneProps<Report extends WorkspaceReportItem> {
  readonly sections: readonly WorkspaceNavSection<Report>[];
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly activeSurfaceId?: string;
  readonly onSelect: (report: Report) => void;
  readonly onSelectSurface?: (surfaceId: string | undefined) => void;
  readonly onCloseMobileNav?: () => void;
  readonly buildReportHref: (report: Report) => string;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  readonly showRail: boolean;
}

function NavigatorPane<Report extends WorkspaceReportItem>({
  sections,
  reports,
  selected,
  activeSurfaceId,
  onSelect,
  onSelectSurface,
  onCloseMobileNav,
  buildReportHref,
  searchInputRef,
  showRail,
}: NavigatorPaneProps<Report>) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<ReportKindFilter>('all');

  const reportSections = useMemo(
    () =>
      sections.filter(
        (section): section is WorkspaceReportsNavSection<Report> =>
          section.kind === 'reports',
      ),
    [sections],
  );

  const activeSurface = useMemo(
    () =>
      activeSurfaceId
        ? sections.find(
            (section): section is WorkspaceSurfaceNavSection =>
              section.kind === 'surface' && section.id === activeSurfaceId,
          )
        : undefined,
    [activeSurfaceId, sections],
  );

  const owningReportSection = useMemo(
    () =>
      selected
        ? reportSections.find((section) =>
            reportsSectionContainsReport(section, selected),
          )
        : undefined,
    [reportSections, selected],
  );

  const [activeReportSectionId, setActiveReportSectionId] = useState<string>(
    () => owningReportSection?.id ?? reportSections[0]?.id ?? '',
  );

  const resolvedReportSection =
    reportSections.find((section) => section.id === activeReportSectionId) ??
    owningReportSection ??
    reportSections[0];

  const activeSection: WorkspaceNavSection<Report> | undefined =
    activeSurface ?? resolvedReportSection ?? sections[0];

  const [openTreeSections, setOpenTreeSections] = useState<ReadonlySet<string>>(
    () => {
      const initial = new Set<string>();
      for (const section of reportSections) {
        for (const tree of section.treeSections ?? []) {
          if (tree.defaultOpen !== false) {
            initial.add(tree.id);
          }
        }
      }
      return initial;
    },
  );

  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    if (!resolvedReportSection) return [];
    const loc = findContainingLocation(resolvedReportSection, selected?.id);
    const defaultOpenTreeIds = new Set(
      (resolvedReportSection.treeSections ?? [])
        .filter((tree) => tree.defaultOpen !== false)
        .map((tree) => tree.id),
    );
    if (
      loc.groupId &&
      (!loc.treeSectionId || defaultOpenTreeIds.has(loc.treeSectionId))
    ) {
      return [loc.groupId];
    }
    const first = firstGroupIdInSection(
      resolvedReportSection,
      defaultOpenTreeIds,
    );
    return first ? [first] : [];
  });

  const knownTreeSectionIdsRef = useRef<Set<string>>(
    new Set(
      reportSections.flatMap((section) =>
        (section.treeSections ?? []).map((tree) => tree.id),
      ),
    ),
  );

  useEffect(() => {
    const newDefaultOpen: string[] = [];
    for (const section of reportSections) {
      for (const tree of section.treeSections ?? []) {
        if (!knownTreeSectionIdsRef.current.has(tree.id)) {
          knownTreeSectionIdsRef.current.add(tree.id);
          if (tree.defaultOpen !== false) {
            newDefaultOpen.push(tree.id);
          }
        }
      }
    }
    if (newDefaultOpen.length > 0) {
      setOpenTreeSections((previous) => {
        const next = new Set(previous);
        for (const id of newDefaultOpen) next.add(id);
        return next;
      });
    }
  }, [reportSections]);

  const previousSelectedIdRef = useRef<string | undefined>(selected?.id);
  const owningReportSectionRef = useRef(owningReportSection);
  owningReportSectionRef.current = owningReportSection;
  const owningReportSectionId = owningReportSection?.id;
  const explicitRailSectionRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const prevId = previousSelectedIdRef.current;
    const nextId = selected?.id;
    const section = owningReportSectionRef.current;
    previousSelectedIdRef.current = nextId;
    if (!nextId || !section) return;

    const isReportChanged = prevId !== nextId;
    if (isReportChanged) {
      if (explicitRailSectionRef.current !== undefined) {
        explicitRailSectionRef.current = undefined;
      } else {
        setActiveReportSectionId(section.id);
      }
    }

    const loc = findContainingLocation(section, nextId);
    const isSubsequentSelection = prevId !== undefined && isReportChanged;

    if (loc.treeSectionId) {
      const targetTree = section.treeSections?.find(
        (tree) => tree.id === loc.treeSectionId,
      );
      if (isSubsequentSelection || targetTree?.defaultOpen !== false) {
        setOpenTreeSections((previous) => {
          if (previous.has(loc.treeSectionId as string)) return previous;
          const next = new Set(previous);
          next.add(loc.treeSectionId as string);
          return next;
        });
      }
    }

    if (loc.groupId) {
      const targetTree = loc.treeSectionId
        ? section.treeSections?.find((tree) => tree.id === loc.treeSectionId)
        : undefined;
      if (
        isSubsequentSelection ||
        !targetTree ||
        targetTree.defaultOpen !== false
      ) {
        setOpenGroups((previous) =>
          previous.includes(loc.groupId as string)
            ? previous
            : [...previous, loc.groupId as string],
        );
      } else {
        setOpenGroups((previous) => {
          if (previous.length > 0) return previous;
          const defaultOpenIds = new Set(
            (section.treeSections ?? [])
              .filter((tree) => tree.defaultOpen !== false)
              .map((tree) => tree.id),
          );
          const first = firstGroupIdInSection(section, defaultOpenIds);
          return first ? [first] : previous;
        });
      }
    }
  }, [owningReportSectionId, selected?.id]);

  // Clear any pending surface-exit rail override once the surface closes so later report selections sync normally.
  useEffect(() => {
    if (!activeSurface) {
      explicitRailSectionRef.current = undefined;
    }
  }, [activeSurface?.id]);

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

  const showKindTabs =
    activeSection?.kind === 'reports' && Boolean(activeSection.showKindTabs);
  const isKindFiltered = showKindTabs && kindFilter !== 'all';

  const activateReportItem = (item: WorkspaceNavItem<Report>) => {
    if (item.onSelect) {
      item.onSelect();
      onCloseMobileNav?.();
      return;
    }
    onSelect(item.report);
    onCloseMobileNav?.();
  };

  const builtInSearchGroups = useMemo<
    readonly WorkspaceNavSearchGroup[]
  >(() => {
    if (!isSearching || activeSection?.search) return [];

    const activeSectionId =
      activeSection?.kind === 'reports' ? activeSection.id : undefined;
    const currentItems: WorkspaceNavSearchResult[] = [];
    const otherItems: WorkspaceNavSearchResult[] = [];

    const collectFromSection = (
      section: WorkspaceReportsNavSection<Report>,
    ) => {
      const target = section.id === activeSectionId ? currentItems : otherItems;
      const emitItem = (item: WorkspaceNavItem<Report>, groupLabel: string) => {
        if (isKindFiltered && effectiveReportKind(item.report) !== kindFilter) {
          return;
        }
        const label = item.label ?? item.report.shortTitle ?? item.report.title;
        const haystack = [
          reportSearchableText(item.report),
          label,
          groupLabel,
          item.badge,
          item.searchText,
          section.label,
          section.code,
          section.railCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!queryTokens.every((token) => haystack.includes(token))) return;

        const matchedStd = matchedStandardsForQuery(
          item.report,
          queryTokens,
          `${label} ${groupLabel}`,
        );
        const baseSubtext = item.searchSubtext ?? groupLabel;
        const subtext = matchedStd
          ? baseSubtext
            ? `${baseSubtext} · ${matchedStd}`
            : matchedStd
          : baseSubtext;

        target.push({
          id: `${section.id}:${item.report.id}`,
          label,
          href: item.href ?? buildReportHref(item.report),
          badge:
            section.id === activeSectionId
              ? item.badge
              : (item.badge ?? section.railCode),
          badgeTone: item.badgeTone,
          subtext,
          active: !activeSurface && item.report.id === selected?.id,
          title: reportTooltip(item.report),
          onSelect: () => {
            setActiveReportSectionId(section.id);
            activateReportItem(item);
          },
        });
      };

      for (const tree of section.treeSections ?? []) {
        for (const group of tree.groups ?? []) {
          for (const item of group.items) emitItem(item, group.label);
        }
        for (const item of tree.items ?? []) emitItem(item, tree.label);
      }
      for (const group of section.groups ?? []) {
        for (const item of group.items) emitItem(item, group.label);
      }
    };

    for (const section of reportSections) {
      collectFromSection(section);
    }

    const groups: WorkspaceNavSearchGroup[] = [];
    if (currentItems.length > 0) {
      groups.push({
        id: 'current',
        label:
          otherItems.length > 0 && activeSection
            ? activeSection.label
            : 'Matching calculations',
        items: currentItems,
      });
    }
    if (otherItems.length > 0) {
      groups.push({
        id: 'other',
        label: 'Other sections',
        items: otherItems,
      });
    }
    return groups;
  }, [
    activeSection,
    activeSurface,
    buildReportHref,
    isKindFiltered,
    isSearching,
    kindFilter,
    queryTokens,
    reportSections,
    selected?.id,
  ]);

  const searchGroups = useMemo<readonly WorkspaceNavSearchGroup[]>(() => {
    if (!isSearching) return [];
    if (activeSection?.search) {
      return activeSection.search(query);
    }
    return builtInSearchGroups;
  }, [activeSection, builtInSearchGroups, isSearching, query]);

  const totalSearchMatches = useMemo(
    () => searchGroups.reduce((sum, group) => sum + group.items.length, 0),
    [searchGroups],
  );

  function handleSelectSection(section: WorkspaceNavSection<Report>) {
    if (section.kind === 'surface') {
      explicitRailSectionRef.current = undefined;
      onSelectSurface?.(section.id);
      return;
    }
    if (activeSurface) {
      explicitRailSectionRef.current = section.id;
      onSelectSurface?.(undefined);
    }
    setActiveReportSectionId(section.id);
    setOpenGroups((previous) => {
      const sectionGroupIds = [
        ...(section.treeSections ?? []).flatMap((tree) =>
          (tree.groups ?? []).map((group) => group.id),
        ),
        ...(section.groups ?? []).map((group) => group.id),
      ];
      if (sectionGroupIds.some((id) => previous.includes(id))) {
        return previous;
      }
      const loc = findContainingLocation(section, selected?.id);
      const first =
        loc.groupId ?? firstGroupIdInSection(section, openTreeSections);
      return first ? [...previous, first] : previous;
    });
  }

  function toggleTreeSection(treeId: string) {
    setOpenTreeSections((previous) => {
      const next = new Set(previous);
      if (next.has(treeId)) next.delete(treeId);
      else next.add(treeId);
      return next;
    });
  }

  function renderNavItems(
    items: readonly WorkspaceNavItem<Report>[],
    listClassName: string,
  ) {
    let previousSubGroup: string | undefined;
    return (
      <ul className={listClassName}>
        {items.map((item, index) => {
          const nextSubGroup = item.subGroup?.trim() || undefined;
          const showSubGroupHeader =
            nextSubGroup !== undefined && nextSubGroup !== previousSubGroup;
          previousSubGroup = nextSubGroup;
          const showSeparator =
            Boolean(item.separatorBefore) && index > 0 && !showSubGroupHeader;
          return (
            <Fragment key={item.report.id}>
              {showSubGroupHeader && (
                <li
                  role="presentation"
                  data-slot="nav-subgroup-label"
                  className={cn(
                    'min-w-0 truncate pl-2 pr-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/75 uppercase select-none',
                    index > 0
                      ? 'mt-1.5 border-t border-sidebar-border/60 pt-1.5 pb-0.5'
                      : 'pt-0.5 pb-0.5',
                  )}
                >
                  {nextSubGroup}
                </li>
              )}
              {showSeparator && (
                <li
                  role="presentation"
                  aria-hidden="true"
                  data-slot="nav-item-separator"
                  className="my-1 ml-2 mr-1.5 list-none"
                >
                  <hr className="border-0 border-t border-sidebar-border/75" />
                </li>
              )}
              <NavRow
                href={item.href ?? buildReportHref(item.report)}
                label={item.label ?? item.report.shortTitle ?? item.report.title}
                title={reportTooltip(item.report)}
                badge={item.badge}
                badgeTone={item.badgeTone}
                active={!activeSurface && item.report.id === selected?.id}
                onActivate={() => activateReportItem(item)}
              />
            </Fragment>
          );
        })}
      </ul>
    );
  }

  function renderGroupAccordion(
    groups: readonly WorkspaceNavGroup<Report>[],
    className?: string,
  ) {
    const filteredGroups = isKindFiltered
      ? groups
          .map((group) => ({
            ...group,
            items: group.items.filter(
              (item) => effectiveReportKind(item.report) === kindFilter,
            ),
          }))
          .filter((group) => group.items.length > 0)
      : groups;

    if (filteredGroups.length === 0) {
      return (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <p className="text-xs text-muted-foreground">
            No matching calculations.
          </p>
          {isKindFiltered && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setKindFilter('all')}
            >
              Clear filters
            </Button>
          )}
        </div>
      );
    }

    const effectiveOpen = isKindFiltered
      ? filteredGroups.map((group) => group.id)
      : openGroups;

    return (
      <Accordion
        multiple
        hiddenUntilFound
        value={effectiveOpen}
        onValueChange={(next) => {
          if (!isKindFiltered) {
            setOpenGroups(next);
          }
        }}
        className={cn('min-w-0', className)}
      >
        {filteredGroups.map((group) => {
          const containsActive = group.items.some(
            (item) => item.report.id === selected?.id,
          );
          const isOpen = effectiveOpen.includes(group.id);
          return (
            <AccordionItem
              key={group.id}
              value={group.id}
              className="min-w-0 border-b-0"
            >
              <AccordionHeader>
                <AccordionTrigger className="items-start px-2 py-1.5 text-xs font-medium tracking-normal text-sidebar-foreground/90 normal-case hover:bg-sidebar-accent/70">
                  <ChevronRightIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground/75 transition-transform duration-150 group-data-panel-open:rotate-90" />
                  {group.icon && (
                    <span
                      className={cn(
                        'mt-0.5 inline-flex size-3.5 shrink-0 items-center justify-center',
                        containsActive
                          ? 'text-sidebar-primary'
                          : 'text-muted-foreground/85',
                      )}
                    >
                      {group.icon}
                    </span>
                  )}
                  <span className={TITLE_WRAP_CLASS}>{group.label}</span>
                  {group.badge && (
                    <span
                      className={cn(
                        'mt-0.5 shrink-0 rounded px-1 py-px font-mono text-[9.5px] leading-none tabular-nums',
                        group.badgeTone === 'accent'
                          ? 'border border-sidebar-primary/50 font-semibold text-sidebar-primary'
                          : 'text-muted-foreground/75',
                      )}
                    >
                      {group.badge}
                    </span>
                  )}
                  {containsActive && !isOpen && (
                    <span
                      aria-hidden="true"
                      className="mt-1.5 size-1.5 shrink-0 rounded-full bg-sidebar-primary"
                    />
                  )}
                  <span className="mt-0.5 shrink-0 font-mono text-[10.5px] font-normal text-muted-foreground/75 tabular-nums">
                    {group.items.length}
                  </span>
                </AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel>
                {renderNavItems(
                  group.items,
                  'mb-1 ml-2.5 min-w-0 border-l border-sidebar-border/90 py-0.5 pr-1.5',
                )}
              </AccordionPanel>
            </AccordionItem>
          );
        })}
      </Accordion>
    );
  }

  const isBareSurface =
    activeSection?.kind === 'surface' &&
    activeSection.headerSlot === undefined &&
    activeSection.search === undefined;

  const searchPlaceholder =
    activeSection?.searchPlaceholder ?? 'Filter calculations…';

  return (
    <nav
      aria-label="Calculations"
      className="flex min-h-0 min-w-0 flex-1 overflow-hidden font-sans"
    >
      {showRail && activeSection && (
        <WorkspaceRail
          sections={sections}
          activeSectionId={activeSection.id}
          onSelectSection={handleSelectSection}
        />
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background/50 dark:bg-sidebar">
        {isBareSurface && activeSection.kind === 'surface' ? (
          activeSection.renderSidebar({
            closeMobileNav: () => onCloseMobileNav?.(),
            searchInputRef,
            searchQuery: query,
            setSearchQuery: setQuery,
          })
        ) : activeSection ? (
          <>
            <div className="min-w-0 shrink-0 border-b border-sidebar-border">
              {activeSection.headerSlot && (
                <div className="min-w-0 px-2.5 pt-2 pb-1.5">
                  {activeSection.headerSlot}
                </div>
              )}

              <div
                className={cn(
                  'min-w-0 px-2.5 pb-2',
                  !activeSection.headerSlot && 'pt-2.5',
                )}
              >
                <div className="relative min-w-0">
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
                        const first = searchGroups.find(
                          (group) => group.items.length > 0,
                        )?.items[0];
                        if (first) {
                          event.preventDefault();
                          first.onSelect();
                          onCloseMobileNav?.();
                        }
                      }
                    }}
                    placeholder={searchPlaceholder}
                    aria-label="Filter calculations"
                    className="h-7 w-full min-w-0 rounded-md border-sidebar-border/90 bg-background pl-7 pr-7 font-sans text-xs placeholder:text-muted-foreground/75 focus-visible:border-sidebar-primary/70 focus-visible:ring-1 focus-visible:ring-sidebar-primary/30 [&::-webkit-search-cancel-button]:hidden"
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
                  className="grid min-w-0 grid-cols-3 px-2"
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
                          'relative min-w-0 cursor-pointer truncate px-1.5 py-1.5 text-center text-[11.5px] font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60',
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

              {(isSearching || isKindFiltered) && (
                <div className="flex min-w-0 items-center justify-between gap-2 border-t border-sidebar-border/60 bg-sidebar-accent/35 px-3 py-1 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  <span className="min-w-0 truncate">
                    {isSearching
                      ? `${totalSearchMatches} ${totalSearchMatches === 1 ? 'match' : 'matches'}`
                      : `${reports.filter((report) => effectiveReportKind(report) === kindFilter).length} of ${reports.length}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setKindFilter('all');
                    }}
                    className="shrink-0 cursor-pointer font-sans text-[11px] font-medium text-sidebar-primary hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div
              data-slot="sidebar-scroller"
              className={SIDEBAR_SCROLLER_CLASS}
            >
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
                      onClick={() => {
                        setQuery('');
                        setKindFilter('all');
                      }}
                    >
                      Clear filter
                    </Button>
                  </div>
                ) : (
                  <div className="min-w-0 space-y-2.5 px-2 py-2">
                    {searchGroups.map((group, index) => (
                      <section
                        key={group.id}
                        aria-label={group.label}
                        className={cn(
                          'min-w-0',
                          index > 0 && 'border-t border-sidebar-border/80 pt-2',
                        )}
                      >
                        <div className="mb-1 flex min-w-0 items-center justify-between gap-2 px-1">
                          <span className="min-w-0 truncate font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                            {group.label}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/75 tabular-nums">
                            {group.count ?? group.items.length}
                          </span>
                        </div>
                        <ul className="min-w-0 space-y-0.5 border-l border-sidebar-border/80 pl-0">
                          {group.items.map((item) => (
                            <NavRow
                              key={item.id}
                              href={item.href}
                              label={item.label}
                              title={item.title ?? item.label}
                              badge={item.badge}
                              badgeTone={item.badgeTone}
                              subtext={item.subtext}
                              active={Boolean(item.active)}
                              onActivate={() => {
                                item.onSelect();
                                onCloseMobileNav?.();
                              }}
                            />
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                )
              ) : activeSection.kind === 'surface' ? (
                activeSection.renderSidebar({
                  closeMobileNav: () => onCloseMobileNav?.(),
                  searchInputRef,
                  searchQuery: query,
                  setSearchQuery: setQuery,
                })
              ) : activeSection.treeSections ? (
                <div className="min-w-0 space-y-0.5 px-1.5 py-1.5">
                  {activeSection.treeSections.map((tree) => {
                    const isOpen = openTreeSections.has(tree.id);
                    const count = treeSectionItemCount(tree);
                    const containsActive = treeSectionContainsReport(
                      tree,
                      selected?.id,
                    );
                    return (
                      <div
                        key={tree.id}
                        data-slot="tree-section"
                        data-tree-section-id={tree.id}
                        className="min-w-0"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          data-slot="tree-section-toggle"
                          data-tree-section-id={tree.id}
                          onClick={() => toggleTreeSection(tree.id)}
                          className="flex w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-md px-1.5 py-1.5 text-left font-mono text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase transition-colors outline-none hover:bg-sidebar-accent/70 hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-sidebar-ring/60"
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-1.5">
                            <ChevronRightIcon
                              className={cn(
                                'size-3 shrink-0 text-muted-foreground/80 transition-transform duration-150',
                                isOpen && 'rotate-90',
                              )}
                            />
                            <span className="min-w-0 truncate">
                              {tree.label}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {containsActive && !isOpen && (
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-sidebar-primary"
                              />
                            )}
                            <span className="font-mono text-[10.5px] font-normal text-muted-foreground/80 tabular-nums">
                              {count}
                            </span>
                          </span>
                        </button>

                        {isOpen && (
                          <div className="min-w-0 pb-1 pl-1">
                            {tree.groups &&
                              tree.groups.length > 0 &&
                              renderGroupAccordion(tree.groups)}
                            {tree.items &&
                              tree.items.length > 0 &&
                              renderNavItems(
                                tree.items,
                                'mb-1 ml-2.5 min-w-0 border-l border-sidebar-border/90 py-0.5 pr-1',
                              )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                renderGroupAccordion(activeSection.groups ?? [], 'px-1 py-1')
              )}
            </div>

            {activeSection.kind === 'reports' && activeSection.footerSlot && (
              <div className="min-w-0 shrink-0 border-t border-sidebar-border/80 bg-sidebar px-3 py-2">
                {activeSection.footerSlot}
              </div>
            )}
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
  sections: providedSections,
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

  const defaultSections = useMemo<
    readonly WorkspaceNavSection<Report>[]
  >(() => {
    if (providedSections !== undefined) return providedSections;
    const grouped = filterAndGroupReports(reports);
    const activeStandards = standardsSummary(selected?.standards);
    return [
      {
        kind: 'reports',
        id: 'default',
        label: 'Calculations',
        shortLabel: 'Calcs',
        railCode: 'All',
        showKindTabs: hasMixedReportKinds(reports),
        searchPlaceholder: 'Filter calculations...',
        groups: grouped.map((group) => {
          const mixed = hasMixedReportKinds(group.items);
          return {
            id: group.value,
            label: group.label,
            items: group.items.map((report) => ({
              report,
              badge:
                mixed && effectiveReportKind(report) === 'shared'
                  ? 'shared'
                  : undefined,
            })),
          };
        }),
        footerSlot: activeStandards ? (
          <div className="min-w-0" title={activeStandards}>
            <p className="font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              Governing standards
            </p>
            <p className="mt-0.5 min-w-0 truncate font-mono text-[10.5px] text-muted-foreground">
              {activeStandards}
            </p>
          </div>
        ) : undefined,
      },
    ];
  }, [providedSections, reports, selected?.standards]);

  const sections = providedSections ?? defaultSections;
  const showRail = providedSections !== undefined && sections.length > 1;
  const activeSurface = activeSurfaceId
    ? sections.find(
        (section): section is WorkspaceSurfaceNavSection =>
          section.kind === 'surface' && section.id === activeSurfaceId,
      )
    : undefined;

  const renderNavigator = (
    selectHandler: (report: Report) => void,
    inputRef?: RefObject<HTMLInputElement | null>,
    closeMobileNav?: () => void,
  ) => (
    <NavigatorPane
      sections={sections}
      reports={reports}
      selected={selected}
      activeSurfaceId={activeSurfaceId}
      onSelect={selectHandler}
      onSelectSurface={onSelectSurface}
      onCloseMobileNav={closeMobileNav}
      buildReportHref={resolveReportHref}
      searchInputRef={inputRef}
      showRail={showRail}
    />
  );

  return (
    <>
      {open && (
        <aside
          aria-label="Calculation catalog"
          className={cn(
            'cso-workspace-sidebar hidden h-full min-w-0 shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar font-sans text-sidebar-foreground lg:flex',
            showRail ? 'w-[296px]' : 'w-72',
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
          className="w-[min(88vw,20rem)] font-sans"
        >
          <div className="flex h-12 min-w-0 shrink-0 items-center border-b border-sidebar-border px-3 pr-11">
            <DrawerTitle className="min-w-0 truncate">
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
