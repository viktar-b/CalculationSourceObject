import { describe, expect, test } from 'vitest';
import { exactCaptureHash, sha256Bytes } from '../src/contracts/common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
  ExternalOutputReferenceCaseSchema,
  executionBindingFrom,
  externalReferenceBindingFrom,
  namespacedId,
  PreparedDocumentSchema,
  projectRunSteps,
  RunStepsSchema,
  scopedGlyph,
  sourceClosureHash,
  verifyExecution,
} from '../src/index.ts';
import externalFixture from './fixtures/external-execution.json';

const hash = 'a'.repeat(64);
const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 20 },
});

const symId = (inv: string, local: string) =>
  namespacedId('symbol', inv, local);

const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const pngBase64 = Buffer.from(pngBytes).toString('base64');
const pngSha256 = sha256Bytes(pngBytes);

function makeProtocol2MultiInvocationFixture() {
  const mod = 'calc.cso.py';
  const childMod = 'child.cso.py';
  const manifest = [
    { moduleId: mod, sha256: hash },
    { moduleId: childMod, sha256: 'b'.repeat(64) },
  ];
  const rootSecId = namespacedId('section', 'root', 'main');
  const childSecId = namespacedId('section', 'root/sub', 'sub');
  const textId = namespacedId('text', 'root', 'note');
  const figureId = namespacedId('figure', 'root', 'diagram');
  const xId = symId('root', 'x');
  const deadZeroId = symId('root', 'dead_zero');
  const factorId = symId('root/sub', 'factor');
  const unusedId = symId('root', 'unused');
  const childOutId = symId('root/sub', 'scaled');
  const branchOutId = symId('root', 'selected');
  const assetId = 'fig-diagram-1';

  const xSym = {
    id: xId,
    glyph: 'x',
    glyphPlaintext: 'x',
    description: 'Input x',
    unit: 'm',
    comment: 'Measured span',
    bounds: { gt: 0 },
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: 5,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          literal: {
            kind: 'number' as const,
            value: 5,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: { localId: 'x', invocationId: 'root', location: span(mod, 3) },
  };
  const deadZeroSym = {
    id: deadZeroId,
    glyph: 'z_{dead}',
    glyphPlaintext: 'z_dead',
    description: 'Zero divisor in dormant branch',
    unit: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: 0,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          literal: {
            kind: 'number' as const,
            value: 0,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: {
      localId: 'dead_zero',
      invocationId: 'root',
      location: span(mod, 4),
    },
  };
  const factorSym = {
    id: factorId,
    glyph: 'k',
    glyphPlaintext: 'k',
    description: 'Constant factor',
    unit: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: 2,
        numericKind: 'int' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          draft: '2',
          literal: {
            kind: 'number' as const,
            value: 2,
            numericKind: 'int' as const,
          },
        },
      ],
    },
    metadata: {
      localId: 'factor',
      invocationId: 'root/sub',
      location: span(childMod, 4),
    },
  };
  const unusedSym = {
    id: unusedId,
    glyph: 'u_{aux}',
    glyphPlaintext: 'u_aux',
    description: 'Auxiliary diagnostic not in output closure',
    unit: 'm',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: 6,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.add' },
          funcArgs: [{ key: 'n2' }, { key: 'n3' }],
        },
        {
          key: 'n2',
          mode: 'SYMBOL' as const,
          symbol: { id: xId },
          metadata: { parameterName: 'x', location: span(mod, 6) },
        },
        {
          key: 'n3',
          mode: 'LITERAL' as const,
          draft: '1.0',
          literal: {
            kind: 'number' as const,
            value: 1,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: {
      localId: 'unused',
      invocationId: 'root',
      location: span(mod, 6),
    },
  };
  const childOutSym = {
    id: childOutId,
    glyph: 'y_{sub}',
    glyphPlaintext: 'y_sub',
    description: 'Scaled length',
    unit: 'm',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: 10,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.multiply' },
          funcArgs: [{ key: 'n2' }, { key: 'n3' }],
        },
        {
          key: 'n2',
          mode: 'SYMBOL' as const,
          symbol: { id: xId },
          metadata: { parameterName: 'x', location: span(childMod, 5) },
        },
        { key: 'n3', mode: 'SYMBOL' as const, symbol: { id: factorId } },
      ],
    },
    metadata: {
      localId: 'scaled',
      invocationId: 'root/sub',
      location: span(childMod, 5),
    },
  };
  // Active branch is elseArm (childOutId + 3); inactive thenArm divides by deadZeroId!
  const branchOutSym = {
    id: branchOutId,
    glyph: 'y_{out}',
    glyphPlaintext: 'y_out',
    description: 'Selected output',
    unit: 'm',
    valueTree: {
      rootKey: 'c0',
      result: {
        kind: 'number' as const,
        value: 13,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'c0',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.cnd' },
          funcArgs: [{ key: 'cond' }, { key: 'thenArm' }, { key: 'elseArm' }],
        },
        {
          key: 'cond',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.lt' },
          funcArgs: [{ key: 'condX' }, { key: 'zeroLit' }],
        },
        {
          key: 'condX',
          mode: 'SYMBOL' as const,
          symbol: { id: xId },
          metadata: { parameterName: 'x', location: span(mod, 9) },
        },
        {
          key: 'zeroLit',
          mode: 'LITERAL' as const,
          draft: '0',
          literal: {
            kind: 'number' as const,
            value: 0,
            numericKind: 'int' as const,
          },
        },
        {
          key: 'thenArm',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.divide' },
          funcArgs: [{ key: 'oneLit' }, { key: 'deadRef' }],
        },
        {
          key: 'oneLit',
          mode: 'LITERAL' as const,
          draft: '1.0',
          literal: {
            kind: 'number' as const,
            value: 1,
            numericKind: 'float' as const,
          },
        },
        {
          key: 'deadRef',
          mode: 'SYMBOL' as const,
          symbol: { id: deadZeroId },
          metadata: { parameterName: 'dead_zero', location: span(mod, 9) },
        },
        {
          key: 'elseArm',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.add' },
          funcArgs: [{ key: 'childRef' }, { key: 'threeLit' }],
        },
        {
          key: 'childRef',
          mode: 'SYMBOL' as const,
          symbol: { id: childOutId },
          metadata: {
            outputInvocationId: 'root/sub',
            outputName: 'scaled',
            location: span(mod, 9),
          },
        },
        {
          key: 'threeLit',
          mode: 'LITERAL' as const,
          draft: '3.0',
          literal: {
            kind: 'number' as const,
            value: 3,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: {
      localId: 'selected',
      invocationId: 'root',
      location: span(mod, 9),
    },
  };

  const execution = ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Multi-invocation branch example',
      source: { id: 'calc', metadata: { keyOutputs: ['selected'] } },
      rootSectionIds: [rootSecId],
      sections: [
        {
          id: rootSecId,
          title: 'Main',
          metadata: {
            localId: 'main',
            invocationId: 'root',
            location: span(mod, 1),
          },
          items: [
            {
              kind: 'text',
              id: textId,
              text: { content: 'Assume linear elastic.' },
              metadata: {
                localId: 'note',
                invocationId: 'root',
                location: span(mod, 2),
              },
            },
            {
              kind: 'figure',
              id: figureId,
              figure: {
                assetId,
                caption: 'Cross section',
                alt: 'Cross section diagram',
                width: 120,
              },
              metadata: {
                localId: 'diagram',
                invocationId: 'root',
                location: span(mod, 2),
              },
            },
            { kind: 'symbol', symbol: xSym },
            { kind: 'symbol', symbol: deadZeroSym },
            { kind: 'symbol', symbol: unusedSym },
            { kind: 'section', id: childSecId },
            { kind: 'symbol', symbol: branchOutSym },
            { kind: 'symbolRef', id: branchOutId },
          ],
        },
        {
          id: childSecId,
          title: 'Subroutine',
          metadata: {
            localId: 'sub',
            invocationId: 'root/sub',
            location: span(childMod, 1),
          },
          items: [
            { kind: 'symbol', symbol: factorSym },
            { kind: 'symbol', symbol: childOutSym },
          ],
        },
      ],
    },
    authoring: {
      version: '2',
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'x',
          symbolId: xId,
          numericType: 'float',
          unit: 'm',
          bounds: { gt: 0 },
          location: span(mod, 3),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root',
          parameterName: 'dead_zero',
          symbolId: deadZeroId,
          numericType: 'float',
          unit: '',
          location: span(mod, 4),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root/sub',
          parameterName: 'x',
          symbolId: xId,
          numericType: 'float',
          unit: 'm',
          bounds: { ge: 1, le: 100 },
          location: span(childMod, 2),
          origin: {
            kind: 'parameter',
            invocationId: 'root',
            parameterName: 'x',
          },
        },
      ],
      uses: [
        {
          invocationId: 'root',
          parameterName: 'x',
          address: { symbolId: unusedId, nodeKey: 'n2' },
          location: span(mod, 6),
        },
        {
          invocationId: 'root',
          parameterName: 'x',
          address: { symbolId: branchOutId, nodeKey: 'condX' },
          location: span(mod, 9),
        },
        {
          invocationId: 'root',
          parameterName: 'dead_zero',
          address: { symbolId: branchOutId, nodeKey: 'deadRef' },
          location: span(mod, 9),
        },
        {
          invocationId: 'root/sub',
          parameterName: 'x',
          address: { symbolId: childOutId, nodeKey: 'n2' },
          location: span(childMod, 5),
        },
      ],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'selected',
          symbolId: branchOutId,
          source: { kind: 'symbol', symbolId: branchOutId },
          location: span(mod, 10),
        },
        {
          invocationId: 'root/sub',
          name: 'scaled',
          symbolId: childOutId,
          source: { kind: 'symbol', symbolId: childOutId },
          location: span(childMod, 6),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'selected',
          symbolId: branchOutId,
          source: { kind: 'symbol', symbolId: branchOutId },
          location: span(mod, 10),
          value: 13,
          numericKind: 'float',
        },
        {
          invocationId: 'root/sub',
          name: 'scaled',
          symbolId: childOutId,
          source: { kind: 'symbol', symbolId: childOutId },
          location: span(childMod, 6),
          value: 10,
          numericKind: 'float',
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'calculate',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { x: 5, dead_zero: 0 },
      resolvedInputKinds: { x: 'float', dead_zero: 'float' },
    },
    sourceManifest: manifest,
    sourceClosureHash: sourceClosureHash(manifest),
    invocations: [
      {
        id: 'root',
        moduleId: mod,
        function: 'calculate',
        resolvedInputs: { x: 5, dead_zero: 0 },
        resolvedInputKinds: { x: 'float', dead_zero: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(mod, 3),
            value: 5,
            numericKind: 'float',
          },
          {
            kind: 'parsedDefault',
            parameterName: 'dead_zero',
            parameterLocation: span(mod, 4),
            defaultLocation: span(mod, 4),
            value: 0,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: xId,
            localId: 'x',
            variableName: 'x',
            definitionLocation: span(mod, 3),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'x' },
          },
          {
            symbolId: deadZeroId,
            localId: 'dead_zero',
            variableName: 'dead_zero',
            definitionLocation: span(mod, 4),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'dead_zero' },
          },
          {
            symbolId: unusedId,
            localId: 'unused',
            variableName: 'unused',
            definitionLocation: span(mod, 6),
            kind: 'formula',
            address: { symbolId: unusedId, nodeKey: 'n1' },
          },
          {
            symbolId: branchOutId,
            localId: 'selected',
            variableName: 'selected',
            definitionLocation: span(mod, 9),
            kind: 'formula',
            address: { symbolId: branchOutId, nodeKey: 'c0' },
          },
        ],
      },
      {
        id: 'root/sub',
        moduleId: childMod,
        function: 'sub',
        parentInvocationId: 'root',
        callBindingName: 'sub',
        callSite: span(mod, 7),
        resolvedInputs: { x: 5 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [
          {
            kind: 'callerSymbol',
            parameterName: 'x',
            parameterLocation: span(childMod, 2),
            callerLocation: span(mod, 7),
            source: { symbolId: xId, nodeKey: 'n1' },
          },
        ],
        symbols: [
          {
            symbolId: factorId,
            localId: 'factor',
            variableName: 'factor',
            definitionLocation: span(childMod, 4),
            kind: 'constant',
            literal: {
              value: 2,
              numericKind: 'int',
              location: span(childMod, 4),
            },
          },
          {
            symbolId: childOutId,
            localId: 'scaled',
            variableName: 'scaled',
            definitionLocation: span(childMod, 5),
            kind: 'formula',
            address: { symbolId: childOutId, nodeKey: 'n1' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: xId,
        invocationId: 'root',
        kind: 'input',
        value: 5,
        numericKind: 'float',
        definitionLocation: span(mod, 3),
      },
      {
        symbolId: deadZeroId,
        invocationId: 'root',
        kind: 'input',
        value: 0,
        numericKind: 'float',
        definitionLocation: span(mod, 4),
      },
      {
        symbolId: factorId,
        invocationId: 'root/sub',
        kind: 'constant',
        value: 2,
        numericKind: 'int',
        definitionLocation: span(childMod, 4),
      },
      {
        symbolId: unusedId,
        invocationId: 'root',
        kind: 'formula',
        value: 6,
        numericKind: 'float',
        definitionLocation: span(mod, 6),
      },
      {
        symbolId: childOutId,
        invocationId: 'root/sub',
        kind: 'formula',
        value: 10,
        numericKind: 'float',
        definitionLocation: span(childMod, 5),
      },
      {
        symbolId: branchOutId,
        invocationId: 'root',
        kind: 'formula',
        value: 13,
        numericKind: 'float',
        definitionLocation: span(mod, 9),
      },
    ],
    assets: [
      {
        id: assetId,
        moduleId: mod,
        path: 'diagram.png',
        mediaType: 'image/png',
        sha256: pngSha256,
      },
    ],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });

  const document = PreparedDocumentSchema.parse({
    documentVersion: '2',
    context: [],
    source: {
      kind: 'execution',
      entryModuleId: mod,
      entrySourceHash: hash,
      sourceClosureHash: execution.sourceClosureHash,
      function: 'calculate',
      resolvedInputs: { x: 5, dead_zero: 0 },
      resolvedInputKinds: { x: 'float', dead_zero: 'float' },
    },
    title: 'Multi-invocation branch example',
    rootSectionIds: [rootSecId],
    sections: [
      {
        id: rootSecId,
        title: 'Main',
        sourcePlacementId: JSON.stringify([rootSecId, 'heading']),
        context: [],
        localId: 'main',
        invocationId: 'root',
        location: span(mod, 1),
        items: [
          {
            kind: 'text',
            id: textId,
            text: { content: 'Assume linear elastic.' },
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 0]),
            localId: 'note',
            invocationId: 'root',
            location: span(mod, 2),
          },
          {
            kind: 'figure',
            id: figureId,
            figure: {
              assetId,
              caption: 'Cross section',
              alt: 'Cross section diagram',
              width: 120,
            },
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 1]),
            localId: 'diagram',
            invocationId: 'root',
            location: span(mod, 2),
          },
          {
            kind: 'symbol',
            symbol: xSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 2]),
            localId: 'x',
            invocationId: 'root',
            location: span(mod, 3),
          },
          {
            kind: 'symbol',
            symbol: deadZeroSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 3]),
            localId: 'dead_zero',
            invocationId: 'root',
            location: span(mod, 4),
          },
          {
            kind: 'symbol',
            symbol: unusedSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 4]),
            localId: 'unused',
            invocationId: 'root',
            location: span(mod, 6),
          },
          {
            kind: 'section',
            id: childSecId,
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 5]),
            localId: 'sub',
            invocationId: 'root/sub',
            location: span(mod, 7),
          },
          {
            kind: 'symbol',
            symbol: branchOutSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 6]),
            localId: 'selected',
            invocationId: 'root',
            location: span(mod, 9),
          },
          {
            kind: 'symbolRef',
            id: branchOutId,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([rootSecId, 7]),
            localId: 'selected',
            invocationId: 'root',
            location: span(mod, 10),
          },
        ],
      },
      {
        id: childSecId,
        title: 'Subroutine',
        sourcePlacementId: JSON.stringify([childSecId, 'heading']),
        context: [],
        localId: 'sub',
        invocationId: 'root/sub',
        location: span(childMod, 1),
        inheritedBounds: [
          {
            parameterName: 'x',
            symbolId: xId,
            glyph: 'x',
            unit: 'm',
            bounds: { ge: 1, le: 100 },
            value: 5,
          },
        ],
        items: [
          {
            kind: 'symbol',
            symbol: factorSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([childSecId, 0]),
            localId: 'factor',
            invocationId: 'root/sub',
            location: span(childMod, 4),
          },
          {
            kind: 'symbol',
            symbol: childOutSym,
            operands: [],
            context: [],
            sourcePlacementId: JSON.stringify([childSecId, 1]),
            localId: 'scaled',
            invocationId: 'root/sub',
            location: span(childMod, 5),
          },
        ],
      },
    ],
    detachedSymbols: [],
    outputSymbolIds: [branchOutId],
    keyOutputSymbolIds: [branchOutId],
    assets: [
      {
        asset: {
          id: assetId,
          moduleId: mod,
          path: 'diagram.png',
          mediaType: 'image/png',
          sha256: pngSha256,
        },
        dataUrl: `data:image/png;base64,${pngBase64}`,
      },
    ],
    historicalReviews: [],
  });

  return {
    execution,
    document,
    ids: {
      rootSecId,
      childSecId,
      textId,
      figureId,
      xId,
      deadZeroId,
      factorId,
      unusedId,
      childOutId,
      branchOutId,
      assetId,
    },
  };
}

describe('projectRunSteps', () => {
  test('projects protocol 2 multi-invocation documents in order with active-branch substitution, output closure, and stripped base64 figures', () => {
    const { execution, document, ids } = makeProtocol2MultiInvocationFixture();
    const verification = verifyExecution({ execution });
    expect(verification.ok, JSON.stringify(verification.diagnostics)).toBe(
      true,
    );

    const steps = projectRunSteps(document, execution, {
      runId: 'run-1234',
      checks: verification.checks,
      verification,
    });
    expect(RunStepsSchema.parse(steps)).toEqual(steps);

    expect(steps.runId).toBe('run-1234');
    expect(steps.title).toBe('Multi-invocation branch example');
    expect(steps.sourceClosureHash).toBe(execution.sourceClosureHash);
    expect(steps.checks?.sourceToDocumentConsistency.status).toBe('passed');

    expect(steps.inputs).toEqual([
      {
        name: 'x',
        symbolId: ids.xId,
        glyph: 'x',
        description: 'Input x',
        unit: 'm',
        value: 5,
        numericKind: 'float',
        numericType: 'float',
        source: 'entrySupplied',
        bounds: { gt: 0 },
      },
      {
        name: 'dead_zero',
        symbolId: ids.deadZeroId,
        glyph: 'z_{dead}',
        description: 'Zero divisor in dormant branch',
        unit: '',
        value: 0,
        numericKind: 'float',
        numericType: 'float',
        source: 'parsedDefault',
      },
    ]);

    expect(steps.outputs).toEqual([
      {
        name: 'selected',
        symbolId: ids.branchOutId,
        glyph: 'y_{out}',
        description: 'Selected output',
        unit: 'm',
        value: 13,
        numericKind: 'float',
        isKeyOutput: true,
      },
    ]);

    // No base64 dataUrl anywhere in the projected trace
    expect(JSON.stringify(steps)).not.toContain(pngBase64);
    expect(JSON.stringify(steps)).not.toContain('data:image/png');

    expect(steps.sections).toHaveLength(2);
    const [mainSection, childSection] = steps.sections;
    expect(mainSection.items.map((item) => item.kind)).toEqual([
      'text',
      'figure',
      'symbol',
      'symbol',
      'symbol',
      'section',
      'symbol',
      'symbolRef',
    ]);

    // Text and figure metadata preserved without dataUrl
    expect(mainSection.items[0]).toMatchObject({
      kind: 'text',
      id: ids.textId,
      content: 'Assume linear elastic.',
    });
    expect(mainSection.items[1]).toEqual({
      kind: 'figure',
      id: ids.figureId,
      localId: 'diagram',
      invocationId: 'root',
      assetId: ids.assetId,
      caption: 'Cross section',
      alt: 'Cross section diagram',
      width: 120,
      asset: {
        moduleId: 'calc.cso.py',
        path: 'diagram.png',
        mediaType: 'image/png',
        sha256: pngSha256,
      },
    });

    // Active-branch substitution & output closure
    const bySymbolId = new Map(
      steps.sections.flatMap((section) =>
        section.items.flatMap((item) =>
          item.kind === 'symbol' ? [[item.symbolId, item] as const] : [],
        ),
      ),
    );
    expect(bySymbolId.get(ids.xId)).toMatchObject({
      symbolKind: 'input',
      formula: null,
      substituted: null,
      dependsOn: [],
      value: 5,
      numericKind: 'float',
      inOutputClosure: true,
      comment: 'Measured span',
    });
    expect(bySymbolId.get(ids.deadZeroId)).toMatchObject({
      symbolKind: 'input',
      inOutputClosure: false,
    });
    expect(bySymbolId.get(ids.factorId)).toMatchObject({
      symbolKind: 'constant',
      formula: null,
      substituted: null,
      value: 2,
      numericKind: 'int',
      inOutputClosure: true,
    });
    expect(bySymbolId.get(ids.unusedId)).toMatchObject({
      symbolKind: 'formula',
      formula: 'x + 1.0',
      substituted: '5 + 1',
      dependsOn: [ids.xId],
      value: 6,
      inOutputClosure: false,
    });
    expect(bySymbolId.get(ids.branchOutId)).toMatchObject({
      symbolKind: 'formula',
      formula: '1.0 / z_{dead} if x < 0 else y_{sub} + 3.0',
      substituted: '10 + 3',
      dependsOn: [ids.xId, ids.childOutId],
      value: 13,
      numericKind: 'float',
      outputName: 'selected',
      inOutputClosure: true,
    });

    // Nested section ref & child section inheritedBounds
    expect(mainSection.items[5]).toEqual({
      kind: 'section',
      sectionId: ids.childSecId,
      title: 'Subroutine',
      localId: 'sub',
      invocationId: 'root/sub',
    });
    expect(mainSection.items[7]).toMatchObject({
      kind: 'symbolRef',
      symbolId: ids.branchOutId,
      glyph: 'y_{out}',
      value: 13,
      outputName: 'selected',
      inOutputClosure: true,
    });
    expect(childSection.inheritedBounds).toEqual([
      {
        parameterName: 'x',
        symbolId: ids.xId,
        glyph: 'x',
        unit: 'm',
        bounds: { ge: 1, le: 100 },
        value: 5,
      },
    ]);
    expect(bySymbolId.get(ids.childOutId)).toMatchObject({
      formula: 'x * k',
      substituted: '5 * 2',
      dependsOn: [ids.xId, ids.factorId],
      inOutputClosure: true,
    });
  });

  test('projects protocol 4 externalCall boundaries with ADR-0011 adapter identity, warnings, and reference coverage status', () => {
    const execution: ExecutionPayload = ExecutionPayloadSchema.parse(
      structuredClone(externalFixture),
    );
    const call = execution.externalCalls?.[0];
    if (!call) throw new Error('Missing external call');
    call.warnings = ['Synthetic convergence warning'];

    const refCase = ExternalOutputReferenceCaseSchema.parse({
      kind: 'externalOutputs',
      id: 'analytic-area',
      revision: '1',
      basis: {
        method: 'Analytic',
        derivation: '3 * 3 = 9',
        sourceDescription: 'Independent check',
      },
      binding: externalReferenceBindingFrom(execution),
      expected: [
        { externalCallId: call.id, outputName: 'area', value: 9, unit: 'm^2' },
      ],
    });
    const verification = verifyExecution({
      execution,
      referenceCases: [refCase],
    });
    expect(verification.ok, JSON.stringify(verification.diagnostics)).toBe(
      true,
    );

    const rootSec = execution.cso.sections[0];
    const lengthSym = rootSec.items[0];
    const doubledSym = rootSec.items[2];
    const extSec = execution.cso.sections[1];
    if (lengthSym.kind !== 'symbol' || doubledSym.kind !== 'symbol') {
      throw new Error('Unexpected fixture structure');
    }
    const detachedSymbols = extSec.items.flatMap((item) =>
      item.kind === 'symbol' ? [item.symbol] : [],
    );

    const executionBinding = verification.executionBinding;
    if (!executionBinding) throw new Error('Missing execution binding');
    const document = PreparedDocumentSchema.parse({
      documentVersion: '4',
      verification,
      context: [],
      source: {
        kind: 'execution',
        ...executionBinding,
      },
      title: execution.cso.title,
      rootSectionIds: execution.cso.rootSectionIds,
      sections: [
        {
          id: rootSec.id,
          title: rootSec.title,
          sourcePlacementId: JSON.stringify([rootSec.id, 'heading']),
          context: [],
          localId: 'wsseb67afb90b',
          invocationId: 'root',
          location: rootSec.metadata?.location as ReturnType<typeof span>,
          items: [
            {
              kind: 'symbol',
              symbol: lengthSym.symbol,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([rootSec.id, 0]),
              localId: 'length',
              invocationId: 'root',
              location: lengthSym.symbol.metadata?.location as ReturnType<
                typeof span
              >,
            },
            {
              kind: 'externalCall',
              id: JSON.stringify(['externalCall', 'root', 'first']),
              title: 'first',
              call,
              qualifications: [
                {
                  symbolId: call.outputs[0].symbolId,
                  state: 'not-applicable',
                  reasons: ['Limit state outside calibrated range'],
                },
              ],
              context: [],
              sourcePlacementId: JSON.stringify([rootSec.id, 1]),
              localId: 'first',
              invocationId: 'root',
              location: call.callSite,
            },
            {
              kind: 'symbol',
              symbol: doubledSym.symbol,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([rootSec.id, 2]),
              localId: 'doubled',
              invocationId: 'root',
              location: doubledSym.symbol.metadata?.location as ReturnType<
                typeof span
              >,
            },
          ],
        },
      ],
      detachedSymbols,
      outputSymbolIds: [doubledSym.symbol.id],
      assets: [],
      historicalReviews: [],
    });

    const steps = projectRunSteps(document, execution, {
      verification,
    });
    expect(RunStepsSchema.parse(steps)).toEqual(steps);
    expect(steps.runId).toBe(execution.runId);

    const items = steps.sections[0].items;
    expect(items.map((item) => item.kind)).toEqual([
      'symbol',
      'externalCall',
      'symbol',
    ]);
    // Length input is traced through externalCall -> area -> doubled output!
    expect(items[0]).toMatchObject({
      kind: 'symbol',
      symbolId: lengthSym.symbol.id,
      inOutputClosure: true,
    });
    expect(items[1]).toEqual({
      kind: 'externalCall',
      id: JSON.stringify(['externalCall', 'root', 'first']),
      callId: 'root/first',
      title: 'first',
      invocationId: 'root',
      callBindingName: 'first',
      description: 'Square the supplied length.',
      declaration: {
        moduleId: 'methods.py',
        name: 'square',
        fingerprint: call.declaration.fingerprint,
      },
      adapter: {
        moduleId: 'adapter.py',
        function: 'square',
        sha256: call.adapter.sha256,
      },
      inputs: [
        {
          name: 'length',
          symbolId: lengthSym.symbol.id,
          glyph: 'L',
          description: 'Length',
          unit: 'm',
          value: 3,
          numericKind: 'float',
          numericType: 'float',
        },
      ],
      outputs: [
        {
          name: 'area',
          symbolId: call.outputs[0].symbolId,
          glyph: 'A',
          description: 'Area',
          unit: 'm^2',
          value: 9,
          numericKind: 'float',
          numericType: 'float',
          inOutputClosure: true,
          referenceStatus: 'checked',
          applicability: {
            state: 'not-applicable',
            reasons: ['Limit state outside calibrated range'],
          },
        },
        {
          name: 'count',
          symbolId: call.outputs[1].symbolId,
          glyph: 'n',
          description: 'Calls',
          unit: '',
          value: 1,
          numericKind: 'int',
          numericType: 'int',
          inOutputClosure: false,
          referenceStatus: 'uncovered',
        },
      ],
      warnings: ['Synthetic convergence warning'],
      verification: {
        algorithmVerification: 'excluded',
        resultConsistency: 'passed',
        referenceCoverage: 'partial',
      },
      qualifications: [
        {
          symbolId: call.outputs[0].symbolId,
          state: 'not-applicable',
          reasons: ['Limit state outside calibrated range'],
        },
      ],
    });
    expect(items[2]).toMatchObject({
      kind: 'symbol',
      symbolId: doubledSym.symbol.id,
      formula: 'A * 2.0',
      substituted: '9 * 2',
      dependsOn: [call.outputs[0].symbolId],
      value: 18,
      outputName: 'doubled',
      inOutputClosure: true,
    });
  });

  test('projects protocol 3/5 method, table, outcomeRows, branchNotes, engineeringChecks, and applicability without omitting disclosures', () => {
    const mod = 'comp.cso.py';
    const manifest = [{ moduleId: mod, sha256: hash }];
    const rootSecId = namespacedId('section', 'root', 'main');
    const caseSecId = namespacedId('section', 'root/a', 'case');
    const methodId = namespacedId('method', 'root', 'm');
    const tableId = namespacedId('table', 'root', 't');
    const valId = symId('root/a', 'val');
    const outId = symId('root/a', 'out');
    const okId = symId('root', 'ok');
    const functionIdentity = {
      moduleId: mod,
      function: 'case_fn',
      sourceHash: hash,
      revision: hash,
    };

    const execution = ExecutionPayloadSchema.parse({
      cso: {
        schemaVersion: '1.1.0',
        title: 'Comparison method & table',
        source: { id: 'comp', metadata: {} },
        rootSectionIds: [rootSecId],
        sections: [
          {
            id: rootSecId,
            title: 'Summary',
            metadata: {
              localId: 'main',
              invocationId: 'root',
              location: span(mod, 1),
            },
            items: [
              { kind: 'method', id: methodId },
              { kind: 'section', id: caseSecId },
              { kind: 'table', id: tableId },
              {
                kind: 'symbol',
                symbol: {
                  id: okId,
                  glyph: 'k_{ok}',
                  unit: '',
                  description: 'Summary value',
                  valueTree: {
                    rootKey: 'k0',
                    result: { kind: 'number', value: 10, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'k0',
                        mode: 'SYMBOL',
                        symbol: { id: outId },
                        metadata: {
                          outputInvocationId: 'root/a',
                          outputName: 'out',
                          location: span(mod, 19),
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          {
            id: caseSecId,
            title: 'Case A',
            metadata: {
              localId: 'case',
              invocationId: 'root/a',
              location: span(mod, 10),
            },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: valId,
                  glyph: scopedGlyph('v_{in}', 'a'),
                  unit: 'mm',
                  description: 'Input value',
                  valueTree: {
                    rootKey: 'v0',
                    result: { kind: 'number', value: 5, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'v0',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 5,
                          numericKind: 'float',
                        },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: outId,
                  glyph: scopedGlyph('v_{out}', 'a'),
                  unit: 'mm',
                  description: 'Doubled value',
                  valueTree: {
                    rootKey: 'o0',
                    result: { kind: 'number', value: 10, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'o0',
                        mode: 'FUNCTION',
                        funcSpec: { id: 'fg.multiply' },
                        funcArgs: [{ key: 'o1' }, { key: 'o2' }],
                      },
                      {
                        key: 'o1',
                        mode: 'SYMBOL',
                        symbol: { id: valId },
                        metadata: {
                          parameterName: 'val',
                          location: span(mod, 11),
                        },
                      },
                      {
                        key: 'o2',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 2,
                          numericKind: 'int',
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      authoring: {
        version: '2',
        parameters: [
          {
            invocationId: 'root/a',
            parameterName: 'val',
            symbolId: valId,
            numericType: 'float',
            unit: 'mm',
            location: span(mod, 10),
            origin: { kind: 'local' },
          },
        ],
        uses: [
          {
            invocationId: 'root/a',
            parameterName: 'val',
            address: { symbolId: outId, nodeKey: 'o1' },
            location: span(mod, 11),
          },
        ],
        outputDeclarations: [
          {
            invocationId: 'root',
            name: 'ok',
            symbolId: okId,
            source: { kind: 'symbol', symbolId: okId },
            location: span(mod, 20),
          },
          {
            invocationId: 'root/a',
            name: 'out',
            symbolId: outId,
            source: { kind: 'symbol', symbolId: outId },
            location: span(mod, 12),
          },
        ],
        outputs: [
          {
            invocationId: 'root',
            name: 'ok',
            symbolId: okId,
            source: { kind: 'symbol', symbolId: okId },
            location: span(mod, 20),
            value: 10,
            numericKind: 'float',
          },
          {
            invocationId: 'root/a',
            name: 'out',
            symbolId: outId,
            source: { kind: 'symbol', symbolId: outId },
            location: span(mod, 12),
            value: 10,
            numericKind: 'float',
          },
        ],
      },
      entry: {
        moduleId: mod,
        function: 'main',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: {},
        resolvedInputKinds: {},
      },
      sourceManifest: manifest,
      sourceClosureHash: sourceClosureHash(manifest),
      invocations: [
        {
          id: 'root',
          moduleId: mod,
          function: 'main',
          resolvedInputs: {},
          resolvedInputKinds: {},
          inputBindings: [],
          symbols: [
            {
              symbolId: okId,
              localId: 'ok',
              variableName: 'ok',
              definitionLocation: span(mod, 19),
              kind: 'formula',
              address: { symbolId: okId, nodeKey: 'k0' },
            },
          ],
        },
        {
          id: 'root/a',
          moduleId: mod,
          function: 'case_fn',
          parentInvocationId: 'root',
          callBindingName: 'a',
          callSite: span(mod, 15),
          resolvedInputs: { val: 5 },
          resolvedInputKinds: { val: 'float' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'val',
              parameterLocation: span(mod, 10),
              callerLocation: span(mod, 15),
              value: 5,
              numericKind: 'float',
            },
          ],
          symbols: [
            {
              symbolId: valId,
              localId: 'val',
              variableName: 'val',
              definitionLocation: span(mod, 10),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'val' },
            },
            {
              symbolId: outId,
              localId: 'out',
              variableName: 'out',
              definitionLocation: span(mod, 11),
              kind: 'formula',
              address: { symbolId: outId, nodeKey: 'o0' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: valId,
          invocationId: 'root/a',
          kind: 'input',
          value: 5,
          numericKind: 'float',
          definitionLocation: span(mod, 10),
        },
        {
          symbolId: outId,
          invocationId: 'root/a',
          kind: 'formula',
          value: 10,
          numericKind: 'float',
          definitionLocation: span(mod, 11),
        },
        {
          symbolId: okId,
          invocationId: 'root',
          kind: 'formula',
          value: 10,
          numericKind: 'float',
          definitionLocation: span(mod, 19),
        },
      ],
      methods: [
        {
          id: methodId,
          localId: 'm',
          invocationId: 'root',
          title: 'Case method',
          moduleId: mod,
          function: 'case_fn',
          sourceHash: hash,
          interfaceFingerprint: exactCaptureHash({
            parameters: ['val'],
            outputs: ['out'],
          }),
          revision: hash,
          parameterNames: ['val'],
          outputNames: ['out'],
          quantities: [
            {
              variableName: 'val',
              localId: 'val',
              kind: 'input',
              role: 'input',
              selectionName: 'val',
              glyph: 'v_{in}',
              description: 'Input value',
              unit: 'mm',
              formulaText: 'v_{in}',
              nodes: [
                {
                  key: 'v0',
                  location: span(mod, 10),
                  mode: 'GIVEN_PARAMETER',
                  parameter: 'val',
                },
              ],
            },
            {
              variableName: 'out',
              localId: 'out',
              kind: 'formula',
              role: 'output',
              selectionName: 'out',
              glyph: 'v_{out}',
              description: 'Doubled value',
              unit: 'mm',
              formulaText: '2 * v_{in}',
              nodes: [
                {
                  key: 'o0',
                  location: span(mod, 11),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.multiply' },
                  funcArgs: [{ key: 'o1' }, { key: 'o2' }],
                },
                {
                  key: 'o1',
                  location: span(mod, 11),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'val' },
                },
                {
                  key: 'o2',
                  location: span(mod, 11),
                  mode: 'LITERAL',
                  draft: '2',
                  literal: { kind: 'number', value: 2, numericKind: 'int' },
                },
              ],
            },
          ],
          content: [
            { kind: 'quantity', variableName: 'val' },
            { kind: 'quantity', variableName: 'out' },
            { kind: 'text', localId: 'm-txt', content: 'Linear doubling' },
          ],
          helpers: [],
          location: span(mod, 14),
        },
      ],
      tables: [
        {
          id: tableId,
          localId: 't',
          invocationId: 'root',
          title: 'Case comparison',
          methodId,
          casesAxis: 'columns',
          inputs: ['val'],
          outputs: ['out'],
          cases: [
            { heading: 'Case A', invocationId: 'root/a', sectionId: caseSecId },
          ],
          cells: [
            {
              caseInvocationId: 'root/a',
              heading: 'Case A',
              quantity: 'val',
              role: 'input',
              symbolId: valId,
              unit: 'mm',
            },
            {
              caseInvocationId: 'root/a',
              heading: 'Case A',
              quantity: 'out',
              role: 'output',
              symbolId: outId,
              unit: 'mm',
            },
          ],
          location: span(mod, 15),
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.14.0',
      },
    });

    const methodValSym = {
      id: JSON.stringify([methodId, 'val']),
      glyph: 'v_{in}',
      unit: 'mm',
      valueTree: {
        rootKey: 'n1',
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            literal: { kind: 'number' as const, value: 5 },
          },
        ],
      },
    };
    const methodQtySym = {
      id: JSON.stringify([methodId, 'out']),
      glyph: 'v_{out}',
      unit: 'mm',
      valueTree: {
        rootKey: 'n1',
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            literal: { kind: 'number' as const, value: 10 },
          },
        ],
      },
    };
    const methodCondSym = {
      id: JSON.stringify([methodId, 'cond']),
      glyph: 'c_{cond}',
      unit: '',
      valueTree: {
        rootKey: 'n1',
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            literal: { kind: 'number' as const, value: 1 },
          },
        ],
      },
    };

    const document = PreparedDocumentSchema.parse({
      documentVersion: '6',
      context: [],
      source: {
        kind: 'execution',
        entryModuleId: mod,
        entrySourceHash: hash,
        sourceClosureHash: execution.sourceClosureHash,
        function: 'main',
        resolvedInputs: {},
        resolvedInputKinds: {},
      },
      title: 'Comparison method & table',
      rootSectionIds: [rootSecId],
      sections: [
        {
          id: rootSecId,
          title: 'Summary',
          sourcePlacementId: JSON.stringify([rootSecId, 'heading']),
          context: [],
          localId: 'main',
          invocationId: 'root',
          location: span(mod, 1),
          engineeringChecks: [
            {
              id: 'chk-1',
              explanation: 'Utilization below unity',
              predicateText: 'v_{out} <= 12',
              value: true,
              reasons: ['Section class limit exceeded'],
            },
          ],
          items: [
            {
              kind: 'method',
              id: methodId,
              title: 'Case method',
              functionIdentity,
              quantities: [
                {
                  selectionName: 'val',
                  role: 'input',
                  glyph: 'v_{in}',
                  description: 'Input value',
                  unit: 'mm',
                  formulaText: 'v_{in}',
                  symbolId: JSON.stringify([methodId, 'val']),
                },
                {
                  selectionName: 'out',
                  role: 'output',
                  glyph: 'v_{out}',
                  description: 'Doubled value',
                  unit: 'mm',
                  formulaText: '2 * v_{in}',
                  symbolId: methodQtySym.id,
                },
              ],
              content: [
                {
                  kind: 'quantity',
                  selectionName: 'out',
                  role: 'output',
                  glyph: 'v_{out}',
                  description: 'Doubled value',
                  unit: 'mm',
                  formulaText: '2 * v_{in}',
                  symbolId: methodQtySym.id,
                },
                { kind: 'text', localId: 'm-txt', content: 'Linear doubling' },
              ],
              helpers: [],
              symbols: [methodValSym, methodQtySym, methodCondSym],
              context: [],
              sourcePlacementId: JSON.stringify([rootSecId, 0]),
              localId: 'm',
              invocationId: 'root',
              location: span(mod, 14),
            },
            {
              kind: 'table',
              id: tableId,
              title: 'Case comparison',
              methodId,
              functionIdentity,
              casesAxis: 'columns',
              cases: [{ heading: 'Case A', invocationId: 'root/a' }],
              groups: [
                {
                  role: 'input',
                  label: 'Inputs',
                  rows: [
                    {
                      quantity: 'val',
                      role: 'input',
                      glyph: 'v_{in}',
                      description: 'Input value',
                      unit: 'mm',
                      cells: [
                        {
                          heading: 'Case A',
                          invocationId: 'root/a',
                          symbolId: valId,
                          value: 5,
                          numericKind: 'float',
                        },
                      ],
                    },
                  ],
                },
                {
                  role: 'output',
                  label: 'Outputs',
                  rows: [
                    {
                      quantity: 'out',
                      role: 'output',
                      glyph: 'v_{out}',
                      description: 'Doubled value',
                      unit: 'mm',
                      cells: [
                        {
                          heading: 'Case A',
                          invocationId: 'root/a',
                          symbolId: outId,
                          value: 10,
                          numericKind: 'float',
                          applicability: {
                            state: 'not-applicable',
                            reasons: ['Section class limit exceeded'],
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
              outcomeRows: [
                {
                  kind: 'check',
                  id: JSON.stringify([methodId, 'check', 'chk-1']),
                  localId: 'chk-1',
                  label: 'Utilization below unity',
                  predicateText: 'v_{out} <= 12',
                  predicateSymbolId: methodCondSym.id,
                  cells: [
                    {
                      heading: 'Case A',
                      results: [
                        {
                          invocationId: 'root/a',
                          value: true,
                          reasons: ['Section class limit exceeded'],
                        },
                      ],
                    },
                  ],
                },
              ],
              branchNotes: [
                {
                  heading: 'Case A',
                  invocationId: 'root/a',
                  symbolId: outId,
                  nodeKey: 'o0',
                  label: '2 * v_{in}',
                  conditionHolds: true,
                  quantitySymbolId: methodQtySym.id,
                  branchSymbolId: methodQtySym.id,
                  conditionSymbolId: methodCondSym.id,
                },
              ],
              symbols: [methodQtySym, methodCondSym],
              engineeringChecks: [
                {
                  id: 'chk-1',
                  explanation: 'Utilization below unity',
                  predicateText: 'v_{out} <= 12',
                  results: [
                    {
                      heading: 'Case A',
                      invocationId: 'root/a',
                      value: true,
                      reasons: ['Section class limit exceeded'],
                    },
                  ],
                },
              ],
              applicabilityNotes: [
                {
                  id: 'app-1',
                  explanation: 'Section class limit exceeded',
                  predicateText: 'v_{in} <= 4',
                  results: [
                    {
                      heading: 'Case A',
                      invocationId: 'root/a',
                      value: false,
                      reasons: ['Section class limit exceeded'],
                    },
                  ],
                },
              ],
              replacedSections: [caseSecId],
              context: [],
              sourcePlacementId: JSON.stringify([rootSecId, 1]),
              localId: 't',
              invocationId: 'root',
              location: span(mod, 15),
            },
            {
              kind: 'symbol',
              symbol: {
                id: okId,
                glyph: 'k_{ok}',
                unit: '',
                description: 'Summary value',
                valueTree: {
                  rootKey: 'k0',
                  result: { kind: 'number', value: 10, numericKind: 'float' },
                  nodes: [
                    {
                      key: 'k0',
                      mode: 'SYMBOL',
                      symbol: { id: outId },
                      metadata: {
                        outputInvocationId: 'root/a',
                        outputName: 'out',
                        location: span(mod, 19),
                      },
                    },
                  ],
                },
              },
              applicability: {
                state: 'not-applicable',
                reasons: ['Section class limit exceeded'],
              },
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([rootSecId, 2]),
              localId: 'ok',
              invocationId: 'root',
              location: span(mod, 19),
            },
          ],
        },
      ],
      detachedSymbols: [
        execution.cso.sections[1].items[0].kind === 'symbol'
          ? execution.cso.sections[1].items[0].symbol
          : (() => {
              throw new Error('missing');
            })(),
        execution.cso.sections[1].items[1].kind === 'symbol'
          ? execution.cso.sections[1].items[1].symbol
          : (() => {
              throw new Error('missing');
            })(),
      ],
      outputSymbolIds: [okId],
      assets: [],
      historicalReviews: [],
    });

    const steps = projectRunSteps(document, execution);
    expect(RunStepsSchema.parse(steps)).toEqual(steps);

    const section = steps.sections[0];
    expect(section.engineeringChecks).toEqual([
      {
        id: 'chk-1',
        explanation: 'Utilization below unity',
        predicateText: 'v_{out} <= 12',
        value: true,
        reasons: ['Section class limit exceeded'],
      },
    ]);
    expect(section.items.map((item) => item.kind)).toEqual([
      'method',
      'table',
      'symbol',
    ]);

    const [methodItem, tableItem, okItem] = section.items;
    expect(methodItem).toMatchObject({
      kind: 'method',
      id: methodId,
      title: 'Case method',
      quantities: [
        expect.objectContaining({ selectionName: 'val', role: 'input' }),
        expect.objectContaining({
          selectionName: 'out',
          role: 'output',
          formula: '2 * v_{in}',
        }),
      ],
    });
    // Raw AST `symbols` stripped from method and table items
    expect('symbols' in methodItem).toBe(false);
    expect('symbols' in tableItem).toBe(false);

    expect(tableItem).toMatchObject({
      kind: 'table',
      id: tableId,
      methodId,
      cases: [{ heading: 'Case A', invocationId: 'root/a' }],
      outcomeRows: [
        expect.objectContaining({ kind: 'check', localId: 'chk-1' }),
      ],
      branchNotes: [
        {
          heading: 'Case A',
          invocationId: 'root/a',
          symbolId: outId,
          nodeKey: 'o0',
          label: '2 * v_{in}',
          conditionHolds: true,
        },
      ],
      engineeringChecks: [expect.objectContaining({ id: 'chk-1' })],
      applicabilityNotes: [expect.objectContaining({ id: 'app-1' })],
      replacedSections: [caseSecId],
    });

    expect(okItem).toMatchObject({
      kind: 'symbol',
      symbolId: okId,
      formula: 'v_{out,a}',
      substituted: '10',
      outputName: 'ok',
      inOutputClosure: true,
      applicability: {
        state: 'not-applicable',
        reasons: ['Section class limit exceeded'],
      },
    });
    expect(steps.outputs[0]).toMatchObject({
      name: 'ok',
      applicability: {
        state: 'not-applicable',
        reasons: ['Section class limit exceeded'],
      },
    });
  });

  test('preserves signed -0.0 and parenthesizes active fg.cnd branch inside surrounding arithmetic', () => {
    const mod = 'edge.cso.py';
    const manifest = [{ moduleId: mod, sha256: hash }];
    const rootSecId = namespacedId('section', 'root', 'main');
    const negZeroId = symId('root', 'neg_zero');
    const exprId = symId('root', 'expr');

    const negZeroSym = {
      id: negZeroId,
      glyph: 'z_{neg}',
      unit: '',
      description: 'Negative zero float',
      valueTree: {
        rootKey: 'n1',
        result: {
          kind: 'number' as const,
          value: -0,
          numericKind: 'float' as const,
        },
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            literal: {
              kind: 'number' as const,
              value: -0,
              numericKind: 'float' as const,
            },
          },
        ],
      },
      metadata: {
        localId: 'neg_zero',
        invocationId: 'root',
        location: span(mod, 3),
      },
    };
    // 10 * (z_neg + 2 if z_neg == 0 else 1 / z_neg)
    const exprSym = {
      id: exprId,
      glyph: 'y_{expr}',
      unit: '',
      description: 'Nested conditional arithmetic',
      valueTree: {
        rootKey: 'mul',
        result: {
          kind: 'number' as const,
          value: 20,
          numericKind: 'float' as const,
        },
        nodes: [
          {
            key: 'mul',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.multiply' },
            funcArgs: [{ key: 'ten' }, { key: 'cnd' }],
          },
          {
            key: 'ten',
            mode: 'LITERAL' as const,
            draft: '10',
            literal: {
              kind: 'number' as const,
              value: 10,
              numericKind: 'int' as const,
            },
          },
          {
            key: 'cnd',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.cnd' },
            funcArgs: [{ key: 'eq' }, { key: 'addArm' }, { key: 'deadDivArm' }],
          },
          {
            key: 'eq',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.eq' },
            funcArgs: [{ key: 'zCond' }, { key: 'zeroLit' }],
          },
          {
            key: 'zCond',
            mode: 'SYMBOL' as const,
            symbol: { id: negZeroId },
            metadata: { parameterName: 'neg_zero', location: span(mod, 4) },
          },
          {
            key: 'zeroLit',
            mode: 'LITERAL' as const,
            draft: '0',
            literal: {
              kind: 'number' as const,
              value: 0,
              numericKind: 'int' as const,
            },
          },
          {
            key: 'addArm',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.add' },
            funcArgs: [{ key: 'zAdd' }, { key: 'twoLit' }],
          },
          {
            key: 'zAdd',
            mode: 'SYMBOL' as const,
            symbol: { id: negZeroId },
            metadata: { parameterName: 'neg_zero', location: span(mod, 4) },
          },
          {
            key: 'twoLit',
            mode: 'LITERAL' as const,
            draft: '2.0',
            literal: {
              kind: 'number' as const,
              value: 2,
              numericKind: 'float' as const,
            },
          },
          {
            key: 'deadDivArm',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.divide' },
            funcArgs: [{ key: 'oneLit' }, { key: 'zDead' }],
          },
          {
            key: 'oneLit',
            mode: 'LITERAL' as const,
            draft: '1.0',
            literal: {
              kind: 'number' as const,
              value: 1,
              numericKind: 'float' as const,
            },
          },
          {
            key: 'zDead',
            mode: 'SYMBOL' as const,
            symbol: { id: negZeroId },
            metadata: { parameterName: 'neg_zero', location: span(mod, 4) },
          },
        ],
      },
      metadata: {
        localId: 'expr',
        invocationId: 'root',
        location: span(mod, 4),
      },
    };

    const execution = ExecutionPayloadSchema.parse({
      cso: {
        schemaVersion: '1.0.0',
        title: 'Signed zero and nested conditional',
        source: { id: 'edge', metadata: {} },
        rootSectionIds: [rootSecId],
        sections: [
          {
            id: rootSecId,
            title: 'Edge',
            metadata: {
              localId: 'main',
              invocationId: 'root',
              location: span(mod, 1),
            },
            items: [
              { kind: 'symbol', symbol: negZeroSym },
              { kind: 'symbol', symbol: exprSym },
            ],
          },
        ],
      },
      authoring: {
        version: '2',
        parameters: [
          {
            invocationId: 'root',
            parameterName: 'neg_zero',
            symbolId: negZeroId,
            numericType: 'float',
            unit: '',
            location: span(mod, 3),
            origin: { kind: 'local' },
          },
        ],
        uses: [
          {
            invocationId: 'root',
            parameterName: 'neg_zero',
            address: { symbolId: exprId, nodeKey: 'zCond' },
            location: span(mod, 4),
          },
          {
            invocationId: 'root',
            parameterName: 'neg_zero',
            address: { symbolId: exprId, nodeKey: 'zAdd' },
            location: span(mod, 4),
          },
          {
            invocationId: 'root',
            parameterName: 'neg_zero',
            address: { symbolId: exprId, nodeKey: 'zDead' },
            location: span(mod, 4),
          },
        ],
        outputDeclarations: [
          {
            invocationId: 'root',
            name: 'expr',
            symbolId: exprId,
            source: { kind: 'symbol', symbolId: exprId },
            location: span(mod, 5),
          },
        ],
        outputs: [
          {
            invocationId: 'root',
            name: 'expr',
            symbolId: exprId,
            source: { kind: 'symbol', symbolId: exprId },
            location: span(mod, 5),
            value: 20,
            numericKind: 'float',
          },
        ],
      },
      entry: {
        moduleId: mod,
        function: 'calc',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: { neg_zero: -0 },
        resolvedInputKinds: { neg_zero: 'float' },
      },
      sourceManifest: manifest,
      sourceClosureHash: sourceClosureHash(manifest),
      invocations: [
        {
          id: 'root',
          moduleId: mod,
          function: 'calc',
          resolvedInputs: { neg_zero: -0 },
          resolvedInputKinds: { neg_zero: 'float' },
          inputBindings: [
            {
              kind: 'entrySupplied',
              parameterName: 'neg_zero',
              parameterLocation: span(mod, 3),
              value: -0,
              numericKind: 'float',
            },
          ],
          symbols: [
            {
              symbolId: negZeroId,
              localId: 'neg_zero',
              variableName: 'neg_zero',
              definitionLocation: span(mod, 3),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'neg_zero' },
            },
            {
              symbolId: exprId,
              localId: 'expr',
              variableName: 'expr',
              definitionLocation: span(mod, 4),
              kind: 'formula',
              address: { symbolId: exprId, nodeKey: 'mul' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: negZeroId,
          invocationId: 'root',
          kind: 'input',
          value: -0,
          numericKind: 'float',
          definitionLocation: span(mod, 3),
        },
        {
          symbolId: exprId,
          invocationId: 'root',
          kind: 'formula',
          value: 20,
          numericKind: 'float',
          definitionLocation: span(mod, 4),
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.14.0',
      },
    });

    const document = PreparedDocumentSchema.parse({
      documentVersion: '2',
      context: [],
      source: {
        kind: 'execution',
        entryModuleId: mod,
        entrySourceHash: hash,
        sourceClosureHash: execution.sourceClosureHash,
        function: 'calc',
        resolvedInputs: { neg_zero: -0 },
        resolvedInputKinds: { neg_zero: 'float' },
      },
      title: 'Signed zero and nested conditional',
      rootSectionIds: [rootSecId],
      sections: [
        {
          id: rootSecId,
          title: 'Edge',
          sourcePlacementId: JSON.stringify([rootSecId, 'heading']),
          context: [],
          localId: 'main',
          invocationId: 'root',
          location: span(mod, 1),
          items: [
            {
              kind: 'symbol',
              symbol: negZeroSym,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([rootSecId, 0]),
              localId: 'neg_zero',
              invocationId: 'root',
              location: span(mod, 3),
            },
            {
              kind: 'symbol',
              symbol: exprSym,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([rootSecId, 1]),
              localId: 'expr',
              invocationId: 'root',
              location: span(mod, 4),
            },
          ],
        },
      ],
      detachedSymbols: [],
      outputSymbolIds: [exprId],
      assets: [],
      historicalReviews: [],
    });

    const steps = RunStepsSchema.parse(projectRunSteps(document, execution));
    expect(Object.is(steps.inputs[0]?.value, -0)).toBe(true);
    expect(steps.sections[0]?.items[1]).toMatchObject({
      kind: 'symbol',
      formula: '10 * (z_{neg} + 2.0 if z_{neg} == 0 else 1.0 / z_{neg})',
      substituted: '10 * (-0.0 + 2)',
      value: 20,
      inOutputClosure: true,
    });
  });

  test('rejects mismatched document, execution, and verification bindings', () => {
    const { execution, document } = makeProtocol2MultiInvocationFixture();
    const verification = verifyExecution({ execution });
    expect(verification.ok).toBe(true);

    const legacyDocument = PreparedDocumentSchema.parse({
      ...document,
      source: {
        kind: 'legacy',
        fixtureId: 'legacy-fix',
        fixtureSha256: 'c'.repeat(64),
      },
    });
    expect(() => projectRunSteps(legacyDocument, execution)).toThrow(
      /legacy document/i,
    );

    const mismatchedDocument = PreparedDocumentSchema.parse({
      ...document,
      source: {
        ...document.source,
        resolvedInputs: { x: 99, dead_zero: 0 },
      },
    });
    expect(() => projectRunSteps(mismatchedDocument, execution)).toThrow(
      /document binding does not match/i,
    );

    const mismatchedVerification = {
      ...verification,
      executionBinding: {
        ...executionBindingFrom(execution),
        resolvedInputs: { x: 99, dead_zero: 0 },
      },
    };
    expect(() =>
      projectRunSteps(document, execution, {
        verification: mismatchedVerification,
      }),
    ).toThrow(/verification report binding does not match/i);

    // Reject an unbound VerificationReport (missing executionBinding) on document.verification
    expect(() =>
      projectRunSteps(
        {
          ...document,
          verification,
        },
        execution,
      ),
    ).toThrow(/verification report binding does not match/i);

    // Reject an unbound VerificationReport passed via options.verification on a protocol-4 external execution
    const extExecution = ExecutionPayloadSchema.parse(externalFixture);
    const extCall = extExecution.externalCalls?.[0];
    if (!extCall) throw new Error('Missing external call');
    const extVerification = verifyExecution({ execution: extExecution });
    const extBinding = extVerification.executionBinding;
    if (!extBinding) throw new Error('Missing external execution binding');
    const extSec = extExecution.cso.sections[0];
    if (!extSec) throw new Error('Missing external section');
    const extDoc = PreparedDocumentSchema.parse({
      documentVersion: '4',
      context: [],
      source: {
        kind: 'execution',
        ...extBinding,
      },
      title: 'External unbound verification check',
      rootSectionIds: [extSec.id],
      sections: [
        {
          id: extSec.id,
          title: 'External',
          sourcePlacementId: JSON.stringify([extSec.id, 'heading']),
          context: [],
          localId: 'wsseb67afb90b',
          invocationId: 'root',
          location: extCall.callSite,
          items: [
            {
              kind: 'externalCall',
              id: JSON.stringify(['externalCall', 'root', 'first']),
              title: 'External call',
              call: extCall,
              context: [],
              sourcePlacementId: JSON.stringify([extSec.id, 0]),
              localId: 'first',
              invocationId: 'root',
              location: extCall.callSite,
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });
    expect(() =>
      projectRunSteps(extDoc, extExecution, { verification }),
    ).toThrow(/verification report binding does not match/i);
  });

  test('enforces numeric policy, CheckSchema counts, and input-constraint invariants in RunStepsSchema', () => {
    const { execution, document } = makeProtocol2MultiInvocationFixture();
    const valid = projectRunSteps(document, execution);

    const firstSection = valid.sections[0];
    if (!firstSection) throw new Error('Missing first section');
    const symbolIdx = firstSection.items.findIndex(
      (item) => item.kind === 'symbol',
    );
    const symbolItem = firstSection.items[symbolIdx];
    expect(symbolItem?.kind).toBe('symbol');

    const withSymbol = (patch: Record<string, unknown>) => ({
      ...valid,
      sections: [
        {
          ...firstSection,
          items: firstSection.items.map((item, idx) =>
            idx === symbolIdx ? { ...item, ...patch } : item,
          ),
        },
        ...valid.sections.slice(1),
      ],
    });

    // Reject -0 as int, non-integer as int, unsafe int without float, orphan numericKind on non-number
    expect(
      RunStepsSchema.safeParse(withSymbol({ value: -0, numericKind: 'int' }))
        .success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse(withSymbol({ value: 1.5, numericKind: 'int' }))
        .success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse(
        withSymbol({ value: 9007199254740992, numericKind: undefined }),
      ).success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse(
        withSymbol({ value: null, numericKind: 'float' }),
      ).success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse(
        withSymbol({
          bounds: { gt: 0 },
          choices: [{ value: 1 }],
        }),
      ).success,
    ).toBe(false);

    // Reject symbolRef orphan numericKind and -0 int
    const symbolRefIdx = firstSection.items.findIndex(
      (item) => item.kind === 'symbolRef',
    );
    expect(symbolRefIdx).toBeGreaterThanOrEqual(0);
    const withSymbolRef = (patch: Record<string, unknown>) => ({
      ...valid,
      sections: [
        {
          ...firstSection,
          items: firstSection.items.map((item, idx) =>
            idx === symbolRefIdx ? { ...item, ...patch } : item,
          ),
        },
        ...valid.sections.slice(1),
      ],
    });
    expect(
      RunStepsSchema.safeParse(withSymbolRef({ value: -0, numericKind: 'int' }))
        .success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse(
        withSymbolRef({ value: 'abc', numericKind: 'float' }),
      ).success,
    ).toBe(false);

    // Reject CheckSchema invariant violations (empty passed check, mismatched counts, pending verification check)
    expect(
      RunStepsSchema.safeParse({
        ...valid,
        checks: {
          sourceToDocumentConsistency: { status: 'passed' },
          independentReferenceAgreement: { status: 'not_applicable' },
          formulaConsistency: {
            status: 'passed',
            counts: { checked: 0, passed: 0, failed: 0 },
          },
        },
      }).success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse({
        ...valid,
        checks: {
          sourceToDocumentConsistency: { status: 'passed' },
          independentReferenceAgreement: { status: 'not_applicable' },
          formulaConsistency: {
            status: 'passed',
            counts: { checked: 2, passed: 1, failed: 0 },
          },
        },
      }).success,
    ).toBe(false);
    expect(
      RunStepsSchema.safeParse({
        ...valid,
        checks: {
          sourceToDocumentConsistency: { status: 'pending' },
          independentReferenceAgreement: { status: 'not_applicable' },
        },
      }).success,
    ).toBe(false);

    // Reject simultaneous bounds + choices or gt + ge on RunStepInputSchema
    const firstInput = valid.inputs[0];
    if (!firstInput) throw new Error('Missing first input');
    expect(
      RunStepsSchema.safeParse({
        ...valid,
        inputs: [
          {
            ...firstInput,
            bounds: { gt: 0, ge: 0 },
          },
        ],
      }).success,
    ).toBe(false);
  });

  test('never marks unmapped externalCall as complete, guards Object.hasOwn on resolvedInputs, preserves symbol applicability fallback, and fails closed on unresolvable fg.cnd', () => {
    // 1. Unmapped externalCall with verification.externalReferenceCoverage.status === 'complete' -> 'unknown'
    const extExecution = ExecutionPayloadSchema.parse(externalFixture);
    const call = extExecution.externalCalls?.[0];
    if (!call) throw new Error('Missing external call');
    const baseVerification = verifyExecution({ execution: extExecution });
    const extBinding = baseVerification.executionBinding;
    if (!extBinding) throw new Error('Missing external execution binding');
    const extSec = extExecution.cso.sections[0];
    if (!extSec) throw new Error('Missing external section');
    const extDoc = PreparedDocumentSchema.parse({
      documentVersion: '4',
      context: [],
      source: {
        kind: 'execution',
        ...extBinding,
      },
      title: 'Unmapped external coverage',
      rootSectionIds: [extSec.id],
      sections: [
        {
          id: extSec.id,
          title: 'External',
          sourcePlacementId: JSON.stringify([extSec.id, 'heading']),
          context: [],
          localId: 'wsseb67afb90b',
          invocationId: 'root',
          location: call.callSite,
          items: [
            {
              kind: 'externalCall',
              id: JSON.stringify(['externalCall', 'root', 'first']),
              title: 'External call',
              call,
              context: [],
              sourcePlacementId: JSON.stringify([extSec.id, 0]),
              localId: 'first',
              invocationId: 'root',
              location: call.callSite,
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });
    const syntheticCompleteVerification = {
      ...baseVerification,
      externalReferenceCoverage: {
        status: 'complete' as const,
        checked: [],
        uncovered: [],
      },
    };
    const extSteps = projectRunSteps(extDoc, extExecution, {
      verification: syntheticCompleteVerification,
    });
    expect(extSteps.sections[0]?.items[0]).toMatchObject({
      kind: 'externalCall',
      verification: {
        algorithmVerification: 'excluded',
        referenceCoverage: 'unknown',
      },
    });

    // 2. Prototype-named parameter omitted from resolvedInputs + unresolvable fg.cnd fails closed + symbol applicability fallback
    const { execution, document } = makeProtocol2MultiInvocationFixture();
    // Test Object.hasOwn when a parameter is named 'toString' and absent from resolvedInputs
    const protoMod = 'proto.cso.py';
    const protoManifest = [{ moduleId: protoMod, sha256: hash }];
    const protoSecId = namespacedId('section', 'root', 'main');
    const toStringSymId = symId('root', 'toString');
    const unobservedSymId = symId('root', 'unobserved');
    const cndSymId = symId('root', 'bad_cnd');
    const unobservedSym = {
      id: unobservedSymId,
      glyph: 'u',
      glyphPlaintext: 'u',
      description: 'Unobserved symbol',
      unit: '1',
      valueTree: {
        rootKey: 'u1',
        nodes: [{ key: 'u1', mode: 'LITERAL' as const }],
        result: { kind: 'empty' as const },
      },
      metadata: {
        localId: 'unobserved',
        invocationId: 'root',
        location: span(protoMod, 2),
      },
    };
    const toStringSym = {
      id: toStringSymId,
      glyph: 's',
      glyphPlaintext: 's',
      description: 'Proto input',
      unit: '1',
      valueTree: {
        rootKey: 'n1',
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            draft: '7.0',
            literal: {
              kind: 'number' as const,
              value: 7,
              numericKind: 'float' as const,
            },
          },
        ],
        result: {
          kind: 'number' as const,
          value: 7,
          numericKind: 'float' as const,
        },
      },
      metadata: {
        localId: 'toString',
        invocationId: 'root',
        location: span(protoMod, 2),
      },
    };
    const cndSym = {
      id: cndSymId,
      glyph: 'c',
      glyphPlaintext: 'c',
      description: 'Conditional with unresolvable predicate',
      unit: '1',
      valueTree: {
        rootKey: 'cnd',
        nodes: [
          {
            key: 'cnd',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.cnd' },
            funcArgs: [
              { key: 'cond' },
              { key: 'thenArm' },
              { key: 'elseArm' },
            ],
          },
          {
            key: 'cond',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.gt' },
            funcArgs: [{ key: 'missingSym' }, { key: 'zero' }],
          },
          {
            key: 'missingSym',
            mode: 'SYMBOL' as const,
            symbol: { id: unobservedSymId },
          },
          {
            key: 'zero',
            mode: 'LITERAL' as const,
            draft: '0.0',
            literal: {
              kind: 'number' as const,
              value: 0,
              numericKind: 'float' as const,
            },
          },
          {
            key: 'thenArm',
            mode: 'LITERAL' as const,
            draft: '1.0',
            literal: {
              kind: 'number' as const,
              value: 1,
              numericKind: 'float' as const,
            },
          },
          {
            key: 'elseArm',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.divide' },
            funcArgs: [{ key: 'one' }, { key: 'zero' }],
          },
          {
            key: 'one',
            mode: 'LITERAL' as const,
            draft: '1.0',
            literal: {
              kind: 'number' as const,
              value: 1,
              numericKind: 'float' as const,
            },
          },
        ],
        result: {
          kind: 'number' as const,
          value: 1,
          numericKind: 'float' as const,
        },
      },
      metadata: {
        localId: 'bad_cnd',
        invocationId: 'root',
        location: span(protoMod, 3),
      },
    };
    const protoExecution = {
      protocolVersion: '2' as const,
      cso: {
        schemaVersion: '1.0.0' as const,
        title: 'Proto test',
        source: { id: 'proto-doc', metadata: {} },
        rootSectionIds: [protoSecId],
        sections: [
          {
            id: protoSecId,
            title: 'Main',
            metadata: {
              localId: 'main',
              invocationId: 'root',
              location: span(protoMod, 1),
            },
            items: [
              { kind: 'symbol' as const, symbol: toStringSym },
              { kind: 'symbol' as const, symbol: cndSym },
            ],
          },
        ],
      },
      authoring: {
        parameters: [
          {
            invocationId: 'root',
            parameterName: 'toString',
            symbolId: toStringSymId,
            unit: '1',
            numericType: 'float' as const,
            location: span(protoMod, 1),
          },
        ],
        uses: [],
        outputDeclarations: [],
        outputs: [],
      },
      entry: {
        moduleId: protoMod,
        function: 'calc',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: {},
      },
      sourceManifest: protoManifest,
      sourceClosureHash: sourceClosureHash(protoManifest),
      invocations: [
        {
          id: 'root',
          moduleId: protoMod,
          function: 'calc',
          resolvedInputs: {},
          inputBindings: [],
          symbols: [
            {
              symbolId: toStringSymId,
              localId: 'toString',
              variableName: 'toString',
              definitionLocation: span(protoMod, 2),
              kind: 'constant' as const,
              value: 7,
              numericKind: 'float' as const,
            },
            {
              symbolId: cndSymId,
              localId: 'bad_cnd',
              variableName: 'bad_cnd',
              definitionLocation: span(protoMod, 3),
              kind: 'formula' as const,
              address: { symbolId: cndSymId, nodeKey: 'cnd' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: toStringSymId,
          invocationId: 'root',
          kind: 'constant' as const,
          value: 7,
          numericKind: 'float' as const,
          definitionLocation: span(protoMod, 2),
        },
        {
          symbolId: cndSymId,
          invocationId: 'root',
          kind: 'formula' as const,
          value: 1,
          numericKind: 'float' as const,
          definitionLocation: span(protoMod, 3),
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.14.0',
      },
    } as unknown as ExecutionPayload;

    const protoDoc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      context: [],
      source: {
        kind: 'execution',
        entryModuleId: protoMod,
        entrySourceHash: hash,
        sourceClosureHash: protoExecution.sourceClosureHash,
        function: 'calc',
        resolvedInputs: {},
      },
      title: 'Proto and unresolvable conditional',
      rootSectionIds: [protoSecId],
      sections: [
        {
          id: protoSecId,
          title: 'Main',
          sourcePlacementId: JSON.stringify([protoSecId, 'heading']),
          context: [],
          localId: 'main',
          invocationId: 'root',
          location: span(protoMod, 1),
          items: [
            {
              kind: 'symbol',
              symbol: toStringSym,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([protoSecId, 0]),
              localId: 'toString',
              invocationId: 'root',
              location: span(protoMod, 2),
            },
            {
              kind: 'symbol',
              symbol: cndSym,
              operands: [],
              context: [],
              sourcePlacementId: JSON.stringify([protoSecId, 1]),
              localId: 'bad_cnd',
              invocationId: 'root',
              location: span(protoMod, 3),
            },
          ],
        },
      ],
      detachedSymbols: [unobservedSym],
      outputSymbolIds: [cndSymId],
      assets: [],
      historicalReviews: [],
    });

    const protoSteps = projectRunSteps(protoDoc, protoExecution);
    expect(protoSteps.inputs).toMatchObject([{ name: 'toString', value: 7 }]);
    expect(protoSteps.sections[0]?.items[1]).toMatchObject({
      kind: 'symbol',
      symbolId: cndSymId,
      substituted: null,
    });

    // 3. Symbol item without inline item.applicability falls back to applicabilityBySymbolId (from symbolRef)
    const rootDocSection = document.sections[0];
    if (!rootDocSection) throw new Error('Missing root document section');
    const branchSymbolItem = rootDocSection.items.find(
      (item) => item.kind === 'symbol' && item.localId === 'selected',
    );
    expect(branchSymbolItem?.kind).toBe('symbol');
    const targetSymbolId =
      branchSymbolItem?.kind === 'symbol' ? branchSymbolItem.symbol.id : '';
    const docWithSymbolRefApplicability = PreparedDocumentSchema.parse({
      ...document,
      sections: [
        {
          ...rootDocSection,
          items: rootDocSection.items.map((item) =>
            item.kind === 'symbolRef' && item.id === targetSymbolId
              ? {
                  ...item,
                  applicability: {
                    state: 'not-applicable' as const,
                    reasons: ['Derived applicability reason'],
                  },
                }
              : item,
          ),
        },
        ...document.sections.slice(1),
      ],
    });
    const fallbackSteps = projectRunSteps(
      docWithSymbolRefApplicability,
      execution,
    );
    const projectedTarget = fallbackSteps.sections[0]?.items.find(
      (item) => item.kind === 'symbol' && item.symbolId === targetSymbolId,
    );
    expect(projectedTarget).toMatchObject({
      kind: 'symbol',
      symbolId: targetSymbolId,
      applicability: {
        state: 'not-applicable',
        reasons: ['Derived applicability reason'],
      },
    });
  });
});
