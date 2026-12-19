'use client';

import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  type CatalogReportSummary,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  CalculationWorkspace,
  WorkspaceInputs,
  WorkspaceReportMenu,
} from './CalculationWorkspace.tsx';
import {
  formatGroupLabel,
  readReportIdFromHash,
  reportHashHref,
  resolveNavigationMode,
  type WorkspaceNavigationMode,
} from './navigation.ts';
import { ReportPreview } from './ReportPreview.tsx';
import { Button } from './ui/button.tsx';
import { MenuIcon, SearchIcon, SidebarIcon } from './ui/icons.tsx';
import {
  WorkspaceCommandPalette,
  WorkspaceSidebar,
} from './WorkspaceNavigator.tsx';

export interface CalculationAppProps {
  /** Custom brand content displayed on the left side of the header. Defaults to "CSO". */
  readonly brand?: ReactNode;
  /** Optional extra header actions rendered alongside API / Inputs / PDF controls. */
  readonly headerActions?: ReactNode;
  /**
   * Navigation layout strategy:
   * - `'auto'` (default): compact header dropdown for up to 5 ungrouped reports;
   *   collapsible grouped sidebar + mobile drawer + Cmd+K command palette for > 5 or grouped reports.
   * - `'dropdown'`: always render the compact header dropdown menu.
   * - `'sidebar'`: always render the grouped sidebar, mobile drawer, and Cmd+K command palette.
   */
  readonly navigation?: WorkspaceNavigationMode;
  /** Optional base URL prefix for `/api/*` requests. Defaults to `""` (same origin). */
  readonly apiBaseUrl?: string;
  /** Optional className applied to the outer `<CalculationWorkspace>`. */
  readonly className?: string;
}

type Report = CatalogReportSummary;

interface RunCheck {
  readonly status: string;
}

interface RunChecks {
  readonly sourceToDocumentConsistency: RunCheck;
  readonly independentReferenceAgreement: RunCheck;
  readonly rendering: RunCheck;
  readonly visualInspection: RunCheck;
}

interface Run {
  readonly id: string;
  readonly outputs: Readonly<Record<string, number>>;
  readonly checks: RunChecks;
  readonly html: string;
  readonly pdf: string;
  readonly evidence: string;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCheck(value: unknown, field: string): RunCheck {
  if (!isRecord(value) || typeof value.status !== 'string') {
    throw new Error(`Invalid check status for ${field}`);
  }
  return { status: value.status };
}

function parseRunChecks(value: unknown): RunChecks {
  if (!isRecord(value)) throw new Error('Invalid verification checks payload');
  return {
    sourceToDocumentConsistency: parseCheck(
      value.sourceToDocumentConsistency,
      'sourceToDocumentConsistency',
    ),
    independentReferenceAgreement: parseCheck(
      value.independentReferenceAgreement,
      'independentReferenceAgreement',
    ),
    rendering: parseCheck(value.rendering, 'rendering'),
    visualInspection: parseCheck(value.visualInspection, 'visualInspection'),
  };
}

function parseRun(value: unknown): Run {
  if (!isRecord(value)) throw new Error('Invalid calculation run payload');
  if (typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
    throw new Error('Invalid run ID');
  }
  if (!isRecord(value.outputs)) {
    throw new Error('Invalid calculation outputs payload');
  }
  const outputs: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value.outputs)) {
    if (typeof entry !== 'number') {
      throw new Error(`Invalid output value for ${key}`);
    }
    outputs[key] = entry;
  }
  if (
    typeof value.html !== 'string' ||
    typeof value.pdf !== 'string' ||
    typeof value.evidence !== 'string'
  ) {
    throw new Error('Invalid run artifact links');
  }
  return {
    id: value.id,
    outputs,
    checks: parseRunChecks(value.checks),
    html: value.html,
    pdf: value.pdf,
    evidence: value.evidence,
  };
}

function parseRunSummaryChecks(value: unknown): RunChecks {
  if (!isRecord(value)) throw new Error('Invalid run summary payload');
  if (typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
    throw new Error('Invalid run summary ID');
  }
  return parseRunChecks(value.checks);
}

function reportApiPath(base: string, report: Report, route: string): string {
  if (!route.startsWith('/api/')) {
    throw new Error('Unexpected calculation API path');
  }
  return `${base}/api/reports/${encodeURIComponent(report.id)}${route.slice(4)}`;
}

function resolveApiAsset(base: string, path: string): string {
  if (base && path.startsWith('/')) return `${base}${path}`;
  return path;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json();
  if (!response.ok) {
    if (isRecord(body) && typeof body.error === 'string') {
      const diagnostics = Array.isArray(body.diagnostics)
        ? body.diagnostics
            .filter(
              (item): item is { message: string } =>
                isRecord(item) && typeof item.message === 'string',
            )
            .map(({ message }) => message)
        : [];
      throw new Error([body.error, ...diagnostics].join('\n'));
    }
    throw new Error(`Request failed (${response.status})`);
  }
  return body;
}

const decimalInput = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function numericJson(value: number, kind?: 'int' | 'float'): string {
  if (Object.is(value, -0)) return kind === 'int' ? '0' : '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return value.toExponential();
  }
  const text = String(value);
  return kind === 'float' && !/[.eE]/.test(text) ? `${text}.0` : text;
}

function inputJsonToken(
  raw: string,
  name: string,
  numericType: 'int' | 'float',
): string {
  const text = raw.trim();
  const value = Number(text);
  if (!text || !decimalInput.test(text) || !Number.isFinite(value)) {
    throw new Error(`Enter a finite value for ${name}`);
  }
  const hasFloatSyntax = /[.eE]/.test(text);
  if (numericType === 'int' && hasFloatSyntax) {
    throw new Error(
      `${name} requires an integer token without a decimal or exponent`,
    );
  }
  if (numericType === 'int' && !Number.isSafeInteger(value)) {
    throw new Error(`${name} requires a safe integer`);
  }
  if (!hasFloatSyntax && !Number.isSafeInteger(value)) {
    throw new Error(
      `${name} requires a safe integer; use a decimal or exponent for floats`,
    );
  }
  if (Object.is(value, -0)) return numericType === 'int' ? '0' : '-0.0';
  return jsonNumber.test(text)
    ? text
    : numericJson(value, hasFloatSyntax ? 'float' : 'int');
}

function defaultInputValue(
  input: CalculationDefinition['inputs'][number],
): string {
  if (input.default === undefined) return '';
  return numericJson(
    input.default,
    input.choices
      ? input.numericType
      : (input.defaultNumericKind ?? input.numericType),
  );
}

function defaultInputValues(
  definition: CalculationDefinition,
): Record<string, string> {
  return Object.fromEntries(
    definition.inputs.map((input) => [input.name, defaultInputValue(input)]),
  );
}

function isPreservableInputValue(
  raw: string,
  input: CalculationDefinition['inputs'][number],
): boolean {
  try {
    inputJsonToken(raw, input.name, input.numericType);
  } catch {
    return false;
  }
  const numeric = Number(raw.trim());
  if (
    input.choices &&
    input.choices.length > 0 &&
    !matchesInputChoice(numeric, input.choices)
  ) {
    return false;
  }
  if (input.bounds && !matchesInputBounds(numeric, input.bounds)) {
    return false;
  }
  return true;
}

function mergeReloadedValues(
  definition: CalculationDefinition,
  previousValues: Readonly<Record<string, string>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const input of definition.inputs) {
    const previous = Object.hasOwn(previousValues, input.name)
      ? previousValues[input.name]
      : undefined;
    if (previous !== undefined && isPreservableInputValue(previous, input)) {
      next[input.name] = previous;
    } else {
      next[input.name] = defaultInputValue(input);
    }
  }
  return next;
}

function canCalculateValues(
  definition: CalculationDefinition,
  values: Readonly<Record<string, string>>,
): boolean {
  return definition.inputs.every((input) => {
    const raw = Object.hasOwn(values, input.name) ? values[input.name] : '';
    return raw.trim().length > 0 && isPreservableInputValue(raw, input);
  });
}

function requestBody(
  definition: CalculationDefinition,
  values: Readonly<Record<string, string>>,
): string {
  const entries = definition.inputs.map((input) => {
    const raw = Object.hasOwn(values, input.name) ? values[input.name] : '';
    return `${JSON.stringify(input.name)}:${inputJsonToken(raw, input.name, input.numericType)}`;
  });
  return `{"inputs":{${entries.join(',')}}}`;
}

type ShellFragment = {
  readonly text: string;
  readonly kind: 'command' | 'option' | 'url' | 'string' | 'plain';
};

const syntaxColor = {
  command: 'font-semibold text-primary',
  option: 'text-sky-700 dark:text-sky-300',
  url: 'text-violet-700 dark:text-violet-300',
  string: 'text-amber-700 dark:text-amber-300',
  plain: 'text-foreground',
} satisfies Record<ShellFragment['kind'], string>;

function curlPreview(
  base: string,
  report: Report | undefined,
  definition: CalculationDefinition | undefined,
  values: Readonly<Record<string, string>>,
):
  | {
      readonly kind: 'ready';
      readonly command: string;
      readonly fragments: readonly ShellFragment[];
    }
  | { readonly kind: 'unavailable'; readonly message: string } {
  if (!report || !definition) {
    return {
      kind: 'unavailable',
      message: 'Load a report to show the command.',
    };
  }
  try {
    const body = requestBody(definition, values).replaceAll("'", "'\\''");
    const origin = base
      ? ''
      : typeof location !== 'undefined'
        ? location.origin
        : '';
    const fragments: ShellFragment[] = [
      { kind: 'command', text: 'curl' },
      { kind: 'plain', text: ' ' },
      { kind: 'option', text: '-sS --fail-with-body' },
      { kind: 'plain', text: ' \\\n  ' },
      {
        kind: 'url',
        text: `${origin}${reportApiPath(base, report, '/api/calculate')}`,
      },
      { kind: 'plain', text: ' \\\n  ' },
      { kind: 'option', text: '-H' },
      { kind: 'plain', text: ' ' },
      { kind: 'string', text: "'Content-Type: application/json'" },
      { kind: 'plain', text: ' \\\n  ' },
      { kind: 'option', text: '-d' },
      { kind: 'plain', text: ' ' },
      { kind: 'string', text: `'${body}'` },
    ];
    return {
      kind: 'ready',
      command: fragments.map(({ text }) => text).join(''),
      fragments,
    };
  } catch {
    return {
      kind: 'unavailable',
      message: 'Enter valid input values to show the command.',
    };
  }
}

const visibleChecks = [
  ['sourceToDocumentConsistency', 'Source-to-document'],
  ['independentReferenceAgreement', 'Independent reference'],
  ['rendering', 'PDF layout'],
  ['visualInspection', 'Human inspection'],
] as const satisfies ReadonlyArray<readonly [keyof RunChecks, string]>;

function checkText(status: string | undefined): string {
  if (status === undefined) return 'Not run';
  if (status === 'passed') return 'Passed';
  if (status === 'failed') return 'Failed';
  if (status === 'pending' || status === 'not_applicable') return 'WIP';
  return status;
}

export function CalculationApp({
  brand,
  headerActions,
  navigation = 'auto',
  apiBaseUrl = '',
  className,
}: CalculationAppProps) {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const [reports, setReports] = useState<Report[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [definition, setDefinition] = useState<CalculationDefinition>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [run, setRun] = useState<Run>();
  const [status, setStatus] = useState('Loading calculation…');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [activeSheet, setActiveSheet] = useState<'inputs' | 'api' | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{
    readonly kind: 'copied' | 'failed';
    readonly command: string;
  }>();

  const revision = useRef(0);
  const reportsRef = useRef(reports);
  reportsRef.current = reports;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const valuesRef = useRef(values);
  valuesRef.current = values;

  const selected = reports.find((report) => report.id === selectedId);
  const resolvedNav = resolveNavigationMode(reports, navigation);
  const isSidebarMode = resolvedNav === 'sidebar';
  const curl = curlPreview(base, selected, definition, values);

  function selectReport(report: Report) {
    setSelectedId(report.id);
    setActiveSheet(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', reportHashHref(report.id));
    }
  }

  async function copyCurl() {
    if (curl.kind !== 'ready') return;
    try {
      await navigator.clipboard.writeText(curl.command);
      setCopyFeedback({ kind: 'copied', command: curl.command });
    } catch {
      setCopyFeedback({ kind: 'failed', command: curl.command });
    }
  }

  async function calculate(
    report: Report,
    activeDefinition: CalculationDefinition,
    activeValues: Readonly<Record<string, string>>,
  ) {
    const started = ++revision.current;
    setBusy(true);
    setRun(undefined);
    setStatus('Calculating…');
    setProblem(undefined);
    try {
      const next = parseRun(
        await readJson(
          await fetch(reportApiPath(base, report, '/api/runs'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: requestBody(activeDefinition, activeValues),
          }),
        ),
      );
      if (started !== revision.current) return;
      setRun(next);
      setStatus('Report ready. Review its assumptions and results.');
    } catch (error) {
      if (started === revision.current) {
        const message =
          error instanceof Error ? error.message : 'Calculation failed';
        setStatus(message);
        setProblem(message);
      }
    } finally {
      if (started === revision.current) setBusy(false);
    }
  }

  const calculateRef = useRef(calculate);
  calculateRef.current = calculate;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const catalog = CatalogReportListSchema.parse(
          await readJson(await fetch(`${base}/api/reports`)),
        );
        if (!active) return;
        setReports(catalog);
        const hashId =
          typeof window !== 'undefined'
            ? readReportIdFromHash(window.location.hash)
            : undefined;
        const initial =
          (hashId
            ? catalog.find((report) => report.id === hashId)
            : undefined) ?? catalog[0];
        setSelectedId(initial?.id);
        if (catalog.length === 0) {
          setStatus('No runnable reports are configured.');
          setProblem('No runnable reports are configured.');
        }
      } catch (error) {
        if (active) {
          const message =
            error instanceof Error ? error.message : 'Cannot load report list';
          setStatus(message);
          setProblem(message);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [base]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const targetId = readReportIdFromHash(window.location.hash);
      if (!targetId || targetId === selectedIdRef.current) return;
      const match = reportsRef.current.find((report) => report.id === targetId);
      if (match) {
        setSelectedId(match.id);
        setActiveSheet(null);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const currentReport = reportsRef.current.find(
      (report) => report.id === selectedId,
    );
    if (!currentReport) return;

    let active = true;
    revision.current += 1;
    setDefinition(undefined);
    setValues({});
    setRun(undefined);
    setBusy(false);
    setStatus(`Loading ${currentReport.title}…`);
    setProblem(undefined);
    void (async () => {
      try {
        const parsed = CalculationDefinitionSchema.parse(
          await readJson(
            await fetch(reportApiPath(base, currentReport, '/api/definition')),
          ),
        );
        if (!active) return;
        setDefinition(parsed);
        const defaults = defaultInputValues(parsed);
        setValues(defaults);
        setStatus('Enter inputs and calculate.');
        if (parsed.inputs.every((input) => input.default !== undefined)) {
          void calculateRef.current(currentReport, parsed, defaults);
        }
      } catch (error) {
        if (active) {
          const message =
            error instanceof Error ? error.message : 'Cannot load calculation';
          setStatus(message);
          setProblem(message);
        }
      }
    })();
    return () => {
      active = false;
      revision.current += 1;
    };
  }, [base, selectedId]);

  const handleLiveReloadRef = useRef<() => Promise<void>>(async () => {});
  handleLiveReloadRef.current = async () => {
    try {
      const catalog = CatalogReportListSchema.parse(
        await readJson(await fetch(`${base}/api/reports`)),
      );
      setReports(catalog);
      if (catalog.length === 0) {
        revision.current += 1;
        setSelectedId(undefined);
        setDefinition(undefined);
        setValues({});
        setRun(undefined);
        setBusy(false);
        setStatus('No runnable reports are configured.');
        setProblem('No runnable reports are configured.');
        return;
      }
      const currentId = selectedIdRef.current;
      const retained = currentId
        ? catalog.find((report) => report.id === currentId)
        : undefined;
      if (!retained) {
        setSelectedId(catalog[0].id);
        return;
      }
      const parsed = CalculationDefinitionSchema.parse(
        await readJson(
          await fetch(reportApiPath(base, retained, '/api/definition')),
        ),
      );
      if (selectedIdRef.current !== retained.id) return;
      const merged = mergeReloadedValues(parsed, valuesRef.current);
      setDefinition(parsed);
      setValues(merged);
      setProblem(undefined);
      if (canCalculateValues(parsed, merged)) {
        void calculateRef.current(retained, parsed, merged);
      } else {
        revision.current += 1;
        setRun(undefined);
        setBusy(false);
        setStatus('Enter inputs and calculate.');
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Live reload failed';
      setStatus(message);
      setProblem(message);
    }
  };

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let source: EventSource;
    try {
      source = new EventSource(`${base}/api/events`);
    } catch {
      return;
    }
    const onReload = () => {
      void handleLiveReloadRef.current();
    };
    source.addEventListener('reload', onReload);
    source.onerror = () => {};
    return () => {
      source.removeEventListener('reload', onReload);
      source.close();
    };
  }, [base]);

  function onSubmit() {
    if (definition && selected) void calculate(selected, definition, values);
  }

  function edit(name: string, value: string) {
    revision.current += 1;
    setValues((current) => ({ ...current, [name]: value }));
    setRun(undefined);
    setBusy(false);
    setStatus('Inputs changed. Calculate again to update the report.');
    setProblem(undefined);
  }

  async function downloadPdf() {
    if (!run || !selected) return;
    const current = run;
    const report = selected;
    const started = revision.current;
    const refreshChecks = async () => {
      const latest = await readJson(
        await fetch(reportApiPath(base, report, `/api/runs/${current.id}`)),
      );
      const checks = parseRunSummaryChecks(latest);
      if (started === revision.current) setRun({ ...current, checks });
    };
    setBusy(true);
    setStatus('Preparing PDF…');
    setProblem(undefined);
    try {
      const response = await fetch(resolveApiAsset(base, current.pdf));
      if (!response.ok) await readJson(response);
      const url = URL.createObjectURL(await response.blob());
      if (started !== revision.current) {
        URL.revokeObjectURL(url);
        return;
      }
      const link = document.createElement('a');
      link.href = url;
      link.download = 'calculation.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      await refreshChecks();
      if (started !== revision.current) return;
      setStatus('PDF ready. Human review remains pending.');
    } catch (error) {
      if (started === revision.current) {
        try {
          await refreshChecks();
        } catch {
          // Keep the original PDF error if the run is unavailable.
        }
        if (started === revision.current) {
          const message = error instanceof Error ? error.message : 'PDF failed';
          setStatus(message);
          setProblem(message);
          setActiveSheet('inputs');
        }
      }
    } finally {
      if (started === revision.current) setBusy(false);
    }
  }

  const leadingNav = isSidebarMode ? (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Open calculations menu"
        aria-expanded={mobileNavOpen}
        onClick={() => setMobileNavOpen(true)}
        className="lg:hidden"
      >
        <MenuIcon className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={
          sidebarOpen
            ? 'Hide calculations sidebar'
            : 'Show calculations sidebar'
        }
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen((open) => !open)}
        className="hidden lg:inline-flex"
      >
        <SidebarIcon className="size-4" />
      </Button>
    </>
  ) : undefined;

  const reportTitle = isSidebarMode ? (
    <div className="cso-workspace-title flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-1">
      {selected?.group && (
        <span className="hidden shrink-0 truncate text-[11px] text-muted-foreground xl:inline">
          {formatGroupLabel(selected.group)} /
        </span>
      )}
      <span className="min-w-0 truncate text-xs font-medium text-foreground">
        {selected?.title ?? 'Select calculation'}
      </span>
    </div>
  ) : (
    <WorkspaceReportMenu
      reports={reports}
      selected={selected}
      onSelect={selectReport}
    />
  );

  const sidebar = isSidebarMode ? (
    <WorkspaceSidebar
      reports={reports}
      selected={selected}
      onSelect={selectReport}
      open={sidebarOpen}
      mobileOpen={mobileNavOpen}
      onMobileOpenChange={setMobileNavOpen}
      onOpenCommandPalette={() => setCommandOpen(true)}
    />
  ) : undefined;

  return (
    <>
      <CalculationWorkspace
        brand={brand}
        leadingNav={leadingNav}
        sidebar={sidebar}
        reportTitle={reportTitle}
        className={className}
        onInputs={() => setActiveSheet('inputs')}
        onClose={() => setActiveSheet(null)}
        beforeInputs={
          <>
            {isSidebarMode && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Search calculations"
                aria-keyshortcuts="Meta+K Control+K"
                onClick={() => setCommandOpen(true)}
                className="hidden h-8 gap-2 px-2.5 text-muted-foreground sm:inline-flex"
              >
                <SearchIcon className="size-3.5" />
                <span className="text-xs">Search…</span>
                <kbd className="pointer-events-none ml-0.5 inline-flex h-4 items-center border border-border bg-muted px-1 font-mono text-[10px] leading-none text-muted-foreground">
                  ⌘K
                </kbd>
              </Button>
            )}
            {headerActions}
            <Button
              type="button"
              variant="ghost"
              aria-haspopup="dialog"
              onClick={() => setActiveSheet('api')}
            >
              API
            </Button>
          </>
        }
        afterInputs={
          <Button
            type="button"
            id="pdf"
            disabled={!run || busy}
            onClick={() => void downloadPdf()}
          >
            {run?.checks.visualInspection.status === 'pending'
              ? 'PDF · review pending'
              : 'PDF'}
          </Button>
        }
        status={status}
        problem={problem}
        checks={
          <dl
            id="checks"
            aria-label="Verification status"
            className="flex flex-wrap gap-x-5 gap-y-1 border-b px-4 py-2 text-xs sm:px-6"
          >
            {visibleChecks.map(([key, label]) => {
              const value = run?.checks[key].status;
              return (
                <div key={key} className="flex items-baseline gap-1">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd
                    className={
                      value === 'passed'
                        ? 'font-medium text-primary'
                        : value === 'failed'
                          ? 'font-medium text-destructive'
                          : 'text-muted-foreground'
                    }
                  >
                    {checkText(value)}
                  </dd>
                </div>
              );
            })}
          </dl>
        }
        panel={
          activeSheet === null
            ? null
            : activeSheet === 'api'
              ? {
                  title: 'API details',
                  content: (
                    <section
                      aria-label="Terminal command"
                      className="space-y-3"
                    >
                      <p className="text-xs text-muted-foreground">
                        Run this command in your terminal. The response contains
                        only the calculation outputs.
                      </p>
                      <div className="overflow-hidden rounded-md border bg-muted/30">
                        <div className="flex items-center justify-between border-b px-3 py-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            bash
                          </span>
                          <Button
                            id="copy-curl"
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={curl.kind !== 'ready'}
                            onClick={() => void copyCurl()}
                          >
                            {curl.kind === 'ready' &&
                            copyFeedback?.command === curl.command
                              ? copyFeedback.kind === 'copied'
                                ? 'Copied'
                                : 'Retry copy'
                              : 'Copy'}
                          </Button>
                        </div>
                        <pre
                          id="curl"
                          className="whitespace-pre-wrap break-all px-3 py-4 font-mono text-xs leading-6"
                        >
                          {curl.kind === 'ready'
                            ? curl.fragments.map((fragment, index) => (
                                <span
                                  key={`${fragment.kind}-${index}`}
                                  data-syntax={fragment.kind}
                                  className={syntaxColor[fragment.kind]}
                                >
                                  {fragment.text}
                                </span>
                              ))
                            : curl.message}
                        </pre>
                      </div>
                      {curl.kind === 'ready' &&
                        copyFeedback?.command === curl.command &&
                        copyFeedback.kind === 'failed' && (
                          <p role="alert" className="text-xs text-destructive">
                            Copy failed. Select the command to copy it manually.
                          </p>
                        )}
                    </section>
                  ),
                }
              : {
                  title: 'Inputs',
                  content: (
                    <>
                      <WorkspaceInputs
                        fields={definition?.inputs ?? []}
                        values={values}
                        onEdit={edit}
                        onCalculate={onSubmit}
                        disabled={!definition}
                        busy={busy}
                      />
                      <a
                        id="evidence"
                        hidden={
                          !run ||
                          run.checks.rendering.status === 'not_applicable'
                        }
                        className="text-xs text-muted-foreground underline [hidden]:hidden"
                        href={
                          run && selected
                            ? resolveApiAsset(base, run.evidence)
                            : undefined
                        }
                        download
                      >
                        Download evidence
                      </a>
                    </>
                  ),
                }
        }
      >
        <ReportPreview
          htmlUrl={run ? resolveApiAsset(base, run.html) : undefined}
        />
      </CalculationWorkspace>
      {isSidebarMode && (
        <WorkspaceCommandPalette
          reports={reports}
          selected={selected}
          onSelect={selectReport}
          open={commandOpen}
          onOpenChange={setCommandOpen}
        />
      )}
    </>
  );
}
