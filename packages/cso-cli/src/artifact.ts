import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ArtifactManifestSchema,
  ArtifactPlanSchema,
  type ArtifactCollection,
  type ArtifactPlan,
} from '@cs-object/core';
import { protectInput, writeAtomically } from './atomic-file.ts';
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

function compilePlan(
  sourcePath: string,
  functionName: string,
  projectRoot?: string,
): ArtifactPlan {
  const result = runPythonProcess({
    command: 'artifact-plan',
    moduleDirectory: fileURLToPath(new URL('./python/', import.meta.url)),
    args: [
      sourcePath,
      '--function',
      functionName,
      ...(projectRoot ? ['--project-root', projectRoot] : []),
    ],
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

export function compileManifest(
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
  const projectRoot = realpathSync(project);
  function resolveContainedSource(source: string): string {
    const resolved = realpathSync(resolve(project, source));
    const within = relative(projectRoot, resolved);
    if (
      within === '..' ||
      within.startsWith(`..${sep}`) ||
      isAbsolute(within)
    ) {
      throw new Error('Source resolves outside the project directory');
    }
    if (!statSync(resolved).isFile()) {
      throw new Error('Source is not a regular file');
    }
    return resolved;
  }
  function resolveContainedDirectory(directory: string): string {
    const resolved = realpathSync(resolve(project, directory));
    const within = relative(projectRoot, resolved);
    if (
      within === '..' ||
      within.startsWith(`..${sep}`) ||
      isAbsolute(within)
    ) {
      throw new Error('Project root resolves outside the project directory');
    }
    if (!statSync(resolved).isDirectory()) {
      throw new Error('Project root is not a directory');
    }
    return resolved;
  }
  function compileReport(report: typeof first) {
    const sourcePath = resolve(project, report.source);
    protectInput(sourcePath, outPath, 'artifact.html');
    if (report.reference)
      protectInput(resolve(project, report.reference), outPath, 'artifact.html');
    try {
      const realSource = resolveContainedSource(report.source);
      protectInput(realSource, outPath, 'artifact.html');
      const realProjectRoot = report.projectRoot
        ? resolveContainedDirectory(report.projectRoot)
        : undefined;
      const plan = compilePlan(
        realSource,
        report.function.normalize('NFKC'),
        realProjectRoot,
      );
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
  protectInput(sourcePath, outPath, 'artifact.html');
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
