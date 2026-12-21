import { UsageError } from './arguments.ts';
import {
  type PythonProcessResult,
  runPythonProcess,
  runPythonProcessAsync,
} from './python-process.ts';

export const lintHelp = `Usage: cso lint [path | --all] [--project-root <dir>] [--strict] [--json]

Run static authoring quality checks on .cso.py files and co-located SVG figures
without executing authored code.
  --all                 Lint all .cso.py calculations under --project-root or the current directory.
  --project-root <dir>  Resolve _cso_bindings callees relative to this directory.
  --strict              Exit 1 when warnings are present as well as errors.
  --json                Emit structured JSON output.
Exit codes: 0 clean (or warnings only without --strict), 1 findings, 2 invalid usage.
`;

export interface LintFinding {
  readonly path: string;
  readonly line: number;
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly fix: string;
}

export interface LintReport {
  readonly ok: boolean;
  readonly root: string;
  readonly checkedFiles: number;
  readonly counts: {
    readonly error: number;
    readonly warning: number;
    readonly info: number;
  };
  readonly findings: LintFinding[];
}

function parseLintResult(result: {
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error?: Error;
}): {
  readonly exitCode: 0 | 1 | 2;
  readonly report?: LintReport;
  readonly raw: string;
} {
  if (result.error || result.signal) {
    const message =
      result.error?.message ?? `Python terminated by ${result.signal}`;
    return {
      exitCode: 1,
      raw: JSON.stringify({
        ok: false,
        diagnostics: [{ code: 'PYTHON_PROCESS_FAILED', message }],
      }),
    };
  }
  const raw = result.stdout.toString('utf8').trim();
  const exitCode: 0 | 1 | 2 =
    result.status === 0 ? 0 : result.status === 2 ? 2 : 1;
  try {
    const parsed = JSON.parse(raw) as LintReport;
    if (Array.isArray(parsed.findings)) {
      return { exitCode, report: parsed, raw };
    }
  } catch {
    if (result.stderr) process.stderr.write(result.stderr);
  }
  return { exitCode, raw };
}

export function runLint(options: {
  readonly target: string;
  readonly projectRoot?: string;
  readonly strict?: boolean;
}): {
  readonly exitCode: 0 | 1 | 2;
  readonly report?: LintReport;
  readonly raw: string;
} {
  const args = [options.target];
  if (options.projectRoot) args.push('--project-root', options.projectRoot);
  if (options.strict) args.push('--strict');
  return parseLintResult(
    runPythonProcess({
      command: 'lint',
      args,
      maxBuffer: 32 * 1024 * 1024,
    }),
  );
}

export async function runLintAsync(options: {
  readonly target: string;
  readonly projectRoot?: string;
  readonly strict?: boolean;
}): Promise<{
  readonly exitCode: 0 | 1 | 2;
  readonly report?: LintReport;
  readonly raw: string;
}> {
  const args = [options.target];
  if (options.projectRoot) args.push('--project-root', options.projectRoot);
  if (options.strict) args.push('--strict');
  const result: PythonProcessResult = await runPythonProcessAsync({
    command: 'lint',
    args,
    maxBuffer: 32 * 1024 * 1024,
  });
  return parseLintResult(result);
}

export function lintCommand(args: string[]): number {
  let target = '.';
  let sawTarget = false;
  let all = false;
  let projectRoot: string | undefined;
  let strict = false;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--all') all = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--project-root') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) {
        throw new UsageError('--project-root requires a directory');
      }
      projectRoot = value;
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else {
      if (sawTarget) throw new UsageError(`Unexpected argument ${arg}`);
      target = arg;
      sawTarget = true;
    }
  }
  if (all && sawTarget) {
    throw new UsageError('--all cannot be combined with a path argument');
  }
  const resolvedTarget = all ? (projectRoot ?? '.') : target;
  const outcome = runLint({ target: resolvedTarget, projectRoot, strict });
  if (asJson) {
    process.stdout.write(`${outcome.raw}\n`);
    return outcome.exitCode;
  }
  if (!outcome.report) {
    process.stderr.write(`${outcome.raw}\n`);
    return outcome.exitCode;
  }
  for (const item of outcome.report.findings) {
    process.stdout.write(
      `${item.path}:${item.line} [${item.severity}] ${item.code} ${item.message}\n  fix: ${item.fix}\n`,
    );
  }
  const { error, warning, info } = outcome.report.counts;
  process.stdout.write(
    `Checked ${outcome.report.checkedFiles} file(s): ${error} error(s), ${warning} warning(s), ${info} info.\n`,
  );
  return outcome.exitCode;
}
