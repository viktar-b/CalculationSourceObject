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

  const generatedDir = join(libraryDir, 'api', '_generated');
  rmSync(generatedDir, { recursive: true, force: true });
  mkdirSync(generatedDir, { recursive: true });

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
  const {
    getAllSectionListEntries,
    getAllSections,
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
