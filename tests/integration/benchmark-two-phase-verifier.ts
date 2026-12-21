import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  type BatchRowDelta,
  type ExecutionPayload,
  parseExecutionResponse,
  prepareExecutionVerifier,
} from '@cs-object/core';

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

function executeEn1993Calc(
  projectRoot: string,
  inputs: Record<string, number>,
): ExecutionPayload {
  const result = spawnSync(
    pythonExecutable,
    [
      '-I',
      '-X',
      'utf8',
      '-m',
      'cso_python',
      'execute',
      join(
        projectRoot,
        'steel/en1993/effective_bending/hot_formed_i_section/calculate.cso.py',
      ),
      '--function',
      'calculate',
      '--project-root',
      projectRoot,
      '--inputs-json',
      JSON.stringify(inputs),
      '--supported-execution-protocol',
      '4',
      '--supported-execution-protocol',
      '5',
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(
      `cso_python execute failed (${result.status}): ${result.stderr || result.stdout}`,
    );
  }
  const parsed = parseExecutionResponse(JSON.parse(result.stdout));
  if (!parsed.success || !parsed.data.ok) {
    throw new Error('Unexpected failed execution response');
  }
  return parsed.data.execution;
}

function projectCompactDelta(
  execution: ExecutionPayload,
  includeRootBindings: boolean,
): BatchRowDelta {
  return {
    entry: {
      resolvedInputs: execution.entry.resolvedInputs,
      ...(execution.entry.resolvedInputKinds === undefined
        ? {}
        : { resolvedInputKinds: execution.entry.resolvedInputKinds }),
    },
    invocations: execution.invocations.map((invocation) => ({
      id: invocation.id,
      resolvedInputs: invocation.resolvedInputs,
      ...(invocation.resolvedInputKinds === undefined
        ? {}
        : { resolvedInputKinds: invocation.resolvedInputKinds }),
      ...(includeRootBindings && invocation.id === 'root'
        ? { inputBindings: invocation.inputBindings }
        : {}),
    })),
    observations: execution.observations.map((obs) => ({
      symbolId: obs.symbolId,
      value: obs.value,
      ...(obs.numericKind === undefined
        ? {}
        : { numericKind: obs.numericKind }),
    })),
    ...(execution.authoring === undefined
      ? {}
      : {
          outputs: execution.authoring.outputs.map((out) => ({
            invocationId: out.invocationId,
            name: out.name,
            value: out.value,
            ...(out.numericKind === undefined
              ? {}
              : { numericKind: out.numericKind }),
          })),
        }),
    ...(execution.branchOutcomes === undefined
      ? {}
      : { branchOutcomes: execution.branchOutcomes }),
    ...(execution.booleanOutcomes === undefined
      ? {}
      : { booleanOutcomes: execution.booleanOutcomes }),
    ...(execution.checkOutcomes === undefined
      ? {}
      : { checkOutcomes: execution.checkOutcomes }),
    ...(execution.applicabilityOutcomes === undefined
      ? {}
      : { applicabilityOutcomes: execution.applicabilityOutcomes }),
  };
}

const rows = Math.round(parseArg('--rows', 1_000));
const limitMs = parseArg('--limit-ms', 500);

const workDir = mkdtempSync(join(tmpdir(), 'cso-two-phase-bench-'));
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
  const baseExecution = executeEn1993Calc(projectRoot, {});
  const secondExecution = executeEn1993Calc(projectRoot, {
    section_depth: 914.0,
    section_width: 305.0,
    web_thickness: 17.3,
    flange_thickness: 27.9,
    root_radius: 19.1,
  });
  const verifier = prepareExecutionVerifier(baseExecution);
  if (!verifier.ok) throw new Error('Base verification failed');

  const deltas = [
    projectCompactDelta(baseExecution, false),
    projectCompactDelta(secondExecution, true),
  ] as const;
  for (let i = 0; i < 100; i += 1) {
    const delta = deltas[i % 2];
    if (!delta || !verifier.verifyRow(delta).ok) {
      throw new Error('Warmup verification failed');
    }
  }
  const started = performance.now();
  for (let i = 0; i < rows; i += 1) {
    const delta = deltas[i % 2];
    if (!delta || !verifier.verifyRow(delta).ok) {
      throw new Error(`Row ${i} failed verification`);
    }
  }
  const elapsedMs = performance.now() - started;
  const passed = elapsedMs < limitMs;
  console.log(
    JSON.stringify(
      {
        rows,
        elapsedMs: Number(elapsedMs.toFixed(2)),
        msPerRow: Number((elapsedMs / rows).toFixed(4)),
        limitMs,
        passed,
      },
      null,
      2,
    ),
  );
  if (!passed) process.exit(1);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
