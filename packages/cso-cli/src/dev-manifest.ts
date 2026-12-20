import {
  type FSWatcher,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  watch,
} from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { HttpError } from './dev-errors.ts';
import {
  assertJsonContentType,
  assertSameOriginRequest,
  parseDevInputRequest,
  readBody,
  send,
  sendHttpError,
} from './dev-http.ts';
import {
  createDevRuntime,
  type DevLimits,
  type DevRuntime,
  type DevTarget,
  type PdfRenderLock,
} from './dev-runtime.ts';
import { jsonBytes } from './evidence.ts';
import {
  assertContainedPath,
  type LoadedReportManifest,
  loadReportManifest,
  type ResolvedManifestReport,
} from './manifest.ts';
import { runPythonProcess } from './python-process.ts';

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

function isWithinDirectory(directory: string, candidate: string): boolean {
  return candidate === directory || candidate.startsWith(`${directory}${sep}`);
}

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

function syncBindingsForRoot(projectRoot: string): void {
  const result = runPythonProcess({
    command: 'bindings',
    args: [projectRoot],
    maxBuffer: 64 * 1024 * 1024,
  });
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

function withReportLinks(
  reportId: string,
  summary: ReturnType<DevRuntime['summary']>,
) {
  const base = `/api/reports/${reportId}/runs/${summary.id}`;
  return {
    ...summary,
    html: `${base}/report.html`,
    pdf: `${base}/report.pdf`,
    evidence: `${base}/evidence.json`,
  };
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
  const rootPrefix = staticRoot.endsWith(sep)
    ? staticRoot
    : `${staticRoot}${sep}`;

  const ensureContained = (realTarget: string): string => {
    if (realTarget !== staticRoot && !realTarget.startsWith(rootPrefix)) {
      throw new HttpError(403, 'Forbidden');
    }
    try {
      assertContainedPath(staticRoot, realTarget, 'Static file');
    } catch {
      throw new HttpError(403, 'Forbidden');
    }
    return realTarget;
  };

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
    return ensureContained(realTarget);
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
    syncBindingsForRoot(projectRoot);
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
  const closingRuntimes = new Set<Promise<void>>();
  const sseClients = new Set<ServerResponse>();
  const watchers: FSWatcher[] = [];

  let origin = '';
  let stopping = false;
  let pdfBusy = false;
  let lastAccessClock = 0;
  let watchersHealthy = false;
  let watchedRecursiveRoots: string[] = [];

  function canCacheReportDefinition(report: ResolvedManifestReport): boolean {
    if (!watchersHealthy) return false;
    const sourceDir = dirname(report.sourcePath);
    const sourceCovered = watchedRecursiveRoots.some((root) =>
      isWithinDirectory(root, sourceDir),
    );
    if (!sourceCovered) return false;
    if (report.projectRoot !== undefined) {
      return watchedRecursiveRoots.some((root) =>
        isWithinDirectory(root, report.projectRoot as string),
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
        ([id, cached]) => id !== keepId && !cached.runtime.isRenderingPdf(),
      )
      .sort((a, b) => a[1].lastAccess - b[1].lastAccess);
    for (const [id, cached] of candidates) {
      if (runtimes.size <= maxCount && totalRetainedBytes() <= maxBytes) break;
      runtimes.delete(id);
      trackClose(cached.runtime.close());
    }
  }

  function getOrCreateRuntime(report: ResolvedManifestReport): DevRuntime {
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
    watchTimer = setTimeout(flushWatchEvents, WATCH_DEBOUNCE_MS);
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
      recursiveRoots.some((root) => isWithinDirectory(root, directory));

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

  function flushWatchEvents(): void {
    watchTimer = undefined;
    if (stopping) return;
    const manifestChanged = pendingManifest;
    const unknown = pendingUnknown;
    const changed = [...pendingChangedPaths];
    pendingManifest = false;
    pendingUnknown = false;
    pendingChangedPaths.clear();

    if (!manifestChanged && !unknown && changed.length === 0) return;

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
            trackClose(cached.runtime.close());
          }
        }
        for (const root of manifest.projectRoots) {
          if (!previousProjectRoots.has(root)) {
            syncBindingsForRoot(root);
          }
        }
        attachWatchers();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        process.stderr.write(
          `Warning: failed to reload manifest ${options.manifestPath}: ${detail}\n`,
        );
      }
    }

    const csoChanged = changed.filter((item) => item.endsWith('.cso.py'));
    if (unknown || csoChanged.length > 0) {
      for (const root of manifest.projectRoots) {
        if (
          unknown ||
          csoChanged.some((item) => isWithinDirectory(root, item))
        ) {
          syncBindingsForRoot(root);
        }
      }
    }

    if (unknown) {
      for (const [id, cached] of [...runtimes.entries()]) {
        runtimes.delete(id);
        trackClose(cached.runtime.close());
      }
    } else if (changed.length > 0) {
      for (const [id, cached] of [...runtimes.entries()]) {
        const sourceDir = dirname(cached.target.sourcePath);
        const affected = changed.some(
          (item) =>
            item === cached.target.sourcePath ||
            item === cached.target.referencePath ||
            isWithinDirectory(sourceDir, item) ||
            (cached.target.projectRoot !== undefined &&
              isWithinDirectory(cached.target.projectRoot, item)),
        );
        if (affected) {
          runtimes.delete(id);
          trackClose(cached.runtime.close());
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

  const sseKeepalive = setInterval(() => {
    for (const client of sseClients) {
      if (client.destroyed || client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      client.write(': keepalive\n\n');
    }
  }, SSE_KEEPALIVE_MS);
  sseKeepalive.unref();

  const server = createServer(async (request, response) => {
    try {
      const url = assertSameOriginRequest(request, origin, stopping);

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
        const subpath = reportMatch[2];
        if (request.method === 'GET' && subpath === 'definition') {
          const runtime = getOrCreateRuntime(report);
          return send(
            response,
            200,
            jsonBytes(runtime.definition()),
            'application/json',
          );
        }
        if (
          request.method === 'POST' &&
          (subpath === 'calculate' || subpath === 'runs')
        ) {
          assertJsonContentType(request);
          const body = await readBody(request);
          const runtime = getOrCreateRuntime(report);
          const definition = runtime.definition();
          const invocation = {
            definition,
            ...parseDevInputRequest(body, definition),
          };
          if (subpath === 'calculate') {
            return send(
              response,
              200,
              jsonBytes(runtime.calculate(invocation)),
              'application/json',
            );
          }
          const summary = runtime.createRun(invocation);
          evictRuntimes(maximumRuntimes, maximumBytes, report.entry.id);
          return send(
            response,
            201,
            jsonBytes(withReportLinks(report.entry.id, summary)),
            'application/json',
          );
        }
        const runMatch =
          subpath !== undefined
            ? /^runs\/([\da-f-]{36})(?:\/(report\.html|report\.pdf|evidence\.json))?$/.exec(
                subpath,
              )
            : null;
        if (request.method === 'GET' && runMatch) {
          const cached = runtimes.get(report.entry.id);
          if (!cached) {
            throw new HttpError(
              404,
              'Run expired or does not exist; calculate again',
            );
          }
          cached.lastAccess = nextAccess();
          const runId = runMatch[1];
          const artifact = runMatch[2];
          if (artifact === 'report.html') {
            return send(
              response,
              200,
              cached.runtime.html(runId),
              'text/html; charset=utf-8',
            );
          }
          if (artifact === 'report.pdf') {
            const pdf = await cached.runtime.pdf(runId);
            evictRuntimes(maximumRuntimes, maximumBytes, report.entry.id);
            response.setHeader(
              'Content-Disposition',
              'attachment; filename="calculation.pdf"',
            );
            response.setHeader('X-CSO-PDF-SHA256', pdf.sha256);
            return send(response, 200, pdf.bytes, 'application/pdf');
          }
          if (artifact === 'evidence.json') {
            response.setHeader(
              'Content-Disposition',
              'attachment; filename="calculation-evidence.json"',
            );
            return send(
              response,
              200,
              cached.runtime.evidence(runId),
              'application/json',
            );
          }
          return send(
            response,
            200,
            jsonBytes(
              withReportLinks(report.entry.id, cached.runtime.summary(runId)),
            ),
            'application/json',
          );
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
    } catch (error) {
      sendHttpError(response, error);
    }
  });

  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 64;
  server.keepAliveTimeout = 5_000;

  try {
    await new Promise<void>((success, failure) => {
      server.once('error', failure);
      server.listen(options.port, '127.0.0.1', () => {
        server.off('error', failure);
        success();
      });
    });
  } catch (error) {
    clearInterval(sseKeepalive);
    closeWatchers();
    throw error;
  }

  const address = server.address();
  if (!address || typeof address === 'string') {
    clearInterval(sseKeepalive);
    server.close();
    throw new Error('Missing localhost address');
  }
  origin = `http://127.0.0.1:${address.port}`;

  attachWatchers();

  return {
    origin,
    close: async () => {
      stopping = true;
      clearInterval(sseKeepalive);
      if (watchTimer !== undefined) {
        clearTimeout(watchTimer);
        watchTimer = undefined;
      }
      closeWatchers();
      for (const client of sseClients) {
        client.end();
      }
      sseClients.clear();
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      const activeCloses = [...runtimes.values()].map((entry) =>
        entry.runtime.close(),
      );
      runtimes.clear();
      await Promise.allSettled([closed, ...closingRuntimes, ...activeCloses]);
    },
  };
}
