import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CalculationSourceObjectSchema,
  CommandReportSchema,
  compareNumbers,
  createPythonFromSheetDocument,
  createSheetFromCalculationSourceObject,
  parseNotation,
  ReportManifestSchema,
} from '@cs-object/core';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
const ogDir = join(libraryDir, 'fixtures/og-cso');
const require = createRequire(import.meta.url);
const venvPythonRel =
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
let skipLayout = false;
for (const arg of args) {
  if (arg === '--skip-layout') skipLayout = true;
  else if (arg === '--json') continue;
  else {
    const message = `Unknown option ${arg}. Usage: node library/scripts/verify-library.mjs [--skip-layout] [--json]`;
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, error: message })}\n`,
      );
    } else {
      process.stderr.write(`${message}\n`);
    }
    process.exit(2);
  }
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function resolvePython() {
  const configured = process.env.PYTHON?.trim();
  if (configured) {
    if (
      (configured.includes('/') || configured.includes('\\')) &&
      !existsSync(configured)
    ) {
      throw new Error(`Python interpreter not found: ${configured}`);
    }
    return configured;
  }
  const candidates = [
    join(libraryDir, '.venv', venvPythonRel),
    join(libraryDir, '..', '.venv', venvPythonRel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Python interpreter not found (checked ${candidates.join(' and ')}). Set PYTHON or run workspace setup.`,
  );
}

function runCommand(command, commandArgs, cwd, python) {
  return spawnSync(command, commandArgs, {
    cwd,
    env: { ...process.env, PYTHON: python },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function runOrThrow(command, commandArgs, cwd, python, label) {
  const result = runCommand(command, commandArgs, cwd, python);
  if (result.error || result.status !== 0) {
    throw new Error(
      `${label} failed (exit ${result.status}):\n${result.error ?? ''}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

/** Exact 1-arg round-half-to-even matching Python's built-in round(x). */
function roundHalfToEven(value) {
  const lower = Math.floor(value);
  const fraction = value - lower;
  const rounded =
    fraction < 0.5
      ? lower
      : fraction > 0.5
        ? lower + 1
        : lower % 2 === 0
          ? lower
          : lower + 1;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Replay frozen OG CSO 1.0.0 baseline ASTs against their stored results.
 *
 * These 52 historical snapshots predate ExecutionPayload capture and retain
 * legacy `fg.noop` wrappers and standalone boolean symbols that `@cs-object/core`'s
 * `verifyExecution` intentionally rejects. Numeric checks still delegate to
 * `@cs-object/core`'s `compareNumbers` policy, and live `.cso.py` calculations
 * in step 3 are verified end-to-end through `cso verify` (`verifyExecution`).
 */
function replayFixture(doc) {
  const byId = new Map(doc.sections.map((section) => [section.id, section]));
  const symbols = new Map();
  const seen = new Set();
  const stack = [...doc.rootSectionIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    for (const item of byId.get(id).items) {
      if (item.kind === 'section') stack.push(item.id);
      else if (item.kind === 'symbol') symbols.set(item.symbol.id, item.symbol);
    }
  }
  const cache = new Map();
  const evalSymbol = (id, trail) => {
    if (cache.has(id)) return cache.get(id);
    if (trail.has(id)) throw new Error(`Cycle involving ${id}`);
    const symbol = symbols.get(id);
    if (!symbol) throw new Error(`Missing symbol ${id}`);
    const nextTrail = new Set(trail);
    nextTrail.add(id);
    const nodes = new Map(
      symbol.valueTree.nodes.map((node) => [node.key, node]),
    );
    const evalNode = (key) => {
      const node = nodes.get(key);
      if (!node) throw new Error(`Missing node ${key}`);
      if (node.mode === 'LITERAL') return node.literal.value;
      if (node.mode === 'SYMBOL') return evalSymbol(node.symbol.id, nextTrail);
      const fid = node.funcSpec.id;
      const keys = (node.funcArgs ?? []).map((arg) => arg.key);
      if (fid === 'fg.noop') return evalNode(keys[0]);
      if (fid === 'fg.pi') return Math.PI;
      if (fid === 'fg.cnd')
        return evalNode(keys[0]) ? evalNode(keys[1]) : evalNode(keys[2]);
      if (fid === 'fg.and') return keys.every((k) => Boolean(evalNode(k)));
      if (fid === 'fg.or') return keys.some((k) => Boolean(evalNode(k)));
      const opArgs = keys.map(evalNode);
      switch (fid) {
        case 'fg.add':
          return opArgs.reduce((a, b) => a + b, 0);
        case 'fg.subtract':
          return opArgs[0] - opArgs[1];
        case 'fg.multiply':
          return opArgs.reduce((a, b) => a * b, 1);
        case 'fg.divide':
          return opArgs[0] / opArgs[1];
        case 'fg.pow':
          return opArgs[0] ** opArgs[1];
        case 'fg.uminus':
          return -opArgs[0];
        case 'fg.sqrt':
          return Math.sqrt(opArgs[0]);
        case 'fg.min':
          return Math.min(...opArgs);
        case 'fg.max':
          return Math.max(...opArgs);
        case 'fg.ceil':
          return Math.ceil(opArgs[0]);
        case 'fg.round':
          if (opArgs.length !== 1) {
            throw new Error(
              `Unsupported multi-arg fg.round (${opArgs.length} args) in frozen baseline replay`,
            );
          }
          return roundHalfToEven(opArgs[0]);
        case 'fg.deg':
          return (opArgs[0] * 180) / Math.PI;
        case 'fg.eq':
          return opArgs[0] === opArgs[1];
        case 'fg.lt':
          return opArgs[0] < opArgs[1];
        case 'fg.le':
          return opArgs[0] <= opArgs[1];
        case 'fg.gt':
          return opArgs[0] > opArgs[1];
        case 'fg.ge':
          return opArgs[0] >= opArgs[1];
        default:
          throw new Error(`Unsupported opcode in replay: ${fid}`);
      }
    };
    const value = evalNode(symbol.valueTree.rootKey);
    cache.set(id, value);
    return value;
  };
  let checked = 0;
  for (const symbol of symbols.values()) {
    const expected = symbol.valueTree.result;
    assert(
      expected.kind === 'number' || expected.kind === 'boolean',
      `${symbol.id}: unexpected result kind ${expected.kind}`,
    );
    const actual = evalSymbol(symbol.id, new Set());
    if (expected.kind === 'boolean') {
      assert.equal(actual, expected.value, `${symbol.id} (${symbol.glyph})`);
    } else {
      const comparison = compareNumbers(actual, expected.value);
      assert(
        comparison.matches,
        `${symbol.id} (${symbol.glyph}): got ${actual}, expected ${expected.value}`,
      );
    }
    checked += 1;
  }
  return checked;
}

function parseCommandReport(stdout, fallbackCode, fallbackMessage) {
  try {
    return {
      parsed: CommandReportSchema.parse(JSON.parse(stdout)),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      diagnostics: [
        {
          code: fallbackCode,
          message: fallbackMessage || `Invalid CLI JSON output: ${detail}`,
        },
      ],
    };
  }
}

const DISALLOWED_BRANDING_PATTERNS = [
  { label: 'Blue Book', pattern: /\bblue\s+book\b/i },
  { label: 'blue-book', pattern: /blue-book/i },
  { label: 'blue_book', pattern: /blue_book/i },
  { label: 'Steel for Life', pattern: /\bsteel\s+for\s+life\b/i },
  { label: 'SCI P363', pattern: /\bsci[\s-]?p363\b/i },
  { label: 'SCI P202', pattern: /\bsci[\s-]?p202\b/i },
];

function collectCalculationFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      entry.name === '_cso_bindings' ||
      entry.name === '__pycache__' ||
      entry.name === 'node_modules'
    ) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectCalculationFiles(full, out);
    else if (entry.name.endsWith('.cso.py')) out.push(full);
  }
  return out;
}

function checkBrandingGuardrail() {
  const targets = [
    join(libraryDir, 'reports.json'),
    join(libraryDir, 'README.md'),
    ...collectCalculationFiles(join(libraryDir, 'calculations')).sort(),
  ];
  const findings = [];
  for (const filePath of targets) {
    const relPath = relative(libraryDir, filePath).split(sep).join('/');
    for (const { label, pattern } of DISALLOWED_BRANDING_PATTERNS) {
      if (pattern.test(relPath)) {
        findings.push(`${relPath}:0 (path matches disallowed term "${label}")`);
      }
    }
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/u);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const { label, pattern } of DISALLOWED_BRANDING_PATTERNS) {
        if (pattern.test(line)) {
          findings.push(
            `${relPath}:${index + 1} (matches disallowed term "${label}")`,
          );
        }
      }
    }
  }
  if (findings.length > 0) {
    throw new Error(
      `Disallowed third-party branding/guide terms found in library/ (see library/LEGAL.md):\n${findings.map((item) => `  - ${item}`).join('\n')}`,
    );
  }
  return { ok: true, scannedFiles: targets.length };
}

let fixturesSummary = { ok: false, count: 0, symbols: 0 };
let manifestSummary = { ok: false, reports: 0, linkedFixtures: 0 };
let brandingSummary = { ok: false, scannedFiles: 0 };
const results = [];

try {
  // 1. Verify 52 frozen OG CSO fixtures
  const hashes = JSON.parse(
    readFileSync(join(ogDir, 'frozen-hashes.json'), 'utf8'),
  );
  const diskFiles = readdirSync(ogDir)
    .filter((name) => /^\d{2}-.*\.json$/.test(name))
    .sort();
  assert.equal(hashes.count, diskFiles.length, 'frozen-hashes count mismatch');
  assert.deepEqual(
    hashes.files.map((entry) => entry.file).sort(),
    diskFiles,
    'frozen-hashes file list mismatch',
  );

  let totalSymbols = 0;
  for (const entry of hashes.files) {
    const bytes = readFileSync(join(ogDir, entry.file));
    assert.equal(
      bytes.length,
      entry.sizeBytes,
      `${entry.file}: byte length drift`,
    );
    assert.equal(
      sha256(bytes),
      entry.frozenSha256,
      `${entry.file}: frozen SHA-256 drift`,
    );
    const parsed = CalculationSourceObjectSchema.parse(
      JSON.parse(bytes.toString('utf8')),
    );
    assert.equal(
      (parsed.detachedItems ?? []).length,
      0,
      `${entry.file}: unexpected detachedItems`,
    );
    const calc = createSheetFromCalculationSourceObject(parsed, {
      id: entry.file,
      label: parsed.title,
    });
    assert.equal(
      calc.diagnostics.unresolvedReferences,
      0,
      `${entry.file}: unresolved refs`,
    );
    assert.equal(
      calc.diagnostics.unsupportedFunctions,
      0,
      `${entry.file}: unsupported fns`,
    );
    for (const section of parsed.sections) {
      for (const item of section.items) {
        if (item.kind !== 'symbol') continue;
        assert(
          parseNotation(item.symbol.glyph).ok,
          `${entry.file}: bad glyph ${item.symbol.glyph}`,
        );
        if (item.symbol.unit) {
          assert(
            parseNotation(item.symbol.unit).ok,
            `${entry.file}: bad unit ${item.symbol.unit}`,
          );
        }
      }
    }
    createPythonFromSheetDocument(calc.sheet);
    const replayed = replayFixture(parsed);
    assert.equal(
      replayed,
      entry.counts.reachableSymbols,
      `${entry.file}: symbol count mismatch`,
    );
    totalSymbols += replayed;
  }
  fixturesSummary = { ok: true, count: hashes.count, symbols: totalSymbols };
  if (!asJson) {
    process.stdout.write(
      `[ok] ${hashes.count} frozen OG CSO JSONs verified (hashes, schema, sheet, notation, Python export, ${totalSymbols} symbols replayed via compareNumbers).\n`,
    );
  }

  // 2. Verify reports.json (ReportManifestSchema) and frozen-hashes.json linkage
  const reports = ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
  );
  const reportById = new Map(reports.map((report) => [report.id, report]));
  for (const report of reports) {
    assert(
      existsSync(join(libraryDir, report.source)),
      `Missing report source: ${report.source}`,
    );
    if (report.projectRoot) {
      assert(
        existsSync(join(libraryDir, report.projectRoot)),
        `Missing report projectRoot: ${report.projectRoot}`,
      );
    }
    if (report.reference) {
      assert(
        existsSync(join(libraryDir, report.reference)),
        `Missing report reference: ${report.reference}`,
      );
    }
  }
  const linkedReportIds = new Set();
  for (const entry of hashes.files) {
    assert(
      typeof entry.reportId === 'string' && entry.reportId.length > 0,
      `Missing reportId in frozen-hashes.json for ${entry.file}`,
    );
    assert(
      !linkedReportIds.has(entry.reportId),
      `Duplicate reportId in frozen-hashes.json: ${entry.reportId}`,
    );
    linkedReportIds.add(entry.reportId);
    assert(
      reportById.has(entry.reportId),
      `Frozen fixture ${entry.file} references missing reportId in reports.json: ${entry.reportId}`,
    );
  }
  manifestSummary = {
    ok: true,
    reports: reports.length,
    linkedFixtures: linkedReportIds.size,
  };
  if (!asJson) {
    process.stdout.write(
      `[ok] reports.json (${reports.length} runnable reports, ${linkedReportIds.size}/${hashes.count} frozen baselines linked) valid.\n`,
    );
  }

  // 2b. Verify branding and IP-provenance guardrail (excluding immutable fixtures/og-cso/ and LEGAL.md)
  brandingSummary = checkBrandingGuardrail();
  if (!asJson) {
    process.stdout.write(
      `[ok] Branding/provenance guardrail passed across ${brandingSummary.scannedFiles} files.\n`,
    );
  }

  // 3. Verify live bindings, cso verify, and optional cso html --check-layout in a temporary copy
  const python = resolvePython();
  const cli = join(
    dirname(require.resolve('@cs-object/cli/package.json')),
    'dist/cli.js',
  );
  assert(
    existsSync(cli),
    `Built CLI not found: ${cli} (run npm run build:cli first)`,
  );
  const temp = mkdtempSync(join(tmpdir(), 'cso-library-verify-'));
  let failed = false;
  try {
    const work = join(temp, 'library');
    cpSync(join(libraryDir, 'calculations'), join(work, 'calculations'), {
      recursive: true,
      filter: (path) =>
        !path.includes('__pycache__') && !path.includes('_cso_bindings'),
    });
    runOrThrow(
      process.execPath,
      [cli, 'bindings', join(work, 'calculations')],
      work,
      python,
      'cso bindings',
    );
    runOrThrow(
      process.execPath,
      [cli, 'bindings', join(work, 'calculations'), '--check'],
      work,
      python,
      'cso bindings --check',
    );

    for (const report of reports) {
      const sourcePath = join(work, report.source);
      const projectRootArgs = report.projectRoot
        ? ['--project-root', join(work, report.projectRoot)]
        : [];
      const diagnostics = [];
      let reportOk = true;

      const verifyRes = runCommand(
        process.execPath,
        [
          cli,
          'verify',
          sourcePath,
          '--function',
          report.function,
          ...projectRootArgs,
          '--format',
          'json',
        ],
        work,
        python,
      );
      const verifyOutcome = parseCommandReport(
        verifyRes.stdout,
        'VERIFY_FAILED',
        verifyRes.error?.message ??
          (verifyRes.stderr || verifyRes.stdout).trim(),
      );
      if (
        verifyRes.error ||
        verifyRes.status !== 0 ||
        !verifyOutcome.parsed?.ok ||
        verifyOutcome.parsed.checks.formulaConsistency.status !== 'passed'
      ) {
        reportOk = false;
        const parsedDiagnostics = verifyOutcome.parsed?.diagnostics;
        diagnostics.push(
          ...(parsedDiagnostics && parsedDiagnostics.length > 0
            ? parsedDiagnostics
            : (verifyOutcome.diagnostics ?? [
                {
                  code: 'VERIFY_FAILED',
                  message: `verify failed for ${report.id}`,
                },
              ])),
        );
      }

      if (reportOk && !skipLayout) {
        const htmlPath = join(temp, `${report.id}.html`);
        const htmlRes = runCommand(
          process.execPath,
          [
            cli,
            'html',
            sourcePath,
            '--function',
            report.function,
            ...projectRootArgs,
            '--out',
            htmlPath,
            '--check-layout',
            '--no-evidence',
            '--format',
            'json',
          ],
          work,
          python,
        );
        const htmlOutcome = parseCommandReport(
          htmlRes.stdout,
          'LAYOUT_FAILED',
          htmlRes.error?.message ?? (htmlRes.stderr || htmlRes.stdout).trim(),
        );
        if (
          htmlRes.error ||
          htmlRes.status !== 0 ||
          !htmlOutcome.parsed?.ok ||
          htmlOutcome.parsed.checks.rendering.status !== 'passed'
        ) {
          reportOk = false;
          const parsedDiagnostics = htmlOutcome.parsed?.diagnostics;
          diagnostics.push(
            ...(parsedDiagnostics && parsedDiagnostics.length > 0
              ? parsedDiagnostics
              : (htmlOutcome.diagnostics ?? [
                  {
                    code: 'LAYOUT_FAILED',
                    message: `html layout failed for ${report.id}`,
                  },
                ])),
          );
        }
      }

      if (!reportOk) failed = true;
      results.push({
        id: report.id,
        path: report.source,
        function: report.function,
        ok: reportOk,
        layout: !skipLayout,
        diagnostics,
      });
      if (!asJson) {
        if (reportOk) {
          process.stdout.write(
            `[ok] ${report.id}: verify${skipLayout ? '' : ' + html --check-layout'} passed.\n`,
          );
        } else {
          throw new Error(
            `${report.id} failed:\n${JSON.stringify(diagnostics, null, 2)}`,
          );
        }
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: !failed,
        layout: !skipLayout,
        fixtures: fixturesSummary,
        manifest: manifestSummary,
        branding: brandingSummary,
        checked: results.length,
        results,
      })}\n`,
    );
  }
  if (failed) process.exitCode = 1;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        layout: !skipLayout,
        fixtures: fixturesSummary,
        manifest: manifestSummary,
        branding: brandingSummary,
        checked: results.length,
        results,
        error: message,
      })}\n`,
    );
  } else {
    process.stderr.write(`${message}\n`);
  }
  process.exitCode = 1;
}
