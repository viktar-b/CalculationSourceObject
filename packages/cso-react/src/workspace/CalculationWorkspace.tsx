'use client';

import { useId, useRef, type ReactNode } from 'react';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';

interface CalculationWorkspaceProps {
  reportTitle: ReactNode;
  children: ReactNode;
  panel: { title: string; content: ReactNode } | null;
  onInputs: () => void;
  onClose: () => void;
  beforeInputs?: ReactNode;
  afterInputs?: ReactNode;
  checks?: ReactNode;
  status?: ReactNode;
  problem?: string;
}

export function WorkspaceReportMenu<
  Report extends { id: string; title: string },
>({
  reports,
  selected,
  onSelect,
}: {
  reports: readonly Report[];
  selected?: Report;
  onSelect: (report: Report) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            aria-label="Choose report"
            disabled={reports.length === 0}
            className="min-w-0 shrink! max-w-[calc(100vw-6rem)] justify-between gap-2 sm:max-w-[min(42vw,24rem)]"
          />
        }
      >
        <span className="truncate">{selected?.title ?? 'Select report'}</span>
        <span aria-hidden="true" className="text-muted-foreground">
          ⌄
        </span>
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
            onClick={() => onSelect(report)}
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
  beforeInputs,
  afterInputs,
  checks,
  status,
  problem,
}: CalculationWorkspaceProps) {
  const panelId = useId();
  const inputsButton = useRef<HTMLButtonElement>(null);
  const panelTrigger = useRef<HTMLButtonElement>(null);
  const onlyInputs = beforeInputs == null && afterInputs == null;
  return (
    <main className="cso-workspace min-h-screen bg-background">
      <header
        className={`cso-workspace-toolbar sticky top-0 z-60 flex min-h-16 min-w-0 items-center gap-x-3 gap-y-1 border-b bg-background px-4 font-mono sm:px-6 ${onlyInputs ? '' : 'flex-wrap py-2 sm:flex-nowrap sm:py-0'}`}
      >
        <span className="shrink-0 font-heading text-lg font-semibold">CSO</span>
        {typeof reportTitle === 'string' ? (
          <span className="cso-workspace-title min-w-0 max-w-[calc(100vw-6rem)] truncate px-2.5 text-xs font-medium sm:max-w-[min(42vw,24rem)]">
            {reportTitle}
          </span>
        ) : (
          reportTitle
        )}
        <div
          className={`ml-auto flex items-center justify-end gap-2 ${onlyInputs ? 'shrink-0' : 'w-full sm:w-auto sm:shrink-0'}`}
          onClickCapture={(event) => {
            if (event.target instanceof Element) {
              const trigger = event.target.closest(
                'button[aria-haspopup="dialog"]',
              );
              if (trigger instanceof HTMLButtonElement)
                panelTrigger.current = trigger;
            }
          }}
        >
          {beforeInputs}
          <Button
            variant="outline"
            ref={inputsButton}
            aria-controls={panelId}
            aria-haspopup="dialog"
            aria-expanded={panel?.title === 'Inputs'}
            onClick={onInputs}
          >
            Inputs
          </Button>
          {afterInputs}
        </div>
      </header>
      <p id="status" role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {problem && (
        <p
          id="problem"
          role="alert"
          className="mx-auto mt-4 max-w-3xl whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {problem}
        </p>
      )}
      {checks}
      <section
        className="cso-workspace-preview flex min-h-[calc(100dvh-4rem)] min-w-0 justify-center overflow-x-auto bg-muted/40 p-4 sm:p-8"
        aria-label="Formula sheet preview"
      >
        {children}
      </section>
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
          className={`cso-workspace-drawer w-[min(92vw,24rem)] font-mono ${onlyInputs ? 'top-16! h-[calc(100dvh-4rem)]!' : 'top-24! h-[calc(100dvh-6rem)]! sm:top-16! sm:h-[calc(100dvh-4rem)]!'}`}
        >
          <SheetHeader className="shrink-0 border-b pr-14">
            <SheetTitle>{panel?.title}</SheetTitle>
          </SheetHeader>
          <div
            id="calculation-sheet-scroll"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5"
          >
            {panel?.content}
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
}

interface WorkspaceInputField {
  name: string;
  description: string;
  unit: string;
  numericType: 'int' | 'float';
}

export function WorkspaceInputs({
  fields,
  values,
  onEdit,
  onCalculate,
  disabled,
  busy,
}: {
  fields: readonly WorkspaceInputField[];
  values: Readonly<Record<string, string>>;
  onEdit: (name: string, text: string) => void;
  onCalculate: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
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
          {fields.map((input) => (
            <div key={input.name} className="space-y-2">
              <Label htmlFor={`input-${input.name}`}>
                {input.description}
                {input.unit && ` (${input.unit})`}
              </Label>
              <Input
                id={`input-${input.name}`}
                name={input.name}
                type="number"
                step={input.numericType === 'int' ? '1' : 'any'}
                required
                value={
                  Object.hasOwn(values, input.name) ? values[input.name] : ''
                }
                onChange={(event) =>
                  onEdit(input.name, event.currentTarget.value)
                }
              />
            </div>
          ))}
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

export function WorkspaceEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[600px] items-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
