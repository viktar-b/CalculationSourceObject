import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
} from '@cs-object/core';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  CalculationWorkspace,
  WorkspaceReportMenu,
  WorkspaceInputs,
  WorkspaceEmpty,
} from '@/components/CalculationWorkspace';
import '@/components/calculation-workspace/workspace.css';

const CatalogSchema = z.array(z.object({ id: z.string(), title: z.string() }));
type Report = z.infer<typeof CatalogSchema>[number];

const CheckSchema = z.object({ status: z.string() });
const RunSchema = z.object({
  id: z.uuid(),
  outputs: z.record(z.string(), z.number()),
  checks: z.object({
    sourceToDocumentConsistency: CheckSchema,
    independentReferenceAgreement: CheckSchema,
    rendering: CheckSchema,
    visualInspection: CheckSchema,
  }),
  html: z.string(),
  pdf: z.string(),
  evidence: z.string(),
});
type Run = z.infer<typeof RunSchema>;

function apiPath(report: Report, route: string): string {
  if (!route.startsWith('/api/'))
    throw new Error('Unexpected calculation API path');
  return `/api/reports/${encodeURIComponent(report.id)}${route.slice(4)}`;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json();
  if (!response.ok) {
    const parsed = z
      .object({
        error: z.string(),
        diagnostics: z.array(z.object({ message: z.string() })).optional(),
      })
      .safeParse(body);
    throw new Error(
      parsed.success
        ? [
            parsed.data.error,
            ...(parsed.data.diagnostics ?? []).map(({ message }) => message),
          ].join('\n')
        : `Request failed (${response.status})`,
    );
  }
  return body;
}

const decimalInput = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function numericJson(value: number, kind?: 'int' | 'float'): string {
  if (Object.is(value, -0)) return kind === 'int' ? '0' : '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value))
    return value.toExponential();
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
  if (!text || !decimalInput.test(text) || !Number.isFinite(value))
    throw new Error(`Enter a finite value for ${name}`);
  const hasFloatSyntax = /[.eE]/.test(text);
  if (numericType === 'int' && hasFloatSyntax)
    throw new Error(
      `${name} requires an integer token without a decimal or exponent`,
    );
  if (numericType === 'int' && !Number.isSafeInteger(value))
    throw new Error(`${name} requires a safe integer`);
  if (!hasFloatSyntax && !Number.isSafeInteger(value))
    throw new Error(
      `${name} requires a safe integer; use a decimal or exponent for floats`,
    );
  if (Object.is(value, -0)) return numericType === 'int' ? '0' : '-0.0';
  return jsonNumber.test(text)
    ? text
    : numericJson(value, hasFloatSyntax ? 'float' : 'int');
}

function requestBody(
  definition: CalculationDefinition,
  values: Record<string, string>,
): string {
  const entries = definition.inputs.map((input) => {
    const raw = Object.hasOwn(values, input.name) ? values[input.name] : '';
    return `${JSON.stringify(input.name)}:${inputJsonToken(raw, input.name, input.numericType)}`;
  });
  return `{"inputs":{${entries.join(',')}}}`;
}

type ShellFragment = {
  text: string;
  kind: 'command' | 'option' | 'url' | 'string' | 'plain';
};

const syntaxColor = {
  command: 'font-semibold text-primary',
  option: 'text-sky-700 dark:text-sky-300',
  url: 'text-violet-700 dark:text-violet-300',
  string: 'text-amber-700 dark:text-amber-300',
  plain: 'text-foreground',
} satisfies Record<ShellFragment['kind'], string>;

function curlPreview(
  report: Report | undefined,
  definition: CalculationDefinition | undefined,
  values: Record<string, string>,
):
  | { kind: 'ready'; command: string; fragments: ShellFragment[] }
  | { kind: 'unavailable'; message: string } {
  if (!report || !definition)
    return {
      kind: 'unavailable',
      message: 'Load a report to show the command.',
    };
  try {
    const body = requestBody(definition, values).replaceAll("'", "'\\''");
    const fragments: ShellFragment[] = [
      { kind: 'command', text: 'curl' },
      { kind: 'plain', text: ' ' },
      { kind: 'option', text: '-sS --fail-with-body' },
      { kind: 'plain', text: ' \\\n  ' },
      {
        kind: 'url',
        text: `${location.origin}${apiPath(report, '/api/calculate')}`,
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
] as const satisfies ReadonlyArray<readonly [keyof Run['checks'], string]>;

function checkText(status: string | undefined): string {
  if (status === undefined) return 'Not run';
  if (status === 'passed') return 'Passed';
  if (status === 'failed') return 'Failed';
  if (status === 'pending' || status === 'not_applicable') return 'WIP';
  return status;
}

const previewStyles = `
  @media screen {
    html, body { min-height: 100%; background: #fff; }
    body.cso-standalone-report {
      width: auto;
      min-width: 0;
      padding: 0;
    }
    body.cso-standalone-report [data-formula-sheet-print-root] {
      box-sizing: border-box;
      width: 100%;
      min-height: 141.4286vw;
      margin: 0;
      padding: var(--cso-page-pad, 10mm) var(--cso-page-pad, 10mm) var(--cso-page-pad-bottom, 14mm);
      border: 0;
      box-shadow: none;
      background: #fff;
    }
    body.cso-standalone-report [data-formula-sheet] {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
      padding: 0;
      margin: 0;
      border: 0;
      box-shadow: none;
    }
  }
`;

function ReportPreview({ htmlUrl }: { htmlUrl?: string }) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!htmlUrl) {
      setHtml(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    setHtml(undefined);
    setError(undefined);
    void (async () => {
      try {
        const response = await fetch(htmlUrl, { signal: controller.signal });
        if (!response.ok)
          throw new Error(`Preview failed (${response.status})`);
        const document = new DOMParser().parseFromString(
          await response.text(),
          'text/html',
        );
        const style = document.createElement('style');
        style.textContent = previewStyles;
        document.head.append(style);
        if (!controller.signal.aborted)
          setHtml(`<!doctype html>${document.documentElement.outerHTML}`);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : 'Preview failed');
      }
    })();
    return () => controller.abort();
  }, [htmlUrl]);

  return html ? (
    <iframe
      id="report"
      title="Formula sheet"
      sandbox=""
      src={htmlUrl}
      srcDoc={html}
      className="cso-workspace-paper"
    />
  ) : (
    <WorkspaceEmpty>
      {error ??
        (htmlUrl
          ? 'Loading formula sheet…'
          : 'Calculate to preview the report.')}
    </WorkspaceEmpty>
  );
}

export default function App() {
  const [reports, setReports] = useState<Report[]>([]);
  const [selected, setSelected] = useState<Report>();
  const [definition, setDefinition] = useState<CalculationDefinition>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [run, setRun] = useState<Run>();
  const [status, setStatus] = useState('Loading calculation…');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [activeSheet, setActiveSheet] = useState<'inputs' | 'api' | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    kind: 'copied' | 'failed';
    command: string;
  }>();
  const revision = useRef(0);
  const curl = curlPreview(selected, definition, values);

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
    activeValues: Record<string, string>,
  ) {
    const started = ++revision.current;
    setBusy(true);
    setRun(undefined);
    setStatus('Calculating…');
    setProblem(undefined);
    try {
      const next = RunSchema.parse(
        await readJson(
          await fetch(apiPath(report, '/api/runs'), {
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

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const catalog = CatalogSchema.parse(
          await readJson(await fetch('/api/reports')),
        );
        if (!active) return;
        setReports(catalog);
        setSelected(catalog[0]);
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
  }, []);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    revision.current += 1;
    setDefinition(undefined);
    setValues({});
    setRun(undefined);
    setBusy(false);
    setStatus(`Loading ${selected.title}…`);
    setProblem(undefined);
    void (async () => {
      try {
        const parsed = CalculationDefinitionSchema.parse(
          await readJson(await fetch(apiPath(selected, '/api/definition'))),
        );
        if (!active) return;
        setDefinition(parsed);
        const defaults = Object.fromEntries(
          parsed.inputs.map((input) => [
            input.name,
            input.default === undefined
              ? ''
              : numericJson(
                  input.default,
                  input.choices
                    ? input.numericType
                    : (input.defaultNumericKind ?? input.numericType),
                ),
          ]),
        );
        setValues(defaults);
        setStatus('Enter inputs and calculate.');
        if (parsed.inputs.every((input) => input.default !== undefined))
          void calculate(selected, parsed, defaults);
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
  }, [selected]);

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
        await fetch(apiPath(report, `/api/runs/${current.id}`)),
      );
      const checks = RunSchema.omit({
        html: true,
        pdf: true,
        evidence: true,
      }).parse(latest).checks;
      if (started === revision.current) setRun({ ...current, checks });
    };
    setBusy(true);
    setStatus('Preparing PDF…');
    setProblem(undefined);
    try {
      const response = await fetch(current.pdf);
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

  return (
    <CalculationWorkspace
      reportTitle={
        <WorkspaceReportMenu
          reports={reports}
          selected={selected}
          onSelect={(report) => {
            setSelected(report);
            setActiveSheet(null);
          }}
        />
      }
      onInputs={() => setActiveSheet('inputs')}
      onClose={() => setActiveSheet(null)}
      beforeInputs={
        <Button
          variant="ghost"
          aria-haspopup="dialog"
          onClick={() => setActiveSheet('api')}
        >
          API
        </Button>
      }
      afterInputs={
        <Button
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
                  <section aria-label="Terminal command" className="space-y-3">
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
                        !run || run.checks.rendering.status === 'not_applicable'
                      }
                      className="text-xs text-muted-foreground underline [hidden]:hidden"
                      href={run && selected ? run.evidence : undefined}
                      download
                    >
                      Download evidence
                    </a>
                  </>
                ),
              }
      }
    >
      <ReportPreview htmlUrl={run?.html} />
    </CalculationWorkspace>
  );
}
