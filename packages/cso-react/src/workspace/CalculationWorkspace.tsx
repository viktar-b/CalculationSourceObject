'use client';

import { type ReactNode, type RefObject, useId, useRef } from 'react';
import {
  formatBoundsHint,
  formatNumericInputText,
  readInputValue,
  resolveInputBoundLimits,
  type WorkspaceInputBounds,
  type WorkspaceInputChoice,
  type WorkspaceInputField,
} from './inputs.ts';
import { reportHashHref } from './navigation.ts';
import { isPlainLeftClick } from './router.ts';
import { Button } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx';
import { ChevronDownIcon } from './ui/icons.tsx';
import { Input } from './ui/input.tsx';
import { Label } from './ui/label.tsx';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet.tsx';

export interface CalculationWorkspaceProps {
  readonly reportTitle: ReactNode;
  readonly children: ReactNode;
  readonly panel: {
    readonly title: string;
    readonly content: ReactNode;
  } | null;
  readonly onInputs?: () => void;
  readonly onClose: () => void;
  readonly hideInputsButton?: boolean;
  readonly brand?: ReactNode;
  readonly sidebar?: ReactNode;
  readonly outline?: ReactNode;
  readonly previewRef?: RefObject<HTMLElement | null>;
  readonly previewLabel?: string;
  readonly previewClassName?: string;
  readonly leadingNav?: ReactNode;
  readonly beforeInputs?: ReactNode;
  readonly afterInputs?: ReactNode;
  readonly checks?: ReactNode;
  readonly banner?: ReactNode;
  readonly status?: ReactNode;
  readonly problem?: string;
  readonly busy?: boolean;
  readonly className?: string;
}

export interface WorkspaceReportMenuProps<
  Report extends { readonly id: string; readonly title: string },
> {
  readonly reports: readonly Report[];
  readonly selected?: Report;
  readonly onSelect: (report: Report) => void;
  readonly buildReportHref?: (report: Report) => string;
}

export function WorkspaceReportMenu<
  Report extends { readonly id: string; readonly title: string },
>({
  reports,
  selected,
  onSelect,
  buildReportHref,
}: WorkspaceReportMenuProps<Report>) {
  const resolveHref =
    buildReportHref ?? ((report: Report) => reportHashHref(report.id));
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            aria-label="Choose report"
            disabled={reports.length === 0}
            className="min-w-0 shrink! max-w-[calc(100vw-6rem)] justify-between gap-2 sm:max-w-[min(42vw,24rem)]"
          />
        }
      >
        <span className="truncate">{selected?.title ?? 'Select report'}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={16}
        className="w-max! min-w-64! max-w-[calc(100vw-2rem)] bg-popover! font-mono"
      >
        {reports.map((report) => (
          <DropdownMenuItem
            key={report.id}
            className="wrap-anywhere"
            render={
              <a
                href={resolveHref(report)}
                draggable={false}
                onClick={(event) => {
                  if (isPlainLeftClick(event)) {
                    event.preventDefault();
                    onSelect(report);
                  }
                }}
              />
            }
          >
            {report.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CalculationWorkspace({
  reportTitle,
  children,
  panel,
  onInputs,
  onClose,
  hideInputsButton = false,
  brand,
  sidebar,
  outline,
  previewRef,
  previewLabel,
  previewClassName,
  leadingNav,
  beforeInputs,
  afterInputs,
  checks,
  banner,
  status,
  problem,
  busy = false,
  className,
}: CalculationWorkspaceProps) {
  const panelId = useId();
  const inputsButton = useRef<HTMLButtonElement>(null);
  const panelTrigger = useRef<HTMLButtonElement>(null);
  const showInputsButton = !hideInputsButton && Boolean(onInputs);
  const onlyInputs = beforeInputs == null && afterInputs == null;

  const content = (
    <>
      <p id="status" role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {problem && (
        <p
          id="problem"
          role="alert"
          className="mx-auto mt-4 shrink-0 max-w-3xl whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {problem}
        </p>
      )}
      {checks && <div className="shrink-0">{checks}</div>}
      {banner && <div className="shrink-0">{banner}</div>}
      {sidebar ? (
        <section
          ref={previewRef}
          className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-muted/40"
        >
          {busy && (
            <div
              role="progressbar"
              aria-label="Loading calculation"
              data-slot="workspace-loading-bar"
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-primary/15 print:hidden"
            >
              <div className="cso-workspace-loading-bar-fill h-full w-1/3 bg-primary" />
            </div>
          )}
          <section
            className={cn(
              'cso-workspace-preview min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-auto overscroll-contain',
              previewClassName ??
                'p-4 sm:px-6 sm:py-8 [&>.cso-workspace-paper]:mx-auto',
            )}
            aria-label={previewLabel ?? 'Formula sheet preview'}
          >
            {children}
          </section>
          {outline}
        </section>
      ) : (
        <section
          ref={previewRef}
          className={cn(
            'cso-workspace-preview relative min-w-0 bg-muted/40',
            outline
              ? 'min-h-[calc(100dvh-4rem)] overflow-x-clip'
              : 'min-h-[calc(100dvh-4rem)] overflow-x-auto',
            previewClassName ??
              cn(
                'flex items-start justify-center p-4 sm:px-6 sm:py-8',
                outline && 'gap-6',
              ),
          )}
          aria-label={previewLabel ?? 'Formula sheet preview'}
        >
          {busy && (
            <div
              role="progressbar"
              aria-label="Loading calculation"
              data-slot="workspace-loading-bar"
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-primary/15 print:hidden"
            >
              <div className="cso-workspace-loading-bar-fill h-full w-1/3 bg-primary" />
            </div>
          )}
          {children}
          {outline}
        </section>
      )}
    </>
  );

  return (
    <main
      className={cn(
        'cso-workspace bg-background',
        sidebar
          ? 'cso-workspace--shell flex h-dvh flex-col overflow-hidden overscroll-none'
          : 'min-h-screen',
        className,
      )}
    >
      <header
        className={cn(
          'cso-workspace-toolbar z-60 flex min-h-16 min-w-0 shrink-0 items-center gap-x-3 gap-y-1 border-b bg-background px-4 font-mono sm:px-6',
          sidebar ? 'relative' : 'sticky top-0',
          onlyInputs ? '' : 'flex-wrap py-2 sm:flex-nowrap sm:py-0',
        )}
      >
        {leadingNav}
        {brand !== undefined ? (
          <span className="shrink-0">{brand}</span>
        ) : (
          <span className="shrink-0 font-heading text-lg font-semibold">
            CSO
          </span>
        )}
        {typeof reportTitle === 'string' ? (
          <span className="cso-workspace-title min-w-0 max-w-[calc(100vw-6rem)] truncate px-2.5 text-xs font-medium sm:max-w-[min(42vw,24rem)]">
            {reportTitle}
          </span>
        ) : (
          reportTitle
        )}
        <div
          className={cn(
            'ml-auto flex items-center justify-end gap-2',
            onlyInputs ? 'shrink-0' : 'w-full sm:w-auto sm:shrink-0',
          )}
          onClickCapture={(event) => {
            if (event.target instanceof Element) {
              const trigger = event.target.closest(
                'button[aria-haspopup="dialog"]',
              );
              if (trigger instanceof HTMLButtonElement) {
                panelTrigger.current = trigger;
              }
            }
          }}
        >
          {beforeInputs}
          {showInputsButton && onInputs && (
            <Button
              type="button"
              variant="outline"
              ref={inputsButton}
              aria-controls={panelId}
              aria-haspopup="dialog"
              aria-expanded={panel?.title === 'Inputs'}
              onClick={onInputs}
            >
              Inputs
            </Button>
          )}
          {afterInputs}
        </div>
      </header>
      {sidebar ? (
        <div className="flex min-h-0 flex-1 min-w-0 overflow-hidden">
          {sidebar}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {content}
          </div>
        </div>
      ) : (
        content
      )}
      <Sheet
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        modal={false}
        disablePointerDismissal
      >
        <SheetContent
          id={panelId}
          side="right"
          showOverlay={false}
          finalFocus={() =>
            panelTrigger.current?.isConnected
              ? panelTrigger.current
              : inputsButton.current
          }
          className={cn(
            'cso-workspace-drawer w-[min(92vw,24rem)] font-mono',
            onlyInputs
              ? 'top-16! h-[calc(100dvh-4rem)]!'
              : 'top-24! h-[calc(100dvh-6rem)]! sm:top-16! sm:h-[calc(100dvh-4rem)]!',
          )}
        >
          <SheetHeader className="shrink-0 border-b pr-14">
            <SheetTitle>{panel?.title}</SheetTitle>
          </SheetHeader>
          <div
            id="calculation-sheet-scroll"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5"
          >
            {panel?.content}
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
}

export type { WorkspaceInputBounds, WorkspaceInputChoice, WorkspaceInputField };

export interface WorkspaceInputsProps {
  readonly fields: readonly WorkspaceInputField[];
  readonly values: Readonly<Record<string, string>>;
  readonly onEdit: (name: string, text: string) => void;
  readonly onCalculate: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}

export function WorkspaceInputs({
  fields,
  values,
  onEdit,
  onCalculate,
  disabled,
  busy,
}: WorkspaceInputsProps) {
  return (
    <section aria-labelledby="parameters-title" className="space-y-4">
      <h2 id="parameters-title" className="font-heading text-sm font-medium">
        Parameters
      </h2>
      <form
        id="inputs"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onCalculate();
        }}
      >
        <div id="fields" className="space-y-4">
          {fields.map((input) => {
            const currentValue = readInputValue(values, input.name);
            const boundsHint = input.bounds
              ? formatBoundsHint(input.bounds)
              : '';
            const { min, max } = resolveInputBoundLimits(input);
            return (
              <div key={input.name} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor={`input-${input.name}`}>
                    {input.description}
                    {input.unit && ` (${input.unit})`}
                  </Label>
                  {boundsHint && (
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      {boundsHint}
                    </span>
                  )}
                </div>
                {input.choices && input.choices.length > 0 ? (
                  <select
                    id={`input-${input.name}`}
                    name={input.name}
                    data-slot="select"
                    required
                    value={currentValue}
                    onChange={(event) =>
                      onEdit(input.name, event.currentTarget.value)
                    }
                    className="h-8 w-full min-w-0 rounded-none border border-input bg-background px-2.5 py-1 text-xs transition-colors outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 md:text-xs dark:bg-input/30 dark:disabled:bg-input/80"
                  >
                    {currentValue === '' && (
                      <option value="" disabled>
                        Select…
                      </option>
                    )}
                    {input.choices.map((choice) => {
                      const optionValue = formatNumericInputText(
                        choice.value,
                        input.numericType,
                      );
                      return (
                        <option key={optionValue} value={optionValue}>
                          {choice.label ?? optionValue}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <Input
                    id={`input-${input.name}`}
                    name={input.name}
                    type="number"
                    step={input.numericType === 'int' ? '1' : 'any'}
                    min={min}
                    max={max}
                    required
                    value={currentValue}
                    onChange={(event) =>
                      onEdit(input.name, event.currentTarget.value)
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
        <Button
          type="submit"
          id="calculate"
          className="w-full"
          disabled={disabled || busy}
        >
          {busy ? 'Calculating…' : 'Calculate'}
        </Button>
      </form>
    </section>
  );
}

export function WorkspaceEmpty({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-[600px] items-center justify-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
