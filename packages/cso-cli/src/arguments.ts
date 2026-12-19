import { resolve } from 'node:path';
import { PythonIdentifierSchema } from '@cs-object/core';
import { floatTokenPattern, jsonNumberPattern } from './json.ts';

export class UsageError extends Error {}

export interface DevelopmentOptions {
  readonly executionTimeoutMs?: number;
  readonly sourcePath: string;
  readonly functionName: string;
  readonly inputs: Record<string, number>;
  readonly inputTokens?: Readonly<Record<string, string>>;
  readonly outPath: string;
}

interface ParsedInputNumber {
  readonly value: number;
  readonly token: string;
}

function inputNumber(text: string): ParsedInputNumber {
  const value = Number(text);
  if (
    !jsonNumberPattern.test(text) ||
    !Number.isFinite(value) ||
    (!floatTokenPattern.test(text) && !Number.isSafeInteger(value))
  ) {
    throw new UsageError(
      'Inputs must be finite JSON numbers; integer tokens must be in the safe integer range',
    );
  }
  // Keep -0 as -0.0 because CLI commands do not read parameter declarations
  // before execution and installed float signed-zero checks require -0.0.
  return { value, token: Object.is(value, -0) ? '-0.0' : text };
}

// This option accepts a flat numeric object. Parse each JSON key before checking
// duplicates, including escaped spellings of the same parameter name.
function jsonInputs(text: string): [string, ParsedInputNumber][] {
  const entries: [string, ParsedInputNumber][] = [];
  const body = text.trim();
  try {
    JSON.parse(body);
  } catch {
    throw new UsageError('--inputs-json must be valid JSON');
  }
  if (!body.startsWith('{') || !body.endsWith('}')) {
    throw new UsageError('--inputs-json must be a JSON object of numbers');
  }
  let rest = body.slice(1, -1).trim();
  while (rest.length > 0) {
    const match =
      /^("(?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*")\s*:\s*([^,]+)(,|$)/.exec(
        rest,
      );
    if (!match || !match[1] || !match[2]) {
      throw new UsageError('--inputs-json must be a JSON object of numbers');
    }
    const key: unknown = JSON.parse(match[1]);
    if (typeof key !== 'string') throw new UsageError('Invalid input name');
    entries.push([key, inputNumber(match[2].trim())]);
    rest = rest.slice(match[0].length).trim();
    if (match[3] === ',' && rest.length === 0) {
      throw new UsageError('--inputs-json cannot have a trailing comma');
    }
  }
  return entries;
}

export function parseCliArgs(args: readonly string[]): DevelopmentOptions {
  const values = new Map<string, string>();
  const inputs = new Map<string, number>();
  const inputTokens = new Map<string, string>();
  const setInput = (spelling: string, parsed: ParsedInputNumber) => {
    if (!PythonIdentifierSchema.safeParse(spelling).success) {
      throw new UsageError(`Input ${spelling} is not a valid Python parameter`);
    }
    // Python applies NFKC normalization when parsing source identifiers.
    const name = spelling.normalize('NFKC');
    if (!PythonIdentifierSchema.safeParse(name).success) {
      throw new UsageError(
        `Input ${spelling} does not normalize to a valid Python parameter`,
      );
    }
    if (inputs.has(name))
      throw new UsageError(`Input ${name} was provided more than once`);
    inputs.set(name, parsed.value);
    inputTokens.set(name, parsed.token);
  };
  const allowed = new Set([
    '--timeout',
    '--source',
    '--function',
    '--out',
    '--inputs-json',
    '--input',
  ]);
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    const value = args[index + 1];
    if (!option || !allowed.has(option))
      throw new UsageError(`Unknown option ${option}`);
    if (!value || value.startsWith('--'))
      throw new UsageError(`${option} requires a value`);
    if (option !== '--input') {
      if (values.has(option))
        throw new UsageError(`${option} was provided more than once`);
      values.set(option, value);
    }
    if (option === '--input') {
      const separator = value.indexOf('=');
      if (separator < 1)
        throw new UsageError('--input must use name=value format');
      setInput(
        value.slice(0, separator),
        inputNumber(value.slice(separator + 1)),
      );
    } else if (option === '--inputs-json') {
      for (const [name, number] of jsonInputs(value)) setInput(name, number);
    }
  }
  const source = values.get('--source');
  const functionName = values.get('--function');
  const out = values.get('--out');
  if (!source) throw new UsageError('--source is required');
  if (!functionName || !PythonIdentifierSchema.safeParse(functionName).success)
    throw new UsageError('--function requires a valid Python identifier');
  const normalizedFunction = functionName.normalize('NFKC');
  if (!PythonIdentifierSchema.safeParse(normalizedFunction).success) {
    throw new UsageError(
      '--function does not normalize to a valid Python identifier',
    );
  }
  if (!out) throw new UsageError('--out is required');
  return {
    ...(values.has('--timeout')
      ? { executionTimeoutMs: executionTimeout(values.get('--timeout') ?? '') }
      : {}),
    sourcePath: resolve(source),
    functionName: normalizedFunction,
    outPath: resolve(out),
    inputs: Object.fromEntries(inputs),
    inputTokens: Object.fromEntries(inputTokens),
  };
}

export function executionTimeout(value: string): number {
  const seconds = Number(value);
  const coefficient = value.split(/[eE]/u)[0] ?? '';
  const zeroSpelling = !/[1-9]/u.test(coefficient);
  const milliseconds = zeroSpelling
    ? 0
    : seconds === 0
      ? 1
      : Math.ceil(seconds * 1000);
  if (
    !jsonNumberPattern.test(value) ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    (value.startsWith('-') && !zeroSpelling) ||
    !Number.isSafeInteger(milliseconds)
  )
    throw new UsageError(
      '--timeout requires a nonnegative duration in seconds; zero disables the deadline',
    );
  return milliseconds;
}

export const help = `Usage: cso <verify|html|pdf|bindings|authoring|calc|lint|render-pages|dev|dev-export|dev-render> [arguments]
Use cso <command> --help for usage. dev-export and dev-render require
--source <file.cso.py> --function <name> --out <path>.

verify evaluates documented formulas and optional independent references.
Development export/render establishes no numerical verification or independent
reference agreement. Inspect every PDF page before delivery.

Commands:
  authoring              Read, export, or verify version-matched authoring guidance and agent skills.
  calc                   Discover, scaffold, find callers, and check .cso.py calculations.
  lint                   Run static authoring quality checks on .cso.py files and SVGs.
  render-pages           Rasterize a PDF to PNG pages via pdftoppm for visual inspection.
  dev                    Serve a verified calculation, editable inputs and report on localhost.
  bindings               Generate typed calculation handles; --check reports stale files without writing.
  dev-export             Export CSO JSON using the selected installed Python module.
  dev-render             Render an unverified math-only PDF; warn about omitted document content.
  verify                 Execute once and verify formulas; use cso verify --help.
  html                   Verify once and publish standalone HTML; --check-layout adds browser checks.
  pdf                    Verify once, retain evidence unless --no-evidence, and atomically publish a PDF.

Options:
  --input <name=number>   Repeat for distinct Python function parameters.
  --inputs-json <object> Flat JSON object of numeric parameters; duplicates rejected.
  --help                 Show usage without executing Python or launching Chromium.

Paths resolve from the caller's directory. Set PYTHON to the interpreter with the
cs-object wheel installed. dev-render requires Playwright Chromium.
Development exit codes: 0 exported/rendered, 1 execution/render/write failed,
2 invalid usage. verify/html/pdf --format json emit one public CommandReport.
`;
