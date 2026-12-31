import type { CalculationDefinition } from '@cs-object/core';
import { reportApiPath } from './api-snippets.ts';
import {
  canonicalDefaultInputToken,
  canonicalWorkspaceInputToken,
  readInputValue,
} from './inputs.ts';
import type {
  SheetInvocationEntry,
  SheetOutlineEntry,
} from './sheet-outline.ts';

export const DEFAULT_MAX_RESOLVE_URL_LENGTH = 2000;

export interface WorkspaceCachedRun {
  readonly id: string;
  readonly outputs: Readonly<Record<string, number>>;
  readonly checks: {
    readonly sourceToDocumentConsistency: { readonly status: string };
    readonly rendering: { readonly status: string };
  };
  readonly html: string;
  readonly pdf?: string;
  readonly evidence: string;
}

export interface WorkspaceCachedPreviewHtml {
  readonly html: string;
  readonly outline: readonly SheetOutlineEntry[];
  readonly invocations?: readonly SheetInvocationEntry[];
}

export interface BoundedLruCache<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  delete(key: string): void;
  deleteByPrefix(prefix: string): void;
  clear(): void;
  readonly size: number;
}

export function createBoundedLruCache<V>(
  maxEntries: number,
): BoundedLruCache<V> {
  const limit = Math.max(1, maxEntries);
  const store = new Map<string, V>();
  return {
    get(key: string): V | undefined {
      const existing = store.get(key);
      if (existing === undefined) return undefined;
      store.delete(key);
      store.set(key, existing);
      return existing;
    },
    set(key: string, value: V): void {
      if (store.has(key)) {
        store.delete(key);
      } else {
        while (store.size >= limit) {
          const oldest = store.keys().next().value;
          if (oldest === undefined) break;
          store.delete(oldest);
        }
      }
      store.set(key, value);
    },
    delete(key: string): void {
      store.delete(key);
    },
    deleteByPrefix(prefix: string): void {
      for (const key of store.keys()) {
        if (key.startsWith(prefix)) {
          store.delete(key);
        }
      }
    },
    clear(): void {
      store.clear();
    },
    get size(): number {
      return store.size;
    },
  };
}

export function buildWorkspaceDefinitionCacheKey(
  baseUrl: string,
  reportId: string,
): string {
  return `${baseUrl.replace(/\/+$/, '')}::def::${reportId}`;
}

export function buildWorkspaceRunCacheKey(
  baseUrl: string,
  reportId: string,
  definition: Pick<CalculationDefinition, 'sourceClosureHash' | 'inputs'>,
  values: Readonly<Record<string, string>>,
): string | undefined {
  const sortedInputs = [...definition.inputs].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
  const pairs: [string, string][] = [];
  for (const input of sortedInputs) {
    const raw = readInputValue(values, input.name);
    try {
      pairs.push([input.name, canonicalWorkspaceInputToken(raw, input)]);
    } catch {
      return undefined;
    }
  }
  return `${baseUrl.replace(/\/+$/, '')}::run::${JSON.stringify([
    reportId,
    definition.sourceClosureHash,
    pairs,
  ])}`;
}

export function areWorkspaceInputsAllDefault(
  definition: Pick<CalculationDefinition, 'inputs'>,
  values: Readonly<Record<string, string>>,
): boolean {
  for (const input of definition.inputs) {
    const defaultToken = canonicalDefaultInputToken(input);
    if (defaultToken === undefined) return false;
    const raw = readInputValue(values, input.name);
    try {
      if (canonicalWorkspaceInputToken(raw, input) !== defaultToken) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function buildWorkspaceResolveRunUrl(
  baseUrl: string,
  reportId: string,
  definition: Pick<CalculationDefinition, 'inputs'>,
  values: Readonly<Record<string, string>>,
  maxUrlLength = DEFAULT_MAX_RESOLVE_URL_LENGTH,
): string | undefined {
  const sortedInputs = [...definition.inputs].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
  const params = new URLSearchParams();
  for (const input of sortedInputs) {
    const raw = readInputValue(values, input.name);
    let token: string;
    try {
      token = canonicalWorkspaceInputToken(raw, input);
    } catch {
      return undefined;
    }
    const defaultToken = canonicalDefaultInputToken(input);
    if (defaultToken !== undefined && token === defaultToken) {
      continue;
    }
    params.set(input.name, token);
  }
  const path = reportApiPath(baseUrl, reportId, '/api/runs/resolve');
  const query = params.toString();
  const full = query ? `${path}?${query}` : path;
  if (full.length > maxUrlLength) return undefined;
  return full;
}

const definitionLru = createBoundedLruCache<CalculationDefinition>(256);
const runLru = createBoundedLruCache<WorkspaceCachedRun>(128);
const previewHtmlLru = createBoundedLruCache<WorkspaceCachedPreviewHtml>(128);

let globalCacheEpoch = 0;
let previewGlobalCacheEpoch = 0;
const baseCacheEpochs = new Map<string, number>();

export function getWorkspaceCacheEpoch(baseUrl?: string): number {
  if (baseUrl === undefined) {
    return globalCacheEpoch;
  }
  const normalized = baseUrl.replace(/\/+$/, '');
  return globalCacheEpoch + (baseCacheEpochs.get(normalized) ?? 0);
}

export function getWorkspacePreviewCacheEpoch(htmlUrl: string): number {
  let epoch = previewGlobalCacheEpoch;
  for (const [base, count] of baseCacheEpochs) {
    if (base && htmlUrl.startsWith(base)) {
      epoch += count;
    }
  }
  return epoch;
}

export function getCachedWorkspaceDefinition(
  baseUrl: string,
  reportId: string,
): CalculationDefinition | undefined {
  return definitionLru.get(buildWorkspaceDefinitionCacheKey(baseUrl, reportId));
}

export function setCachedWorkspaceDefinition(
  baseUrl: string,
  reportId: string,
  definition: CalculationDefinition,
): void {
  definitionLru.set(
    buildWorkspaceDefinitionCacheKey(baseUrl, reportId),
    definition,
  );
}

export function getCachedWorkspaceRun(
  cacheKey: string,
): WorkspaceCachedRun | undefined {
  return runLru.get(cacheKey);
}

export function setCachedWorkspaceRun(
  cacheKey: string,
  run: WorkspaceCachedRun,
): void {
  runLru.set(cacheKey, run);
}

export function getCachedWorkspacePreviewHtml(
  htmlUrl: string,
): WorkspaceCachedPreviewHtml | undefined {
  return previewHtmlLru.get(htmlUrl);
}

export function setCachedWorkspacePreviewHtml(
  htmlUrl: string,
  entry: WorkspaceCachedPreviewHtml,
): void {
  previewHtmlLru.set(htmlUrl, entry);
}

export function clearWorkspaceCaches(baseUrl?: string): void {
  if (baseUrl === undefined) {
    globalCacheEpoch += 1;
    previewGlobalCacheEpoch += 1;
    definitionLru.clear();
    runLru.clear();
    previewHtmlLru.clear();
    return;
  }
  const normalized = baseUrl.replace(/\/+$/, '');
  baseCacheEpochs.set(normalized, (baseCacheEpochs.get(normalized) ?? 0) + 1);
  definitionLru.deleteByPrefix(`${normalized}::def::`);
  runLru.deleteByPrefix(`${normalized}::run::`);
  if (normalized) {
    previewHtmlLru.deleteByPrefix(normalized);
  } else {
    previewGlobalCacheEpoch += 1;
    previewHtmlLru.clear();
  }
}
