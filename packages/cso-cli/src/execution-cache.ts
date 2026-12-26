import { createHash } from 'node:crypto';
import {
  type CalculationDefinition,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
  type VerificationReport,
} from '@cs-object/core';
import { HttpError } from './dev-errors.ts';
import type { ParsedDevInputs } from './dev-http.ts';
import { floatTokenPattern } from './json.ts';
import { NumericTokenError, parseNumericToken } from './numeric-tokens.ts';

export const CSO_EXECUTION_CACHE_VERSION = '1' as const;

export type CacheOutcome = 'hit' | 'miss' | 'partial' | 'precomputed';

export interface CanonicalResolvedInputs {
  readonly inputs: Readonly<Record<string, number>>;
  readonly canonicalTokens: Readonly<Record<string, string>>;
  readonly signature: string;
}

export interface CanonicalExecutionKeyOptions {
  readonly scopeId: string;
  readonly sourceClosureHash: string;
  readonly runtimeVersion?: string;
  readonly canonicalInputSignature: string;
  readonly referenceHash?: string;
}

export interface DeterministicRunIdOptions {
  readonly scopeId: string;
  readonly sourceClosureHash: string;
  readonly runtimeVersion?: string;
  readonly canonicalInputSignature: string;
  readonly referenceHash?: string;
}

export interface CachedVerifiedRow {
  readonly outputs: Readonly<Record<string, number>>;
  readonly matchedReference: boolean;
  readonly formulaConsistency?: VerificationReport['checks']['formulaConsistency']['status'];
  readonly externalCoverage?: VerificationReport['externalCoverage'];
}

export interface VerifiedRowCache {
  get(key: string): CachedVerifiedRow | undefined;
  set(key: string, entry: CachedVerifiedRow): void;
  clear(): void;
  readonly size: number;
}

export interface VerifiedRowCacheOptions {
  readonly maxEntries?: number;
  readonly ttlMs?: number;
}

export interface ParseDevQueryInputsOptions {
  readonly ignoreParams?: ReadonlySet<string>;
}

export function formatCacheStatusHeader(
  outcome: CacheOutcome,
  provider = 'cso',
): string {
  switch (outcome) {
    case 'hit':
      return `${provider}; hit`;
    case 'precomputed':
      return `${provider}; hit; detail="precomputed"`;
    case 'partial':
      return `${provider}; fwd=miss; detail="partial"`;
    case 'miss':
      return `${provider}; fwd=miss`;
  }
}

export function canonicalizeNumericToken(
  value: number,
  numericKind: 'int' | 'float',
): string {
  if (!Number.isFinite(value)) {
    throw new HttpError(400, 'Expected a finite numeric value');
  }
  if (numericKind === 'int') {
    if (!Number.isSafeInteger(value)) {
      throw new HttpError(400, 'Expected a finite safe integer');
    }
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (Object.is(value, -0)) {
    return '-0.0';
  }
  if (Number.isInteger(value)) {
    if (!Number.isSafeInteger(value)) {
      return value.toExponential();
    }
    return `${value}.0`;
  }
  return String(value);
}

export function resolveCanonicalInputs(
  definition: Pick<CalculationDefinition, 'inputs'>,
  suppliedInputs: Readonly<Record<string, number>>,
  suppliedTokens?: Readonly<Record<string, string>>,
): CanonicalResolvedInputs {
  const sortedParams = [...definition.inputs].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
  const inputs: Record<string, number> = Object.create(null);
  const canonicalTokens: Record<string, string> = Object.create(null);
  const entries: [string, string][] = [];

  for (const param of sortedParams) {
    let value: number;
    let numericKind: 'int' | 'float';
    if (Object.hasOwn(suppliedInputs, param.name)) {
      value = suppliedInputs[param.name];
      const rawToken =
        suppliedTokens !== undefined &&
        Object.hasOwn(suppliedTokens, param.name)
          ? suppliedTokens[param.name]
          : undefined;
      numericKind =
        rawToken !== undefined
          ? floatTokenPattern.test(rawToken)
            ? 'float'
            : 'int'
          : param.numericType === 'int'
            ? 'int'
            : 'float';
    } else {
      if (param.default === undefined) {
        throw new HttpError(400, `Missing input ${param.name}`);
      }
      value = param.default;
      numericKind =
        param.defaultNumericKind ??
        (param.numericType === 'int' ? 'int' : 'float');
    }
    const token = canonicalizeNumericToken(value, numericKind);
    inputs[param.name] = value;
    canonicalTokens[param.name] = token;
    entries.push([param.name, token]);
  }

  return {
    inputs,
    canonicalTokens,
    signature: JSON.stringify(entries),
  };
}

export function buildCanonicalExecutionKey(
  options: CanonicalExecutionKeyOptions,
): string {
  return JSON.stringify([
    CSO_EXECUTION_CACHE_VERSION,
    options.scopeId,
    options.sourceClosureHash,
    options.runtimeVersion ?? '',
    options.referenceHash ?? '',
    options.canonicalInputSignature,
  ]);
}

export function deterministicRunId(options: DeterministicRunIdOptions): string {
  const payload =
    options.referenceHash === undefined
      ? [
          options.scopeId,
          options.sourceClosureHash,
          options.runtimeVersion ?? '',
          options.canonicalInputSignature,
        ]
      : [
          options.scopeId,
          options.sourceClosureHash,
          options.runtimeVersion ?? '',
          options.canonicalInputSignature,
          options.referenceHash,
        ];
  const bytes = createHash('sha256')
    .update(`cso-run:v1:${JSON.stringify(payload)}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function parseDevQueryInputs(
  searchParams: URLSearchParams,
  definition: Pick<CalculationDefinition, 'inputs'>,
  options?: ParseDevQueryInputsOptions,
): ParsedDevInputs {
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const ignore = options?.ignoreParams;
  const seen = new Set<string>();
  const inputs: Record<string, number> = Object.create(null);
  const inputTokens: Record<string, string> = Object.create(null);

  for (const [name, rawValue] of searchParams.entries()) {
    if (ignore?.has(name)) continue;
    if (seen.has(name)) {
      throw new HttpError(400, `Duplicate input ${name}`);
    }
    seen.add(name);
    const input = parameters.get(name);
    if (!input) {
      throw new HttpError(400, `Unknown input ${name}`);
    }
    const trimmed = rawValue.trim();
    let parsed: { readonly value: number; readonly token: string };
    try {
      parsed = parseNumericToken(trimmed, {
        numericType: input.numericType,
        name,
      });
    } catch (error) {
      if (error instanceof NumericTokenError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
    if (input.choices && !matchesInputChoice(parsed.value, input.choices)) {
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(input.choices)}`,
      );
    }
    if (input.bounds && !matchesInputBounds(parsed.value, input.bounds)) {
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
      );
    }
    inputs[name] = parsed.value;
    inputTokens[name] = parsed.token;
  }

  for (const input of definition.inputs) {
    if (!seen.has(input.name) && input.default === undefined) {
      throw new HttpError(400, `Missing input ${input.name}`);
    }
  }

  return { inputs, inputTokens };
}

interface CacheBucket {
  readonly entry: CachedVerifiedRow;
  readonly expiresAt: number;
}

const DEFAULT_MAX_ROW_CACHE_ENTRIES = 2048;
const DEFAULT_ROW_CACHE_TTL_MS = 15 * 60_000;

export function createVerifiedRowCache(
  options?: VerifiedRowCacheOptions,
): VerifiedRowCache {
  const maxEntries = Math.max(
    1,
    options?.maxEntries ?? DEFAULT_MAX_ROW_CACHE_ENTRIES,
  );
  const ttlMs = Math.max(1, options?.ttlMs ?? DEFAULT_ROW_CACHE_TTL_MS);
  const store = new Map<string, CacheBucket>();

  function pruneExpired(now: number): void {
    for (const [key, bucket] of store) {
      if (bucket.expiresAt <= now) {
        store.delete(key);
      }
    }
  }

  return {
    get(key: string): CachedVerifiedRow | undefined {
      const bucket = store.get(key);
      if (!bucket) return undefined;
      if (bucket.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
      }
      // Refresh LRU recency.
      store.delete(key);
      store.set(key, bucket);
      return bucket.entry;
    },
    set(key: string, entry: CachedVerifiedRow): void {
      const now = Date.now();
      pruneExpired(now);
      if (store.has(key)) {
        store.delete(key);
      } else {
        while (store.size >= maxEntries) {
          const oldest = store.keys().next().value;
          if (oldest === undefined) break;
          store.delete(oldest);
        }
      }
      store.set(key, {
        entry,
        expiresAt: now + ttlMs,
      });
    },
    clear(): void {
      store.clear();
    },
    get size(): number {
      pruneExpired(Date.now());
      return store.size;
    },
  };
}
