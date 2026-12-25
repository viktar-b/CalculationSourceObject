import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { startDevServer } from '../../packages/cso-cli/src/dev-server.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const pythonExecutable = process.env.PYTHON?.trim() || 'python3';

function parseArg(flag: string, fallback: number): number {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) return fallback;
  const parsed = Number(process.argv[index + 1]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive number`);
  }
  return parsed;
}

const rowCount = Math.round(parseArg('--rows', 1_000));
const limitMs = parseArg('--limit-ms', 3_000);

const workDir = mkdtempSync(join(tmpdir(), 'cso-dev-batch-bench-'));
try {
  const projectRoot = join(workDir, 'calculations');
  cpSync(join(repoRoot, 'library/calculations'), projectRoot, {
    recursive: true,
    filter: (src) =>
      !src.includes('_cso_bindings') && !src.includes('__pycache__'),
  });
  const bindings = spawnSync(
    pythonExecutable,
    ['-I', '-X', 'utf8', '-m', 'cso_python', 'bindings', projectRoot],
    { encoding: 'utf8' },
  );
  if (bindings.status !== 0) {
    throw new Error(
      `cso_python bindings failed (${bindings.status}): ${bindings.stderr || bindings.stdout}`,
    );
  }

  const sourcePath = join(
    projectRoot,
    'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
  );
  const server = await startDevServer({
    sourcePath,
    functionName: 'calculate',
    projectRoot,
    port: 0,
  });

  try {
    const grades = [235, 275, 355, 420, 460] as const;
    const rows: [number, number, number, number, number, number, number][] = [];
    for (let i = 0; i < rowCount; i += 1) {
      const depth = 300 + (i % 25) * 30;
      const width = 150 + (i % 10) * 18;
      const tw = 6.5 + (i % 8) * 2.0;
      const tf = 10.0 + (i % 12) * 2.5;
      const r = 12.0 + (i % 5) * 3.0;
      const grade = grades[i % grades.length];
      const part = grade >= 420 ? 3 : 2;
      rows.push([depth, width, tw, tf, r, grade, part]);
    }
    const body = JSON.stringify({
      columns: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
        'steel_grade',
        'en10025_part',
      ],
      rows,
    });

    const started = performance.now();
    const response = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const text = await response.text();
    const elapsedMs = performance.now() - started;

    if (response.status !== 200) {
      throw new Error(
        `POST /api/calculate/batch failed (${response.status}): ${text}`,
      );
    }
    const parsed = JSON.parse(text) as {
      summary: {
        total: number;
        succeeded: number;
        failed: number;
        verification: { status: string };
      };
    };
    if (
      parsed.summary.total !== rowCount ||
      parsed.summary.succeeded !== rowCount ||
      parsed.summary.failed !== 0 ||
      parsed.summary.verification.status !== 'passed'
    ) {
      throw new Error(
        `Unexpected batch summary: ${JSON.stringify(parsed.summary)}`,
      );
    }

    const passed = elapsedMs < limitMs;
    console.log(
      JSON.stringify(
        {
          calculation: 'en1993-hot-formed-i-effective-bending',
          rows: rowCount,
          elapsedMs: Number(elapsedMs.toFixed(2)),
          msPerRow: Number((elapsedMs / rowCount).toFixed(4)),
          limitMs,
          passed,
        },
        null,
        2,
      ),
    );
    if (!passed) process.exit(1);
  } finally {
    await server.close();
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
