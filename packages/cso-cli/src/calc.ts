import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { PythonIdentifierSchema } from '@cs-object/core';
import type { Browser } from 'playwright';
import { UsageError } from './arguments.ts';
import { writeAtomically } from './atomic-file.ts';
import { type LintReport, runLintAsync } from './lint.ts';
import { loadReportManifest } from './manifest.ts';
import { runPythonProcess } from './python-process.ts';
import { executeAndVerifyAsync } from './verification.ts';

export const calcHelp = `Usage: cso calc <list|new|callers|check> [arguments]

Manage, discover, and verify .cso.py calculations in a project.
  list [dir] [--project-root <dir>] [--json]
      List calculations with inputs, outputs, and _cso_bindings imports.
  new <file.cso.py> [--id <id>] [--title <title>] [--with-svg] [--register <reports.json>] [--json]
      Scaffold a minimal self-explanatory calculation (zero filler text()).
  callers <file.cso.py> [--project-root <dir>] [--json]
      Find every downstream .cso.py importing a calculation's binding handle.
  check [<file.cso.py> | --all | --affected <ref> | --manifest <reports.json>]
        [--project-root <dir>] [--function <name>] [--bindings] [--layout]
        [--pdf-dir <dir>] [--lint] [--strict] [--concurrency <n>] [--json]
      Run bindings, verify, optional HTML layout check, PDF render, and lint.
Exit codes: 0 success, 1 failure, 2 invalid usage.
`;

interface CatalogEntry {
  readonly path: string;
  readonly module?: string | null;
  readonly function?: string;
  readonly id?: string;
  readonly title?: string;
  readonly inputs?: unknown[];
  readonly outputs?: string[];
  readonly imports?: string[];
  readonly error?: string;
}

interface CatalogListResponse {
  readonly ok: boolean;
  readonly root: string;
  readonly calculations: CatalogEntry[];
}

interface CatalogCallersResponse {
  readonly ok: boolean;
  readonly root: string;
  readonly target: string;
  readonly bindingModule: string;
  readonly callers: { readonly path: string; readonly imports: string[] }[];
}

function runCatalog<T>(args: string[]): {
  status: number;
  data?: T;
  raw: string;
} {
  const result = runPythonProcess({
    command: 'catalog',
    args,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.signal) {
    const message =
      result.error?.message ?? `Python terminated by ${result.signal}`;
    return {
      status: 1,
      raw: JSON.stringify({
        ok: false,
        diagnostics: [{ code: 'PYTHON_PROCESS_FAILED', message }],
      }),
    };
  }
  const raw = result.stdout.toString('utf8').trim();
  try {
    return { status: result.status ?? 1, data: JSON.parse(raw) as T, raw };
  } catch {
    if (result.stderr) process.stderr.write(result.stderr);
    return { status: result.status ?? 1, raw };
  }
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

function slugToTitle(slug: string): string {
  return slug
    .replace(/\.cso\.py$/, '')
    .split(/[_\-/]+/)
    .filter(Boolean)
    .map((part, index) =>
      index === 0 ? part[0].toUpperCase() + part.slice(1) : part,
    )
    .join(' ');
}

function slugToId(slug: string): string {
  return slug
    .replace(/\.cso\.py$/, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function listCommand(args: string[]): number {
  let target = '.';
  let sawTarget = false;
  let projectRoot: string | undefined;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') asJson = true;
    else if (arg === '--project-root') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--project-root requires a directory');
      projectRoot = value;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!sawTarget) {
      target = arg;
      sawTarget = true;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  const pyArgs = ['list', target];
  if (projectRoot) pyArgs.push('--project-root', projectRoot);
  const res = runCatalog<CatalogListResponse>(pyArgs);
  if (asJson) {
    process.stdout.write(`${res.raw}\n`);
    return res.status;
  }
  if (!res.data?.ok) {
    process.stderr.write(`${res.raw}\n`);
    return res.status || 1;
  }
  for (const item of res.data.calculations) {
    if (item.error && !item.function) {
      process.stdout.write(`${item.path}  ERROR: ${item.error}\n`);
      continue;
    }
    const outputs = (item.outputs ?? []).join(', ');
    process.stdout.write(
      `${item.path}:${item.function}  [${item.id || '-'}]  ${item.title || ''}  -> {${outputs}}\n`,
    );
  }
  return 0;
}

function callersCommand(args: string[]): number {
  let target: string | undefined;
  let projectRoot: string | undefined;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') asJson = true;
    else if (arg === '--project-root') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--project-root requires a directory');
      projectRoot = value;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!target) {
      target = arg;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  if (!target) throw new UsageError('A target .cso.py file is required');
  const root = projectRoot ?? dirname(resolve(target));
  const res = runCatalog<CatalogCallersResponse>([
    'callers',
    target,
    '--project-root',
    root,
  ]);
  if (asJson) {
    process.stdout.write(`${res.raw}\n`);
    return res.status;
  }
  if (!res.data?.ok) {
    process.stderr.write(`${res.raw}\n`);
    return res.status || 1;
  }
  if (res.data.callers.length === 0) {
    process.stdout.write(`No callers found for ${res.data.target}.\n`);
    return 0;
  }
  for (const caller of res.data.callers) {
    process.stdout.write(`${caller.path}  (${caller.imports.join(', ')})\n`);
  }
  return 0;
}

function newCommand(args: string[]): number {
  let fileArg: string | undefined;
  let idArg: string | undefined;
  let titleArg: string | undefined;
  let withSvg = false;
  let registerPath: string | undefined;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--with-svg') withSvg = true;
    else if (arg === '--json') asJson = true;
    else if (arg === '--id') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--id requires a value');
      idArg = value;
    } else if (arg === '--title') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--title requires a value');
      titleArg = value;
    } else if (arg === '--register') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--register requires a reports.json path');
      registerPath = value;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!fileArg) {
      fileArg = arg;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  if (!fileArg) throw new UsageError('A destination .cso.py path is required');
  if (!fileArg.endsWith('.cso.py')) {
    throw new UsageError('Calculation path must end with .cso.py');
  }
  const stem = basename(fileArg, '.cso.py');
  if (!PythonIdentifierSchema.safeParse(stem).success) {
    throw new UsageError(
      `Filename stem '${stem}' must be a valid Python identifier`,
    );
  }
  const destination = resolve(fileArg);
  if (existsSync(destination)) {
    const message = `File already exists: ${destination}`;
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, diagnostics: [{ code: 'FILE_EXISTS', message }] })}\n`,
      );
    } else {
      process.stderr.write(`error: ${message}\n`);
    }
    return 1;
  }
  const baseSlug = stem === 'calculate' ? basename(dirname(destination)) : stem;
  const calcId = idArg ?? slugToId(baseSlug);
  const title = titleArg ?? slugToTitle(baseSlug);
  const figureImport = withSvg ? ', figure' : '';
  const figureCall = withSvg
    ? [
        '    figure(',
        '        id="diagram",',
        '        path="diagram.svg",',
        '        media_type="image/svg+xml",',
        `        caption=${JSON.stringify(`${title} geometry`)},`,
        '        alt="Diagram labelled x_in",',
        '    )',
        '',
      ].join('\n')
    : '';
  const source = [
    'from typing import Annotated',
    '',
    `from cso_python import CalculationResults, bounds, calculation${figureImport}, section, symbol`,
    '',
    '',
    `@calculation(id=${JSON.stringify(calcId)}, title=${JSON.stringify(title)})`,
    `@section(id=${JSON.stringify(calcId)}, title=${JSON.stringify(title)}, root=True)`,
    'def calculate(',
    '    input_value: Annotated[',
    '        float,',
    '        symbol(glyph="x_{in}", description="Input quantity", unit="mm"),',
    '        bounds(gt=0),',
    '    ] = 100.0,',
    ') -> CalculationResults:',
    `${figureCall}    result_value: Annotated[`,
    '        float,',
    '        symbol(glyph="y_{out}", description="Result quantity", unit="mm"),',
    '    ] = input_value',
    '    return {"result_value": result_value}',
    '',
  ].join('\n');
  writeAtomically(destination, source);
  const created: string[] = [destination];
  if (withSvg) {
    const svgPath = join(dirname(destination), 'diagram.svg');
    if (!existsSync(svgPath)) {
      const svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">',
        '  <rect width="320" height="160" fill="#ffffff"/>',
        '  <rect x="70" y="35" width="180" height="80" fill="#dbeaf4" stroke="#1e3a5f" stroke-width="2"/>',
        '  <line x1="70" y1="132" x2="250" y2="132" stroke="#667085" stroke-width="1"/>',
        '  <text x="160" y="148" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#101828">x<tspan baseline-shift="sub" font-size="10">in</tspan></text>',
        '</svg>',
        '',
      ].join('\n');
      writeAtomically(svgPath, svg);
      created.push(svgPath);
    }
  }
  let registered = false;
  if (registerPath) {
    const manifestPath = resolve(registerPath);
    const entries = existsSync(manifestPath)
      ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
          string,
          unknown
        >[])
      : [];
    const relSource = toPosix(relative(dirname(manifestPath), destination));
    if (!entries.some((entry) => entry.id === calcId)) {
      entries.push({
        id: calcId,
        title,
        source: relSource,
        function: 'calculate',
      });
      writeAtomically(manifestPath, `${JSON.stringify(entries, null, 2)}\n`);
      registered = true;
    }
  }
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, id: calcId, title, created, registered })}\n`,
    );
  } else {
    for (const item of created) process.stdout.write(`created ${item}\n`);
    if (registered && registerPath) {
      process.stdout.write(`registered ${calcId} in ${registerPath}\n`);
    }
  }
  return 0;
}

function collectAffectedFiles(
  ref: string,
  projectRoot: string,
  allPaths: readonly string[],
): Set<string> | undefined {
  const diff = spawnSync('git', ['diff', '--name-only', ref], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  const status = spawnSync(
    'git',
    ['status', '--porcelain', '--untracked-files=all'],
    {
      cwd: projectRoot,
      encoding: 'utf8',
    },
  );
  if (diff.status !== 0 && status.status !== 0) return undefined;
  const gitRootRes = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  const gitRoot =
    gitRootRes.status === 0 ? gitRootRes.stdout.trim() : projectRoot;
  const changed = new Set<string>();
  for (const line of (diff.stdout || '').split('\n')) {
    if (line.trim()) changed.add(resolve(gitRoot, line.trim()));
  }
  for (const line of (status.stdout || '').split('\n')) {
    const rawEntry = line.slice(3).trim();
    if (!rawEntry) continue;
    const file = rawEntry.includes(' -> ')
      ? (rawEntry.split(' -> ').at(-1)?.trim() ?? '')
      : rawEntry;
    if (file) changed.add(resolve(gitRoot, file));
  }
  const relChanged = new Set<string>();
  for (const abs of changed) {
    const rel = toPosix(relative(projectRoot, abs));
    if (rel.startsWith('..')) continue;
    if (rel.endsWith('.cso.py')) {
      relChanged.add(rel);
    } else if (rel.endsWith('.py') || rel.endsWith('.svg')) {
      const folder = toPosix(dirname(rel));
      for (const candidate of allPaths) {
        if (toPosix(dirname(candidate)) === folder) {
          relChanged.add(candidate);
        }
      }
    }
  }
  return relChanged;
}

interface CheckTarget {
  readonly id?: string;
  readonly path: string;
  readonly sourcePath: string;
  readonly functionName: string;
  readonly projectRoot?: string;
  readonly referencePath?: string;
}

function runBindingsStep(projectRoot: string, asJson: boolean): number | null {
  const bind = runPythonProcess({
    command: 'bindings',
    args: [projectRoot],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (!bind.error && !bind.signal && bind.status === 0) return null;
  const detail =
    bind.error?.message ??
    (bind.stderr.toString('utf8') || bind.stdout.toString('utf8')).trim();
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        stage: 'bindings',
        root: projectRoot,
        detail,
      })}\n`,
    );
  } else {
    process.stderr.write(`bindings failed: ${detail}\n`);
  }
  return bind.status === 2 ? 2 : 1;
}

function parseConcurrency(raw: string, source: string): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 64) {
    throw new UsageError(`${source} must be an integer between 1 and 64`);
  }
  return parsed;
}

function defaultConcurrency(): number {
  const envRaw = process.env.CSO_VERIFY_CONCURRENCY?.trim();
  if (envRaw) {
    return parseConcurrency(envRaw, 'CSO_VERIFY_CONCURRENCY');
  }
  return Math.min(4, Math.max(1, availableParallelism()));
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let firstError: unknown;
  let hasError = false;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!hasError) {
      const index = nextIndex;
      if (index >= items.length) return;
      nextIndex += 1;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
        return;
      }
    }
  });
  await Promise.allSettled(workers);
  if (hasError) throw firstError;
  return results;
}

async function checkCommand(args: string[]): Promise<number> {
  let targetArg: string | undefined;
  let all = false;
  let affectedRef: string | undefined;
  let manifestArg: string | undefined;
  let projectRootArg: string | undefined;
  let functionFilter: string | undefined;
  let runBindings = false;
  let layout = false;
  let pdfDirArg: string | undefined;
  let withLint = false;
  let strict = false;
  let asJson = false;
  let concurrencyArg: number | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--all') all = true;
    else if (arg === '--bindings') runBindings = true;
    else if (arg === '--layout') layout = true;
    else if (arg === '--lint') withLint = true;
    else if (arg === '--strict') {
      withLint = true;
      strict = true;
    } else if (arg === '--json') asJson = true;
    else if (arg === '--concurrency') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--concurrency requires an integer');
      concurrencyArg = parseConcurrency(value, '--concurrency');
    } else if (arg === '--affected') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--affected requires a git ref');
      affectedRef = value;
    } else if (arg === '--manifest') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--manifest requires a reports.json path');
      if (manifestArg)
        throw new UsageError('--manifest was provided more than once');
      manifestArg = value;
    } else if (arg === '--project-root') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--project-root requires a directory');
      projectRootArg = value;
    } else if (arg === '--function') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--function requires a name');
      functionFilter = value;
    } else if (arg === '--pdf-dir') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--pdf-dir requires a directory');
      pdfDirArg = value;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!targetArg) {
      targetArg = arg;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  const modeCount =
    Number(Boolean(targetArg)) +
    Number(all) +
    Number(Boolean(affectedRef)) +
    Number(Boolean(manifestArg));
  if (modeCount !== 1) {
    throw new UsageError(
      'Specify exactly one of <file.cso.py>, --all, --affected <ref>, or --manifest <reports.json>',
    );
  }
  if (manifestArg && projectRootArg) {
    throw new UsageError('--project-root cannot be combined with --manifest');
  }

  let reportRoot: string;
  let manifestPathOut: string | undefined;
  let targets: CheckTarget[] = [];
  let brokenEntries: CatalogEntry[] = [];

  if (manifestArg) {
    let loaded: ReturnType<typeof loadReportManifest>;
    try {
      loaded = loadReportManifest(manifestArg);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (asJson) {
        process.stdout.write(
          `${JSON.stringify({
            ok: false,
            stage: 'manifest',
            manifest: resolve(manifestArg),
            detail,
          })}\n`,
        );
      } else {
        process.stderr.write(`manifest failed: ${detail}\n`);
      }
      return 1;
    }
    reportRoot = loaded.manifestRoot;
    manifestPathOut = loaded.manifestPath;
    if (runBindings) {
      for (const root of loaded.projectRoots) {
        const failureCode = runBindingsStep(root, asJson);
        if (failureCode !== null) return failureCode;
      }
    }
    targets = loaded.entries
      .filter((item) => !functionFilter || item.functionName === functionFilter)
      .map((item) => ({
        id: item.entry.id,
        path: item.entry.source,
        sourcePath: item.sourcePath,
        functionName: item.functionName,
        ...(item.projectRoot ? { projectRoot: item.projectRoot } : {}),
        ...(item.referencePath ? { referencePath: item.referencePath } : {}),
      }));
  } else {
    const projectRoot = resolve(
      projectRootArg ?? (targetArg ? dirname(resolve(targetArg)) : '.'),
    );
    reportRoot = projectRoot;
    if (runBindings) {
      const failureCode = runBindingsStep(projectRoot, asJson);
      if (failureCode !== null) return failureCode;
    }
    const listTarget = targetArg ? resolve(targetArg) : projectRoot;
    const listed = runCatalog<CatalogListResponse>([
      'list',
      listTarget,
      '--project-root',
      projectRoot,
    ]);
    if (!listed.data?.ok) {
      process.stderr.write(`${listed.raw}\n`);
      return listed.status || 1;
    }
    let entries = listed.data.calculations.filter((item) => item.function);
    brokenEntries = listed.data.calculations.filter(
      (item) => !item.function && item.error,
    );
    if (functionFilter) {
      entries = entries.filter((item) => item.function === functionFilter);
    }
    if (affectedRef) {
      const seeds = collectAffectedFiles(
        affectedRef,
        projectRoot,
        entries.map((item) => item.path),
      );
      if (!seeds) {
        throw new UsageError(
          `Could not inspect git diff against ${affectedRef} from ${projectRoot}`,
        );
      }
      const queue = [...seeds];
      const affected = new Set(seeds);
      while (queue.length > 0) {
        const current = queue.pop();
        if (!current) continue;
        const callers = runCatalog<CatalogCallersResponse>([
          'callers',
          resolve(projectRoot, current),
          '--project-root',
          projectRoot,
        ]);
        for (const caller of callers.data?.callers ?? []) {
          if (!affected.has(caller.path)) {
            affected.add(caller.path);
            queue.push(caller.path);
          }
        }
      }
      entries = entries.filter((item) => affected.has(item.path));
      brokenEntries = brokenEntries.filter((item) => affected.has(item.path));
    }
    targets = entries.map((entry) => ({
      ...(entry.id ? { id: entry.id } : {}),
      path: entry.path,
      sourcePath: resolve(projectRoot, entry.path),
      functionName: entry.function ?? 'calculate',
      projectRoot,
    }));
  }

  const pdfDir = pdfDirArg ? resolve(pdfDirArg) : undefined;
  const tempDir =
    layout && !pdfDir
      ? mkdtempSync(join(tmpdir(), 'cso-calc-check-'))
      : undefined;
  if (pdfDir) mkdirSync(pdfDir, { recursive: true });
  const results: {
    id?: string;
    path: string;
    function: string;
    ok: boolean;
    pdf?: string;
    diagnostics: unknown[];
    lint?: LintReport;
  }[] = [];
  let failed = false;
  for (const broken of brokenEntries) {
    failed = true;
    results.push({
      path: broken.path,
      function: '',
      ok: false,
      diagnostics: [
        {
          code: 'DISCOVERY_ERROR',
          message: broken.error ?? 'Failed to inspect calculation',
        },
      ],
    });
  }
  const concurrency = concurrencyArg ?? defaultConcurrency();
  let sharedBrowser: Browser | undefined;
  let browserLaunchError: string | undefined;
  try {
    const pdfMod = pdfDir ? await import('./pdf.ts') : undefined;
    const htmlMod = layout && !pdfDir ? await import('./html.ts') : undefined;
    if (targets.length > 0 && (pdfMod || htmlMod)) {
      try {
        const { launchSharedBrowser } = await import('./pdf-rendering.ts');
        sharedBrowser = await launchSharedBrowser();
      } catch (error) {
        browserLaunchError =
          error instanceof Error ? error.message : String(error);
      }
    }
    if (browserLaunchError !== undefined) {
      const code = pdfMod ? 'PDF_RENDERING_FAILED' : 'HTML_RENDERING_FAILED';
      failed = true;
      for (const item of targets) {
        results.push({
          ...(item.id ? { id: item.id } : {}),
          path: item.path,
          function: item.functionName,
          ok: false,
          diagnostics: [
            {
              code,
              stage: 'rendering',
              message: browserLaunchError,
            },
          ],
        });
      }
    } else {
      const targetResults = await runWithConcurrency(
        targets,
        concurrency,
        async (item, index) => {
          let ok = true;
          const diagnostics: unknown[] = [];
          let pdfOut: string | undefined;
          const baseTarget = {
            sourcePath: item.sourcePath,
            functionName: item.functionName,
            ...(item.projectRoot ? { projectRoot: item.projectRoot } : {}),
            ...(item.referencePath
              ? { referencePath: item.referencePath }
              : {}),
            inputs: {},
          };
          if (pdfMod && pdfDir) {
            const slug = slugToId(item.id || item.path);
            const candidatePdfOut = join(pdfDir, `${slug}.pdf`);
            const out = await pdfMod.pdfCommand(
              {
                ...baseTarget,
                command: 'pdf',
                outPath: candidatePdfOut,
                retainEvidence: false,
              },
              { browser: sharedBrowser },
            );
            if (
              out.exitCode !== 0 ||
              !out.report.ok ||
              out.report.checks.rendering.status !== 'passed'
            ) {
              ok = false;
              diagnostics.push(...out.report.diagnostics);
            } else {
              pdfOut = candidatePdfOut;
            }
          } else if (htmlMod && tempDir) {
            const out = await htmlMod.htmlCommand(
              {
                ...baseTarget,
                command: 'html',
                outPath: join(tempDir, `${index}.html`),
                retainEvidence: false,
                checkLayout: true,
              },
              { browser: sharedBrowser },
            );
            if (
              out.exitCode !== 0 ||
              !out.report.ok ||
              out.report.checks.rendering.status !== 'passed'
            ) {
              ok = false;
              diagnostics.push(...out.report.diagnostics);
            }
          } else {
            const verified = await executeAndVerifyAsync({
              ...baseTarget,
              command: 'verify',
            });
            if (verified.kind === 'failed') {
              ok = false;
              diagnostics.push(...verified.outcome.report.diagnostics);
            } else if (
              !verified.report.ok ||
              verified.report.checks.formulaConsistency.status === 'failed'
            ) {
              ok = false;
              diagnostics.push(...verified.report.diagnostics);
            }
          }
          let lintReport: LintReport | undefined;
          if (withLint) {
            const lintRes = await runLintAsync({
              target: item.sourcePath,
              projectRoot: item.projectRoot ?? dirname(item.sourcePath),
              strict,
            });
            lintReport = lintRes.report;
            if (lintRes.exitCode !== 0) ok = false;
          }
          return {
            ...(item.id ? { id: item.id } : {}),
            path: item.path,
            function: item.functionName,
            ok,
            ...(pdfOut ? { pdf: pdfOut } : {}),
            diagnostics,
            ...(lintReport ? { lint: lintReport } : {}),
          };
        },
      );
      for (const entry of targetResults) {
        if (!entry.ok) failed = true;
        results.push(entry);
      }
    }
  } finally {
    if (sharedBrowser) await sharedBrowser.close().catch(() => {});
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: !failed,
        root: reportRoot,
        ...(manifestPathOut ? { manifest: manifestPathOut } : {}),
        checked: results.length,
        results,
      })}\n`,
    );
  } else {
    for (const item of results) {
      const status = item.ok ? 'PASS' : 'FAIL';
      process.stdout.write(`${status} ${item.path}:${item.function}\n`);
      if (!item.ok && item.diagnostics.length > 0) {
        process.stdout.write(`  ${JSON.stringify(item.diagnostics[0])}\n`);
      }
    }
    process.stdout.write(
      `Checked ${results.length} calculation(s): ${results.filter((r) => r.ok).length} passed, ${results.filter((r) => !r.ok).length} failed.\n`,
    );
  }
  return failed ? 1 : 0;
}

export async function calcCommand(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  if (!sub || sub === '--help') {
    process.stdout.write(calcHelp);
    return 0;
  }
  if (rest.includes('--help')) {
    process.stdout.write(calcHelp);
    return 0;
  }
  if (sub === 'list') return listCommand(rest);
  if (sub === 'callers') return callersCommand(rest);
  if (sub === 'new') return newCommand(rest);
  if (sub === 'check') return checkCommand(rest);
  throw new UsageError(`Unknown calc subcommand '${sub}'`);
}
