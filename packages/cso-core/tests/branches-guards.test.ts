import { expect, test } from 'vitest';
import {
  exactCaptureHash,
  namespacedId,
  sourceClosureHash,
} from '../src/contracts/common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
} from '../src/contracts/execution.ts';
import { scopedGlyph } from '../src/contracts/glyphs.ts';
import type { NumericKind } from '../src/contracts/numbers.ts';
import {
  applicabilityConditionKey,
  deriveApplicability,
} from '../src/semantics/applicability.ts';
import {
  branchLabel,
  referencedReferenceNames,
  reproduceBranches,
  reproducePredicate,
  usedReferenceNames,
  usedSymbolIds,
} from '../src/semantics/branches.ts';
import { verifyExecution } from '../src/verification/verify.ts';

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});

const symId = (inv: string, local: string) =>
  namespacedId('symbol', inv, local);

const makeMethodExecution = () => {
  const mod = 'big.cso.py';
  const hash = 'a'.repeat(64);
  const loc = (line: number) => span(mod, line);
  const valId = symId('root/a', 'val');
  const outId = symId('root/a', 'out');
  const okId = symId('root', 'ok');
  const methodId = namespacedId('method', 'root', 'm');
  const tableId = namespacedId('table', 'root', 't');
  const rootSec = namespacedId('section', 'root', 's');
  const caseSec = namespacedId('section', 'root/a', 's');
  const val = 2e11;
  const factor = 1e8;

  const predNodes = [
    {
      key: 'p0',
      location: loc(6),
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'p1' }, { key: 'p4' }],
    },
    {
      key: 'p1',
      location: loc(6),
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.multiply' },
      funcArgs: [{ key: 'p2' }, { key: 'p3' }],
    },
    {
      key: 'p2',
      location: loc(6),
      mode: 'SYMBOL' as const,
      ref: { kind: 'name' as const, name: 'val' },
    },
    {
      key: 'p3',
      location: loc(6),
      mode: 'LITERAL' as const,
      draft: '1e8',
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as NumericKind,
        value: factor,
      },
    },
    {
      key: 'p4',
      location: loc(6),
      mode: 'LITERAL' as const,
      draft: '0.0',
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as NumericKind,
        value: 0,
      },
    },
  ];
  const outSymbolic = [
    {
      key: 'o0',
      location: loc(5),
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'p0' }, { key: 'p2' }, { key: 'p4' }],
    },
    ...predNodes,
  ];
  const outCaptured = [
    {
      key: 'o0',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'p0' }, { key: 'p2' }, { key: 'p4' }],
      result: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: val,
      },
    },
    {
      key: 'p0',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'p1' }, { key: 'p4' }],
    },
    {
      key: 'p1',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.multiply' },
      funcArgs: [{ key: 'p2' }, { key: 'p3' }],
      result: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: val * factor,
      },
    },
    {
      key: 'p2',
      mode: 'SYMBOL' as const,
      symbol: { id: valId },
      metadata: { parameterName: 'val', location: loc(5) },
    },
    {
      key: 'p3',
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: factor,
      },
    },
    {
      key: 'p4',
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: 0,
      },
    },
  ];

  const sourceManifest = [{ moduleId: mod, sha256: hash }];
  const quantities = [
    {
      variableName: 'val',
      localId: 'val',
      kind: 'input' as const,
      role: 'input' as const,
      selectionName: 'val',
      glyph: 'v_{in}',
      description: 'Val',
      unit: '',
      formulaText: 'v_{in}',
      nodes: [
        {
          key: 'v0',
          location: loc(4),
          mode: 'GIVEN_PARAMETER' as const,
          parameter: 'val',
        },
      ],
    },
    {
      variableName: 'out',
      localId: 'out',
      kind: 'formula' as const,
      role: 'output' as const,
      selectionName: 'out',
      glyph: 'v_{out}',
      description: 'Out',
      unit: '',
      formulaText: 'out',
      nodes: outSymbolic,
    },
  ];
  const content = [
    { kind: 'quantity' as const, variableName: 'val' },
    { kind: 'quantity' as const, variableName: 'out' },
    { kind: 'check' as const, localId: 'c' },
    { kind: 'applicability' as const, localId: 'a' },
    { kind: 'boolean' as const, localId: 'b' },
  ];
  const checks = [
    {
      id: 'c',
      targets: ['out'],
      explanation: 'prod > 0',
      predicateText: 'v_{in} * 1e8 > 0',
      nodes: predNodes,
    },
  ];
  const applicability = [
    {
      id: 'a',
      targets: ['out'],
      explanation: 'prod > 0',
      predicateText: 'v_{in} * 1e8 > 0',
      nodes: predNodes,
    },
  ];
  const booleans = [
    {
      id: 'b',
      description: 'prod > 0',
      predicateText: 'v_{in} * 1e8 > 0',
      expression: { kind: 'predicate' as const, nodes: predNodes },
    },
  ];

  const payload = {
    cso: {
      schemaVersion: '1.3.0' as const,
      title: 'Big',
      source: { id: 'big', metadata: {} },
      rootSectionIds: [rootSec],
      sections: [
        {
          id: rootSec,
          title: 'Root',
          metadata: { invocationId: 'root' },
          items: [
            { kind: 'method' as const, id: methodId },
            { kind: 'section' as const, id: caseSec },
            { kind: 'table' as const, id: tableId },
            {
              kind: 'symbol' as const,
              symbol: {
                id: okId,
                glyph: 'k',
                unit: '',
                valueTree: {
                  rootKey: 'k0',
                  result: {
                    kind: 'number' as const,
                    numericKind: 'int' as const,
                    value: 1,
                  },
                  nodes: [
                    {
                      key: 'k0',
                      mode: 'LITERAL' as const,
                      literal: {
                        kind: 'number' as const,
                        numericKind: 'int' as const,
                        value: 1,
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
        {
          id: caseSec,
          title: 'Case A',
          metadata: { invocationId: 'root/a' },
          items: [
            {
              kind: 'symbol' as const,
              symbol: {
                id: valId,
                glyph: scopedGlyph('v_{in}', 'a'),
                unit: '',
                valueTree: {
                  rootKey: 'v0',
                  result: {
                    kind: 'number' as const,
                    numericKind: 'float' as const,
                    value: val,
                  },
                  nodes: [
                    {
                      key: 'v0',
                      mode: 'LITERAL' as const,
                      literal: {
                        kind: 'number' as const,
                        numericKind: 'float' as const,
                        value: val,
                      },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol' as const,
              symbol: {
                id: outId,
                glyph: scopedGlyph('v_{out}', 'a'),
                unit: '',
                valueTree: {
                  rootKey: 'o0',
                  result: {
                    kind: 'number' as const,
                    numericKind: 'float' as const,
                    value: val,
                  },
                  nodes: outCaptured,
                },
              },
            },
          ],
        },
      ],
    },
    authoring: {
      version: '2' as const,
      parameters: [
        {
          invocationId: 'root/a',
          parameterName: 'val',
          symbolId: valId,
          numericType: 'float' as const,
          unit: '',
          location: loc(4),
          origin: { kind: 'local' as const },
        },
      ],
      uses: [
        {
          invocationId: 'root/a',
          parameterName: 'val',
          address: { symbolId: outId, nodeKey: 'p2' },
          location: loc(5),
        },
      ],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'ok',
          symbolId: okId,
          source: { kind: 'symbol' as const, symbolId: okId },
          location: loc(12),
        },
        {
          invocationId: 'root/a',
          name: 'out',
          symbolId: outId,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: loc(8),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'ok',
          symbolId: okId,
          value: 1,
          numericKind: 'int' as const,
          source: { kind: 'symbol' as const, symbolId: okId },
          location: loc(12),
        },
        {
          invocationId: 'root/a',
          name: 'out',
          symbolId: outId,
          value: val,
          numericKind: 'float' as const,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: loc(8),
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'bc',
      sourceHash: hash,
      invocationId: 'root' as const,
      resolvedInputs: {},
      resolvedInputKinds: {},
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root' as const,
        moduleId: mod,
        function: 'bc',
        resolvedInputs: {} as Record<string, number>,
        resolvedInputKinds: {} as Record<string, NumericKind>,
        inputBindings: [],
        symbols: [
          {
            symbolId: okId,
            localId: 'ok',
            variableName: 'ok',
            definitionLocation: loc(11),
            kind: 'constant' as const,
            literal: {
              value: 1,
              numericKind: 'int' as const,
              location: loc(11),
            },
          },
        ],
      },
      {
        id: 'root/a',
        moduleId: mod,
        function: 'big',
        parentInvocationId: 'root',
        callBindingName: 'a',
        callSite: loc(10),
        resolvedInputs: { val } as Record<string, number>,
        resolvedInputKinds: { val: 'float' } as Record<string, NumericKind>,
        inputBindings: [
          {
            kind: 'callerLiteral' as const,
            parameterName: 'val',
            parameterLocation: loc(4),
            callerLocation: loc(10),
            value: val,
            numericKind: 'float' as const,
          },
        ],
        symbols: [
          {
            symbolId: valId,
            localId: 'val',
            variableName: 'val',
            definitionLocation: loc(4),
            kind: 'input' as const,
            givenSource: { kind: 'parameter' as const, parameterName: 'val' },
          },
          {
            symbolId: outId,
            localId: 'out',
            variableName: 'out',
            definitionLocation: loc(5),
            kind: 'formula' as const,
            address: { symbolId: outId, nodeKey: 'o0' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: valId,
        invocationId: 'root/a',
        kind: 'input' as const,
        value: val,
        numericKind: 'float' as const,
        definitionLocation: loc(4),
      },
      {
        symbolId: outId,
        invocationId: 'root/a',
        kind: 'formula' as const,
        value: val,
        numericKind: 'float' as const,
        definitionLocation: loc(5),
      },
      {
        symbolId: okId,
        invocationId: 'root',
        kind: 'constant' as const,
        value: 1,
        numericKind: 'int' as const,
        definitionLocation: loc(11),
      },
    ],
    methods: [
      {
        id: methodId,
        localId: 'm',
        invocationId: 'root',
        title: 'M',
        moduleId: mod,
        function: 'big',
        sourceHash: hash,
        interfaceFingerprint: exactCaptureHash({
          parameters: ['val'],
          outputs: ['out'],
        }),
        revision: exactCaptureHash({ quantities, content }),
        parameterNames: ['val'],
        outputNames: ['out'],
        quantities,
        content,
        helpers: [],
        checks,
        applicability,
        booleans,
        location: loc(9),
      },
    ],
    tables: [
      {
        id: tableId,
        localId: 't',
        invocationId: 'root',
        title: 'T',
        methodId,
        casesAxis: 'columns' as const,
        inputs: ['val'],
        outputs: ['out'],
        cases: [{ heading: 'A', invocationId: 'root/a', sectionId: caseSec }],
        cells: [
          {
            caseInvocationId: 'root/a',
            heading: 'A',
            quantity: 'val',
            role: 'input' as const,
            symbolId: valId,
            unit: '',
          },
          {
            caseInvocationId: 'root/a',
            heading: 'A',
            quantity: 'out',
            role: 'output' as const,
            symbolId: outId,
            unit: '',
          },
        ],
        location: loc(10),
      },
    ],
    branchOutcomes: [
      {
        invocationId: 'root/a',
        symbolId: outId,
        nodeKey: 'o0',
        value: true,
        usedKeys: ['o0', 'p0', 'p1', 'p2', 'p3', 'p4'],
        label: 'v_{in}',
      },
    ],
    booleanOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        booleanId: 'b',
        value: true,
        usedKeys: ['p0', 'p1', 'p2', 'p3', 'p4'],
      },
    ],
    checkOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        checkId: 'c',
        value: true,
        usedKeys: ['p0', 'p1', 'p2', 'p3', 'p4'],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        applicabilityId: 'a',
        value: true,
        usedKeys: ['p0', 'p1', 'p2', 'p3', 'p4'],
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  };
  return { payload, valId, outId, okId, methodId, loc: loc(6) };
};

test('ST-03: large-float predicates propagate numericKind and keep safe-int bounds', () => {
  const cases: {
    name: string;
    nodes: Parameters<typeof reproducePredicate>[0];
    expected: boolean;
  }[] = [
    {
      name: '2e11 * 1e8 > 0',
      expected: true,
      nodes: [
        {
          key: 'r',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.gt' },
          funcArgs: [{ key: 'op' }, { key: 'z' }],
        },
        {
          key: 'op',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.multiply' },
          funcArgs: [{ key: 'a' }, { key: 'b' }],
        },
        {
          key: 'a',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'float', value: 2e11 },
        },
        {
          key: 'b',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'float', value: 1e8 },
        },
        {
          key: 'z',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'int', value: 0 },
        },
      ],
    },
    {
      name: 'abs(1e20) > 0',
      expected: true,
      nodes: [
        {
          key: 'r',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.gt' },
          funcArgs: [{ key: 'op' }, { key: 'z' }],
        },
        {
          key: 'op',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.abs' },
          funcArgs: [{ key: 'x' }],
        },
        { key: 'x', mode: 'SYMBOL', ref: { kind: 'name', name: 'big' } },
        {
          key: 'z',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'float', value: 0 },
        },
      ],
    },
    {
      name: 'sqrt(1e20) > 0',
      expected: true,
      nodes: [
        {
          key: 'r',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.gt' },
          funcArgs: [{ key: 'op' }, { key: 'z' }],
        },
        {
          key: 'op',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.sqrt' },
          funcArgs: [{ key: 'x' }],
        },
        { key: 'x', mode: 'SYMBOL', ref: { kind: 'name', name: 'big' } },
        {
          key: 'z',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'float', value: 0 },
        },
      ],
    },
    {
      name: '-(1e20) < 0',
      expected: true,
      nodes: [
        {
          key: 'r',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.lt' },
          funcArgs: [{ key: 'op' }, { key: 'z' }],
        },
        {
          key: 'op',
          mode: 'FUNCTION',
          funcSpec: { id: 'fg.uminus' },
          funcArgs: [{ key: 'x' }],
        },
        { key: 'x', mode: 'SYMBOL', ref: { kind: 'name', name: 'big' } },
        {
          key: 'z',
          mode: 'LITERAL',
          literal: { kind: 'number', numericKind: 'float', value: 0 },
        },
      ],
    },
  ];
  const values = new Map([['big', 1e20]]);
  const floatKinds = new Map<string, NumericKind>([['big', 'float']]);
  const intKinds = new Map<string, NumericKind>([['big', 'int']]);

  for (const item of cases) {
    const result = reproducePredicate(item.nodes, 'r', values, floatKinds);
    expect(result?.value, item.name).toBe(item.expected);
  }
  expect(
    reproducePredicate(cases[1].nodes, 'r', values, intKinds),
  ).toBeUndefined();
  expect(reproducePredicate(cases[1].nodes, 'r', values)).toBeUndefined();

  const { payload } = makeMethodExecution();
  const parsed = ExecutionPayloadSchema.safeParse(payload);
  expect(
    parsed.success,
    parsed.success ? '' : JSON.stringify(parsed.error.issues),
  ).toBe(true);
  const report = verifyExecution({ execution: payload });
  expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true);
});

test('ST-03: deriveApplicability preserves downstream inapplicability on large floats and unevaluable predicates', () => {
  const { payload, valId, outId, okId } = makeMethodExecution();
  payload.applicabilityOutcomes[0].value = false;
  const bigId = symId('root', 'big');
  const selectedId = symId('root', 'selected');
  const unselectedId = symId('root', 'unselected');
  const fallbackId = symId('root', 'fallback');
  const missingId = symId('root', 'missing');

  const condNodes = (condRef: string, thenNode: object, elseNode: object) => [
    {
      key: 'c0',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'gt' }, { key: 't' }, { key: 'e' }],
    },
    {
      key: 'gt',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'sum' }, { key: 'z' }],
    },
    {
      key: 'sum',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.add' },
      funcArgs: [{ key: 'b' }, { key: 'one' }],
    },
    { key: 'b', mode: 'SYMBOL', symbol: { id: condRef } },
    {
      key: 'one',
      mode: 'LITERAL',
      literal: { kind: 'number', numericKind: 'float', value: 1 },
    },
    {
      key: 'z',
      mode: 'LITERAL',
      literal: { kind: 'number', numericKind: 'int', value: 0 },
    },
    thenNode,
    elseNode,
  ];
  const outRef = { key: 't', mode: 'SYMBOL', symbol: { id: outId } };
  const zeroElse = {
    key: 'e',
    mode: 'LITERAL',
    literal: { kind: 'number', numericKind: 'float', value: 0 },
  };
  const zeroThen = {
    key: 't',
    mode: 'LITERAL',
    literal: { kind: 'number', numericKind: 'float', value: 0 },
  };
  const outElse = { key: 'e', mode: 'SYMBOL', symbol: { id: outId } };

  const rootSection = payload.cso.sections[0];
  rootSection.items.push(
    {
      kind: 'symbol',
      symbol: {
        id: bigId,
        glyph: 'B',
        unit: '',
        valueTree: {
          rootKey: 'b0',
          result: { kind: 'number', numericKind: 'float', value: 1e16 },
          nodes: [
            {
              key: 'b0',
              mode: 'LITERAL',
              literal: { kind: 'number', numericKind: 'float', value: 1e16 },
            },
          ],
        },
      },
    } as never,
    {
      kind: 'symbol',
      symbol: {
        id: missingId,
        glyph: 'M',
        unit: '',
        valueTree: {
          rootKey: 'm0',
          nodes: [{ key: 'm0', mode: 'SYMBOL', symbol: { id: valId } }],
        },
      },
    } as never,
    {
      kind: 'symbol',
      symbol: {
        id: selectedId,
        glyph: 'd_{1}',
        unit: '',
        valueTree: {
          rootKey: 'c0',
          result: { kind: 'number', numericKind: 'float', value: 2e11 },
          nodes: condNodes(bigId, outRef, zeroElse),
        },
      },
    } as never,
    {
      kind: 'symbol',
      symbol: {
        id: unselectedId,
        glyph: 'd_{2}',
        unit: '',
        valueTree: {
          rootKey: 'c0',
          result: { kind: 'number', numericKind: 'float', value: 0 },
          nodes: condNodes(bigId, zeroThen, outElse),
        },
      },
    } as never,
    {
      kind: 'symbol',
      symbol: {
        id: fallbackId,
        glyph: 'd_{3}',
        unit: '',
        valueTree: {
          rootKey: 'c0',
          result: { kind: 'number', numericKind: 'float', value: 2e11 },
          nodes: condNodes(missingId, outRef, zeroElse),
        },
      },
    } as never,
  );
  const rootInv = payload.invocations[0];
  for (const [id, name] of [
    [bigId, 'big'],
    [missingId, 'missing'],
    [selectedId, 'selected'],
    [unselectedId, 'unselected'],
    [fallbackId, 'fallback'],
  ] as const) {
    rootInv.symbols.push({
      symbolId: id,
      localId: name,
      variableName: name,
      definitionLocation: span('big.cso.py', 20),
      kind: 'formula',
      address: {
        symbolId: id,
        nodeKey: id === bigId ? 'b0' : id === missingId ? 'm0' : 'c0',
      },
    } as never);
  }
  payload.methods[0].checks[0].targets = ['val'];
  payload.methods[0].checks[0].nodes = [
    {
      key: 'ck0',
      location: span('big.cso.py', 6),
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.and' },
      funcArgs: [{ key: 'ck1' }, { key: 'ck2' }],
    },
    {
      key: 'ck1',
      location: span('big.cso.py', 6),
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'cku' }, { key: 'ckz' }],
    },
    {
      key: 'cku',
      location: span('big.cso.py', 6),
      mode: 'SYMBOL',
      ref: { kind: 'name', name: 'unknown' },
    },
    {
      key: 'ckz',
      location: span('big.cso.py', 6),
      mode: 'LITERAL',
      draft: '0',
      literal: { kind: 'number', numericKind: 'int', value: 0 },
    },
    {
      key: 'ck2',
      location: span('big.cso.py', 6),
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'cko' }, { key: 'ckz' }],
    },
    {
      key: 'cko',
      location: span('big.cso.py', 6),
      mode: 'SYMBOL',
      ref: { kind: 'name', name: 'out' },
    },
  ];

  const derived = deriveApplicability(payload as unknown as ExecutionPayload);
  expect(derived.reasonsBySymbolId.get(selectedId)).toEqual(['prod > 0']);
  expect(derived.reasonsBySymbolId.get(unselectedId)).toBeUndefined();
  expect(derived.reasonsBySymbolId.get(fallbackId)).toEqual(['prod > 0']);
  expect(derived.reasonsBySymbolId.get(okId)).toBeUndefined();
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/a', 'c')),
  ).toEqual(['prod > 0']);
});

test('ST-11: cyclic formula graphs return structured failures without throwing', () => {
  const selfCycle = [
    {
      key: 'k0',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.not' },
      funcArgs: [{ key: 'k0' }],
    },
  ];
  const cndCycle = [
    {
      key: 'c0',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'c0' }, { key: 'c0' }, { key: 'c0' }],
    },
  ];
  expect(reproducePredicate(selfCycle, 'k0', new Map())).toBeUndefined();
  expect(reproduceBranches(cndCycle, 'c0', new Map())).toBeUndefined();
  expect(usedSymbolIds(cndCycle, 'c0', new Map())).toBeUndefined();
  expect(usedReferenceNames(selfCycle, 'k0', new Map())).toBeUndefined();
  expect(branchLabel(selfCycle, new Map(), 'k0')).toBeUndefined();

  const { payload: valueTreeCycle, outId } = makeMethodExecution();
  const outSymbol = valueTreeCycle.cso.sections[1].items.find(
    (item) => item.kind === 'symbol' && item.symbol.id === outId,
  );
  if (outSymbol?.kind !== 'symbol') throw new Error('missing out');
  const mul = outSymbol.symbol.valueTree.nodes.find((n) => n.key === 'p1');
  if (!mul || !('funcArgs' in mul) || !mul.funcArgs)
    throw new Error('missing p1');
  mul.funcArgs[0].key = 'p1';
  expect(ExecutionPayloadSchema.safeParse(valueTreeCycle).success).toBe(false);
  const vtReport = verifyExecution({ execution: valueTreeCycle });
  expect(vtReport.ok).toBe(false);
  expect(
    vtReport.diagnostics.some((d) => d.code === 'METHOD_FORMULA_MISMATCH'),
  ).toBe(true);

  const { payload: checkCycle, loc } = makeMethodExecution();
  checkCycle.methods[0].checks[0].nodes = [
    {
      key: 'k0',
      location: loc,
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.not' },
      funcArgs: [{ key: 'k0' }],
    },
  ];
  expect(ExecutionPayloadSchema.safeParse(checkCycle).success).toBe(false);
  const ckReport = verifyExecution({ execution: checkCycle });
  expect(ckReport.ok).toBe(false);
  expect(
    ckReport.diagnostics.some((d) => d.code === 'INVALID_METHOD_FORMULA'),
  ).toBe(true);
  expect(() =>
    deriveApplicability(valueTreeCycle as unknown as ExecutionPayload),
  ).not.toThrow();
});

test('ST-13: Object.prototype operator names return structured failures without throwing', () => {
  for (const op of ['hasOwnProperty', 'valueOf', 'toString', 'constructor']) {
    const nodes = [
      {
        key: 'k0',
        mode: 'FUNCTION',
        funcSpec: { id: op },
        funcArgs: [{ key: 'k1' }, { key: 'k2' }],
      },
      {
        key: 'k1',
        mode: 'LITERAL',
        literal: { kind: 'number', numericKind: 'int', value: 1 },
      },
      {
        key: 'k2',
        mode: 'LITERAL',
        literal: { kind: 'number', numericKind: 'int', value: 2 },
      },
    ];
    expect(reproducePredicate(nodes, 'k0', new Map())).toBeUndefined();
    expect(reproduceBranches(nodes, 'k0', new Map())).toEqual([]);
    expect(usedReferenceNames(nodes, 'k0', new Map())).toEqual([]);
    expect(branchLabel(nodes, new Map(), 'k0')).toBe(`${op}(1, 2)`);

    const { payload, loc } = makeMethodExecution();
    payload.methods[0].checks[0].nodes = [
      {
        key: 'k0',
        location: loc,
        mode: 'FUNCTION',
        funcSpec: { id: op },
        funcArgs: [{ key: 'k1' }, { key: 'k2' }],
      },
      {
        key: 'k1',
        location: loc,
        mode: 'LITERAL',
        draft: '1',
        literal: { kind: 'number', numericKind: 'int', value: 1 },
      },
      {
        key: 'k2',
        location: loc,
        mode: 'LITERAL',
        draft: '2',
        literal: { kind: 'number', numericKind: 'int', value: 2 },
      },
    ];
    expect(ExecutionPayloadSchema.safeParse(payload).success).toBe(false);
    const report = verifyExecution({ execution: payload });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.some((d) => d.code === 'INVALID_METHOD_FORMULA'),
    ).toBe(true);
  }
});

test('unified branch evaluator validates arity and handles GIVEN_PARAMETER consistently', () => {
  const num = (key: string, value: number) => ({
    key,
    mode: 'LITERAL',
    literal: { kind: 'number', numericKind: 'int', value },
  });
  const cmp = (key: string, op: string, args: string[]) => ({
    key,
    mode: 'FUNCTION',
    funcSpec: { id: op },
    funcArgs: args.map((argKey) => ({ key: argKey })),
  });

  // Invalid arity for comparisons, logical operators, and conditionals returns undefined.
  expect(
    reproducePredicate([cmp('r', 'fg.lt', ['a']), num('a', 1)], 'r', new Map()),
  ).toBeUndefined();
  expect(
    reproducePredicate(
      [
        cmp('r', 'fg.lt', ['a', 'b', 'c']),
        num('a', 1),
        num('b', 2),
        num('c', 3),
      ],
      'r',
      new Map(),
    ),
  ).toBeUndefined();
  expect(
    reproducePredicate(
      [
        cmp('r', 'fg.and', ['c1']),
        cmp('c1', 'fg.lt', ['a', 'b']),
        num('a', 1),
        num('b', 2),
      ],
      'r',
      new Map(),
    ),
  ).toBeUndefined();
  expect(
    reproducePredicate(
      [
        cmp('r', 'fg.not', ['c1', 'c2']),
        cmp('c1', 'fg.lt', ['a', 'b']),
        cmp('c2', 'fg.gt', ['b', 'a']),
        num('a', 1),
        num('b', 2),
      ],
      'r',
      new Map(),
    ),
  ).toBeUndefined();
  expect(
    reproducePredicate(
      [
        cmp('r', 'fg.xor', ['c1']),
        cmp('c1', 'fg.lt', ['a', 'b']),
        num('a', 1),
        num('b', 2),
      ],
      'r',
      new Map(),
    ),
  ).toBeUndefined();
  expect(
    reproduceBranches(
      [
        cmp('r', 'fg.cnd', ['c1', 'a']),
        cmp('c1', 'fg.lt', ['a', 'b']),
        num('a', 1),
        num('b', 2),
      ],
      'r',
      new Map(),
    ),
  ).toBeUndefined();
  expect(
    usedReferenceNames([cmp('r', 'fg.lt', ['a']), num('a', 1)], 'r', new Map()),
  ).toBeUndefined();

  // GIVEN_PARAMETER evaluates and records dependencies consistently across reference helpers.
  const givenNodes = [
    cmp('r', 'fg.gt', ['p', 'z']),
    { key: 'p', mode: 'GIVEN_PARAMETER', parameter: 'width' },
    num('z', 0),
  ];
  expect(
    reproducePredicate(
      givenNodes,
      'r',
      new Map([['width', 5]]),
      new Map([['width', 'int']]),
    ),
  ).toEqual({ value: true, usedKeys: ['p', 'r', 'z'] });
  expect(
    usedReferenceNames(
      givenNodes,
      'r',
      new Map([['width', 5]]),
      new Map([['width', 'int']]),
    ),
  ).toEqual(['width']);
  expect(referencedReferenceNames(givenNodes, 'r')).toEqual(['width']);
  // CSO symbol-ID evaluators reject GIVEN_PARAMETER nodes (matching evaluate.ts).
  expect(usedSymbolIds(givenNodes, 'r', new Map())).toBeUndefined();
  expect(
    reproduceBranches(
      [{ key: 'p', mode: 'GIVEN_PARAMETER', parameter: 'width' }],
      'p',
      new Map(),
    ),
  ).toBeUndefined();
});

test('branchLabel renders function calls cleanly without leaking fg. prefixes and ExecutionPayloadSchema accepts both clean and legacy labels', () => {
  const glyphs = new Map([
    ['x', 'x_{in}'],
    ['a', 'a_{1}'],
    ['b', 'b_{2}'],
  ]);
  const nodes = [
    {
      key: 'sqrt',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.sqrt' },
      funcArgs: [{ key: 'x' }],
    },
    {
      key: 'abs',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.abs' },
      funcArgs: [{ key: 'x' }],
    },
    {
      key: 'min',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.min' },
      funcArgs: [{ key: 'a' }, { key: 'b' }],
    },
    {
      key: 'pi',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.pi' },
      funcArgs: [],
    },
    {
      key: 'nested',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.add' },
      funcArgs: [{ key: 'sqrt' }, { key: 'min' }],
    },
    {
      key: 'custom',
      mode: 'FUNCTION',
      funcSpec: { id: 'fg.custom' },
      funcArgs: [{ key: 'x' }],
    },
    { key: 'x', mode: 'SYMBOL', ref: { kind: 'name', name: 'x' } },
    { key: 'a', mode: 'GIVEN_PARAMETER', parameter: 'a' },
    { key: 'b', mode: 'SYMBOL', ref: { kind: 'name', name: 'b' } },
  ];

  expect(branchLabel(nodes, glyphs, 'sqrt')).toBe('sqrt(x_{in})');
  expect(branchLabel(nodes, glyphs, 'abs')).toBe('abs(x_{in})');
  expect(branchLabel(nodes, glyphs, 'min')).toBe('min(a_{1}, b_{2})');
  expect(branchLabel(nodes, glyphs, 'pi')).toBe('pi');
  expect(branchLabel(nodes, glyphs, 'nested')).toBe(
    '(sqrt(x_{in}) + min(a_{1}, b_{2}))',
  );
  expect(branchLabel(nodes, glyphs, 'custom')).toBe('custom(x_{in})');

  // Verify ExecutionPayloadSchema accepts both clean (`sqrt(...)`) and legacy Python (`fg.sqrt(...)`) labels,
  // while still rejecting tampered labels.
  const { payload, loc } = makeMethodExecution();
  const sqrtNodeSymbolic = {
    key: 'sq',
    location: loc,
    mode: 'FUNCTION' as const,
    funcSpec: { id: 'fg.sqrt' },
    funcArgs: [{ key: 'p2' }],
  };
  const sqrtNodeCaptured = {
    key: 'sq',
    mode: 'FUNCTION' as const,
    funcSpec: { id: 'fg.sqrt' },
    funcArgs: [{ key: 'p2' }],
    result: {
      kind: 'number' as const,
      numericKind: 'float' as const,
      value: Math.sqrt(2e11),
    },
  };
  const outQty = payload.methods[0].quantities[1];
  const outQtyRoot = outQty.nodes[0];
  if (!outQtyRoot || !('funcArgs' in outQtyRoot) || !outQtyRoot.funcArgs) {
    throw new Error('missing out quantity root funcArgs');
  }
  outQtyRoot.funcArgs[1].key = 'sq';
  outQty.nodes.push(sqrtNodeSymbolic as never);
  const outSym = payload.cso.sections[1].items[1];
  if (outSym?.kind !== 'symbol') throw new Error('missing out symbol');
  const outSymRoot = outSym.symbol.valueTree.nodes[0];
  if (!outSymRoot || !('funcArgs' in outSymRoot) || !outSymRoot.funcArgs) {
    throw new Error('missing out symbol root funcArgs');
  }
  outSymRoot.funcArgs[1].key = 'sq';
  outSym.symbol.valueTree.nodes.push(sqrtNodeCaptured as never);
  outSym.symbol.valueTree.result.value = Math.sqrt(2e11);
  payload.observations[1].value = Math.sqrt(2e11);
  payload.authoring.outputs[1].value = Math.sqrt(2e11);
  payload.branchOutcomes[0].usedKeys = [
    'o0',
    'p0',
    'p1',
    'p2',
    'p3',
    'p4',
    'sq',
  ];

  const withCleanLabel = structuredClone(payload);
  withCleanLabel.branchOutcomes[0].label = 'sqrt(v_{in})';
  expect(ExecutionPayloadSchema.safeParse(withCleanLabel).success).toBe(true);

  const withLegacyLabel = structuredClone(payload);
  withLegacyLabel.branchOutcomes[0].label = 'fg.sqrt(v_{in})';
  expect(ExecutionPayloadSchema.safeParse(withLegacyLabel).success).toBe(true);

  const withTamperedLabel = structuredClone(payload);
  withTamperedLabel.branchOutcomes[0].label = 'abs(v_{in})';
  const tamperedResult = ExecutionPayloadSchema.safeParse(withTamperedLabel);
  expect(tamperedResult.success).toBe(false);
});
