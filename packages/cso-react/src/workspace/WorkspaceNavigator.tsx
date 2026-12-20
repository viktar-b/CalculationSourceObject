'use client';

import {
  memo,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_GROUP_ID,
  filterAndGroupReports,
  hasMixedReportKinds,
  type ReportKindFilter,
  reportHashHref,
  type WorkspaceReportItem,
} from './navigation.ts';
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

export interface WorkspaceSidebarProps<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
> {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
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
  if (standards.length <= 2) return standards.join(' · ');
  return `${standards.slice(0, 2).join(' · ')} +${standards.length - 2}`;
}

interface SidebarReportRowProps {
  readonly report: WorkspaceReportItem;
  readonly active: boolean;
  readonly onActivate: (id: string) => void;
}

const SidebarReportRow = memo(function SidebarReportRow({
  report,
  active,
  onActivate,
}: SidebarReportRowProps) {
  const standards = standardsSummary(report.standards);
  return (
    <li>
      <a
        href={reportHashHref(report.id)}
        aria-current={active ? 'page' : undefined}
        onClick={(event) => {
          if (
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey
          ) {
            event.preventDefault();
            onActivate(report.id);
          }
        }}
        className={cn(
          'group/item flex flex-col gap-0.5 border-l-2 px-2.5 py-1.5 text-xs transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 focus-visible:ring-inset',
          active
            ? 'border-sidebar-primary bg-sidebar-accent font-medium text-sidebar-accent-foreground'
            : 'border-transparent text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
        )}
      >
        <span className="flex items-start justify-between gap-1.5">
          <span className="min-w-0 flex-1 leading-snug">{report.title}</span>
          {report.kind === 'shared' && (
            <span className="mt-0.5 shrink-0 border border-sidebar-border bg-background/70 px-1 py-px text-[9px] font-medium tracking-wider text-muted-foreground uppercase">
              shared
            </span>
          )}
        </span>
        {standards && (
          <span className="truncate text-[10px] leading-tight text-muted-foreground">
            {standards}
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

function NavigatorList<Report extends WorkspaceReportItem>({
  reports,
  selected,
  onSelect,
  searchInputRef,
}: {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<ReportKindFilter>('all');
  const [userOpenGroups, setUserOpenGroups] = useState<string[]>(() => {
    const activeGroup = reportGroupKey(selected);
    return activeGroup ? [activeGroup] : [];
  });
  const searchId = useId();
  const showKindChips = useMemo(() => hasMixedReportKinds(reports), [reports]);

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

  return (
    <nav aria-label="Calculations" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-sidebar-border px-3 py-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Filter calculations..."
            aria-label="Filter calculations"
            className="h-8 bg-background pl-8 pr-7 text-xs [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
            >
              <CloseIcon className="size-3.5" />
            </button>
          )}
        </div>

        {showKindChips && (
          <fieldset className="grid grid-cols-3 border border-sidebar-border bg-background/60 p-0.5 text-[11px]">
            <legend className="sr-only">Filter by calculation kind</legend>
            {kindFilters.map((option) => {
              const active = kindFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setKindFilter(option.value)}
                  className={cn(
                    'cursor-pointer px-2 py-1 text-center transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60',
                    active
                      ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                      : 'text-muted-foreground hover:text-sidebar-foreground',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </fieldset>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
          <span>
            {isFiltering
              ? `${filteredCount} of ${reports.length} ${reports.length === 1 ? 'calculation' : 'calculations'}`
              : `${reports.length} ${reports.length === 1 ? 'calculation' : 'calculations'}`}
          </span>
        </div>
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
              >
                {groups.map((group) => (
                  <AccordionItem key={group.value} value={group.value}>
                    <AccordionHeader>
                      <AccordionTrigger>
                        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform duration-150 group-data-panel-open:rotate-90" />
                        <span className="min-w-0 flex-1 truncate">
                          {group.label}
                        </span>
                        <span className="shrink-0 bg-sidebar-accent/80 px-1.5 py-px text-[10px] font-normal text-muted-foreground tabular-nums">
                          {group.items.length}
                        </span>
                      </AccordionTrigger>
                    </AccordionHeader>
                    <AccordionPanel>
                      <ul className="space-y-0.5 px-2 pb-2">
                        {group.items.map((report) => (
                          <SidebarReportRow
                            key={report.id}
                            report={report}
                            active={report.id === selected?.id}
                            onActivate={handleActivate}
                          />
                        ))}
                      </ul>
                    </AccordionPanel>
                  </AccordionItem>
                ))}
              </Accordion>
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
    </nav>
  );
}

export function WorkspaceSidebar<
  Report extends WorkspaceReportItem = WorkspaceReportItem,
>({
  reports,
  selected,
  onSelect,
  open = true,
  mobileOpen = false,
  onMobileOpenChange,
  searchInputRef,
  className,
}: WorkspaceSidebarProps<Report>) {
  return (
    <>
      {open && (
        <aside
          aria-label="Calculation catalog"
          className={cn(
            'cso-workspace-sidebar hidden h-full w-72 shrink-0 flex-col border-r border-sidebar-border bg-sidebar font-mono text-sidebar-foreground lg:flex xl:w-80',
            className,
          )}
        >
          <NavigatorList
            reports={reports}
            selected={selected}
            onSelect={onSelect}
            searchInputRef={searchInputRef}
          />
        </aside>
      )}
      <Drawer
        swipeDirection="left"
        open={mobileOpen}
        onOpenChange={onMobileOpenChange}
      >
        <DrawerPopup aria-label="Calculations navigation">
          <div className="flex h-12 shrink-0 items-center border-b border-sidebar-border px-3 pr-11">
            <DrawerTitle>Calculations</DrawerTitle>
          </div>
          <DrawerContent>
            <NavigatorList
              reports={reports}
              selected={selected}
              onSelect={(report) => {
                onSelect(report);
                onMobileOpenChange?.(false);
              }}
            />
          </DrawerContent>
        </DrawerPopup>
      </Drawer>
    </>
  );
}
