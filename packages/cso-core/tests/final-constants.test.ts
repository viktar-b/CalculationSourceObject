import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import {
  BoundPreparedDocumentSchema,
  type ExecutionPayload,
  ExecutionPayloadSchema,
  namespacedId,
  prepareExecutionDocument,
  prepareExecutionVerifier,
  sourceClosureHash,
  verifyExecution,
} from '../src/index.ts';

const customCodes = (result: z.ZodSafeParseResult<unknown>) =>
  result.success
    ? []
    : result.error.issues.flatMap((issue) =>
        issue.code === 'custom' &&
        typeof issue.params?.diagnosticCode === 'string'
          ? [issue.params.diagnosticCode]
          : [],
      );

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});
const symId = (invocationId: string, localId: string) =>
  namespacedId('symbol', invocationId, localId);
const secId = (invocationId: string, localId = 'calculation') =>
  namespacedId('section', invocationId, localId);

const makeHoistedConstantExecution = (): ExecutionPayload => {
  const constModule = 'constants.py';
  const childModule = 'child.cso.py';
  const rootModule = 'parent.cso.py';
  const manifest = [
    { moduleId: constModule, sha256: 'c'.repeat(64) },
    { moduleId: childModule, sha256: 'b'.repeat(64) },
    { moduleId: rootModule, sha256: 'a'.repeat(64) },
  ];
  const rootConstId = symId('root', 'const_0_STEEL_E');
  const rootAreaId = symId('root', 'area');
  const childAreaId = symId('root/run', 'area');
  const childEaId = symId('root/run', 'ea');
  const rootOutId = symId('root', 'stiffness');

  const rootSectionId = secId('root');
  const childSectionId = secId('root/run');

  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Parent with hoisted constant',
      source: { id: 'parent', metadata: {} },
      rootSectionIds: [rootSectionId],
      sections: [
        {
          id: rootSectionId,
          title: 'Parent',
          metadata: {
            invocationId: 'root',
            localId: 'calculation',
            location: span(rootModule, 5),
          },
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: rootAreaId,
                glyph: 'A_{p}',
                description: 'Area',
                unit: 'mm^2',
                metadata: {
                  invocationId: 'root',
                  localId: 'area',
                  location: span(rootModule, 8),
                },
                valueTree: {
                  rootKey: 'n1',
                  result: { kind: 'number', value: 100 },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 100 },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol',
              symbol: {
                id: rootConstId,
                glyph: 'E_{st}',
                description: 'Elastic modulus of steel',
                unit: 'N/mm^2',
                metadata: {
                  invocationId: 'root',
                  localId: 'const_0_STEEL_E',
                  location: span(constModule, 4),
                },
                valueTree: {
                  rootKey: 'n1',
                  result: { kind: 'number', value: 210000 },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 210000 },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol',
              symbol: {
                id: rootOutId,
                glyph: 'EA_{tot}',
                description: 'Total rigidity',
                unit: 'N',
                metadata: {
                  invocationId: 'root',
                  localId: 'stiffness',
                  location: span(rootModule, 15),
                },
                valueTree: {
                  rootKey: 'n2',
                  result: { kind: 'number', value: 21000000 },
                  nodes: [
                    { key: 'n1', mode: 'SYMBOL', symbol: { id: childEaId } },
                    {
                      key: 'n2',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'n1' }, { key: 'n3' }],
                      result: { kind: 'number', value: 21000000 },
                    },
                    {
                      key: 'n3',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 1 },
                    },
                  ],
                },
              },
            },
          ],
        },
        {
          id: childSectionId,
          title: 'Child',
          metadata: {
            invocationId: 'root/run',
            localId: 'calculation',
            location: span(childModule, 5),
          },
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: childAreaId,
                glyph: 'A_{c}',
                description: 'Child area',
                unit: 'mm^2',
                metadata: {
                  invocationId: 'root/run',
                  localId: 'area',
                  location: span(childModule, 8),
                },
                valueTree: {
                  rootKey: 'n1',
                  result: { kind: 'number', value: 100 },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 100 },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol',
              symbol: {
                id: childEaId,
                glyph: 'EA_{c}',
                description: 'Axial rigidity',
                unit: 'N',
                metadata: {
                  invocationId: 'root/run',
                  localId: 'ea',
                  location: span(childModule, 12),
                },
                valueTree: {
                  rootKey: 'n3',
                  result: { kind: 'number', value: 21000000 },
                  nodes: [
                    { key: 'n1', mode: 'SYMBOL', symbol: { id: rootConstId } },
                    { key: 'n2', mode: 'SYMBOL', symbol: { id: childAreaId } },
                    {
                      key: 'n3',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'n1' }, { key: 'n2' }],
                      result: { kind: 'number', value: 21000000 },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
    entry: {
      moduleId: rootModule,
      function: 'calculate',
      sourceHash: 'a'.repeat(64),
      invocationId: 'root',
      resolvedInputs: { area: 100 },
    },
    sourceManifest: manifest,
    sourceClosureHash: sourceClosureHash(manifest),
    invocations: [
      {
        id: 'root',
        moduleId: rootModule,
        function: 'calculate',
        resolvedInputs: { area: 100 },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'area',
            parameterLocation: span(rootModule, 6),
            value: 100,
          },
        ],
        symbols: [
          {
            symbolId: rootConstId,
            localId: 'const_0_STEEL_E',
            variableName: 'STEEL_E',
            definitionLocation: span(constModule, 4),
            kind: 'constant',
            literal: {
              value: 210000,
              location: span(constModule, 4),
            },
          },
          {
            symbolId: rootAreaId,
            localId: 'area',
            variableName: 'area',
            definitionLocation: span(rootModule, 8),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'area' },
          },
          {
            symbolId: rootOutId,
            localId: 'stiffness',
            variableName: 'stiffness',
            definitionLocation: span(rootModule, 15),
            kind: 'formula',
            address: { symbolId: rootOutId, nodeKey: 'n2' },
          },
        ],
      },
      {
        id: 'root/run',
        parentInvocationId: 'root',
        callBindingName: 'run',
        callSite: span(rootModule, 12),
        moduleId: childModule,
        function: 'child_calc',
        resolvedInputs: { area: 100 },
        inputBindings: [
          {
            kind: 'callerSymbol',
            parameterName: 'area',
            parameterLocation: span(childModule, 6),
            callerLocation: span(rootModule, 12),
            source: { symbolId: rootAreaId, nodeKey: 'n1' },
          },
        ],
        constantBindings: [
          {
            localName: 'STEEL_E',
            symbolId: rootConstId,
            bindingLocation: span(childModule, 2),
          },
        ],
        symbols: [
          {
            symbolId: childAreaId,
            localId: 'area',
            variableName: 'area',
            definitionLocation: span(childModule, 8),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'area' },
          },
          {
            symbolId: childEaId,
            localId: 'ea',
            variableName: 'ea',
            definitionLocation: span(childModule, 12),
            kind: 'formula',
            address: { symbolId: childEaId, nodeKey: 'n3' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: rootConstId,
        invocationId: 'root',
        kind: 'constant',
        value: 210000,
        definitionLocation: span(constModule, 4),
      },
      {
        symbolId: rootAreaId,
        invocationId: 'root',
        kind: 'input',
        value: 100,
        definitionLocation: span(rootModule, 8),
      },
      {
        symbolId: childAreaId,
        invocationId: 'root/run',
        kind: 'input',
        value: 100,
        definitionLocation: span(childModule, 8),
      },
      {
        symbolId: childEaId,
        invocationId: 'root/run',
        kind: 'formula',
        value: 21000000,
        definitionLocation: span(childModule, 12),
      },
      {
        symbolId: rootOutId,
        invocationId: 'root',
        kind: 'formula',
        value: 21000000,
        definitionLocation: span(rootModule, 15),
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.12.0',
    },
  });
};

describe('Final constant wire contracts, verification, and preparation', () => {
  test('verifies hoisted cross-module constant and emits constantSymbolIds on PreparedDocument', () => {
    const execution = makeHoistedConstantExecution();
    const report = verifyExecution({ execution });
    expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true);

    const document = prepareExecutionDocument({
      execution,
      assets: [],
    });
    expect(document.constantSymbolIds).toEqual([
      symId('root', 'const_0_STEEL_E'),
    ]);

    const tampered = {
      ...document,
      constantSymbolIds: undefined,
    };
    const bound = BoundPreparedDocumentSchema.safeParse({
      execution,
      document: tampered,
    });
    expect(bound.success).toBe(false);
    expect(customCodes(bound)).toContain('DOCUMENT_EXECUTION_BINDING_MISMATCH');
  });

  test('rejects tampered constantBindings and unreferenced hoisted constants', () => {
    const base = makeHoistedConstantExecution();

    // 1. Remove constantBindings from child so hoisted cross-module constant is unreferenced.
    const unreferenced = structuredClone(base);
    delete unreferenced.invocations[1].constantBindings;
    const unrefParsed = ExecutionPayloadSchema.safeParse(unreferenced);
    expect(unrefParsed.success).toBe(false);
    expect(customCodes(unrefParsed)).toContain('UNREFERENCED_HOISTED_CONSTANT');

    // 2. Point constantBindings at a non-constant input symbol.
    const wrongKind = structuredClone(base);
    wrongKind.invocations[1].constantBindings = [
      {
        localName: 'STEEL_E',
        symbolId: symId('root', 'area'),
        bindingLocation: span('child.cso.py', 2),
      },
    ];
    const wrongKindParsed = ExecutionPayloadSchema.safeParse(wrongKind);
    expect(wrongKindParsed.success).toBe(false);
    expect(customCodes(wrongKindParsed)).toContain('INVALID_CONSTANT_BINDING');

    // 3. Mismatched constant observation fails independent verification.
    const mismatched = structuredClone(base);
    mismatched.observations[0].value = 200000;
    const report = verifyExecution({ execution: mismatched });
    expect(report.ok).toBe(false);
  });

  test('supports two-phase batch row-delta verification with hoisted constants', () => {
    const base = makeHoistedConstantExecution();
    const verifier = prepareExecutionVerifier(base);
    expect(verifier.ok).toBe(true);
    if (!verifier.ok) return;
    expect(verifier.verifyBase().ok).toBe(true);

    const delta = {
      entry: { resolvedInputs: { area: 250 } },
      invocations: [
        { id: 'root', resolvedInputs: { area: 250 } },
        { id: 'root/run', resolvedInputs: { area: 250 } },
      ],
      observations: [
        { symbolId: symId('root', 'const_0_STEEL_E'), value: 210000 },
        { symbolId: symId('root', 'area'), value: 250 },
        { symbolId: symId('root/run', 'area'), value: 250 },
        { symbolId: symId('root/run', 'ea'), value: 52500000 },
        { symbolId: symId('root', 'stiffness'), value: 52500000 },
      ],
    };
    const rowReport = verifier.verifyRow(delta);
    expect(rowReport.ok, JSON.stringify(rowReport.diagnostics)).toBe(true);
  });
});
