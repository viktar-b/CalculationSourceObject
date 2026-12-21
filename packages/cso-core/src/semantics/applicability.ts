import { collectCsoSymbols } from '../calculation-source/object-schema.ts';
import { resolvedInputKind } from '../contracts/common.ts';
import type { ExecutionPayload } from '../contracts/execution-schema.ts';
import type { NumericKind } from '../contracts/numbers.ts';
import {
  referencedReferenceNames,
  referencedSymbolIds,
  usedReferenceNames,
  usedSymbolIds,
} from './branches.ts';

type ApplicabilityCondition = {
  readonly id: string;
  readonly targets: readonly string[];
  readonly explanation: string;
  readonly nodes: readonly {
    readonly key: string;
    readonly mode?: string;
  }[];
};

type ApplicabilityPlan = {
  readonly id: string;
  readonly function: string;
  readonly moduleId: string;
  readonly checks?: readonly ApplicabilityCondition[];
  readonly applicability?: readonly ApplicabilityCondition[];
  readonly helpers: readonly ApplicabilityPlan[];
};

export type ApplicabilityReason = {
  readonly id: string;
  readonly label: string;
};

/** Collision-safe composite key for invocation-scoped checks and applicability conditions. */
export const applicabilityConditionKey = (
  invocationId: string,
  conditionId: string,
): string => JSON.stringify([invocationId, conditionId]);

const appendReason = (
  current: readonly ApplicabilityReason[],
  entry: ApplicabilityReason,
): ApplicabilityReason[] =>
  current.some((item) => item.id === entry.id)
    ? [...current]
    : [...current, entry];

const uniqueLabels = (entries: readonly ApplicabilityReason[]): string[] => {
  const labels: string[] = [];
  for (const entry of entries) {
    if (!labels.includes(entry.label)) labels.push(entry.label);
  }
  return labels;
};

export function deriveApplicability(execution: ExecutionPayload): {
  readonly reasonsBySymbolId: ReadonlyMap<string, readonly string[]>;
  readonly reasonsByCheck: ReadonlyMap<string, readonly string[]>;
  readonly reasonsByApplicability: ReadonlyMap<string, readonly string[]>;
  readonly reasonSourcesByCheck: ReadonlyMap<
    string,
    readonly ApplicabilityReason[]
  >;
  readonly reasonSourcesByApplicability: ReadonlyMap<
    string,
    readonly ApplicabilityReason[]
  >;
} {
  const plans = (execution.methods ?? []) as readonly ApplicabilityPlan[];
  const reasons = new Map<string, ApplicabilityReason[]>();
  const propagatedReasons = new Map<string, ApplicabilityReason[]>();
  const scopedReasons = new Map<string, Map<string, ApplicabilityReason[]>>();
  const parentByInvocation = new Map<string, string>();
  const callerParamsByInvocation = new Map<string, Set<string>>();
  const callerSymbolsByInvocation = new Map<string, Set<string>>();
  const namesByInvocation = new Map<string, Map<string, string>>();
  const valuesBySymbol = new Map<string, number>();
  const kindsBySymbol = new Map<string, NumericKind>();
  const valuesByName = new Map<string, Map<string, number>>();
  const kindsByName = new Map<string, Map<string, NumericKind>>();
  const symbolsById = new Map(
    collectCsoSymbols(execution.cso).map((symbol) => [symbol.id, symbol]),
  );
  for (const invocation of execution.invocations) {
    if ('parentInvocationId' in invocation) {
      parentByInvocation.set(invocation.id, invocation.parentInvocationId);
    }
    const callerParams = new Set<string>();
    const callerSymbols = new Set<string>();
    const names = new Map<string, string>();
    const values = new Map<string, number>();
    const kinds = new Map<string, NumericKind>();
    for (const definition of invocation.symbols) {
      names.set(definition.variableName, definition.symbolId);
      const result = symbolsById.get(definition.symbolId)?.valueTree.result;
      if (result?.kind === 'number') {
        valuesBySymbol.set(definition.symbolId, result.value);
        values.set(definition.variableName, result.value);
        if (result.numericKind !== undefined) {
          kindsBySymbol.set(definition.symbolId, result.numericKind);
          kinds.set(definition.variableName, result.numericKind);
        }
      }
    }
    for (const binding of invocation.constantBindings ?? []) {
      names.set(binding.localName, binding.symbolId);
      const result = symbolsById.get(binding.symbolId)?.valueTree.result;
      if (result?.kind === 'number') {
        valuesBySymbol.set(binding.symbolId, result.value);
        values.set(binding.localName, result.value);
        if (result.numericKind !== undefined) {
          kindsBySymbol.set(binding.symbolId, result.numericKind);
          kinds.set(binding.localName, result.numericKind);
        }
      }
    }
    for (const binding of invocation.inputBindings) {
      if (binding.kind === 'callerSymbol') {
        names.set(binding.parameterName, binding.source.symbolId);
        callerParams.add(binding.parameterName);
        callerSymbols.add(binding.source.symbolId);
      }
      const value = invocation.resolvedInputs[binding.parameterName];
      if (typeof value === 'number') {
        values.set(binding.parameterName, value);
        const kind = resolvedInputKind(invocation, binding.parameterName);
        if (kind !== undefined) kinds.set(binding.parameterName, kind);
      }
    }
    for (const child of execution.invocations) {
      if (
        !('parentInvocationId' in child) ||
        child.parentInvocationId !== invocation.id
      )
        continue;
      for (const output of execution.authoring?.outputs ?? []) {
        if (output.invocationId !== child.id) continue;
        const key = JSON.stringify([child.callBindingName, output.name]);
        names.set(key, output.symbolId);
        values.set(key, output.value);
        if (output.numericKind !== undefined) {
          kinds.set(key, output.numericKind);
        }
      }
    }
    callerParamsByInvocation.set(invocation.id, callerParams);
    callerSymbolsByInvocation.set(invocation.id, callerSymbols);
    namesByInvocation.set(invocation.id, names);
    valuesByName.set(invocation.id, values);
    kindsByName.set(invocation.id, kinds);
  }
  const plansByMethod = new Map<string, ApplicabilityPlan>();
  const invocationsById = new Map(
    execution.invocations.map((invocation) => [invocation.id, invocation]),
  );
  const visit = (plan: ApplicabilityPlan): void => {
    plansByMethod.set(plan.id, plan);
    for (const helper of plan.helpers) visit(helper);
  };
  for (const plan of plans) visit(plan);
  for (const outcome of execution.applicabilityOutcomes ?? []) {
    if (outcome.value) continue;
    const condition =
      outcome.methodId !== undefined
        ? plansByMethod
            .get(outcome.methodId)
            ?.applicability?.find((item) => item.id === outcome.applicabilityId)
        : invocationsById
            .get(outcome.invocationId)
            ?.applicability?.find(
              (item) => item.id === outcome.applicabilityId,
            );
    const explanation = condition?.explanation;
    if (!explanation) continue;
    const entry: ApplicabilityReason = {
      id: JSON.stringify([
        outcome.methodId ?? outcome.invocationId,
        'applicability',
        outcome.applicabilityId,
      ]),
      label: explanation,
    };
    const names = namesByInvocation.get(outcome.invocationId);
    const callerParams = callerParamsByInvocation.get(outcome.invocationId);
    for (const target of condition.targets) {
      const symbolId = names?.get(target);
      if (!symbolId) continue;
      if (callerParams?.has(target)) {
        let scoped = scopedReasons.get(outcome.invocationId);
        if (!scoped) {
          scoped = new Map<string, ApplicabilityReason[]>();
          scopedReasons.set(outcome.invocationId, scoped);
        }
        scoped.set(symbolId, appendReason(scoped.get(symbolId) ?? [], entry));
        continue;
      }
      reasons.set(symbolId, appendReason(reasons.get(symbolId) ?? [], entry));
    }
  }
  const reasonsForSymbol = (
    invocationId: string,
    symbolId: string,
    excludeOwnScope = false,
  ): ApplicabilityReason[] => {
    let collected = [...(reasons.get(symbolId) ?? [])];
    const chain: string[] = [];
    const visited = new Set<string>();
    let current: string | undefined = invocationId;
    while (current !== undefined && !visited.has(current)) {
      visited.add(current);
      if (!excludeOwnScope || current !== invocationId) chain.push(current);
      if (!callerSymbolsByInvocation.get(current)?.has(symbolId)) break;
      current = parentByInvocation.get(current);
    }
    for (const scopeId of chain.reverse()) {
      for (const reason of scopedReasons.get(scopeId)?.get(symbolId) ?? []) {
        collected = appendReason(collected, reason);
      }
    }
    return collected;
  };
  const externalCallInputsById = new Map<string, readonly string[]>(
    (execution.externalCalls ?? []).map((call) => [
      call.id,
      call.inputs.map((input) => input.symbolId),
    ]),
  );
  const symbolDependencies: {
    readonly invocationId: string;
    readonly symbolId: string;
    readonly dependencies: readonly string[];
  }[] = [];
  for (const invocation of execution.invocations) {
    for (const definition of invocation.symbols) {
      const symbol = symbolsById.get(definition.symbolId);
      if (!symbol) continue;
      const used =
        definition.kind === 'externalResult'
          ? externalCallInputsById.get(definition.externalCallId)
          : (usedSymbolIds(
              symbol.valueTree.nodes,
              symbol.valueTree.rootKey,
              valuesBySymbol,
              kindsBySymbol,
            ) ??
            referencedSymbolIds(
              symbol.valueTree.nodes,
              symbol.valueTree.rootKey,
            ));
      if (!used || used.length === 0) continue;
      const dependencies = used.filter((id) => id !== definition.symbolId);
      if (dependencies.length === 0) continue;
      symbolDependencies.push({
        invocationId: invocation.id,
        symbolId: definition.symbolId,
        dependencies,
      });
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const { invocationId, symbolId, dependencies } of symbolDependencies) {
      let next = reasons.get(symbolId) ?? [];
      let nextPropagated = propagatedReasons.get(symbolId) ?? [];
      for (const usedId of dependencies) {
        for (const reason of reasonsForSymbol(invocationId, usedId)) {
          const appended = appendReason(next, reason);
          if (appended.length !== next.length) {
            next = appended;
            changed = true;
          }
          nextPropagated = appendReason(nextPropagated, reason);
        }
      }
      if (next.length > 0) reasons.set(symbolId, next);
      if (nextPropagated.length > 0) {
        propagatedReasons.set(symbolId, nextPropagated);
      }
    }
  }
  const checkReasons = new Map<string, ApplicabilityReason[]>();
  const applicabilityReasons = new Map<string, ApplicabilityReason[]>();
  const recordCheck = (plan: ApplicabilityPlan, invocationId: string): void => {
    const names = namesByInvocation.get(invocationId);
    const callerParams = callerParamsByInvocation.get(invocationId);
    const values = valuesByName.get(invocationId) ?? new Map();
    const kinds = kindsByName.get(invocationId);
    for (const { condition: check, into, isApplicability } of [
      ...(plan.checks ?? []).map((condition) => ({
        condition,
        into: checkReasons,
        isApplicability: false,
      })),
      ...(plan.applicability ?? []).map((condition) => ({
        condition,
        into: applicabilityReasons,
        isApplicability: true,
      })),
    ]) {
      let collected: ApplicabilityReason[] = [];
      const absorb = (incoming: readonly ApplicabilityReason[]) => {
        for (const reason of incoming) {
          collected = appendReason(collected, reason);
        }
      };
      if (!isApplicability) {
        for (const target of check.targets) {
          const symbolId = names?.get(target);
          if (symbolId) absorb(reasonsForSymbol(invocationId, symbolId));
        }
      }
      const checkRoot = check.nodes[0]?.key ?? '';
      const used =
        usedReferenceNames(check.nodes, checkRoot, values, kinds) ??
        referencedReferenceNames(check.nodes, checkRoot);
      for (const name of used) {
        const symbolId = names?.get(name);
        if (!symbolId) continue;
        if (isApplicability && check.targets.includes(name)) {
          absorb(
            callerParams?.has(name)
              ? reasonsForSymbol(invocationId, symbolId, true)
              : (propagatedReasons.get(symbolId) ?? []),
          );
          continue;
        }
        absorb(reasonsForSymbol(invocationId, symbolId));
      }
      if (collected.length > 0) {
        into.set(applicabilityConditionKey(invocationId, check.id), collected);
      }
    }
  };
  for (const invocation of execution.invocations) {
    const walkPlans = (plan: ApplicabilityPlan): void => {
      if (
        invocation.function === plan.function &&
        invocation.moduleId === plan.moduleId
      ) {
        recordCheck(plan, invocation.id);
      }
      for (const helper of plan.helpers) walkPlans(helper);
    };
    for (const plan of plans) walkPlans(plan);
    if (invocation.checks || invocation.applicability) {
      recordCheck(
        {
          id: invocation.id,
          function: invocation.function,
          moduleId: invocation.moduleId,
          checks: invocation.checks,
          applicability: invocation.applicability,
          helpers: [],
        },
        invocation.id,
      );
    }
  }
  const toLabelMap = (
    source: ReadonlyMap<string, readonly ApplicabilityReason[]>,
  ): Map<string, string[]> =>
    new Map([...source].map(([key, entries]) => [key, uniqueLabels(entries)]));
  return {
    reasonsBySymbolId: toLabelMap(reasons),
    reasonsByCheck: toLabelMap(checkReasons),
    reasonsByApplicability: toLabelMap(applicabilityReasons),
    reasonSourcesByCheck: checkReasons,
    reasonSourcesByApplicability: applicabilityReasons,
  };
}
