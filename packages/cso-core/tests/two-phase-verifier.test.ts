import { describe, expect, test, vi } from 'vitest';
import {
  BatchRowDeltaSchema,
  type BatchRowDelta,
  type ExecutionPayload,
  ExecutionPayloadSchema,
  ExternalOutputReferenceCaseSchema,
  LegacyReferenceCaseSchema,
  type NumericKind,
  type PackedBatchRowDelta,
  PackedBatchRowDeltaSchema,
  type ReferenceCase,
  externalReferenceBindingFrom,
  namespacedId,
  parseExecutionResponse,
  prepareExecutionVerifier,
  referenceSourceBindingFrom,
  scopedGlyph,
  sourceClosureHash,
  verifyExecution,
} from '../src/index.ts';
import { exactCaptureHash } from '../src/contracts/common.ts';
import {
  bindAndValidateRowDelta,
  buildPreparedExecutionContext,
  materializeRowExecution,
} from '../src/verification/row-delta.ts';
import {
  DENSE_FLAG_DETERMINISTIC,
  DENSE_FLAG_EXACT,
  createFormulaEvaluator,
} from '../src/verification/evaluate.ts';
import {
  codeToNumericKind,
  numericKindToCode,
} from '../src/semantics/numeric.ts';
import chainCaptures from './fixtures/external-chain-executions.json';
import externalFixture from './fixtures/external-execution.json';
import helperChainCaptures from './fixtures/external-helper-chain-executions.json';

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});
const symId = (invocationId: string, localId: string) =>
  namespacedId('symbol', invocationId, localId);
const secId = (invocationId: string, localId = 'calculation') =>
  namespacedId('section', invocationId, localId);

const projectFullRowDelta = (
  execution: ExecutionPayload,
  options?: { readonly includeInputBindings?: boolean },
): BatchRowDelta => ({
  entry: {
    resolvedInputs: execution.entry.resolvedInputs,
    ...(execution.entry.resolvedInputKinds === undefined
      ? {}
      : { resolvedInputKinds: execution.entry.resolvedInputKinds }),
  },
  invocations: execution.invocations.map((inv) => ({
    id: inv.id,
    resolvedInputs: inv.resolvedInputs,
    ...(inv.resolvedInputKinds === undefined
      ? {}
      : { resolvedInputKinds: inv.resolvedInputKinds }),
    ...(options?.includeInputBindings
      ? { inputBindings: inv.inputBindings }
      : {}),
  })),
  observations: execution.observations.map((obs) => ({
    symbolId: obs.symbolId,
    value: obs.value,
    ...(obs.numericKind === undefined ? {} : { numericKind: obs.numericKind }),
  })),
  ...(execution.operationObservations === undefined
    ? {}
    : { operationObservations: execution.operationObservations }),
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
  ...(execution.externalCalls === undefined
    ? {}
    : {
        externalCalls: execution.externalCalls.map((call) => ({
          id: call.id,
          inputs: call.inputs.map((item) => ({
            name: item.name,
            value: item.value,
            ...(item.numericKind === undefined
              ? {}
              : { numericKind: item.numericKind }),
          })),
          outputs: call.outputs.map((item) => ({
            name: item.name,
            value: item.value,
            ...(item.numericKind === undefined
              ? {}
              : { numericKind: item.numericKind }),
          })),
          warnings: call.warnings,
        })),
      }),
  ...(execution.runId === undefined ? {} : { runId: execution.runId }),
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
});

const projectPackedRowDelta = (
  base: ExecutionPayload,
  execution: ExecutionPayload,
  options?: { readonly includeRootBindings?: boolean },
): PackedBatchRowDelta => {
  const kindChar = (kind: NumericKind | undefined, value: number): 'i' | 'f' =>
    kind === 'int'
      ? 'i'
      : kind === 'float'
        ? 'f'
        : Number.isSafeInteger(value) && !Object.is(value, -0)
          ? 'i'
          : 'f';

  const invById = new Map(execution.invocations.map((inv) => [inv.id, inv]));
  const iv: number[][] = [];
  const ik: string[] = [];
  for (const baseInv of base.invocations) {
    const inv = invById.get(baseInv.id);
    if (!inv) throw new Error(`Missing invocation ${baseInv.id}`);
    const vals: number[] = [];
    let kinds = '';
    for (const key of Object.keys(baseInv.resolvedInputs)) {
      const value = inv.resolvedInputs[key];
      if (value === undefined) {
        throw new Error(`Missing input ${key} on ${baseInv.id}`);
      }
      vals.push(value);
      kinds += kindChar(inv.resolvedInputKinds?.[key], value);
    }
    iv.push(vals);
    ik.push(kinds);
  }

  const obsById = new Map(execution.observations.map((obs) => [obs.symbolId, obs]));
  const ov: number[] = [];
  let ok = '';
  for (const baseObs of base.observations) {
    const obs = obsById.get(baseObs.symbolId);
    if (!obs) throw new Error(`Missing observation ${baseObs.symbolId}`);
    ov.push(obs.value);
    ok += kindChar(obs.numericKind, obs.value);
  }

  let uv: number[] | undefined;
  let uk: string | undefined;
  if (base.authoring !== undefined) {
    if (execution.authoring === undefined) {
      throw new Error('Missing authoring on execution');
    }
    const outByKey = new Map(
      execution.authoring.outputs.map((out) => [
        `${out.invocationId}\0${out.name}`,
        out,
      ]),
    );
    uv = [];
    uk = '';
    for (const baseOut of base.authoring.outputs) {
      const out = outByKey.get(`${baseOut.invocationId}\0${baseOut.name}`);
      if (!out) {
        throw new Error(`Missing output ${baseOut.invocationId}.${baseOut.name}`);
      }
      uv.push(out.value);
      uk += kindChar(out.numericKind, out.value);
    }
  }

  const rootInv = invById.get(base.entry.invocationId);
  let ex: PackedBatchRowDelta['ex'];
  if (base.externalCalls !== undefined) {
    const extById = new Map(
      (execution.externalCalls ?? []).map((call) => [call.id, call]),
    );
    ex = base.externalCalls.map((baseCall) => {
      const call = extById.get(baseCall.id);
      if (!call) throw new Error(`Missing external call ${baseCall.id}`);
      const inByName = new Map(call.inputs.map((item) => [item.name, item]));
      const outByName = new Map(call.outputs.map((item) => [item.name, item]));
      const inVals: number[] = [];
      let inKinds = '';
      for (const baseIn of baseCall.inputs) {
        const item = inByName.get(baseIn.name);
        if (!item) throw new Error(`Missing external input ${baseIn.name}`);
        inVals.push(item.value);
        inKinds += kindChar(item.numericKind, item.value);
      }
      const outVals: number[] = [];
      let outKinds = '';
      for (const baseOut of baseCall.outputs) {
        const item = outByName.get(baseOut.name);
        if (!item) throw new Error(`Missing external output ${baseOut.name}`);
        outVals.push(item.value);
        outKinds += kindChar(item.numericKind, item.value);
      }
      return [inVals, inKinds, outVals, outKinds, [...call.warnings]];
    });
  }

  return {
    iv,
    ik,
    ov,
    ok,
    ...(uv === undefined ? {} : { uv, uk }),
    ...(options?.includeRootBindings && rootInv !== undefined
      ? { rb: rootInv.inputBindings }
      : {}),
    ...(ex === undefined ? {} : { ex }),
    ...(execution.runId === undefined ? {} : { rid: execution.runId }),
    ...(execution.branchOutcomes === undefined
      ? {}
      : { br: execution.branchOutcomes }),
    ...(execution.booleanOutcomes === undefined
      ? {}
      : { bl: execution.booleanOutcomes }),
    ...(execution.checkOutcomes === undefined
      ? {}
      : { ck: execution.checkOutcomes }),
    ...(execution.applicabilityOutcomes === undefined
      ? {}
      : { ap: execution.applicabilityOutcomes }),
  };
};

const makeProtocol2Execution = ({
  x,
  xKind = 'float',
  areaOverride,
  outputOverride,
  operationObservationValue,
}: {
  x: number;
  xKind?: NumericKind;
  areaOverride?: number;
  outputOverride?: number;
  operationObservationValue?: number;
}): ExecutionPayload => {
  const moduleId = 'square.cso.py';
  const hash = 'a'.repeat(64);
  const sourceManifest = [{ moduleId, sha256: hash }];
  const xId = symId('root', 'x');
  const areaId = symId('root', 'area');
  const area = areaOverride ?? x * x;
  const outVal = outputOverride ?? area;
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Square',
      source: { id: 'square', metadata: {} },
      rootSectionIds: [secId('root')],
      sections: [
        {
          id: secId('root'),
          title: 'Square',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: xId,
                glyph: 'x',
                unit: 'm',
                valueTree: {
                  rootKey: 'n1',
                  result: { kind: 'number', value: x, numericKind: xKind },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: x, numericKind: xKind },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol',
              symbol: {
                id: areaId,
                glyph: 'A',
                unit: 'm^2',
                valueTree: {
                  rootKey: 'n2',
                  result: { kind: 'number', value: area, numericKind: xKind },
                  nodes: [
                    { key: 'n1', mode: 'SYMBOL', symbol: { id: xId } },
                    {
                      key: 'n2',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'n1' }, { key: 'n1' }],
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
          invocationId: 'root',
          parameterName: 'x',
          symbolId: xId,
          numericType: xKind,
          unit: 'm',
          location: span(moduleId, 2),
          origin: { kind: 'local' },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'area',
          symbolId: areaId,
          source: { kind: 'symbol', symbolId: areaId },
          location: span(moduleId, 20),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'area',
          symbolId: areaId,
          source: { kind: 'symbol', symbolId: areaId },
          location: span(moduleId, 20),
          value: outVal,
          numericKind: xKind,
        },
      ],
    },
    entry: {
      moduleId,
      function: 'square',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { x },
      resolvedInputKinds: { x: xKind },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'square',
        resolvedInputs: { x },
        resolvedInputKinds: { x: xKind },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(moduleId, 2),
            value: x,
            numericKind: xKind,
          },
        ],
        symbols: [
          {
            symbolId: xId,
            localId: 'x',
            variableName: 'x',
            definitionLocation: span(moduleId, 2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'x' },
          },
          {
            symbolId: areaId,
            localId: 'area',
            variableName: 'area',
            definitionLocation: span(moduleId, 10),
            kind: 'formula',
            address: { symbolId: areaId, nodeKey: 'n2' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: xId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(moduleId, 2),
        value: x,
        numericKind: xKind,
      },
      {
        symbolId: areaId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(moduleId, 10),
        value: area,
        numericKind: xKind,
      },
    ],
    ...(operationObservationValue === undefined
      ? {}
      : {
          operationObservations: [
            {
              address: { symbolId: areaId, nodeKey: 'n2' },
              invocationId: 'root',
              location: span(moduleId, 10),
              value: operationObservationValue,
              numericKind: xKind,
            },
          ],
        }),
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

const makeConditionalExecution = (x: number): ExecutionPayload => {
  const moduleId = 'cond.cso.py';
  const hash = 'b'.repeat(64);
  const sourceManifest = [{ moduleId, sha256: hash }];
  const xId = symId('root', 'x');
  const yId = symId('root', 'y');
  // y = 0.0 if x == 0.0 else 1.0 / x
  const y = x === 0 ? 0.0 : 1.0 / x;
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Conditional Guard',
      source: { id: 'cond', metadata: {} },
      rootSectionIds: [secId('root')],
      sections: [
        {
          id: secId('root'),
          title: 'Conditional Guard',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: xId,
                glyph: 'x',
                unit: '',
                valueTree: {
                  rootKey: 'n0',
                  result: { kind: 'number', value: x, numericKind: 'float' },
                  nodes: [
                    {
                      key: 'n0',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: x,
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
                id: yId,
                glyph: 'y',
                unit: '',
                valueTree: {
                  rootKey: 'c0',
                  result: { kind: 'number', value: y, numericKind: 'float' },
                  nodes: [
                    {
                      key: 'c0',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.cnd' },
                      funcArgs: [{ key: 'p0' }, { key: 't0' }, { key: 'f0' }],
                    },
                    {
                      key: 'p0',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.eq' },
                      funcArgs: [{ key: 'sx' }, { key: 'z0' }],
                    },
                    { key: 'sx', mode: 'SYMBOL', symbol: { id: xId } },
                    {
                      key: 'z0',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: 0.0,
                        numericKind: 'float',
                      },
                    },
                    {
                      key: 't0',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: 0.0,
                        numericKind: 'float',
                      },
                    },
                    {
                      key: 'f0',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.divide' },
                      funcArgs: [{ key: 'o1' }, { key: 'sx2' }],
                    },
                    {
                      key: 'o1',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: 1.0,
                        numericKind: 'float',
                      },
                    },
                    { key: 'sx2', mode: 'SYMBOL', symbol: { id: xId } },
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
          invocationId: 'root',
          parameterName: 'x',
          symbolId: xId,
          numericType: 'float',
          unit: '',
          location: span(moduleId, 2),
          origin: { kind: 'local' },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          source: { kind: 'symbol', symbolId: yId },
          location: span(moduleId, 12),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          source: { kind: 'symbol', symbolId: yId },
          location: span(moduleId, 12),
          value: y,
          numericKind: 'float',
        },
      ],
    },
    entry: {
      moduleId,
      function: 'guarded',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { x },
      resolvedInputKinds: { x: 'float' },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'guarded',
        resolvedInputs: { x },
        resolvedInputKinds: { x: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(moduleId, 2),
            value: x,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: xId,
            localId: 'x',
            variableName: 'x',
            definitionLocation: span(moduleId, 2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'x' },
          },
          {
            symbolId: yId,
            localId: 'y',
            variableName: 'y',
            definitionLocation: span(moduleId, 8),
            kind: 'formula',
            address: { symbolId: yId, nodeKey: 'c0' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: xId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(moduleId, 2),
        value: x,
        numericKind: 'float',
      },
      {
        symbolId: yId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(moduleId, 8),
        value: y,
        numericKind: 'float',
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

const makeAdditiveScaleExecution = (
  theta: number,
  residualOverride?: number,
): ExecutionPayload => {
  const moduleId = 'trig.cso.py';
  const hash = 'c'.repeat(64);
  const sourceManifest = [{ moduleId, sha256: hash }];
  const tId = symId('root', 'theta');
  const rId = symId('root', 'res');
  // res = (cos(theta)^2 + sin(theta)^2) - 1.0
  const exactRes = Math.cos(theta) ** 2 + Math.sin(theta) ** 2 - 1.0;
  const res = residualOverride ?? exactRes;
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Trig Cancellation',
      source: { id: 'trig', metadata: {} },
      rootSectionIds: [secId('root')],
      sections: [
        {
          id: secId('root'),
          title: 'Trig',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: tId,
                glyph: '\\theta',
                unit: 'rad',
                valueTree: {
                  rootKey: 'n0',
                  result: {
                    kind: 'number',
                    value: theta,
                    numericKind: 'float',
                  },
                  nodes: [
                    {
                      key: 'n0',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: theta,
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
                id: rId,
                glyph: 'r',
                unit: '',
                valueTree: {
                  rootKey: 'sub',
                  result: { kind: 'number', value: res, numericKind: 'float' },
                  nodes: [
                    {
                      key: 'sub',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.subtract' },
                      funcArgs: [{ key: 'add' }, { key: 'one' }],
                    },
                    {
                      key: 'add',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.add' },
                      funcArgs: [{ key: 'c2' }, { key: 's2' }],
                    },
                    {
                      key: 'c2',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'c' }, { key: 'c' }],
                    },
                    {
                      key: 's2',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 's' }, { key: 's' }],
                    },
                    {
                      key: 'c',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.cos' },
                      funcArgs: [{ key: 'st' }],
                    },
                    {
                      key: 's',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.sin' },
                      funcArgs: [{ key: 'st' }],
                    },
                    { key: 'st', mode: 'SYMBOL', symbol: { id: tId } },
                    {
                      key: 'one',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: 1.0,
                        numericKind: 'float',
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
          invocationId: 'root',
          parameterName: 'theta',
          symbolId: tId,
          numericType: 'float',
          unit: 'rad',
          location: span(moduleId, 2),
          origin: { kind: 'local' },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'res',
          symbolId: rId,
          source: { kind: 'symbol', symbolId: rId },
          location: span(moduleId, 12),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'res',
          symbolId: rId,
          source: { kind: 'symbol', symbolId: rId },
          location: span(moduleId, 12),
          value: res,
          numericKind: 'float',
        },
      ],
    },
    entry: {
      moduleId,
      function: 'trig',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { theta },
      resolvedInputKinds: { theta: 'float' },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'trig',
        resolvedInputs: { theta },
        resolvedInputKinds: { theta: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'theta',
            parameterLocation: span(moduleId, 2),
            value: theta,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: tId,
            localId: 'theta',
            variableName: 'theta',
            definitionLocation: span(moduleId, 2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'theta' },
          },
          {
            symbolId: rId,
            localId: 'res',
            variableName: 'res',
            definitionLocation: span(moduleId, 8),
            kind: 'formula',
            address: { symbolId: rId, nodeKey: 'sub' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: tId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(moduleId, 2),
        value: theta,
        numericKind: 'float',
      },
      {
        symbolId: rId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(moduleId, 8),
        value: res,
        numericKind: 'float',
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

const makeOptionalDefaultExecution = ({
  x,
  kSupplied,
  kValue,
}: {
  x: number;
  kSupplied: boolean;
  kValue: number;
}): ExecutionPayload => {
  const moduleId = 'opt.cso.py';
  const hash = 'd'.repeat(64);
  const sourceManifest = [{ moduleId, sha256: hash }];
  const xId = symId('root', 'x');
  const kId = symId('root', 'k');
  const yId = symId('root', 'y');
  const y = x * kValue;
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Optional Default',
      source: { id: 'opt', metadata: {} },
      rootSectionIds: [secId('root')],
      sections: [
        {
          id: secId('root'),
          title: 'Optional Default',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: xId,
                glyph: 'x',
                unit: 'm',
                valueTree: {
                  rootKey: 'n1',
                  result: { kind: 'number', value: x, numericKind: 'float' },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: x,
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
                id: kId,
                glyph: 'k',
                unit: '',
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number',
                    value: kValue,
                    numericKind: 'float',
                  },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: kValue,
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
                id: yId,
                glyph: 'y',
                unit: 'm',
                valueTree: {
                  rootKey: 'n3',
                  result: { kind: 'number', value: y, numericKind: 'float' },
                  nodes: [
                    { key: 'n1', mode: 'SYMBOL', symbol: { id: xId } },
                    { key: 'n2', mode: 'SYMBOL', symbol: { id: kId } },
                    {
                      key: 'n3',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'n1' }, { key: 'n2' }],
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
          invocationId: 'root',
          parameterName: 'x',
          symbolId: xId,
          numericType: 'float',
          unit: 'm',
          location: span(moduleId, 2),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root',
          parameterName: 'k',
          symbolId: kId,
          numericType: 'float',
          unit: '',
          location: span(moduleId, 3),
          origin: { kind: 'local' },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          source: { kind: 'symbol', symbolId: yId },
          location: span(moduleId, 12),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          source: { kind: 'symbol', symbolId: yId },
          location: span(moduleId, 12),
          value: y,
          numericKind: 'float',
        },
      ],
    },
    entry: {
      moduleId,
      function: 'scale',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { x, k: kValue },
      resolvedInputKinds: { x: 'float', k: 'float' },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'scale',
        resolvedInputs: { x, k: kValue },
        resolvedInputKinds: { x: 'float', k: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(moduleId, 2),
            value: x,
            numericKind: 'float',
          },
          kSupplied
            ? {
                kind: 'entrySupplied',
                parameterName: 'k',
                parameterLocation: span(moduleId, 3),
                value: kValue,
                numericKind: 'float',
              }
            : {
                kind: 'parsedDefault',
                parameterName: 'k',
                parameterLocation: span(moduleId, 3),
                defaultLocation: span(moduleId, 4),
                value: kValue,
                numericKind: 'float',
              },
        ],
        symbols: [
          {
            symbolId: xId,
            localId: 'x',
            variableName: 'x',
            definitionLocation: span(moduleId, 2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'x' },
          },
          {
            symbolId: kId,
            localId: 'k',
            variableName: 'k',
            definitionLocation: span(moduleId, 3),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'k' },
          },
          {
            symbolId: yId,
            localId: 'y',
            variableName: 'y',
            definitionLocation: span(moduleId, 8),
            kind: 'formula',
            address: { symbolId: yId, nodeKey: 'n3' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: xId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(moduleId, 2),
        value: x,
        numericKind: 'float',
      },
      {
        symbolId: kId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(moduleId, 3),
        value: kValue,
        numericKind: 'float',
      },
      {
        symbolId: yId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(moduleId, 8),
        value: y,
        numericKind: 'float',
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

const makeChildBoundsExecution = ({
  rootValue,
  childResolved = rootValue,
  childBounds = { gt: 10 },
  inherited = true,
  oneUlpFormula = false,
}: {
  rootValue: number;
  childResolved?: number;
  childBounds?: { gt?: number; le?: number; reason?: string };
  inherited?: boolean;
  oneUlpFormula?: boolean;
}): ExecutionPayload => {
  const rootMod = 'root.cso.py';
  const childMod = 'child.cso.py';
  const sourceManifest = [
    { moduleId: rootMod, sha256: '1'.repeat(64) },
    { moduleId: childMod, sha256: '2'.repeat(64) },
  ];
  const rootW = symId('root', 'w');
  const rootCalc = symId('root', 'c');
  const childW = symId('root/child', 'w');
  const childY = symId('root/child', 'y');
  const passedSym = oneUlpFormula ? rootCalc : rootW;
  const childInputSym = inherited ? passedSym : childW;
  const childYVal = childResolved * 2;
  const oneUlpEvaluated = rootValue + 2.220446049250313e-16;
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Child Bounds',
      source: { id: 'child-bounds', metadata: {} },
      rootSectionIds: [secId('root')],
      sections: [
        {
          id: secId('root'),
          title: 'Root',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: rootW,
                glyph: 'w',
                unit: 'm',
                bounds: { gt: 0 },
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number',
                    value: rootValue,
                    numericKind: 'float',
                  },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        value: rootValue,
                        numericKind: 'float',
                      },
                    },
                  ],
                },
              },
            },
            ...(oneUlpFormula
              ? [
                  {
                    kind: 'symbol' as const,
                    symbol: {
                      id: rootCalc,
                      glyph: 'c',
                      unit: 'm',
                      valueTree: {
                        rootKey: 'c3',
                        result: {
                          kind: 'number' as const,
                          value: oneUlpEvaluated,
                          numericKind: 'float' as const,
                        },
                        nodes: [
                          {
                            key: 'c1',
                            mode: 'SYMBOL' as const,
                            symbol: { id: rootW },
                          },
                          {
                            key: 'c2',
                            mode: 'LITERAL' as const,
                            literal: {
                              kind: 'number' as const,
                              value: 2.220446049250313e-16,
                              numericKind: 'float' as const,
                            },
                          },
                          {
                            key: 'c3',
                            mode: 'FUNCTION' as const,
                            funcSpec: { id: 'fg.add' },
                            funcArgs: [{ key: 'c1' }, { key: 'c2' }],
                          },
                        ],
                      },
                    },
                  },
                ]
              : []),
          ],
        },
        {
          id: secId('root/child'),
          title: 'Child',
          items: [
            ...(inherited
              ? []
              : [
                  {
                    kind: 'symbol' as const,
                    symbol: {
                      id: childW,
                      glyph: scopedGlyph('w', 'child'),
                      unit: 'm',
                      bounds: childBounds,
                      valueTree: {
                        rootKey: 'n1',
                        result: {
                          kind: 'number' as const,
                          value: childResolved,
                          numericKind: 'float' as const,
                        },
                        nodes: [
                          {
                            key: 'n1',
                            mode: 'SYMBOL' as const,
                            symbol: { id: passedSym },
                          },
                        ],
                      },
                    },
                  },
                ]),
            {
              kind: 'symbol',
              symbol: {
                id: childY,
                glyph: scopedGlyph('y', 'child'),
                unit: 'm',
                valueTree: {
                  rootKey: 'n3',
                  result: {
                    kind: 'number',
                    value: childYVal,
                    numericKind: 'float',
                  },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'SYMBOL',
                      symbol: { id: childInputSym },
                      ...(inherited
                        ? {
                            metadata: {
                              parameterName: 'w',
                              location: span(childMod, 6),
                            },
                          }
                        : {}),
                    },
                    {
                      key: 'n2',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 2, numericKind: 'int' },
                    },
                    {
                      key: 'n3',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'n1' }, { key: 'n2' }],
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
          invocationId: 'root',
          parameterName: 'w',
          symbolId: rootW,
          numericType: 'float',
          unit: 'm',
          bounds: { gt: 0 },
          location: span(rootMod, 2),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root/child',
          parameterName: 'w',
          symbolId: childInputSym,
          numericType: 'float',
          unit: 'm',
          bounds: childBounds,
          location: span(childMod, 2),
          origin: inherited
            ? oneUlpFormula
              ? { kind: 'symbol', symbolId: rootCalc }
              : { kind: 'parameter', invocationId: 'root', parameterName: 'w' }
            : { kind: 'local' },
        },
      ],
      uses: inherited
        ? [
            {
              invocationId: 'root/child',
              parameterName: 'w',
              address: { symbolId: childY, nodeKey: 'n1' },
              location: span(childMod, 6),
            },
          ]
        : [],
      outputDeclarations: [
        {
          invocationId: 'root/child',
          name: 'y',
          symbolId: childY,
          source: { kind: 'symbol', symbolId: childY },
          location: span(childMod, 10),
        },
      ],
      outputs: [
        {
          invocationId: 'root/child',
          name: 'y',
          symbolId: childY,
          source: { kind: 'symbol', symbolId: childY },
          location: span(childMod, 10),
          value: childYVal,
          numericKind: 'float',
        },
      ],
    },
    entry: {
      moduleId: rootMod,
      function: 'root_fn',
      sourceHash: '1'.repeat(64),
      invocationId: 'root',
      resolvedInputs: { w: rootValue },
      resolvedInputKinds: { w: 'float' },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId: rootMod,
        function: 'root_fn',
        resolvedInputs: { w: rootValue },
        resolvedInputKinds: { w: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'w',
            parameterLocation: span(rootMod, 2),
            value: rootValue,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: rootW,
            localId: 'w',
            variableName: 'w',
            definitionLocation: span(rootMod, 2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'w' },
          },
          ...(oneUlpFormula
            ? [
                {
                  symbolId: rootCalc,
                  localId: 'c',
                  variableName: 'c',
                  definitionLocation: span(rootMod, 5),
                  kind: 'formula' as const,
                  address: { symbolId: rootCalc, nodeKey: 'c3' },
                },
              ]
            : []),
        ],
      },
      {
        id: 'root/child',
        parentInvocationId: 'root',
        callBindingName: 'child',
        callSite: span(rootMod, 8),
        moduleId: childMod,
        function: 'child_fn',
        resolvedInputs: { w: childResolved },
        resolvedInputKinds: { w: 'float' },
        inputBindings: [
          {
            kind: 'callerSymbol',
            parameterName: 'w',
            parameterLocation: span(childMod, 2),
            callerLocation: span(rootMod, 8),
            source: {
              symbolId: passedSym,
              nodeKey: oneUlpFormula ? 'c3' : 'n1',
            },
          },
        ],
        symbols: [
          ...(inherited
            ? []
            : [
                {
                  symbolId: childW,
                  localId: 'w',
                  variableName: 'w',
                  definitionLocation: span(childMod, 2),
                  kind: 'input' as const,
                  givenSource: {
                    kind: 'parameter' as const,
                    parameterName: 'w',
                  },
                },
              ]),
          {
            symbolId: childY,
            localId: 'y',
            variableName: 'y',
            definitionLocation: span(childMod, 6),
            kind: 'formula',
            address: { symbolId: childY, nodeKey: 'n3' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: rootW,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(rootMod, 2),
        value: rootValue,
        numericKind: 'float',
      },
      ...(oneUlpFormula
        ? [
            {
              symbolId: rootCalc,
              invocationId: 'root',
              kind: 'formula' as const,
              definitionLocation: span(rootMod, 5),
              value: oneUlpEvaluated,
              numericKind: 'float' as const,
            },
          ]
        : []),
      ...(inherited
        ? []
        : [
            {
              symbolId: childW,
              invocationId: 'root/child',
              kind: 'input' as const,
              definitionLocation: span(childMod, 2),
              value: childResolved,
              numericKind: 'float' as const,
            },
          ]),
      {
        symbolId: childY,
        invocationId: 'root/child',
        kind: 'formula',
        definitionLocation: span(childMod, 6),
        value: childYVal,
        numericKind: 'float',
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

const makeProtocol5Execution = (val: number): ExecutionPayload => {
  const mod = 'proto5.cso.py';
  const hash = '5'.repeat(64);
  const sourceManifest = [{ moduleId: mod, sha256: hash }];
  const loc = (line: number) => span(mod, line);
  const rootValId = symId('root', 'val');
  const outId = symId('root/a', 'out');
  const methodId = namespacedId('method', 'root', 'm');
  const tableId = namespacedId('table', 'root', 't');
  const rootSec = secId('root', 'root');
  const caseSec = secId('root/a', 'case');
  const condTrue = val > 10.0;
  const outVal = condTrue ? val : 0.0;

  const predSymbolic = [
    {
      key: 'p0',
      location: loc(5),
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'p1' }, { key: 'p2' }],
    },
    {
      key: 'p1',
      location: loc(5),
      mode: 'SYMBOL' as const,
      ref: { kind: 'name' as const, name: 'val' },
    },
    {
      key: 'p2',
      location: loc(5),
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: 10.0,
      },
    },
  ];
  const outSymbolic = [
    {
      key: 'o0',
      location: loc(5),
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'p0' }, { key: 'p1' }, { key: 'z0' }],
    },
    ...predSymbolic,
    {
      key: 'z0',
      location: loc(5),
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: 0.0,
      },
    },
  ];
  const outCaptured = [
    {
      key: 'o0',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'p0' }, { key: 'p1' }, { key: 'z0' }],
    },
    {
      key: 'p0',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.gt' },
      funcArgs: [{ key: 'p1' }, { key: 'p2' }],
    },
    {
      key: 'p1',
      mode: 'SYMBOL' as const,
      symbol: { id: rootValId },
      metadata: { parameterName: 'val', location: loc(5) },
    },
    {
      key: 'p2',
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: 10.0,
      },
    },
    {
      key: 'z0',
      mode: 'LITERAL' as const,
      literal: {
        kind: 'number' as const,
        numericKind: 'float' as const,
        value: 0.0,
      },
    },
  ];
  const quantities = [
    {
      variableName: 'val',
      localId: 'val',
      kind: 'input' as const,
      role: 'input' as const,
      selectionName: 'val',
      glyph: 'v',
      description: 'Input value',
      unit: '',
      formulaText: 'val',
      nodes: [],
    },
    {
      variableName: 'out',
      localId: 'out',
      kind: 'formula' as const,
      role: 'output' as const,
      selectionName: 'out',
      glyph: 'y',
      description: 'Output value',
      unit: '',
      formulaText: 'val if val > 10.0 else 0.0',
      nodes: outSymbolic,
    },
  ];
  const content = [
    { kind: 'quantity' as const, variableName: 'out' },
    { kind: 'boolean' as const, localId: 'b' },
    { kind: 'check' as const, localId: 'c' },
    { kind: 'applicability' as const, localId: 'a' },
  ];
  const booleans = [
    {
      id: 'b',
      description: 'Is above threshold',
      predicateText: 'v > 10',
      expression: { kind: 'predicate' as const, nodes: predSymbolic },
    },
  ];
  const checks = [
    {
      id: 'c',
      targets: ['out'],
      explanation: 'Above threshold check',
      predicateText: 'v > 10',
      nodes: predSymbolic,
    },
  ];
  const applicability = [
    {
      id: 'a',
      targets: ['out'],
      explanation: 'Applies above threshold',
      predicateText: 'v > 10',
      nodes: predSymbolic,
    },
  ];
  const branchUsed = condTrue
    ? ['o0', 'p0', 'p1', 'p2']
    : ['o0', 'p0', 'p1', 'p2', 'z0'];
  const branchLabel = condTrue ? 'v' : '0';

  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.3.0',
      title: 'Protocol 5 Outcomes',
      source: { id: 'proto5', metadata: {} },
      rootSectionIds: [rootSec],
      sections: [
        {
          id: rootSec,
          title: 'Root',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: rootValId,
                glyph: 'v',
                unit: '',
                valueTree: {
                  rootKey: 'v0',
                  result: { kind: 'number', numericKind: 'float', value: val },
                  nodes: [
                    {
                      key: 'v0',
                      mode: 'LITERAL',
                      literal: {
                        kind: 'number',
                        numericKind: 'float',
                        value: val,
                      },
                    },
                  ],
                },
              },
            },
            { kind: 'method', id: methodId },
            { kind: 'table', id: tableId },
          ],
        },
        {
          id: caseSec,
          title: 'Case A',
          metadata: { invocationId: 'root/a' },
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: outId,
                glyph: scopedGlyph('y', 'a'),
                unit: '',
                valueTree: {
                  rootKey: 'o0',
                  result: {
                    kind: 'number',
                    numericKind: 'float',
                    value: outVal,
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
      version: '2',
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'val',
          symbolId: rootValId,
          numericType: 'float',
          unit: '',
          location: loc(2),
          origin: { kind: 'local' },
        },
        {
          invocationId: 'root/a',
          parameterName: 'val',
          symbolId: rootValId,
          numericType: 'float',
          unit: '',
          location: loc(4),
          origin: {
            kind: 'parameter',
            invocationId: 'root',
            parameterName: 'val',
          },
        },
      ],
      uses: [
        {
          invocationId: 'root/a',
          parameterName: 'val',
          address: { symbolId: outId, nodeKey: 'p1' },
          location: loc(5),
        },
      ],
      outputDeclarations: [
        {
          invocationId: 'root/a',
          name: 'out',
          symbolId: outId,
          source: { kind: 'symbol', symbolId: outId },
          location: loc(8),
        },
      ],
      outputs: [
        {
          invocationId: 'root/a',
          name: 'out',
          symbolId: outId,
          value: outVal,
          numericKind: 'float',
          source: { kind: 'symbol', symbolId: outId },
          location: loc(8),
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'root_fn',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { val },
      resolvedInputKinds: { val: 'float' },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId: mod,
        function: 'root_fn',
        resolvedInputs: { val },
        resolvedInputKinds: { val: 'float' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'val',
            parameterLocation: loc(2),
            value: val,
            numericKind: 'float',
          },
        ],
        symbols: [
          {
            symbolId: rootValId,
            localId: 'val',
            variableName: 'val',
            definitionLocation: loc(2),
            kind: 'input',
            givenSource: { kind: 'parameter', parameterName: 'val' },
          },
        ],
      },
      {
        id: 'root/a',
        moduleId: mod,
        function: 'case_fn',
        parentInvocationId: 'root',
        callBindingName: 'a',
        callSite: loc(10),
        resolvedInputs: { val },
        resolvedInputKinds: { val: 'float' },
        inputBindings: [
          {
            kind: 'callerSymbol',
            parameterName: 'val',
            parameterLocation: loc(4),
            callerLocation: loc(10),
            source: { symbolId: rootValId, nodeKey: 'v0' },
          },
        ],
        symbols: [
          {
            symbolId: outId,
            localId: 'out',
            variableName: 'out',
            definitionLocation: loc(5),
            kind: 'formula',
            address: { symbolId: outId, nodeKey: 'o0' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: rootValId,
        invocationId: 'root',
        kind: 'input',
        value: val,
        numericKind: 'float',
        definitionLocation: loc(2),
      },
      {
        symbolId: outId,
        invocationId: 'root/a',
        kind: 'formula',
        value: outVal,
        numericKind: 'float',
        definitionLocation: loc(5),
      },
    ],
    methods: [
      {
        id: methodId,
        localId: 'm',
        invocationId: 'root',
        title: 'M',
        moduleId: mod,
        function: 'case_fn',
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
        casesAxis: 'columns',
        inputs: ['val'],
        outputs: ['out'],
        cases: [{ heading: 'A', invocationId: 'root/a', sectionId: caseSec }],
        cells: [
          {
            caseInvocationId: 'root/a',
            heading: 'A',
            quantity: 'val',
            role: 'input',
            symbolId: rootValId,
            unit: '',
          },
          {
            caseInvocationId: 'root/a',
            heading: 'A',
            quantity: 'out',
            role: 'output',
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
        value: condTrue,
        usedKeys: branchUsed,
        label: branchLabel,
      },
    ],
    booleanOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        booleanId: 'b',
        value: condTrue,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
    checkOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        checkId: 'c',
        value: condTrue,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
    applicabilityOutcomes: [
      {
        methodId,
        invocationId: 'root/a',
        applicabilityId: 'a',
        value: condTrue,
        usedKeys: ['p0', 'p1', 'p2'],
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  });
};

describe('two-phase core verifier', () => {
  test('verifies base and subsequent compact protocol 2 rows with 100% verifyExecution parity and preserves frozen fast path', () => {
    const base = makeProtocol2Execution({ x: 3.0 });
    const parsed = parseExecutionResponse({
      protocolVersion: '2',
      ok: true,
      diagnostics: [],
      execution: base,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success || !parsed.data.ok) {
      throw new Error('Expected parsed execution response');
    }

    const spy = vi.spyOn(ExecutionPayloadSchema, 'safeParse');
    try {
      const verifier = prepareExecutionVerifier(parsed.data.execution);
      expect(verifier.ok).toBe(true);
      expect(spy).toHaveBeenCalledTimes(0);

      expect(verifier.verifyBase()).toEqual(
        verifyExecution({ execution: parsed.data.execution }),
      );

      for (const rowExec of [
        makeProtocol2Execution({ x: 5.5 }),
        makeProtocol2Execution({ x: 7.0, areaOverride: 50.0 }),
        makeProtocol2Execution({ x: 4.0, outputOverride: 17.0 }),
        makeProtocol2Execution({ x: 2.5, operationObservationValue: 6.25 }),
        makeProtocol2Execution({ x: 2.5, operationObservationValue: 9.0 }),
      ]) {
        const delta = BatchRowDeltaSchema.parse(projectFullRowDelta(rowExec));
        const rowReport = verifier.verifyRow(delta);
        const golden = verifyExecution({ execution: rowExec });
        expect(rowReport).toEqual(golden);
      }
      expect(spy).toHaveBeenCalledTimes(5);
    } finally {
      spy.mockRestore();
    }
  });

  test('switches active and dormant conditional branches cleanly without leaking evaluator state', () => {
    const baseZero = makeConditionalExecution(0.0);
    const verifier = prepareExecutionVerifier(baseZero);
    expect(verifier.ok).toBe(true);

    for (const x of [0.0, 4.0, -0.0, -2.5, 0.0, 0.125]) {
      const rowExec = makeConditionalExecution(x);
      const report = verifier.verifyRow(projectFullRowDelta(rowExec));
      const golden = verifyExecution({ execution: rowExec });
      expect(report.ok).toBe(true);
      expect(report).toEqual(golden);
    }
  });

  test('matches signed zero, int/float numeric kinds, INPUT_TYPE_MISMATCH, and additive scale widening', () => {
    // 1. Signed zero & int/float kinds
    const baseFloat = makeProtocol2Execution({ x: 3.0, xKind: 'float' });
    const floatVerifier = prepareExecutionVerifier(baseFloat);

    const negZeroExec = makeProtocol2Execution({ x: -0.0, xKind: 'float' });
    expect(floatVerifier.verifyRow(projectFullRowDelta(negZeroExec))).toEqual(
      verifyExecution({ execution: negZeroExec }),
    );

    const baseInt = makeProtocol2Execution({ x: 3, xKind: 'int' });
    const intVerifier = prepareExecutionVerifier(baseInt);
    const validIntRow = makeProtocol2Execution({ x: 7, xKind: 'int' });
    expect(intVerifier.verifyRow(projectFullRowDelta(validIntRow))).toEqual(
      verifyExecution({ execution: validIntRow }),
    );

    // Int parameter receiving float resolvedInputKind fails closed with INPUT_TYPE_MISMATCH.
    const badFloatKind = projectFullRowDelta(validIntRow);
    const floatKindReport = intVerifier.verifyRow({
      ...badFloatKind,
      entry: { resolvedInputs: { x: 7 }, resolvedInputKinds: { x: 'float' } },
      invocations: [
        {
          id: 'root',
          resolvedInputs: { x: 7 },
          resolvedInputKinds: { x: 'float' },
        },
      ],
    });
    expect(floatKindReport.ok).toBe(false);
    expect(floatKindReport.checks.executionValidity.status).toBe('failed');
    expect(floatKindReport.diagnostics.map((d) => d.code)).toContain(
      'INPUT_TYPE_MISMATCH',
    );

    // Int parameter receiving float observation fails closed with INPUT_TYPE_MISMATCH.
    const badObsKind = intVerifier.verifyRow({
      ...badFloatKind,
      observations: badFloatKind.observations.map((obs, index) =>
        index === 0 ? { ...obs, numericKind: 'float' as const } : obs,
      ),
    });
    expect(badObsKind.ok).toBe(false);
    expect(badObsKind.diagnostics.map((d) => d.code)).toContain(
      'INPUT_TYPE_MISMATCH',
    );

    // Int parameter receiving -0 with numericKind: 'int' fails schema validation.
    const negZeroInt = intVerifier.verifyRow({
      ...badFloatKind,
      entry: { resolvedInputs: { x: -0 }, resolvedInputKinds: { x: 'int' } },
      invocations: [
        {
          id: 'root',
          resolvedInputs: { x: -0 },
          resolvedInputKinds: { x: 'int' },
        },
      ],
    });
    expect(negZeroInt.ok).toBe(false);
    expect(negZeroInt.diagnostics.map((d) => d.code)).toContain(
      'NUMERIC_KIND_MISMATCH',
    );

    // 2. Additive scale widening
    const baseTrig = makeAdditiveScaleExecution(0.1);
    const trigVerifier = prepareExecutionVerifier(baseTrig);
    for (const [theta, override] of [
      [0.2, 0.0], // 1-ULP cancellation within additive operand scale
      [0.3, 1e-13], // Within 1e-12 * 1.0 additive scale
      [0.3, 1e-9], // Exceeds additive scale -> FORMULA_MISMATCH
    ] as const) {
      const exec = makeAdditiveScaleExecution(theta, override);
      const rowReport = trigVerifier.verifyRow(projectFullRowDelta(exec));
      const golden = verifyExecution({ execution: exec });
      expect(rowReport).toEqual(golden);
    }
  });

  test('enforces child parameterBounds (root, stricter child, unused inherited binding, 1-ULP crossing)', () => {
    const baseInherited = makeChildBoundsExecution({
      rootValue: 15.0,
      inherited: true,
    });
    const inheritedVerifier = prepareExecutionVerifier(baseInherited);
    for (const rowExec of [
      makeChildBoundsExecution({ rootValue: 20.0, inherited: true }),
      makeChildBoundsExecution({ rootValue: 5.0, inherited: true }), // fails child gt: 10
      makeChildBoundsExecution({ rootValue: 0.0, inherited: true }), // fails root gt: 0 & child gt: 10
    ]) {
      const report = inheritedVerifier.verifyRow(projectFullRowDelta(rowExec));
      const golden = verifyExecution({ execution: rowExec });
      expect(report).toEqual(golden);
    }

    const baseLocal = makeChildBoundsExecution({
      rootValue: 15.0,
      inherited: false,
    });
    const localVerifier = prepareExecutionVerifier(baseLocal);
    const childBad = makeChildBoundsExecution({
      rootValue: 5.0,
      inherited: false,
    });
    expect(localVerifier.verifyRow(projectFullRowDelta(childBad))).toEqual(
      verifyExecution({ execution: childBad }),
    );

    const baseUlp = makeChildBoundsExecution({
      rootValue: 0.5,
      childResolved: 0.5,
      childBounds: { le: 1 },
      inherited: true,
      oneUlpFormula: true,
    });
    const ulpVerifier = prepareExecutionVerifier(baseUlp);
    const ulpCrossing = makeChildBoundsExecution({
      rootValue: 1.0,
      childResolved: 1.0,
      childBounds: { le: 1 },
      inherited: true,
      oneUlpFormula: true,
    });
    const ulpReport = ulpVerifier.verifyRow(projectFullRowDelta(ulpCrossing));
    expect(ulpReport.ok).toBe(false);
    expect(ulpReport.diagnostics.map((d) => d.code)).toContain(
      'INPUT_OUT_OF_RANGE',
    );
    expect(ulpReport).toEqual(verifyExecution({ execution: ulpCrossing }));
  });

  test('handles optional root inputs switching between parsedDefault and entrySupplied in both directions', () => {
    // Direction 1: Base uses parsedDefault (k=2.0), row supplies entrySupplied (k=5.0), next row returns to default.
    const baseDefault = makeOptionalDefaultExecution({
      x: 3.0,
      kSupplied: false,
      kValue: 2.0,
    });
    const defaultVerifier = prepareExecutionVerifier(baseDefault);

    const rowSupplied = makeOptionalDefaultExecution({
      x: 4.0,
      kSupplied: true,
      kValue: 5.0,
    });
    const suppliedReport = defaultVerifier.verifyRow(
      projectFullRowDelta(rowSupplied, { includeInputBindings: true }),
    );
    expect(suppliedReport.ok).toBe(true);
    expect(suppliedReport).toEqual(verifyExecution({ execution: rowSupplied }));

    // Tampering k without updating inputBindings fails against base's parsedDefault (2.0).
    const tamperedDefault = defaultVerifier.verifyRow(
      projectFullRowDelta(rowSupplied, { includeInputBindings: false }),
    );
    expect(tamperedDefault.ok).toBe(false);
    expect(tamperedDefault.diagnostics.map((d) => d.code)).toContain(
      'INPUT_MISMATCH',
    );

    // Direction 2: Base uses entrySupplied (k=5.0), row omits k and uses parsedDefault (k=2.0).
    const suppliedVerifier = prepareExecutionVerifier(rowSupplied);
    const backToDefault = makeOptionalDefaultExecution({
      x: 6.0,
      kSupplied: false,
      kValue: 2.0,
    });
    const defaultReport = suppliedVerifier.verifyRow(
      projectFullRowDelta(backToDefault, { includeInputBindings: true }),
    );
    expect(defaultReport.ok).toBe(true);
    expect(defaultReport).toEqual(
      verifyExecution({ execution: backToDefault }),
    );

    // Tampered root inputBindings with invalid kind ('callerLiteral') fails closed.
    const badRootBinding = projectFullRowDelta(rowSupplied, {
      includeInputBindings: true,
    });
    const firstBinding = badRootBinding.invocations[0].inputBindings?.[0];
    if (!firstBinding) throw new Error('Expected base inputBinding');
    const invalidKindReport = defaultVerifier.verifyRow({
      ...badRootBinding,
      invocations: [
        {
          ...badRootBinding.invocations[0],
          inputBindings: [
            firstBinding,
            {
              kind: 'callerLiteral',
              parameterName: 'k',
              parameterLocation: span('opt.cso.py', 3),
              callerLocation: span('opt.cso.py', 3),
              value: 5.0,
              numericKind: 'float',
            },
          ],
        },
      ],
    });
    expect(invalidKindReport.ok).toBe(false);
    expect(invalidKindReport.checks.executionValidity.status).toBe('failed');
    expect(invalidKindReport.diagnostics.map((d) => d.code)).toContain(
      'INVALID_INPUT_BINDING',
    );
  });

  test('verifies protocol 3/5 branch, boolean, check, and applicability outcomes and rejects tampered outcomes', () => {
    const baseTrue = makeProtocol5Execution(20.0);
    const verifier = prepareExecutionVerifier(baseTrue);
    expect(verifier.ok).toBe(true);
    expect(verifier.verifyBase()).toEqual(
      verifyExecution({ execution: baseTrue }),
    );

    // Flip all outcomes from true -> false on a delta row.
    const rowFalse = makeProtocol5Execution(5.0);
    const falseDelta = projectFullRowDelta(rowFalse);
    const falseReport = verifier.verifyRow(falseDelta);
    expect(falseReport.ok).toBe(true);
    expect(falseReport).toEqual(verifyExecution({ execution: rowFalse }));

    // Tamper each outcome type individually and assert exact diagnostic code parity.
    const cases: [string, BatchRowDelta][] = [
      [
        'BRANCH_OUTCOME_MISMATCH',
        { ...falseDelta, branchOutcomes: baseTrue.branchOutcomes },
      ],
      [
        'BOOLEAN_OUTCOME_MISMATCH',
        { ...falseDelta, booleanOutcomes: baseTrue.booleanOutcomes },
      ],
      [
        'CHECK_OUTCOME_MISMATCH',
        { ...falseDelta, checkOutcomes: baseTrue.checkOutcomes },
      ],
      [
        'APPLICABILITY_OUTCOME_MISMATCH',
        {
          ...falseDelta,
          applicabilityOutcomes: baseTrue.applicabilityOutcomes,
        },
      ],
    ];
    for (const [expectedCode, tampered] of cases) {
      const report = verifier.verifyRow(tampered);
      expect(report.ok).toBe(false);
      expect(report.checks.executionValidity.status).toBe('failed');
      expect(report.diagnostics.map((d) => d.code)).toContain(expectedCode);
    }
  });

  test('verifies protocol 4 external calls, warnings, captureHash, and signed-zero parity', () => {
    for (const captures of [chainCaptures, helperChainCaptures]) {
      const [first, second] = captures.map((item) =>
        ExecutionPayloadSchema.parse(item),
      );
      if (!first || !second) throw new Error('Missing chain fixture');
      const verifier = prepareExecutionVerifier(first);
      expect(verifier.ok).toBe(true);
      expect(verifier.verifyBase()).toEqual(
        verifyExecution({ execution: first }),
      );
      const rowReport = verifier.verifyRow(projectFullRowDelta(second));
      const golden = verifyExecution({ execution: second });
      expect(rowReport.ok).toBe(true);
      expect(rowReport).toEqual(golden);
    }

    // External fixture with warnings + signed-zero boundary mismatch tests.
    const baseExt = ExecutionPayloadSchema.parse(
      structuredClone(externalFixture),
    );
    const extVerifier = prepareExecutionVerifier(baseExt);
    const withWarning = structuredClone(baseExt);
    withWarning.runId = '11111111-1111-4111-8111-111111111111';
    const firstCall = withWarning.externalCalls?.[0];
    if (!firstCall) throw new Error('Expected external call');
    firstCall.warnings = ['UserWarning: synthetic notice'];
    const warningReport = extVerifier.verifyRow(
      projectFullRowDelta(withWarning),
    );
    expect(warningReport.ok).toBe(true);
    expect(warningReport).toEqual(verifyExecution({ execution: withWarning }));

    // Signed-zero boundary tamper: external input -0 vs invocation resolvedInputs +0.
    const zeroBase = structuredClone(baseExt);
    const lenId = symId('root', 'length');
    const areaId = symId('root/first', '__cso_result_0');
    const doubledId = symId('root', 'doubled');
    const signedZeroDelta: BatchRowDelta = {
      entry: {
        resolvedInputs: { length: 0.0 },
        resolvedInputKinds: { length: 'float' },
      },
      invocations: [
        {
          id: 'root',
          resolvedInputs: { length: 0.0 },
          resolvedInputKinds: { length: 'float' },
          inputBindings: [
            {
              kind: 'entrySupplied',
              parameterName: 'length',
              parameterLocation:
                zeroBase.invocations[0].inputBindings[0].parameterLocation,
              value: 0.0,
              numericKind: 'float',
            },
          ],
        },
        {
          id: 'root/first',
          resolvedInputs: { length: 0.0 },
          resolvedInputKinds: { length: 'float' },
        },
      ],
      observations: [
        { symbolId: lenId, value: 0.0, numericKind: 'float' },
        { symbolId: areaId, value: 0.0, numericKind: 'float' },
        {
          symbolId: symId('root/first', '__cso_result_1'),
          value: 1,
          numericKind: 'int',
        },
        { symbolId: doubledId, value: 0.0, numericKind: 'float' },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'doubled',
          value: 0.0,
          numericKind: 'float',
        },
        {
          invocationId: 'root/first',
          name: 'area',
          value: 0.0,
          numericKind: 'float',
        },
        {
          invocationId: 'root/first',
          name: 'count',
          value: 1,
          numericKind: 'int',
        },
      ],
      externalCalls: [
        {
          id: 'root/first',
          inputs: [{ name: 'length', value: -0.0, numericKind: 'float' }],
          outputs: [
            { name: 'area', value: 0.0, numericKind: 'float' },
            { name: 'count', value: 1, numericKind: 'int' },
          ],
          warnings: [],
        },
      ],
      runId: '22222222-2222-4222-8222-222222222222',
    };
    const signedZeroMismatch = extVerifier.verifyRow(signedZeroDelta);
    expect(signedZeroMismatch.ok).toBe(false);
    expect(signedZeroMismatch.checks.executionValidity.status).toBe('failed');
    expect(signedZeroMismatch.diagnostics.map((d) => d.code)).toContain(
      'EXTERNAL_BOUNDARY_MISMATCH',
    );

    // Missing runId on external row fails closed with INCOMPATIBLE_CONTRACT.
    const noRunId = { ...signedZeroDelta };
    delete noRunId.runId;
    const missingRunIdReport = extVerifier.verifyRow(noRunId);
    expect(missingRunIdReport.ok).toBe(false);
    expect(missingRunIdReport.diagnostics.map((d) => d.code)).toContain(
      'INCOMPATIBLE_CONTRACT',
    );
  });

  test('matches pre-indexed legacy and external --reference cases in O(1) with exact parity', () => {
    const base = makeProtocol2Execution({ x: 3.0 });
    const rowPosZero = makeProtocol2Execution({ x: 0.0 });
    const rowNegZero = makeProtocol2Execution({ x: -0.0 });
    const rowFive = makeProtocol2Execution({ x: 5.0 });
    const rowSeven = makeProtocol2Execution({ x: 7.0 });
    const areaId = symId('root', 'area');

    const refBasis = {
      method: 'Analytic',
      derivation: 'x * x',
      sourceDescription: 'Synthetic reference',
    };
    const legacyCases: ReferenceCase[] = [
      LegacyReferenceCaseSchema.parse({
        id: 'case-five-pass',
        revision: '1',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowFive),
        expected: [
          { symbolId: areaId, value: 25.0, numericKind: 'float', unit: 'm^2' },
        ],
      }),
      LegacyReferenceCaseSchema.parse({
        id: 'case-neg-zero-mismatch',
        revision: '1',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowNegZero),
        expected: [
          { symbolId: areaId, value: 1.0, numericKind: 'float', unit: 'm^2' },
        ],
      }),
      LegacyReferenceCaseSchema.parse({
        id: 'case-seven-tolerant',
        revision: '2',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowSeven),
        tolerance: { absolute: 0.05 },
        expected: [
          {
            symbolId: areaId,
            value: 49.02,
            numericKind: 'float',
            unit: 'm^2',
          },
        ],
      }),
    ];

    const verifier = prepareExecutionVerifier(base, {
      referenceCases: legacyCases,
    });
    for (const rowExec of [base, rowPosZero, rowNegZero, rowFive, rowSeven]) {
      const rowReport = verifier.verifyRow(projectFullRowDelta(rowExec));
      const golden = verifyExecution({
        execution: rowExec,
        referenceCases: legacyCases,
      });
      expect(rowReport).toEqual(golden);
    }

    // BoundReferenceCase unit mismatch parity without re-parsing ExecutionPayloadSchema.
    const badUnitCase: ReferenceCase[] = [
      LegacyReferenceCaseSchema.parse({
        id: 'bad-unit',
        revision: '1',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowFive),
        expected: [
          { symbolId: areaId, value: 25.0, numericKind: 'float', unit: 'mm^2' },
        ],
      }),
    ];
    const badUnitVerifier = prepareExecutionVerifier(base, {
      referenceCases: badUnitCase,
    });
    expect(badUnitVerifier.verifyRow(projectFullRowDelta(rowFive))).toEqual(
      verifyExecution({ execution: rowFive, referenceCases: badUnitCase }),
    );

    // Invalid referenceCases array fails independentReferenceAgreement while keeping sourceToDocumentConsistency passed.
    const invalidRefCases = [
      { id: '', revision: '1' },
    ] as unknown as ReferenceCase[];
    const invalidRefVerifier = prepareExecutionVerifier(base, {
      referenceCases: invalidRefCases,
    });
    expect(invalidRefVerifier.verifyRow(projectFullRowDelta(rowFive))).toEqual(
      verifyExecution({ execution: rowFive, referenceCases: invalidRefCases }),
    );

    // External references: multiple disjoint cases covering separate outputs of the same run.
    const baseExt = ExecutionPayloadSchema.parse(
      structuredClone(externalFixture),
    );
    const extCases: ReferenceCase[] = [
      ExternalOutputReferenceCaseSchema.parse({
        kind: 'externalOutputs',
        id: 'ext-area',
        revision: '1',
        basis: refBasis,
        binding: externalReferenceBindingFrom(baseExt),
        expected: [
          {
            externalCallId: 'root/first',
            outputName: 'area',
            value: 9.0,
            unit: 'm^2',
          },
        ],
      }),
      ExternalOutputReferenceCaseSchema.parse({
        kind: 'externalOutputs',
        id: 'ext-count',
        revision: '1',
        basis: refBasis,
        binding: externalReferenceBindingFrom(baseExt),
        expected: [
          {
            externalCallId: 'root/first',
            outputName: 'count',
            value: 1,
            unit: '',
          },
        ],
      }),
    ];
    const extVerifier = prepareExecutionVerifier(baseExt, {
      referenceCases: extCases,
    });
    const extDelta = projectFullRowDelta(baseExt);
    const extReport = extVerifier.verifyRow(extDelta);
    const extGolden = verifyExecution({
      execution: baseExt,
      referenceCases: extCases,
    });
    expect(extReport.ok).toBe(true);
    expect(extReport.externalReferenceCoverage?.status).toBe('complete');
    expect(extReport).toEqual(extGolden);
  });

  test('fails closed on every category of tampered BatchRowDelta and recovers cleanly on the next row', () => {
    const base = makeProtocol2Execution({ x: 3.0 });
    const verifier = prepareExecutionVerifier(base);
    const validDelta = projectFullRowDelta(makeProtocol2Execution({ x: 4.0 }));
    const areaId = symId('root', 'area');

    const invalidCases: [string, unknown, string][] = [
      [
        'extra top-level key',
        { ...validDelta, extra: 1 },
        'SCHEMA_UNRECOGNIZED_KEYS',
      ],
      [
        'missing root invocation',
        {
          ...validDelta,
          invocations: [{ id: 'root/other', resolvedInputs: { x: 4 } }],
        },
        'MISSING_ROOT_INVOCATION',
      ],
      [
        'duplicate observation',
        {
          ...validDelta,
          observations: [
            ...validDelta.observations,
            validDelta.observations[0],
          ],
        },
        'DUPLICATE_OBSERVATION',
      ],
      [
        'missing observation',
        { ...validDelta, observations: [validDelta.observations[0]] },
        'MISSING_OBSERVATION',
      ],
      [
        'orphan observation',
        {
          ...validDelta,
          observations: [
            ...validDelta.observations,
            {
              symbolId: symId('root', 'ghost'),
              value: 1,
              numericKind: 'float',
            },
          ],
        },
        'ORPHAN_OBSERVATION',
      ],
      [
        'missing authoring outputs',
        { ...validDelta, outputs: undefined },
        'OUTPUT_OBSERVATION_COVERAGE',
      ],
      [
        'duplicate authoring output',
        {
          ...validDelta,
          outputs: [
            ...(validDelta.outputs ?? []),
            ...(validDelta.outputs?.slice(0, 1) ?? []),
          ],
        },
        'DUPLICATE_AUTHORING_IDENTITY',
      ],
      [
        'entry vs root value mismatch',
        {
          ...validDelta,
          entry: {
            resolvedInputs: { x: 99.0 },
            resolvedInputKinds: { x: 'float' },
          },
        },
        'ENTRY_INVOCATION_MISMATCH',
      ],
      [
        'entry vs root kind mismatch',
        {
          ...validDelta,
          entry: {
            resolvedInputs: { x: 4.0 },
            resolvedInputKinds: { x: 'int' },
          },
        },
        'INPUT_NUMERIC_KIND_MISMATCH',
      ],
      [
        'unexpected externalCalls on pure protocol 2 base',
        {
          ...validDelta,
          externalCalls: [],
          runId: '33333333-3333-4333-8333-333333333333',
        },
        'INCOMPATIBLE_CONTRACT',
      ],
      [
        'unexpected branchOutcomes on pure protocol 2 base',
        {
          ...validDelta,
          branchOutcomes: [
            {
              invocationId: 'root',
              symbolId: areaId,
              nodeKey: 'n2',
              value: true,
              usedKeys: ['n2'],
              label: 'x',
            },
          ],
        },
        'BRANCH_OUTCOME_MISMATCH',
      ],
      [
        'NaN observation value',
        {
          ...validDelta,
          observations: [
            validDelta.observations[0],
            { symbolId: areaId, value: Number.NaN, numericKind: 'float' },
          ],
        },
        'NON_FINITE_NUMBER',
      ],
      [
        'tampered symbolResults cache mismatch',
        {
          ...validDelta,
          symbolResults: [
            {
              symbolId: areaId,
              result: { kind: 'number', value: 999.0, numericKind: 'float' },
            },
          ],
        },
        'CACHE_MISMATCH',
      ],
    ];

    for (const [label, tampered, expectedCode] of invalidCases) {
      const report = verifier.verifyRow(tampered as BatchRowDelta);
      expect(report.ok, label).toBe(false);
      expect(
        report.diagnostics.map((d) => d.code),
        label,
      ).toContain(expectedCode);
    }

    // Tampered non-numeric literal inside dormant conditional branch fails structurally just like verifyExecution.
    const condVerifier = prepareExecutionVerifier(
      makeConditionalExecution(0.0),
    );
    const condTampered = condVerifier.verifyRow({
      ...projectFullRowDelta(makeConditionalExecution(0.0)),
      symbolLiterals: [
        {
          symbolId: symId('root', 'x'),
          literal: { kind: 'string', value: 'bad' },
        },
      ],
    });
    expect(condTampered.ok).toBe(false);
    expect(condTampered.diagnostics.map((d) => d.code)).toContain(
      'NONNUMERIC_LITERAL',
    );
    // Clean recovery on next row:
    expect(
      condVerifier.verifyRow(projectFullRowDelta(makeConditionalExecution(2.0)))
        .ok,
    ).toBe(true);

    // Invalid base fails closed without throwing and clones invalidReport per call.
    const invalidBase = prepareExecutionVerifier({
      broken: true,
    } as unknown as ExecutionPayload);
    expect(invalidBase.ok).toBe(false);
    const firstInvalid = invalidBase.verifyBase();
    const secondInvalid = invalidBase.verifyRow(validDelta);
    expect(firstInvalid).toEqual(invalidBase.invalidReport);
    expect(secondInvalid).toEqual(invalidBase.invalidReport);
    expect(firstInvalid).not.toBe(secondInvalid);
    expect(firstInvalid).not.toBe(invalidBase.invalidReport);

    // Clean recovery on protocol 2 verifier after all tampered rows:
    expect(verifier.verifyRow(validDelta).ok).toBe(true);
  });

  test('locks static child inputBindings, anchors base-known root parsedDefaults, and enforces table method-binding and literal-root invariants', () => {
    // 1. Tampered child inputBindings must be rejected even if child resolvedInputs/observations/outputs match.
    const childBase = makeChildBoundsExecution({
      rootValue: 15.0,
      childResolved: 15.0,
    });
    const childVerifier = prepareExecutionVerifier(childBase);
    expect(childVerifier.ok).toBe(true);
    const childRow = makeChildBoundsExecution({
      rootValue: 15.0,
      childResolved: 19.0,
    });
    const baseChildInv = childBase.invocations.find((i) => i.id !== 'root');
    const firstChildBinding = baseChildInv?.inputBindings[0];
    if (!baseChildInv || !firstChildBinding) {
      throw new Error('Missing child invocation binding');
    }
    const tamperedChildBindings = projectFullRowDelta(childRow);
    const tamperedChildReport = childVerifier.verifyRow({
      ...tamperedChildBindings,
      invocations: tamperedChildBindings.invocations.map((inv) =>
        inv.id === baseChildInv.id
          ? {
              ...inv,
              inputBindings: [
                {
                  kind: 'callerLiteral' as const,
                  parameterName: firstChildBinding.parameterName,
                  parameterLocation: firstChildBinding.parameterLocation,
                  callerLocation: span('root.cso.py', 4),
                  value: 19.0,
                  numericKind: 'float' as const,
                },
              ],
            }
          : inv,
      ),
    });
    expect(tamperedChildReport.ok).toBe(false);
    expect(tamperedChildReport.diagnostics.map((d) => d.code)).toContain(
      'INVALID_INPUT_BINDING',
    );

    // 2. Tampered root parsedDefault value when baseExecution already recorded parsedDefault must be rejected.
    const defaultBase = makeOptionalDefaultExecution({
      x: 4.0,
      kSupplied: false,
      kValue: 2.0,
    });
    const defaultVerifier = prepareExecutionVerifier(defaultBase);
    const tamperedDefaultRow = makeOptionalDefaultExecution({
      x: 4.0,
      kSupplied: false,
      kValue: 999.0,
    });
    const tamperedRootInv = tamperedDefaultRow.invocations[0];
    if (!tamperedRootInv) throw new Error('Missing root invocation');
    const tamperedDefaultDelta = projectFullRowDelta(tamperedDefaultRow);
    const tamperedDefaultReport = defaultVerifier.verifyRow({
      ...tamperedDefaultDelta,
      invocations: tamperedDefaultDelta.invocations.map((inv) =>
        inv.id === 'root'
          ? {
              ...inv,
              inputBindings: tamperedRootInv.inputBindings,
            }
          : inv,
      ),
    });
    expect(tamperedDefaultReport.ok).toBe(false);
    expect(tamperedDefaultReport.diagnostics.map((d) => d.code)).toContain(
      'INVALID_INPUT_BINDING',
    );

    // 3. symbolLiterals targeting a non-LITERAL (FUNCTION) root must be rejected.
    const proto2Base = makeProtocol2Execution({ x: 3.0 });
    const proto2Verifier = prepareExecutionVerifier(proto2Base);
    const nonLiteralReport = proto2Verifier.verifyRow({
      ...projectFullRowDelta(makeProtocol2Execution({ x: 5.0 })),
      symbolLiterals: [
        {
          symbolId: symId('root', 'area'),
          literal: { kind: 'number', value: 25.0, numericKind: 'float' },
        },
      ],
    });
    expect(nonLiteralReport.ok).toBe(false);
    expect(nonLiteralReport.diagnostics.map((d) => d.code)).toContain(
      'INVALID_NODE_PAYLOAD',
    );

    // 4. Exact diagnostic parity (fields, paths, codes) for INPUT_TYPE_MISMATCH.
    const intBase = makeProtocol2Execution({ x: 3, xKind: 'int' });
    if (intBase.authoring?.parameters[0]) {
      intBase.authoring.parameters[0].numericType = 'int';
    }
    const intVerifier = prepareExecutionVerifier(intBase);
    expect(intVerifier.ok).toBe(true);
    const floatInputExec = structuredClone(intBase);
    floatInputExec.entry.resolvedInputKinds = { x: 'float' };
    const floatRootInv = floatInputExec.invocations[0];
    if (!floatRootInv) throw new Error('Missing root invocation');
    floatRootInv.resolvedInputKinds = { x: 'float' };
    const expectedTypeMismatch = verifyExecution({ execution: floatInputExec });
    const actualTypeMismatch = intVerifier.verifyRow({
      ...projectFullRowDelta(intBase),
      entry: { resolvedInputs: { x: 3 }, resolvedInputKinds: { x: 'float' } },
      invocations: [
        {
          id: 'root',
          resolvedInputs: { x: 3 },
          resolvedInputKinds: { x: 'float' },
        },
      ],
    });
    expect(actualTypeMismatch).toEqual(expectedTypeMismatch);

    // 5. Stale per-node node.result caches on LITERAL, SYMBOL, and root FUNCTION nodes match verifyExecution identically (including cacheCounts and materializeRowExecution).
    const attachExporterCaches = (execution: ExecutionPayload): ExecutionPayload => {
      const copy = structuredClone(execution);
      for (const section of copy.cso.sections) {
        for (const item of section.items) {
          if (item.kind !== 'symbol') continue;
          const symObs = copy.observations.find(
            (o) => o.symbolId === item.symbol.id,
          );
          for (const node of item.symbol.valueTree.nodes) {
            if (node.mode === 'LITERAL' && node.literal) {
              node.result = node.literal;
              if (node.literal.kind === 'number') {
                node.draft = `${node.literal.value}.0`;
              }
            } else if (node.mode === 'SYMBOL' && node.symbol?.id) {
              const refObs = copy.observations.find(
                (o) => o.symbolId === node.symbol?.id,
              );
              if (refObs) {
                node.result = {
                  kind: 'number',
                  value: refObs.value,
                  numericKind: refObs.numericKind,
                };
              }
            } else if (
              node.mode === 'FUNCTION' &&
              node.key === item.symbol.valueTree.rootKey &&
              symObs
            ) {
              node.result = {
                kind: 'number',
                value: symObs.value,
                numericKind: symObs.numericKind,
              };
            }
          }
        }
      }
      return copy;
    };
    const cachedNodeBase = attachExporterCaches(proto2Base);
    const cachedNodeChanged = attachExporterCaches(
      makeProtocol2Execution({ x: 7.0 }),
    );
    const cachedVerifier = prepareExecutionVerifier(cachedNodeBase);
    expect(cachedVerifier.ok).toBe(true);
    expect(cachedVerifier.verifyBase()).toEqual(
      verifyExecution({ execution: cachedNodeBase }),
    );
    const changedDelta = projectFullRowDelta(makeProtocol2Execution({ x: 7.0 }));
    const changedRowReport = cachedVerifier.verifyRow(changedDelta);
    const expectedChangedReport = verifyExecution({
      execution: cachedNodeChanged,
    });
    expect(changedRowReport.ok).toBe(true);
    expect(changedRowReport).toEqual(expectedChangedReport);

    const parsedCachedBase = ExecutionPayloadSchema.parse(cachedNodeBase);
    const cachedCtx = buildPreparedExecutionContext(parsedCachedBase, []);
    const boundChanged = bindAndValidateRowDelta(cachedCtx, changedDelta);
    expect(boundChanged.ok).toBe(true);
    if (boundChanged.ok) {
      const materialized = materializeRowExecution(
        cachedCtx,
        boundChanged.rowState,
      );
      expect(ExecutionPayloadSchema.safeParse(materialized).success).toBe(true);
      expect(verifyExecution({ execution: materialized })).toEqual(
        expectedChangedReport,
      );
    }

    // 6. Stale base structuralFailures are cleared when a valid row replaces a non-numeric base literal.
    const badLitBase = structuredClone(proto2Base);
    const firstSec = badLitBase.cso.sections[0];
    const xItem = firstSec?.items[0];
    if (xItem?.kind !== 'symbol' || !xItem.symbol.valueTree.nodes[0]) {
      throw new Error('Missing x symbol');
    }
    xItem.symbol.valueTree.nodes[0].literal = {
      kind: 'string',
      value: 'bad',
    };
    const badLitVerifier = prepareExecutionVerifier(badLitBase);
    expect(badLitVerifier.ok).toBe(true);
    expect(badLitVerifier.verifyBase().ok).toBe(false);
    const recoveredReport = badLitVerifier.verifyRow(
      projectFullRowDelta(makeProtocol2Execution({ x: 5.0 })),
    );
    expect(recoveredReport.ok).toBe(true);

    // 7. Protocol 1: outputs: [] is rejected and legacyReferenceKeyForRow handles dynamic parameter key sets.
    const proto1Base = structuredClone(proto2Base);
    delete proto1Base.authoring;
    const proto1RootInv = proto1Base.invocations[0];
    if (!proto1RootInv) throw new Error('Missing proto1 root invocation');
    const proto1Ref = LegacyReferenceCaseSchema.parse({
      id: 'proto1-ref',
      revision: '1',
      basis: {
        method: 'Analytic',
        derivation: '3 * 3 = 9',
        sourceDescription: 'Unit test',
      },
      binding: {
        entryModuleId: proto1Base.entry.moduleId,
        entrySourceHash: proto1Base.entry.sourceHash,
        sourceClosureHash: proto1Base.sourceClosureHash,
        function: proto1Base.entry.function,
        resolvedInputs: { x: 3.0 },
      },
      expected: [
        {
          symbolId: symId('root', 'area'),
          value: 9.0,
          unit: 'm^2',
        },
      ],
    });
    const proto1Verifier = prepareExecutionVerifier(proto1Base, {
      referenceCases: [proto1Ref],
    });
    expect(proto1Verifier.ok).toBe(true);
    expect(
      proto1Verifier.verifyBase().checks.independentReferenceAgreement.status,
    ).toBe('passed');

    const proto1DeltaBase = projectFullRowDelta(proto1Base);
    const emptyOutputsReport = proto1Verifier.verifyRow({
      ...proto1DeltaBase,
      outputs: [],
    });
    expect(emptyOutputsReport.ok).toBe(false);
    expect(emptyOutputsReport.diagnostics.map((d) => d.code)).toContain(
      'INCOMPATIBLE_CONTRACT',
    );

    const extraKeyReport = proto1Verifier.verifyRow({
      ...proto1DeltaBase,
      entry: {
        resolvedInputs: { x: 3.0, extra: 1.0 },
        resolvedInputKinds: { x: 'float', extra: 'float' },
      },
      invocations: [
        {
          id: 'root',
          resolvedInputs: { x: 3.0, extra: 1.0 },
          resolvedInputKinds: { x: 'float', extra: 'float' },
          inputBindings: [
            ...proto1RootInv.inputBindings,
            {
              kind: 'entrySupplied',
              parameterName: 'extra',
              parameterLocation: span(proto1Base.entry.moduleId, 3),
              value: 1.0,
              numericKind: 'float',
            },
          ],
        },
      ],
    });
    expect(extraKeyReport.ok).toBe(true);
    expect(extraKeyReport.checks.independentReferenceAgreement.status).toBe(
      'not_applicable',
    );

    // 8. Protocol 5 table invocation changing resolvedInputs on a literal parameter triggers validateMethodBindings.
    const p5Base = makeProtocol5Execution(4.0);
    const p5Verifier = prepareExecutionVerifier(p5Base);
    expect(p5Verifier.ok).toBe(true);
    const tableInv = p5Base.invocations.find((i) => i.id !== 'root');
    const firstParam = tableInv
      ? Object.keys(tableInv.resolvedInputs)[0]
      : undefined;
    if (tableInv && firstParam !== undefined) {
      const mutatedP5 = structuredClone(p5Base);
      const mutatedInv = mutatedP5.invocations.find(
        (i) => i.id === tableInv.id,
      );
      if (mutatedInv) {
        mutatedInv.resolvedInputs[firstParam] = 999.0;
        const expectedP5 = verifyExecution({ execution: mutatedP5 });
        const actualP5 = p5Verifier.verifyRow(projectFullRowDelta(mutatedP5));
        expect(actualP5.ok).toBe(expectedP5.ok);
        expect(actualP5.checks.executionValidity.status).toBe(
          expectedP5.checks.executionValidity.status,
        );
      }
    }
  });
});

describe('packed row delta verifier (verifyPackedRow)', () => {
  test('matches verifyRow and verifyExecution bit-for-bit across Protocols 1-5, conditionals, signed zero, bounds, defaults, external calls, and --reference', () => {
    // 1. Protocol 2 (valid, tampered observation, tampered output, signed zero, int/int exactness)
    const proto2Base = makeProtocol2Execution({ x: 3.0 });
    const proto2Verifier = prepareExecutionVerifier(proto2Base);
    for (const rowExec of [
      makeProtocol2Execution({ x: 5.5 }),
      makeProtocol2Execution({ x: -0.0, xKind: 'float' }),
      makeProtocol2Execution({ x: 7.0, areaOverride: 50.0 }),
      makeProtocol2Execution({ x: 4.0, outputOverride: 17.0 }),
    ]) {
      const packed = projectPackedRowDelta(proto2Base, rowExec);
      expect(PackedBatchRowDeltaSchema.safeParse(packed).success).toBe(true);
      const packedReport = proto2Verifier.verifyPackedRow(packed);
      const deltaReport = proto2Verifier.verifyRow(projectFullRowDelta(rowExec));
      const golden = verifyExecution({ execution: rowExec });
      expect(packedReport).toEqual(deltaReport);
      expect(packedReport).toEqual(golden);
    }

    const intBase = makeProtocol2Execution({ x: 3, xKind: 'int' });
    const intVerifier = prepareExecutionVerifier(intBase);
    const intRow = makeProtocol2Execution({ x: 7, xKind: 'int' });
    const intPacked = projectPackedRowDelta(intBase, intRow);
    expect(PackedBatchRowDeltaSchema.safeParse(intPacked).success).toBe(true);
    expect(intVerifier.verifyPackedRow(intPacked)).toEqual(
      verifyExecution({ execution: intRow }),
    );
    // Int parameter receiving float kind fails closed with INPUT_TYPE_MISMATCH.
    const badFloatKind = intVerifier.verifyPackedRow({
      ...intPacked,
      ik: ['f'],
    });
    expect(badFloatKind.ok).toBe(false);
    expect(badFloatKind.diagnostics.map((d) => d.code)).toContain(
      'INPUT_TYPE_MISMATCH',
    );
    const badObsKind = intVerifier.verifyPackedRow({
      ...intPacked,
      ok: 'fi',
    });
    expect(badObsKind.ok).toBe(false);
    expect(badObsKind.diagnostics.map((d) => d.code)).toContain(
      'INPUT_TYPE_MISMATCH',
    );

    // 2. Lazy fg.cnd conditional branching (inactive 1/0 branch never evaluated, no state leak)
    const condBase = makeConditionalExecution(0.0);
    const condVerifier = prepareExecutionVerifier(condBase);
    for (const x of [0.0, 4.0, -0.0, -2.5, 0.0, 0.125]) {
      const rowExec = makeConditionalExecution(x);
      const packed = projectPackedRowDelta(condBase, rowExec);
      const packedReport = condVerifier.verifyPackedRow(packed);
      expect(packedReport.ok).toBe(true);
      expect(packedReport).toEqual(
        condVerifier.verifyRow(projectFullRowDelta(rowExec)),
      );
      expect(packedReport).toEqual(verifyExecution({ execution: rowExec }));
    }

    // 3. Additive cancellation scale widening (passing within scale & failing beyond scale)
    const trigBase = makeAdditiveScaleExecution(0.1);
    const trigVerifier = prepareExecutionVerifier(trigBase);
    for (const [theta, override] of [
      [0.2, 0.0],
      [0.3, 1e-13],
      [0.3, 1e-9],
    ] as const) {
      const exec = makeAdditiveScaleExecution(theta, override);
      const packed = projectPackedRowDelta(trigBase, exec);
      expect(trigVerifier.verifyPackedRow(packed)).toEqual(
        verifyExecution({ execution: exec }),
      );
    }

    // 4. Child parameterBounds (root, stricter child, local, 1-ULP crossing)
    const boundsBase = makeChildBoundsExecution({
      rootValue: 15.0,
      inherited: true,
    });
    const boundsVerifier = prepareExecutionVerifier(boundsBase);
    for (const rowExec of [
      makeChildBoundsExecution({ rootValue: 20.0, inherited: true }),
      makeChildBoundsExecution({ rootValue: 5.0, inherited: true }),
      makeChildBoundsExecution({ rootValue: 0.0, inherited: true }),
    ]) {
      const packed = projectPackedRowDelta(boundsBase, rowExec);
      expect(boundsVerifier.verifyPackedRow(packed)).toEqual(
        verifyExecution({ execution: rowExec }),
      );
    }
    const ulpBase = makeChildBoundsExecution({
      rootValue: 0.5,
      childResolved: 0.5,
      childBounds: { le: 1 },
      inherited: true,
      oneUlpFormula: true,
    });
    const ulpVerifier = prepareExecutionVerifier(ulpBase);
    const ulpCrossing = makeChildBoundsExecution({
      rootValue: 1.0,
      childResolved: 1.0,
      childBounds: { le: 1 },
      inherited: true,
      oneUlpFormula: true,
    });
    const ulpPackedReport = ulpVerifier.verifyPackedRow(
      projectPackedRowDelta(ulpBase, ulpCrossing),
    );
    expect(ulpPackedReport.ok).toBe(false);
    expect(ulpPackedReport.diagnostics.map((d) => d.code)).toContain(
      'INPUT_OUT_OF_RANGE',
    );
    expect(ulpPackedReport).toEqual(verifyExecution({ execution: ulpCrossing }));

    // 5. Optional root inputs transitioning parsedDefault <-> entrySupplied via rb
    const baseDefault = makeOptionalDefaultExecution({
      x: 3.0,
      kSupplied: false,
      kValue: 2.0,
    });
    const defaultVerifier = prepareExecutionVerifier(baseDefault);
    const rowSupplied = makeOptionalDefaultExecution({
      x: 4.0,
      kSupplied: true,
      kValue: 5.0,
    });
    const packedWithRb = projectPackedRowDelta(baseDefault, rowSupplied, {
      includeRootBindings: true,
    });
    expect(PackedBatchRowDeltaSchema.safeParse(packedWithRb).success).toBe(true);
    expect(defaultVerifier.verifyPackedRow(packedWithRb)).toEqual(
      verifyExecution({ execution: rowSupplied }),
    );
    // Omitting rb when changing defaulted k fails against base's parsedDefault (2.0).
    const omittedRbReport = defaultVerifier.verifyPackedRow(
      projectPackedRowDelta(baseDefault, rowSupplied, {
        includeRootBindings: false,
      }),
    );
    expect(omittedRbReport.ok).toBe(false);
    expect(omittedRbReport.diagnostics.map((d) => d.code)).toContain(
      'INPUT_MISMATCH',
    );
    // Reverse direction: entrySupplied -> parsedDefault
    const suppliedVerifier = prepareExecutionVerifier(rowSupplied);
    const backToDefault = makeOptionalDefaultExecution({
      x: 6.0,
      kSupplied: false,
      kValue: 2.0,
    });
    expect(
      suppliedVerifier.verifyPackedRow(
        projectPackedRowDelta(rowSupplied, backToDefault, {
          includeRootBindings: true,
        }),
      ),
    ).toEqual(verifyExecution({ execution: backToDefault }));

    // 6. Protocol 3/5 outcomes + tampered outcomes
    const p5Base = makeProtocol5Execution(20.0);
    const p5Verifier = prepareExecutionVerifier(p5Base);
    const p5False = makeProtocol5Execution(5.0);
    const p5Packed = projectPackedRowDelta(p5Base, p5False);
    expect(PackedBatchRowDeltaSchema.safeParse(p5Packed).success).toBe(true);
    expect(p5Verifier.verifyPackedRow(p5Packed)).toEqual(
      verifyExecution({ execution: p5False }),
    );
    for (const [code, tampered] of [
      ['BRANCH_OUTCOME_MISMATCH', { ...p5Packed, br: p5Base.branchOutcomes }],
      ['BOOLEAN_OUTCOME_MISMATCH', { ...p5Packed, bl: p5Base.booleanOutcomes }],
      ['CHECK_OUTCOME_MISMATCH', { ...p5Packed, ck: p5Base.checkOutcomes }],
      [
        'APPLICABILITY_OUTCOME_MISMATCH',
        { ...p5Packed, ap: p5Base.applicabilityOutcomes },
      ],
    ] as [string, PackedBatchRowDelta][]) {
      const report = p5Verifier.verifyPackedRow(tampered);
      expect(report.ok).toBe(false);
      expect(report.diagnostics.map((d) => d.code)).toContain(code);
    }

    // 7. Protocol 4 external calls, warnings, captureHash, and signed-zero boundary mismatch
    for (const captures of [chainCaptures, helperChainCaptures]) {
      const [first, second] = captures.map((item) =>
        ExecutionPayloadSchema.parse(item),
      );
      if (!first || !second) throw new Error('Missing chain fixture');
      const extVerifier = prepareExecutionVerifier(first);
      const packed = projectPackedRowDelta(first, second);
      expect(PackedBatchRowDeltaSchema.safeParse(packed).success).toBe(true);
      expect(extVerifier.verifyPackedRow(packed)).toEqual(
        verifyExecution({ execution: second }),
      );
    }
    const baseExt = ExecutionPayloadSchema.parse(structuredClone(externalFixture));
    const extVerifier = prepareExecutionVerifier(baseExt);
    const withWarning = structuredClone(baseExt);
    withWarning.runId = '11111111-1111-4111-8111-111111111111';
    const firstCall = withWarning.externalCalls?.[0];
    if (!firstCall) throw new Error('Expected external call');
    firstCall.warnings = ['UserWarning: packed notice'];
    const packedWarning = projectPackedRowDelta(baseExt, withWarning);
    expect(extVerifier.verifyPackedRow(packedWarning)).toEqual(
      verifyExecution({ execution: withWarning }),
    );
    // Tamper external call input from +0 to -0 -> EXTERNAL_BOUNDARY_MISMATCH
    const zeroExt = structuredClone(baseExt);
    zeroExt.runId = '22222222-2222-4222-8222-222222222222';
    zeroExt.entry.resolvedInputs = { length: 0.0 };
    zeroExt.invocations[0].resolvedInputs = { length: 0.0 };
    if (zeroExt.invocations[0].inputBindings[0]?.kind === 'entrySupplied') {
      zeroExt.invocations[0].inputBindings[0].value = 0.0;
    }
    zeroExt.invocations[1].resolvedInputs = { length: 0.0 };
    zeroExt.observations[0].value = 0.0;
    zeroExt.observations[1].value = 0.0;
    zeroExt.observations[3].value = 0.0;
    if (zeroExt.authoring) {
      zeroExt.authoring.outputs[0].value = 0.0;
      zeroExt.authoring.outputs[1].value = 0.0;
    }
    if (zeroExt.externalCalls?.[0]) {
      zeroExt.externalCalls[0].inputs[0].value = -0.0;
      zeroExt.externalCalls[0].outputs[0].value = 0.0;
    }
    const extBoundaryMismatch = extVerifier.verifyPackedRow(
      projectPackedRowDelta(baseExt, zeroExt),
    );
    expect(extBoundaryMismatch.ok).toBe(false);
    expect(extBoundaryMismatch.diagnostics.map((d) => d.code)).toContain(
      'EXTERNAL_BOUNDARY_MISMATCH',
    );

    // 8. O(1) --reference matching (legacy match, -0 mismatch, tolerance, unit mismatch, external references)
    const rowPosZero = makeProtocol2Execution({ x: 0.0 });
    const rowNegZero = makeProtocol2Execution({ x: -0.0 });
    const rowFive = makeProtocol2Execution({ x: 5.0 });
    const rowSeven = makeProtocol2Execution({ x: 7.0 });
    const areaId = symId('root', 'area');
    const refBasis = {
      method: 'Analytic',
      derivation: 'x * x',
      sourceDescription: 'Synthetic packed reference',
    };
    const legacyCases: ReferenceCase[] = [
      LegacyReferenceCaseSchema.parse({
        id: 'packed-five-pass',
        revision: '1',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowFive),
        expected: [
          { symbolId: areaId, value: 25.0, numericKind: 'float', unit: 'm^2' },
        ],
      }),
      LegacyReferenceCaseSchema.parse({
        id: 'packed-neg-zero-mismatch',
        revision: '1',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowNegZero),
        expected: [
          { symbolId: areaId, value: 1.0, numericKind: 'float', unit: 'm^2' },
        ],
      }),
      LegacyReferenceCaseSchema.parse({
        id: 'packed-seven-tolerant',
        revision: '2',
        basis: refBasis,
        binding: referenceSourceBindingFrom(rowSeven),
        tolerance: { absolute: 0.05 },
        expected: [
          { symbolId: areaId, value: 49.02, numericKind: 'float', unit: 'm^2' },
        ],
      }),
    ];
    const refVerifier = prepareExecutionVerifier(proto2Base, {
      referenceCases: legacyCases,
    });
    for (const rowExec of [proto2Base, rowPosZero, rowNegZero, rowFive, rowSeven]) {
      expect(
        refVerifier.verifyPackedRow(projectPackedRowDelta(proto2Base, rowExec)),
      ).toEqual(
        verifyExecution({ execution: rowExec, referenceCases: legacyCases }),
      );
    }

    const extCases: ReferenceCase[] = [
      ExternalOutputReferenceCaseSchema.parse({
        kind: 'externalOutputs',
        id: 'packed-ext-area',
        revision: '1',
        basis: refBasis,
        binding: externalReferenceBindingFrom(baseExt),
        expected: [
          {
            externalCallId: 'root/first',
            outputName: 'area',
            value: 9.0,
            unit: 'm^2',
          },
        ],
      }),
    ];
    const extRefVerifier = prepareExecutionVerifier(baseExt, {
      referenceCases: extCases,
    });
    expect(
      extRefVerifier.verifyPackedRow(projectPackedRowDelta(baseExt, baseExt)),
    ).toEqual(verifyExecution({ execution: baseExt, referenceCases: extCases }));

    // 9. Protocol 1 (no authoring): omits uv/uk and rejects unexpected uv/uk
    const proto1Base = structuredClone(proto2Base);
    delete proto1Base.authoring;
    const proto1Row = structuredClone(makeProtocol2Execution({ x: 6.0 }));
    delete proto1Row.authoring;
    const proto1Verifier = prepareExecutionVerifier(proto1Base);
    const proto1Packed = projectPackedRowDelta(proto1Base, proto1Row);
    expect(proto1Packed.uv).toBeUndefined();
    expect(proto1Verifier.verifyPackedRow(proto1Packed)).toEqual(
      verifyExecution({ execution: proto1Row }),
    );
    const unexpectedUv = proto1Verifier.verifyPackedRow({
      ...proto1Packed,
      uv: [36.0],
      uk: 'f',
    });
    expect(unexpectedUv.ok).toBe(false);
    expect(unexpectedUv.diagnostics.map((d) => d.code)).toContain(
      'INCOMPATIBLE_CONTRACT',
    );
  });

  test('fails closed on malformed and tampered PackedBatchRowDelta inputs and recovers cleanly on the next row', () => {
    const base = makeProtocol2Execution({ x: 3.0 });
    const verifier = prepareExecutionVerifier(base);
    const validRow = makeProtocol2Execution({ x: 4.0 });
    const validPacked = projectPackedRowDelta(base, validRow);

    const invalidInputs: [string, unknown][] = [
      ['null payload', null],
      ['array payload', []],
      ['unrecognized top-level key', { ...validPacked, extra: 1 }],
      ['wrong iv invocation count', { ...validPacked, iv: [[4.0], [4.0]] }],
      ['wrong ik invocation count', { ...validPacked, ik: ['f', 'f'] }],
      ['wrong iv parameter length', { ...validPacked, iv: [[4.0, 1.0]] }],
      ['wrong ik string length', { ...validPacked, ik: ['ff'] }],
      ['wrong ov length', { ...validPacked, ov: [4.0] }],
      ['wrong ok length', { ...validPacked, ok: 'fff' }],
      ['missing uv/uk when authoring exists', { iv: validPacked.iv, ik: validPacked.ik, ov: validPacked.ov, ok: validPacked.ok }],
      ['wrong uv length', { ...validPacked, uv: [16.0, 1.0] }],
      ['wrong uk length', { ...validPacked, uk: 'ff' }],
      ['NaN in iv', { ...validPacked, iv: [[Number.NaN]] }],
      ['Infinity in ov', { ...validPacked, ov: [4.0, Number.POSITIVE_INFINITY] }],
      ['string element in uv', { ...validPacked, uv: ['16'] }],
      ['boolean element in ov', { ...validPacked, ov: [4.0, true] }],
      ['invalid kind char in ik', { ...validPacked, ik: ['x'] }],
      ['invalid kind char in ok', { ...validPacked, ok: 'fI' }],
      ['invalid kind char in uk', { ...validPacked, uk: ' ' }],
      ['-0 with int kind in iv', { ...validPacked, iv: [[-0]], ik: ['i'] }],
      ['non-integer with int kind in ov', { ...validPacked, ov: [4.0, 16.5], ok: 'fi' }],
      ['unsafe integer with int kind in uv', { ...validPacked, uv: [Number.MAX_SAFE_INTEGER + 1], uk: 'i' }],
      ['unexpected ex on protocol 2', { ...validPacked, ex: [] }],
      ['unexpected rid on protocol 2', { ...validPacked, rid: '11111111-1111-4111-8111-111111111111' }],
      ['invalid rb (non-array)', { ...validPacked, rb: {} }],
      ['invalid rb (extra key)', { ...validPacked, rb: [{ ...base.invocations[0].inputBindings[0], extra: 1 }] }],
      ['invalid rb (callerLiteral)', { ...validPacked, rb: [{ kind: 'callerLiteral', parameterName: 'x', parameterLocation: span('square.cso.py', 2), callerLocation: span('square.cso.py', 2), value: 4.0, numericKind: 'float' }] }],
      ['tampered observation value', { ...validPacked, ov: [4.0, 999.0] }],
      ['tampered output value', { ...validPacked, uv: [999.0] }],
    ];

    for (const [label, candidate] of invalidInputs) {
      const report = verifier.verifyPackedRow(candidate as PackedBatchRowDelta);
      expect(report.ok, `Expected failure for: ${label}`).toBe(false);
    }

    // Protocol 4 invalid rid UUID and missing ex
    const baseExt = ExecutionPayloadSchema.parse(structuredClone(externalFixture));
    const extVerifier = prepareExecutionVerifier(baseExt);
    const validExtPacked = projectPackedRowDelta(baseExt, baseExt);
    expect(
      extVerifier.verifyPackedRow({ ...validExtPacked, rid: 'not-a-uuid' }).ok,
    ).toBe(false);
    const withoutEx = { ...validExtPacked };
    delete withoutEx.ex;
    expect(extVerifier.verifyPackedRow(withoutEx).ok).toBe(false);

    // Clean recovery on the very next valid row with zero leaked state
    const recovered = verifier.verifyPackedRow(validPacked);
    expect(recovered.ok).toBe(true);
    expect(recovered).toEqual(verifyExecution({ execution: validRow }));
  });

  test('rejects non-enumerable key spoofing and unrecognized keys across rb, spans, positions, and top-level packed deltas', () => {
    const base = makeProtocol2Execution({ x: 3.0 });
    const verifier = prepareExecutionVerifier(base);
    const row = makeProtocol2Execution({ x: 4.0 });
    const basePacked = projectPackedRowDelta(base, row, {
      includeRootBindings: true,
    });
    const baseBinding = basePacked.rb?.[0];
    if (baseBinding?.kind !== 'entrySupplied') {
      throw new Error('Expected entrySupplied root binding');
    }

    // 1. Non-enumerable numericKind + enumerable extraEvilKey on rb[0]
    const spoofedBinding = {
      kind: baseBinding.kind,
      parameterName: baseBinding.parameterName,
      value: baseBinding.value,
      parameterLocation: structuredClone(baseBinding.parameterLocation),
      extraEvilKey: 1,
    };
    Object.defineProperty(spoofedBinding, 'numericKind', {
      value: 'float',
      enumerable: false,
    });
    const spoofedRbPacked = { ...basePacked, rb: [spoofedBinding] };
    expect(PackedBatchRowDeltaSchema.safeParse(spoofedRbPacked).success).toBe(
      false,
    );
    expect(
      verifier.verifyPackedRow(spoofedRbPacked as unknown as PackedBatchRowDelta)
        .ok,
    ).toBe(false);

    // 2. Non-enumerable moduleId + enumerable extraEvilKey on parameterLocation
    const spoofedSpan = {
      start: structuredClone(baseBinding.parameterLocation.start),
      end: structuredClone(baseBinding.parameterLocation.end),
      extraEvilKey: 1,
    };
    Object.defineProperty(spoofedSpan, 'moduleId', {
      value: baseBinding.parameterLocation.moduleId,
      enumerable: false,
    });
    const spoofedSpanPacked = {
      ...basePacked,
      rb: [{ ...baseBinding, parameterLocation: spoofedSpan }],
    };
    expect(
      PackedBatchRowDeltaSchema.safeParse(spoofedSpanPacked).success,
    ).toBe(false);
    expect(
      verifier.verifyPackedRow(
        spoofedSpanPacked as unknown as PackedBatchRowDelta,
      ).ok,
    ).toBe(false);

    // 3. Non-enumerable line + enumerable extraEvilKey on parameterLocation.start
    const spoofedStart = {
      column: baseBinding.parameterLocation.start.column,
      extraEvilKey: 1,
    };
    Object.defineProperty(spoofedStart, 'line', {
      value: baseBinding.parameterLocation.start.line,
      enumerable: false,
    });
    const spoofedPosPacked = {
      ...basePacked,
      rb: [
        {
          ...baseBinding,
          parameterLocation: {
            ...baseBinding.parameterLocation,
            start: spoofedStart,
          },
        },
      ],
    };
    expect(PackedBatchRowDeltaSchema.safeParse(spoofedPosPacked).success).toBe(
      false,
    );
    expect(
      verifier.verifyPackedRow(
        spoofedPosPacked as unknown as PackedBatchRowDelta,
      ).ok,
    ).toBe(false);

    // 4. entrySupplied binding with extra defaultLocation: undefined key
    const extraDefaultLocPacked = {
      ...basePacked,
      rb: [{ ...baseBinding, defaultLocation: undefined }],
    };
    expect(
      PackedBatchRowDeltaSchema.safeParse(extraDefaultLocPacked).success,
    ).toBe(false);
    expect(
      verifier.verifyPackedRow(
        extraDefaultLocPacked as unknown as PackedBatchRowDelta,
      ).ok,
    ).toBe(false);

    // 5. Non-enumerable malformed optional rb on top-level packed delta
    const hiddenBadRb = {
      iv: basePacked.iv,
      ik: basePacked.ik,
      ov: basePacked.ov,
      ok: basePacked.ok,
      uv: basePacked.uv,
      uk: basePacked.uk,
    };
    Object.defineProperty(hiddenBadRb, 'rb', {
      value: 'not-an-array',
      enumerable: false,
    });
    expect(PackedBatchRowDeltaSchema.safeParse(hiddenBadRb).success).toBe(
      false,
    );
    expect(
      verifier.verifyPackedRow(hiddenBadRb as unknown as PackedBatchRowDelta)
        .ok,
    ).toBe(false);

    // 6. Non-enumerable unrecognized key on top-level packed delta fails closed
    const hiddenExtraTop = {
      iv: basePacked.iv,
      ik: basePacked.ik,
      ov: basePacked.ov,
      ok: basePacked.ok,
      uv: basePacked.uv,
      uk: basePacked.uk,
    };
    Object.defineProperty(hiddenExtraTop, 'extraEvilKey', {
      value: 1,
      enumerable: false,
    });
    expect(
      verifier.verifyPackedRow(
        hiddenExtraTop as unknown as PackedBatchRowDelta,
      ).ok,
    ).toBe(false);

    // 7. Clean recovery after all spoofing attempts
    expect(verifier.verifyPackedRow(basePacked).ok).toBe(true);
  });

  test('enforces single-read snapshot semantics against getter TOCTOU mutations on iv, ov, uv, rb, spans, and ex', () => {
    // 1. Classic int-parameter TOCTOU exploit: iv[0][0] returns 4 on read #1
    //    and 4.5 on later reads, paired with ov/uv claiming 4.5 * 4.5 = 20.25.
    //    Because iv[0][0] is snapshotted once (= 4), evaluation computes 16 != 20.25
    //    and fails closed with ok: false while reading the getter exactly once.
    const intBase = makeProtocol2Execution({ x: 3, xKind: 'int' });
    const intVerifier = prepareExecutionVerifier(intBase);
    let ivReads = 0;
    const toctouIvRow: number[] = [];
    Object.defineProperty(toctouIvRow, 0, {
      enumerable: true,
      get() {
        ivReads += 1;
        return ivReads === 1 ? 4 : 4.5;
      },
    });
    toctouIvRow.length = 1;
    const toctouIntPacked = {
      iv: [toctouIvRow],
      ik: ['i'],
      ov: [4, 20.25],
      ok: 'if',
      uv: [20.25],
      uk: 'f',
    };
    const toctouReport = intVerifier.verifyPackedRow(
      toctouIntPacked as unknown as PackedBatchRowDelta,
    );
    expect(toctouReport.ok).toBe(false);
    expect(ivReads).toBe(1);

    // 2. Single-read guarantee across top-level properties, ov, uv, rb, and span positions
    const base = makeProtocol2Execution({ x: 3.0 });
    const verifier = prepareExecutionVerifier(base);
    const row = makeProtocol2Execution({ x: 4.0 });
    const validPacked = projectPackedRowDelta(base, row, {
      includeRootBindings: true,
    });
    const validBinding = validPacked.rb?.[0];
    if (validBinding?.kind !== 'entrySupplied') {
      throw new Error('Expected entrySupplied root binding');
    }

    let topIvReads = 0;
    let ov0Reads = 0;
    let uv0Reads = 0;
    let rbValReads = 0;
    let startLineReads = 0;

    const trackedOv: number[] = [0, 16.0];
    Object.defineProperty(trackedOv, 0, {
      enumerable: true,
      get() {
        ov0Reads += 1;
        return ov0Reads === 1 ? 4.0 : 999.0;
      },
    });
    const trackedUv: number[] = [0];
    Object.defineProperty(trackedUv, 0, {
      enumerable: true,
      get() {
        uv0Reads += 1;
        return uv0Reads === 1 ? 16.0 : 999.0;
      },
    });
    const trackedStart = {
      column: validBinding.parameterLocation.start.column,
    };
    Object.defineProperty(trackedStart, 'line', {
      enumerable: true,
      get() {
        startLineReads += 1;
        return startLineReads === 1
          ? validBinding.parameterLocation.start.line
          : 999;
      },
    });
    const trackedBinding = {
      kind: validBinding.kind,
      parameterName: validBinding.parameterName,
      numericKind: validBinding.numericKind,
      parameterLocation: {
        moduleId: validBinding.parameterLocation.moduleId,
        start: trackedStart,
        end: structuredClone(validBinding.parameterLocation.end),
      },
    };
    Object.defineProperty(trackedBinding, 'value', {
      enumerable: true,
      get() {
        rbValReads += 1;
        return rbValReads === 1 ? 4.0 : 999.0;
      },
    });
    const trackedPacked = {
      ik: validPacked.ik,
      ov: trackedOv,
      ok: validPacked.ok,
      uv: trackedUv,
      uk: validPacked.uk,
      rb: [trackedBinding],
    };
    Object.defineProperty(trackedPacked, 'iv', {
      enumerable: true,
      get() {
        topIvReads += 1;
        return topIvReads === 1 ? [[4.0]] : [[999.0]];
      },
    });

    const trackedReport = verifier.verifyPackedRow(
      trackedPacked as unknown as PackedBatchRowDelta,
    );
    expect(trackedReport.ok).toBe(true);
    expect(topIvReads).toBe(1);
    expect(ov0Reads).toBe(1);
    expect(uv0Reads).toBe(1);
    expect(rbValReads).toBe(1);
    expect(startLineReads).toBe(1);

    // 3. Single-read guarantee on Protocol 4 external call tuple vectors and root bindings
    const baseExt = ExecutionPayloadSchema.parse(
      structuredClone(externalFixture),
    );
    const extVerifier = prepareExecutionVerifier(baseExt);
    const validExtPacked = projectPackedRowDelta(baseExt, baseExt, {
      includeRootBindings: true,
    });
    const extTuple = validExtPacked.ex?.[0];
    const extBinding = validExtPacked.rb?.[0];
    if (!extTuple || extBinding?.kind !== 'parsedDefault') {
      throw new Error('Expected external tuple and parsedDefault root binding');
    }
    let extIn0Reads = 0;
    let extRbKindReads = 0;
    let extRbValReads = 0;
    const trackedExtIn: number[] = [...extTuple[0]];
    const firstExtVal = extTuple[0][0];
    Object.defineProperty(trackedExtIn, 0, {
      enumerable: true,
      get() {
        extIn0Reads += 1;
        return extIn0Reads === 1 ? firstExtVal : 999.0;
      },
    });
    const trackedExtBinding = {
      parameterName: extBinding.parameterName,
      numericKind: extBinding.numericKind,
      parameterLocation: structuredClone(extBinding.parameterLocation),
      defaultLocation: structuredClone(extBinding.defaultLocation),
    };
    Object.defineProperty(trackedExtBinding, 'kind', {
      enumerable: true,
      get() {
        extRbKindReads += 1;
        return extRbKindReads === 1 ? 'parsedDefault' : 'callerLiteral';
      },
    });
    Object.defineProperty(trackedExtBinding, 'value', {
      enumerable: true,
      get() {
        extRbValReads += 1;
        return extRbValReads === 1 ? extBinding.value : 999.0;
      },
    });
    const trackedExtPacked = {
      ...validExtPacked,
      rb: [trackedExtBinding],
      ex: [[trackedExtIn, extTuple[1], extTuple[2], extTuple[3], extTuple[4]]],
    };
    const extReport = extVerifier.verifyPackedRow(
      trackedExtPacked as unknown as PackedBatchRowDelta,
    );
    expect(extReport.ok).toBe(true);
    expect(extIn0Reads).toBe(1);
    expect(extRbKindReads).toBe(1);
    expect(extRbValReads).toBe(1);

    // 4. Re-entrant verifier calls from malicious getters cannot overwrite shared scratch buffers
    let innerPackedReport: ReturnType<typeof verifier.verifyPackedRow> | undefined;
    const evilUv: number[] = [0];
    Object.defineProperty(evilUv, 0, {
      enumerable: true,
      get() {
        innerPackedReport = verifier.verifyPackedRow(validPacked);
        return 16.0;
      },
    });
    const reentrantProto2 = {
      iv: [[999.0]],
      ik: ['f'],
      ov: [999.0, 888888.0],
      ok: 'ff',
      uv: evilUv,
      uk: 'f',
    };
    const reentrantProto2Report = verifier.verifyPackedRow(
      reentrantProto2 as unknown as PackedBatchRowDelta,
    );
    expect(reentrantProto2Report.ok).toBe(false);
    expect(innerPackedReport?.ok).toBe(false);
    expect(innerPackedReport?.diagnostics.map((d) => d.code)).toContain(
      'REENTRANT_VERIFICATION',
    );

    // Re-entrant cross-method calls (verifyRow / verifyBase) from rb getter also fail closed
    let innerRowReport: ReturnType<typeof verifier.verifyRow> | undefined;
    let innerBaseReport: ReturnType<typeof verifier.verifyBase> | undefined;
    const evilRbBinding = {
      kind: validBinding.kind,
      parameterName: validBinding.parameterName,
      numericKind: validBinding.numericKind,
      parameterLocation: structuredClone(validBinding.parameterLocation),
    };
    Object.defineProperty(evilRbBinding, 'value', {
      enumerable: true,
      get() {
        innerRowReport = verifier.verifyRow(projectFullRowDelta(row));
        innerBaseReport = verifier.verifyBase();
        return 4.0;
      },
    });
    const reentrantRbReport = verifier.verifyPackedRow({
      ...reentrantProto2,
      uv: [16.0],
      rb: [evilRbBinding],
    } as unknown as PackedBatchRowDelta);
    expect(reentrantRbReport.ok).toBe(false);
    expect(innerRowReport?.ok).toBe(false);
    expect(innerRowReport?.diagnostics.map((d) => d.code)).toContain(
      'REENTRANT_VERIFICATION',
    );
    expect(innerBaseReport?.ok).toBe(false);
    expect(innerBaseReport?.diagnostics.map((d) => d.code)).toContain(
      'REENTRANT_VERIFICATION',
    );

    // Re-entrant getter on Protocol 4 external call tuple cannot forge forged ov/uv into ok: true
    let innerExtReport: ReturnType<typeof extVerifier.verifyPackedRow> | undefined;
    const evilExtIn: number[] = [...extTuple[0]];
    Object.defineProperty(evilExtIn, 0, {
      enumerable: true,
      get() {
        innerExtReport = extVerifier.verifyPackedRow(validExtPacked);
        return firstExtVal;
      },
    });
    const forgedExtOv = validExtPacked.ov.map(() => 999999.0);
    const forgedExtUv = (validExtPacked.uv ?? []).map(() => 999999.0);
    const reentrantExtReport = extVerifier.verifyPackedRow({
      ...validExtPacked,
      ov: forgedExtOv,
      uv: forgedExtUv,
      ex: [[evilExtIn, extTuple[1], extTuple[2], extTuple[3], extTuple[4]]],
    });
    expect(reentrantExtReport.ok).toBe(false);
    expect(innerExtReport?.ok).toBe(false);
    expect(innerExtReport?.diagnostics.map((d) => d.code)).toContain(
      'REENTRANT_VERIFICATION',
    );

    // Throwing getter resets re-entrancy guard cleanly via finally so subsequent rows succeed
    const throwingUv: number[] = [0];
    Object.defineProperty(throwingUv, 0, {
      enumerable: true,
      get() {
        throw new Error('simulated getter throw');
      },
    });
    expect(() =>
      verifier.verifyPackedRow({
        ...validPacked,
        uv: throwingUv,
      }),
    ).toThrow('simulated getter throw');
    expect(verifier.verifyPackedRow(validPacked).ok).toBe(true);
    expect(extVerifier.verifyPackedRow(validExtPacked).ok).toBe(true);
  });

  test('matches slow evaluate bit-for-bit in dense evalNodeFast across all 40 fg.* operations, -0, kinds, exactness, determinism, additiveScale, and lazy short-circuiting', () => {
    const moduleId = 'all_ops.cso.py';
    const inputX = symId('root', 'x');
    const inputY = symId('root', 'y');
    const inputN = symId('root', 'n');
    const inputM = symId('root', 'm');

    type Spec = {
      readonly id: string;
      readonly nodes: Record<string, unknown>[];
      readonly rootKey: string;
    };

    const symNode = (key: string, symbolId: string) => ({
      key,
      mode: 'SYMBOL' as const,
      symbol: { id: symbolId },
    });
    const litNode = (key: string, value: number, numericKind: NumericKind) => ({
      key,
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value, numericKind },
    });
    const fnNode = (key: string, funcId: string, args: readonly string[]) => ({
      key,
      mode: 'FUNCTION' as const,
      funcSpec: { id: funcId },
      funcArgs: args.map((argKey) => ({ key: argKey })),
    });

    const unaryFloatOp = (localId: string, funcId: string, srcSym = inputX): Spec => ({
      id: localId,
      rootKey: 'r',
      nodes: [symNode('a', srcSym), fnNode('r', funcId, ['a'])],
    });
    const binaryOp = (
      localId: string,
      funcId: string,
      leftSym: string,
      rightSym: string,
    ): Spec => ({
      id: localId,
      rootKey: 'r',
      nodes: [
        symNode('a', leftSym),
        symNode('b', rightSym),
        fnNode('r', funcId, ['a', 'b']),
      ],
    });
    const cmpAsCnd = (
      localId: string,
      predId: string,
      leftSym = inputX,
      rightSym = inputY,
    ): Spec => ({
      id: localId,
      rootKey: 'r',
      nodes: [
        symNode('a', leftSym),
        symNode('b', rightSym),
        fnNode('p', predId, ['a', 'b']),
        litNode('t', 1, 'int'),
        litNode('f', 0, 'int'),
        fnNode('r', 'fg.cnd', ['p', 't', 'f']),
      ],
    });

    const specs: Spec[] = [
      // Arithmetic (float & int pairs)
      binaryOp('op_add_f', 'fg.add', inputX, inputY),
      binaryOp('op_add_i', 'fg.add', inputN, inputM),
      binaryOp('op_sub_f', 'fg.subtract', inputX, inputY),
      binaryOp('op_sub_i', 'fg.subtract', inputN, inputM),
      binaryOp('op_mul_f', 'fg.multiply', inputX, inputY),
      binaryOp('op_mul_i', 'fg.multiply', inputN, inputM),
      binaryOp('op_div_f', 'fg.divide', inputX, inputY),
      binaryOp('op_pow_f', 'fg.pow', inputX, inputY),
      binaryOp('op_pow_i', 'fg.pow', inputN, inputM),
      // Unary / constant / rounding / variadic
      unaryFloatOp('op_sqrt', 'fg.sqrt', inputX),
      unaryFloatOp('op_uminus_f', 'fg.uminus', inputX),
      unaryFloatOp('op_uminus_i', 'fg.uminus', inputN),
      unaryFloatOp('op_abs_f', 'fg.abs', inputY),
      unaryFloatOp('op_abs_i', 'fg.abs', inputM),
      { id: 'op_pi', rootKey: 'r', nodes: [fnNode('r', 'fg.pi', [])] },
      unaryFloatOp('op_floor', 'fg.floor', inputX),
      unaryFloatOp('op_ceil', 'fg.ceil', inputX),
      {
        id: 'op_min',
        rootKey: 'r',
        nodes: [
          symNode('a', inputX),
          symNode('b', inputY),
          symNode('c', inputN),
          fnNode('r', 'fg.min', ['a', 'b', 'c']),
        ],
      },
      {
        id: 'op_max',
        rootKey: 'r',
        nodes: [
          symNode('a', inputX),
          symNode('b', inputY),
          symNode('c', inputN),
          fnNode('r', 'fg.max', ['a', 'b', 'c']),
        ],
      },
      binaryOp('op_round', 'fg.round', inputX, inputM),
      {
        id: 'op_hypot',
        rootKey: 'r',
        nodes: [
          symNode('a', inputX),
          symNode('b', inputY),
          symNode('c', inputN),
          fnNode('r', 'fg.hypot', ['a', 'b', 'c']),
        ],
      },
      // Transcendental & trig & angle conversions
      unaryFloatOp('op_sin', 'fg.sin', inputX),
      unaryFloatOp('op_cos', 'fg.cos', inputX),
      unaryFloatOp('op_tan', 'fg.tan', inputX),
      unaryFloatOp('op_asin', 'fg.asin', inputX),
      unaryFloatOp('op_acos', 'fg.acos', inputX),
      unaryFloatOp('op_atan', 'fg.atan', inputX),
      binaryOp('op_atan2', 'fg.atan2', inputY, inputX),
      unaryFloatOp('op_sinh', 'fg.sinh', inputX),
      unaryFloatOp('op_cosh', 'fg.cosh', inputX),
      unaryFloatOp('op_tanh', 'fg.tanh', inputX),
      unaryFloatOp('op_exp', 'fg.exp', inputX),
      unaryFloatOp('op_log', 'fg.log', inputX),
      unaryFloatOp('op_rad', 'fg.rad', inputX),
      unaryFloatOp('op_deg', 'fg.deg', inputX),
      // Additive cancellation scale propagation: sin(x) - sin(x)
      {
        id: 'op_cancel',
        rootKey: 'r',
        nodes: [
          symNode('x1', inputX),
          fnNode('s1', 'fg.sin', ['x1']),
          symNode('x2', inputX),
          fnNode('s2', 'fg.sin', ['x2']),
          fnNode('r', 'fg.subtract', ['s1', 's2']),
        ],
      },
      // All 6 comparisons via fg.cnd
      cmpAsCnd('op_eq', 'fg.eq'),
      cmpAsCnd('op_ne', 'fg.ne'),
      cmpAsCnd('op_lt', 'fg.lt'),
      cmpAsCnd('op_le', 'fg.le'),
      cmpAsCnd('op_gt', 'fg.gt'),
      cmpAsCnd('op_ge', 'fg.ge'),
      // All 4 logical ops via fg.cnd, including lazy short-circuit over 1/0
      {
        id: 'op_and_lazy',
        rootKey: 'r',
        nodes: [
          symNode('x', inputX),
          litNode('z', 0.0, 'float'),
          fnNode('p1', 'fg.gt', ['x', 'z']),
          litNode('one', 1.0, 'float'),
          fnNode('inv', 'fg.divide', ['one', 'x']),
          fnNode('p2', 'fg.gt', ['inv', 'z']),
          fnNode('p', 'fg.and', ['p1', 'p2']),
          litNode('t', 1, 'int'),
          litNode('f', 0, 'int'),
          fnNode('r', 'fg.cnd', ['p', 't', 'f']),
        ],
      },
      {
        id: 'op_or_lazy',
        rootKey: 'r',
        nodes: [
          symNode('x', inputX),
          litNode('z', 0.0, 'float'),
          fnNode('p1', 'fg.eq', ['x', 'z']),
          litNode('one', 1.0, 'float'),
          fnNode('inv', 'fg.divide', ['one', 'x']),
          fnNode('p2', 'fg.gt', ['inv', 'z']),
          fnNode('p', 'fg.or', ['p1', 'p2']),
          litNode('t', 1, 'int'),
          litNode('f', 0, 'int'),
          fnNode('r', 'fg.cnd', ['p', 't', 'f']),
        ],
      },
      {
        id: 'op_not',
        rootKey: 'r',
        nodes: [
          symNode('a', inputX),
          symNode('b', inputY),
          fnNode('p1', 'fg.lt', ['a', 'b']),
          fnNode('p', 'fg.not', ['p1']),
          litNode('t', 1, 'int'),
          litNode('f', 0, 'int'),
          fnNode('r', 'fg.cnd', ['p', 't', 'f']),
        ],
      },
      {
        id: 'op_xor',
        rootKey: 'r',
        nodes: [
          symNode('a', inputX),
          symNode('b', inputY),
          litNode('z', 0.0, 'float'),
          fnNode('p1', 'fg.gt', ['a', 'z']),
          fnNode('p2', 'fg.gt', ['b', 'z']),
          fnNode('p', 'fg.xor', ['p1', 'p2']),
          litNode('t', 1, 'int'),
          litNode('f', 0, 'int'),
          fnNode('r', 'fg.cnd', ['p', 't', 'f']),
        ],
      },
      // Lazy fg.cnd branch skipping: when x == 0 take 0, else 1/x
      {
        id: 'op_cnd_lazy',
        rootKey: 'r',
        nodes: [
          symNode('x', inputX),
          litNode('z', 0.0, 'float'),
          fnNode('p', 'fg.eq', ['x', 'z']),
          litNode('one', 1.0, 'float'),
          fnNode('inv', 'fg.divide', ['one', 'x']),
          fnNode('r', 'fg.cnd', ['p', 'z', 'inv']),
        ],
      },
    ];

    // Confirm all 40 distinct fg.* operations appear in this differential matrix
    const coveredOps = new Set<string>();
    for (const s of specs) {
      for (const n of s.nodes) {
        const funcSpec = n.funcSpec as { id: string } | undefined;
        if (n.mode === 'FUNCTION' && funcSpec) coveredOps.add(funcSpec.id);
      }
    }
    expect(coveredOps.size).toBe(40);

    const inputSymbols = [
      { localId: 'x', value: 0.5, kind: 'float' as const },
      { localId: 'y', value: -0.25, kind: 'float' as const },
      { localId: 'n', value: 3, kind: 'int' as const },
      { localId: 'm', value: 2, kind: 'int' as const },
    ];
    const hash = 'a'.repeat(64);
    const sourceManifest = [{ moduleId, sha256: hash }];
    const basePayload = ExecutionPayloadSchema.parse({
      entry: {
        moduleId,
        sourceHash: hash,
        function: 'all_ops',
        invocationId: 'root',
        resolvedInputs: { x: 0.5, y: -0.25, n: 3, m: 2 },
        resolvedInputKinds: { x: 'float', y: 'float', n: 'int', m: 'int' },
      },
      sourceManifest,
      sourceClosureHash: sourceClosureHash(sourceManifest),
      invocations: [
        {
          id: 'root',
          moduleId,
          function: 'all_ops',
          resolvedInputs: { x: 0.5, y: -0.25, n: 3, m: 2 },
          resolvedInputKinds: { x: 'float', y: 'float', n: 'int', m: 'int' },
          inputBindings: inputSymbols.map((item, idx) => ({
            kind: 'entrySupplied' as const,
            parameterName: item.localId,
            value: item.value,
            numericKind: item.kind,
            parameterLocation: span(moduleId, 2 + idx),
          })),
          symbols: [
            ...inputSymbols.map((item, idx) => ({
              symbolId: symId('root', item.localId),
              localId: item.localId,
              variableName: item.localId,
              kind: 'input' as const,
              definitionLocation: span(moduleId, 2 + idx),
              givenSource: { kind: 'parameter' as const, parameterName: item.localId },
            })),
            ...specs.map((spec, idx) => ({
              symbolId: symId('root', spec.id),
              localId: spec.id,
              variableName: spec.id,
              kind: 'formula' as const,
              definitionLocation: span(moduleId, 10 + idx),
              address: { symbolId: symId('root', spec.id), nodeKey: spec.rootKey },
            })),
          ],
        },
      ],
      observations: [
        ...inputSymbols.map((item, idx) => ({
          symbolId: symId('root', item.localId),
          invocationId: 'root',
          kind: 'input' as const,
          definitionLocation: span(moduleId, 2 + idx),
          value: item.value,
          numericKind: item.kind,
        })),
        ...specs.map((spec, idx) => ({
          symbolId: symId('root', spec.id),
          invocationId: 'root',
          kind: 'formula' as const,
          definitionLocation: span(moduleId, 10 + idx),
          value: 0.0,
          numericKind: 'float' as const,
        })),
      ],
      cso: {
        schemaVersion: '1.0.0',
        title: 'All Ops',
        source: { id: 'all_ops', metadata: {} },
        rootSectionIds: [secId('root')],
        sections: [
          {
            id: secId('root'),
            title: 'All Ops',
            items: [
              ...inputSymbols.map((item) => ({
                kind: 'symbol' as const,
                symbol: {
                  id: symId('root', item.localId),
                  glyph: item.localId,
                  valueTree: {
                    rootKey: 'r',
                    nodes: [litNode('r', item.value, item.kind)],
                  },
                },
              })),
              ...specs.map((spec, idx) => ({
                kind: 'symbol' as const,
                symbol: {
                  id: symId('root', spec.id),
                  glyph: `f_{${idx}}`,
                  valueTree: {
                    rootKey: spec.rootKey,
                    nodes: spec.nodes,
                  },
                },
              })),
            ],
          },
        ],
      },
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.14.0',
      },
    });

    const evaluator = createFormulaEvaluator(basePayload);
    const paramVectors: { x: number; y: number; n: number; m: number }[] = [
      { x: 0.5, y: -0.25, n: 3, m: 2 },
      { x: 0.0, y: -0.0, n: 0, m: 0 },
      { x: -0.0, y: 0.0, n: -5, m: 3 },
      { x: -0.5, y: 2.0, n: 2, m: -2 },
      { x: 1.5, y: 1.5, n: 2, m: 60 }, // triggers int overflow & asin/acos domain failure
    ];

    for (const vec of paramVectors) {
      const rootBindings = new Map(
        (
          [
            ['x', vec.x, 'float'],
            ['y', vec.y, 'float'],
            ['n', vec.n, 'int'],
            ['m', vec.m, 'int'],
          ] as const
        ).map(([name, value, numericKind], idx) => [
          name,
          {
            kind: 'entrySupplied' as const,
            parameterName: name,
            value,
            numericKind,
            parameterLocation: span(moduleId, 2 + idx),
          },
        ]),
      );
      evaluator.bindRow({
        inputBindingsByInvocation: new Map([['root', rootBindings]]),
      });
      evaluator.beginDenseRow();
      const offset = evaluator.paramSlotOffset(0);
      const vals = [vec.x, vec.y, vec.n, vec.m];
      const kinds = [
        numericKindToCode('float'),
        numericKindToCode('float'),
        numericKindToCode('int'),
        numericKindToCode('int'),
      ];
      for (let p = 0; p < 4; p += 1) {
        evaluator.paramValues[offset + p] = vals[p];
        evaluator.paramKinds[offset + p] = kinds[p];
        evaluator.rootBindingValues[p] = vals[p];
        evaluator.rootBindingKinds[p] = kinds[p];
      }

      for (const spec of specs) {
        const sid = symId('root', spec.id);
        const slow = evaluator.evaluate({ symbolId: sid, nodeKey: spec.rootKey });
        const nodeIdx = evaluator.nodeIndexOf(sid, spec.rootKey);
        const fastOk = evaluator.evalNodeFast(nodeIdx);
        expect(fastOk, `${spec.id} on ${JSON.stringify(vec)}`).toBe(slow.ok);
        if (slow.ok) {
          expect(
            Object.is(evaluator.nodeValues[nodeIdx], slow.value),
            `${spec.id} value on ${JSON.stringify(vec)}: fast=${evaluator.nodeValues[nodeIdx]} slow=${slow.value}`,
          ).toBe(true);
          expect(
            codeToNumericKind(evaluator.nodeKinds[nodeIdx]),
            `${spec.id} numericKind on ${JSON.stringify(vec)}`,
          ).toBe(slow.numericKind);
          expect(
            (evaluator.nodeFlags[nodeIdx] & DENSE_FLAG_EXACT) !== 0,
            `${spec.id} exact on ${JSON.stringify(vec)}`,
          ).toBe(slow.exact === true);
          expect(
            (evaluator.nodeFlags[nodeIdx] & DENSE_FLAG_DETERMINISTIC) !== 0,
            `${spec.id} deterministic on ${JSON.stringify(vec)}`,
          ).toBe(slow.deterministic === true);
          const fastScale = evaluator.nodeScales[nodeIdx];
          if (slow.additiveScale === undefined) {
            expect(
              Number.isNaN(fastScale),
              `${spec.id} scale NaN on ${JSON.stringify(vec)}`,
            ).toBe(true);
          } else {
            expect(
              Object.is(fastScale, slow.additiveScale),
              `${spec.id} scale on ${JSON.stringify(vec)}`,
            ).toBe(true);
          }
        }
      }
    }
  });
});
