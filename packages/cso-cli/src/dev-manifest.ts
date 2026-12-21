import {
  type FSWatcher,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  watch,
} from 'node:fs';
import type { ServerResponse } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { HttpError } from './dev-errors.ts';
import { send, startLocalDevHttpServer } from './dev-http.ts';
import {
  createDevRuntime,
  type DevLimits,
  type DevRuntime,
  type DevTarget,
  type PdfRenderLock,
} from './dev-runtime.ts';
import {
  buildApiDirectory,
  buildTargetLinks,
  handleDevTargetRoute,
  reportTargetBasePath,
} from './dev-target-routes.ts';
import { jsonBytes } from './evidence.ts';
import {
  type LoadedReportManifest,
  loadReportManifest,
  type ResolvedManifestReport,
} from './manifest.ts';
import { isPathContained } from './path-containment.ts';
import { runPythonProcessAsync } from './python-process.ts';

export {
  type LoadedReportManifest,
  loadReportManifest,
  type ResolvedManifestReport,
} from './manifest.ts';

export interface ManifestDevOptions {
  readonly manifestPath: string;
  readonly port: number;
  readonly executionTimeoutMs?: number;
  readonly watch?: boolean;
  readonly staticDir?: string;
}

export type ManifestDevLimits = Partial<DevLimits> & {
  readonly maximumRuntimes?: number;
};

interface CachedRuntime {
  readonly runtime: DevRuntime;
  lastAccess: number;
  readonly target: DevTarget;
}

const DEFAULT_MAX_RUNTIMES = 24;
const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;
const DEFAULT_MAX_RUNS_PER_REPORT = 10;
const DEFAULT_MAX_AGE_MS = 30 * 60_000;
const PER_REPORT_BYTE_CAP = 128 * 1024 * 1024;
const MAX_SSE_CLIENTS = 32;
const SSE_KEEPALIVE_MS = 25_000;
const WATCH_DEBOUNCE_MS = 200;

const IGNORED_PATH_SEGMENTS = new Set([
  '_cso_bindings',
  '__pycache__',
  '.venv',
  'node_modules',
  'dist',
  '.git',
]);

const WATCHED_ASSET_EXTENSIONS = new Set([
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const STATIC_CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function isIgnoredRelativePath(relativePath: string): boolean {
  const parts = relativePath.replaceAll('\\', '/').split('/');
  for (const part of parts) {
    if (IGNORED_PATH_SEGMENTS.has(part)) return true;
    if (part.endsWith('.pyc') || part.endsWith('.pyo') || part.endsWith('.tmp'))
      return true;
  }
  return false;
}

function readDirectoryEntries(directory: string) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

function collectWatchableSubdirectories(rootDir: string): string[] {
  const directories: string[] = [rootDir];
  const stack: string[] = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of readDirectoryEntries(current)) {
      if (
        !entry.isDirectory() ||
        entry.isSymbolicLink() ||
        IGNORED_PATH_SEGMENTS.has(entry.name)
      ) {
        continue;
      }
      const child = join(current, entry.name);
      directories.push(child);
      stack.push(child);
    }
  }
  return directories;
}

async function syncBindingsForRoot(
  projectRoot: string,
  signal?: AbortSignal,
): Promise<void> {
  const result = await runPythonProcessAsync({
    command: 'bindings',
    args: [projectRoot],
    maxBuffer: 64 * 1024 * 1024,
    killSignal: 'SIGKILL',
    signal,
  });
  if (signal?.aborted) return;
  if (result.error || result.signal || result.status !== 0) {
    const detail =
      result.error?.message ??
      (result.signal
        ? `Python terminated by ${result.signal}`
        : (
            result.stderr.toString('utf8') || result.stdout.toString('utf8')
          ).trim());
    process.stderr.write(
      `Warning: failed to refresh _cso_bindings in ${projectRoot}: ${detail || `exit ${result.status}`}\n`,
    );
  }
}

function resolveStaticRoot(staticDir: string): string {
  const resolved = realpathSync(resolve(staticDir));
  if (!statSync(resolved).isDirectory()) {
    throw new Error(`Static directory is not a directory: ${staticDir}`);
  }
  return resolved;
}

function serveStaticFile(
  staticRoot: string,
  pathname: string,
  response: ServerResponse,
): void {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Invalid path encoding');
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    throw new HttpError(403, 'Forbidden');
  }
  const rawSegments = decoded.split('/');
  if (rawSegments.includes('..')) {
    throw new HttpError(403, 'Forbidden');
  }
  const segments = rawSegments.filter(
    (segment) => segment.length > 0 && segment !== '.',
  );

  const stepInto = (dir: string, segment: string): string | undefined => {
    const entries = readdirSync(dir);
    const matched = entries.find((entry) => entry === segment);
    if (matched === undefined) return undefined;
    let realTarget: string;
    try {
      realTarget = realpathSync(join(dir, matched));
    } catch {
      return undefined;
    }
    if (!isPathContained(staticRoot, realTarget)) {
      throw new HttpError(403, 'Forbidden');
    }
    return realTarget;
  };

  const resolveContainedStaticFile = (
    pathSegments: readonly string[],
  ): string | undefined => {
    let current = staticRoot;
    for (const segment of pathSegments) {
      if (!statSync(current).isDirectory()) return undefined;
      const next = stepInto(current, segment);
      if (next === undefined) return undefined;
      current = next;
    }
    const stats = statSync(current);
    if (stats.isFile()) return current;
    if (stats.isDirectory()) {
      const nestedIndex = stepInto(current, 'index.html');
      if (nestedIndex === undefined) return undefined;
      return statSync(nestedIndex).isFile() ? nestedIndex : undefined;
    }
    return undefined;
  };

  let resolvedFile = resolveContainedStaticFile(segments);
  if (!resolvedFile) {
    resolvedFile = resolveContainedStaticFile(['index.html']);
  }
  if (!resolvedFile) {
    throw new HttpError(404, 'Not found');
  }
  const contentType =
    STATIC_CONTENT_TYPES[extname(resolvedFile).toLowerCase()] ??
    'application/octet-stream';
  send(response, 200, readFileSync(resolvedFile), contentType);
}

export async function startManifestDevServer(
  options: ManifestDevOptions,
  limits?: ManifestDevLimits,
) {
  let manifest: LoadedReportManifest = loadReportManifest(options.manifestPath);
  const staticRoot =
    options.staticDir !== undefined
      ? resolveStaticRoot(options.staticDir)
      : undefined;

  // Refresh _cso_bindings for each unique declared projectRoot at startup.
  for (const projectRoot of manifest.projectRoots) {
    await syncBindingsForRoot(projectRoot);
  }

  const maximumRuntimes = Math.max(
    1,
    limits?.maximumRuntimes ?? DEFAULT_MAX_RUNTIMES,
  );
  const maximumBytes = limits?.maximumBytes ?? DEFAULT_MAX_BYTES;
  const perReportLimits: DevLimits = {
    maximumRuns: limits?.maximumRuns ?? DEFAULT_MAX_RUNS_PER_REPORT,
    maximumBytes: Math.min(PER_REPORT_BYTE_CAP, maximumBytes),
    maximumAgeMs: limits?.maximumAgeMs ?? DEFAULT_MAX_AGE_MS,
  };

  const runtimes = new Map<string, CachedRuntime>();
  const retiredRuntimes = new Set<DevRuntime>();
  const closingRuntimes = new Set<Promise<void>>();
  const sseClients = new Set<ServerResponse>();
  const watchers: FSWatcher[] = [];
  const shutdown = new AbortController();

  let stopping = false;
  let pdfBusy = false;
  let lastAccessClock = 0;
  let watchersHealthy = false;
  let watchedRecursiveRoots: string[] = [];

  function canCacheReportDefinition(report: ResolvedManifestReport): boolean {
    if (!watchersHealthy) return false;
    const sourceDir = dirname(report.sourcePath);
    const sourceCovered = watchedRecursiveRoots.some((root) =>
      isPathContained(root, sourceDir),
    );
    if (!sourceCovered) return false;
    if (report.projectRoot !== undefined) {
      return watchedRecursiveRoots.some((root) =>
        isPathContained(root, report.projectRoot as string),
      );
    }
    return true;
  }

  function invalidateCachedDefinitions(): void {
    for (const cached of runtimes.values()) {
      cached.runtime.invalidateDefinition();
    }
  }

  const pdfLock: PdfRenderLock = {
    tryAcquire() {
      if (pdfBusy) return false;
      pdfBusy = true;
      return true;
    },
    release() {
      pdfBusy = false;
    },
  };

  function nextAccess(): number {
    const now = Date.now();
    lastAccessClock = now > lastAccessClock ? now : lastAccessClock + 1;
    return lastAccessClock;
  }

  function trackClose(promise: Promise<void>): void {
    const settled = promise.then(
      () => {
        closingRuntimes.delete(settled);
      },
      () => {
        closingRuntimes.delete(settled);
      },
    );
    closingRuntimes.add(settled);
  }

  function retireRuntime(runtime: DevRuntime): void {
    retiredRuntimes.add(runtime);
    trackClose(
      runtime.retire().finally(() => {
        retiredRuntimes.delete(runtime);
      }),
    );
  }

  function totalRetainedBytes(): number {
    let total = 0;
    for (const cached of runtimes.values()) {
      total += cached.runtime.retainedBytes();
    }
    return total;
  }

  function evictRuntimes(
    maxCount: number,
    maxBytes: number,
    keepId?: string,
  ): void {
    if (runtimes.size <= maxCount && totalRetainedBytes() <= maxBytes) return;
    const candidates = [...runtimes.entries()]
      .filter(
        ([id, cached]) => id !== keepId && !cached.runtime.isBusy(),
      )
      .sort((a, b) => a[1].lastAccess - b[1].lastAccess);
    for (const [id, cached] of candidates) {
      if (runtimes.size <= maxCount && totalRetainedBytes() <= maxBytes) break;
      runtimes.delete(id);
      trackClose(cached.runtime.close());
    }
  }

  function getOrCreateRuntime(report: ResolvedManifestReport): DevRuntime {
    if (stopping) {
      throw new HttpError(503, 'Server is shutting down');
    }
    const id = report.entry.id;
    const existing = runtimes.get(id);
    if (existing) {
      existing.lastAccess = nextAccess();
      return existing.runtime;
    }
    evictRuntimes(maximumRuntimes - 1, maximumBytes);
    const target: DevTarget = {
      sourcePath: report.sourcePath,
      functionName: report.functionName,
      ...(report.projectRoot ? { projectRoot: report.projectRoot } : {}),
      ...(report.referencePath ? { referencePath: report.referencePath } : {}),
      ...(options.executionTimeoutMs !== undefined
        ? { executionTimeoutMs: options.executionTimeoutMs }
        : {}),
    };
    const runtime = createDevRuntime(target, perReportLimits, {
      skipInitialDescribe: true,
      cacheDefinition: () => canCacheReportDefinition(report),
      pdfLock,
    });
    runtimes.set(id, { runtime, lastAccess: nextAccess(), target });
    return runtime;
  }

  function broadcastReload(reason: 'source-changed' | 'manifest-changed') {
    const payload = `event: reload\ndata: ${JSON.stringify({
      reason,
      timestamp: Date.now(),
    })}\n\n`;
    for (const client of sseClients) {
      if (client.destroyed || client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      client.write(payload);
    }
  }

  let watchTimer: ReturnType<typeof setTimeout> | undefined;
  let flushingWatch = false;
  let activeWatchFlush: Promise<void> | undefined;
  let pendingManifest = false;
  let pendingUnknown = false;
  const pendingChangedPaths = new Set<string>();

  function isRelevantSourcePath(absPath: string): boolean {
    const lower = absPath.toLowerCase();
    if (lower.endsWith('.cso.py') || lower.endsWith('.py')) return true;
    if (WATCHED_ASSET_EXTENSIONS.has(extname(lower))) return true;
    for (const item of manifest.entries) {
      if (item.referencePath === absPath) return true;
    }
    return false;
  }

  function scheduleWatchFlush(): void {
    if (stopping) return;
    if (watchTimer !== undefined) clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
      watchTimer = undefined;
      if (!flushingWatch && !stopping) {
        const flush = flushWatchEvents();
        if (flushingWatch) {
          activeWatchFlush = flush;
        }
      }
    }, WATCH_DEBOUNCE_MS);
    watchTimer.unref();
  }

  function closeWatchers(): void {
    for (const watcher of watchers.splice(0)) {
      watcher.close();
    }
  }

  function attachWatchers(): void {
    closeWatchers();
    watchedRecursiveRoots = [];
    if (options.watch === false || stopping) {
      watchersHealthy = false;
      invalidateCachedDefinitions();
      return;
    }

    let healthy = true;
    const recursiveRoots: string[] = [];
    const nonRecursiveDirs = new Set<string>();

    const isCovered = (directory: string): boolean =>
      recursiveRoots.some((root) => isPathContained(root, directory));

    const watchDirectory = (directory: string, recursive: boolean): void => {
      const handleEvent = (
        _eventType: string,
        filename: string | Buffer | null,
      ) => {
        if (stopping) return;
        if (!filename) {
          if (directory === manifest.manifestRoot) pendingManifest = true;
          pendingUnknown = true;
          scheduleWatchFlush();
          return;
        }
        const relName =
          typeof filename === 'string' ? filename : filename.toString('utf8');
        if (isIgnoredRelativePath(relName)) return;
        const absPath = resolve(directory, relName);
        if (absPath === manifest.manifestPath) {
          pendingManifest = true;
          scheduleWatchFlush();
          return;
        }
        if (isRelevantSourcePath(absPath)) {
          pendingChangedPaths.add(absPath);
          scheduleWatchFlush();
        }
      };

      try {
        const watcher = watch(directory, { recursive }, handleEvent);
        watcher.on('error', (error) => {
          watchersHealthy = false;
          invalidateCachedDefinitions();
          process.stderr.write(
            `Warning: file watcher error on ${directory}: ${error.message}\n`,
          );
        });
        watchers.push(watcher);
        if (recursive) recursiveRoots.push(directory);
      } catch (error) {
        healthy = false;
        if (recursive) {
          for (const subDir of collectWatchableSubdirectories(directory)) {
            watchDirectory(subDir, false);
          }
          return;
        }
        const detail = error instanceof Error ? error.message : String(error);
        process.stderr.write(
          `Warning: could not watch ${directory}: ${detail}\n`,
        );
      }
    };

    const sortedProjectRoots = [...manifest.projectRoots].sort(
      (a, b) => a.length - b.length,
    );
    for (const root of sortedProjectRoots) {
      if (!isCovered(root)) watchDirectory(root, true);
    }

    for (const item of manifest.entries) {
      const sourceDir = dirname(item.sourcePath);
      if (!isCovered(sourceDir)) {
        if (sourceDir === manifest.manifestRoot) {
          nonRecursiveDirs.add(sourceDir);
        } else {
          watchDirectory(sourceDir, true);
        }
      }
      if (item.referencePath) {
        const refDir = dirname(item.referencePath);
        if (!isCovered(refDir)) nonRecursiveDirs.add(refDir);
      }
    }

    if (!isCovered(manifest.manifestRoot)) {
      nonRecursiveDirs.add(manifest.manifestRoot);
    }
    for (const directory of nonRecursiveDirs) {
      if (!isCovered(directory)) watchDirectory(directory, false);
    }
    watchedRecursiveRoots = recursiveRoots;
    watchersHealthy = healthy;
    if (!watchersHealthy) {
      invalidateCachedDefinitions();
    }
  }

  async function flushWatchEvents(): Promise<void> {
    if (stopping || flushingWatch) return;
    flushingWatch = true;
    try {
      while (
        !stopping &&
        (pendingManifest || pendingUnknown || pendingChangedPaths.size > 0)
      ) {
        if (watchTimer !== undefined) {
          clearTimeout(watchTimer);
          watchTimer = undefined;
        }
        const manifestChanged = pendingManifest;
        const unknown = pendingUnknown;
        const changed = [...pendingChangedPaths];
        pendingManifest = false;
        pendingUnknown = false;
        pendingChangedPaths.clear();

        let manifestReloaded = false;
        if (manifestChanged) {
          const previousProjectRoots = new Set(manifest.projectRoots);
          try {
            manifest = loadReportManifest(options.manifestPath);
            manifestReloaded = true;
            for (const [id, cached] of [...runtimes.entries()]) {
              const updated = manifest.byId.get(id);
              if (
                !updated ||
                updated.sourcePath !== cached.target.sourcePath ||
                updated.functionName !== cached.target.functionName ||
                updated.projectRoot !== cached.target.projectRoot ||
                updated.referencePath !== cached.target.referencePath
              ) {
                runtimes.delete(id);
                retireRuntime(cached.runtime);
              }
            }
            for (const root of manifest.projectRoots) {
              if (stopping) return;
              if (!previousProjectRoots.has(root)) {
                await syncBindingsForRoot(root, shutdown.signal);
              }
            }
            if (!stopping) attachWatchers();
          } catch (error) {
            const detail =
              error instanceof Error ? error.message : String(error);
            process.stderr.write(
              `Warning: failed to reload manifest ${options.manifestPath}: ${detail}\n`,
            );
          }
        }

        const csoChanged = changed.filter((item) => item.endsWith('.cso.py'));
        if (unknown || csoChanged.length > 0) {
          for (const root of manifest.projectRoots) {
            if (stopping) return;
            if (
              unknown ||
              csoChanged.some((item) => isPathContained(root, item))
            ) {
              await syncBindingsForRoot(root, shutdown.signal);
            }
          }
        }
        if (stopping) return;

        if (unknown) {
          for (const [id, cached] of [...runtimes.entries()]) {
            runtimes.delete(id);
            retireRuntime(cached.runtime);
          }
        } else if (changed.length > 0) {
          for (const [id, cached] of [...runtimes.entries()]) {
            const sourceDir = dirname(cached.target.sourcePath);
            const affected = changed.some(
              (item) =>
                item === cached.target.sourcePath ||
                item === cached.target.referencePath ||
                isPathContained(sourceDir, item) ||
                (cached.target.projectRoot !== undefined &&
                  isPathContained(cached.target.projectRoot, item)),
            );
            if (affected) {
              runtimes.delete(id);
              retireRuntime(cached.runtime);
            }
          }
        }

        if (manifestReloaded || unknown || changed.length > 0) {
          const reason =
            manifestReloaded && !unknown && changed.length === 0
              ? 'manifest-changed'
              : 'source-changed';
          broadcastReload(reason);
        }
      }
    } finally {
      flushingWatch = false;
      activeWatchFlush = undefined;
      if (
        !stopping &&
        watchTimer === undefined &&
        (pendingManifest || pendingUnknown || pendingChangedPaths.size > 0)
      ) {
        scheduleWatchFlush();
      }
    }
  }

  let sseKeepalive: ReturnType<typeof setInterval> | undefined;

  const server = await startLocalDevHttpServer({
    port: options.port,
    maxConnections: 64,
    onRequest: async (request, response, url) => {
      if (request.method === 'GET' && url.pathname === '/api') {
        return send(
          response,
          200,
          jsonBytes(buildApiDirectory('manifest')),
          'application/json',
        );
      }

      if (request.method === 'GET' && url.pathname === '/api/reports') {
        return send(
          response,
          200,
          jsonBytes(manifest.entries.map((item) => item.summary)),
          'application/json',
        );
      }

      if (request.method === 'GET' && url.pathname === '/api/events') {
        if (sseClients.size >= MAX_SSE_CLIENTS) {
          throw new HttpError(503, 'Too many event stream clients');
        }
        request.socket.setTimeout(0);
        request.socket.setNoDelay(true);
        request.socket.setKeepAlive(true);
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'X-Content-Type-Options': 'nosniff',
        });
        response.write(': connected\n\n');
        sseClients.add(response);
        const detach = () => {
          sseClients.delete(response);
        };
        request.once('close', detach);
        response.once('close', detach);
        response.once('error', detach);
        return;
      }

      const reportMatch = /^\/api\/reports\/([^/]+)(?:\/(.+))?$/.exec(
        url.pathname,
      );
      if (reportMatch) {
        let reportId: string;
        try {
          reportId = decodeURIComponent(reportMatch[1]);
        } catch {
          throw new HttpError(400, 'Invalid report ID encoding');
        }
        const report = manifest.byId.get(reportId);
        if (!report) {
          throw new HttpError(404, `Unknown report ${reportId}`);
        }
        const basePath = reportTargetBasePath(report.entry.id);
        const subpath = reportMatch[2];
        if (request.method === 'GET' && subpath === undefined) {
          return send(
            response,
            200,
            jsonBytes({
              ...report.summary,
              links: buildTargetLinks(basePath),
            }),
            'application/json',
          );
        }
        if (
          subpath !== undefined &&
          (await handleDevTargetRoute(request, response, subpath, {
            basePath,
            getRuntime: () => getOrCreateRuntime(report),
            lookupRuntime: () => {
              if (stopping) {
                throw new HttpError(503, 'Server is shutting down');
              }
              const cached = runtimes.get(report.entry.id);
              if (!cached) return undefined;
              cached.lastAccess = nextAccess();
              return cached.runtime;
            },
            afterMutate: () => {
              evictRuntimes(maximumRuntimes, maximumBytes, report.entry.id);
            },
          }))
        ) {
          return;
        }
      }

      if (
        staticRoot !== undefined &&
        request.method === 'GET' &&
        url.pathname !== '/api' &&
        !url.pathname.startsWith('/api/')
      ) {
        const rawPath = (request.url ?? '/').split('?', 1)[0] ?? '/';
        return serveStaticFile(staticRoot, rawPath, response);
      }

      throw new HttpError(404, 'Not found');
    },
    onBeforeClose: () => {
      stopping = true;
      shutdown.abort(new Error('Server is shutting down'));
      if (sseKeepalive !== undefined) {
        clearInterval(sseKeepalive);
        sseKeepalive = undefined;
      }
      if (watchTimer !== undefined) {
        clearTimeout(watchTimer);
        watchTimer = undefined;
      }
      closeWatchers();
      for (const client of sseClients) {
        client.end();
      }
      sseClients.clear();
    },
    onAfterClose: async () => {
      const activeCloses = [
        ...[...runtimes.values()].map((entry) => entry.runtime.close()),
        ...[...retiredRuntimes].map((runtime) => runtime.close()),
      ];
      runtimes.clear();
      retiredRuntimes.clear();
      await Promise.allSettled([
        ...(activeWatchFlush ? [activeWatchFlush] : []),
        ...closingRuntimes,
        ...activeCloses,
      ]);
    },
  });

  sseKeepalive = setInterval(() => {
    for (const client of sseClients) {
      if (client.destroyed || client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      client.write(': keepalive\n\n');
    }
  }, SSE_KEEPALIVE_MS);
  sseKeepalive.unref();

  attachWatchers();

  return server;
}
