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
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ArtifactManifestSchema,
  CalculationSourceObjectSchema,
  CommandReportSchema,
  createPythonFromSheetDocument,
  createSheetFromCalculationSourceObject,
  parseNotation,
} from '../../packages/cso-core/dist/index.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(root, 'library');
const ogDir = join(libraryDir, 'fixtures/og-cso');
const cli = join(root, 'packages/cso-cli/dist/cli.js');
const python =
  process.env.PYTHON ??
  resolve(
    root,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
const skipLayout = process.argv.includes('--skip-layout');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function run(command, args, cwd, label) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, PYTHON: python },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${label} failed (exit ${result.status}):\n${result.error ?? ''}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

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
      const args = keys.map(evalNode);
      switch (fid) {
        case 'fg.add':
          return args.reduce((a, b) => a + b, 0);
        case 'fg.subtract':
          return args[0] - args[1];
        case 'fg.multiply':
          return args.reduce((a, b) => a * b, 1);
        case 'fg.divide':
          return args[0] / args[1];
        case 'fg.pow':
          return args[0] ** args[1];
        case 'fg.uminus':
          return -args[0];
        case 'fg.sqrt':
          return Math.sqrt(args[0]);
        case 'fg.min':
          return Math.min(...args);
        case 'fg.max':
          return Math.max(...args);
        case 'fg.ceil':
          return Math.ceil(args[0]);
        case 'fg.round': {
          const factor = args.length > 1 ? 10 ** args[1] : 1;
          return Math.round(args[0] * factor) / factor;
        }
        case 'fg.deg':
          return (args[0] * 180) / Math.PI;
        case 'fg.eq':
          return args[0] === args[1];
        case 'fg.lt':
          return args[0] < args[1];
        case 'fg.le':
          return args[0] <= args[1];
        case 'fg.gt':
          return args[0] > args[1];
        case 'fg.ge':
          return args[0] >= args[1];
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
      const scale = Math.max(Math.abs(actual), Math.abs(expected.value), 1e-12);
      assert(
        Math.abs(actual - expected.value) <= 1e-12 * scale,
        `${symbol.id} (${symbol.glyph}): got ${actual}, expected ${expected.value}`,
      );
    }
    checked += 1;
  }
  return checked;
}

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
process.stdout.write(
  `[ok] ${hashes.count} frozen OG CSO JSONs verified (hashes, schema, sheet, notation, Python export, ${totalSymbols} symbols replayed <= 1e-12).\n`,
);

// 2. Verify reports.json & catalog.json linkage
const reports = ArtifactManifestSchema.parse(
  JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
);
const catalog = JSON.parse(
  readFileSync(join(libraryDir, 'catalog.json'), 'utf8'),
);
assert.equal(
  catalog.templates.length,
  hashes.count,
  'catalog template count mismatch',
);
const reportById = new Map(reports.map((report) => [report.id, report]));
for (const entry of [
  ...catalog.templates.filter((item) => item.status === 'implemented'),
  ...(catalog.sharedComponents ?? []).filter(
    (item) => item.status === 'implemented',
  ),
  ...(catalog.composedReports ?? []).filter(
    (item) => item.status === 'implemented',
  ),
]) {
  assert(
    existsSync(join(libraryDir, entry.source)),
    `Missing source: ${entry.source}`,
  );
  if (entry.figure) {
    assert(
      existsSync(join(libraryDir, entry.figure)),
      `Missing figure: ${entry.figure}`,
    );
  }
  const linked = reportById.get(entry.reportId ?? entry.id);
  assert(
    linked,
    `Implemented catalog entry missing from reports.json: ${entry.id}`,
  );
  assert.equal(linked.source, entry.source);
  assert.equal(linked.function, entry.function);
}
for (const entry of catalog.templates) {
  assert(
    existsSync(join(libraryDir, entry.ogFixture)),
    `Missing ogFixture: ${entry.ogFixture}`,
  );
}
process.stdout.write(
  `[ok] catalog.json (${catalog.templates.length} templates) and reports.json (${reports.length} runnable reports) valid.\n`,
);

// 3. Verify live bindings, cso verify, and optional cso html --check-layout in a temporary copy
assert(existsSync(python), `Python interpreter not found: ${python}`);
assert(
  existsSync(cli),
  `Built CLI not found: ${cli} (run npm run build:cli first)`,
);
const temp = mkdtempSync(join(tmpdir(), 'cso-library-verify-'));
try {
  const work = join(temp, 'library');
  cpSync(join(libraryDir, 'calculations'), join(work, 'calculations'), {
    recursive: true,
    filter: (path) =>
      !path.includes('__pycache__') && !path.includes('_cso_bindings'),
  });
  run(
    process.execPath,
    [cli, 'bindings', join(work, 'calculations')],
    work,
    'cso bindings',
  );
  run(
    process.execPath,
    [cli, 'bindings', join(work, 'calculations'), '--check'],
    work,
    'cso bindings --check',
  );

  for (const report of reports) {
    const sourcePath = join(work, report.source);
    const projectRootArgs = report.projectRoot
      ? ['--project-root', join(work, report.projectRoot)]
      : [];
    const verifyOut = run(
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
      `verify ${report.id}`,
    );
    const verifyReport = CommandReportSchema.parse(JSON.parse(verifyOut));
    assert.equal(verifyReport.ok, true, `verify failed for ${report.id}`);
    assert.equal(verifyReport.checks.formulaConsistency.status, 'passed');

    if (!skipLayout) {
      const htmlPath = join(temp, `${report.id}.html`);
      const htmlOut = run(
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
        `html --check-layout ${report.id}`,
      );
      const htmlReport = CommandReportSchema.parse(JSON.parse(htmlOut));
      assert.equal(htmlReport.ok, true, `html layout failed for ${report.id}`);
      assert.equal(htmlReport.checks.rendering.status, 'passed');
    }
    process.stdout.write(
      `[ok] ${report.id}: verify${skipLayout ? '' : ' + html --check-layout'} passed.\n`,
    );
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
