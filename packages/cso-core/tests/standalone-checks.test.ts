import { describe, expect, test } from 'vitest';
import {
  BoundPreparedDocumentSchema,
  deriveApplicability,
  type ExecutionPayload,
  ExecutionPayloadSchema,
  ExecutionResponseSchema,
  namespacedId,
  PreparedDocumentSchema,
  prepareExecutionDocument,
  prepareExecutionVerifier,
  projectRunSteps,
  RunStepsSchema,
  sourceClosureHash,
  verifyExecution,
} from '../src/index.ts';

const HASH = 'a'.repeat(64);
const MOD = 'beam_check.cso.py';
const MANIFEST = [{ moduleId: MOD, sha256: HASH }];
const CLOSURE_HASH = sourceClosureHash(MANIFEST);
const span = (line: number) => ({
  moduleId: MOD,
  start: { line, column: 0 },
  end: { line, column: 20 },
});

function buildStandaloneExecution(options: {
  demand: number;
  slenderness: number;
  inChildSection?: boolean;
}): ExecutionPayload {
  const { demand, slenderness, inChildSection = false } = options;
  const capacity = 100;
  const utilization = demand / capacity;
  const reserve = 1 - utilization;
  const checkPasses = utilization <= 1;
  const isApplicable = slenderness <= 3;

  const rootSecId = namespacedId('section', 'root', 'beam');
  const childSecId = namespacedId('section', 'root', 'checks');
  const demandId = namespacedId('symbol', 'root', 'demand');
  const slenderId = namespacedId('symbol', 'root', 'slenderness');
  const utilId = namespacedId('symbol', 'root', 'utilization');
  const reserveId = namespacedId('symbol', 'root', 'reserve');
  const checkSectionId = inChildSection ? childSecId : rootSecId;

  const demandSym = {
    id: demandId,
    glyph: 'M_{Ed}',
    glyphPlaintext: 'M_{Ed}',
    description: 'Design moment',
    unit: 'kN*m',
    comment: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: demand,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          literal: {
            kind: 'number' as const,
            value: demand,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: { localId: 'demand', invocationId: 'root', location: span(4) },
  };
  const slenderSym = {
    id: slenderId,
    glyph: '\\lambda_{LT}',
    glyphPlaintext: '\\lambda_{LT}',
    description: 'Slenderness',
    unit: '',
    comment: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: slenderness,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          literal: {
            kind: 'number' as const,
            value: slenderness,
            numericKind: 'float' as const,
          },
        },
      ],
    },
    metadata: {
      localId: 'slenderness',
      invocationId: 'root',
      location: span(5),
    },
  };
  const utilSym = {
    id: utilId,
    glyph: 'u_{util}',
    glyphPlaintext: 'u_{util}',
    description: 'Utilization ratio',
    unit: '',
    comment: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: utilization,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.divide' },
          funcArgs: [{ key: 'n2' }, { key: 'n3' }],
          metadata: { invocationId: 'root', location: span(6) },
        },
        {
          key: 'n2',
          mode: 'SYMBOL' as const,
          symbol: { id: demandId },
          metadata: {
            invocationId: 'root',
            location: span(6),
            parameterName: 'demand',
          },
        },
        {
          key: 'n3',
          mode: 'LITERAL' as const,
          draft: '100.0',
          literal: {
            kind: 'number' as const,
            value: 100,
            numericKind: 'float' as const,
          },
          metadata: { invocationId: 'root', location: span(6) },
        },
      ],
    },
    metadata: {
      localId: 'utilization',
      invocationId: 'root',
      location: span(6),
    },
  };
  const reserveSym = {
    id: reserveId,
    glyph: 'r_{res}',
    glyphPlaintext: 'r_{res}',
    description: 'Reserve margin',
    unit: '',
    comment: '',
    valueTree: {
      rootKey: 'n1',
      result: {
        kind: 'number' as const,
        value: reserve,
        numericKind: 'float' as const,
      },
      nodes: [
        {
          key: 'n1',
          mode: 'FUNCTION' as const,
          funcSpec: { id: 'fg.subtract' },
          funcArgs: [{ key: 'n2' }, { key: 'n3' }],
          metadata: { invocationId: 'root', location: span(7) },
        },
        {
          key: 'n2',
          mode: 'LITERAL' as const,
          draft: '1.0',
          literal: {
            kind: 'number' as const,
            value: 1,
            numericKind: 'float' as const,
          },
          metadata: { invocationId: 'root', location: span(7) },
        },
        {
          key: 'n3',
          mode: 'SYMBOL' as const,
          symbol: { id: utilId },
          metadata: { invocationId: 'root', location: span(7) },
        },
      ],
    },
    metadata: { localId: 'reserve', invocationId: 'root', location: span(7) },
  };

  const sections = inChildSection
    ? [
        {
          id: rootSecId,
          title: 'Beam check',
          metadata: {
            localId: 'beam',
            invocationId: 'root',
            location: span(3),
          },
          items: [
            { kind: 'symbol' as const, symbol: demandSym },
            { kind: 'symbol' as const, symbol: slenderSym },
            {
              kind: 'section' as const,
              id: childSecId,
              metadata: {
                localId: 'checks',
                invocationId: 'root',
                location: span(5),
              },
            },
          ],
        },
        {
          id: childSecId,
          title: 'ULS checks',
          metadata: {
            localId: 'checks',
            invocationId: 'root',
            location: span(5),
          },
          items: [
            { kind: 'symbol' as const, symbol: utilSym },
            { kind: 'symbol' as const, symbol: reserveSym },
          ],
        },
      ]
    : [
        {
          id: rootSecId,
          title: 'Beam check',
          metadata: {
            localId: 'beam',
            invocationId: 'root',
            location: span(3),
          },
          items: [
            { kind: 'symbol' as const, symbol: demandSym },
            { kind: 'symbol' as const, symbol: slenderSym },
            { kind: 'symbol' as const, symbol: utilSym },
            { kind: 'symbol' as const, symbol: reserveSym },
          ],
        },
      ];

  return {
    authoring: {
      version: '2',
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'demand',
          symbolId: demandId,
          numericType: 'float',
          unit: 'kN*m',
          location: span(4),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root',
          parameterName: 'slenderness',
          symbolId: slenderId,
          numericType: 'float',
          unit: '',
          location: span(5),
          origin: { kind: 'local' },
        },
      ],
      uses: [
        {
          invocationId: 'root',
          parameterName: 'demand',
          address: { symbolId: utilId, nodeKey: 'n2' },
          location: span(6),
        },
      ],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'utilization',
          symbolId: utilId,
          source: { kind: 'symbol', symbolId: utilId },
          location: span(9),
        },
        {
          invocationId: 'root',
          name: 'reserve',
          symbolId: reserveId,
          source: { kind: 'symbol', symbolId: reserveId },
          location: span(9),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'utilization',
          symbolId: utilId,
          source: { kind: 'symbol', symbolId: utilId },
          location: span(9),
          value: utilization,
          numericKind: 'float',
        },
        {
          invocationId: 'root',
          name: 'reserve',
          symbolId: reserveId,
          source: { kind: 'symbol', symbolId: reserveId },
          location: span(9),
          value: reserve,
          numericKind: 'float',
        },
      ],
    },
    cso: {
      schemaVersion: '1.0.0',
      title: 'Beam check',
      source: { id: 'beam_check', metadata: {} },
      rootSectionIds: [rootSecId],
      sections,
    },
    entry: {
      moduleId: MOD,
      sourceHash: HASH,
      function: 'beam_check',
      invocationId: 'root',
      resolvedInputs: { demand, slenderness },
      resolvedInputKinds: { demand: 'float', slenderness: 'float' },
    },
    sourceManifest: MANIFEST,
    sourceClosureHash: CLOSURE_HASH,
    invocations: [
      {
        id: 'root',
        moduleId: MOD,
        function: 'beam_check',
        resolvedInputs: { demand, slenderness },
        resolvedInputKinds: { demand: 'float', slenderness: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'demand',
            parameterLocation: span(4),
            value: demand,
            numericKind: 'float',
          },
          {
            kind: 'entrySupplied',
            parameterName: 'slenderness',
            parameterLocation: span(5),
            value: slenderness,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: demandId,
            localId: 'demand',
            variableName: 'demand',
            definitionLocation: span(4),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'demand' },
          },
          {
            symbolId: slenderId,
            localId: 'slenderness',
            variableName: 'slenderness',
            definitionLocation: span(5),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'slenderness' },
          },
          {
            symbolId: utilId,
            localId: 'utilization',
            variableName: 'utilization',
            definitionLocation: span(6),
            kind: 'formula',
            address: { symbolId: utilId, nodeKey: 'n1' },
          },
          {
            symbolId: reserveId,
            localId: 'reserve',
            variableName: 'reserve',
            definitionLocation: span(7),
            kind: 'formula',
            address: { symbolId: reserveId, nodeKey: 'n1' },
          },
        ],
        checks: [
          {
            id: 'util-limit',
            targets: ['utilization'],
            explanation: 'Utilization does not exceed 1.0',
            predicateText: 'u_{util} <= 1.0',
            sectionId: checkSectionId,
            nodes: [
              {
                key: 'n1',
                location: span(7),
                mode: 'FUNCTION',
                funcSpec: { id: 'fg.le' },
                funcArgs: [{ key: 'n2' }, { key: 'n3' }],
              },
              {
                key: 'n2',
                location: span(7),
                mode: 'SYMBOL',
                ref: { kind: 'name', name: 'utilization' },
              },
              {
                key: 'n3',
                location: span(7),
                mode: 'LITERAL',
                draft: '1.0',
                literal: { kind: 'number', value: 1, numericKind: 'float' },
              },
            ],
          },
        ],
        applicability: [
          {
            id: 'slenderness-limit',
            targets: ['utilization'],
            explanation: 'Slenderness does not exceed 3.0',
            predicateText: '\\lambda_{LT} <= 3.0',
            sectionId: checkSectionId,
            nodes: [
              {
                key: 'n1',
                location: span(8),
                mode: 'FUNCTION',
                funcSpec: { id: 'fg.le' },
                funcArgs: [{ key: 'n2' }, { key: 'n3' }],
              },
              {
                key: 'n2',
                location: span(8),
                mode: 'SYMBOL',
                ref: { kind: 'name', name: 'slenderness' },
              },
              {
                key: 'n3',
                location: span(8),
                mode: 'LITERAL',
                draft: '3.0',
                literal: { kind: 'number', value: 3, numericKind: 'float' },
              },
            ],
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: demandId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(4),
        value: demand,
        numericKind: 'float',
      },
      {
        symbolId: slenderId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(5),
        value: slenderness,
        numericKind: 'float',
      },
      {
        symbolId: utilId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(6),
        value: utilization,
        numericKind: 'float',
      },
      {
        symbolId: reserveId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(7),
        value: reserve,
        numericKind: 'float',
      },
    ],
    checkOutcomes: [
      {
        invocationId: 'root',
        checkId: 'util-limit',
        value: checkPasses,
        usedKeys: ['n1', 'n2', 'n3'],
      },
    ],
    applicabilityOutcomes: [
      {
        invocationId: 'root',
        applicabilityId: 'slenderness-limit',
        value: isApplicable,
        usedKeys: ['n1', 'n2', 'n3'],
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.12.0',
    },
  };
}

describe('standalone root-level check() and applicable() contracts', () => {
  test('verifies protocol 2 executions for Pass/Fail checks and Applicable/Not-applicable conditions', () => {
    for (const [demand, slenderness, expectedCheck, expectedApp] of [
      [80, 1.5, true, true],
      [120, 1.5, false, true],
      [80, 4.0, true, false],
    ] as const) {
      const execution = buildStandaloneExecution({ demand, slenderness });
      const parsed = ExecutionResponseSchema.safeParse({
        protocolVersion: '2',
        ok: true,
        diagnostics: [],
        execution,
      });
      expect(parsed.success, JSON.stringify(parsed)).toBe(true);
      const verified = verifyExecution({ execution });
      expect(verified.ok, JSON.stringify(verified.diagnostics)).toBe(true);

      const document = prepareExecutionDocument({ execution, assets: [] });
      expect(document.documentVersion).toBe('2');
      expect(
        BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
      ).toBe(true);

      const rootSection = document.sections[0];
      expect(rootSection.engineeringChecks).toEqual([
        {
          id: 'util-limit',
          explanation: 'Utilization does not exceed 1.0',
          predicateText: 'u_{util} <= 1.0',
          value: expectedCheck,
          ...(expectedApp
            ? {}
            : { reasons: ['Slenderness does not exceed 3.0'] }),
        },
      ]);
      expect(rootSection.applicabilityNotes).toEqual([
        {
          id: 'slenderness-limit',
          explanation: 'Slenderness does not exceed 3.0',
          predicateText: '\\lambda_{LT} <= 3.0',
          value: expectedApp,
        },
      ]);

      const steps = projectRunSteps(document, execution);
      expect(RunStepsSchema.parse(steps)).toEqual(steps);
      expect(steps.sections[0].engineeringChecks).toEqual(
        rootSection.engineeringChecks,
      );
      expect(steps.sections[0].applicabilityNotes).toEqual(
        rootSection.applicabilityNotes,
      );
    }
  });

  test('propagates standalone inapplicability through used dependencies without altering numbers', () => {
    const execution = buildStandaloneExecution({
      demand: 75,
      slenderness: 4.0,
    });
    const derived = deriveApplicability(execution);
    const utilId = namespacedId('symbol', 'root', 'utilization');
    const reserveId = namespacedId('symbol', 'root', 'reserve');
    const demandId = namespacedId('symbol', 'root', 'demand');

    expect(derived.reasonsBySymbolId.get(utilId)).toEqual([
      'Slenderness does not exceed 3.0',
    ]);
    expect(derived.reasonsBySymbolId.get(reserveId)).toEqual([
      'Slenderness does not exceed 3.0',
    ]);
    expect(derived.reasonsBySymbolId.get(demandId)).toBeUndefined();

    const document = prepareExecutionDocument({ execution, assets: [] });
    const items = document.sections[0].items;
    const reserveItem = items.find(
      (item) => item.kind === 'symbol' && item.symbol.id === reserveId,
    );
    expect(reserveItem?.kind).toBe('symbol');
    if (reserveItem?.kind === 'symbol') {
      expect(reserveItem.symbol.valueTree.result).toMatchObject({
        kind: 'number',
        value: 0.25,
      });
      expect(reserveItem.applicability).toEqual({
        state: 'not-applicable',
        reasons: ['Slenderness does not exceed 3.0'],
      });
    }
  });

  test('places checks and applicability only on their owning document_section', () => {
    const execution = buildStandaloneExecution({
      demand: 120,
      slenderness: 1.5,
      inChildSection: true,
    });
    expect(verifyExecution({ execution }).ok).toBe(true);
    const document = prepareExecutionDocument({ execution, assets: [] });
    expect(document.sections).toHaveLength(2);
    expect(document.sections[0].engineeringChecks).toBeUndefined();
    expect(document.sections[0].applicabilityNotes).toBeUndefined();
    expect(document.sections[1].engineeringChecks).toHaveLength(1);
    expect(document.sections[1].applicabilityNotes).toHaveLength(1);
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);
  });

  test('rejects tampered standalone checkOutcomes, applicabilityOutcomes, forged methodId, and document tampering', () => {
    const base = buildStandaloneExecution({ demand: 120, slenderness: 4.0 });

    const flippedCheck = structuredClone(base);
    if (flippedCheck.checkOutcomes?.[0]) {
      flippedCheck.checkOutcomes[0].value = true;
    }
    expect(
      verifyExecution({ execution: flippedCheck }).diagnostics.some(
        (d) => d.code === 'CHECK_OUTCOME_MISMATCH',
      ),
    ).toBe(true);

    const flippedApp = structuredClone(base);
    if (flippedApp.applicabilityOutcomes?.[0]) {
      flippedApp.applicabilityOutcomes[0].value = true;
    }
    expect(
      verifyExecution({ execution: flippedApp }).diagnostics.some(
        (d) => d.code === 'APPLICABILITY_OUTCOME_MISMATCH',
      ),
    ).toBe(true);

    const forgedMethod = structuredClone(base);
    if (forgedMethod.checkOutcomes?.[0]) {
      forgedMethod.checkOutcomes[0].methodId = '["method","root","fake"]';
    }
    expect(
      verifyExecution({ execution: forgedMethod }).diagnostics.some(
        (d) => d.code === 'CHECK_OUTCOME_MISMATCH',
      ),
    ).toBe(true);

    const badTarget = structuredClone(base);
    if (badTarget.invocations[0].checks?.[0]) {
      badTarget.invocations[0].checks[0].targets = ['missing_qty'];
    }
    expect(
      verifyExecution({ execution: badTarget }).diagnostics.some(
        (d) => d.code === 'UNKNOWN_QUANTITY',
      ),
    ).toBe(true);

    const document = prepareExecutionDocument({ execution: base, assets: [] });
    const tamperedDoc = structuredClone(document);
    if (tamperedDoc.sections[0].engineeringChecks?.[0]) {
      tamperedDoc.sections[0].engineeringChecks[0].value = true;
    }
    const parsedTampered = BoundPreparedDocumentSchema.safeParse({
      execution: base,
      document: tamperedDoc,
    });
    expect(parsedTampered.success).toBe(false);
    if (!parsedTampered.success) {
      expect(
        parsedTampered.error.issues.some(
          (issue) =>
            issue.code === 'custom' &&
            issue.params?.diagnosticCode === 'DOCUMENT_OUTCOME_MISMATCH',
        ),
      ).toBe(true);
    }
  });

  test('verifies standalone check and applicability outcomes through the two-phase batch verifier', () => {
    const base = buildStandaloneExecution({ demand: 80, slenderness: 1.5 });
    const verifier = prepareExecutionVerifier(base);

    const failExecution = buildStandaloneExecution({
      demand: 120,
      slenderness: 4.0,
    });
    const delta = {
      entry: {
        resolvedInputs: failExecution.entry.resolvedInputs,
        resolvedInputKinds: failExecution.entry.resolvedInputKinds,
      },
      invocations: [
        {
          id: 'root',
          resolvedInputs: failExecution.invocations[0].resolvedInputs,
          resolvedInputKinds: failExecution.invocations[0].resolvedInputKinds,
        },
      ],
      observations: failExecution.observations.map((obs) => ({
        symbolId: obs.symbolId,
        value: obs.value,
        numericKind: obs.numericKind,
      })),
      outputs: (failExecution.authoring?.outputs ?? []).map((output) => ({
        invocationId: output.invocationId,
        name: output.name,
        value: output.value,
        numericKind: output.numericKind,
      })),
      checkOutcomes: failExecution.checkOutcomes,
      applicabilityOutcomes: failExecution.applicabilityOutcomes,
    };

    const rowOk = verifier.verifyRow(delta);
    expect(rowOk.ok, JSON.stringify(rowOk.diagnostics)).toBe(true);

    const badDelta = structuredClone(delta);
    if (badDelta.checkOutcomes?.[0]) {
      badDelta.checkOutcomes[0].value = true;
    }
    const rowBad = verifier.verifyRow(badDelta);
    expect(rowBad.ok).toBe(false);
    expect(
      rowBad.diagnostics.some((d) => d.code === 'CHECK_OUTCOME_MISMATCH'),
    ).toBe(true);
  });

  test('rejects dropping a document_section that holds a standalone check() or applicable()', () => {
    for (const mode of ['both', 'check-only', 'applicability-only'] as const) {
      const execution = buildStandaloneExecution({
        demand: 120,
        slenderness: 4.0,
        inChildSection: true,
      });
      if (mode === 'check-only') {
        delete execution.invocations[0].applicability;
        delete execution.applicabilityOutcomes;
      } else if (mode === 'applicability-only') {
        delete execution.invocations[0].checks;
        delete execution.checkOutcomes;
      }
      expect(ExecutionPayloadSchema.safeParse(execution).success, mode).toBe(
        true,
      );
      const document = prepareExecutionDocument({ execution, assets: [] });
      expect(
        BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
        mode,
      ).toBe(true);

      const childSecId = namespacedId('section', 'root', 'checks');
      const tampered = structuredClone(document);
      const childSection = tampered.sections.find(
        (section) => section.id === childSecId,
      );
      expect(childSection, mode).toBeDefined();
      const movedSymbols = (childSection?.items ?? []).flatMap((item) =>
        item.kind === 'symbol' ? [item.symbol] : [],
      );
      tampered.detachedSymbols.push(...movedSymbols);
      tampered.sections = tampered.sections.filter(
        (section) => section.id !== childSecId,
      );
      tampered.sections[0].items = tampered.sections[0].items.filter(
        (item) => !(item.kind === 'section' && item.id === childSecId),
      );

      // Dropping the section still produces a structurally valid PreparedDocument,
      // so BoundPreparedDocumentSchema must catch the hidden standalone outcome.
      expect(PreparedDocumentSchema.safeParse(tampered).success, mode).toBe(
        true,
      );
      const bound = BoundPreparedDocumentSchema.safeParse({
        execution,
        document: tampered,
      });
      expect(bound.success, mode).toBe(false);
      if (!bound.success) {
        expect(
          bound.error.issues.some(
            (issue) =>
              issue.code === 'custom' &&
              issue.params?.diagnosticCode === 'DOCUMENT_OUTCOME_MISMATCH',
          ),
          mode,
        ).toBe(true);
      }
    }
  });

  test('rejects reordering a child section before an invocation root section to relocate checks', () => {
    const execution = buildStandaloneExecution({
      demand: 120,
      slenderness: 4.0,
      inChildSection: true,
    });
    // Omit sectionId so standalone outcomes bind to the invocation root section.
    if (execution.invocations[0].checks?.[0]) {
      delete execution.invocations[0].checks[0].sectionId;
    }
    if (execution.invocations[0].applicability?.[0]) {
      delete execution.invocations[0].applicability[0].sectionId;
    }
    expect(ExecutionPayloadSchema.safeParse(execution).success).toBe(true);

    const document = prepareExecutionDocument({ execution, assets: [] });
    expect(document.sections).toHaveLength(2);
    expect(document.sections[0].engineeringChecks).toHaveLength(1);
    expect(document.sections[0].applicabilityNotes).toHaveLength(1);
    expect(document.sections[1].engineeringChecks).toBeUndefined();
    expect(document.sections[1].applicabilityNotes).toBeUndefined();
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);

    // Put childSec before rootSec in document.sections and move the root outcomes
    // onto childSec. Trusted execution.cso order must still identify rootSec as root.
    const tampered = structuredClone(document);
    const [rootSec, childSec] = tampered.sections;
    childSec.engineeringChecks = rootSec.engineeringChecks;
    childSec.applicabilityNotes = rootSec.applicabilityNotes;
    delete rootSec.engineeringChecks;
    delete rootSec.applicabilityNotes;
    tampered.sections = [childSec, rootSec];

    expect(PreparedDocumentSchema.safeParse(tampered).success).toBe(true);
    const bound = BoundPreparedDocumentSchema.safeParse({
      execution,
      document: tampered,
    });
    expect(bound.success).toBe(false);
    if (!bound.success) {
      expect(
        bound.error.issues.some(
          (issue) =>
            issue.code === 'custom' &&
            issue.params?.diagnosticCode === 'DOCUMENT_OUTCOME_MISMATCH',
        ),
      ).toBe(true);
    }
  });

  test('rejects sectionId on method checks and standalone checks/applicability on method-covered invocations', () => {
    const buildMethodCoveredExecution = (
      includeTable: boolean,
    ): ExecutionPayload => {
      const rootSec = namespacedId('section', 'root', 'compare');
      const secA = namespacedId('section', 'root/a', 'step');
      const methodId = namespacedId('method', 'root', 'm');
      const tableId = namespacedId('table', 'root', 't');
      const seedId = namespacedId('symbol', 'root', 'seed');
      const xA = namespacedId('symbol', 'root/a', 'x');
      const yA = namespacedId('symbol', 'root/a', 'y');
      return {
        authoring: {
          version: '2',
          parameters: [
            {
              invocationId: 'root',
              parameterName: 'seed',
              symbolId: seedId,
              numericType: 'float',
              unit: '',
              location: span(1),
              origin: { kind: 'local' },
            },
            {
              invocationId: 'root/a',
              parameterName: 'x',
              symbolId: xA,
              numericType: 'int',
              unit: '',
              location: span(2),
              origin: { kind: 'local' },
            },
          ],
          uses: [
            {
              invocationId: 'root/a',
              parameterName: 'x',
              address: { symbolId: yA, nodeKey: 'y_x' },
              location: span(3),
            },
          ],
          outputDeclarations: [
            {
              invocationId: 'root',
              name: 'out',
              symbolId: seedId,
              source: { kind: 'symbol', symbolId: seedId },
              location: span(10),
            },
            {
              invocationId: 'root/a',
              name: 'y',
              symbolId: yA,
              source: { kind: 'symbol', symbolId: yA },
              location: span(4),
            },
          ],
          outputs: [
            {
              invocationId: 'root',
              name: 'out',
              symbolId: seedId,
              source: { kind: 'symbol', symbolId: seedId },
              location: span(10),
              value: 1,
              numericKind: 'float',
            },
            {
              invocationId: 'root/a',
              name: 'y',
              symbolId: yA,
              source: { kind: 'symbol', symbolId: yA },
              location: span(4),
              value: 5,
              numericKind: 'int',
            },
          ],
        },
        cso: {
          schemaVersion: '1.1.0',
          title: 'Method covered',
          source: { id: 'compare', metadata: {} },
          rootSectionIds: [rootSec],
          sections: [
            {
              id: rootSec,
              title: 'Compare',
              metadata: {
                localId: 'compare',
                invocationId: 'root',
                location: span(1),
              },
              items: [
                {
                  kind: 'symbol',
                  symbol: {
                    id: seedId,
                    glyph: 's',
                    glyphPlaintext: 's',
                    description: 'Seed',
                    unit: '',
                    comment: '',
                    valueTree: {
                      rootKey: 's0',
                      result: {
                        kind: 'number',
                        value: 1,
                        numericKind: 'float',
                      },
                      nodes: [
                        {
                          key: 's0',
                          mode: 'LITERAL',
                          literal: {
                            kind: 'number',
                            value: 1,
                            numericKind: 'float',
                          },
                        },
                      ],
                    },
                    metadata: {
                      localId: 'seed',
                      invocationId: 'root',
                      location: span(1),
                    },
                  },
                },
                {
                  kind: 'method',
                  id: methodId,
                  metadata: {
                    localId: 'm',
                    invocationId: 'root',
                    location: span(6),
                  },
                },
                {
                  kind: 'section',
                  id: secA,
                  metadata: {
                    localId: 'step',
                    invocationId: 'root/a',
                    location: span(7),
                  },
                },
                ...(includeTable
                  ? [
                      {
                        kind: 'table' as const,
                        id: tableId,
                        metadata: {
                          localId: 't',
                          invocationId: 'root',
                          location: span(8),
                        },
                      },
                    ]
                  : []),
              ],
            },
            {
              id: secA,
              title: 'Step',
              metadata: {
                localId: 'step',
                invocationId: 'root/a',
                location: span(2),
              },
              items: [
                {
                  kind: 'symbol',
                  symbol: {
                    id: xA,
                    glyph: 'x',
                    glyphPlaintext: 'x',
                    description: 'X',
                    unit: '',
                    comment: '',
                    valueTree: {
                      rootKey: 'x0',
                      result: { kind: 'number', value: 5, numericKind: 'int' },
                      nodes: [
                        {
                          key: 'x0',
                          mode: 'LITERAL',
                          literal: {
                            kind: 'number',
                            value: 5,
                            numericKind: 'int',
                          },
                        },
                      ],
                    },
                    metadata: {
                      localId: 'x',
                      invocationId: 'root/a',
                      location: span(2),
                    },
                  },
                },
                {
                  kind: 'symbol',
                  symbol: {
                    id: yA,
                    glyph: 'y',
                    glyphPlaintext: 'y',
                    description: 'Y',
                    unit: '',
                    comment: '',
                    valueTree: {
                      rootKey: 'y0',
                      result: { kind: 'number', value: 5, numericKind: 'int' },
                      nodes: [
                        {
                          key: 'y0',
                          mode: 'FUNCTION',
                          funcSpec: { id: 'fg.add' },
                          funcArgs: [{ key: 'y_x' }, { key: 'y_zero' }],
                          metadata: {
                            invocationId: 'root/a',
                            location: span(3),
                          },
                        },
                        {
                          key: 'y_x',
                          mode: 'SYMBOL',
                          symbol: { id: xA },
                          metadata: {
                            invocationId: 'root/a',
                            location: span(3),
                            parameterName: 'x',
                          },
                        },
                        {
                          key: 'y_zero',
                          mode: 'LITERAL',
                          draft: '0',
                          literal: {
                            kind: 'number',
                            value: 0,
                            numericKind: 'int',
                          },
                          metadata: {
                            invocationId: 'root/a',
                            location: span(3),
                          },
                        },
                      ],
                    },
                    metadata: {
                      localId: 'y',
                      invocationId: 'root/a',
                      location: span(3),
                    },
                  },
                },
              ],
            },
          ],
        },
        entry: {
          moduleId: MOD,
          sourceHash: HASH,
          function: 'compare',
          invocationId: 'root',
          resolvedInputs: { seed: 1 },
          resolvedInputKinds: { seed: 'float' },
        },
        sourceManifest: MANIFEST,
        sourceClosureHash: CLOSURE_HASH,
        invocations: [
          {
            id: 'root',
            moduleId: MOD,
            function: 'compare',
            resolvedInputs: { seed: 1 },
            resolvedInputKinds: { seed: 'float' },
            inputBindings: [
              {
                kind: 'entrySupplied',
                parameterName: 'seed',
                parameterLocation: span(1),
                value: 1,
                numericKind: 'float',
              },
            ],
            symbols: [
              {
                symbolId: seedId,
                localId: 'seed',
                variableName: 'seed',
                definitionLocation: span(1),
                kind: 'input',
                givenSource: { kind: 'parameter', parameterName: 'seed' },
              },
            ],
          },
          {
            id: 'root/a',
            parentInvocationId: 'root',
            callBindingName: 'a',
            callSite: span(7),
            moduleId: MOD,
            function: 'step',
            resolvedInputs: { x: 5 },
            resolvedInputKinds: { x: 'int' },
            inputBindings: [
              {
                kind: 'callerLiteral',
                parameterName: 'x',
                parameterLocation: span(2),
                callerLocation: span(7),
                value: 5,
                numericKind: 'int',
              },
            ],
            symbols: [
              {
                symbolId: xA,
                localId: 'x',
                variableName: 'x',
                definitionLocation: span(2),
                kind: 'input',
                givenSource: { kind: 'parameter', parameterName: 'x' },
              },
              {
                symbolId: yA,
                localId: 'y',
                variableName: 'y',
                definitionLocation: span(3),
                kind: 'formula',
                address: { symbolId: yA, nodeKey: 'y0' },
              },
            ],
          },
        ],
        observations: [
          {
            symbolId: seedId,
            invocationId: 'root',
            kind: 'input',
            value: 1,
            numericKind: 'float',
            definitionLocation: span(1),
          },
          {
            symbolId: xA,
            invocationId: 'root/a',
            kind: 'input',
            value: 5,
            numericKind: 'int',
            definitionLocation: span(2),
          },
          {
            symbolId: yA,
            invocationId: 'root/a',
            kind: 'formula',
            value: 5,
            numericKind: 'int',
            definitionLocation: span(3),
          },
        ],
        methods: [
          {
            id: methodId,
            localId: 'm',
            invocationId: 'root',
            title: 'Step',
            moduleId: MOD,
            function: 'step',
            sourceHash: HASH,
            interfaceFingerprint: HASH,
            revision: HASH,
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
                    location: span(2),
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
                formulaText: '(x + 0)',
                nodes: [
                  {
                    key: 'y0',
                    location: span(3),
                    mode: 'FUNCTION',
                    funcSpec: { id: 'fg.add' },
                    funcArgs: [{ key: 'y_x' }, { key: 'y_zero' }],
                  },
                  {
                    key: 'y_x',
                    location: span(3),
                    mode: 'SYMBOL',
                    ref: { kind: 'name', name: 'x' },
                  },
                  {
                    key: 'y_zero',
                    location: span(3),
                    mode: 'LITERAL',
                    draft: '0',
                    literal: { kind: 'number', value: 0, numericKind: 'int' },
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
                    location: span(5),
                    mode: 'FUNCTION',
                    funcSpec: { id: 'fg.lt' },
                    funcArgs: [{ key: 'ck_y' }, { key: 'ck_10' }],
                  },
                  {
                    key: 'ck_y',
                    location: span(5),
                    mode: 'SYMBOL',
                    ref: { kind: 'name', name: 'y' },
                  },
                  {
                    key: 'ck_10',
                    location: span(5),
                    mode: 'LITERAL',
                    draft: '10',
                    literal: { kind: 'number', value: 10, numericKind: 'int' },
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
                    location: span(5),
                    mode: 'FUNCTION',
                    funcSpec: { id: 'fg.gt' },
                    funcArgs: [{ key: 'ap_x' }, { key: 'ap_0' }],
                  },
                  {
                    key: 'ap_x',
                    location: span(5),
                    mode: 'SYMBOL',
                    ref: { kind: 'name', name: 'x' },
                  },
                  {
                    key: 'ap_0',
                    location: span(5),
                    mode: 'LITERAL',
                    draft: '0',
                    literal: { kind: 'number', value: 0, numericKind: 'int' },
                  },
                ],
              },
            ],
            content: [
              { kind: 'quantity', variableName: 'x' },
              { kind: 'quantity', variableName: 'y' },
            ],
            helpers: [],
            location: span(6),
          },
        ],
        ...(includeTable
          ? {
              tables: [
                {
                  id: tableId,
                  localId: 't',
                  invocationId: 'root',
                  title: 'Cases',
                  methodId,
                  casesAxis: 'columns' as const,
                  inputs: ['x'],
                  outputs: ['y'],
                  cases: [
                    { heading: 'A', invocationId: 'root/a', sectionId: secA },
                  ],
                  cells: [
                    {
                      caseInvocationId: 'root/a',
                      heading: 'A',
                      quantity: 'x',
                      role: 'input' as const,
                      symbolId: xA,
                      unit: '',
                    },
                    {
                      caseInvocationId: 'root/a',
                      heading: 'A',
                      quantity: 'y',
                      role: 'output' as const,
                      symbolId: yA,
                      unit: '',
                    },
                  ],
                  location: span(8),
                },
              ],
            }
          : {}),
        checkOutcomes: [
          {
            methodId,
            invocationId: 'root/a',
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
        ],
        assets: [],
        versions: {
          pythonPackage: '1.2.0',
          pythonInterpreter: 'python3',
          pythonVersion: '3.12.0',
        },
      };
    };

    const groupedBase = buildMethodCoveredExecution(true);
    expect(
      ExecutionPayloadSchema.safeParse(groupedBase).success,
      JSON.stringify(ExecutionPayloadSchema.safeParse(groupedBase)),
    ).toBe(true);

    // 1. Method checks and applicability must remain strict (no sectionId field).
    const withMethodCheckSection = structuredClone(groupedBase) as unknown as {
      methods: {
        checks: Record<string, unknown>[];
        applicability: Record<string, unknown>[];
      }[];
    };
    withMethodCheckSection.methods[0].checks[0].sectionId = namespacedId(
      'section',
      'root/a',
      'step',
    );
    const parsedMethodCheckSection = ExecutionPayloadSchema.safeParse(
      withMethodCheckSection,
    );
    expect(parsedMethodCheckSection.success).toBe(false);

    const withMethodAppSection = structuredClone(groupedBase) as unknown as {
      methods: {
        checks: Record<string, unknown>[];
        applicability: Record<string, unknown>[];
      }[];
    };
    withMethodAppSection.methods[0].applicability[0].sectionId = namespacedId(
      'section',
      'root/a',
      'step',
    );
    expect(ExecutionPayloadSchema.safeParse(withMethodAppSection).success).toBe(
      false,
    );

    // 2. Method-covered invocations (grouped or ungrouped) cannot also carry
    //    standalone checks/applicability or standalone outcomes without methodId.
    for (const includeTable of [false, true]) {
      const label = includeTable ? 'grouped' : 'ungrouped';
      const base = buildMethodCoveredExecution(includeTable);
      expect(ExecutionPayloadSchema.safeParse(base).success, label).toBe(true);

      const withStandaloneCheck = structuredClone(base);
      withStandaloneCheck.invocations[1].checks = [
        {
          id: 'extra-check',
          targets: ['y'],
          explanation: 'Duplicate standalone check',
          predicateText: 'y < 10',
          nodes: structuredClone(base.methods?.[0].checks?.[0].nodes ?? []),
        },
      ];
      withStandaloneCheck.checkOutcomes?.push({
        invocationId: 'root/a',
        checkId: 'extra-check',
        value: true,
        usedKeys: ['ck', 'ck_10', 'ck_y'],
      });
      const parsedCheck = ExecutionPayloadSchema.safeParse(withStandaloneCheck);
      expect(parsedCheck.success, `${label} check`).toBe(false);
      if (!parsedCheck.success) {
        expect(
          parsedCheck.error.issues.some(
            (issue) =>
              issue.code === 'custom' &&
              issue.params?.diagnosticCode === 'INVALID_CHECK',
          ),
          `${label} check INVALID_CHECK`,
        ).toBe(true);
      }

      const withStandaloneApp = structuredClone(base);
      withStandaloneApp.invocations[1].applicability = [
        {
          id: 'extra-app',
          targets: ['x'],
          explanation: 'Duplicate standalone applicability',
          predicateText: 'x > 0',
          nodes: structuredClone(
            base.methods?.[0].applicability?.[0].nodes ?? [],
          ),
        },
      ];
      withStandaloneApp.applicabilityOutcomes?.push({
        invocationId: 'root/a',
        applicabilityId: 'extra-app',
        value: true,
        usedKeys: ['ap', 'ap_0', 'ap_x'],
      });
      const parsedApp = ExecutionPayloadSchema.safeParse(withStandaloneApp);
      expect(parsedApp.success, `${label} applicability`).toBe(false);
      if (!parsedApp.success) {
        expect(
          parsedApp.error.issues.some(
            (issue) =>
              issue.code === 'custom' &&
              issue.params?.diagnosticCode === 'INVALID_CHECK',
          ),
          `${label} applicability INVALID_CHECK`,
        ).toBe(true);
      }

      const withStandaloneOutcomeOnly = structuredClone(base);
      withStandaloneOutcomeOnly.checkOutcomes?.push({
        invocationId: 'root/a',
        checkId: 'y-limit',
        value: true,
        usedKeys: ['ck', 'ck_10', 'ck_y'],
      });
      const parsedOutcomeOnly = ExecutionPayloadSchema.safeParse(
        withStandaloneOutcomeOnly,
      );
      expect(parsedOutcomeOnly.success, `${label} outcome only`).toBe(false);
      if (!parsedOutcomeOnly.success) {
        expect(
          parsedOutcomeOnly.error.issues.some(
            (issue) =>
              issue.code === 'custom' &&
              issue.params?.diagnosticCode === 'CHECK_OUTCOME_MISMATCH',
          ),
          `${label} CHECK_OUTCOME_MISMATCH`,
        ).toBe(true);
      }
    }
  });
});
