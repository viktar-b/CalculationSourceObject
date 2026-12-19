import { runPythonProcess } from './python-process.ts';

export const authoringHelp = `Usage: cso authoring [topic] [--list] [--json] [--out <file> | --out-dir <dir> [--check | --force]]

Read, export, or verify the version-matched calculation authoring contract,
disclosed reference topics, runnable exemplars, and agent skills from the
installed cs-object package.
Python-only equivalent: python -m cso_python authoring [arguments]
Set PYTHON to the interpreter with cs-object installed.
Exit codes: 0 success, 1 write/check/process failure, 2 invalid usage.
`;

export function authoringCommand(args: string[]): number {
  const result = runPythonProcess({
    command: 'authoring',
    args,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.signal) {
    const message =
      result.error?.message ?? `Python terminated by ${result.signal}`;
    if (args.includes('--json')) {
      process.stdout.write(
        `${JSON.stringify({
          ok: false,
          diagnostics: [{ code: 'PYTHON_PROCESS_FAILED', message }],
        })}\n`,
      );
    } else {
      process.stderr.write(`error: ${message}\n`);
    }
    return 1;
  }
  process.stdout.write(result.stdout);
  return result.status ?? 1;
}
