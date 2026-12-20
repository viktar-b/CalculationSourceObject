import type { CalculationSourceSymbol } from '../calculation-source/object-schema.ts';
import {
  type AssetRecord,
  collectCsoSymbols,
  resolvedInputKind,
} from '../contracts/common.ts';
import type {
  PreparedDocument,
  PreparedDocumentItem,
  PreparedMethodContent,
  PreparedMethodHelper,
} from '../contracts/document.ts';
import type {
  ExecutionPayload,
  Invocation,
  SymbolDefinition,
  SymbolObservation,
} from '../contracts/execution.ts';
import type { ExternalCall } from '../contracts/external.ts';
import type { NumericKind } from '../contracts/numbers.ts';
import type { VerificationReport } from '../contracts/reports.ts';
import {
  type RunStepApplicability,
  type RunStepInput,
  type RunStepItem,
  type RunStepMethodContent,
  type RunStepMethodHelper,
  type RunStepOutput,
  type RunStepSection,
  type RunSteps,
  type RunStepsChecks,
  RunStepsSchema,
} from '../contracts/run-steps.ts';
import { assertNever } from '../shared/assertNever.ts';
import {
  formatPlaintextNumber,
  formatValueTreePlaintext,
} from '../sheet-model/plaintext.ts';
import { deriveApplicability } from './applicability.ts';
import {
  referencedSymbolIds,
  reproduceBranches,
  usedSymbolIds,
} from './branches.ts';

export interface ProjectRunStepsOptions {
  readonly runId?: string;
  readonly checks?: RunStepsChecks;
  readonly verification?: VerificationReport;
}

const projectMethodContent = (
  content: readonly PreparedMethodContent[],
): RunStepMethodContent[] =>
  content.map((entry): RunStepMethodContent => {
    switch (entry.kind) {
      case 'external':
        return {
          kind: 'external',
          binding: entry.binding,
          declaration: {
            moduleId: entry.declaration.moduleId,
            name: entry.declaration.name,
            fingerprint: entry.declaration.fingerprint,
          },
          adapter: {
            moduleId: entry.adapter.moduleId,
            function: entry.adapter.function,
            sha256: entry.adapter.sha256,
          },
          inputs: entry.inputs.map((input) => ({
            name: input.name,
            formulaText: input.formulaText,
            symbolId: input.symbolId,
          })),
          outputs: entry.outputs.map((output) => ({
            name: output.name,
            symbolId: output.symbolId,
          })),
        };
      case 'quantity':
        return {
          kind: 'quantity',
          selectionName: entry.selectionName,
          role: entry.role,
          glyph: entry.glyph,
          description: entry.description,
          unit: entry.unit,
          formula: entry.formulaText,
          symbolId: entry.symbolId,
        };
      case 'text':
        return { kind: 'text', localId: entry.localId, content: entry.content };
      case 'boolean':
        return {
          kind: 'boolean',
          localId: entry.localId,
          description: entry.description,
          predicateText: entry.predicateText,
          ...(entry.predicateSymbolId === undefined
            ? {}
            : { predicateSymbolId: entry.predicateSymbolId }),
        };
      case 'figure':
        return {
          kind: 'figure',
          localId: entry.localId,
          assetId: entry.assetId,
          caption: entry.caption,
          alt: entry.alt,
        };
      case 'call':
        return {
          kind: 'call',
          binding: entry.binding,
          helperId: entry.helperId,
          inputs: entry.inputs.map((input) => ({
            name: input.name,
            formulaText: input.formulaText,
            symbolId: input.symbolId,
          })),
          outputs: [...entry.outputs],
        };
      case 'section':
        return {
          kind: 'section',
          localId: entry.localId,
          title: entry.title,
          content: projectMethodContent(entry.content),
        };
      case 'check':
        return {
          kind: 'check',
          localId: entry.localId,
          explanation: entry.explanation,
          predicateText: entry.predicateText,
          predicateSymbolId: entry.predicateSymbolId,
        };
      case 'applicability':
        return {
          kind: 'applicability',
          localId: entry.localId,
          explanation: entry.explanation,
          predicateText: entry.predicateText,
          predicateSymbolId: entry.predicateSymbolId,
        };
      default:
        return assertNever(entry);
    }
  });

const projectMethodHelpers = (
  helpers: readonly PreparedMethodHelper[],
): RunStepMethodHelper[] =>
  helpers.map((helper) => ({
    id: helper.id,
    function: helper.function,
    functionIdentity: { ...helper.functionIdentity },
    content: projectMethodContent(helper.content),
    helpers: projectMethodHelpers(helper.helpers),
  }));

const externalSlotKey = (
  externalCallId: string,
  outputName: string,
  symbolId: string,
): string => JSON.stringify([externalCallId, outputName, symbolId]);

const symbolValueFrom = (
  symbol: CalculationSourceSymbol | undefined,
  observation: SymbolObservation | undefined,
): {
  readonly value: number | string | boolean | null;
  readonly numericKind?: NumericKind;
} => {
  if (observation !== undefined) {
    return {
      value: observation.value,
      ...(observation.numericKind === undefined
        ? {}
        : { numericKind: observation.numericKind }),
    };
  }
  const result = symbol?.valueTree.result;
  if (!result || result.kind === 'empty') {
    return { value: null };
  }
  if (result.kind === 'number') {
    return {
      value: result.value,
      ...(result.numericKind === undefined
        ? {}
        : { numericKind: result.numericKind }),
    };
  }
  return { value: result.value };
};

export function projectRunSteps(
  document: PreparedDocument,
  execution: ExecutionPayload,
  options?: ProjectRunStepsOptions,
): RunSteps {
  const verification = options?.verification ?? document.verification;
  const checks = options?.checks ?? verification?.checks;
  const runId = options?.runId ?? execution.runId;

  // Build unified symbol lookup covering execution CSO, detached symbols, and prepared sections.
  const symbolById = new Map<string, CalculationSourceSymbol>();
  for (const symbol of collectCsoSymbols(execution.cso)) {
    symbolById.set(symbol.id, symbol);
  }
  for (const symbol of document.detachedSymbols) {
    symbolById.set(symbol.id, symbol);
  }
  for (const section of document.sections) {
    for (const item of section.items) {
      if (item.kind === 'symbol') {
        symbolById.set(item.symbol.id, item.symbol);
      }
    }
  }

  const invocationById = new Map<string, Invocation>(
    execution.invocations.map((invocation) => [invocation.id, invocation]),
  );
  const definitionBySymbolId = new Map<
    string,
    { readonly definition: SymbolDefinition; readonly invocationId: string }
  >();
  for (const invocation of execution.invocations) {
    for (const definition of invocation.symbols) {
      definitionBySymbolId.set(definition.symbolId, {
        definition,
        invocationId: invocation.id,
      });
    }
  }

  const observationBySymbolId = new Map<string, SymbolObservation>(
    execution.observations.map((observation) => [
      observation.symbolId,
      observation,
    ]),
  );

  const valuesBySymbol = new Map<string, number>();
  const kindsBySymbol = new Map<string, NumericKind>();
  for (const [id, symbol] of symbolById) {
    const result = symbol.valueTree.result;
    if (result?.kind === 'number') {
      valuesBySymbol.set(id, result.value);
      if (result.numericKind !== undefined) {
        kindsBySymbol.set(id, result.numericKind);
      }
    }
  }
  for (const observation of execution.observations) {
    valuesBySymbol.set(observation.symbolId, observation.value);
    if (observation.numericKind !== undefined) {
      kindsBySymbol.set(observation.symbolId, observation.numericKind);
    }
  }

  const externalCallByOutputSymbolId = new Map<string, ExternalCall>();
  for (const call of execution.externalCalls ?? []) {
    for (const output of call.outputs) {
      externalCallByOutputSymbolId.set(output.symbolId, call);
    }
  }

  // Collect applicability from prepared items first, with execution derivation fallback for detached outputs.
  const applicabilityBySymbolId = new Map<string, RunStepApplicability>();
  for (const section of document.sections) {
    for (const item of section.items) {
      if (item.kind === 'symbol' && item.applicability) {
        applicabilityBySymbolId.set(item.symbol.id, {
          state: item.applicability.state,
          reasons: [...item.applicability.reasons],
        });
      } else if (item.kind === 'symbolRef' && item.applicability) {
        if (!applicabilityBySymbolId.has(item.id)) {
          applicabilityBySymbolId.set(item.id, {
            state: item.applicability.state,
            reasons: [...item.applicability.reasons],
          });
        }
      } else if (item.kind === 'externalCall' && item.qualifications) {
        for (const qual of item.qualifications) {
          applicabilityBySymbolId.set(qual.symbolId, {
            state: qual.state,
            reasons: [...qual.reasons],
          });
        }
      } else if (item.kind === 'table') {
        for (const group of item.groups) {
          for (const row of group.rows) {
            for (const cell of row.cells) {
              if (cell.applicability) {
                applicabilityBySymbolId.set(cell.symbolId, {
                  state: cell.applicability.state,
                  reasons: [...cell.applicability.reasons],
                });
              }
            }
          }
        }
      }
    }
  }
  const derivedApplicability = deriveApplicability(execution);
  for (const [symbolId, reasons] of derivedApplicability.reasonsBySymbolId) {
    if (reasons.length > 0 && !applicabilityBySymbolId.has(symbolId)) {
      applicabilityBySymbolId.set(symbolId, {
        state: 'not-applicable',
        reasons: [...reasons],
      });
    }
  }

  const rootInvocationId = execution.entry.invocationId;
  const rootOutputs = (execution.authoring?.outputs ?? []).filter(
    (output) => output.invocationId === rootInvocationId,
  );
  const rootOutputNameBySymbolId = new Map<string, string>();
  for (const output of rootOutputs) {
    if (!rootOutputNameBySymbolId.has(output.symbolId)) {
      rootOutputNameBySymbolId.set(output.symbolId, output.name);
    }
  }
  const keyOutputSymbolIds = new Set(document.keyOutputSymbolIds ?? []);

  const dependenciesCache = new Map<string, readonly string[]>();
  const activeDependencies = (symbolId: string): readonly string[] => {
    const cached = dependenciesCache.get(symbolId);
    if (cached !== undefined) return cached;

    const externalCall = externalCallByOutputSymbolId.get(symbolId);
    if (externalCall) {
      const deps = [
        ...new Set(externalCall.inputs.map((input) => input.symbolId)),
      ];
      dependenciesCache.set(symbolId, deps);
      return deps;
    }

    const defEntry = definitionBySymbolId.get(symbolId);
    if (defEntry?.definition.kind === 'input') {
      if (defEntry.definition.givenSource.kind === 'parameter') {
        const parameterName = defEntry.definition.givenSource.parameterName;
        const invocation = invocationById.get(defEntry.invocationId);
        const callerBinding = invocation?.inputBindings.find(
          (binding) =>
            binding.kind === 'callerSymbol' &&
            binding.parameterName === parameterName,
        );
        if (
          callerBinding?.kind === 'callerSymbol' &&
          callerBinding.source.symbolId !== symbolId
        ) {
          const deps = [callerBinding.source.symbolId];
          dependenciesCache.set(symbolId, deps);
          return deps;
        }
      }
      dependenciesCache.set(symbolId, []);
      return [];
    }

    if (defEntry?.definition.kind === 'constant') {
      dependenciesCache.set(symbolId, []);
      return [];
    }

    const symbol = symbolById.get(symbolId);
    if (!symbol) {
      dependenciesCache.set(symbolId, []);
      return [];
    }
    const rootNode = symbol.valueTree.nodes.find(
      (node) => node.key === symbol.valueTree.rootKey,
    );
    if (!rootNode || rootNode.mode === 'LITERAL') {
      dependenciesCache.set(symbolId, []);
      return [];
    }

    const deps = (
      usedSymbolIds(
        symbol.valueTree.nodes,
        symbol.valueTree.rootKey,
        valuesBySymbol,
        kindsBySymbol,
      ) ?? referencedSymbolIds(symbol.valueTree.nodes, symbol.valueTree.rootKey)
    ).filter((depId) => depId !== symbolId);
    dependenciesCache.set(symbolId, deps);
    return deps;
  };

  // Compute active-branch backward closure from root public outputs.
  const outputClosure = new Set<string>(
    rootOutputs.length > 0
      ? rootOutputs.map((output) => output.symbolId)
      : (document.outputSymbolIds ?? []),
  );
  const queue = [...outputClosure];
  while (queue.length > 0) {
    const current = queue.pop();
    if (current === undefined) continue;
    for (const depId of activeDependencies(current)) {
      if (!outputClosure.has(depId)) {
        outputClosure.add(depId);
        queue.push(depId);
      }
    }
  }

  const displayGlyph = (symbolId: string): string => {
    const symbol = symbolById.get(symbolId);
    if (!symbol) return symbolId;
    return symbol.glyph || symbol.glyphPlaintext || symbolId;
  };

  const substitutedSymbolText = (symbolId: string): string => {
    const numeric = valuesBySymbol.get(symbolId);
    if (numeric !== undefined) {
      return formatPlaintextNumber(numeric, kindsBySymbol.get(symbolId));
    }
    const result = symbolById.get(symbolId)?.valueTree.result;
    if (result?.kind === 'number') {
      return formatPlaintextNumber(result.value, result.numericKind);
    }
    if (result?.kind === 'boolean') {
      return result.value ? 'true' : 'false';
    }
    if (result?.kind === 'string') {
      return JSON.stringify(result.value);
    }
    return displayGlyph(symbolId);
  };

  // External reference coverage lookup.
  const checkedExternalSlots = new Set(
    (verification?.externalReferenceCoverage?.checked ?? []).map((slot) =>
      externalSlotKey(slot.externalCallId, slot.outputName, slot.symbolId),
    ),
  );
  const uncoveredExternalSlots = new Set(
    (verification?.externalReferenceCoverage?.uncovered ?? []).map((slot) =>
      externalSlotKey(slot.externalCallId, slot.outputName, slot.symbolId),
    ),
  );

  // Asset metadata lookup (stripped of base64 dataUrl).
  const assetRecordById = new Map<string, AssetRecord>();
  for (const asset of execution.assets) {
    assetRecordById.set(asset.id, asset);
  }
  for (const resolved of document.assets) {
    assetRecordById.set(resolved.asset.id, resolved.asset);
  }

  const sectionById = new Map(
    document.sections.map((section) => [section.id, section]),
  );

  // Top-level inputs from root invocation.
  const rootInvocation = invocationById.get(rootInvocationId);
  const rootInputBindingByName = new Map(
    (rootInvocation?.inputBindings ?? []).map((binding) => [
      binding.parameterName,
      binding,
    ]),
  );
  const rootParams = (execution.authoring?.parameters ?? []).filter(
    (param) => param.invocationId === rootInvocationId,
  );
  const seenInputNames = new Set<string>();
  const inputs: RunStepInput[] = [];

  for (const param of rootParams) {
    seenInputNames.add(param.parameterName);
    const symbol = symbolById.get(param.symbolId);
    const binding = rootInputBindingByName.get(param.parameterName);
    const value =
      execution.entry.resolvedInputs[param.parameterName] ??
      valuesBySymbol.get(param.symbolId);
    if (value === undefined) continue;
    const numericKind =
      resolvedInputKind(execution.entry, param.parameterName) ??
      kindsBySymbol.get(param.symbolId);
    inputs.push({
      name: param.parameterName,
      symbolId: param.symbolId,
      ...(symbol?.glyph !== undefined ? { glyph: symbol.glyph } : {}),
      ...(symbol?.description !== undefined
        ? { description: symbol.description }
        : {}),
      unit: param.unit,
      value,
      ...(numericKind === undefined ? {} : { numericKind }),
      numericType: param.numericType,
      ...(binding &&
      (binding.kind === 'entrySupplied' || binding.kind === 'parsedDefault')
        ? { source: binding.kind }
        : {}),
      ...(param.bounds !== undefined ? { bounds: param.bounds } : {}),
      ...(param.choices !== undefined ? { choices: param.choices } : {}),
    });
  }

  for (const [name, value] of Object.entries(execution.entry.resolvedInputs)) {
    if (seenInputNames.has(name)) continue;
    const binding = rootInputBindingByName.get(name);
    const def = rootInvocation?.symbols.find(
      (item) =>
        item.kind === 'input' &&
        item.givenSource.kind === 'parameter' &&
        item.givenSource.parameterName === name,
    );
    const symbol = def ? symbolById.get(def.symbolId) : undefined;
    const numericKind =
      resolvedInputKind(execution.entry, name) ??
      (def ? kindsBySymbol.get(def.symbolId) : undefined);
    inputs.push({
      name,
      ...(def ? { symbolId: def.symbolId } : {}),
      ...(symbol?.glyph !== undefined ? { glyph: symbol.glyph } : {}),
      ...(symbol?.description !== undefined
        ? { description: symbol.description }
        : {}),
      unit: symbol?.unit ?? '',
      value,
      ...(numericKind === undefined ? {} : { numericKind }),
      ...(binding &&
      (binding.kind === 'entrySupplied' || binding.kind === 'parsedDefault')
        ? { source: binding.kind }
        : {}),
      ...(symbol?.bounds !== undefined ? { bounds: symbol.bounds } : {}),
      ...(symbol?.choices !== undefined ? { choices: symbol.choices } : {}),
    });
  }

  // Top-level outputs from root invocation.
  const outputs: RunStepOutput[] = rootOutputs.map((output) => {
    const symbol = symbolById.get(output.symbolId);
    const applicability = applicabilityBySymbolId.get(output.symbolId);
    const numericKind =
      output.numericKind ?? kindsBySymbol.get(output.symbolId);
    return {
      name: output.name,
      symbolId: output.symbolId,
      glyph: displayGlyph(output.symbolId),
      description: symbol?.description ?? '',
      unit: symbol?.unit ?? '',
      value: output.value,
      ...(numericKind === undefined ? {} : { numericKind }),
      ...(keyOutputSymbolIds.has(output.symbolId)
        ? { isKeyOutput: true as const }
        : {}),
      ...(applicability ? { applicability } : {}),
    };
  });

  const projectItem = (item: PreparedDocumentItem): RunStepItem => {
    switch (item.kind) {
      case 'symbol': {
        const symbol = item.symbol;
        const defEntry = definitionBySymbolId.get(symbol.id);
        const observation = observationBySymbolId.get(symbol.id);
        const rootNode = symbol.valueTree.nodes.find(
          (node) => node.key === symbol.valueTree.rootKey,
        );
        const symbolKind =
          defEntry?.definition.kind ??
          observation?.kind ??
          (rootNode?.mode === 'LITERAL' ? 'constant' : 'formula');

        let formula: string | null = null;
        let substituted: string | null = null;
        if (rootNode && rootNode.mode !== 'LITERAL') {
          formula = formatValueTreePlaintext(symbol.valueTree, {
            mode: 'symbolic',
            resolveSymbol: displayGlyph,
          });
          const hasConditional = symbol.valueTree.nodes.some(
            (node) =>
              node.mode === 'FUNCTION' && node.funcSpec?.id === 'fg.cnd',
          );
          const branches = hasConditional
            ? reproduceBranches(
                symbol.valueTree.nodes,
                symbol.valueTree.rootKey,
                valuesBySymbol,
                kindsBySymbol,
              )
            : undefined;
          const branchMap = branches
            ? new Map(branches.map((branch) => [branch.nodeKey, branch.value]))
            : undefined;
          substituted = formatValueTreePlaintext(symbol.valueTree, {
            mode: 'substituted',
            resolveSymbol: substitutedSymbolText,
            ...(branchMap ? { branchMap } : {}),
          });
        }

        const { value, numericKind } = symbolValueFrom(symbol, observation);
        const outputName = rootOutputNameBySymbolId.get(symbol.id);
        const localId = defEntry?.definition.localId ?? item.localId;
        const invocationId = item.invocationId ?? defEntry?.invocationId;

        return {
          kind: 'symbol',
          symbolKind,
          symbolId: symbol.id,
          ...(localId !== undefined ? { localId } : {}),
          ...(invocationId !== undefined ? { invocationId } : {}),
          glyph: symbol.glyph,
          description: symbol.description ?? '',
          unit: symbol.unit ?? '',
          formula,
          substituted,
          dependsOn: [...activeDependencies(symbol.id)],
          value,
          ...(numericKind !== undefined ? { numericKind } : {}),
          ...(outputName !== undefined ? { outputName } : {}),
          inOutputClosure: outputClosure.has(symbol.id),
          ...(symbol.bounds !== undefined ? { bounds: symbol.bounds } : {}),
          ...(symbol.choices !== undefined ? { choices: symbol.choices } : {}),
          ...(symbol.comment && symbol.comment.length > 0
            ? { comment: symbol.comment }
            : {}),
          ...(item.applicability !== undefined
            ? {
                applicability: {
                  state: item.applicability.state,
                  reasons: [...item.applicability.reasons],
                },
              }
            : {}),
        };
      }

      case 'externalCall': {
        const { call } = item;
        const qualBySymbol = new Map<string, RunStepApplicability>(
          (item.qualifications ?? []).map((qual) => [
            qual.symbolId,
            { state: qual.state, reasons: [...qual.reasons] },
          ]),
        );
        const declaredInputMeta = new Map(
          call.declaration.interface.inputs.map(([name, , meta]) => [
            name,
            meta,
          ]),
        );
        const declaredOutputMeta = new Map(
          call.declaration.interface.outputs.map(([name, , meta]) => [
            name,
            meta,
          ]),
        );

        const projectedInputs = call.inputs.map((input) => {
          const sym = symbolById.get(input.symbolId);
          const meta = declaredInputMeta.get(input.name);
          const applicability =
            qualBySymbol.get(input.symbolId) ??
            applicabilityBySymbolId.get(input.symbolId);
          return {
            name: input.name,
            symbolId: input.symbolId,
            glyph: sym?.glyph ?? meta?.glyph ?? input.name,
            description: sym?.description ?? meta?.description ?? '',
            unit: sym?.unit ?? meta?.unit ?? '',
            value: input.value,
            ...(input.numericKind !== undefined
              ? { numericKind: input.numericKind }
              : {}),
            numericType: input.numericType,
            ...(applicability ? { applicability } : {}),
          };
        });

        const projectedOutputs = call.outputs.map((output) => {
          const sym = symbolById.get(output.symbolId);
          const meta = declaredOutputMeta.get(output.name);
          const applicability =
            qualBySymbol.get(output.symbolId) ??
            applicabilityBySymbolId.get(output.symbolId);
          const slotKey = externalSlotKey(
            call.id,
            output.name,
            output.symbolId,
          );
          const referenceStatus: 'checked' | 'uncovered' | 'unknown' =
            checkedExternalSlots.has(slotKey)
              ? 'checked'
              : uncoveredExternalSlots.has(slotKey)
                ? 'uncovered'
                : 'unknown';
          const outputName = rootOutputNameBySymbolId.get(output.symbolId);
          return {
            name: output.name,
            symbolId: output.symbolId,
            glyph: sym?.glyph ?? meta?.glyph ?? output.name,
            description: sym?.description ?? meta?.description ?? '',
            unit: sym?.unit ?? meta?.unit ?? '',
            value: output.value,
            ...(output.numericKind !== undefined
              ? { numericKind: output.numericKind }
              : {}),
            numericType: output.numericType,
            ...(outputName !== undefined ? { outputName } : {}),
            inOutputClosure: outputClosure.has(output.symbolId),
            referenceStatus,
            ...(applicability ? { applicability } : {}),
          };
        });

        const checkedCount = projectedOutputs.filter(
          (output) => output.referenceStatus === 'checked',
        ).length;
        const uncoveredCount = projectedOutputs.filter(
          (output) => output.referenceStatus === 'uncovered',
        ).length;
        const referenceCoverage:
          | 'complete'
          | 'partial'
          | 'pending'
          | 'not_applicable'
          | 'unknown' =
          verification?.externalReferenceCoverage === undefined
            ? 'unknown'
            : checkedCount === projectedOutputs.length
              ? 'complete'
              : checkedCount > 0
                ? 'partial'
                : uncoveredCount > 0
                  ? 'pending'
                  : verification.externalReferenceCoverage.status;

        const invocationId = item.invocationId ?? call.parentInvocationId;
        return {
          kind: 'externalCall',
          id: item.id,
          callId: call.id,
          title: item.title,
          ...(invocationId !== undefined ? { invocationId } : {}),
          callBindingName: call.callBindingName,
          description: call.description,
          declaration: {
            moduleId: call.declaration.moduleId,
            name: call.declaration.name,
            fingerprint: call.declaration.fingerprint,
          },
          adapter: {
            moduleId: call.adapter.moduleId,
            function: call.adapter.function,
            sha256: call.adapter.sha256,
          },
          inputs: projectedInputs,
          outputs: projectedOutputs,
          warnings: [...call.warnings],
          verification: {
            algorithmVerification: 'excluded',
            resultConsistency:
              verification?.checks.externalResultConsistency?.status ??
              'unknown',
            referenceCoverage,
          },
          ...(item.qualifications && item.qualifications.length > 0
            ? {
                qualifications: item.qualifications.map((qual) => ({
                  symbolId: qual.symbolId,
                  state: qual.state,
                  reasons: [...qual.reasons],
                })),
              }
            : {}),
        };
      }

      case 'text':
        return {
          kind: 'text',
          id: item.id,
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(item.invocationId !== undefined
            ? { invocationId: item.invocationId }
            : {}),
          content: item.text.content,
        };

      case 'figure': {
        const asset = assetRecordById.get(item.figure.assetId);
        return {
          kind: 'figure',
          id: item.id,
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(item.invocationId !== undefined
            ? { invocationId: item.invocationId }
            : {}),
          assetId: item.figure.assetId,
          caption: item.figure.caption,
          alt: item.figure.alt,
          ...(item.figure.width !== undefined
            ? { width: item.figure.width }
            : {}),
          ...(asset !== undefined
            ? {
                asset: {
                  moduleId: asset.moduleId,
                  path: asset.path,
                  mediaType: asset.mediaType,
                  sha256: asset.sha256,
                },
              }
            : {}),
        };
      }

      case 'symbolRef': {
        const symbol = symbolById.get(item.id);
        const observation = observationBySymbolId.get(item.id);
        const { value, numericKind } = symbolValueFrom(symbol, observation);
        const outputName = rootOutputNameBySymbolId.get(item.id);
        const applicability =
          item.applicability ?? applicabilityBySymbolId.get(item.id);
        return {
          kind: 'symbolRef',
          id: item.id,
          symbolId: item.id,
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(item.invocationId !== undefined
            ? { invocationId: item.invocationId }
            : {}),
          glyph: displayGlyph(item.id),
          description: symbol?.description ?? '',
          unit: symbol?.unit ?? '',
          value,
          ...(numericKind !== undefined ? { numericKind } : {}),
          ...(outputName !== undefined ? { outputName } : {}),
          inOutputClosure: outputClosure.has(item.id),
          ...(applicability !== undefined
            ? {
                applicability: {
                  state: applicability.state,
                  reasons: [...applicability.reasons],
                },
              }
            : {}),
        };
      }

      case 'section': {
        const target = sectionById.get(item.id);
        const invocationId = item.invocationId ?? target?.invocationId;
        return {
          kind: 'section',
          sectionId: item.id,
          title: target?.title ?? '',
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(invocationId !== undefined ? { invocationId } : {}),
        };
      }

      case 'method':
        return {
          kind: 'method',
          id: item.id,
          title: item.title,
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(item.invocationId !== undefined
            ? { invocationId: item.invocationId }
            : {}),
          functionIdentity: { ...item.functionIdentity },
          quantities: item.quantities.map((quantity) => ({
            selectionName: quantity.selectionName,
            role: quantity.role,
            glyph: quantity.glyph,
            description: quantity.description,
            unit: quantity.unit,
            formula: quantity.formulaText,
            symbolId: quantity.symbolId,
          })),
          content: projectMethodContent(item.content),
          helpers: projectMethodHelpers(item.helpers),
        };

      case 'table':
        return {
          kind: 'table',
          id: item.id,
          title: item.title,
          ...(item.localId !== undefined ? { localId: item.localId } : {}),
          ...(item.invocationId !== undefined
            ? { invocationId: item.invocationId }
            : {}),
          methodId: item.methodId,
          functionIdentity: { ...item.functionIdentity },
          casesAxis: item.casesAxis,
          ...(item.columnCap !== undefined
            ? { columnCap: item.columnCap }
            : {}),
          cases: item.cases.map((caseItem) => ({
            heading: caseItem.heading,
            invocationId: caseItem.invocationId,
          })),
          groups: item.groups.map((group) => ({
            role: group.role,
            label: group.label,
            rows: group.rows.map((row) => ({
              quantity: row.quantity,
              role: row.role,
              glyph: row.glyph,
              description: row.description,
              unit: row.unit,
              cells: row.cells.map((cell) => ({
                heading: cell.heading,
                invocationId: cell.invocationId,
                symbolId: cell.symbolId,
                value: cell.value,
                numericKind: cell.numericKind,
                ...(cell.applicability !== undefined
                  ? {
                      applicability: {
                        state: cell.applicability.state,
                        reasons: [...cell.applicability.reasons],
                      },
                    }
                  : {}),
              })),
            })),
          })),
          ...(item.emptyState !== undefined
            ? { emptyState: item.emptyState }
            : {}),
          ...(item.outcomeRows !== undefined
            ? { outcomeRows: structuredClone(item.outcomeRows) }
            : {}),
          ...(item.branchNotes !== undefined
            ? {
                branchNotes: item.branchNotes.map((note) => ({
                  heading: note.heading,
                  ...(note.callPath !== undefined
                    ? { callPath: note.callPath }
                    : {}),
                  invocationId: note.invocationId,
                  symbolId: note.symbolId,
                  nodeKey: note.nodeKey,
                  label: note.label,
                  conditionHolds: note.conditionHolds,
                })),
              }
            : {}),
          ...(item.engineeringChecks !== undefined
            ? {
                engineeringChecks: item.engineeringChecks.map((check) => ({
                  id: check.id,
                  explanation: check.explanation,
                  predicateText: check.predicateText,
                  results: check.results.map((result) => ({
                    heading: result.heading,
                    ...(result.callPath !== undefined
                      ? { callPath: result.callPath }
                      : {}),
                    invocationId: result.invocationId,
                    value: result.value,
                    ...(result.reasons !== undefined
                      ? { reasons: [...result.reasons] }
                      : {}),
                  })),
                })),
              }
            : {}),
          ...(item.applicabilityNotes !== undefined
            ? {
                applicabilityNotes: item.applicabilityNotes.map((note) => ({
                  id: note.id,
                  explanation: note.explanation,
                  predicateText: note.predicateText,
                  results: note.results.map((result) => ({
                    heading: result.heading,
                    ...(result.callPath !== undefined
                      ? { callPath: result.callPath }
                      : {}),
                    invocationId: result.invocationId,
                    value: result.value,
                    ...(result.reasons !== undefined
                      ? { reasons: [...result.reasons] }
                      : {}),
                  })),
                })),
              }
            : {}),
          replacedSections: [...item.replacedSections],
        };

      default:
        return assertNever(item);
    }
  };

  const sections: RunStepSection[] = document.sections.map((section) => ({
    id: section.id,
    title: section.title,
    ...(section.invocationId !== undefined
      ? { invocationId: section.invocationId }
      : {}),
    ...(section.inheritedBounds && section.inheritedBounds.length > 0
      ? { inheritedBounds: structuredClone(section.inheritedBounds) }
      : {}),
    ...(section.engineeringChecks && section.engineeringChecks.length > 0
      ? {
          engineeringChecks: section.engineeringChecks.map((check) => ({
            id: check.id,
            explanation: check.explanation,
            predicateText: check.predicateText,
            value: check.value,
            ...(check.reasons !== undefined
              ? { reasons: [...check.reasons] }
              : {}),
          })),
        }
      : {}),
    items: section.items.map(projectItem),
  }));

  return RunStepsSchema.parse({
    ...(runId !== undefined ? { runId } : {}),
    title: document.title,
    sourceClosureHash: execution.sourceClosureHash,
    ...(checks !== undefined ? { checks: structuredClone(checks) } : {}),
    inputs,
    sections,
    outputs,
  });
}
