import { describe, expect, test } from 'vitest';
import {
  namespacedId,
  sourceClosureHash,
} from '../src/contracts/common.ts';
import {
  BoundPreparedDocumentSchema,
  PreparedDocumentSchema,
} from '../src/contracts/document.ts';
import {
  ExecutionPayloadSchema,
  executionBindingFrom,
} from '../src/contracts/execution.ts';
import { scopedGlyph } from '../src/contracts/glyphs.ts';
import { verifyExecution } from '../src/verification/verify.ts';

const hash = 'a'.repeat(64);
const functionIdentity = {
  moduleId: 'calc.cso.py',
  function: 'calc',
  sourceHash: hash,
  revision: hash,
};
const quantity = {
  selectionName: 'y',
  role: 'output' as const,
  glyph: 'y',
  description: 'Y',
  unit: '',
  formulaText: '2',
  symbolId: 'y',
};
const tableItem = (id: string, sourcePlacementId: string) => ({
  kind: 'table' as const,
  id,
  title: 'Cases',
  methodId: 'm1',
  functionIdentity,
  casesAxis: 'columns' as const,
  cases: [],
  groups: [],
  emptyState: 'No cases evaluated' as const,
  replacedSections: [],
  context: [],
  sourcePlacementId,
});
const makeDocument = (tables: ReturnType<typeof tableItem>[]) => ({
  documentVersion: '6' as const,
  title: 'Prepared tables',
  source: {
    kind: 'legacy' as const,
    fixtureId: 'prepared-tables',
    fixtureSha256: hash,
  },
  context: [],
  rootSectionIds: ['root'],
  sections: [
    {
      id: 'root',
      title: 'Root',
      sourcePlacementId: 'sec-root',
      context: [],
      items: [
        {
          kind: 'method' as const,
          id: 'm1',
          title: 'Method',
          functionIdentity,
          quantities: [quantity],
          content: [{ kind: 'quantity' as const, ...quantity }],
          helpers: [],
          symbols: [
            {
              id: 'y',
              glyph: 'y',
              unit: '',
              valueTree: {
                rootKey: 'n1',
                nodes: [
                  {
                    key: 'n1',
                    mode: 'LITERAL' as const,
                    literal: { kind: 'number' as const, value: 2 },
                  },
                ],
              },
            },
          ],
          context: [],
          sourcePlacementId: 'p-method',
        },
        ...tables,
      ],
    },
  ],
  detachedSymbols: [],
  assets: [],
  historicalReviews: [],
});

describe('prepared document table placements', () => {
  test('accepts distinct table placement IDs and rejects duplicate table IDs', () => {
    expect(
      PreparedDocumentSchema.safeParse(
        makeDocument([tableItem('t1', 'p-t1'), tableItem('t2', 'p-t2')]),
      ).success,
    ).toBe(true);

    const duplicate = PreparedDocumentSchema.safeParse(
      makeDocument([tableItem('t1', 'p-t1'), tableItem('t1', 'p-t2')]),
    );
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) {
      expect(duplicate.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['sections', 0, 'items', 2, 'id'],
          params: { diagnosticCode: 'DUPLICATE_DOCUMENT_CONTENT' },
        }),
      );
    }
  });
});

describe('bound prepared document hardening', () => {
  const mod = 'compare.cso.py';
  const loc = (line: number) => ({
    moduleId: mod,
    start: { line, column: 0 },
    end: { line, column: 10 },
  });
  const sourceManifest = [{ moduleId: mod, sha256: hash }];
  const closureHash = sourceClosureHash(sourceManifest);

  const buildLegacyTableFixture = () => {
    const methodId = namespacedId('method', 'root', 'm');
    const tableId = namespacedId('table', 'root', 't');
    const rootSec = namespacedId('section', 'root', 'sec');
    const secA = namespacedId('section', 'root/a', 'sec');
    const secB = namespacedId('section', 'root/b', 'sec');
    const xA = namespacedId('symbol', 'root/a', 'x');
    const yA = namespacedId('symbol', 'root/a', 'y');
    const xB = namespacedId('symbol', 'root/b', 'x');
    const yB = namespacedId('symbol', 'root/b', 'y');
    const inRoot = namespacedId('symbol', 'root', 'seed');

    const cndNodes = (
      xRef: string,
      value: number,
      numLiteral: number,
    ) => ({
      rootKey: 'cnd',
      result: { kind: 'number' as const, numericKind: 'int' as const, value },
      nodes: [
        {
          key: 'cnd',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.cnd' },
          funcArgs: [{ key: 'cond' }, { key: 't_arm' }, { key: 'f_arm' }],
          result: { kind: 'number' as const, numericKind: 'int' as const, value },
        },
        {
          key: 'cond',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.gt' },
          funcArgs: [{ key: 'x_cond' }, { key: 'zero' }],
        },
        {
          key: 'x_cond',
          mode: 'SYMBOL' as const,
          symbol: { id: xRef },
          metadata: { parameterName: 'x', location: loc(3) },
        },
        {
          key: 'zero',
          mode: 'LITERAL' as const,
          draft: '0',
          literal: { kind: 'number' as const, numericKind: 'int' as const, value: 0 },
        },
        {
          key: 't_arm',
          mode: 'SYMBOL' as const,
          symbol: { id: xRef },
          metadata: { parameterName: 'x', location: loc(4) },
        },
        {
          key: 'f_arm',
          mode: 'LITERAL' as const,
          draft: String(numLiteral),
          literal: {
            kind: 'number' as const,
            numericKind: 'int' as const,
            value: numLiteral,
          },
        },
      ],
    });

    const execution = ExecutionPayloadSchema.parse({
      cso: {
        schemaVersion: '1.1.0',
        title: 'Legacy table verification',
        source: { id: 'legacy-table', metadata: {} },
        rootSectionIds: [rootSec],
        sections: [
          {
            id: rootSec,
            title: 'Root',
            metadata: { invocationId: 'root', localId: 'sec', location: loc(1) },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: inRoot,
                  glyph: 's',
                  unit: '',
                  description: 'Seed',
                  metadata: {
                    invocationId: 'root',
                    localId: 'seed',
                    location: loc(1),
                  },
                  valueTree: {
                    rootKey: 's0',
                    result: { kind: 'number', numericKind: 'float', value: 2 },
                    nodes: [
                      {
                        key: 's0',
                        mode: 'LITERAL',
                        literal: { kind: 'number', numericKind: 'float', value: 2 },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'method',
                id: methodId,
                metadata: { invocationId: 'root', localId: 'm', location: loc(6) },
              },
              {
                kind: 'section',
                id: secA,
                metadata: { invocationId: 'root/a', localId: 'sec', location: loc(7) },
              },
              {
                kind: 'section',
                id: secB,
                metadata: { invocationId: 'root/b', localId: 'sec', location: loc(8) },
              },
              {
                kind: 'table',
                id: tableId,
                metadata: { invocationId: 'root', localId: 't', location: loc(9) },
              },
            ],
          },
          {
            id: secA,
            title: 'Case A',
            metadata: { invocationId: 'root/a', localId: 'sec', location: loc(2) },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: xA,
                  glyph: scopedGlyph('x', 'a'),
                  unit: '',
                  description: 'X',
                  valueTree: {
                    rootKey: 'x0',
                    result: { kind: 'number', numericKind: 'int', value: 5 },
                    nodes: [
                      {
                        key: 'x0',
                        mode: 'LITERAL',
                        literal: { kind: 'number', numericKind: 'int', value: 5 },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: yA,
                  glyph: scopedGlyph('y', 'a'),
                  unit: '',
                  description: 'Y',
                  valueTree: cndNodes(xA, 5, 1),
                },
              },
            ],
          },
          {
            id: secB,
            title: 'Case B',
            metadata: { invocationId: 'root/b', localId: 'sec', location: loc(2) },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: xB,
                  glyph: scopedGlyph('x', 'b'),
                  unit: '',
                  description: 'X',
                  valueTree: {
                    rootKey: 'x0',
                    result: { kind: 'number', numericKind: 'int', value: -2 },
                    nodes: [
                      {
                        key: 'x0',
                        mode: 'LITERAL',
                        literal: { kind: 'number', numericKind: 'int', value: -2 },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: yB,
                  glyph: scopedGlyph('y', 'b'),
                  unit: '',
                  description: 'Y',
                  valueTree: cndNodes(xB, 1, 1),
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
            invocationId: 'root',
            parameterName: 'seed',
            symbolId: inRoot,
            numericType: 'float',
            unit: '',
            location: loc(1),
            origin: { kind: 'local' },
          },
          {
            invocationId: 'root/a',
            parameterName: 'x',
            symbolId: xA,
            numericType: 'int',
            unit: '',
            location: loc(2),
            origin: { kind: 'local' },
          },
          {
            invocationId: 'root/b',
            parameterName: 'x',
            symbolId: xB,
            numericType: 'int',
            unit: '',
            location: loc(2),
            origin: { kind: 'local' },
          },
        ],
        uses: [
          {
            invocationId: 'root/a',
            parameterName: 'x',
            address: { symbolId: yA, nodeKey: 'x_cond' },
            location: loc(3),
          },
          {
            invocationId: 'root/a',
            parameterName: 'x',
            address: { symbolId: yA, nodeKey: 't_arm' },
            location: loc(4),
          },
          {
            invocationId: 'root/b',
            parameterName: 'x',
            address: { symbolId: yB, nodeKey: 'x_cond' },
            location: loc(3),
          },
          {
            invocationId: 'root/b',
            parameterName: 'x',
            address: { symbolId: yB, nodeKey: 't_arm' },
            location: loc(4),
          },
        ],
        outputDeclarations: [
          {
            invocationId: 'root',
            name: 'seed',
            symbolId: inRoot,
            source: { kind: 'symbol', symbolId: inRoot },
            location: loc(10),
          },
          {
            invocationId: 'root/a',
            name: 'y',
            symbolId: yA,
            source: { kind: 'symbol', symbolId: yA },
            location: loc(5),
          },
          {
            invocationId: 'root/b',
            name: 'y',
            symbolId: yB,
            source: { kind: 'symbol', symbolId: yB },
            location: loc(5),
          },
        ],
        outputs: [
          {
            invocationId: 'root',
            name: 'seed',
            symbolId: inRoot,
            value: 2,
            numericKind: 'float',
            source: { kind: 'symbol', symbolId: inRoot },
            location: loc(10),
          },
          {
            invocationId: 'root/a',
            name: 'y',
            symbolId: yA,
            value: 5,
            numericKind: 'int',
            source: { kind: 'symbol', symbolId: yA },
            location: loc(5),
          },
          {
            invocationId: 'root/b',
            name: 'y',
            symbolId: yB,
            value: 1,
            numericKind: 'int',
            source: { kind: 'symbol', symbolId: yB },
            location: loc(5),
          },
        ],
      },
      entry: {
        moduleId: mod,
        function: 'compare',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: { seed: 2 },
        resolvedInputKinds: { seed: 'float' },
      },
      sourceManifest,
      sourceClosureHash: closureHash,
      invocations: [
        {
          id: 'root',
          moduleId: mod,
          function: 'compare',
          resolvedInputs: { seed: 2 },
          resolvedInputKinds: { seed: 'float' },
          inputBindings: [
            {
              kind: 'parsedDefault',
              parameterName: 'seed',
              parameterLocation: loc(1),
              defaultLocation: loc(1),
              value: 2,
              numericKind: 'float',
            },
          ],
          symbols: [
            {
              symbolId: inRoot,
              localId: 'seed',
              variableName: 'seed',
              definitionLocation: loc(1),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'seed' },
            },
          ],
        },
        {
          id: 'root/a',
          parentInvocationId: 'root',
          callBindingName: 'a',
          callSite: loc(7),
          moduleId: mod,
          function: 'step',
          resolvedInputs: { x: 5 },
          resolvedInputKinds: { x: 'int' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'x',
              parameterLocation: loc(2),
              callerLocation: loc(7),
              value: 5,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              symbolId: xA,
              localId: 'x',
              variableName: 'x',
              definitionLocation: loc(2),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'x' },
            },
            {
              symbolId: yA,
              localId: 'y',
              variableName: 'y',
              definitionLocation: loc(3),
              kind: 'formula',
              address: { symbolId: yA, nodeKey: 'cnd' },
            },
          ],
        },
        {
          id: 'root/b',
          parentInvocationId: 'root',
          callBindingName: 'b',
          callSite: loc(8),
          moduleId: mod,
          function: 'step',
          resolvedInputs: { x: -2 },
          resolvedInputKinds: { x: 'int' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'x',
              parameterLocation: loc(2),
              callerLocation: loc(8),
              value: -2,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              symbolId: xB,
              localId: 'x',
              variableName: 'x',
              definitionLocation: loc(2),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'x' },
            },
            {
              symbolId: yB,
              localId: 'y',
              variableName: 'y',
              definitionLocation: loc(3),
              kind: 'formula',
              address: { symbolId: yB, nodeKey: 'cnd' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: inRoot,
          invocationId: 'root',
          kind: 'input',
          value: 2,
          numericKind: 'float',
          definitionLocation: loc(1),
        },
        {
          symbolId: xA,
          invocationId: 'root/a',
          kind: 'input',
          value: 5,
          numericKind: 'int',
          definitionLocation: loc(2),
        },
        {
          symbolId: yA,
          invocationId: 'root/a',
          kind: 'formula',
          value: 5,
          numericKind: 'int',
          definitionLocation: loc(3),
        },
        {
          symbolId: xB,
          invocationId: 'root/b',
          kind: 'input',
          value: -2,
          numericKind: 'int',
          definitionLocation: loc(2),
        },
        {
          symbolId: yB,
          invocationId: 'root/b',
          kind: 'formula',
          value: 1,
          numericKind: 'int',
          definitionLocation: loc(3),
        },
      ],
      methods: [
        {
          id: methodId,
          localId: 'm',
          invocationId: 'root',
          title: 'Step',
          moduleId: mod,
          function: 'step',
          sourceHash: hash,
          interfaceFingerprint: hash,
          revision: hash,
          parameterNames: ['x'],
          outputNames: ['y'],
          quantities: [
            {
              variableName: 'x',
              localId: 'x',
              kind: 'input',
              role: 'input',
              selectionName: 'x',
              glyph: 'x',
              description: 'X',
              unit: '',
              formulaText: 'x',
              nodes: [
                {
                  key: 'x0',
                  location: loc(2),
                  mode: 'GIVEN_PARAMETER',
                  parameter: 'x',
                },
              ],
            },
            {
              variableName: 'y',
              localId: 'y',
              kind: 'formula',
              role: 'output',
              selectionName: 'y',
              glyph: 'y',
              description: 'Y',
              unit: '',
              formulaText: 'x if x > 0 else 1',
              nodes: [
                {
                  key: 'cnd',
                  location: loc(3),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.cnd' },
                  funcArgs: [{ key: 'cond' }, { key: 't_arm' }, { key: 'f_arm' }],
                },
                {
                  key: 'cond',
                  location: loc(3),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.gt' },
                  funcArgs: [{ key: 'x_cond' }, { key: 'zero' }],
                },
                {
                  key: 'x_cond',
                  location: loc(3),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'x' },
                },
                {
                  key: 'zero',
                  location: loc(3),
                  mode: 'LITERAL',
                  draft: '0',
                  literal: { kind: 'number', numericKind: 'int', value: 0 },
                },
                {
                  key: 't_arm',
                  location: loc(4),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'x' },
                },
                {
                  key: 'f_arm',
                  location: loc(4),
                  mode: 'LITERAL',
                  draft: '1',
                  literal: { kind: 'number', numericKind: 'int', value: 1 },
                },
              ],
            },
          ],
          checks: [
            {
              id: 'y-limit',
              targets: ['y'],
              explanation: 'Y stays below 10',
              predicateText: 'y < 10',
              nodes: [
                {
                  key: 'ck',
                  location: loc(5),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.lt' },
                  funcArgs: [{ key: 'ck_y' }, { key: 'ck_10' }],
                },
                {
                  key: 'ck_y',
                  location: loc(5),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'y' },
                },
                {
                  key: 'ck_10',
                  location: loc(5),
                  mode: 'LITERAL',
                  draft: '10',
                  literal: { kind: 'number', numericKind: 'int', value: 10 },
                },
              ],
            },
          ],
          applicability: [
            {
              id: 'x-pos',
              targets: ['x'],
              explanation: 'X must be positive',
              predicateText: 'x > 0',
              nodes: [
                {
                  key: 'ap',
                  location: loc(5),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.gt' },
                  funcArgs: [{ key: 'ap_x' }, { key: 'ap_0' }],
                },
                {
                  key: 'ap_x',
                  location: loc(5),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'x' },
                },
                {
                  key: 'ap_0',
                  location: loc(5),
                  mode: 'LITERAL',
                  draft: '0',
                  literal: { kind: 'number', numericKind: 'int', value: 0 },
                },
              ],
            },
          ],
          content: [
            { kind: 'quantity', variableName: 'x' },
            { kind: 'quantity', variableName: 'y' },
          ],
          helpers: [],
          location: loc(6),
        },
      ],
      tables: [
        {
          id: tableId,
          localId: 't',
          invocationId: 'root',
          title: 'Cases',
          methodId,
          casesAxis: 'columns',
          inputs: ['x'],
          outputs: ['y'],
          cases: [
            { heading: 'A', invocationId: 'root/a', sectionId: secA },
            { heading: 'B', invocationId: 'root/b', sectionId: secB },
          ],
          cells: [
            {
              caseInvocationId: 'root/a',
              heading: 'A',
              quantity: 'x',
              role: 'input',
              symbolId: xA,
              unit: '',
            },
            {
              caseInvocationId: 'root/a',
              heading: 'A',
              quantity: 'y',
              role: 'output',
              symbolId: yA,
              unit: '',
            },
            {
              caseInvocationId: 'root/b',
              heading: 'B',
              quantity: 'x',
              role: 'input',
              symbolId: xB,
              unit: '',
            },
            {
              caseInvocationId: 'root/b',
              heading: 'B',
              quantity: 'y',
              role: 'output',
              symbolId: yB,
              unit: '',
            },
          ],
          location: loc(9),
        },
      ],
      branchOutcomes: [
        {
          invocationId: 'root/a',
          symbolId: yA,
          nodeKey: 'cnd',
          value: true,
          label: 'x',
          usedKeys: ['cnd', 'cond', 't_arm', 'x_cond', 'zero'],
        },
        {
          invocationId: 'root/b',
          symbolId: yB,
          nodeKey: 'cnd',
          value: false,
          label: '1',
          usedKeys: ['cnd', 'cond', 'f_arm', 'x_cond', 'zero'],
        },
      ],
      checkOutcomes: [
        {
          methodId,
          invocationId: 'root/a',
          checkId: 'y-limit',
          value: true,
          usedKeys: ['ck', 'ck_10', 'ck_y'],
        },
        {
          methodId,
          invocationId: 'root/b',
          checkId: 'y-limit',
          value: true,
          usedKeys: ['ck', 'ck_10', 'ck_y'],
        },
      ],
      applicabilityOutcomes: [
        {
          methodId,
          invocationId: 'root/a',
          applicabilityId: 'x-pos',
          value: true,
          usedKeys: ['ap', 'ap_0', 'ap_x'],
        },
        {
          methodId,
          invocationId: 'root/b',
          applicabilityId: 'x-pos',
          value: false,
          usedKeys: ['ap', 'ap_0', 'ap_x'],
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '0.1.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.12.0',
      },
    });
    const report = verifyExecution({ execution });
    expect(report.ok, JSON.stringify(report.diagnostics)).toBe(true);

    const sym = (id: string, glyph: string) => ({
      id,
      glyph,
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
    });

    const stepIdentity = {
      moduleId: mod,
      function: 'step',
      sourceHash: hash,
      revision: hash,
    };

    const document = PreparedDocumentSchema.parse({
      documentVersion: '6',
      title: 'Legacy table verification',
      source: {
        kind: 'execution',
        ...executionBindingFrom(execution),
      },
      context: [],
      rootSectionIds: [rootSec],
      sections: [
        {
          id: rootSec,
          title: 'Root',
          sourcePlacementId: 'p-root',
          localId: 'sec',
          invocationId: 'root',
          location: loc(1),
          context: [],
          items: [
            {
              kind: 'symbol',
              operands: [],
              symbol: {
                id: inRoot,
                glyph: 's',
                unit: '',
                description: 'Seed',
                valueTree: {
                  rootKey: 's0',
                  result: { kind: 'number', numericKind: 'float', value: 2 },
                  nodes: [
                    {
                      key: 's0',
                      mode: 'LITERAL',
                      literal: { kind: 'number', numericKind: 'float', value: 2 },
                    },
                  ],
                },
              },
              sourcePlacementId: 'p-seed',
              localId: 'seed',
              invocationId: 'root',
              location: loc(1),
              context: [],
            },
            {
              kind: 'method',
              id: methodId,
              title: 'Step',
              functionIdentity: stepIdentity,
              quantities: [
                {
                  selectionName: 'x',
                  role: 'input',
                  glyph: 'x',
                  description: 'X',
                  unit: '',
                  formulaText: 'x',
                  symbolId: 'mx',
                },
                {
                  selectionName: 'y',
                  role: 'output',
                  glyph: 'y',
                  description: 'Y',
                  unit: '',
                  formulaText: 'x if x > 0 else 1',
                  symbolId: 'my',
                },
              ],
              content: [
                {
                  kind: 'quantity',
                  selectionName: 'x',
                  role: 'input',
                  glyph: 'x',
                  description: 'X',
                  unit: '',
                  formulaText: 'x',
                  symbolId: 'mx',
                },
                {
                  kind: 'quantity',
                  selectionName: 'y',
                  role: 'output',
                  glyph: 'y',
                  description: 'Y',
                  unit: '',
                  formulaText: 'x if x > 0 else 1',
                  symbolId: 'my',
                },
              ],
              helpers: [],
              symbols: [sym('mx', 'x'), sym('my', 'y')],
              sourcePlacementId: 'p-method',
              localId: 'm',
              invocationId: 'root',
              location: loc(6),
              context: [],
            },
            {
              kind: 'table',
              id: tableId,
              title: 'Cases',
              methodId,
              functionIdentity: stepIdentity,
              casesAxis: 'columns',
              cases: [
                { heading: 'A', invocationId: 'root/a' },
                { heading: 'B', invocationId: 'root/b' },
              ],
              groups: [],
              branchNotes: [
                {
                  heading: 'A',
                  invocationId: 'root/a',
                  symbolId: yA,
                  nodeKey: 'cnd',
                  label: 'x',
                  conditionHolds: true,
                  quantitySymbolId: 'q_y',
                  branchSymbolId: 'b_a',
                  conditionSymbolId: 'c_gt',
                },
                {
                  heading: 'B',
                  invocationId: 'root/b',
                  symbolId: yB,
                  nodeKey: 'cnd',
                  label: '1',
                  conditionHolds: false,
                  quantitySymbolId: 'q_y',
                  branchSymbolId: 'b_b',
                  conditionSymbolId: 'c_gt',
                },
              ],
              symbols: [
                sym('q_y', 'y'),
                sym('b_a', 'x'),
                sym('b_b', '1'),
                sym('c_gt', 'c'),
              ],
              engineeringChecks: [
                {
                  id: 'y-limit',
                  explanation: 'Y stays below 10',
                  predicateText: 'y < 10',
                  results: [
                    { heading: 'A', invocationId: 'root/a', value: true },
                    {
                      heading: 'B',
                      invocationId: 'root/b',
                      value: true,
                      reasons: ['X must be positive'],
                    },
                  ],
                },
              ],
              applicabilityNotes: [
                {
                  id: 'x-pos',
                  explanation: 'X must be positive',
                  predicateText: 'x > 0',
                  results: [
                    { heading: 'A', invocationId: 'root/a', value: true },
                    {
                      heading: 'B',
                      invocationId: 'root/b',
                      value: false,
                      reasons: ['X must be positive'],
                    },
                  ],
                },
              ],
              replacedSections: [secA, secB],
              sourcePlacementId: 'p-table',
              localId: 't',
              invocationId: 'root',
              location: loc(9),
              context: [],
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });

    return { execution, document };
  };

  test('validates legacy table branchNotes, engineeringChecks, and applicabilityNotes when outcomeRows is omitted', () => {
    const { execution, document } = buildLegacyTableFixture();
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);

    const mutateTable = (
      mutate: (
        table: Extract<
          (typeof document.sections)[number]['items'][number],
          { kind: 'table' }
        >,
      ) => void,
    ) => {
      const copy = structuredClone(document);
      const table = copy.sections[0]?.items.find(
        (item) => item.kind === 'table',
      );
      if (table?.kind !== 'table') throw new Error('Expected table');
      mutate(table);
      return BoundPreparedDocumentSchema.safeParse({
        execution,
        document: copy,
      });
    };

    for (const [label, mutator, expectedField] of [
      [
        'flipped branch condition',
        (t) => {
          if (t.branchNotes?.[0]) t.branchNotes[0].conditionHolds = false;
        },
        'branchNotes',
      ],
      [
        'omitted branchNotes',
        (t) => {
          delete t.branchNotes;
        },
        'branchNotes',
      ],
      [
        'altered check verdict',
        (t) => {
          if (t.engineeringChecks?.[0]?.results[0])
            t.engineeringChecks[0].results[0].value = false;
        },
        'engineeringChecks',
      ],
      [
        'omitted engineeringChecks',
        (t) => {
          delete t.engineeringChecks;
        },
        'engineeringChecks',
      ],
      [
        'altered applicability verdict',
        (t) => {
          if (t.applicabilityNotes?.[0]?.results[1]) {
            t.applicabilityNotes[0].results[1].value = true;
            delete t.applicabilityNotes[0].results[1].reasons;
          }
        },
        'applicabilityNotes',
      ],
      [
        'omitted applicabilityNotes',
        (t) => {
          delete t.applicabilityNotes;
        },
        'applicabilityNotes',
      ],
    ] as [
      string,
      (
        t: Extract<
          (typeof document.sections)[number]['items'][number],
          { kind: 'table' }
        >,
      ) => void,
      string,
    ][]) {
      const result = mutateTable(mutator);
      expect(result.success, label).toBe(false);
      if (!result.success) {
        expect(result.error.issues, label).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: ['document', 'sections', 0, 'items', 2, expectedField],
            params: { diagnosticCode: 'DOCUMENT_OUTCOME_MISMATCH' },
          }),
        );
      }
    }

    // Fabricated extra check on a legacy table must also be rejected.
    const fabricatedCheck = mutateTable((t) => {
      t.engineeringChecks?.push({
        id: 'fabricated',
        explanation: 'Invented check',
        predicateText: 'y > 0',
        results: [{ heading: 'A', invocationId: 'root/a', value: true }],
      });
    });
    expect(fabricatedCheck.success).toBe(false);
    if (!fabricatedCheck.success) {
      expect(fabricatedCheck.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['document', 'sections', 0, 'items', 2, 'engineeringChecks'],
          params: { diagnosticCode: 'DOCUMENT_OUTCOME_MISMATCH' },
        }),
      );
    }
  });

  test('rejects conflicting or stripped resolvedInputKinds in document and verification bindings', () => {
    const { execution, document } = buildLegacyTableFixture();
    const flippedSource = structuredClone(document);
    if (flippedSource.source.kind !== 'execution')
      throw new Error('Expected execution source');
    flippedSource.source.resolvedInputKinds = { seed: 'int' };
    const flippedBound = BoundPreparedDocumentSchema.safeParse({
      execution,
      document: flippedSource,
    });
    expect(flippedBound.success).toBe(false);
    if (!flippedBound.success) {
      expect(flippedBound.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['document', 'source'],
          params: { diagnosticCode: 'DOCUMENT_EXECUTION_BINDING_MISMATCH' },
        }),
      );
    }

    const strippedSource = structuredClone(document);
    if (strippedSource.source.kind !== 'execution')
      throw new Error('Expected execution source');
    delete strippedSource.source.resolvedInputKinds;
    const strippedBound = BoundPreparedDocumentSchema.safeParse({
      execution,
      document: strippedSource,
    });
    expect(strippedBound.success).toBe(false);
    if (!strippedBound.success) {
      expect(strippedBound.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['document', 'source'],
          params: { diagnosticCode: 'DOCUMENT_EXECUTION_BINDING_MISMATCH' },
        }),
      );
    }

    const verification = verifyExecution({ execution });
    const withMismatchedVerification = {
      ...structuredClone(document),
      verification: {
        ...verification,
        executionBinding: {
          ...executionBindingFrom(execution),
          resolvedInputKinds: { seed: 'int' as const },
        },
      },
    };
    const parsedDoc = PreparedDocumentSchema.safeParse(
      withMismatchedVerification,
    );
    expect(parsedDoc.success).toBe(false);
    if (!parsedDoc.success) {
      expect(parsedDoc.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['verification'],
          params: { diagnosticCode: 'DOCUMENT_VERIFICATION_BINDING_MISMATCH' },
        }),
      );
    }
  });
});
