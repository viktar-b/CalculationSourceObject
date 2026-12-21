import { expect, test } from 'vitest';
import { namespacedId, sourceClosureHash } from '../src/contracts/common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
} from '../src/contracts/execution.ts';
import {
  applicabilityConditionKey,
  deriveApplicability,
} from '../src/semantics/applicability.ts';
import { tableOutcomeRows } from '../src/semantics/table-outcomes.ts';
import { verifyExecution } from '../src/verification/verify.ts';

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});

const symId = (invocationId: string, localId: string) =>
  namespacedId('symbol', invocationId, localId);

const numNode = (
  key: string,
  value: number,
  numericKind: 'int' | 'float' = 'float',
) => ({
  key,
  mode: 'LITERAL' as const,
  literal: { kind: 'number' as const, value, numericKind },
});

const cmpPredicate = (
  name: string,
  op: 'fg.lt' | 'fg.le' | 'fg.gt' | 'fg.ge',
  bound: number,
  moduleId = 'm.cso.py',
) => [
  {
    key: 'p0',
    location: span(moduleId, 5),
    mode: 'FUNCTION' as const,
    funcSpec: { id: op },
    funcArgs: [{ key: 'p1' }, { key: 'p2' }],
  },
  {
    key: 'p1',
    location: span(moduleId, 5),
    mode: 'SYMBOL' as const,
    ref: { kind: 'name' as const, name },
  },
  {
    key: 'p2',
    location: span(moduleId, 5),
    mode: 'LITERAL' as const,
    draft: String(bound),
    literal: {
      kind: 'number' as const,
      value: bound,
      numericKind: 'float' as const,
    },
  },
];

const symbolItem = (
  id: string,
  value: number,
  nodes: readonly object[],
  rootKey = 'n0',
  numericKind: 'int' | 'float' = 'float',
) => ({
  kind: 'symbol' as const,
  symbol: {
    id,
    glyph: id,
    unit: 'm',
    valueTree: {
      rootKey,
      result: { kind: 'number' as const, value, numericKind },
      nodes,
    },
  },
});

const addFormula = (refId: string, delta: number, value: number) => [
  {
    key: 'n0',
    mode: 'FUNCTION' as const,
    funcSpec: { id: 'fg.add' },
    funcArgs: [{ key: 'n1' }, { key: 'n2' }],
    result: { kind: 'number' as const, value, numericKind: 'float' as const },
  },
  { key: 'n1', mode: 'SYMBOL' as const, symbol: { id: refId } },
  numNode('n2', delta),
];

const inputDef = (
  invocationId: string,
  name: string,
  parameterName = name,
) => ({
  kind: 'input' as const,
  symbolId: symId(invocationId, name),
  localId: name,
  variableName: name,
  definitionLocation: span('m.cso.py', 2),
  givenSource: { kind: 'parameter' as const, parameterName },
});

const formulaDef = (invocationId: string, name: string, rootKey = 'n0') => ({
  kind: 'formula' as const,
  symbolId: symId(invocationId, name),
  localId: name,
  variableName: name,
  definitionLocation: span('m.cso.py', 3),
  address: { symbolId: symId(invocationId, name), nodeKey: rootKey },
});

const callerBinding = (parameterName: string, symbolId: string) => ({
  kind: 'callerSymbol' as const,
  parameterName,
  parameterLocation: span('m.cso.py', 1),
  callerLocation: span('m.cso.py', 10),
  source: { symbolId, nodeKey: 'n0' },
});

const literalBinding = (parameterName: string, value: number) => ({
  kind: 'callerLiteral' as const,
  parameterName,
  parameterLocation: span('m.cso.py', 1),
  callerLocation: span('m.cso.py', 10),
  value,
  numericKind: 'float' as const,
});

const makeAuthoringGivenPayload = (
  rootMode: 'LITERAL' | 'SYMBOL',
  wrongRef = false,
) => {
  const mod = 'calc.cso.py';
  const hash = 'a'.repeat(64);
  const wId = symId('root', 'w');
  const otherId = symId('root', 'other');
  const aId = symId('root/child', 'a');
  const outId = symId('root/child', 'out');
  const rootSec = namespacedId('section', 'root', 's');
  const childSec = namespacedId('section', 'root/child', 's');
  const childInputNode =
    rootMode === 'LITERAL'
      ? numNode('n1', -1, 'float')
      : {
          key: 'n1',
          mode: 'SYMBOL' as const,
          symbol: { id: wrongRef ? otherId : wId },
        };

  return {
    cso: {
      schemaVersion: '1.0.0' as const,
      title: 'Given',
      source: { id: 'given', metadata: {} },
      rootSectionIds: [rootSec],
      sections: [
        {
          id: rootSec,
          title: 'Root',
          items: [
            {
              kind: 'symbol' as const,
              symbol: {
                id: wId,
                glyph: 'w',
                unit: 'm',
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number' as const,
                    value: -1,
                    numericKind: 'float' as const,
                  },
                  nodes: [numNode('n1', -1, 'float')],
                },
              },
            },
            {
              kind: 'symbol' as const,
              symbol: {
                id: otherId,
                glyph: 'q',
                unit: 'm',
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number' as const,
                    value: -1,
                    numericKind: 'float' as const,
                  },
                  nodes: [numNode('n1', -1, 'float')],
                },
              },
            },
            { kind: 'section' as const, id: childSec },
          ],
        },
        {
          id: childSec,
          title: 'Child',
          items: [
            {
              kind: 'symbol' as const,
              symbol: {
                id: aId,
                glyph: 'a_{child}',
                unit: 'm',
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number' as const,
                    value: -1,
                    numericKind: 'float' as const,
                  },
                  nodes: [childInputNode],
                },
              },
            },
            {
              kind: 'symbol' as const,
              symbol: {
                id: outId,
                glyph: 'o_{child}',
                unit: 'm',
                valueTree: {
                  rootKey: 'n0',
                  result: {
                    kind: 'number' as const,
                    value: 9,
                    numericKind: 'float' as const,
                  },
                  nodes: addFormula(aId, 10, 9),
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
          invocationId: 'root',
          parameterName: 'w',
          symbolId: wId,
          numericType: 'float' as const,
          unit: 'm',
          location: span(mod, 1),
          origin: { kind: 'local' as const },
        },
        {
          invocationId: 'root',
          parameterName: 'other',
          symbolId: otherId,
          numericType: 'float' as const,
          unit: 'm',
          location: span(mod, 2),
          origin: { kind: 'local' as const },
        },
        {
          invocationId: 'root/child',
          parameterName: 'v',
          symbolId: aId,
          numericType: 'float' as const,
          unit: 'm',
          location: span(mod, 6),
          origin: { kind: 'local' as const },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: outId,
          source: {
            kind: 'output' as const,
            invocationId: 'root/child',
            outputName: 'out',
          },
          location: span(mod, 4),
        },
        {
          invocationId: 'root/child',
          name: 'out',
          symbolId: outId,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: span(mod, 8),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: outId,
          value: 9,
          numericKind: 'float' as const,
          source: {
            kind: 'output' as const,
            invocationId: 'root/child',
            outputName: 'out',
          },
          location: span(mod, 4),
        },
        {
          invocationId: 'root/child',
          name: 'out',
          symbolId: outId,
          value: 9,
          numericKind: 'float' as const,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: span(mod, 8),
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'main',
      sourceHash: hash,
      invocationId: 'root' as const,
      resolvedInputs: { w: -1, other: -1 },
      resolvedInputKinds: { w: 'float' as const, other: 'float' as const },
    },
    sourceManifest: [{ moduleId: mod, sha256: hash }],
    sourceClosureHash: sourceClosureHash([{ moduleId: mod, sha256: hash }]),
    invocations: [
      {
        id: 'root' as const,
        moduleId: mod,
        function: 'main',
        resolvedInputs: { w: -1, other: -1 },
        resolvedInputKinds: { w: 'float' as const, other: 'float' as const },
        inputBindings: [
          {
            kind: 'entrySupplied' as const,
            parameterName: 'w',
            parameterLocation: span(mod, 1),
            value: -1,
            numericKind: 'float' as const,
          },
          {
            kind: 'entrySupplied' as const,
            parameterName: 'other',
            parameterLocation: span(mod, 2),
            value: -1,
            numericKind: 'float' as const,
          },
        ],
        symbols: [
          {
            kind: 'input' as const,
            symbolId: wId,
            localId: 'w',
            variableName: 'w',
            definitionLocation: span(mod, 1),
            givenSource: { kind: 'parameter' as const, parameterName: 'w' },
          },
          {
            kind: 'input' as const,
            symbolId: otherId,
            localId: 'other',
            variableName: 'other',
            definitionLocation: span(mod, 2),
            givenSource: { kind: 'parameter' as const, parameterName: 'other' },
          },
        ],
      },
      {
        id: 'root/child',
        parentInvocationId: 'root',
        callBindingName: 'child',
        callSite: span(mod, 3),
        moduleId: mod,
        function: 'inner',
        resolvedInputs: { v: -1 },
        resolvedInputKinds: { v: 'float' as const },
        inputBindings: [
          {
            kind: 'callerSymbol' as const,
            parameterName: 'v',
            parameterLocation: span(mod, 6),
            callerLocation: span(mod, 3),
            source: { symbolId: wId, nodeKey: 'n1' },
          },
        ],
        symbols: [
          {
            kind: 'input' as const,
            symbolId: aId,
            localId: 'a',
            variableName: 'a',
            definitionLocation: span(mod, 7),
            givenSource: { kind: 'parameter' as const, parameterName: 'v' },
          },
          {
            kind: 'formula' as const,
            symbolId: outId,
            localId: 'out',
            variableName: 'out',
            definitionLocation: span(mod, 8),
            address: { symbolId: outId, nodeKey: 'n0' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: wId,
        invocationId: 'root',
        kind: 'input' as const,
        definitionLocation: span(mod, 1),
        value: -1,
        numericKind: 'float' as const,
      },
      {
        symbolId: otherId,
        invocationId: 'root',
        kind: 'input' as const,
        definitionLocation: span(mod, 2),
        value: -1,
        numericKind: 'float' as const,
      },
      {
        symbolId: aId,
        invocationId: 'root/child',
        kind: 'input' as const,
        definitionLocation: span(mod, 7),
        value: -1,
        numericKind: 'float' as const,
      },
      {
        symbolId: outId,
        invocationId: 'root/child',
        kind: 'formula' as const,
        definitionLocation: span(mod, 8),
        value: 9,
        numericKind: 'float' as const,
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  };
};

test('ST-04: parameter-targeted helper applicability stays scoped to the failing invocation and its descendants', () => {
  const wId = symId('root/c', 'w');
  const ownId = symId('root/c', 'own');
  const depId = symId('root/c', 'dep');
  const haOutId = symId('root/c/a', 'r');
  const hcOutId = symId('root/c/a/sub', 'r');
  const hbOutId = symId('root/c/b', 'r');
  const childExtOutId = symId('root/c/a/ext', 'out');
  const siblingExtOutId = symId('root/c/ext', 'out');
  const literalXId = symId('root/lit', 'x');
  const literalOutId = symId('root/lit', 'r');

  const payload = {
    cso: {
      schemaVersion: '1.3.0',
      title: 'Scope',
      source: { id: 'scope', metadata: {} },
      rootSectionIds: ['s'],
      sections: [
        {
          id: 's',
          title: 'S',
          items: [
            symbolItem(wId, 15, [numNode('n0', 15)]),
            symbolItem(haOutId, 16, addFormula(wId, 1, 16)),
            symbolItem(hcOutId, 20, addFormula(wId, 5, 20)),
            symbolItem(hbOutId, 17, addFormula(wId, 2, 17)),
            symbolItem(ownId, 45, addFormula(wId, 30, 45)),
            symbolItem(depId, 17, addFormula(haOutId, 1, 17)),
            symbolItem(childExtOutId, 15, [numNode('n0', 15)]),
            symbolItem(siblingExtOutId, 15, [numNode('n0', 15)]),
            symbolItem(literalXId, 15, [numNode('n0', 15)]),
            symbolItem(literalOutId, 16, addFormula(literalXId, 1, 16)),
          ],
        },
      ],
    },
    authoring: {
      version: '2',
      parameters: [],
      uses: [],
      outputDeclarations: [],
      outputs: [
        {
          invocationId: 'root/c/a',
          name: 'r',
          symbolId: haOutId,
          value: 16,
          numericKind: 'float',
        },
        {
          invocationId: 'root/c/b',
          name: 'r',
          symbolId: hbOutId,
          value: 17,
          numericKind: 'float',
        },
        {
          invocationId: 'root/c/a/sub',
          name: 'r',
          symbolId: hcOutId,
          value: 20,
          numericKind: 'float',
        },
      ],
    },
    invocations: [
      {
        id: 'root',
        moduleId: 'm.cso.py',
        function: 'cmp',
        resolvedInputs: {},
        inputBindings: [],
        symbols: [],
      },
      {
        id: 'root/c',
        parentInvocationId: 'root',
        callBindingName: 'c',
        moduleId: 'm.cso.py',
        function: 'sp',
        resolvedInputs: { w: 15 },
        resolvedInputKinds: { w: 'float' },
        inputBindings: [literalBinding('w', 15)],
        symbols: [
          inputDef('root/c', 'w'),
          formulaDef('root/c', 'own'),
          formulaDef('root/c', 'dep'),
        ],
      },
      {
        id: 'root/c/a',
        parentInvocationId: 'root/c',
        callBindingName: 'a',
        moduleId: 'm.cso.py',
        function: 'ha',
        resolvedInputs: { x: 15 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [callerBinding('x', wId)],
        symbols: [formulaDef('root/c/a', 'r')],
      },
      {
        id: 'root/c/a/sub',
        parentInvocationId: 'root/c/a',
        callBindingName: 'sub',
        moduleId: 'm.cso.py',
        function: 'hc',
        resolvedInputs: { z: 15 },
        resolvedInputKinds: { z: 'float' },
        inputBindings: [callerBinding('z', wId)],
        symbols: [formulaDef('root/c/a/sub', 'r')],
      },
      {
        id: 'root/c/a/ext',
        parentInvocationId: 'root/c/a',
        callBindingName: 'ext',
        moduleId: 'm.cso.py',
        function: 'ext',
        resolvedInputs: { u: 15 },
        resolvedInputKinds: { u: 'float' },
        inputBindings: [callerBinding('u', wId)],
        symbols: [
          {
            kind: 'externalResult',
            symbolId: childExtOutId,
            localId: 'out',
            variableName: 'out',
            definitionLocation: span('m.cso.py', 4),
            externalCallId: 'root/c/a/ext',
            outputName: 'out',
          },
        ],
      },
      {
        id: 'root/c/b',
        parentInvocationId: 'root/c',
        callBindingName: 'b',
        moduleId: 'm.cso.py',
        function: 'hb',
        resolvedInputs: { y: 15 },
        resolvedInputKinds: { y: 'float' },
        inputBindings: [callerBinding('y', wId)],
        symbols: [formulaDef('root/c/b', 'r')],
      },
      {
        id: 'root/c/ext',
        parentInvocationId: 'root/c',
        callBindingName: 'ext',
        moduleId: 'm.cso.py',
        function: 'ext',
        resolvedInputs: { u: 15 },
        resolvedInputKinds: { u: 'float' },
        inputBindings: [callerBinding('u', wId)],
        symbols: [
          {
            kind: 'externalResult',
            symbolId: siblingExtOutId,
            localId: 'out',
            variableName: 'out',
            definitionLocation: span('m.cso.py', 4),
            externalCallId: 'root/c/ext',
            outputName: 'out',
          },
        ],
      },
      {
        id: 'root/lit',
        parentInvocationId: 'root',
        callBindingName: 'lit',
        moduleId: 'm.cso.py',
        function: 'ha',
        resolvedInputs: { x: 15 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [literalBinding('x', 15)],
        symbols: [inputDef('root/lit', 'x'), formulaDef('root/lit', 'r')],
      },
    ],
    externalCalls: [
      {
        id: 'root/c/a/ext',
        inputs: [{ name: 'u', symbolId: wId }],
        outputs: [{ name: 'out', symbolId: childExtOutId }],
      },
      {
        id: 'root/c/ext',
        inputs: [{ name: 'u', symbolId: wId }],
        outputs: [{ name: 'out', symbolId: siblingExtOutId }],
      },
    ],
    methods: [
      {
        id: 'm_sp',
        moduleId: 'm.cso.py',
        function: 'sp',
        checks: [],
        applicability: [],
        helpers: [
          {
            id: 'm_ha',
            moduleId: 'm.cso.py',
            function: 'ha',
            checks: [
              {
                id: 'ck_a',
                targets: ['x'],
                explanation: 'HA check',
                nodes: cmpPredicate('x', 'fg.lt', 20),
              },
            ],
            applicability: [
              {
                id: 'lim_a',
                targets: ['x'],
                explanation: 'HA requires x < 10',
                nodes: cmpPredicate('x', 'fg.lt', 10),
              },
            ],
            helpers: [
              {
                id: 'm_hc',
                moduleId: 'm.cso.py',
                function: 'hc',
                checks: [
                  {
                    id: 'ck_c',
                    targets: ['r'],
                    explanation: 'HC check',
                    nodes: cmpPredicate('r', 'fg.lt', 30),
                  },
                ],
                applicability: [
                  {
                    id: 'lim_c',
                    targets: ['z'],
                    explanation: 'HC requires z > 0',
                    nodes: cmpPredicate('z', 'fg.gt', 0),
                  },
                ],
                helpers: [],
              },
            ],
          },
          {
            id: 'm_hb',
            moduleId: 'm.cso.py',
            function: 'hb',
            checks: [
              {
                id: 'ck_b',
                targets: ['r'],
                explanation: 'HB check',
                nodes: cmpPredicate('r', 'fg.lt', 50),
              },
            ],
            applicability: [
              {
                id: 'lim_b',
                targets: ['y'],
                explanation: 'HB requires y < 100',
                nodes: cmpPredicate('y', 'fg.lt', 100),
              },
            ],
            helpers: [],
          },
        ],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId: 'm_ha',
        invocationId: 'root/c/a',
        applicabilityId: 'lim_a',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_hc',
        invocationId: 'root/c/a/sub',
        applicabilityId: 'lim_c',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_hb',
        invocationId: 'root/c/b',
        applicabilityId: 'lim_b',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_ha',
        invocationId: 'root/lit',
        applicabilityId: 'lim_a',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
  } as unknown as ExecutionPayload;

  const derived = deriveApplicability(payload);

  expect(derived.reasonsBySymbolId.get(wId)).toBeUndefined();
  expect(derived.reasonsBySymbolId.get(ownId)).toBeUndefined();
  expect(derived.reasonsBySymbolId.get(hbOutId)).toBeUndefined();
  expect(derived.reasonsBySymbolId.get(siblingExtOutId)).toBeUndefined();
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/c/b', 'ck_b')),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c/b', 'lim_b'),
    ),
  ).toBeUndefined();

  expect(derived.reasonsBySymbolId.get(haOutId)).toEqual([
    'HA requires x < 10',
  ]);
  expect(derived.reasonsBySymbolId.get(hcOutId)).toEqual([
    'HA requires x < 10',
  ]);
  expect(derived.reasonsBySymbolId.get(childExtOutId)).toEqual([
    'HA requires x < 10',
  ]);
  expect(derived.reasonsBySymbolId.get(depId)).toEqual(['HA requires x < 10']);
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/c/a', 'ck_a')),
  ).toEqual(['HA requires x < 10']);
  expect(
    derived.reasonsByCheck.get(
      applicabilityConditionKey('root/c/a/sub', 'ck_c'),
    ),
  ).toEqual(['HA requires x < 10']);
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c/a/sub', 'lim_c'),
    ),
  ).toEqual(['HA requires x < 10']);

  expect(derived.reasonsBySymbolId.get(literalXId)).toEqual([
    'HA requires x < 10',
  ]);
  expect(derived.reasonsBySymbolId.get(literalOutId)).toEqual([
    'HA requires x < 10',
  ]);
});

test('ST-04: sibling table cases sharing a caller input symbol do not contaminate each other', () => {
  const sharedId = symId('root', 'w');
  const c1Out = symId('root/c1', 'r');
  const c2Out = symId('root/c2', 'r');
  const payload = {
    cso: {
      schemaVersion: '1.3.0',
      title: 'Cases',
      source: { id: 'cases', metadata: {} },
      rootSectionIds: ['s'],
      sections: [
        {
          id: 's',
          title: 'S',
          items: [
            symbolItem(sharedId, 15, [numNode('n0', 15)]),
            symbolItem(c1Out, 16, addFormula(sharedId, 1, 16)),
            symbolItem(c2Out, 17, addFormula(sharedId, 2, 17)),
          ],
        },
      ],
    },
    invocations: [
      {
        id: 'root',
        moduleId: 'm.cso.py',
        function: 'cmp',
        resolvedInputs: { w: 15 },
        inputBindings: [],
        symbols: [inputDef('root', 'w')],
      },
      {
        id: 'root/c1',
        parentInvocationId: 'root',
        callBindingName: 'c1',
        moduleId: 'm.cso.py',
        function: 'ha',
        resolvedInputs: { x: 15 },
        inputBindings: [callerBinding('x', sharedId)],
        symbols: [formulaDef('root/c1', 'r')],
      },
      {
        id: 'root/c2',
        parentInvocationId: 'root',
        callBindingName: 'c2',
        moduleId: 'm.cso.py',
        function: 'hb',
        resolvedInputs: { y: 15 },
        inputBindings: [callerBinding('y', sharedId)],
        symbols: [formulaDef('root/c2', 'r')],
      },
    ],
    methods: [
      {
        id: 'm_ha',
        moduleId: 'm.cso.py',
        function: 'ha',
        content: [],
        applicability: [
          {
            id: 'lim_a',
            targets: ['x'],
            explanation: 'HA requires x < 10',
            predicateText: 'x < 10',
            nodes: cmpPredicate('x', 'fg.lt', 10),
          },
        ],
        helpers: [],
      },
      {
        id: 'm_hb',
        moduleId: 'm.cso.py',
        function: 'hb',
        content: [],
        applicability: [
          {
            id: 'lim_b',
            targets: ['y'],
            explanation: 'HB requires y < 100',
            predicateText: 'y < 100',
            nodes: cmpPredicate('y', 'fg.lt', 100),
          },
        ],
        helpers: [],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId: 'm_ha',
        invocationId: 'root/c1',
        applicabilityId: 'lim_a',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_hb',
        invocationId: 'root/c2',
        applicabilityId: 'lim_b',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
  } as unknown as ExecutionPayload;

  const derived = deriveApplicability(payload);
  expect(derived.reasonsBySymbolId.get(sharedId)).toBeUndefined();
  expect(derived.reasonsBySymbolId.get(c1Out)).toEqual(['HA requires x < 10']);
  expect(derived.reasonsBySymbolId.get(c2Out)).toBeUndefined();
  const rowsB = tableOutcomeRows(payload, {
    id: 'tb',
    methodId: 'm_hb',
    cases: [{ heading: 'B', invocationId: 'root/c2' }],
  } as never);
  expect(rowsB[0]?.cells[0]?.results[0]).toEqual({
    invocationId: 'root/c2',
    value: true,
  });
});

test('ST-55A: passing sibling applicable rows stay applicable while upstream inapplicability still propagates', () => {
  const xId = symId('root/c', 'x');
  const zId = symId('root/c', 'z');
  const sharedId = symId('root/c', 's');
  const subX = 'x';
  const subResId = symId('root/c/sub', 'res');
  const payload = {
    cso: {
      schemaVersion: '1.3.0',
      title: 'Siblings',
      source: { id: 'sib', metadata: {} },
      rootSectionIds: ['s'],
      sections: [
        {
          id: 's',
          title: 'S',
          items: [
            symbolItem(xId, 20, [numNode('n0', 20)]),
            symbolItem(zId, 40, addFormula(xId, 20, 40)),
            symbolItem(sharedId, -1, [numNode('n0', -1)]),
            symbolItem(subResId, -1, addFormula(sharedId, 0, -1)),
          ],
        },
      ],
    },
    invocations: [
      {
        id: 'root',
        moduleId: 'm.cso.py',
        function: 'main',
        resolvedInputs: {},
        inputBindings: [],
        symbols: [],
      },
      {
        id: 'root/c',
        parentInvocationId: 'root',
        callBindingName: 'c',
        moduleId: 'm.cso.py',
        function: 'child',
        resolvedInputs: { x: 20, s: -1 },
        resolvedInputKinds: { x: 'float', s: 'float' },
        inputBindings: [literalBinding('x', 20), literalBinding('s', -1)],
        symbols: [
          inputDef('root/c', 'x'),
          formulaDef('root/c', 'z'),
          inputDef('root/c', 's'),
        ],
      },
      {
        id: 'root/c/sub',
        parentInvocationId: 'root/c',
        callBindingName: 'sub',
        moduleId: 'm.cso.py',
        function: 'sub',
        resolvedInputs: { x: -1 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [callerBinding(subX, sharedId)],
        symbols: [formulaDef('root/c/sub', 'res')],
      },
    ],
    methods: [
      {
        id: 'm_child',
        moduleId: 'm.cso.py',
        function: 'child',
        content: [{ kind: 'call', helperId: 'm_sub', binding: 'sub' }],
        checks: [
          {
            id: 'ck_z',
            targets: ['z'],
            explanation: 'Check z',
            predicateText: 'z < 100',
            nodes: cmpPredicate('z', 'fg.lt', 100),
          },
        ],
        applicability: [
          {
            id: 'a1',
            targets: ['z'],
            explanation: 'Lower bound x > 0',
            predicateText: 'x > 0',
            nodes: cmpPredicate('x', 'fg.gt', 0),
          },
          {
            id: 'a2',
            targets: ['z'],
            explanation: 'Upper bound x < 10',
            predicateText: 'x < 10',
            nodes: cmpPredicate('x', 'fg.lt', 10),
          },
          {
            id: 'self_pass',
            targets: ['z'],
            explanation: 'z > 0',
            predicateText: 'z > 0',
            nodes: cmpPredicate('z', 'fg.gt', 0),
          },
          {
            id: 'self_fail',
            targets: ['z'],
            explanation: 'z < 20',
            predicateText: 'z < 20',
            nodes: cmpPredicate('z', 'fg.lt', 20),
          },
        ],
        helpers: [
          {
            id: 'm_sub',
            moduleId: 'm.cso.py',
            function: 'sub',
            content: [],
            applicability: [
              {
                id: 'domain',
                targets: ['x'],
                explanation: 'Width is nonnegative',
                predicateText: 'x >= 0',
                nodes: cmpPredicate('x', 'fg.ge', 0),
              },
              {
                id: 'param_upper',
                targets: ['x'],
                explanation: 'Width is below 10',
                predicateText: 'x < 10',
                nodes: cmpPredicate('x', 'fg.lt', 10),
              },
              {
                id: 'ceiling',
                targets: ['res'],
                explanation: 'Result is below 10',
                predicateText: 'res < 10',
                nodes: cmpPredicate('res', 'fg.lt', 10),
              },
            ],
            helpers: [],
          },
        ],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId: 'm_child',
        invocationId: 'root/c',
        applicabilityId: 'a1',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_child',
        invocationId: 'root/c',
        applicabilityId: 'a2',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_child',
        invocationId: 'root/c',
        applicabilityId: 'self_pass',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_child',
        invocationId: 'root/c',
        applicabilityId: 'self_fail',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_sub',
        invocationId: 'root/c/sub',
        applicabilityId: 'domain',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_sub',
        invocationId: 'root/c/sub',
        applicabilityId: 'param_upper',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
      {
        methodId: 'm_sub',
        invocationId: 'root/c/sub',
        applicabilityId: 'ceiling',
        value: true,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
  } as unknown as ExecutionPayload;

  const derived = deriveApplicability(payload);
  expect(derived.reasonsBySymbolId.get(zId)).toEqual([
    'Upper bound x < 10',
    'z < 20',
  ]);
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/c', 'ck_z')),
  ).toEqual(['Upper bound x < 10', 'z < 20']);
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c', 'a1'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c', 'a2'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c', 'self_pass'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c', 'self_fail'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c/sub', 'domain'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c/sub', 'param_upper'),
    ),
  ).toBeUndefined();
  expect(
    derived.reasonsByApplicability.get(
      applicabilityConditionKey('root/c/sub', 'ceiling'),
    ),
  ).toEqual(['Width is nonnegative']);

  const rows = tableOutcomeRows(payload, {
    id: 't',
    methodId: 'm_child',
    cases: [{ heading: 'A', invocationId: 'root/c' }],
  } as never);
  const byId = new Map(
    rows.map((row) => [row.localId, row.cells[0]?.results[0]]),
  );
  expect(byId.get('a1')).toEqual({ invocationId: 'root/c', value: true });
  expect(byId.get('a2')).toEqual({ invocationId: 'root/c', value: false });
  expect(byId.get('self_pass')).toEqual({
    invocationId: 'root/c',
    value: true,
  });
  expect(byId.get('ceiling')).toMatchObject({
    invocationId: 'root/c/sub',
    value: true,
    reasons: ['Width is nonnegative'],
  });
});

test('ST-08: verifyExecution rejects LITERAL and wrong-symbol roots for callerSymbol inputs while allowing legacy given() SYMBOL roots', () => {
  const valid = ExecutionPayloadSchema.parse(
    makeAuthoringGivenPayload('SYMBOL'),
  );
  const validReport = verifyExecution({ execution: valid });
  expect(validReport.ok, JSON.stringify(validReport.diagnostics)).toBe(true);

  const literalRebind = ExecutionPayloadSchema.parse(
    makeAuthoringGivenPayload('LITERAL'),
  );
  const literalReport = verifyExecution({ execution: literalRebind });
  expect(literalReport.ok).toBe(false);
  expect(
    literalReport.diagnostics.some(
      (item) =>
        item.code === 'SOURCE_VALUE_GRAPH_MISMATCH' &&
        item.symbolId === symId('root/child', 'a'),
    ),
  ).toBe(true);

  const wrongSymbol = ExecutionPayloadSchema.parse(
    makeAuthoringGivenPayload('SYMBOL', true),
  );
  const wrongReport = verifyExecution({ execution: wrongSymbol });
  expect(wrongReport.ok).toBe(false);
  expect(
    wrongReport.diagnostics.some(
      (item) =>
        item.code === 'SOURCE_VALUE_GRAPH_MISMATCH' &&
        item.symbolId === symId('root/child', 'a'),
    ),
  ).toBe(true);
});

test('applicabilityConditionKey avoids delimiter collisions when IDs contain pipe characters', () => {
  expect(applicabilityConditionKey('root/a', 'b|c')).not.toBe(
    applicabilityConditionKey('root/a|b', 'c'),
  );

  const xA = symId('root/a', 'x');
  const xAB = symId('root/a|b', 'x');
  const payload = {
    cso: {
      schemaVersion: '1.3.0',
      title: 'Pipe collision guard',
      source: { id: 'pipe', metadata: {} },
      rootSectionIds: ['s'],
      sections: [
        {
          id: 's',
          title: 'S',
          items: [
            symbolItem(xA, 20, [numNode('n0', 20)]),
            symbolItem(xAB, 5, [numNode('n0', 5)]),
          ],
        },
      ],
    },
    invocations: [
      {
        id: 'root',
        moduleId: 'm.cso.py',
        function: 'main',
        resolvedInputs: {},
        inputBindings: [],
        symbols: [],
      },
      {
        id: 'root/a',
        parentInvocationId: 'root',
        callBindingName: 'a',
        moduleId: 'm.cso.py',
        function: 'f_a',
        resolvedInputs: { x: 20 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [literalBinding('x', 20)],
        symbols: [inputDef('root/a', 'x')],
      },
      {
        id: 'root/a|b',
        parentInvocationId: 'root',
        callBindingName: 'a|b',
        moduleId: 'm.cso.py',
        function: 'f_ab',
        resolvedInputs: { x: 5 },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [literalBinding('x', 5)],
        symbols: [inputDef('root/a|b', 'x')],
      },
    ],
    methods: [
      {
        id: 'm_a',
        moduleId: 'm.cso.py',
        function: 'f_a',
        content: [],
        checks: [
          {
            id: 'b|c',
            targets: ['x'],
            explanation: 'Check A',
            predicateText: 'x < 50',
            nodes: cmpPredicate('x', 'fg.lt', 50),
          },
        ],
        applicability: [
          {
            id: 'lim_a',
            targets: ['x'],
            explanation: 'A requires x < 10',
            predicateText: 'x < 10',
            nodes: cmpPredicate('x', 'fg.lt', 10),
          },
        ],
        helpers: [],
      },
      {
        id: 'm_ab',
        moduleId: 'm.cso.py',
        function: 'f_ab',
        content: [],
        checks: [
          {
            id: 'c',
            targets: ['x'],
            explanation: 'Check AB',
            predicateText: 'x < 50',
            nodes: cmpPredicate('x', 'fg.lt', 50),
          },
        ],
        applicability: [],
        helpers: [],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId: 'm_a',
        invocationId: 'root/a',
        applicabilityId: 'lim_a',
        value: false,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
  } as unknown as ExecutionPayload;

  const derived = deriveApplicability(payload);
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/a', 'b|c')),
  ).toEqual(['A requires x < 10']);
  expect(
    derived.reasonsByCheck.get(applicabilityConditionKey('root/a|b', 'c')),
  ).toBeUndefined();
});
