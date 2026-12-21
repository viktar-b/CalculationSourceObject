import { type ArtifactPlan, artifactNodeOrder } from '../contracts/artifact.ts';
import {
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '../contracts/input-parameter.ts';
import {
  type NumericKind,
  contractNumericValueIssue,
} from '../contracts/numbers.ts';
import { evaluateOperation, validateNumber } from '../semantics/numeric.ts';

type Quantity = { value: number; numericKind: NumericKind };
export type ArtifactEvaluation =
  | {
      ok: true;
      values: ReadonlyMap<string, number>;
      numericKinds: ReadonlyMap<string, NumericKind>;
      outputs: Record<string, number>;
    }
  | { ok: false; message: string };

/** Browser text preserves the entered numeric kind. Plain JS numbers use the declared kind. */
const decimalInput =
  /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?$/i;

/** Evaluate a validated artifact plan with a fresh set of input bindings. */
export function evaluateArtifactPlan(
  plan: ArtifactPlan,
  inputs: Readonly<Record<string, number | string>> = {},
): ArtifactEvaluation {
  const values = new Map<string, Quantity>();
  const allowed = new Set(plan.inputs.map((input) => input.name));
  for (const name of Object.keys(inputs)) {
    if (!allowed.has(name))
      return { ok: false, message: `Unknown input ${name}` };
  }
  for (const parameter of plan.inputs) {
    const supplied = Object.hasOwn(inputs, parameter.name);
    const raw = supplied ? inputs[parameter.name] : parameter.default;
    let kind = supplied
      ? parameter.numericType
      : (parameter.defaultNumericKind ?? parameter.numericType);
    if (raw === undefined || (typeof raw === 'string' && raw.trim() === ''))
      return {
        ok: false,
        message: `Enter a value for ${parameter.description}.`,
      };
    let value: number;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!decimalInput.test(text))
        return {
          ok: false,
          message: `Enter a number for ${parameter.description}.`,
        };
      kind = /[.e]/i.test(text) ? 'float' : 'int';
      if (parameter.numericType === 'int' && kind !== 'int')
        return {
          ok: false,
          message: `${parameter.description} requires an integer input.`,
        };
      value = Number(text);
    } else {
      value = raw;
    }
    const checked = validateNumber(value, kind);
    if (!checked.ok)
      return {
        ok: false,
        message: `${parameter.description}: ${checked.message}`,
      };
    const normalized = kind === 'int' && value === 0 ? 0 : value;
    if (
      parameter.choices &&
      !matchesInputChoice(normalized, parameter.choices)
    )
      return {
        ok: false,
        message: `${parameter.description} must be one of: ${formatInputChoices(parameter.choices)}.`,
      };
    if (parameter.bounds && !matchesInputBounds(normalized, parameter.bounds))
      return {
        ok: false,
        message: `${parameter.description} must satisfy ${formatInputBounds(parameter.bounds, { unit: parameter.unit })}${parameter.bounds.reason ? ` (${parameter.bounds.reason})` : ''}.`,
      };
    values.set(parameter.name, {
      value: normalized,
      numericKind: kind,
    });
  }
  for (const item of plan.items) {
    if (item.kind !== 'formula') continue;
    const computed = new Map<string, Quantity>();
    let ordered: ReturnType<typeof artifactNodeOrder>;
    try {
      ordered = artifactNodeOrder(item);
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : 'Invalid formula graph',
      };
    }
    for (const node of ordered) {
      switch (node.mode) {
        case 'LITERAL': {
          const issue = contractNumericValueIssue(node);
          if (issue)
            return {
              ok: false,
              message: `${item.description}: ${issue.message}`,
            };
          computed.set(node.key, {
            value: node.value,
            numericKind: node.numericKind,
          });
          break;
        }
        case 'SYMBOL': {
          const symbol = values.get(node.name);
          if (!symbol)
            return { ok: false, message: `Unknown quantity ${node.name}` };
          computed.set(node.key, symbol);
          break;
        }
        case 'FUNCTION': {
          const args: Quantity[] = [];
          for (const key of node.args) {
            const value = computed.get(key);
            if (!value)
              return { ok: false, message: `Missing formula operand ${key}` };
            args.push(value);
          }
          const result = evaluateOperation(
            node.functionId,
            args.map((v) => v.value),
            args.map((v) => v.numericKind),
          );
          if (!result.ok)
            return {
              ok: false,
              message: `${item.description}: ${result.message}`,
            };
          if (!result.numericKind)
            return {
              ok: false,
              message: `Missing numerical kind for ${node.functionId}`,
            };
          computed.set(node.key, {
            value: result.value,
            numericKind: result.numericKind,
          });
          break;
        }
      }
    }
    const result = computed.get(item.rootKey);
    if (!result)
      return { ok: false, message: `Missing result for ${item.description}` };
    if (item.numericType === 'int' && result.numericKind !== 'int')
      return {
        ok: false,
        message: `${item.description} requires an integer result.`,
      };
    values.set(item.name, result);
  }
  const outputs: [string, number][] = [];
  for (const { name, symbol } of plan.outputs) {
    const quantity = values.get(symbol);
    if (!quantity)
      return { ok: false, message: `Unknown result quantity ${symbol}` };
    outputs.push([name, quantity.value]);
  }
  return {
    ok: true,
    values: new Map(
      Array.from(values, ([name, quantity]) => [name, quantity.value]),
    ),
    numericKinds: new Map(
      Array.from(values, ([name, quantity]) => [name, quantity.numericKind]),
    ),
    outputs: Object.fromEntries(outputs),
  };
}
