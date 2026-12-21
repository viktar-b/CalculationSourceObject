import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandReportSchema, ReportManifestSchema } from '@cs-object/core';
import {
  checkArchitectureContract,
  collectCalculationFiles,
  toPosixRelPath,
} from './architecture-contract.mjs';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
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

function checkBrandingGuardrail() {
  const targets = [
    join(libraryDir, 'reports.json'),
    join(libraryDir, 'README.md'),
    join(libraryDir, 'ARCHITECTURE.md'),
    ...collectCalculationFiles(join(libraryDir, 'calculations')),
  ].filter((filePath) => existsSync(filePath));
  const findings = [];
  for (const filePath of targets) {
    const relPath = toPosixRelPath(libraryDir, filePath);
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

let manifestSummary = { ok: false, reports: 0 };
let brandingSummary = { ok: false, scannedFiles: 0 };
let contractSummary = {
  ok: false,
  sharedEn1993Modules: 0,
  profileDirs: 0,
  profileModules: 0,
};
const results = [];

try {
  // 1. Verify reports.json (ReportManifestSchema)
  const reports = ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
  );
  const seenReportIds = new Set();
  for (const report of reports) {
    assert(
      !seenReportIds.has(report.id),
      `Duplicate report id in reports.json: ${report.id}`,
    );
    seenReportIds.add(report.id);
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
  manifestSummary = {
    ok: true,
    reports: reports.length,
  };
  if (!asJson) {
    process.stdout.write(
      `[ok] reports.json (${reports.length} runnable reports) valid.\n`,
    );
  }

  // 2. Verify branding and IP-provenance guardrail (excluding LEGAL.md)
  brandingSummary = checkBrandingGuardrail();
  if (!asJson) {
    process.stdout.write(
      `[ok] Branding/provenance guardrail passed across ${brandingSummary.scannedFiles} files.\n`,
    );
  }

  // 3. Verify architecture and EN 1993 module contract (library/ARCHITECTURE.md)
  contractSummary = checkArchitectureContract(libraryDir, reports);
  if (!asJson) {
    process.stdout.write(
      `[ok] Architecture contract passed (${contractSummary.sharedEn1993Modules} shared/en1993 modules, ${contractSummary.profileDirs} profile-first dirs).\n`,
    );
  }

  // 4. Verify live bindings, cso verify, and optional cso html --check-layout in a temporary copy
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
        manifest: manifestSummary,
        branding: brandingSummary,
        contract: contractSummary,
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
        manifest: manifestSummary,
        branding: brandingSummary,
        contract: contractSummary,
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
