import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
const python = () => process.env.PYTHON ?? 'python3';
const equilibriumPath = resolve(
  process.cwd(),
  'examples/vibration-isolation/helpers/equilibrium.py',
);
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
    python(),
    ['-I', '-m', 'cso_python', 'execute', sourcePath, '--function', 'calculate'],
    { encoding: 'utf8' },
  );
  const response = ExecutionResponseSchema.parse(JSON.parse(raw));
  if (!response.ok) {
    throw new Error(`${name} failed: ${JSON.stringify(response.diagnostics)}`);
  }
  return response.execution;
}

function captureProject(
  files: Readonly<Record<string, string>>,
  entryFile: string,
  fnName = 'calculate',
) {
  const directory = mkdtempSync(join(tmpdir(), 'cso-numeric-project-'));
  directories.push(directory);
  for (const [relativePath, content] of Object.entries(files)) {
    writeFileSync(join(directory, relativePath), content);
  }
  execFileSync(python(), ['-I', '-m', 'cso_python', 'bindings', directory], {
    encoding: 'utf8',
  });
  const raw = execFileSync(
    python(),
    [
      '-I',
      '-m',
      'cso_python',
      'execute',
      join(directory, entryFile),
      '--function',
      fnName,
    ],
    { encoding: 'utf8' },
  );
  const response = ExecutionResponseSchema.parse(JSON.parse(raw));
  if (!response.ok) {
    throw new Error(
      `${entryFile} failed: ${JSON.stringify(response.diagnostics)}`,
    );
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

function findSymbol(
  execution: ReturnType<typeof capture>,
  symbolId: string,
) {
  const items = [
    ...execution.cso.sections.flatMap((section) => section.items),
    ...(execution.cso.detachedItems ?? []),
  ];
  return items.find(
    (item) => item.kind === 'symbol' && item.symbol.id === symbolId,
  );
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
    const signFlipReport = VerificationReportSchema.parse(
      verifyExecution({
        execution: signFlip,
        referenceCases: [referenceFor(signFlip, -4e-10, 'float')],
      }),
    );
    expect(signFlipReport.ok).toBe(false);
    expect(signFlipReport.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      signFlipReport.diagnostics.find(
        (d) => d.code === 'REFERENCE_FORMULA_MISMATCH',
      )?.comparison,
    ).toMatchObject({ rule: 'relative-float', actual: 4e-10, expected: -4e-10 });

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
    const metersFail = verifyExecution({
      execution: meters,
      referenceCases: [referenceFor(meters, 5e-10, 'float')],
    });
    expect(metersFail.ok).toBe(false);
    expect(metersFail.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      metersFail.diagnostics.find((d) => d.code === 'REFERENCE_FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'relative-float' });
    const nanometersFail = verifyExecution({
      execution: nanometers,
      referenceCases: [referenceFor(nanometers, 0.5, 'float')],
    });
    expect(nanometersFail.ok).toBe(false);
    expect(nanometersFail.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      nanometersFail.diagnostics.find(
        (d) => d.code === 'REFERENCE_FORMULA_MISMATCH',
      )?.comparison,
    ).toMatchObject({ rule: 'relative-float' });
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
    const unitScaleFail = verifyExecution({
      execution: unitScale,
      referenceCases: [referenceFor(unitScale, 1.000000000999, 'float')],
    });
    expect(unitScaleFail.ok).toBe(false);
    expect(unitScaleFail.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      unitScaleFail.diagnostics.find(
        (d) => d.code === 'REFERENCE_FORMULA_MISMATCH',
      )?.comparison,
    ).toMatchObject({ rule: 'relative-float' });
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
    const tamperIntReport = verifyExecution({ execution: copy });
    expect(tamperIntReport.ok).toBe(false);
    expect(tamperIntReport.checks.formulaConsistency.status).toBe('failed');
    expect(
      tamperIntReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'exact-integer', absoluteError: 1 });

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

  it('blocks numericKind flip and strip bypasses on integer formulas including math.floor', () => {
    const rewriteOutputKind = (
      execution: ReturnType<typeof capture>,
      replacement: number,
      mode: 'float' | 'strip',
    ) => {
      const { copy } = tamperOutputValues(execution, replacement);
      const outId = copy.authoring?.outputs[0]?.symbolId;
      if (!outId) throw new Error('Missing output symbol');
      const apply = (record: { numericKind?: 'int' | 'float' }) => {
        if (mode === 'float') record.numericKind = 'float';
        else delete record.numericKind;
      };
      for (const obs of copy.observations) {
        if (obs.symbolId === outId) apply(obs);
      }
      for (const out of copy.authoring?.outputs ?? []) {
        if (out.symbolId === outId) apply(out);
      }
      for (const op of copy.operationObservations ?? []) {
        if (op.address.symbolId === outId) apply(op);
      }
      const symItem = findSymbol(copy, outId);
      if (symItem?.kind !== 'symbol')
        throw new Error('Missing output symbol in CSO');
      const sym = symItem.symbol;
      if (sym.valueTree.result?.kind === 'number') apply(sym.valueTree.result);
      const rootNode = sym.valueTree.nodes.find(
        (n) => n.key === sym.valueTree.rootKey,
      );
      if (rootNode?.result?.kind === 'number') apply(rootNode.result);
      return copy;
    };

    const bigInt = capture(
      'big_int_bypass',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="bib", title="BigInt")
@section(id="main", title="Main", root=True)
def calculate(n: Annotated[int, symbol(glyph="n", description="N", unit="")] = 9007199254740000):
    total: Annotated[int, symbol(glyph="T", description="Total", unit="")] = n + 1
    return {"total": total}
`,
    );
    const flipped = rewriteOutputKind(bigInt, 9007199254735000, 'float');
    const flippedReport = VerificationReportSchema.parse(
      verifyExecution({
        execution: flipped,
        referenceCases: [referenceFor(bigInt, 9007199254740001, 'int')],
      }),
    );
    expect(flippedReport.ok).toBe(false);
    expect(flippedReport.checks.formulaConsistency.status).toBe('failed');
    expect(flippedReport.checks.outputConsistency?.status).toBe('failed');
    expect(flippedReport.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      flippedReport.diagnostics.some(
        (d) =>
          d.code === 'NUMERIC_KIND_MISMATCH' &&
          d.check === 'formulaConsistency',
      ),
    ).toBe(true);
    expect(
      flippedReport.diagnostics.some(
        (d) =>
          d.code === 'NUMERIC_KIND_MISMATCH' &&
          d.check === 'independentReferenceAgreement' &&
          d.stage === 'reference',
      ),
    ).toBe(true);

    const stripped = rewriteOutputKind(bigInt, 9007199254735000, 'strip');
    const strippedReport = VerificationReportSchema.parse(
      verifyExecution({
        execution: stripped,
        referenceCases: [referenceFor(bigInt, 9007199254740001, 'int')],
      }),
    );
    expect(strippedReport.ok).toBe(false);
    expect(strippedReport.checks.formulaConsistency.status).toBe('failed');
    expect(strippedReport.checks.independentReferenceAgreement.status).toBe(
      'failed',
    );
    expect(
      strippedReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'exact-copy', expectedKind: 'int' });
    expect(
      strippedReport.diagnostics.find(
        (d) => d.code === 'REFERENCE_RUNTIME_MISMATCH',
      )?.comparison,
    ).toMatchObject({
      rule: 'exact-copy',
      expectedKind: 'int',
    });

    const fractionalStripped = rewriteOutputKind(bigInt, 1.5, 'strip');
    for (const refKind of ['int', 'float'] as const) {
      const fracReport = VerificationReportSchema.parse(
        verifyExecution({
          execution: fractionalStripped,
          referenceCases: [referenceFor(bigInt, 9007199254740001, refKind)],
        }),
      );
      expect(fracReport.ok).toBe(false);
      expect(fracReport.checks.independentReferenceAgreement.status).toBe(
        'failed',
      );
      expect(
        fracReport.diagnostics.some(
          (d) => d.code === 'REFERENCE_RUNTIME_MISMATCH',
        ),
      ).toBe(true);
    }

    const { copy: bindingStripped } = tamperOutputValues(
      bigInt,
      9007199254740005,
    );
    const rootBinding = bindingStripped.invocations[0]?.inputBindings[0];
    if (rootBinding && 'numericKind' in rootBinding) {
      delete rootBinding.numericKind;
    }
    const bindingStripReport = VerificationReportSchema.parse(
      verifyExecution({ execution: bindingStripped }),
    );
    expect(bindingStripReport.ok).toBe(false);
    expect(
      bindingStripReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'exact-copy', actualKind: 'int' });

    const floored = capture(
      'floor_bypass',
      `import math
from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="fb", title="Floor")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 9007199254740001.0):
    k: Annotated[int, symbol(glyph="k", description="K", unit="")] = math.floor(x)
    return {"k": k}
`,
    );
    const floorStripped = rewriteOutputKind(floored, 9007199254735000, 'strip');
    const floorReport = VerificationReportSchema.parse(
      verifyExecution({ execution: floorStripped }),
    );
    expect(floorReport.ok).toBe(false);
    expect(floorReport.checks.formulaConsistency.status).toBe('failed');
    expect(
      floorReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'exact-copy', expectedKind: 'int' });
  });

  it('accepts cross-runtime additive cancellation including scaled residuals, max, and nested caller symbols while rejecting tampering', () => {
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

    // Host-independent drift within the propagated additive tolerance (~9.95e-43).
    const { copy: smallCopy } = tamperOutputValues(cancel, 1e-46);
    const smallReport = verifyExecution({ execution: smallCopy });
    expect(smallReport.ok, JSON.stringify(smallReport.diagnostics)).toBe(true);

    const { copy } = tamperOutputValues(cancel, 1e-40);
    const tampered = verifyExecution({ execution: copy });
    expect(tampered.ok).toBe(false);
    expect(tampered.checks.formulaConsistency.status).toBe('failed');
    const additiveComparison = tampered.diagnostics.find(
      (d) => d.code === 'FORMULA_MISMATCH',
    )?.comparison;
    expect(additiveComparison).toBeDefined();
    expect(additiveComparison && 'rule' in additiveComparison && additiveComparison.rule).toBe(
      'additive-scale',
    );
    if (additiveComparison && 'scale' in additiveComparison) {
      expect(additiveComparison.scale).toBeCloseTo(
        0.9950041652780258 * 1e-30,
        42,
      );
      expect(additiveComparison.effectiveTolerance).toBe(
        additiveComparison.scale * 1e-12,
      );
    }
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

    const exactCancel = capture(
      'exact_cancel',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="ec", title="ExactCancel")
@section(id="main", title="Main", root=True)
def calculate(a: Annotated[float, symbol(glyph="a", description="A", unit="")] = 1e20, b: Annotated[float, symbol(glyph="b", description="B", unit="")] = 1e20):
    diff: Annotated[float, symbol(glyph="d", description="Diff", unit="")] = a - b
    return {"diff": diff}
`,
    );
    const { copy: exactTamper } = tamperOutputValues(exactCancel, 1e8);
    const exactReport = VerificationReportSchema.parse(
      verifyExecution({ execution: exactTamper }),
    );
    expect(exactReport.ok).toBe(false);
    expect(
      exactReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'relative-float' });

    const wrappedCancel = capture(
      'wrapped_cancel',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="wc", title="WrappedCancel")
@section(id="main", title="Main", root=True)
def calculate(a: Annotated[float, symbol(glyph="a", description="A", unit="")] = 1e20):
    diff: Annotated[float, symbol(glyph="d", description="Diff", unit="")] = (a + 0.0) - abs(a)
    return {"diff": diff}
`,
    );
    const { copy: wrappedTamper } = tamperOutputValues(wrappedCancel, 1e8);
    const wrappedReport = VerificationReportSchema.parse(
      verifyExecution({ execution: wrappedTamper }),
    );
    expect(wrappedReport.ok).toBe(false);
    expect(
      wrappedReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'relative-float' });

    const maxCancel = capture(
      'max_cancel',
      `import math
from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="mc", title="MaxCancel")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 0.1):
    delta: Annotated[float, symbol(glyph="d", description="Delta", unit="")] = math.cos(x) - 0.9950041652780258
    clamped: Annotated[float, symbol(glyph="m", description="Max", unit="")] = max(0.0, delta)
    return {"clamped": clamped}
`,
    );
    expect(verifyExecution({ execution: maxCancel }).ok).toBe(true);
    const { copy: maxTamper } = tamperOutputValues(maxCancel, 1e-10);
    const maxReport = verifyExecution({ execution: maxTamper });
    expect(maxReport.ok).toBe(false);
    expect(
      maxReport.diagnostics.find((d) => d.code === 'FORMULA_MISMATCH')
        ?.comparison,
    ).toMatchObject({ rule: 'additive-scale' });

    const nested = captureProject(
      {
        'helper.cso.py': `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="h", title="Helper")
@section(id="h", title="Helper")
def helper(
    c: Annotated[float, symbol(glyph="c", description="C", unit="")],
    d: Annotated[float, symbol(glyph="d", description="D", unit="")],
):
    shifted: Annotated[float, symbol(glyph="s", description="S", unit="")] = (c - 0.9950041652780258) + d
    return {"shifted": shifted}
`,
        'main.cso.py': `import math
from typing import Annotated
from _cso_bindings.helper import helper
from cso_python import calculation, section, symbol
@calculation(id="m", title="Main")
@section(id="m", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 0.1):
    c: Annotated[float, symbol(glyph="c", description="C", unit="")] = math.cos(x)
    d: Annotated[float, symbol(glyph="d", description="D", unit="")] = c - 0.9950041652780258
    res = helper(c=c, d=d)
    out: Annotated[float, symbol(glyph="o", description="Out", unit="")] = res["shifted"] * 1e-30
    return {"out": out}
`,
      },
      'main.cso.py',
    );
    const nestedReport = VerificationReportSchema.parse(
      verifyExecution({ execution: nested }),
    );
    expect(nestedReport.ok, JSON.stringify(nestedReport.diagnostics)).toBe(true);
    const { copy: nestedSmall } = tamperOutputValues(nested, 1e-46);
    expect(verifyExecution({ execution: nestedSmall }).ok).toBe(true);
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
    expect(Object.is(negZero.authoring?.outputs[0]?.value, -0)).toBe(true);
    expect(
      verifyExecution({
        execution: negZero,
        referenceCases: [referenceFor(negZero, 0.0, 'float')],
      }).ok,
    ).toBe(true);

    const atan2NegZero = capture(
      'atan2_neg_zero',
      `import math
from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="az", title="Atan2Zero")
@section(id="main", title="Main", root=True)
def calculate(y: Annotated[float, symbol(glyph="y", description="Y", unit="")] = -0.0):
    ang: Annotated[float, symbol(glyph="a", description="Angle", unit="")] = math.atan2(y, -1.0)
    return {"ang": ang}
`,
    );
    const signFlippedBinding = structuredClone(atan2NegZero);
    const binding = signFlippedBinding.invocations[0]?.inputBindings[0];
    if (!binding || !('value' in binding))
      throw new Error('Missing value binding');
    binding.value = 0.0;
    const signBindingReport = VerificationReportSchema.parse(
      verifyExecution({ execution: signFlippedBinding }),
    );
    expect(signBindingReport.ok).toBe(false);
    expect(signBindingReport.checks.inputConsistency.status).toBe('failed');
    expect(
      signBindingReport.diagnostics.some((d) => d.code === 'INPUT_MISMATCH'),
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
    if (!obs) throw new Error('Missing runtime observation');
    obs.value = 9;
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

  it('preserves distinct diagnostics on the same symbol and node when only the sign of zero differs', () => {
    const execution = capture(
      'signed_zero_diag',
      `from typing import Annotated
from cso_python import calculation, section, symbol
@calculation(id="szd", title="SignedZeroDiag")
@section(id="main", title="Main", root=True)
def calculate(x: Annotated[float, symbol(glyph="x", description="X", unit="")] = 1.0):
    a: Annotated[float, symbol(glyph="a", description="A", unit="")] = x * 2.0
    return {"a": a}
`,
    );
    const tampered = structuredClone(execution);
    const outId = tampered.authoring?.outputs[0]?.symbolId;
    if (!outId) throw new Error('Missing output symbol');
    const symbolItem = findSymbol(tampered, outId);
    if (symbolItem?.kind !== 'symbol')
      throw new Error('Missing symbol a in CSO');
    const symbolA = symbolItem.symbol;
    const rootNode = symbolA.valueTree.nodes.find(
      (n) => n.key === symbolA.valueTree.rootKey,
    );
    if (!rootNode) throw new Error('Missing root node for symbol a');
    rootNode.result = { kind: 'number', value: 0, numericKind: 'float' };
    symbolA.valueTree.result = {
      kind: 'number',
      value: -0,
      numericKind: 'float',
    };
    const report = VerificationReportSchema.parse(
      verifyExecution({ execution: tampered }),
    );
    const cacheMismatches = report.diagnostics.filter(
      (d) =>
        d.code === 'CACHE_MISMATCH' &&
        d.symbolId === outId &&
        d.nodeKey === symbolA.valueTree.rootKey,
    );
    expect(cacheMismatches).toHaveLength(2);
    expect(
      cacheMismatches.some((d) => Object.is(d.comparison?.actual, 0)),
    ).toBe(true);
    expect(
      cacheMismatches.some((d) => Object.is(d.comparison?.actual, -0)),
    ).toBe(true);
  });

  it('keeps solve_equilibrium finite and accurate on extreme bounds', () => {
    const script = `import importlib.util, math, sys
spec = importlib.util.spec_from_file_location("eq", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
for kwargs in (
    {"force": 1e308, "linear_stiffness": 0.5, "cubic_coefficient": 0.0},
    {"force": math.nan, "linear_stiffness": 1.0, "cubic_coefficient": 0.0},
    {"force": math.inf, "linear_stiffness": 1.0, "cubic_coefficient": 0.0},
    {"force": 1.0, "linear_stiffness": math.inf, "cubic_coefficient": 0.0},
    {"force": 1.0, "linear_stiffness": 1.0, "cubic_coefficient": math.nan},
):
    try:
        out = mod.solve_equilibrium(**kwargs)
    except ArithmeticError:
        pass
    else:
        raise AssertionError(f"Expected ArithmeticError for {kwargs}, got {out}")
tiny = mod.solve_equilibrium(force=5e-324, linear_stiffness=1.0, cubic_coefficient=0.0)
assert tiny["displacement"] == 5e-324, tiny
assert tiny["residual"] == 0.0, tiny
zero = mod.solve_equilibrium(force=0.0, linear_stiffness=1.0, cubic_coefficient=0.0)
assert zero["displacement"] == 0.0 and zero["residual"] == 0.0, zero
`;
    execFileSync(python(), ['-I', '-c', script, equilibriumPath], {
      encoding: 'utf8',
    });
  });
});
