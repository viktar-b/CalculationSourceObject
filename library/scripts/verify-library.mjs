import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReportManifestSchema } from '@cs-object/core';
import { checkArchitectureContract } from './architecture-contract.mjs';
import {
  collectFiles,
  collectTestCaseFiles,
  failUsage,
  parseConcurrencyValue,
  resolveConcurrency,
  resolvePython,
  toPosixRelPath,
} from './lib-runner-utils.mjs';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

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

export const DISALLOWED_BRANDING_PATTERNS = [
  {
    label: 'Blue Book',
    pattern: /(?<![A-Za-z0-9])blue[\s_-]*book(?![A-Za-z0-9])/iu,
  },
  {
    label: 'Steel for Life',
    pattern: /(?<![A-Za-z0-9])steel[\s_-]*for[\s_-]*life(?![A-Za-z0-9])/iu,
  },
  {
    label: 'SCI P363',
    pattern: /(?<![A-Za-z0-9])sci[\s_-]*p363(?![A-Za-z0-9])/iu,
  },
  {
    label: 'SCI P202',
    pattern: /(?<![A-Za-z0-9])sci[\s_-]*p202(?![A-Za-z0-9])/iu,
  },
];

export function checkBrandingGuardrail(targetLibraryDir = libraryDir) {
  const targets = [
    join(targetLibraryDir, 'reports.json'),
    join(targetLibraryDir, 'README.md'),
    join(targetLibraryDir, 'ARCHITECTURE.md'),
    ...collectFiles(
      join(targetLibraryDir, 'catalog'),
      (name) =>
        name.endsWith('.ts') || name.endsWith('.md') || name.endsWith('.json'),
    ),
    ...collectFiles(
      join(targetLibraryDir, 'calculations'),
      (name) => name.endsWith('.py') || name.endsWith('.svg'),
    ),
    ...collectTestCaseFiles(join(targetLibraryDir, 'tests')),
  ].filter((filePath) => existsSync(filePath));
  const findings = [];
  for (const filePath of targets) {
    const relPath = toPosixRelPath(targetLibraryDir, filePath);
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

export const DISALLOWED_CATALOG_STANDARDS_PATTERNS = [
  {
    label: 'BS EN',
    pattern: /(?<![A-Za-z0-9])BS[\s_-]+EN(?![A-Za-z0-9])/iu,
  },
  {
    label: 'DIN EN',
    pattern: /(?<![A-Za-z0-9])DIN[\s_-]+EN(?![A-Za-z0-9])/iu,
  },
  {
    label: 'NF EN',
    pattern: /(?<![A-Za-z0-9])NF[\s_-]+EN(?![A-Za-z0-9])/iu,
  },
  {
    label: 'NEN EN',
    pattern: /(?<![A-Za-z0-9])NEN[\s_-]+EN(?![A-Za-z0-9])/iu,
  },
  {
    label: 'BS 4-1',
    pattern: /(?<![A-Za-z0-9])BS[\s_-]*4[-_]1(?![A-Za-z0-9])/iu,
  },
  {
    label: 'BS 5950',
    pattern: /(?<![A-Za-z0-9])BS[\s_-]*5950(?![A-Za-z0-9])/iu,
  },
  {
    label: 'UK/DIN/NF/NEN NA',
    pattern:
      /(?<![A-Za-z0-9])(?:UK|DIN|NF|NEN)[\s_-]+(?:NA|National[\s_-]+Annex)(?![A-Za-z0-9])/iu,
  },
  {
    label: 'EN 199x/NA',
    pattern:
      /(?<![A-Za-z0-9])EN[\s_-]*199\d(?:[-_]\d[-_]\d)?\/NA(?![A-Za-z0-9])/iu,
  },
  {
    label: 'Layer C',
    pattern: /(?<![A-Za-z0-9])Layer[\s_-]+C(?![A-Za-z0-9])/iu,
  },
];

export function checkCatalogStandardsGuardrail(targetLibraryDir = libraryDir) {
  const targets = collectFiles(
    join(targetLibraryDir, 'catalog'),
    (name) =>
      name.endsWith('.ts') || name.endsWith('.md') || name.endsWith('.json'),
  ).filter((filePath) => existsSync(filePath));
  const findings = [];
  for (const filePath of targets) {
    const relPath = toPosixRelPath(targetLibraryDir, filePath);
    for (const { label, pattern } of DISALLOWED_CATALOG_STANDARDS_PATTERNS) {
      if (pattern.test(relPath)) {
        findings.push(
          `${relPath}:0 (path matches non-CEN national prefix/standard "${label}")`,
        );
      }
    }
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/u);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const { label, pattern } of DISALLOWED_CATALOG_STANDARDS_PATTERNS) {
        if (pattern.test(line)) {
          findings.push(
            `${relPath}:${index + 1} (matches non-CEN national prefix/standard "${label}")`,
          );
        }
      }
    }
  }
  if (findings.length > 0) {
    throw new Error(
      `Disallowed national standard prefixes found in library/catalog/ (use pure CEN EN citations):\n${findings.map((item) => `  - ${item}`).join('\n')}`,
    );
  }
  return { ok: true, scannedFiles: targets.length };
}

function runCli() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  let skipLayout = false;
  let concurrencyArg;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--skip-layout') skipLayout = true;
    else if (arg === '--json') continue;
    else if (arg === '--concurrency') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) {
        failUsage('--concurrency requires an integer between 1 and 64', asJson);
      }
      concurrencyArg = parseConcurrencyValue(value, '--concurrency', asJson);
      i += 1;
    } else {
      failUsage(
        `Unknown option ${arg}. Usage: node library/scripts/verify-library.mjs [--skip-layout] [--concurrency <n>] [--json]`,
        asJson,
      );
    }
  }

  const concurrency = resolveConcurrency(concurrencyArg, asJson);

  let manifestSummary = { ok: false, reports: 0 };
  let brandingSummary = { ok: false, scannedFiles: 0 };
  let catalogStandardsSummary = { ok: false, scannedFiles: 0 };
  let contractSummary = {
    ok: false,
    en1993ClauseModules: 0,
    profileDirs: 0,
    profileModules: 0,
    overlayModules: 0,
  };
  const results = [];

  try {
    // 1. Verify reports.json (ReportManifestSchema) and referenced paths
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

    // 2b. Verify clean CEN EN standard citations across library/catalog/
    catalogStandardsSummary = checkCatalogStandardsGuardrail();
    if (!asJson) {
      process.stdout.write(
        `[ok] Catalog CEN-citation guardrail passed across ${catalogStandardsSummary.scannedFiles} files.\n`,
      );
    }

    // 3. Verify architecture and EN 1993 module contract (library/ARCHITECTURE.md)
    contractSummary = checkArchitectureContract(libraryDir, reports);
    if (!asJson) {
      process.stdout.write(
        `[ok] Architecture contract passed (${contractSummary.en1993ClauseModules} EN 1993 clause modules, ${contractSummary.profileDirs} profile-first assembly dirs, ${contractSummary.overlayModules} national overlay modules).\n`,
      );
    }

    // 4. Verify live bindings, cso verify, and optional shared-Chromium layout checks in parallel
    const python = resolvePython(libraryDir);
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
      for (const report of reports) {
        if (!report.reference) continue;
        const srcRef = join(libraryDir, report.reference);
        const dstRef = join(work, report.reference);
        mkdirSync(dirname(dstRef), { recursive: true });
        copyFileSync(srcRef, dstRef);
      }
      const workManifestPath = join(work, 'reports.json');
      writeFileSync(
        workManifestPath,
        `${JSON.stringify(reports, null, 2)}\n`,
        'utf8',
      );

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

      const checkArgs = [
        cli,
        'calc',
        'check',
        '--manifest',
        workManifestPath,
        '--concurrency',
        String(concurrency),
        '--json',
      ];
      if (!skipLayout) checkArgs.push('--layout');

      const checkRes = runCommand(process.execPath, checkArgs, work, python);
      let parsedCheck;
      try {
        parsedCheck = JSON.parse(checkRes.stdout);
      } catch {
        throw new Error(
          `cso calc check returned invalid JSON (exit ${checkRes.status}):\n${checkRes.error ?? ''}\n${checkRes.stderr || checkRes.stdout}`,
        );
      }
      if (!Array.isArray(parsedCheck?.results)) {
        throw new Error(
          `cso calc check failed without results (exit ${checkRes.status}):\n${JSON.stringify(parsedCheck, null, 2)}`,
        );
      }

      const resultById = new Map(
        parsedCheck.results.map((item) => [item.id, item]),
      );
      const failedReports = [];
      for (const report of reports) {
        const item = resultById.get(report.id);
        const reportOk = Boolean(item?.ok);
        const diagnostics =
          item && Array.isArray(item.diagnostics)
            ? item.diagnostics
            : [
                {
                  code: 'MISSING_CHECK_RESULT',
                  message: `No check result returned for ${report.id}`,
                },
              ];
        if (!reportOk) {
          failed = true;
          failedReports.push({ id: report.id, diagnostics });
        }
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
            process.stdout.write(
              `[fail] ${report.id}: verify${skipLayout ? '' : ' + html --check-layout'} failed.\n`,
            );
          }
        }
      }
      if (checkRes.error || checkRes.status !== 0 || !parsedCheck.ok) {
        failed = true;
      }
      if (!asJson && failed) {
        const details = failedReports
          .map(
            (entry) =>
              `${entry.id}:\n${JSON.stringify(entry.diagnostics, null, 2)}`,
          )
          .join('\n\n');
        throw new Error(
          details
            ? `${failedReports.length} report(s) failed verification:\n${details}`
            : `cso calc check exited with status ${checkRes.status}`,
        );
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }

    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({
          ok: !failed,
          layout: !skipLayout,
          concurrency,
          manifest: manifestSummary,
          branding: brandingSummary,
          catalogStandards: catalogStandardsSummary,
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
          concurrency,
          manifest: manifestSummary,
          branding: brandingSummary,
          catalogStandards: catalogStandardsSummary,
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
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(resolve(process.argv[1])) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectExecution()) {
  runCli();
}
