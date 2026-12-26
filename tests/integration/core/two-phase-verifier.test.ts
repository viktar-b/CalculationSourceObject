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
  verifyExecution,
} from '@cs-object/core';
import { describe, expect, test } from 'vitest';
import { resolvePython } from '../../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const pythonExecutable = resolvePython(repoRoot);
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;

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
        'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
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
    {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `cso_python execute failed (${result.status}): ${result.stderr || result.stdout}`,
    );
  }
  const parsed = parseExecutionResponse(JSON.parse(result.stdout));
  if (!parsed.success || !parsed.data.ok) {
    throw new Error('Unexpected failed execution response for EN 1993 calc');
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

describe('two-phase Core verifier real calculation parity and benchmark', () => {
  test.skipIf(!hasCsoPython)(
    'matches verifyExecution on distinct EN 1993 I-section rows and verifies 1,000 rows >10x faster than full verifyExecution',
    () => {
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
        expect(verifier.ok).toBe(true);

        const expectedBase = verifyExecution({ execution: baseExecution });
        expect(verifier.verifyBase()).toEqual(expectedBase);

        const row0Delta = projectCompactDelta(baseExecution, false);
        const row1Delta = projectCompactDelta(secondExecution, true);

        const expectedSecond = verifyExecution({ execution: secondExecution });
        expect(expectedSecond.ok).toBe(true);
        expect(verifier.verifyRow(row0Delta)).toEqual(expectedBase);
        expect(verifier.verifyRow(row1Delta)).toEqual(expectedSecond);

        // Warm up V8 JIT before measuring 1,000 verifyRow calls across distinct rows.
        const deltas = [row0Delta, row1Delta] as const;
        for (let i = 0; i < 100; i += 1) {
          const delta = deltas[i % 2];
          if (!delta) throw new Error('Missing delta');
          expect(verifier.verifyRow(delta).ok).toBe(true);
        }

        // Measure 10 unfrozen full verifyExecution calls as a contention-invariant baseline.
        const unfrozenSecond = structuredClone(secondExecution);
        const singleStart = performance.now();
        for (let i = 0; i < 10; i += 1) {
          expect(verifyExecution({ execution: unfrozenSecond }).ok).toBe(true);
        }
        const singleTenMs = performance.now() - singleStart;

        const started = performance.now();
        for (let i = 0; i < 1_000; i += 1) {
          const delta = deltas[i % 2];
          if (!delta) throw new Error('Missing delta');
          const report = verifier.verifyRow(delta);
          if (!report.ok) {
            throw new Error(
              `Row ${i} failed verification: ${JSON.stringify(report.diagnostics)}`,
            );
          }
        }
        const elapsedMs = performance.now() - started;
        expect(elapsedMs).toBeLessThan(5_000);
        // 1,000 verifyRow calls must be >10x faster than 1,000 full verifyExecution calls.
        expect((singleTenMs * 100) / elapsedMs).toBeGreaterThan(10);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});
