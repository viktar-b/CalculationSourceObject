import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ExecutionResponseSchema,
  NUMERIC_POLICY_ID,
  ReferenceCaseSchema,
  VerificationReportSchema,
  executionBindingFrom,
  verifyExecution,
} from '@cs-object/core';
import { afterEach, describe, expect, it } from 'vitest';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function capture(name: string, code: string) {
  const directory = mkdtempSync(join(tmpdir(), 'cso-numeric-comparison-'));
  directories.push(directory);
  const sourcePath = join(directory, `${name}.cso.py`);
  writeFileSync(sourcePath, code);
  const raw = execFileSync(
    process.env.PYTHON ?? 'python3',
    ['-I', '-m', 'cso_python', 'execute', sourcePath, '--function', 'calculate'],
    { encoding: 'utf8' },
  );
  const response = ExecutionResponseSchema.parse(JSON.parse(raw));
  if (!response.ok) {
    throw new Error(`${name} failed: ${JSON.stringify(response.diagnostics)}`);
  }
  return response.execution;
}

function referenceFor(
  execution: ReturnType<typeof capture>,
  value: number,
  numericKind?: 'int' | 'float',
) {
  const output = execution.authoring?.outputs[0];
  if (!output) throw new Error('Missing output symbol');
  return ReferenceCaseSchema.parse({
    id: 'numeric-comparison-ref',
    revision: '1',
    basis: {
      method: 'Synthetic arithmetic',
      derivation: 'Independently specified expected value for regression.',
      sourceDescription: 'Synthetic regression case',
    },
    binding: executionBindingFrom(execution),
    expected: [
      {
        symbolId: output.symbolId,
        value,
        ...(numericKind === undefined ? {} : { numericKind }),
        unit: '',
      },
    ],
  });
}

function tamperOutputValues(
  execution: ReturnType<typeof capture>,
  replacement: number,
) {
  const copy = structuredClone(execution);
  const outId = copy.authoring?.outputs[0]?.symbolId;
  if (!outId) throw new Error('Missing output symbol');
  let hits = 0;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    if (record.id === outId || record.symbolId === outId) {
      if (typeof record.value === 'number' && !Object.is(record.value, replacement)) {
        record.value = replacement;
        hits++;
      }
      if (record.valueTree && typeof record.valueTree === 'object') {
        const tree = record.valueTree as {
          result?: { value?: number };
          nodes?: Array<{ result?: { value?: number } }>;
        };
        if (tree.result && typeof tree.result.value === 'number') {
          tree.result.value = replacement;
          hits++;
        }
        for (const entry of tree.nodes ?? []) {
          if (entry.result && typeof entry.result.value === 'number') {
            entry.result.value = replacement;
            hits++;
          }
        }
      }
    }
    for (const child of Object.values(record)) walk(child);
  };
  walk(copy);
  return { copy, hits };
}

describe('scale-aware typed numerical comparison', () => {
  it('rejects zero against a tiny physical value in both references and tampered captures', () => {
    const execution = capture(
      'tiny',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="tiny", title="Tiny")
@section(id="main", title="Main", root=True)
def calculate(h: Annotated[float, symbol(glyph="h", description="Planck", unit="")] = 6.62607015e-34):
    energy: Annotated[float, symbol(glyph="E", description="Energy", unit="")] = h * 1.0
    return {"energy": energy}
`,
    );
    const refReport = VerificationReportSchema.parse(
      verifyExecution({
        execution,
        referenceCases: [referenceFor(execution, 0, 'float')],
      }),
    );
    expect(refReport.ok).toBe(false);
    expect(refReport.numericPolicy).toMatchObject({ policy: NUMERIC_POLICY_ID });
    expect(refReport.checks.independentReferenceAgreement.status).toBe('failed');
    expect(
      refReport.diagnostics.find((d) => d.code === 'REFERENCE_FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({
      policy: NUMERIC_POLICY_ID,
      purpose: 'reference-agreement',
      rule: 'relative-float',
      actual: 6.62607015e-34,
      expected: 0,
      absoluteError: 6.62607015e-34,
      absoluteTolerance: 0,
      relativeTolerance: 1e-12,
    });

    const { copy, hits } = tamperOutputValues(execution, 0);
    expect(hits).toBeGreaterThanOrEqual(3);
    const tamperReport = VerificationReportSchema.parse(
      verifyExecution({ execution: copy }),
    );
    expect(tamperReport.ok).toBe(false);
    expect(tamperReport.checks.sourceToDocumentConsistency.status).toBe('failed');
    expect(tamperReport.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining(['FORMULA_MISMATCH', 'OUTPUT_MISMATCH']),
    );
  });

  it('rejects sign flips below 1e-9, 999x relTol at unit scale, and agrees across m and nm scaling', () => {
    const signFlip = capture(
      'sign_flip',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="sf", title="SignFlip")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 4e-10):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 1.0
    return {"y": y}
`,
    );
    expect(
      verifyExecution({
        execution: signFlip,
        referenceCases: [referenceFor(signFlip, -4e-10, 'float')],
      }).ok,
    ).toBe(false);

    const meters = capture(
      'meters',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="m", title="Meters")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 1e-10):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 1.0
    return {"y": y}
`,
    );
    const nanometers = capture(
      'nanometers',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="nm", title="Nanometers")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 0.1):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 1.0
    return {"y": y}
`,
    );
    expect(
      verifyExecution({
        execution: meters,
        referenceCases: [referenceFor(meters, 5e-10, 'float')],
      }).ok,
    ).toBe(false);
    expect(
      verifyExecution({
        execution: nanometers,
        referenceCases: [referenceFor(nanometers, 0.5, 'float')],
      }).ok,
    ).toBe(false);
    expect(
      verifyExecution({
        execution: meters,
        referenceCases: [referenceFor(meters, 1e-10 * (1 + 5e-13), 'float')],
      }).ok,
    ).toBe(true);
    expect(
      verifyExecution({
        execution: nanometers,
        referenceCases: [referenceFor(nanometers, 0.1 * (1 + 5e-13), 'float')],
      }).ok,
    ).toBe(true);

    const unitScale = capture(
      'unit_scale',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="us", title="UnitScale")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 1.0):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 1.0
    return {"y": y}
`,
    );
    expect(
      verifyExecution({
        execution: unitScale,
        referenceCases: [referenceFor(unitScale, 1.000000000999, 'float')],
      }).ok,
    ).toBe(false);
  });

  it('requires exact equality for typed integer pairs while keeping mixed int and float comparable', () => {
    const exactInt = capture(
      'exact_int',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="ei", title="ExactInt")
@section(id="main", title="Main", root=True)
def calculate(n: Annotated[int, symbol(glyph="n", description="N", unit="")] = 1000000000000):
    total: Annotated[int, symbol(glyph="T", description="Total", unit="")] = n + 1
    return {"total": total}
`,
    );
    const refReport = verifyExecution({
      execution: exactInt,
      referenceCases: [referenceFor(exactInt, 1000000000000, 'int')],
    });
    expect(refReport.ok).toBe(false);
    expect(
      refReport.diagnostics.find((d) => d.code === 'REFERENCE_FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({
      rule: 'exact-integer',
      actualKind: 'int',
      expectedKind: 'int',
      effectiveTolerance: 0,
      absoluteError: 1,
    });

    const { copy } = tamperOutputValues(exactInt, 1000000000000);
    expect(verifyExecution({ execution: copy }).ok).toBe(false);

    const mixedIntFloat = capture(
      'mixed_int_float',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="mif", title="Mixed")
@section(id="main", title="Main", root=True)
def calculate(n: Annotated[int, symbol(glyph="n", description="N", unit="")] = 2):
    total: Annotated[int, symbol(glyph="T", description="Total", unit="")] = n * 3
    return {"total": total}
`,
    );
    expect(
      verifyExecution({
        execution: mixedIntFloat,
        referenceCases: [referenceFor(mixedIntFloat, 6.0, 'float')],
      }).ok,
    ).toBe(true);
  });

  it('accepts cross-runtime additive cancellation including scaled residuals while rejecting large tampering', () => {
    const cancel = capture(
      'cancel',
      `import math
from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="cancel", title="Cancel")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 0.1):
    delta: Annotated[float, symbol(glyph="d", description="Delta", unit="")] = math.cos(x) - 0.9950041652780258
    scaled: Annotated[float, symbol(glyph="s", description="Scaled", unit="")] = delta * 1e-30
    return {"scaled": scaled}
`,
    );
    const okReport = verifyExecution({ execution: cancel });
    expect(okReport.ok, JSON.stringify(okReport.diagnostics)).toBe(true);

    const { copy } = tamperOutputValues(cancel, 1e-40);
    const tampered = verifyExecution({ execution: copy });
    expect(tampered.ok).toBe(false);
    expect(
      tampered.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({
      rule: 'additive-scale',
    });
    const { copy: largeCopy } = tamperOutputValues(cancel, 1e-30);
    const largeTampered = verifyExecution({ execution: largeCopy });
    expect(largeTampered.ok).toBe(false);
    expect(
      largeTampered.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({
      rule: 'relative-float',
      scale: 1e-30,
    });
  });

  it('rejects 1-ULP tampering on exact-copy input bindings and matches signed zero in results', () => {
    const negZero = capture(
      'neg_zero',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="nz", title="NegZero")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = -0.0):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 1.0
    return {"y": y}
`,
    );
    expect(
      verifyExecution({
        execution: negZero,
        referenceCases: [referenceFor(negZero, 0.0, 'float')],
      }).ok,
    ).toBe(true);

    const copied = capture(
      'copied',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="cp", title="Copied")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 1.0):
    y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = x * 2.0
    return {"y": y}
`,
    );
    const tampered = structuredClone(copied);
    tampered.entry.resolvedInputs.x = 1.0 + Number.EPSILON;
    tampered.invocations[0].resolvedInputs.x = 1.0 + Number.EPSILON;
    const report = verifyExecution({ execution: tampered });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.find((d) => d.code === 'INPUT_MISMATCH')?.comparison,
    ).toMatchObject({
      purpose: 'exact-copy',
      rule: 'exact-copy',
      effectiveTolerance: 0,
    });
  });

  it('reports formula value as actual on REFERENCE_FORMULA_MISMATCH when runtime observation matches reference', () => {
    const execution = capture(
      'obs_matches_ref',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="omr", title="ObsMatchesRef")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[int, symbol(glyph="x", description="X", unit="")] = 2):
    y: Annotated[int, symbol(glyph="y", description="Y", unit="")] = x * 4
    return {"y": y}
`,
    );
    const outId = execution.authoring?.outputs[0]?.symbolId;
    const altered = structuredClone(execution);
    const obs = altered.observations.find((item) => item.symbolId === outId);
    if (obs) obs.value = 9;
    const report = VerificationReportSchema.parse(
      verifyExecution({
        execution: altered,
        referenceCases: [referenceFor(execution, 9, 'int')],
      }),
    );
    const formulaMismatch = report.diagnostics.find(
      (d) => d.code === 'REFERENCE_FORMULA_MISMATCH',
    );
    expect(formulaMismatch?.comparison).toMatchObject({
      actual: 8,
      expected: 9,
      formulaValue: 8,
      observedValue: 9,
      absoluteError: 1,
      rule: 'exact-integer',
      referenceRevision: '1',
    });
  });

  it('preserves distinct diagnostics when only the sign of zero differs', () => {
    const execution = capture(
      'signed_zero_diag',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="szd", title="SignedZeroDiag")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 1.0):
    a: Annotated[float, symbol(glyph="a", description="A", unit="")] = x * 2.0
    b: Annotated[float, symbol(glyph="b", description="B", unit="")] = x * 2.0
    return {"a": a, "b": b}
`,
    );
    const tampered = structuredClone(execution);
    const outA = tampered.authoring?.outputs.find((o) => o.name === 'a');
    const outB = tampered.authoring?.outputs.find((o) => o.name === 'b');
    if (outA) outA.value = 0;
    if (outB) outB.value = -0;
    const report = verifyExecution({ execution: tampered });
    const outputMismatches = report.diagnostics.filter(
      (d) => d.code === 'OUTPUT_MISMATCH',
    );
    expect(outputMismatches).toHaveLength(2);
    expect(
      Object.is(outputMismatches.find((d) => d.symbolId === outA?.symbolId)?.comparison?.actual, 0),
    ).toBe(true);
    expect(
      Object.is(outputMismatches.find((d) => d.symbolId === outB?.symbolId)?.comparison?.actual, -0),
    ).toBe(true);
  });
});
