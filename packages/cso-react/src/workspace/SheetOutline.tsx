'use client';

import { useEffect, useRef } from 'react';
import { isPlainLeftClick } from './router.ts';
import {
  KEY_RESULTS_OUTLINE_ID,
  type SheetOutlineEntry,
} from './sheet-outline.ts';
import { Button } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx';
import { ChevronDownIcon } from './ui/icons.tsx';

export interface SheetOutlineProps {
  readonly entries: readonly SheetOutlineEntry[];
  readonly activeId?: string;
  readonly onSelect: (id: string) => void;
  readonly buildHref?: (id: string) => string;
  readonly className?: string;
}

function defaultOutlineHref(id: string): string {
  const fragment = id === KEY_RESULTS_OUTLINE_ID ? 'cso-key-results' : id;
  return `#${encodeURIComponent(fragment)}`;
}

export interface SheetOutlineRailProps extends SheetOutlineProps {
  /**
   * - `'docked'`: full-height sibling pane beside `.cso-workspace-preview`
   *   (avoids `position: sticky` inside an `overflow-y: auto` scroller alongside
   *   a tall iframe, which triggers WebKit/Safari tile tearing).
   * - `'sticky'`: sticky right column for window-scrolling dropdown workspaces.
   */
  readonly layout?: 'docked' | 'sticky';
  /** Sticky offset when `layout="sticky"` (dropdown mode). */
  readonly stickyOffsetClassName?: string;
  /** Keep layout width reserved while hidden behind an open right-side drawer. */
  readonly obscured?: boolean;
}

const RAIL_INDENT_CLASS: readonly string[] = ['pl-2.5', 'pl-5', 'pl-7', 'pl-9'];

const MENU_INDENT_CLASS: readonly string[] = ['pl-2', 'pl-5', 'pl-8', 'pl-10'];

function indentClass(depth: number, scale: readonly string[]): string {
  const index = Math.min(scale.length - 1, Math.max(0, depth));
  return scale[index] ?? scale[0];
}

export function SheetOutlineRail({
  entries,
  activeId,
  onSelect,
  buildHref,
  layout = 'sticky',
  stickyOffsetClassName = 'top-0',
  obscured = false,
  className,
}: SheetOutlineRailProps) {
  const railRef = useRef<HTMLElement>(null);
  const activeItemRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    const link = activeItemRef.current;
    if (!rail || !link || obscured) return;
    // Scroll only the rail itself; calling scrollIntoView() would walk up to
    // `.cso-workspace-preview` and cancel smooth jumps to sheet sections.
    const railRect = rail.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    if (linkRect.top < railRect.top + 8) {
      rail.scrollTop -= railRect.top + 8 - linkRect.top;
    } else if (linkRect.bottom > railRect.bottom - 8) {
      rail.scrollTop += linkRect.bottom - (railRect.bottom - 8);
    }
  }, [activeId, obscured]);

  if (entries.length === 0) return null;

  const resolveHref = buildHref ?? defaultOutlineHref;

  return (
    <nav
      ref={railRef}
      id="sheet-outline-rail"
      aria-label="On this sheet"
      aria-hidden={obscured || undefined}
      className={cn(
        'cso-workspace-outline shrink-0 overflow-y-auto overscroll-contain font-sans text-xs',
        layout === 'docked'
          ? 'h-full w-60 px-3 py-6'
          : cn(
              'sticky max-h-[calc(100dvh-9.5rem)] w-56 self-start py-1',
              stickyOffsetClassName,
            ),
        obscured && 'invisible pointer-events-none',
        className,
      )}
    >
      <p className="mb-2 pl-2.5 font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
        On this sheet
      </p>
      <ol className="flex flex-col border-l border-border/80">
        {entries.map((entry) => {
          const isActive = entry.id === activeId;
          return (
            <li key={entry.id} className="min-w-0">
              <a
                ref={isActive ? activeItemRef : undefined}
                href={resolveHref(entry.id)}
                draggable={false}
                tabIndex={obscured ? -1 : undefined}
                aria-current={isActive ? 'location' : undefined}
                title={
                  entry.number ? `${entry.number} ${entry.title}` : entry.title
                }
                onClick={(event) => {
                  if (isPlainLeftClick(event)) {
                    event.preventDefault();
                    onSelect(entry.id);
                  }
                }}
                className={cn(
                  '-ml-px flex w-full cursor-pointer select-none items-baseline gap-1.5 border-l-2 py-1 pr-2 text-left leading-snug transition-colors',
                  indentClass(entry.depth, RAIL_INDENT_CLASS),
                  isActive
                    ? 'border-primary bg-primary/5 font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
                  entry.depth >= 2 && 'text-[11px]',
                )}
              >
                {entry.number && (
                  <span
                    className={cn(
                      'shrink-0 font-mono text-[10.5px] tabular-nums',
                      isActive ? 'text-primary' : 'text-muted-foreground/80',
                    )}
                  >
                    {entry.number}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                {entry.invocationId && (
                  <span
                    aria-hidden="true"
                    title={
                      entry.invocationLabel
                        ? `Reusable function: ${entry.invocationLabel}`
                        : 'Reusable function'
                    }
                    className={cn(
                      'shrink-0 font-serif text-[10px] italic leading-none',
                      isActive
                        ? 'text-primary'
                        : 'text-muted-foreground/75',
                    )}
                  >
                    f(x)
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function SheetOutlineMenu({
  entries,
  activeId,
  onSelect,
  buildHref,
  className,
}: SheetOutlineProps) {
  if (entries.length === 0) return null;

  const active = entries.find((entry) => entry.id === activeId) ?? entries[0];
  const sectionCount = entries.filter(
    (entry) => entry.kind === 'section',
  ).length;
  const resolveHref = buildHref ?? defaultOutlineHref;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <Button
            id="sheet-outline-trigger"
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Jump to section (${sectionCount} sections)`}
            className={cn(
              'h-7 max-w-[min(55vw,18rem)] justify-between gap-1.5 bg-background px-2 font-sans text-xs font-normal',
              className,
            )}
          />
        }
      >
        <span className="flex min-w-0 items-baseline gap-1.5 truncate">
          {active?.number && (
            <span className="shrink-0 font-mono text-[11px] font-medium text-primary tabular-nums">
              {active.number}
            </span>
          )}
          <span className="truncate text-foreground">
            {active?.title ?? 'Sections'}
          </span>
        </span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        id="sheet-outline-menu"
        align="start"
        sideOffset={6}
        className="max-h-80 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto bg-popover! p-1 font-sans"
      >
        <div className="mb-1 border-b px-2 py-1 font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          On this sheet ({sectionCount})
        </div>
        {entries.map((entry) => {
          const isActive = entry.id === activeId;
          return (
            <DropdownMenuItem
              key={entry.id}
              render={
                <a
                  href={resolveHref(entry.id)}
                  draggable={false}
                  onClick={(event) => {
                    if (isPlainLeftClick(event)) {
                      event.preventDefault();
                      onSelect(entry.id);
                    }
                  }}
                />
              }
              className={cn(
                'flex items-baseline gap-1.5 py-1.5 pr-2 text-xs leading-snug',
                indentClass(entry.depth, MENU_INDENT_CLASS),
                isActive && 'bg-accent font-medium text-accent-foreground',
                entry.depth >= 2 && 'text-[11px]',
              )}
            >
              {entry.number && (
                <span
                  className={cn(
                    'shrink-0 font-mono text-[10.5px] tabular-nums',
                    isActive ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  {entry.number}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              {entry.invocationId && (
                <span
                  aria-hidden="true"
                  title={
                    entry.invocationLabel
                      ? `Reusable function: ${entry.invocationLabel}`
                      : 'Reusable function'
                  }
                  className={cn(
                    'shrink-0 font-serif text-[10px] italic leading-none',
                    isActive ? 'text-primary' : 'text-muted-foreground/75',
                  )}
                >
                  f(x)
                </span>
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
