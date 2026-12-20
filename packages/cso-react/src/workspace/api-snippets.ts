import type { CalculationDefinition } from '@cs-object/core';

export type ApiSnippetMode = 'calculate' | 'runs';

export interface ShellFragment {
  readonly text: string;
  readonly kind: 'command' | 'option' | 'url' | 'string' | 'plain';
}

export interface ApiSnippetOption {
  readonly mode: ApiSnippetMode;
  readonly label: string;
  readonly endpoint: string;
  readonly route: '/api/calculate' | '/api/runs';
  readonly description: string;
}

export const API_SNIPPET_OPTIONS: readonly ApiSnippetOption[] = [
  {
    mode: 'calculate',
    label: 'Outputs',
    endpoint: 'POST /calculate',
    route: '/api/calculate',
    description:
      'Run this command in your terminal. The response contains only the calculation outputs.',
  },
  {
    mode: 'runs',
    label: 'Run + evidence',
    endpoint: 'POST /runs',
    route: '/api/runs',
    description:
      'Run this command in your terminal to create a verified run with report HTML, PDF, and evidence links.',
  },
];

export type ApiSnippetPreview =
  | {
      readonly kind: 'ready';
      readonly mode: ApiSnippetMode;
      readonly method: 'POST';
      readonly endpoint: string;
      readonly path: string;
      readonly url: string;
      readonly description: string;
      readonly command: string;
      readonly fragments: readonly ShellFragment[];
      readonly definitionUrl: string;
      readonly discoveryUrl: string;
    }
  | {
      readonly kind: 'unavailable';
      readonly mode: ApiSnippetMode;
      readonly endpoint: string;
      readonly description: string;
      readonly message: string;
      readonly definitionUrl?: string;
      readonly discoveryUrl: string;
    };

export interface BuildApiSnippetOptions {
  readonly mode: ApiSnippetMode;
  readonly baseUrl?: string;
  readonly origin?: string;
  readonly reportId?: string;
  readonly definition?: CalculationDefinition;
  readonly values: Readonly<Record<string, string>>;
}

const decimalInput = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function numericJson(value: number, kind?: 'int' | 'float'): string {
  if (Object.is(value, -0)) return kind === 'int' ? '0' : '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return value.toExponential();
  }
  const text = String(value);
  return kind === 'float' && !/[.eE]/.test(text) ? `${text}.0` : text;
}

export function inputJsonToken(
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

export function buildCalculationRequestBody(
  definition: CalculationDefinition,
  values: Readonly<Record<string, string>>,
): string {
  const entries = definition.inputs.map((input) => {
    const raw = Object.hasOwn(values, input.name) ? values[input.name] : '';
    return `${JSON.stringify(input.name)}:${inputJsonToken(raw, input.name, input.numericType)}`;
  });
  return `{"inputs":{${entries.join(',')}}}`;
}

export function reportApiPath(
  base: string,
  reportId: string,
  route: string,
): string {
  if (!route.startsWith('/api/')) {
    throw new Error('Unexpected calculation API path');
  }
  const normalizedBase = base.replace(/\/+$/, '');
  return `${normalizedBase}/api/reports/${encodeURIComponent(reportId)}${route.slice(4)}`;
}

function getSnippetOption(mode: ApiSnippetMode): ApiSnippetOption {
  return (
    API_SNIPPET_OPTIONS.find((option) => option.mode === mode) ??
    API_SNIPPET_OPTIONS[0]
  );
}

function shellUrlToken(url: string): string {
  if (/^[A-Za-z0-9._~:/@+-]+$/.test(url)) return url;
  return `'${url.replaceAll("'", "'\\''")}'`;
}

export function buildApiSnippet({
  mode,
  baseUrl = '',
  origin = '',
  reportId,
  definition,
  values,
}: BuildApiSnippetOptions): ApiSnippetPreview {
  const option = getSnippetOption(mode);
  const base = baseUrl.replace(/\/+$/, '');
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const hasAuthority = /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(base);
  const effectiveOrigin = hasAuthority ? '' : normalizedOrigin;
  const discoveryUrl = `${effectiveOrigin}${base}/api`;
  const definitionUrl = reportId
    ? `${effectiveOrigin}${reportApiPath(base, reportId, '/api/definition')}`
    : undefined;

  if (!reportId || !definition || !definitionUrl) {
    return {
      kind: 'unavailable',
      mode: option.mode,
      endpoint: option.endpoint,
      description: option.description,
      message: 'Load a report to show the command.',
      ...(definitionUrl ? { definitionUrl } : {}),
      discoveryUrl,
    };
  }

  try {
    const body = buildCalculationRequestBody(definition, values).replaceAll(
      "'",
      "'\\''",
    );
    const path = reportApiPath(base, reportId, option.route);
    const url = `${effectiveOrigin}${path}`;
    const fragments: ShellFragment[] = [
      { kind: 'command', text: 'curl' },
      { kind: 'plain', text: ' ' },
      { kind: 'option', text: '-sS --fail-with-body' },
      { kind: 'plain', text: ' \\\n  ' },
      { kind: 'url', text: shellUrlToken(url) },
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
      mode: option.mode,
      method: 'POST',
      endpoint: option.endpoint,
      path,
      url,
      description: option.description,
      command: fragments.map(({ text }) => text).join(''),
      fragments,
      definitionUrl,
      discoveryUrl,
    };
  } catch {
    return {
      kind: 'unavailable',
      mode: option.mode,
      endpoint: option.endpoint,
      description: option.description,
      message: 'Enter valid input values to show the command.',
      definitionUrl,
      discoveryUrl,
    };
  }
}
