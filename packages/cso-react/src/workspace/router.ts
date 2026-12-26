'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readReportIdFromHash, reportHashHref } from './navigation.ts';

export interface WorkspaceReportLocation {
  readonly kind: 'report';
  readonly reportId?: string;
  readonly inputs?: Readonly<Record<string, string>>;
  readonly anchor?: string;
}

export interface WorkspaceSurfaceLocation {
  readonly kind: 'surface';
  readonly surfaceId: string;
  readonly path?: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly anchor?: string;
}

export type WorkspaceLocation =
  WorkspaceReportLocation | WorkspaceSurfaceLocation;

export interface WorkspaceNavigateOptions {
  readonly replace?: boolean;
}

export interface WorkspaceRouter {
  readonly location: WorkspaceLocation;
  readonly navigate: (
    next: WorkspaceLocation,
    options?: WorkspaceNavigateOptions,
  ) => void;
  readonly buildHref: (target: WorkspaceLocation) => string;
}

export interface WorkspaceUrlParts {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

export interface PathWorkspaceRouterCodec {
  readonly parse: (url: WorkspaceUrlParts) => WorkspaceLocation;
  readonly format: (location: WorkspaceLocation) => string;
  readonly upgradeLegacy?: (url: WorkspaceUrlParts) => string | undefined;
}

export interface PathWorkspaceRouterOptions {
  /** Optional initial URL used during SSR when `window` is unavailable. */
  readonly initialUrl?: string | WorkspaceUrlParts;
}

export interface HashWorkspaceRouterOptions {
  /** Optional default report ID used when the URL hash and query omit one. */
  readonly defaultReportId?: string;
  /** Optional initial URL used during SSR when `window` is unavailable. */
  readonly initialUrl?: string | WorkspaceUrlParts;
  /** Internal toggle to disable window history listeners when another router owns navigation. */
  readonly enabled?: boolean;
}

const UNSAFE_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isPlainLeftClick(event: {
  readonly defaultPrevented: boolean;
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function readWindowUrlParts(): WorkspaceUrlParts {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', hash: '' };
  }
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  };
}

function resolveInitialUrlParts(
  initialUrl?: string | WorkspaceUrlParts,
): WorkspaceUrlParts {
  if (initialUrl === undefined) {
    return readWindowUrlParts();
  }
  if (typeof initialUrl === 'string') {
    const parsed = new URL(initialUrl, 'http://localhost');
    return {
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash,
    };
  }
  return initialUrl;
}

function serializeQueryEntries(
  params: Readonly<Record<string, string>> | undefined,
): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  const keys = Object.keys(params)
    .filter((key) => !UNSAFE_QUERY_KEYS.has(key))
    .sort();
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string') {
      searchParams.set(key, value);
    }
  }
  return searchParams.toString();
}

function parseQueryRecord(
  search: string,
  excludeKeys?: ReadonlySet<string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  const trimmed = search.replace(/^\?/, '').trim();
  if (!trimmed) return result;
  for (const [key, value] of new URLSearchParams(trimmed).entries()) {
    if (UNSAFE_QUERY_KEYS.has(key) || excludeKeys?.has(key)) continue;
    result[key] = value;
  }
  return result;
}

const HASH_REPORT_EXCLUDE_KEYS = new Set(['report']);

export function parseHashWorkspaceLocation(
  url: WorkspaceUrlParts,
  defaultReportId?: string,
): WorkspaceLocation {
  const withoutHash = url.hash.replace(/^#/, '');
  const hashQueryIndex = withoutHash.indexOf('?');
  const rawHashBody =
    hashQueryIndex === -1 ? withoutHash : withoutHash.slice(0, hashQueryIndex);
  const rawHashQuery =
    hashQueryIndex === -1 ? '' : withoutHash.slice(hashQueryIndex + 1);

  if (rawHashBody.startsWith('surface/')) {
    const rawSurface = rawHashBody.slice('surface/'.length);
    let surfaceId = rawSurface;
    try {
      surfaceId = decodeURIComponent(rawSurface);
    } catch {
      // Keep raw segment if percent-encoding is malformed.
    }
    const query = {
      ...parseQueryRecord(url.search),
      ...parseQueryRecord(rawHashQuery),
    };
    return {
      kind: 'surface',
      surfaceId,
      ...(Object.keys(query).length > 0 ? { query } : {}),
    };
  }

  const hashReportId = readReportIdFromHash(url.hash);
  const searchParams = new URLSearchParams(url.search.replace(/^\?/, ''));
  const queryReportId = searchParams.get('report')?.trim() || undefined;
  const reportId = hashReportId ?? queryReportId ?? defaultReportId;

  const inputs = {
    ...parseQueryRecord(url.search, HASH_REPORT_EXCLUDE_KEYS),
    ...parseQueryRecord(rawHashQuery, HASH_REPORT_EXCLUDE_KEYS),
  };

  return {
    kind: 'report',
    ...(reportId !== undefined ? { reportId } : {}),
    ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
  };
}

export function formatHashWorkspaceLocation(target: WorkspaceLocation): string {
  if (target.kind === 'surface') {
    const query = serializeQueryEntries(target.query);
    const base = target.path
      ? target.path
      : `#surface/${encodeURIComponent(target.surfaceId)}`;
    return query ? `${base}?${query}` : base;
  }

  const query = serializeQueryEntries(target.inputs);
  if (target.reportId) {
    const base = reportHashHref(target.reportId);
    return query ? `${base}?${query}` : base;
  }
  return query ? `?${query}` : '#';
}

function normalizeHistoryTarget(href: string): string {
  if (typeof window === 'undefined') return href;
  if (href.startsWith('#')) {
    return `${window.location.pathname}${href}`;
  }
  const resolved = new URL(href, window.location.origin);
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

function currentRelativeUrl(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function commitBrowserHistory(
  href: string,
  options?: WorkspaceNavigateOptions,
): void {
  if (typeof window === 'undefined') return;
  const nextRelative = normalizeHistoryTarget(href);
  if (nextRelative === currentRelativeUrl()) return;
  if (options?.replace) {
    window.history.replaceState(null, '', nextRelative);
  } else {
    window.history.pushState(null, '', nextRelative);
  }
}

export function useHashWorkspaceRouter(
  options?: HashWorkspaceRouterOptions,
): WorkspaceRouter {
  const enabled = options?.enabled !== false;
  const defaultReportId = options?.defaultReportId;
  const defaultReportIdRef = useRef(defaultReportId);
  defaultReportIdRef.current = defaultReportId;

  const [location, setLocation] = useState<WorkspaceLocation>(() =>
    parseHashWorkspaceLocation(
      resolveInitialUrlParts(options?.initialUrl),
      defaultReportId,
    ),
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const syncFromWindow = () => {
      setLocation(
        parseHashWorkspaceLocation(
          readWindowUrlParts(),
          defaultReportIdRef.current,
        ),
      );
    };
    window.addEventListener('hashchange', syncFromWindow);
    window.addEventListener('popstate', syncFromWindow);
    return () => {
      window.removeEventListener('hashchange', syncFromWindow);
      window.removeEventListener('popstate', syncFromWindow);
    };
  }, [enabled]);

  const navigate = useCallback(
    (next: WorkspaceLocation, navOptions?: WorkspaceNavigateOptions) => {
      const normalized: WorkspaceLocation =
        next.kind === 'report'
          ? {
              kind: 'report',
              ...(next.reportId !== undefined
                ? { reportId: next.reportId }
                : {}),
              ...(next.inputs && Object.keys(next.inputs).length > 0
                ? { inputs: { ...next.inputs } }
                : {}),
            }
          : next;
      setLocation(normalized);
      if (enabled) {
        commitBrowserHistory(
          formatHashWorkspaceLocation(normalized),
          navOptions,
        );
      }
    },
    [enabled],
  );

  const buildHref = useCallback(
    (target: WorkspaceLocation) => formatHashWorkspaceLocation(target),
    [],
  );

  return useMemo<WorkspaceRouter>(
    () => ({ location, navigate, buildHref }),
    [location, navigate, buildHref],
  );
}

export function usePathWorkspaceRouter(
  codec: PathWorkspaceRouterCodec,
  options?: PathWorkspaceRouterOptions,
): WorkspaceRouter {
  const codecRef = useRef(codec);
  codecRef.current = codec;

  const pendingUpgradeRef = useRef<string | undefined>(undefined);
  const [location, setLocation] = useState<WorkspaceLocation>(() => {
    const initialParts = resolveInitialUrlParts(options?.initialUrl);
    const upgraded = codec.upgradeLegacy?.(initialParts);
    if (upgraded) {
      pendingUpgradeRef.current = upgraded;
      return codec.parse(resolveInitialUrlParts(upgraded));
    }
    return codec.parse(initialParts);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pendingUpgradeRef.current !== undefined) {
      const target = pendingUpgradeRef.current;
      pendingUpgradeRef.current = undefined;
      commitBrowserHistory(target, { replace: true });
    }
    const syncFromWindow = () => {
      const parts = readWindowUrlParts();
      const upgraded = codecRef.current.upgradeLegacy?.(parts);
      if (upgraded) {
        commitBrowserHistory(upgraded, { replace: true });
        setLocation(codecRef.current.parse(resolveInitialUrlParts(upgraded)));
        return;
      }
      setLocation(codecRef.current.parse(parts));
    };
    window.addEventListener('popstate', syncFromWindow);
    window.addEventListener('hashchange', syncFromWindow);
    return () => {
      window.removeEventListener('popstate', syncFromWindow);
      window.removeEventListener('hashchange', syncFromWindow);
    };
  }, []);

  const navigate = useCallback(
    (next: WorkspaceLocation, navOptions?: WorkspaceNavigateOptions) => {
      const href = codecRef.current.format(next);
      commitBrowserHistory(href, navOptions);
      setLocation(next);
    },
    [],
  );

  const buildHref = useCallback(
    (target: WorkspaceLocation) => codecRef.current.format(target),
    [],
  );

  return useMemo<WorkspaceRouter>(
    () => ({ location, navigate, buildHref }),
    [location, navigate, buildHref],
  );
}
