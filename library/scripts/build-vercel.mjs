import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = resolve(libraryDir, '..');
const require = createRequire(import.meta.url);

function runOrThrow(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: false,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.signal) {
    throw new Error(`${command} terminated by ${result.signal}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed with exit ${result.status}`,
    );
  }
}

function resolveBuildPython() {
  const candidates = [
    process.env.PYTHON,
    join(
      repoDir,
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
    ),
    join(
      libraryDir,
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
    ),
    'python3.12',
    'python3.11',
    'python3',
    'python',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (!existsSync(candidate)) continue;
    }
    const probe = spawnSync(
      candidate,
      [
        '-c',
        'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}"); raise SystemExit(0 if sys.version_info >= (3, 11) else 1)',
      ],
      { encoding: 'utf8', shell: false },
    );
    if (!probe.error && probe.status === 0) {
      return {
        executable: candidate,
        version: (probe.stdout ?? '').trim(),
      };
    }
  }
  throw new Error(
    'Python 3.11+ is required to build the hosted CSO library on Vercel.',
  );
}

function readPythonPackageVersion(pyprojectPath) {
  const text = readFileSync(pyprojectPath, 'utf8');
  const match = /^version\s*=\s*"([^"]+)"/m.exec(text);
  return match?.[1] ?? '0.0.0';
}

function vendorPythonPackage(vendorDir) {
  const pythonPkgDir = join(repoDir, 'packages', 'cso-python');
  const pythonSrcDir = join(pythonPkgDir, 'src', 'cso_python');
  if (!existsSync(pythonSrcDir)) {
    throw new Error(`Missing cso_python source directory at ${pythonSrcDir}`);
  }

  rmSync(vendorDir, { recursive: true, force: true });
  mkdirSync(vendorDir, { recursive: true });

  cpSync(pythonSrcDir, join(vendorDir, 'cso_python'), {
    recursive: true,
    filter: (sourcePath) => {
      const normalized = sourcePath.replaceAll('\\', '/');
      const parts = normalized.split('/');
      if (parts.includes('__pycache__')) return false;
      if (normalized.endsWith('.pyc') || normalized.endsWith('.pyo')) {
        return false;
      }
      // Exclude authoring docs/skills/examples from runtime function bundle.
      if (normalized.endsWith('/authoring.md') || parts.includes('authoring')) {
        return false;
      }
      return true;
    },
  });

  const version = readPythonPackageVersion(
    join(pythonPkgDir, 'pyproject.toml'),
  );
  const distInfoDir = join(vendorDir, `cs_object-${version}.dist-info`);
  mkdirSync(distInfoDir, { recursive: true });
  writeFileSync(
    join(distInfoDir, 'METADATA'),
    `Metadata-Version: 2.1\nName: cs-object\nVersion: ${version}\n`,
    'utf8',
  );
  return version;
}

const DESCRIBE_ALL_SCRIPT = `
import json
import sys
from pathlib import Path

sys.path.insert(0, sys.argv[2])
from cso_python.describe import describe

library_dir = Path(sys.argv[1])
reports = json.loads((library_dir / "reports.json").read_text("utf-8"))
definitions = {}
errors = []
for entry in reports:
    source = library_dir / entry["source"]
    root = library_dir / entry["projectRoot"] if entry.get("projectRoot") else None
    result = describe(source, entry["function"], root=root)
    if not result.get("ok"):
        errors.append({"id": entry["id"], "diagnostics": result.get("diagnostics", [])})
    else:
        definitions[entry["id"]] = result["definition"]

if errors:
    sys.stderr.write(json.dumps(errors, indent=2) + "\\n")
    raise SystemExit(1)

print(json.dumps(definitions, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
`;

async function main() {
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  process.stdout.write('[build:vercel] Building workspace packages...\n');
  runOrThrow(npmCommand, ['run', 'build:cli'], { cwd: repoDir });

  const { executable: python, version: pythonVersion } = resolveBuildPython();
  process.stdout.write(
    `[build:vercel] Using Python ${pythonVersion} (${python})\n`,
  );

  const vendorDir = join(libraryDir, 'api', '_py_vendor');
  const csoPythonVersion = vendorPythonPackage(vendorDir);
  process.stdout.write(
    `[build:vercel] Vendored cso_python ${csoPythonVersion} into api/_py_vendor/\n`,
  );

  const pythonEnv = {
    ...process.env,
    PYTHONPATH: vendorDir,
    PYTHONDONTWRITEBYTECODE: '1',
  };

  process.stdout.write(
    '[build:vercel] Generating calculations/_cso_bindings...\n',
  );
  rmSync(join(libraryDir, 'calculations', '_cso_bindings'), {
    recursive: true,
    force: true,
  });
  const bindingsResult = spawnSync(
    python,
    ['-s', '-m', 'cso_python', 'bindings', 'calculations'],
    {
      cwd: libraryDir,
      env: pythonEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: false,
    },
  );
  if (bindingsResult.error) throw bindingsResult.error;
  if (bindingsResult.status !== 0) {
    throw new Error(
      `Binding generation failed (exit ${bindingsResult.status}):\n${bindingsResult.stderr || bindingsResult.stdout}`,
    );
  }

  const {
    CalculationDefinitionSchema,
    CatalogReportListSchema,
    ReportManifestSchema,
    toCatalogReportSummary,
  } = await import('@cs-object/core');

  const rawReports = JSON.parse(
    readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
  );
  const manifest = ReportManifestSchema.parse(rawReports);
  const catalog = CatalogReportListSchema.parse(
    manifest.map((entry) => toCatalogReportSummary(entry)),
  );

  process.stdout.write(
    `[build:vercel] Pre-generating definitions for ${manifest.length} reports...\n`,
  );
  const describeResult = spawnSync(
    python,
    ['-s', '-c', DESCRIBE_ALL_SCRIPT, libraryDir, vendorDir],
    {
      cwd: libraryDir,
      env: pythonEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: false,
    },
  );
  if (describeResult.error) throw describeResult.error;
  if (describeResult.status !== 0) {
    throw new Error(
      `Failed to describe library calculations (exit ${describeResult.status}):\n${describeResult.stderr}`,
    );
  }

  const parsedDefinitions = JSON.parse(describeResult.stdout);
  const validatedDefinitions = {};
  for (const entry of manifest) {
    const rawDef = parsedDefinitions[entry.id];
    if (!rawDef) {
      throw new Error(`Missing generated definition for report "${entry.id}"`);
    }
    validatedDefinitions[entry.id] = CalculationDefinitionSchema.parse(rawDef);
  }

  const { assertLibraryRouteIndexComplete } = await import(
    '../src/lib/routes.ts'
  );
  const routeIndex = assertLibraryRouteIndexComplete(manifest);

  const corePkgJson = JSON.parse(
    readFileSync(join(repoDir, 'packages', 'cso-core', 'package.json'), 'utf8'),
  );
  const coreVersion =
    typeof corePkgJson.version === 'string' ? corePkgJson.version : '0.0.0';
  const runtimeVersion = `py-${csoPythonVersion}+core-${coreVersion}`;

  const generatedDir = join(libraryDir, 'api', '_generated');
  rmSync(generatedDir, { recursive: true, force: true });
  mkdirSync(generatedDir, { recursive: true });

  writeFileSync(
    join(generatedDir, 'runtime-meta.json'),
    JSON.stringify({ csoPythonVersion, coreVersion, runtimeVersion }),
    'utf8',
  );

  const routeMeta = manifest.map((entry) => {
    const def = validatedDefinitions[entry.id];
    const canonicalPath = routeIndex.pathById.get(entry.id);
    if (!canonicalPath) {
      throw new Error(`Missing canonical route for report "${entry.id}"`);
    }
    return {
      id: entry.id,
      canonicalPath,
      title: entry.title,
      ...(entry.shortTitle !== undefined
        ? { shortTitle: entry.shortTitle }
        : {}),
      ...(entry.description !== undefined
        ? { description: entry.description }
        : {}),
      ...(entry.group !== undefined ? { group: entry.group } : {}),
      ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
      ...(entry.standards !== undefined ? { standards: entry.standards } : {}),
      ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
      inputs: def.inputs.map((inp) => ({
        name: inp.name,
        description: inp.description,
        unit: inp.unit,
        numericType: inp.numericType,
        ...(inp.default !== undefined ? { default: inp.default } : {}),
      })),
    };
  });

  writeFileSync(
    join(generatedDir, 'catalog.json'),
    JSON.stringify(catalog),
    'utf8',
  );
  writeFileSync(
    join(generatedDir, 'manifest.json'),
    JSON.stringify(manifest),
    'utf8',
  );
  writeFileSync(
    join(generatedDir, 'definitions.json'),
    JSON.stringify(validatedDefinitions),
    'utf8',
  );
  writeFileSync(
    join(generatedDir, 'route-meta.json'),
    JSON.stringify(routeMeta),
    'utf8',
  );

  const styleCssPath = require.resolve('@cs-object/react/style.css');
  copyFileSync(styleCssPath, join(generatedDir, 'style.css'));

  const {
    getAllSectionListEntries,
    getAllSections,
    getSeriesSections,
    listSectionCatalogs,
    listSectionSeries,
    projectInputsForReport,
    resolveCompatibleReportIds,
    SectionCatalogEntrySchema,
    SectionCatalogListEntrySchema,
    SectionCatalogMetadataSchema,
    SectionSeriesSummarySchema,
  } = await import('../catalog/index.ts');
  const manifestReportIds = new Set(manifest.map((entry) => entry.id));
  const sectionCatalogs = listSectionCatalogs();
  for (const item of sectionCatalogs) SectionCatalogMetadataSchema.parse(item);
  const sectionSeries = listSectionSeries(catalog);
  for (const item of sectionSeries) {
    SectionSeriesSummarySchema.parse(item);
    const compatibleIds = resolveCompatibleReportIds(
      item.catalog,
      item.shape,
      catalog,
    );
    if (compatibleIds.length === 0) {
      throw new Error(
        `Section series ${item.catalog}/${item.id} resolved zero compatible report IDs`,
      );
    }
    for (const rid of compatibleIds) {
      if (!manifestReportIds.has(rid)) {
        throw new Error(
          `Section series ${item.catalog}/${item.id} references unknown report ${rid}`,
        );
      }
    }
  }
  const allListEntries = getAllSectionListEntries();
  for (const item of allListEntries) SectionCatalogListEntrySchema.parse(item);
  const allSections = getAllSections(catalog);
  for (const item of allSections) SectionCatalogEntrySchema.parse(item);
  if (allListEntries.length !== allSections.length) {
    throw new Error(
      `Catalog count mismatch: ${allListEntries.length} list entries vs ${allSections.length} detail entries`,
    );
  }
  for (const series of sectionSeries) {
    const sample = allSections.find(
      (entry) => entry.catalog === series.catalog && entry.series === series.id,
    );
    if (!sample) {
      throw new Error(`Empty section series ${series.catalog}/${series.id}`);
    }
    for (const rid of series.compatibleReportIds) {
      const def = validatedDefinitions[rid];
      if (!def) {
        throw new Error(
          `Missing validated definition for compatible report ${rid}`,
        );
      }
      const declared = def.inputs.map((inp) => inp.name);
      const projected = projectInputsForReport(sample, declared);
      if (Object.keys(projected).length === 0) {
        throw new Error(
          `Zero projected inputs for ${series.catalog}/${series.id}/${sample.id} -> ${rid}`,
        );
      }
    }
  }

  const { getPropertiesReportIdForShape } = await import(
    '../src/tables/table-config.ts'
  );
  const { canonicalizeNumericToken, executeDevBatch } = await import(
    '@cs-object/cli/server'
  );
  const manifestById = new Map(manifest.map((item) => [item.id, item]));
  const precomputedSeries = {};
  let precomputedRowCount = 0;

  process.stdout.write(
    `[build:vercel] Pre-generating and verifying ${sectionSeries.length} parameter-free series properties tables...\n`,
  );
  for (const seriesSummary of sectionSeries) {
    const reportId = getPropertiesReportIdForShape(seriesSummary.shape);
    if (!reportId) {
      throw new Error(
        `Missing properties report mapping for series ${seriesSummary.catalog}/${seriesSummary.id} (shape ${seriesSummary.shape})`,
      );
    }
    const manifestEntry = manifestById.get(reportId);
    const definition = validatedDefinitions[reportId];
    if (!manifestEntry || !definition) {
      throw new Error(
        `Missing manifest or definition for properties report "${reportId}"`,
      );
    }

    const sections = getSeriesSections(
      seriesSummary.catalog,
      seriesSummary.id,
      catalog,
    );
    const parameters = new Map(
      definition.inputs.map((input) => [input.name, input]),
    );
    const declaredInputNames = new Set(parameters.keys());
    const validRows = sections.map((section, rowIndex) => {
      const projected = projectInputsForReport(section, declaredInputNames);
      const inputs = Object.create(null);
      const inputTokens = Object.create(null);
      for (const [name, value] of Object.entries(projected)) {
        const param = parameters.get(name);
        if (!param) continue;
        inputs[name] = value;
        inputTokens[name] = canonicalizeNumericToken(value, param.numericType);
      }
      return { row: rowIndex, inputs, inputTokens };
    });

    const allOutputColumns = definition.outputs.map((out) => out.name);
    const batchResult = await executeDevBatch({
      sourcePath: resolve(libraryDir, manifestEntry.source),
      functionName: manifestEntry.function,
      ...(manifestEntry.projectRoot
        ? { projectRoot: resolve(libraryDir, manifestEntry.projectRoot) }
        : {}),
      definition,
      request: {
        totalRows: sections.length,
        outputColumns: allOutputColumns,
        onError: 'collect',
        validRows,
        prevalidationErrors: [],
      },
      spawnBatchWorker: async ({
        sourcePath,
        functionName,
        projectRoot,
        stdinPayload,
        onLine,
      }) => {
        const args = [
          '-s',
          '-m',
          'cso_python',
          'execute-batch',
          sourcePath,
          '--function',
          functionName,
          ...(projectRoot ? ['--project-root', projectRoot] : []),
          '--supported-execution-protocol',
          '4',
          '--supported-execution-protocol',
          '5',
          '--delta-format',
          'packed',
        ];
        const run = spawnSync(python, args, {
          cwd: libraryDir,
          env: pythonEnv,
          input: stdinPayload,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          shell: false,
        });
        if (run.stdout) {
          for (const line of run.stdout.split('\n')) {
            const trimmed = line.trim();
            if (trimmed.length > 0) onLine(trimmed);
          }
        }
        return {
          pid: 0,
          stderr: Buffer.from(run.stderr ?? '', 'utf8'),
          status: run.status,
          signal: run.signal,
          ...(run.error ? { error: run.error } : {}),
        };
      },
    });

    if (batchResult.errors.length > 0) {
      throw new Error(
        `Pre-generating series properties for "${seriesSummary.catalog}/${seriesSummary.id}" failed on ${batchResult.errors.length} row(s): ${batchResult.errors[0]?.message ?? 'unknown error'}`,
      );
    }

    const massBySectionId = {};
    const massColIdx = batchResult.columns.indexOf('mass_per_metre');
    if (massColIdx >= 0) {
      for (let i = 0; i < sections.length; i += 1) {
        const val = batchResult.rows[i]?.[massColIdx];
        if (typeof val === 'number' && Number.isFinite(val)) {
          massBySectionId[sections[i].id] = val;
        }
      }
    }

    precomputedSeries[seriesSummary.id] = {
      catalog: seriesSummary.catalog,
      series: seriesSummary.id,
      reportId,
      sourceClosureHash: definition.sourceClosureHash,
      runtimeVersion,
      columns: batchResult.columns,
      rows: batchResult.rows,
      errors: batchResult.errors,
      summary: batchResult.summary,
      massBySectionId,
    };
    precomputedRowCount += sections.length;
  }

  writeFileSync(
    join(generatedDir, 'series-properties.json'),
    JSON.stringify({
      version: 1,
      runtimeVersion,
      series: precomputedSeries,
    }),
    'utf8',
  );
  process.stdout.write(
    `[build:vercel] Pre-generated ${Object.keys(precomputedSeries).length} verified series properties tables (${precomputedRowCount} sections).\n`,
  );

  process.stdout.write(
    '[build:vercel] Building Vite frontend (@cs-object/library)...\n',
  );
  runOrThrow(npmCommand, ['run', 'build'], { cwd: libraryDir });

  const { writeLibraryHistory } = await import('./build-history.mjs');
  const historySummary = writeLibraryHistory(
    libraryDir,
    join(libraryDir, 'dist', 'history'),
    { python },
  );
  process.stdout.write(
    `[build:vercel] Generated static git history for ${historySummary.reportCount} reports${historySummary.shallow ? ' (shallow clone; set VERCEL_DEEP_CLONE=1 for full history)' : ''}.\n`,
  );

  const builtIndexPath = join(libraryDir, 'dist', 'index.html');
  if (!existsSync(builtIndexPath)) {
    throw new Error(`Missing built Vite index at ${builtIndexPath}`);
  }
  const {
    HEAD_END_MARKER,
    HEAD_START_MARKER,
    injectPrerenderIntoHtml,
    PRERENDER_END_MARKER,
    PRERENDER_START_MARKER,
  } = await import('../api/_lib/site-content.ts');
  const builtIndexHtml = readFileSync(builtIndexPath, 'utf8');
  const requiredMarkers = [
    HEAD_START_MARKER,
    HEAD_END_MARKER,
    PRERENDER_START_MARKER,
    PRERENDER_END_MARKER,
  ];
  const missingMarkers = requiredMarkers.filter(
    (marker) => !builtIndexHtml.includes(marker),
  );
  if (missingMarkers.length > 0) {
    throw new Error(
      `Built Vite index at ${builtIndexPath} is missing required SSR template marker(s): ${missingMarkers.join(', ')}`,
    );
  }
  if (
    builtIndexHtml.indexOf(HEAD_END_MARKER) <=
      builtIndexHtml.indexOf(HEAD_START_MARKER) ||
    builtIndexHtml.indexOf(PRERENDER_END_MARKER) <=
      builtIndexHtml.indexOf(PRERENDER_START_MARKER)
  ) {
    throw new Error(
      `Built Vite index at ${builtIndexPath} has malformed SSR template marker ordering`,
    );
  }
  const prerenderedHtml = injectPrerenderIntoHtml(
    builtIndexHtml,
    catalog,
    undefined,
    routeIndex,
  );
  writeFileSync(join(generatedDir, 'index.html'), prerenderedHtml, 'utf8');
  // Remove dist/index.html so Vercel routes "/" through api/site.ts for
  // Accept: text/markdown content negotiation and Vary: Accept headers
  // instead of serving the static file ahead of rewrites.
  rmSync(builtIndexPath, { force: true });

  process.stdout.write(
    `[build:vercel] Done (${manifest.length} reports, ${sectionCatalogs.length} section catalog / ${sectionSeries.length} series / ${allSections.length} sections, definitions + prerendered index + static assets ready).\n`,
  );
}

main().catch((error) => {
  process.stderr.write(
    `[build:vercel] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
