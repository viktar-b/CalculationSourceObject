import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { ArtifactPlanSchema, type ArtifactPlan } from '@cs-object/core';
import { parseCliArgs, UsageError } from './arguments.ts';
import { writeAtomically } from './atomic-file.ts';
import { stringifyJson } from './json.ts';
import { runPythonProcess } from './python-process.ts';
import { parseStrictJson } from './strict-json.ts';

export const artifactHelp = `Usage: cso artifact <file.cso.py> --function <name> --out <path.html>

Compile a supported calculation into an interactive, self-contained HTML file.
Inputs and formulas are evaluated in the browser. Set PYTHON to the interpreter
with the matching cs-object package installed. Exit codes: 0 success, 1 export
failure, 2 invalid usage.
`;

export function parseArtifactArgs(args: readonly string[]) {
  const [source, ...flags] = args;
  if (!source || source.startsWith('--'))
    throw new UsageError('A source file is required');
  for (let index = 0; index < flags.length; index += 2) {
    if (flags[index] !== '--function' && flags[index] !== '--out')
      throw new UsageError(`Unknown option ${flags[index]}`);
  }
  return parseCliArgs(['--source', source, ...flags]);
}

export function buildArtifactHtml(
  plan: ArtifactPlan,
  runtime: string,
  css: string,
): string {
  // HTML parsing normalizes CR and CRLF before the browser checks the script hash.
  const script = runtime.replace(/\r\n?/g, '\n');
  const scriptHash = createHash('sha256').update(script).digest('base64');
  const policy = `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'`;
  // A JSON script is raw text to the HTML parser, even with a non-JavaScript MIME type.
  const json = stringifyJson(plan).replaceAll('<', '\\u003c');
  const title = plan.title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title><style>${css}</style></head><body>`,
    '<div id="cso-artifact"></div><noscript>Enable JavaScript to use this calculator.</noscript>',
    `<script id="cso-plan" type="application/json">${json}</script>`,
    `<script>${script}</script></body></html>`,
  ].join('');
}

export function artifactCommand(args: readonly string[]): number {
  if (args.includes('--help')) {
    process.stdout.write(artifactHelp);
    return 0;
  }
  try {
    const { sourcePath, functionName, outPath } = parseArtifactArgs(args);
    if (
      existsSync(outPath) &&
      realpathSync(outPath) === realpathSync(sourcePath)
    )
      throw new UsageError(
        '--out must be different from the calculation source',
      );
    const result = runPythonProcess({
      command: 'artifact-plan',
      args: [sourcePath, '--function', functionName],
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.signal) throw new Error(`Python terminated by ${result.signal}`);
    if (result.status !== 0) {
      const message =
        result.stderr.toString('utf8').trim() ||
        result.stdout.toString('utf8').trim();
      throw new Error(
        message || `Python artifact-plan exited with status ${result.status}`,
      );
    }
    if (result.stderr.length) process.stderr.write(result.stderr);
    const response = parseStrictJson(
      new TextDecoder('utf-8', { fatal: true }).decode(result.stdout),
    );
    if (
      !response ||
      typeof response !== 'object' ||
      !('ok' in response) ||
      response.ok !== true ||
      !('plan' in response)
    )
      throw new Error('Invalid response from the Python artifact planner');
    const plan = ArtifactPlanSchema.parse(response.plan);
    const runtime = readFileSync(
      new URL('./browser/artifact.js', import.meta.url),
      'utf8',
    );
    const css = readFileSync(
      new URL('./browser/artifact.css', import.meta.url),
      'utf8',
    );
    writeAtomically(outPath, buildArtifactHtml(plan, runtime, css));
    process.stdout.write(`Interactive calculator written to ${outPath}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    return error instanceof UsageError ? 2 : 1;
  }
}
