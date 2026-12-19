'use client';

import { useEffect, useRef } from 'react';
import type { SheetOutlineEntry } from './sheet-outline.ts';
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
  readonly className?: string;
}

export interface SheetOutlineRailProps extends SheetOutlineProps {
  /** Sticky offset adjusts when the window scrolls (dropdown mode) vs preview container (sidebar mode). */
  readonly stickyOffsetClassName?: string;
}

const RAIL_INDENT_CLASS: readonly string[] = [
  'pl-2.5',
  'pl-5',
  'pl-7',
  'pl-9',
];

const MENU_INDENT_CLASS: readonly string[] = [
  'pl-2',
  'pl-5',
  'pl-8',
  'pl-10',
];

function indentClass(
  depth: number,
  scale: readonly string[],
): string {
  const index = Math.min(scale.length - 1, Math.max(0, depth));
  return scale[index] ?? scale[0];
}

export function SheetOutlineRail({
  entries,
  activeId,
  onSelect,
  stickyOffsetClassName = 'top-0',
  className,
}: SheetOutlineRailProps) {
  const railRef = useRef<HTMLElement>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    const button = activeItemRef.current;
    if (!rail || !button) return;
    // Scroll only the rail itself; calling scrollIntoView() would walk up to
    // `.cso-workspace-preview` and cancel smooth jumps to sheet sections.
    const railRect = rail.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    if (buttonRect.top < railRect.top + 8) {
      rail.scrollTop -= railRect.top + 8 - buttonRect.top;
    } else if (buttonRect.bottom > railRect.bottom - 8) {
      rail.scrollTop += buttonRect.bottom - (railRect.bottom - 8);
    }
  }, [activeId]);

  if (entries.length === 0) return null;

  return (
    <nav
      ref={railRef}
      id="sheet-outline-rail"
      aria-label="On this sheet"
      className={cn(
        'cso-workspace-outline sticky max-h-[calc(100dvh-9.5rem)] w-56 shrink-0 self-start overflow-y-auto py-1 font-sans text-xs',
        stickyOffsetClassName,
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
              <button
                ref={isActive ? activeItemRef : undefined}
                type="button"
                aria-current={isActive ? 'location' : undefined}
                title={
                  entry.number ? `${entry.number} ${entry.title}` : entry.title
                }
                onClick={() => onSelect(entry.id)}
                className={cn(
                  '-ml-px flex w-full cursor-pointer items-baseline gap-1.5 border-l-2 py-1 pr-2 text-left leading-snug transition-colors',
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
                <span className="min-w-0 truncate">{entry.title}</span>
              </button>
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
  className,
}: SheetOutlineProps) {
  if (entries.length === 0) return null;

  const active = entries.find((entry) => entry.id === activeId) ?? entries[0];
  const sectionCount = entries.filter((entry) => entry.kind === 'section').length;

  return (
    <DropdownMenu>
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
              onClick={() => onSelect(entry.id)}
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
              <span className="min-w-0 truncate">{entry.title}</span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
