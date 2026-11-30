import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ArtifactManifestSchema,
  ArtifactPlanSchema,
  type ArtifactCollection,
  type ArtifactPlan,
} from '@cs-object/core';
import { writeAtomically } from './atomic-file.ts';
import { stringifyJson } from './json.ts';
import { runPythonProcess } from './python-process.ts';
import { parseStrictJson } from './strict-json.ts';

export function buildArtifactHtml(
  payload: ArtifactCollection,
  runtime: string,
  css: string,
): string {
  // HTML parsing normalizes CR and CRLF before the browser checks the script hash.
  const script = runtime.replace(/\r\n?/g, '\n');
  const scriptHash = createHash('sha256').update(script).digest('base64');
  const policy = `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'`;
  // A JSON script is raw text to the HTML parser, even with a non-JavaScript MIME type.
  const json = stringifyJson(payload).replaceAll('<', '\\u003c');
  const title = payload.reports[0].title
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

function compilePlan(sourcePath: string, functionName: string): ArtifactPlan {
  const result = runPythonProcess({
    command: 'artifact-plan',
    moduleDirectory: fileURLToPath(new URL('./python/', import.meta.url)),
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
  return ArtifactPlanSchema.parse(response.plan);
}

function protectInput(inputPath: string, outPath: string) {
  if (
    inputPath === outPath ||
    (existsSync(outPath) &&
      existsSync(inputPath) &&
      realpathSync(outPath) === realpathSync(inputPath))
  ) {
    throw new Error(
      `artifact.html must be different from the input file ${inputPath}`,
    );
  }
}

function compileManifest(
  manifestPath: string,
  outPath: string,
): ArtifactCollection {
  const manifest = parseStrictJson(
    new TextDecoder('utf-8', { fatal: true }).decode(
      readFileSync(manifestPath),
    ),
  );
  const [first, ...rest] = ArtifactManifestSchema.parse(manifest);
  const project = dirname(manifestPath);
  function compileReport(report: typeof first) {
    const sourcePath = resolve(project, report.source);
    protectInput(sourcePath, outPath);
    if (report.reference)
      protectInput(resolve(project, report.reference), outPath);
    try {
      const plan = compilePlan(sourcePath, report.function.normalize('NFKC'));
      return { id: report.id, title: report.title, plan };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Report "${report.id}" (${report.source}, ${report.function}): ${detail}`,
      );
    }
  }
  return { reports: [compileReport(first), ...rest.map(compileReport)] };
}

export function buildArtifactProject() {
  const sourcePath = resolve('reports.json');
  const outPath = resolve('artifact.html');
  protectInput(sourcePath, outPath);
  const payload = compileManifest(sourcePath, outPath);
  const runtime = readFileSync(
    new URL('./browser/artifact.js', import.meta.url),
    'utf8',
  );
  const css = readFileSync(
    new URL('./browser/artifact.css', import.meta.url),
    'utf8',
  );
  writeAtomically(outPath, buildArtifactHtml(payload, runtime, css));
  process.stdout.write(`Interactive calculator written to ${outPath}\n`);
}
