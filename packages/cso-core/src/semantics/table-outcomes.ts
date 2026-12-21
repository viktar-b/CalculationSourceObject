import type {
  ExecutionPayload,
  Invocation,
  MethodHelperRecord,
  MethodQuantity,
} from '../contracts/execution-schema.ts';
import type { PreparedOutcomeRow } from '../contracts/table-outcomes.ts';
import {
  applicabilityConditionKey,
  deriveApplicability,
} from './applicability.ts';
import { methodInvocationBindings } from './method-bindings.ts';

type Table = NonNullable<ExecutionPayload['tables']>[number];
type Method = NonNullable<ExecutionPayload['methods']>[number];
type MethodPlan = Method | MethodHelperRecord;
type BranchOutcome = NonNullable<ExecutionPayload['branchOutcomes']>[number];
type Applicability = ReturnType<typeof deriveApplicability>;

export interface TableBranchEntry {
  readonly caseHeading: string;
  readonly plan: MethodPlan;
  readonly invocation: Invocation;
  readonly callPath: readonly string[];
  readonly outcome: BranchOutcome;
  readonly variableName: string | undefined;
  readonly quantity: MethodQuantity | undefined;
}

export interface TableEngineeringCheck {
  readonly id: string;
  readonly explanation: string;
  readonly predicateText: string;
  readonly results: {
    readonly heading: string;
    readonly invocationId: string;
    readonly value: boolean;
    readonly callPath?: string;
    readonly reasons?: string[];
  }[];
}

export interface TableApplicabilityNote {
  readonly id: string;
  readonly explanation: string;
  readonly predicateText: string;
  readonly results: {
    readonly heading: string;
    readonly invocationId: string;
    readonly value: boolean;
    readonly reasons?: string[];
  }[];
}

const walkMethodPlans = (method: Method): MethodPlan[] => [
  method,
  ...method.helpers.flatMap(function walk(
    helper: MethodHelperRecord,
  ): MethodHelperRecord[] {
    return [helper, ...helper.helpers.flatMap(walk)];
  }),
];

/**
 * Shared pure selection of branch outcomes for a comparison table, used by both
 * `BoundPreparedDocumentSchema` contract validation and `prepareExecutionDocument`.
 */
export function selectTableBranchOutcomes(
  execution: ExecutionPayload,
  table: Table,
  method: Method,
  includeUniform: boolean,
  onMissingQuantity?: (symbolId: string) => never,
): TableBranchEntry[] {
  const outcomes = execution.branchOutcomes ?? [];
  const bound: TableBranchEntry[] = table.cases.flatMap((caseItem) =>
    methodInvocationBindings(execution, method, caseItem.invocationId).flatMap(
      ({ plan, invocation, callPath }) =>
        outcomes
          .filter((outcome) => outcome.invocationId === invocation.id)
          .map((outcome) => {
            const variableName = invocation.symbols.find(
              (item) => item.symbolId === outcome.symbolId,
            )?.variableName;
            const quantity = plan.quantities.find(
              (item) => item.variableName === variableName,
            );
            if (!quantity && onMissingQuantity) {
              onMissingQuantity(outcome.symbolId);
            }
            return {
              caseHeading: caseItem.heading,
              plan,
              invocation,
              callPath,
              outcome,
              variableName,
              quantity,
            };
          }),
    ),
  );
  if (includeUniform) return bound;
  const groupKey = (item: TableBranchEntry) =>
    JSON.stringify([
      item.plan.id,
      item.callPath,
      item.quantity?.variableName ?? item.variableName ?? '',
      item.outcome.nodeKey,
    ]);
  const labels = new Map<string, Set<string>>();
  for (const item of bound) {
    const key = groupKey(item);
    const values = labels.get(key) ?? new Set<string>();
    values.add(item.outcome.label);
    labels.set(key, values);
  }
  return bound.filter((item) => (labels.get(groupKey(item))?.size ?? 0) > 1);
}

/** Canonical sorted identity tuples for contract-level table branch checks. */
export function tableBranchEvidenceKeys(
  execution: ExecutionPayload,
  table: Table,
  method: Method,
  includeUniform: boolean,
): string[] {
  return selectTableBranchOutcomes(execution, table, method, includeUniform)
    .map(({ caseHeading, invocation, callPath, outcome }) =>
      JSON.stringify([
        caseHeading,
        invocation.id,
        callPath.join(' / '),
        outcome.symbolId,
        outcome.nodeKey,
        outcome.value,
        outcome.label,
      ]),
    )
    .sort();
}

/**
 * Shared pure derivation of legacy table engineering-check records for both
 * contract validation and document preparation.
 */
export function tableEngineeringChecks(
  execution: ExecutionPayload,
  table: Table,
  method: Method,
  applicability: Applicability = deriveApplicability(execution),
): TableEngineeringCheck[] {
  const bindings = table.cases.flatMap((caseItem) =>
    methodInvocationBindings(execution, method, caseItem.invocationId).map(
      (binding) => ({ ...binding, heading: caseItem.heading }),
    ),
  );
  const checkPlans = new Map(bindings.map(({ plan }) => [plan.id, plan]));
  return [...checkPlans.values()].flatMap((plan) =>
    (plan.checks ?? []).flatMap((check) => {
      const results = bindings
        .filter((binding) => binding.plan.id === plan.id)
        .flatMap(({ invocation, callPath, heading }) => {
          const outcome = (execution.checkOutcomes ?? []).find(
            (item) =>
              item.methodId === plan.id &&
              item.invocationId === invocation.id &&
              item.checkId === check.id,
          );
          if (!outcome) return [];
          const reasons = applicability.reasonsByCheck.get(
            applicabilityConditionKey(invocation.id, check.id),
          );
          return [
            {
              heading,
              invocationId: invocation.id,
              value: outcome.value,
              ...(callPath.length > 0
                ? { callPath: callPath.join(' / ') }
                : {}),
              ...(reasons ? { reasons: [...reasons] } : {}),
            },
          ];
        });
      return results.length > 0
        ? [
            {
              id:
                plan.id === method.id
                  ? check.id
                  : JSON.stringify([plan.id, check.id]),
              explanation: check.explanation,
              predicateText: check.predicateText,
              results,
            },
          ]
        : [];
    }),
  );
}

/**
 * Shared pure derivation of legacy table applicability-note records for both
 * contract validation and document preparation.
 */
export function tableApplicabilityNotes(
  execution: ExecutionPayload,
  table: Table,
  method: Method,
): TableApplicabilityNote[] {
  const applicabilityPlans = walkMethodPlans(method);
  return applicabilityPlans.flatMap((plan) =>
    (plan.applicability ?? []).flatMap((condition) => {
      const results = table.cases.flatMap((caseItem) =>
        (execution.applicabilityOutcomes ?? [])
          .filter(
            (item) =>
              item.methodId === plan.id &&
              item.applicabilityId === condition.id &&
              (item.invocationId === caseItem.invocationId ||
                item.invocationId.startsWith(`${caseItem.invocationId}/`)),
          )
          .map((outcome) => ({
            heading: caseItem.heading,
            invocationId: outcome.invocationId,
            value: outcome.value,
            ...(outcome.value ? {} : { reasons: [condition.explanation] }),
          })),
      );
      return results.length > 0
        ? [
            {
              id: condition.id,
              explanation: condition.explanation,
              predicateText: condition.predicateText,
              results,
            },
          ]
        : [];
    }),
  );
}

/** Retain captured Boolean evidence. Presentation never evaluates predicates. */
export function tableOutcomeRows(
  execution: ExecutionPayload,
  table: Table,
  applicability: Applicability = deriveApplicability(execution),
): PreparedOutcomeRow[] {
  const method = execution.methods?.find((item) => item.id === table.methodId);
  if (!method) return [];
  const plans = walkMethodPlans(method);
  const bindings = table.cases.flatMap((caseItem) =>
    methodInvocationBindings(execution, method, caseItem.invocationId).map(
      (binding) => ({ ...binding, heading: caseItem.heading }),
    ),
  );
  const rows: PreparedOutcomeRow[] = [];
  for (const plan of plans) {
    const declarations = [
      ...(plan.booleans ?? [])
        .filter(
          (item) =>
            plan.id !== method.id || (table.booleans ?? []).includes(item.id),
        )
        .map((item) => ({ kind: 'boolean' as const, declaration: item })),
      ...(plan.checks ?? []).map((item) => ({
        kind: 'check' as const,
        declaration: item,
      })),
      ...(plan.applicability ?? []).map((item) => ({
        kind: 'applicability' as const,
        declaration: item,
      })),
    ];
    for (const { kind, declaration } of declarations) {
      rows.push({
        kind,
        id: JSON.stringify([plan.id, kind, declaration.id]),
        localId: declaration.id,
        label:
          'description' in declaration
            ? declaration.description
            : declaration.explanation,
        predicateText: declaration.predicateText,
        ...(kind !== 'boolean' ||
        ('expression' in declaration &&
          declaration.expression.kind === 'predicate')
          ? {
              predicateSymbolId: JSON.stringify([
                plan.id,
                kind,
                declaration.id,
              ]),
            }
          : {}),
        cells: table.cases.map(({ heading }) => ({
          heading,
          results: bindings
            .filter(
              (binding) =>
                binding.plan.id === plan.id && binding.heading === heading,
            )
            .flatMap(({ invocation, callPath }) => {
              const outcome =
                kind === 'boolean'
                  ? execution.booleanOutcomes?.find(
                      (item) =>
                        item.methodId === plan.id &&
                        item.invocationId === invocation.id &&
                        item.booleanId === declaration.id,
                    )
                  : kind === 'check'
                    ? execution.checkOutcomes?.find(
                        (item) =>
                          item.methodId === plan.id &&
                          item.invocationId === invocation.id &&
                          item.checkId === declaration.id,
                      )
                    : execution.applicabilityOutcomes?.find(
                        (item) =>
                          item.methodId === plan.id &&
                          item.invocationId === invocation.id &&
                          item.applicabilityId === declaration.id,
                      );
              if (!outcome) return [];
              const conditionKey = applicabilityConditionKey(
                invocation.id,
                declaration.id,
              );
              const reasonSources =
                kind === 'check'
                  ? applicability.reasonSourcesByCheck.get(conditionKey)
                  : kind === 'applicability'
                    ? applicability.reasonSourcesByApplicability.get(
                        conditionKey,
                      )
                    : undefined;
              const reasons =
                kind === 'check'
                  ? applicability.reasonsByCheck.get(conditionKey)
                  : kind === 'applicability'
                    ? applicability.reasonsByApplicability.get(conditionKey)
                    : undefined;
              return [
                {
                  invocationId: invocation.id,
                  value: outcome.value,
                  ...(callPath.length
                    ? { callPath: callPath.join(' / ') }
                    : {}),
                  ...(reasons?.length ? { reasons: [...reasons] } : {}),
                  ...(reasonSources?.length
                    ? {
                        reasonSources: reasonSources.map((entry) => ({
                          ...entry,
                        })),
                      }
                    : {}),
                },
              ];
            }),
        })),
      });
    }
  }
  return rows;
}

export interface SectionConditionSummary {
  readonly id: string;
  readonly explanation: string;
  readonly predicateText: string;
  readonly value: boolean;
  readonly reasons?: string[];
}

export const groupedInvocationIds = (
  execution: ExecutionPayload,
): Set<string> =>
  new Set(
    (execution.tables ?? []).flatMap((table) =>
      table.cases.map((item) => item.invocationId),
    ),
  );

export const replacesInvocation = (
  invocationId: string | undefined,
  grouped: ReadonlySet<string>,
): boolean =>
  invocationId !== undefined &&
  [...grouped].some(
    (id) => invocationId === id || invocationId.startsWith(`${id}/`),
  );

/**
 * Derive each invocation's root section ID from the trusted captured CSO tree
 * (DFS preorder from `execution.cso.rootSectionIds`), independent of any
 * prepared document's `sections` array order.
 */
export function invocationRootSectionIds(
  execution: ExecutionPayload,
): Map<string, string> {
  const sectionsById = new Map(
    execution.cso.sections.map((section) => [section.id, section]),
  );
  const visited = new Set<string>();
  const rootByInvocation = new Map<string, string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    const section = sectionsById.get(id);
    if (!section) return;
    visited.add(id);
    const invocationId = section.metadata?.invocationId;
    if (
      typeof invocationId === 'string' &&
      !rootByInvocation.has(invocationId)
    ) {
      rootByInvocation.set(invocationId, section.id);
    }
    for (const item of section.items) {
      if (item.kind === 'section') visit(item.id);
    }
  };
  for (const id of execution.cso.rootSectionIds) {
    visit(id);
  }
  return rootByInvocation;
}

const buildSectionConditionSummary = (
  condition: {
    readonly id: string;
    readonly explanation: string;
    readonly predicateText: string;
  },
  value: boolean,
  reasons: readonly string[] | undefined,
): SectionConditionSummary => ({
  id: condition.id,
  explanation: condition.explanation,
  predicateText: condition.predicateText,
  value,
  ...(reasons ? { reasons: [...reasons] } : {}),
});

const collectStandaloneSummaries = <
  TCondition extends {
    readonly id: string;
    readonly explanation: string;
    readonly predicateText: string;
    readonly sectionId?: string;
  },
>(
  conditions: readonly TCondition[] | undefined,
  matchesSection: (sectionId: string | undefined) => boolean,
  findOutcome: (id: string) => { readonly value: boolean } | undefined,
  reasonsByKey: ReadonlyMap<string, readonly string[]>,
  invocationId: string,
): SectionConditionSummary[] =>
  (conditions ?? []).flatMap((condition) => {
    if (!matchesSection(condition.sectionId)) return [];
    const outcome = findOutcome(condition.id);
    if (!outcome) return [];
    return [
      buildSectionConditionSummary(
        condition,
        outcome.value,
        reasonsByKey.get(applicabilityConditionKey(invocationId, condition.id)),
      ),
    ];
  });

/**
 * Shared pure derivation of section-level engineering checks and standalone
 * applicability summaries for both document preparation and contract checks.
 */
export function sectionOutcomeConditions(
  execution: ExecutionPayload,
  sectionId: string,
  invocationId: unknown,
  isInvocationRoot: boolean,
  applicability: Applicability = deriveApplicability(execution),
): {
  readonly engineeringChecks?: SectionConditionSummary[];
  readonly applicabilityNotes?: SectionConditionSummary[];
} {
  if (typeof invocationId !== 'string') return {};
  const methodPlans = (execution.methods ?? []).flatMap(walkMethodPlans);
  const invocation = execution.invocations.find(
    (item) => item.id === invocationId,
  );
  const matchesSection = (checkSectionId: string | undefined): boolean =>
    checkSectionId !== undefined
      ? checkSectionId === sectionId
      : isInvocationRoot;

  const methodChecks: SectionConditionSummary[] = isInvocationRoot
    ? methodPlans.flatMap((plan) =>
        (plan.checks ?? []).flatMap((check) => {
          const outcome = (execution.checkOutcomes ?? []).find(
            (item) =>
              item.methodId === plan.id &&
              item.invocationId === invocationId &&
              item.checkId === check.id,
          );
          if (!outcome) return [];
          return [
            buildSectionConditionSummary(
              check,
              outcome.value,
              applicability.reasonsByCheck.get(
                applicabilityConditionKey(invocationId, check.id),
              ),
            ),
          ];
        }),
      )
    : [];

  const standaloneChecks = collectStandaloneSummaries(
    invocation?.checks,
    matchesSection,
    (id) =>
      (execution.checkOutcomes ?? []).find(
        (item) =>
          item.methodId === undefined &&
          item.invocationId === invocationId &&
          item.checkId === id,
      ),
    applicability.reasonsByCheck,
    invocationId,
  );

  const engineeringChecks = [...methodChecks, ...standaloneChecks];

  const applicabilityNotes = collectStandaloneSummaries(
    invocation?.applicability,
    matchesSection,
    (id) =>
      (execution.applicabilityOutcomes ?? []).find(
        (item) =>
          item.methodId === undefined &&
          item.invocationId === invocationId &&
          item.applicabilityId === id,
      ),
    applicability.reasonsByApplicability,
    invocationId,
  );

  return {
    ...(engineeringChecks.length > 0 ? { engineeringChecks } : {}),
    ...(applicabilityNotes.length > 0 ? { applicabilityNotes } : {}),
  };
}
