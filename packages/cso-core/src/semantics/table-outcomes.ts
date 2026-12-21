import type {
  ExecutionPayload,
  Invocation,
  MethodHelperRecord,
  MethodQuantity,
} from '../contracts/execution-schema.ts';
import type { PreparedOutcomeRow } from '../contracts/table-outcomes.ts';
import { deriveApplicability } from './applicability.ts';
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
            `${invocation.id}|${check.id}`,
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
              const reasonSources =
                kind === 'check'
                  ? applicability.reasonSourcesByCheck.get(
                      `${invocation.id}|${declaration.id}`,
                    )
                  : kind === 'applicability'
                    ? applicability.reasonSourcesByApplicability.get(
                        `${invocation.id}|${declaration.id}`,
                      )
                    : undefined;
              const reasons =
                kind === 'check'
                  ? applicability.reasonsByCheck.get(
                      `${invocation.id}|${declaration.id}`,
                    )
                  : kind === 'applicability'
                    ? applicability.reasonsByApplicability.get(
                        `${invocation.id}|${declaration.id}`,
                      )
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
