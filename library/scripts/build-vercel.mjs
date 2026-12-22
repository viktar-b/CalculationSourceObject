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
import { dirname, join, resolve } from 'node:path';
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

  const generatedDir = join(libraryDir, 'api', '_generated');
  rmSync(generatedDir, { recursive: true, force: true });
  mkdirSync(generatedDir, { recursive: true });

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

  const styleCssPath = require.resolve('@cs-object/react/style.css');
  copyFileSync(styleCssPath, join(generatedDir, 'style.css'));

  const cliPkgDir = dirname(require.resolve('@cs-object/cli/package.json'));
  const printHelperPath = join(cliPkgDir, 'dist', 'print-helper.js');
  if (!existsSync(printHelperPath)) {
    throw new Error(`Missing bundled print helper at ${printHelperPath}`);
  }
  copyFileSync(printHelperPath, join(generatedDir, 'print-helper.js'));

  const fontEntry = (family, weight, style, pkgFile, unicodeRange) => {
    const filePath = require.resolve(pkgFile);
    const b64 = readFileSync(filePath).toString('base64');
    const range = unicodeRange ? `unicode-range:${unicodeRange};` : '';
    return `@font-face{font-family:${JSON.stringify(family)};font-style:${style};font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2");${range}}`;
  };
  const LATIN_EXT_RANGE =
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  const LATIN_RANGE =
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  const pdfFontsCss = [
    fontEntry(
      'Plus Jakarta Sans',
      '200 800',
      'normal',
      '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-wght-normal.woff2',
      LATIN_EXT_RANGE,
    ),
    fontEntry(
      'Plus Jakarta Sans',
      '200 800',
      'normal',
      '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
      LATIN_RANGE,
    ),
    fontEntry(
      'Plus Jakarta Sans',
      '200 800',
      'italic',
      '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-italic.woff2',
      LATIN_RANGE,
    ),
    fontEntry(
      'STIX Two Math',
      '400',
      'normal',
      '@fontsource/stix-two-math/files/stix-two-math-latin-400-normal.woff2',
    ),
  ].join('\n');
  writeFileSync(join(generatedDir, 'pdf-fonts.css'), pdfFontsCss, 'utf8');

  process.stdout.write(
    '[build:vercel] Building Vite frontend (@cs-object/library)...\n',
  );
  runOrThrow(npmCommand, ['run', 'build'], { cwd: libraryDir });

  const builtIndexPath = join(libraryDir, 'dist', 'index.html');
  if (!existsSync(builtIndexPath)) {
    throw new Error(`Missing built Vite index at ${builtIndexPath}`);
  }
  const { injectPrerenderIntoHtml } = await import(
    '../api/_lib/site-content.ts'
  );
  const builtIndexHtml = readFileSync(builtIndexPath, 'utf8');
  const prerenderedHtml = injectPrerenderIntoHtml(builtIndexHtml, catalog);
  writeFileSync(join(generatedDir, 'index.html'), prerenderedHtml, 'utf8');
  // Remove dist/index.html so Vercel routes "/" through api/site.ts for
  // Accept: text/markdown content negotiation and Vary: Accept headers
  // instead of serving the static file ahead of rewrites.
  rmSync(builtIndexPath, { force: true });

  process.stdout.write(
    `[build:vercel] Done (${manifest.length} reports, definitions + prerendered index + static assets ready).\n`,
  );
}

main().catch((error) => {
  process.stderr.write(
    `[build:vercel] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
