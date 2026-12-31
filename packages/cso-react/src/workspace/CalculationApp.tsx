'use client';

import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  type CatalogReportSummary,
} from '@cs-object/core';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  API_SNIPPET_OPTIONS,
  type ApiSnippetMode,
  buildApiSnippet,
  buildCalculationRequestBody,
  reportApiPath,
  type ShellFragment,
} from './api-snippets.ts';
import {
  CalculationWorkspace,
  WorkspaceInputs,
  WorkspaceReportMenu,
} from './CalculationWorkspace.tsx';
import {
  applyNumericInputOverrides,
  applyQueryInputOverrides,
  canCalculateInputValues,
  defaultInputValues,
  diffInputValuesFromDefaults,
  mergeReloadedInputValues,
  type QueryInputOverrideIssue,
} from './inputs.ts';
import {
  formatGroupLabel,
  reportHashHref,
  resolveNavigationMode,
  type WorkspaceNavigationMode,
} from './navigation.ts';
import {
  ReportPreview,
  type ReportPreviewScrollTarget,
} from './ReportPreview.tsx';
import {
  useHashWorkspaceRouter,
  type WorkspaceLocation,
  type WorkspaceReportLocation,
  type WorkspaceRouter,
} from './router.ts';
import {
  areWorkspaceInputsAllDefault,
  buildWorkspaceResolveRunUrl,
  buildWorkspaceRunCacheKey,
  clearWorkspaceCaches,
  getCachedWorkspaceDefinition,
  getCachedWorkspaceRun,
  getWorkspaceCacheEpoch,
  setCachedWorkspaceDefinition,
  setCachedWorkspaceRun,
} from './run-cache.ts';
import { SheetOutlineMenu, SheetOutlineRail } from './SheetOutline.tsx';
import {
  KEY_RESULTS_OUTLINE_ID,
  type SheetInvocationEntry,
  type SheetOutlineEntry,
} from './sheet-outline.ts';
import { Button } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  MenuIcon,
  SearchIcon,
  SidebarIcon,
} from './ui/icons.tsx';
import { Input } from './ui/input.tsx';
import {
  type WorkspaceNavSection,
  WorkspaceSidebar,
  type WorkspaceSurfaceNavSection,
} from './WorkspaceNavigator.tsx';

export interface CalculationAppReportRequest {
  readonly reportId: string;
  readonly inputs?: Readonly<Record<string, number>>;
  readonly nonce: number;
}

export interface CalculationAppInputToolbarContext {
  readonly reportId: string;
  readonly report: CatalogReportSummary;
  readonly definition: CalculationDefinition;
  readonly values: Readonly<Record<string, string>>;
  readonly busy: boolean;
  /** Apply numeric overrides to matching inputs. Calculates immediately by default when valid. */
  readonly applyInputs: (
    overrides: Readonly<Record<string, number>>,
    options?: { readonly calculate?: boolean },
  ) => void;
}

export interface CalculationAppDefaultInputContext {
  readonly report: CatalogReportSummary;
  readonly definition: CalculationDefinition;
  readonly locationInputs?: Readonly<Record<string, string>>;
}

export interface CalculationAppCommittedInputsContext {
  readonly report: CatalogReportSummary;
  readonly definition: CalculationDefinition;
  /** Full committed input values for every declared input (schema defaults + contextual defaults + user edits). */
  readonly values: Readonly<Record<string, string>>;
  /** Whether the commit came from form submission or programmatic input toolbar apply. */
  readonly source: 'submit' | 'apply';
}

export interface CalculationAppInvocationLink {
  readonly reportId?: string;
  readonly title?: string;
  readonly shortTitle?: string;
  readonly href?: string;
}

export interface CalculationAppProps {
  /** Custom brand content displayed on the left side of the header. Defaults to "CSO". */
  readonly brand?: ReactNode;
  /** Optional extra header actions rendered alongside API / Inputs / PDF controls. */
  readonly headerActions?: ReactNode;
  /** Optional extra actions rendered next to the verification checks status bar (e.g. "See Changes"). */
  readonly checksActions?:
    | ReactNode
    | ((report: CatalogReportSummary | undefined) => ReactNode);
  /** Optional non-destructive banner rendered above the formula sheet preview (e.g. context notices). */
  readonly banner?:
    | ReactNode
    | ((report: CatalogReportSummary | undefined) => ReactNode);
  /** Optional domain-agnostic toolbar rendered above the inputs form inside the Inputs drawer. */
  readonly renderInputToolbar?: (
    context: CalculationAppInputToolbarContext,
  ) => ReactNode;
  /**
   * Optional host resolver supplying contextual numeric default overrides (e.g. from reserved query parameters)
   * layered above schema defaults and below explicit URL query overrides.
   */
  readonly resolveDefaultInputOverrides?: (
    context: CalculationAppDefaultInputContext,
  ) => Readonly<Record<string, number>> | undefined;
  /** Optional callback fired whenever valid inputs are explicitly committed (form submit or calculated toolbar apply). */
  readonly onInputsCommitted?: (
    context: CalculationAppCommittedInputsContext,
  ) => void;
  /** Optional single-writer workspace router. Defaults to a zero-config hash router when omitted. */
  readonly router?: WorkspaceRouter;
  /** Query parameter keys owned by the host application that should not trigger unknown-input warnings. */
  readonly reservedQueryParams?: readonly string[];
  /** Optional report ID to select initially (takes precedence over URL hash/query when `router` is omitted). */
  readonly initialReportId?: string;
  /** Optional numeric input overrides applied to the initial report load. */
  readonly initialInputs?: Readonly<Record<string, number>>;
  /** Optional imperative request to open a report (and optional numeric input overrides) while keeping CalculationApp mounted. */
  readonly reportRequest?: CalculationAppReportRequest;
  /** Optional callback invoked when the user switches reports in the workspace navigator. */
  readonly onSelectReport?: (report: CatalogReportSummary) => void;
  /** Optional declarative builder for workspace navigation sections (reports trees and custom surfaces). Omit for zero-config auto-grouping. */
  readonly buildNavSections?: (
    reports: readonly CatalogReportSummary[],
  ) => readonly WorkspaceNavSection<CatalogReportSummary>[];
  /** Active custom surface ID, or undefined when viewing calculation sheets. */
  readonly activeSurfaceId?: string;
  /** Callback invoked when activating a custom surface or returning to calculation sheets (`undefined`). */
  readonly onSelectSurface?: (surfaceId: string | undefined) => void;
  /**
   * Navigation layout strategy:
   * - `'auto'` (default): compact header dropdown for up to 5 ungrouped reports;
   *   collapsible grouped sidebar + mobile drawer (Cmd/Ctrl+K focuses the sidebar filter or opens the mobile drawer) for > 5 or grouped reports.
   * - `'dropdown'`: always render the compact header dropdown menu.
   * - `'sidebar'`: always render the grouped sidebar and mobile drawer (Cmd/Ctrl+K focuses the sidebar filter or opens the mobile drawer).
   */
  readonly navigation?: WorkspaceNavigationMode;
  /** Optional base URL prefix for `/api/*` requests. Defaults to `""` (same origin). */
  readonly apiBaseUrl?: string;
  /** Subscribe to `/api/events` SSE live-reload stream. Defaults to `true`; disable on stateless hosted deployments. */
  readonly liveReload?: boolean;
  /** Prefer CDN-cacheable `GET /api/reports/{id}/default-run` when loading default inputs before falling back to `POST /api/reports/{id}/runs`. Defaults to `false`. */
  readonly preferDefaultRun?: boolean;
  /** Prefer CDN-cacheable `GET /api/reports/{id}/runs/resolve` for non-default inputs when URL length permits, falling back to `POST /api/reports/{id}/runs`. Defaults to `preferDefaultRun`. */
  readonly preferCacheableGet?: boolean;
  /** Optional host resolver mapping an invoked child module to a catalog report and standalone route. */
  readonly resolveInvocationLink?: (
    invocation: SheetInvocationEntry,
  ) => CalculationAppInvocationLink | undefined;
  /** Optional className applied to the outer `<CalculationWorkspace>`. */
  readonly className?: string;
}

type Report = CatalogReportSummary;

interface RunCheck {
  readonly status: string;
}

interface RunChecks {
  readonly sourceToDocumentConsistency: RunCheck;
  readonly rendering: RunCheck;
}

interface Run {
  readonly id: string;
  readonly outputs: Readonly<Record<string, number>>;
  readonly checks: RunChecks;
  readonly html: string;
  readonly pdf?: string;
  readonly evidence: string;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCheck(value: unknown, field: string): RunCheck {
  if (!isRecord(value) || typeof value.status !== 'string') {
    throw new Error(`Invalid check status for ${field}`);
  }
  return { status: value.status };
}

function parseRunChecks(value: unknown): RunChecks {
  if (!isRecord(value)) throw new Error('Invalid verification checks payload');
  return {
    sourceToDocumentConsistency: parseCheck(
      value.sourceToDocumentConsistency,
      'sourceToDocumentConsistency',
    ),
    rendering: parseCheck(value.rendering, 'rendering'),
  };
}

function parseRun(value: unknown): Run {
  if (!isRecord(value)) throw new Error('Invalid calculation run payload');
  if (typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
    throw new Error('Invalid run ID');
  }
  if (!isRecord(value.outputs)) {
    throw new Error('Invalid calculation outputs payload');
  }
  const outputs: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value.outputs)) {
    if (typeof entry !== 'number') {
      throw new Error(`Invalid output value for ${key}`);
    }
    outputs[key] = entry;
  }
  if (
    typeof value.html !== 'string' ||
    typeof value.evidence !== 'string' ||
    (value.pdf !== undefined && typeof value.pdf !== 'string')
  ) {
    throw new Error('Invalid run artifact links');
  }
  return {
    id: value.id,
    outputs,
    checks: parseRunChecks(value.checks),
    html: value.html,
    ...(value.pdf !== undefined ? { pdf: value.pdf } : {}),
    evidence: value.evidence,
  };
}

function parseRunSummaryChecks(value: unknown): RunChecks {
  if (!isRecord(value)) throw new Error('Invalid run summary payload');
  if (typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
    throw new Error('Invalid run summary ID');
  }
  return parseRunChecks(value.checks);
}

function resolveApiAsset(base: string, path: string): string {
  if (base && path.startsWith('/')) return `${base}${path}`;
  return path;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json();
  if (!response.ok) {
    if (isRecord(body) && typeof body.error === 'string') {
      const diagnostics = Array.isArray(body.diagnostics)
        ? body.diagnostics
            .filter(
              (item): item is { message: string } =>
                isRecord(item) && typeof item.message === 'string',
            )
            .map(({ message }) => message)
        : [];
      throw new Error([body.error, ...diagnostics].join('\n'));
    }
    throw new Error(`Request failed (${response.status})`);
  }
  return body;
}

const syntaxColor = {
  command: 'font-semibold text-primary',
  option: 'text-sky-700 dark:text-sky-300',
  url: 'text-violet-700 dark:text-violet-300',
  string: 'text-amber-700 dark:text-amber-300',
  plain: 'text-foreground',
} satisfies Record<ShellFragment['kind'], string>;

const visibleChecks = [
  ['sourceToDocumentConsistency', 'Source-to-document'],
] as const satisfies ReadonlyArray<readonly [keyof RunChecks, string]>;

function checkText(status: string | undefined): string {
  if (status === undefined) return 'Not run';
  if (status === 'passed') return 'Passed';
  if (status === 'failed') return 'Failed';
  return status;
}

function canonicalQuerySignature(
  params: Readonly<Record<string, string>> | undefined,
): string {
  if (!params) return '';
  const keys = Object.keys(params).sort();
  if (keys.length === 0) return '';
  return JSON.stringify(keys.map((key) => [key, params[key]]));
}

function normalizeAnchorFragment(id: string): string {
  return id === KEY_RESULTS_OUTLINE_ID ? 'cso-key-results' : id;
}

function formatIssueReason(reason: QueryInputOverrideIssue['reason']): string {
  switch (reason) {
    case 'unknown':
      return 'unknown';
    case 'invalid':
      return 'invalid number';
    case 'choice':
      return 'invalid choice';
    case 'bounds':
      return 'out of bounds';
  }
}

function canonicalNumericRecordSignature(
  overrides: Readonly<Record<string, number>> | undefined,
): string {
  if (!overrides) return '';
  const keys = Object.keys(overrides).sort();
  if (keys.length === 0) return '';
  return JSON.stringify(keys.map((key) => [key, overrides[key]]));
}

function withContextualDefaults(
  inputs: CalculationDefinition['inputs'],
  overrides: Readonly<Record<string, number>> | undefined,
): CalculationDefinition['inputs'] {
  if (!overrides || Object.keys(overrides).length === 0) return inputs;
  const schemaDefaults = defaultInputValues(inputs);
  const validated = applyNumericInputOverrides(
    inputs,
    schemaDefaults,
    overrides,
  );
  if (validated.appliedCount === 0) return inputs;
  return inputs.map((input) => {
    if (!Object.hasOwn(overrides, input.name)) return input;
    const appliedRaw = validated.values[input.name];
    if (appliedRaw === undefined || appliedRaw === schemaDefaults[input.name]) {
      return input;
    }
    const numeric = Number(appliedRaw);
    if (!Number.isFinite(numeric)) return input;
    return {
      ...input,
      default: numeric,
      defaultNumericKind: input.numericType,
    };
  });
}

function findReportBreadcrumb(
  sections: readonly WorkspaceNavSection<Report>[] | undefined,
  report: Report | undefined,
): string | undefined {
  if (!report) return undefined;
  if (sections) {
    for (const section of sections) {
      if (section.kind !== 'reports') continue;
      if (section.getReportBreadcrumb && section.ownsReport?.(report)) {
        const custom = section.getReportBreadcrumb(report);
        if (custom) return custom;
      }
      for (const tree of section.treeSections ?? []) {
        for (const group of tree.groups ?? []) {
          if (group.items.some((item) => item.report.id === report.id)) {
            return section.getReportBreadcrumb
              ? (section.getReportBreadcrumb(report) ??
                  `${section.label} / ${group.label}`)
              : `${section.label} / ${group.label}`;
          }
        }
        if (tree.items?.some((item) => item.report.id === report.id)) {
          return section.getReportBreadcrumb
            ? (section.getReportBreadcrumb(report) ??
                `${section.label} / ${tree.label}`)
            : `${section.label} / ${tree.label}`;
        }
      }
      for (const group of section.groups ?? []) {
        if (group.items.some((item) => item.report.id === report.id)) {
          return section.getReportBreadcrumb
            ? (section.getReportBreadcrumb(report) ??
                `${section.label} / ${group.label}`)
            : `${section.label} / ${group.label}`;
        }
      }
    }
  }
  return report.group ? formatGroupLabel(report.group) : undefined;
}

export function CalculationApp({
  brand,
  headerActions,
  checksActions,
  banner,
  renderInputToolbar,
  resolveDefaultInputOverrides,
  onInputsCommitted,
  router: externalRouter,
  reservedQueryParams,
  initialReportId,
  initialInputs,
  reportRequest,
  onSelectReport,
  buildNavSections,
  activeSurfaceId,
  onSelectSurface,
  navigation = 'auto',
  apiBaseUrl = '',
  liveReload = true,
  preferDefaultRun = false,
  preferCacheableGet,
  resolveInvocationLink,
  className,
}: CalculationAppProps) {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const useCacheableGet = preferCacheableGet ?? preferDefaultRun;
  const hasExternalRouter = externalRouter !== undefined;
  const internalHashRouter = useHashWorkspaceRouter({
    defaultReportId: initialReportId,
    enabled: !hasExternalRouter && !onSelectReport,
  });
  const activeRouter = externalRouter ?? internalHashRouter;
  const routerLocation = activeRouter.location;

  const reservedKeySet = useMemo(
    () => new Set<string>(reservedQueryParams ?? []),
    [reservedQueryParams],
  );

  const [reports, setReports] = useState<Report[]>([]);
  const navSections = useMemo(
    () => (buildNavSections ? buildNavSections(reports) : undefined),
    [buildNavSections, reports],
  );
  const surfaceSections = useMemo(
    () =>
      navSections?.filter(
        (section): section is WorkspaceSurfaceNavSection =>
          section.kind === 'surface',
      ),
    [navSections],
  );
  const effectiveSurfaceId =
    activeSurfaceId ??
    (routerLocation.kind === 'surface' ? routerLocation.surfaceId : undefined);
  const activeSurface = effectiveSurfaceId
    ? surfaceSections?.find((surface) => surface.id === effectiveSurfaceId)
    : undefined;
  const [selectedId, setSelectedId] = useState<string>();
  const [imperativeSelection, setImperativeSelection] = useState<{
    readonly reportId: string;
    readonly atLocation: WorkspaceLocation;
  }>();
  const [sheetActivated, setSheetActivated] = useState(() => !activeSurface);
  const [seedNonce, setSeedNonce] = useState(0);
  const [loadedDefinition, setLoadedDefinition] = useState<{
    readonly reportId: string;
    readonly definition: CalculationDefinition;
  }>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [urlParamIssues, setUrlParamIssues] = useState<
    readonly QueryInputOverrideIssue[]
  >([]);
  const [warningDismissed, setWarningDismissed] = useState(false);
  const [run, setRun] = useState<Run>();
  const [status, setStatus] = useState('Loading calculation…');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [activeSheet, setActiveSheet] = useState<
    'inputs' | 'api' | 'functions' | null
  >(null);
  const [sheetInvocations, setSheetInvocations] = useState<
    readonly SheetInvocationEntry[]
  >([]);
  const [showFunctionLabels, setShowFunctionLabels] = useState(true);
  const [selectedInvocationId, setSelectedInvocationId] = useState<string>();
  const [invocationCopyState, setInvocationCopyState] = useState<
    'copied' | 'failed' | undefined
  >();
  const [apiMode, setApiMode] = useState<ApiSnippetMode>('calculate');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pageSearchQuery, setPageSearchQuery] = useState('');
  const [pageSearchMatchCount, setPageSearchMatchCount] = useState(0);
  const [pageSearchActiveIndex, setPageSearchActiveIndex] = useState(0);
  const [outlineEntries, setOutlineEntries] = useState<
    readonly SheetOutlineEntry[]
  >([]);
  const [activeOutlineId, setActiveOutlineId] = useState<string>();
  const [outlineScrollTarget, setOutlineScrollTarget] =
    useState<ReportPreviewScrollTarget>();
  const [previewFitsRail, setPreviewFitsRail] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{
    readonly kind: 'copied' | 'failed';
    readonly command: string;
  }>();

  const locationReportId =
    routerLocation.kind === 'report' ? routerLocation.reportId : undefined;
  const locationInputs =
    routerLocation.kind === 'report' ? routerLocation.inputs : undefined;
  const locationAnchor =
    routerLocation.kind === 'report' ? routerLocation.anchor : undefined;
  const locationInputsSignature = useMemo(
    () => canonicalQuerySignature(locationInputs),
    [locationInputs],
  );

  const routerControlsSelection = hasExternalRouter || !onSelectReport;
  const hasActiveImperativeSelection =
    imperativeSelection !== undefined &&
    imperativeSelection.atLocation === routerLocation;
  const defaultRootReportId =
    reports.length > 0
      ? ((initialReportId
          ? reports.find((report) => report.id === initialReportId)?.id
          : undefined) ?? reports[0].id)
      : undefined;
  const locationReportMatch =
    routerControlsSelection &&
    !hasActiveImperativeSelection &&
    locationReportId !== undefined
      ? reports.find((report) => report.id === locationReportId)
      : undefined;
  const isRootReportLocation =
    routerControlsSelection &&
    !hasActiveImperativeSelection &&
    routerLocation.kind === 'report' &&
    locationReportId === undefined;
  const effectiveSelectedId = activeSurface
    ? selectedId
    : locationReportMatch
      ? locationReportMatch.id
      : isRootReportLocation
        ? (defaultRootReportId ?? selectedId)
        : selectedId;
  const selected = reports.find((report) => report.id === effectiveSelectedId);
  const definition =
    loadedDefinition && loadedDefinition.reportId === effectiveSelectedId
      ? loadedDefinition.definition
      : undefined;

  const revision = useRef(0);
  const lastExecutedInputKeyRef = useRef<string | undefined>(undefined);
  const lastAppliedAnchorRef = useRef<string | undefined>(undefined);
  const lastReportLocationRef = useRef<WorkspaceReportLocation | undefined>(
    routerLocation.kind === 'report' ? routerLocation : undefined,
  );
  if (routerLocation.kind === 'report') {
    lastReportLocationRef.current = routerLocation;
  }
  const pendingSeededInputsRef = useRef<{
    readonly reportId: string;
    readonly overrides: Readonly<Record<string, number>>;
  }>(undefined);
  const lastHandledRequestNonceRef = useRef<number>(undefined);
  const initialReportIdRef = useRef(initialReportId);
  initialReportIdRef.current = initialReportId;
  const initialInputsRef = useRef(initialInputs);
  initialInputsRef.current = initialInputs;
  const activeSurfaceRef = useRef(activeSurface);
  activeSurfaceRef.current = activeSurface;
  const reportRequestRef = useRef(reportRequest);
  reportRequestRef.current = reportRequest;
  const routerLocationRef = useRef(routerLocation);
  routerLocationRef.current = routerLocation;
  const locationReportIdRef = useRef(locationReportId);
  locationReportIdRef.current = locationReportId;
  const locationInputsRef = useRef(locationInputs);
  locationInputsRef.current = locationInputs;
  const locationAnchorRef = useRef(locationAnchor);
  locationAnchorRef.current = locationAnchor;
  const previewRef = useRef<HTMLElement>(null);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);
  const outlineScrollNonce = useRef(0);
  const sidebarSearchRef = useRef<HTMLInputElement>(null);
  const reportsRef = useRef(reports);
  reportsRef.current = reports;
  const selectedIdRef = useRef(effectiveSelectedId);
  selectedIdRef.current = effectiveSelectedId;
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const preferDefaultRunRef = useRef(preferDefaultRun);
  preferDefaultRunRef.current = preferDefaultRun;
  const defaultRunPrefetchRef = useRef<
    | {
        readonly base: string;
        readonly reportId: string;
        readonly cacheEpoch: number;
        readonly controller: AbortController;
        readonly settled: Promise<
          | { readonly ok: true; readonly response: Response }
          | { readonly ok: false; readonly error: unknown }
        >;
      }
    | undefined
  >(undefined);

  const resolvedNav = resolveNavigationMode(reports, navigation);
  const isSidebarMode =
    resolvedNav === 'sidebar' ||
    (navigation !== 'dropdown' &&
      (Boolean(activeSurface) ||
        Boolean(navSections && navSections.length > 1)));

  useEffect(() => {
    if (imperativeSelection !== undefined && !hasActiveImperativeSelection) {
      setImperativeSelection(undefined);
    }
    if (locationReportMatch) {
      if (locationReportMatch.id !== selectedId) {
        setSelectedId(locationReportMatch.id);
      }
      return;
    }
    if (isRootReportLocation && defaultRootReportId !== undefined) {
      if (selectedId !== defaultRootReportId) {
        pendingSeededInputsRef.current = undefined;
        setSelectedId(defaultRootReportId);
      }
    }
  }, [
    defaultRootReportId,
    hasActiveImperativeSelection,
    imperativeSelection,
    isRootReportLocation,
    locationReportMatch,
    selectedId,
  ]);

  useEffect(() => {
    if (activeSurface) {
      setActiveSheet(null);
    } else {
      setSheetActivated(true);
    }
  }, [activeSurface]);
  const curl = buildApiSnippet({
    mode: apiMode,
    baseUrl: base,
    origin: typeof location !== 'undefined' ? location.origin : '',
    reportId: selected?.id,
    definition,
    values,
  });

  useEffect(() => {
    if (!isSidebarMode || typeof window === 'undefined') return;
    const focusSidebarSearch = () => {
      if (window.matchMedia('(min-width: 1024px)').matches) {
        setSidebarOpen(true);
        window.requestAnimationFrame(() => {
          sidebarSearchRef.current?.focus();
          sidebarSearchRef.current?.select();
        });
      } else {
        setMobileNavOpen(true);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        focusSidebarSearch();
        return;
      }
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        event.preventDefault();
        focusSidebarSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSidebarMode]);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    const syncWidth = () => {
      setPreviewFitsRail(preview.clientWidth >= 1070);
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncWidth);
    observer.observe(preview);
    return () => observer.disconnect();
  }, [isSidebarMode]);

  const buildReportHref = useCallback(
    (report: Pick<Report, 'id'>) =>
      hasExternalRouter || !onSelectReport
        ? activeRouter.buildHref({ kind: 'report', reportId: report.id })
        : reportHashHref(report.id),
    [activeRouter, hasExternalRouter, onSelectReport],
  );

  const supportsUrlAnchors = useMemo(() => {
    if (!hasExternalRouter) return false;
    const baseTarget: WorkspaceReportLocation = {
      kind: 'report',
      ...(selected?.id ? { reportId: selected.id } : {}),
      ...(locationInputs && Object.keys(locationInputs).length > 0
        ? { inputs: locationInputs }
        : {}),
    };
    return (
      activeRouter.buildHref({ ...baseTarget, anchor: 'cso-anchor-probe' }) !==
      activeRouter.buildHref(baseTarget)
    );
  }, [activeRouter, hasExternalRouter, locationInputs, selected?.id]);

  const buildOutlineHref = useCallback(
    (id: string) => {
      const fragment = normalizeAnchorFragment(id);
      if (supportsUrlAnchors) {
        return activeRouter.buildHref({
          kind: 'report',
          ...(selected?.id ? { reportId: selected.id } : {}),
          ...(locationInputs && Object.keys(locationInputs).length > 0
            ? { inputs: locationInputs }
            : {}),
          anchor: fragment,
        });
      }
      return `#${encodeURIComponent(fragment)}`;
    },
    [activeRouter, locationInputs, selected?.id, supportsUrlAnchors],
  );

  const resolveDefaultInputOverridesRef = useRef(resolveDefaultInputOverrides);
  resolveDefaultInputOverridesRef.current = resolveDefaultInputOverrides;

  const syncReportUrlInputs = useCallback(
    (
      reportId: string,
      activeDefinition: CalculationDefinition,
      activeValues: Readonly<Record<string, string>>,
    ) => {
      const targetReport = reportsRef.current.find(
        (report) => report.id === reportId,
      );
      const contextualOverrides = targetReport
        ? resolveDefaultInputOverridesRef.current?.({
            report: targetReport,
            definition: activeDefinition,
            locationInputs: locationInputsRef.current,
          })
        : undefined;
      const effectiveDefaultInputs = withContextualDefaults(
        activeDefinition.inputs,
        contextualOverrides,
      );
      const diff = diffInputValuesFromDefaults(
        effectiveDefaultInputs,
        activeValues,
      );
      const nextInputs: Record<string, string> = {};
      if (locationInputsRef.current) {
        for (const [key, value] of Object.entries(locationInputsRef.current)) {
          if (reservedKeySet.has(key)) {
            nextInputs[key] = value;
          }
        }
      }
      for (const [key, value] of Object.entries(diff)) {
        nextInputs[key] = value;
      }
      const nextSignature = canonicalQuerySignature(nextInputs);
      const nextContextualSignature =
        canonicalNumericRecordSignature(contextualOverrides);
      lastExecutedInputKeyRef.current = `${reportId}|${nextSignature}|${nextContextualSignature}|${seedNonce}`;
      setUrlParamIssues([]);
      setWarningDismissed(false);

      if (!hasExternalRouter && onSelectReport) {
        return;
      }
      const anchor = supportsUrlAnchors ? locationAnchorRef.current : undefined;
      activeRouter.navigate(
        {
          kind: 'report',
          reportId,
          ...(Object.keys(nextInputs).length > 0 ? { inputs: nextInputs } : {}),
          ...(anchor ? { anchor } : {}),
        },
        { replace: true },
      );
    },
    [
      activeRouter,
      hasExternalRouter,
      onSelectReport,
      reservedKeySet,
      seedNonce,
      supportsUrlAnchors,
    ],
  );

  function selectReport(report: Report) {
    pendingSeededInputsRef.current = undefined;
    lastAppliedAnchorRef.current = undefined;
    setImperativeSelection(undefined);
    setSelectedId(report.id);
    setActiveSheet(null);
    setPageSearchActiveIndex(0);
    setOutlineScrollTarget(undefined);
    setUrlParamIssues([]);
    setWarningDismissed(false);

    if (hasExternalRouter) {
      activeRouter.navigate({ kind: 'report', reportId: report.id });
      onSelectReport?.(report);
      return;
    }

    if (activeSurface) {
      onSelectSurface?.(undefined);
    }
    if (onSelectReport) {
      onSelectReport(report);
    } else {
      activeRouter.navigate({ kind: 'report', reportId: report.id });
    }
  }

  function handleSelectSurface(surfaceId: string | undefined) {
    if (onSelectSurface) {
      onSelectSurface(surfaceId);
      return;
    }
    if (surfaceId !== undefined) {
      const surface = surfaceSections?.find((item) => item.id === surfaceId);
      activeRouter.navigate({
        kind: 'surface',
        surfaceId,
        ...(surface?.href ? { path: surface.href } : {}),
      });
      return;
    }
    const target =
      lastReportLocationRef.current ??
      ({
        kind: 'report',
        ...(selectedIdRef.current ? { reportId: selectedIdRef.current } : {}),
      } satisfies WorkspaceReportLocation);
    activeRouter.navigate(target);
  }

  function jumpToOutlineSection(id: string) {
    const fragment = normalizeAnchorFragment(id);
    outlineScrollNonce.current += 1;
    setOutlineScrollTarget({
      id,
      nonce: outlineScrollNonce.current,
      behavior: 'smooth',
    });
    if (supportsUrlAnchors) {
      const reportId = selectedIdRef.current;
      lastAppliedAnchorRef.current = `${reportId ?? ''}|${fragment}`;
      activeRouter.navigate({
        kind: 'report',
        ...(reportId ? { reportId } : {}),
        ...(locationInputsRef.current &&
        Object.keys(locationInputsRef.current).length > 0
          ? { inputs: locationInputsRef.current }
          : {}),
        anchor: fragment,
      });
    }
  }

  const handlePreviewAnchorSelect = useCallback(
    (id: string) => {
      if (!supportsUrlAnchors) return;
      const fragment = normalizeAnchorFragment(id);
      const reportId = selectedIdRef.current;
      lastAppliedAnchorRef.current = `${reportId ?? ''}|${fragment}`;
      activeRouter.navigate({
        kind: 'report',
        ...(reportId ? { reportId } : {}),
        ...(locationInputsRef.current &&
        Object.keys(locationInputsRef.current).length > 0
          ? { inputs: locationInputsRef.current }
          : {}),
        anchor: fragment,
      });
    },
    [activeRouter, supportsUrlAnchors],
  );

  function clearInvalidUrlParams() {
    if (!selected || !definition) {
      setUrlParamIssues([]);
      setWarningDismissed(false);
      return;
    }
    const schemaDefaults = defaultInputValues(definition.inputs);
    const contextualOverrides = resolveDefaultInputOverridesRef.current?.({
      report: selected,
      definition,
      locationInputs: locationInputsRef.current,
    });
    const baseValues =
      contextualOverrides && Object.keys(contextualOverrides).length > 0
        ? applyNumericInputOverrides(
            definition.inputs,
            schemaDefaults,
            contextualOverrides,
          ).values
        : schemaDefaults;
    const applied = applyQueryInputOverrides(
      definition.inputs,
      baseValues,
      locationInputsRef.current ?? {},
      { reservedKeys: reservedKeySet },
    );
    syncReportUrlInputs(selected.id, definition, applied.values);
  }

  function stepPageSearchMatch(delta: number) {
    if (pageSearchMatchCount <= 0) return;
    setPageSearchActiveIndex(
      (current) =>
        (current + delta + pageSearchMatchCount) % pageSearchMatchCount,
    );
  }

  async function copyCurl() {
    if (curl.kind !== 'ready') return;
    try {
      await navigator.clipboard.writeText(curl.command);
      setCopyFeedback({ kind: 'copied', command: curl.command });
    } catch {
      setCopyFeedback({ kind: 'failed', command: curl.command });
    }
  }

  async function calculate(
    report: Report,
    activeDefinition: CalculationDefinition,
    activeValues: Readonly<Record<string, string>>,
  ) {
    const cacheKey = buildWorkspaceRunCacheKey(
      base,
      report.id,
      activeDefinition,
      activeValues,
    );
    const cacheEpoch = getWorkspaceCacheEpoch(base);
    const pendingPrefetch = defaultRunPrefetchRef.current;
    let prefetchedDefaultRun:
      | {
          readonly controller: AbortController;
          readonly settled: Promise<
            | { readonly ok: true; readonly response: Response }
            | { readonly ok: false; readonly error: unknown }
          >;
        }
      | undefined;
    if (pendingPrefetch) {
      defaultRunPrefetchRef.current = undefined;
      if (
        pendingPrefetch.base === base &&
        pendingPrefetch.reportId === report.id &&
        pendingPrefetch.cacheEpoch === cacheEpoch
      ) {
        prefetchedDefaultRun = pendingPrefetch;
      } else {
        pendingPrefetch.controller.abort();
      }
    }

    if (cacheKey !== undefined) {
      const cached = getCachedWorkspaceRun(cacheKey);
      if (cached !== undefined && cached.checks.rendering.status !== 'failed') {
        prefetchedDefaultRun?.controller.abort();
        revision.current += 1;
        setRun(cached);
        setProblem(undefined);
        setBusy(false);
        setStatus('Report ready. Review its assumptions and results.');
        return;
      }
    }

    const started = ++revision.current;
    setBusy(true);
    setStatus('Calculating…');
    setProblem(undefined);
    try {
      let next: Run | undefined;
      if (
        preferDefaultRun &&
        areWorkspaceInputsAllDefault(activeDefinition, activeValues)
      ) {
        try {
          let defaultResponse: Response;
          if (prefetchedDefaultRun) {
            const settled = await prefetchedDefaultRun.settled;
            if (!settled.ok) throw settled.error;
            defaultResponse = settled.response;
          } else {
            defaultResponse = await fetch(
              reportApiPath(base, report.id, '/api/default-run'),
            );
          }
          if (defaultResponse.ok) {
            next = parseRun(await readJson(defaultResponse));
          } else if (
            defaultResponse.status !== 404 &&
            defaultResponse.status !== 405
          ) {
            await readJson(defaultResponse);
          }
        } catch (error) {
          if (error instanceof Error && error.message !== 'Failed to fetch') {
            throw error;
          }
        }
      } else {
        prefetchedDefaultRun?.controller.abort();
      }

      if (next === undefined && useCacheableGet) {
        const resolveUrl = buildWorkspaceResolveRunUrl(
          base,
          report.id,
          activeDefinition,
          activeValues,
        );
        if (resolveUrl !== undefined) {
          const resolveResponse = await fetch(resolveUrl);
          if (resolveResponse.ok) {
            next = parseRun(await readJson(resolveResponse));
          } else if (
            resolveResponse.status !== 404 &&
            resolveResponse.status !== 405
          ) {
            await readJson(resolveResponse);
          }
        }
      }

      if (next === undefined) {
        next = parseRun(
          await readJson(
            await fetch(reportApiPath(base, report.id, '/api/runs'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: buildCalculationRequestBody(activeDefinition, activeValues),
            }),
          ),
        );
      }

      if (started !== revision.current) return;
      if (
        cacheKey !== undefined &&
        getWorkspaceCacheEpoch(base) === cacheEpoch
      ) {
        setCachedWorkspaceRun(cacheKey, next);
      }
      setRun(next);
      setStatus('Report ready. Review its assumptions and results.');
    } catch (error) {
      if (started === revision.current) {
        const message =
          error instanceof Error ? error.message : 'Calculation failed';
        setRun(undefined);
        setStatus(message);
        setProblem(message);
      }
    } finally {
      if (started === revision.current) setBusy(false);
    }
  }

  const calculateRef = useRef(calculate);
  calculateRef.current = calculate;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const catalog = CatalogReportListSchema.parse(
          await readJson(await fetch(`${base}/api/reports`)),
        );
        if (!active) return;
        setReports(catalog);
        const requestedId =
          reportRequestRef.current?.reportId ??
          (hasExternalRouter
            ? (locationReportIdRef.current ?? initialReportIdRef.current)
            : (initialReportIdRef.current ?? locationReportIdRef.current));
        const initial =
          (requestedId
            ? catalog.find((report) => report.id === requestedId)
            : undefined) ?? catalog[0];
        if (initial && !activeSurfaceRef.current) {
          const overrides = initialInputsRef.current;
          if (overrides && Object.keys(overrides).length > 0) {
            pendingSeededInputsRef.current = {
              reportId: initial.id,
              overrides,
            };
          }
        }
        if (
          initial &&
          (reportRequestRef.current?.reportId === initial.id ||
            (!hasExternalRouter &&
              initialReportIdRef.current === initial.id &&
              locationReportIdRef.current !== initial.id))
        ) {
          setImperativeSelection({
            reportId: initial.id,
            atLocation: routerLocationRef.current,
          });
        }
        setSelectedId(initial?.id);
        if (catalog.length === 0) {
          setStatus('No runnable reports are configured.');
          setProblem('No runnable reports are configured.');
        }
      } catch (error) {
        if (active) {
          const message =
            error instanceof Error ? error.message : 'Cannot load report list';
          setStatus(message);
          setProblem(message);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [base, hasExternalRouter]);

  useEffect(() => {
    if (!reportRequest || reports.length === 0) return;
    if (lastHandledRequestNonceRef.current === reportRequest.nonce) return;
    const match = reports.find(
      (report) => report.id === reportRequest.reportId,
    );
    if (!match) return;
    lastHandledRequestNonceRef.current = reportRequest.nonce;
    const overrides = reportRequest.inputs;
    if (overrides && Object.keys(overrides).length > 0) {
      pendingSeededInputsRef.current = {
        reportId: match.id,
        overrides,
      };
    } else {
      pendingSeededInputsRef.current = undefined;
    }
    setActiveSheet(null);
    setPageSearchActiveIndex(0);
    setOutlineScrollTarget(undefined);
    setImperativeSelection({
      reportId: match.id,
      atLocation: routerLocationRef.current,
    });
    if (match.id !== selectedIdRef.current) {
      setSelectedId(match.id);
    } else {
      setSeedNonce((nonce) => nonce + 1);
    }
  }, [reportRequest, reports]);

  useEffect(() => {
    if (activeSurface || !locationAnchor) {
      if (!locationAnchor) {
        lastAppliedAnchorRef.current = undefined;
        if (supportsUrlAnchors) {
          setOutlineScrollTarget(undefined);
        }
      }
      return;
    }
    const anchorKey = `${effectiveSelectedId ?? locationReportId ?? ''}|${locationAnchor}`;
    if (lastAppliedAnchorRef.current === anchorKey) return;
    lastAppliedAnchorRef.current = anchorKey;
    outlineScrollNonce.current += 1;
    setOutlineScrollTarget({
      id: locationAnchor,
      nonce: outlineScrollNonce.current,
      behavior: 'auto',
    });
  }, [
    activeSurface,
    effectiveSelectedId,
    locationAnchor,
    locationReportId,
    supportsUrlAnchors,
  ]);

  useEffect(() => {
    if (!effectiveSelectedId || !sheetActivated) return;
    const currentReport = reportsRef.current.find(
      (report) => report.id === effectiveSelectedId,
    );
    if (!currentReport) return;

    let active = true;
    const started = ++revision.current;
    lastExecutedInputKeyRef.current = undefined;
    if (!locationAnchorRef.current) {
      lastAppliedAnchorRef.current = undefined;
      setOutlineScrollTarget(undefined);
    }
    const cachedDefinition = getCachedWorkspaceDefinition(
      base,
      currentReport.id,
    );
    if (cachedDefinition) {
      setLoadedDefinition({
        reportId: currentReport.id,
        definition: cachedDefinition,
      });
      setSelectedInvocationId(undefined);
      setInvocationCopyState(undefined);
      setUrlParamIssues([]);
      setWarningDismissed(false);
      setProblem(undefined);
      return () => {
        active = false;
        revision.current += 1;
      };
    }
    setLoadedDefinition(undefined);
    setValues({});
    setSelectedInvocationId(undefined);
    setInvocationCopyState(undefined);
    setUrlParamIssues([]);
    setWarningDismissed(false);
    setBusy(true);
    setStatus(`Loading ${currentReport.title}…`);
    setProblem(undefined);
    const cacheEpoch = getWorkspaceCacheEpoch(base);
    const defController = new AbortController();
    const hasLocationInputs =
      locationInputsRef.current !== undefined &&
      Object.keys(locationInputsRef.current).length > 0;
    const hasPendingSeed =
      pendingSeededInputsRef.current?.reportId === currentReport.id;
    const shouldPrefetchDefaultRun =
      preferDefaultRunRef.current &&
      !activeSurfaceRef.current &&
      !hasLocationInputs &&
      !hasPendingSeed;
    let prefetchEntry:
      | NonNullable<typeof defaultRunPrefetchRef.current>
      | undefined;
    if (defaultRunPrefetchRef.current) {
      defaultRunPrefetchRef.current.controller.abort();
      defaultRunPrefetchRef.current = undefined;
    }
    if (shouldPrefetchDefaultRun) {
      const prefetchController = new AbortController();
      const settled = fetch(
        reportApiPath(base, currentReport.id, '/api/default-run'),
        { signal: prefetchController.signal },
      ).then(
        (response) => ({ ok: true as const, response }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      prefetchEntry = {
        base,
        reportId: currentReport.id,
        cacheEpoch,
        controller: prefetchController,
        settled,
      };
      defaultRunPrefetchRef.current = prefetchEntry;
    }
    void (async () => {
      try {
        const parsed = CalculationDefinitionSchema.parse(
          await readJson(
            await fetch(
              reportApiPath(base, currentReport.id, '/api/definition'),
              { signal: defController.signal },
            ),
          ),
        );
        if (!active || started !== revision.current) return;
        if (getWorkspaceCacheEpoch(base) === cacheEpoch) {
          setCachedWorkspaceDefinition(base, currentReport.id, parsed);
        }
        setLoadedDefinition({ reportId: currentReport.id, definition: parsed });
      } catch (error) {
        if (active && started === revision.current) {
          if (
            prefetchEntry &&
            defaultRunPrefetchRef.current === prefetchEntry
          ) {
            defaultRunPrefetchRef.current = undefined;
            prefetchEntry.controller.abort();
          }
          const message =
            error instanceof Error ? error.message : 'Cannot load calculation';
          setRun(undefined);
          setBusy(false);
          setStatus(message);
          setProblem(message);
        }
      }
    })();
    return () => {
      active = false;
      revision.current += 1;
      defController.abort();
      if (prefetchEntry && defaultRunPrefetchRef.current === prefetchEntry) {
        defaultRunPrefetchRef.current = undefined;
        prefetchEntry.controller.abort();
      }
    };
  }, [base, effectiveSelectedId, sheetActivated]);

  useEffect(() => {
    if (
      activeSurface ||
      !sheetActivated ||
      !loadedDefinition ||
      loadedDefinition.reportId !== effectiveSelectedId
    ) {
      return;
    }
    const currentReport = reportsRef.current.find(
      (report) => report.id === loadedDefinition.reportId,
    );
    if (!currentReport) return;

    const parsed = loadedDefinition.definition;
    const contextualOverrides = resolveDefaultInputOverrides?.({
      report: currentReport,
      definition: parsed,
      locationInputs,
    });
    const contextualSignature =
      canonicalNumericRecordSignature(contextualOverrides);
    const executionKey = `${loadedDefinition.reportId}|${locationInputsSignature}|${contextualSignature}|${seedNonce}`;
    if (lastExecutedInputKeyRef.current === executionKey) return;
    lastExecutedInputKeyRef.current = executionKey;

    const schemaDefaults = defaultInputValues(parsed.inputs);
    const baseValues =
      contextualOverrides && Object.keys(contextualOverrides).length > 0
        ? applyNumericInputOverrides(
            parsed.inputs,
            schemaDefaults,
            contextualOverrides,
          ).values
        : schemaDefaults;
    let initialValues = baseValues;
    let nextIssues: readonly QueryInputOverrideIssue[] = [];

    const pendingSeed = pendingSeededInputsRef.current;
    if (pendingSeed && pendingSeed.reportId === currentReport.id) {
      pendingSeededInputsRef.current = undefined;
      const applied = applyNumericInputOverrides(
        parsed.inputs,
        baseValues,
        pendingSeed.overrides,
      );
      initialValues = applied.values;
    } else if (
      locationInputs &&
      Object.keys(locationInputs).length > 0 &&
      routerControlsSelection &&
      !hasActiveImperativeSelection
    ) {
      const applied = applyQueryInputOverrides(
        parsed.inputs,
        baseValues,
        locationInputs,
        { reservedKeys: reservedKeySet },
      );
      initialValues = applied.values;
      nextIssues = applied.issues;
    }

    setValues(initialValues);
    setUrlParamIssues(nextIssues);
    setWarningDismissed(false);
    setProblem(undefined);
    setStatus('Enter inputs and calculate.');

    if (!canCalculateInputValues(parsed.inputs, initialValues)) {
      revision.current += 1;
      setRun(undefined);
      setBusy(false);
      return;
    }

    void calculateRef.current(currentReport, parsed, initialValues);
  }, [
    activeSurface,
    effectiveSelectedId,
    hasActiveImperativeSelection,
    loadedDefinition,
    locationInputs,
    locationInputsSignature,
    reservedKeySet,
    resolveDefaultInputOverrides,
    routerControlsSelection,
    seedNonce,
    sheetActivated,
  ]);

  const handleLiveReloadRef = useRef<() => Promise<void>>(async () => {});
  handleLiveReloadRef.current = async () => {
    try {
      revision.current += 1;
      clearWorkspaceCaches(base);
      const cacheEpoch = getWorkspaceCacheEpoch(base);
      const catalog = CatalogReportListSchema.parse(
        await readJson(await fetch(`${base}/api/reports`)),
      );
      if (getWorkspaceCacheEpoch(base) !== cacheEpoch) return;
      setReports(catalog);
      if (catalog.length === 0) {
        revision.current += 1;
        setSelectedId(undefined);
        setLoadedDefinition(undefined);
        setValues({});
        setRun(undefined);
        setBusy(false);
        setStatus('No runnable reports are configured.');
        setProblem('No runnable reports are configured.');
        return;
      }
      const currentId = selectedIdRef.current;
      const retained = currentId
        ? catalog.find((report) => report.id === currentId)
        : undefined;
      if (!retained) {
        setImperativeSelection(undefined);
        setSelectedId(catalog[0].id);
        return;
      }
      const parsed = CalculationDefinitionSchema.parse(
        await readJson(
          await fetch(reportApiPath(base, retained.id, '/api/definition')),
        ),
      );
      if (
        selectedIdRef.current !== retained.id ||
        getWorkspaceCacheEpoch(base) !== cacheEpoch
      ) {
        return;
      }
      setCachedWorkspaceDefinition(base, retained.id, parsed);
      const merged = mergeReloadedInputValues(parsed.inputs, valuesRef.current);
      const reloadedContextual = resolveDefaultInputOverridesRef.current?.({
        report: retained,
        definition: parsed,
        locationInputs: locationInputsRef.current,
      });
      lastExecutedInputKeyRef.current = `${retained.id}|${canonicalQuerySignature(locationInputsRef.current)}|${canonicalNumericRecordSignature(reloadedContextual)}|${seedNonce}`;
      setLoadedDefinition({ reportId: retained.id, definition: parsed });
      setValues(merged);
      setProblem(undefined);
      if (canCalculateInputValues(parsed.inputs, merged)) {
        void calculateRef.current(retained, parsed, merged);
      } else {
        revision.current += 1;
        setRun(undefined);
        setBusy(false);
        setStatus('Enter inputs and calculate.');
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Live reload failed';
      setStatus(message);
      setProblem(message);
    }
  };

  useEffect(() => {
    if (!liveReload || typeof EventSource === 'undefined') return;
    let source: EventSource;
    try {
      source = new EventSource(`${base}/api/events`);
    } catch {
      return;
    }
    const onReload = () => {
      void handleLiveReloadRef.current();
    };
    source.addEventListener('reload', onReload);
    source.onerror = () => {};
    return () => {
      source.removeEventListener('reload', onReload);
      source.close();
    };
  }, [base, liveReload]);

  function onSubmit() {
    if (!definition || !selected) return;
    if (canCalculateInputValues(definition.inputs, values)) {
      syncReportUrlInputs(selected.id, definition, values);
      onInputsCommitted?.({
        report: selected,
        definition,
        values,
        source: 'submit',
      });
    }
    void calculate(selected, definition, values);
  }

  function edit(name: string, value: string) {
    revision.current += 1;
    setValues((current) => ({ ...current, [name]: value }));
    setRun(undefined);
    setBusy(false);
    setStatus('Inputs changed. Calculate again to update the report.');
    setProblem(undefined);
  }

  function applyInputs(
    overrides: Readonly<Record<string, number>>,
    options?: { readonly calculate?: boolean },
  ) {
    if (!definition || !selected) return;
    const { values: nextValues, appliedCount } = applyNumericInputOverrides(
      definition.inputs,
      valuesRef.current,
      overrides,
    );
    if (appliedCount === 0) return;
    revision.current += 1;
    setValues(nextValues);
    setProblem(undefined);
    if (
      options?.calculate !== false &&
      canCalculateInputValues(definition.inputs, nextValues)
    ) {
      syncReportUrlInputs(selected.id, definition, nextValues);
      onInputsCommitted?.({
        report: selected,
        definition,
        values: nextValues,
        source: 'apply',
      });
      void calculate(selected, definition, nextValues);
    } else {
      setRun(undefined);
      setBusy(false);
      setStatus('Inputs changed. Calculate again to update the report.');
    }
  }

  function printReport() {
    const frameWindow = previewIframeRef.current?.contentWindow;
    if (!frameWindow) {
      setProblem(
        'Wait for the report preview to finish loading before printing.',
      );
      return;
    }
    setProblem(undefined);
    frameWindow.focus();
    frameWindow.print();
  }

  async function downloadPdf() {
    if (!run || !selected) return;
    if (!run.pdf) {
      printReport();
      return;
    }
    const pdfPath = run.pdf;
    const current = run;
    const report = selected;
    const started = revision.current;
    const cacheEpoch = getWorkspaceCacheEpoch(base);
    const refreshChecks = async () => {
      const latest = await readJson(
        await fetch(reportApiPath(base, report.id, `/api/runs/${current.id}`)),
      );
      const checks = parseRunSummaryChecks(latest);
      if (started === revision.current) {
        const updated = { ...current, checks };
        setRun(updated);
        if (definition && getWorkspaceCacheEpoch(base) === cacheEpoch) {
          const cacheKey = buildWorkspaceRunCacheKey(
            base,
            report.id,
            definition,
            valuesRef.current,
          );
          if (cacheKey !== undefined) {
            setCachedWorkspaceRun(cacheKey, updated);
          }
        }
      }
    };
    setBusy(true);
    setStatus('Preparing PDF…');
    setProblem(undefined);
    try {
      const response = await fetch(resolveApiAsset(base, pdfPath));
      if (!response.ok) await readJson(response);
      const url = URL.createObjectURL(await response.blob());
      if (started !== revision.current) {
        URL.revokeObjectURL(url);
        return;
      }
      const link = document.createElement('a');
      link.href = url;
      link.download = 'calculation.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      await refreshChecks();
      if (started !== revision.current) return;
      setStatus('PDF ready.');
    } catch (error) {
      if (started === revision.current) {
        try {
          await refreshChecks();
        } catch {
          // Keep the original PDF error if the run is unavailable.
        }
        if (started === revision.current) {
          const message = error instanceof Error ? error.message : 'PDF failed';
          setStatus(message);
          setProblem(message);
          setActiveSheet('inputs');
        }
      }
    } finally {
      if (started === revision.current) setBusy(false);
    }
  }

  const leadingNav = isSidebarMode ? (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Open calculations menu"
        aria-expanded={mobileNavOpen}
        onClick={() => setMobileNavOpen(true)}
        className="lg:hidden"
      >
        <MenuIcon className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={
          sidebarOpen
            ? 'Hide calculations sidebar'
            : 'Show calculations sidebar'
        }
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen((open) => !open)}
        className="hidden lg:inline-flex"
      >
        <SidebarIcon className="size-4" />
      </Button>
    </>
  ) : undefined;

  const breadcrumbText = useMemo(
    () => findReportBreadcrumb(navSections, selected),
    [navSections, selected],
  );

  const reportTitle = activeSurface ? (
    <div className="cso-workspace-title flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-1">
      {activeSurface.breadcrumb && (
        <span className="hidden shrink-0 truncate text-[11px] text-muted-foreground lg:inline">
          {activeSurface.breadcrumb} /
        </span>
      )}
      <span className="min-w-0 truncate text-xs font-medium text-foreground">
        {activeSurface.title ?? activeSurface.label}
      </span>
    </div>
  ) : isSidebarMode ? (
    <div className="cso-workspace-title flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-1">
      {breadcrumbText && (
        <span className="hidden shrink-0 truncate text-[11px] text-muted-foreground xl:inline">
          {breadcrumbText} /
        </span>
      )}
      <span
        className="min-w-0 truncate text-xs font-medium text-foreground"
        title={selected?.title}
      >
        {selected?.shortTitle ?? selected?.title ?? 'Select calculation'}
      </span>
    </div>
  ) : (
    <WorkspaceReportMenu
      reports={reports}
      selected={selected}
      onSelect={selectReport}
      buildReportHref={buildReportHref}
    />
  );

  const sidebar = isSidebarMode ? (
    <WorkspaceSidebar
      reports={reports}
      selected={selected}
      onSelect={selectReport}
      buildReportHref={buildReportHref}
      sections={navSections}
      activeSurfaceId={activeSurface?.id}
      onSelectSurface={handleSelectSurface}
      open={sidebarOpen}
      mobileOpen={mobileNavOpen}
      onMobileOpenChange={setMobileNavOpen}
      searchInputRef={sidebarSearchRef}
    />
  ) : undefined;

  const customBanner = !activeSurface
    ? typeof banner === 'function'
      ? banner(selected)
      : banner
    : undefined;
  const urlWarningBanner =
    !activeSurface && !warningDismissed && urlParamIssues.length > 0 ? (
      <div
        role="status"
        aria-live="polite"
        data-slot="url-param-warning"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-950 dark:text-amber-100 sm:px-6"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-medium">
            Ignored {urlParamIssues.length}{' '}
            {urlParamIssues.length === 1 ? 'URL parameter' : 'URL parameters'}{' '}
            (defaults used instead):
          </p>
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-amber-900/90 dark:text-amber-200/90">
            {urlParamIssues.map((issue) => (
              <li
                key={`${issue.key}:${issue.reason}`}
                data-param-key={issue.key}
                data-param-reason={issue.reason}
                title={issue.message}
              >
                <code>{issue.key}</code> ({formatIssueReason(issue.reason)})
              </li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={clearInvalidUrlParams}
          >
            Clean URL
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss URL parameter warning"
            onClick={() => setWarningDismissed(true)}
          >
            <CloseIcon className="size-3.5" />
          </Button>
        </div>
      </div>
    ) : undefined;

  const hasPageSearch = pageSearchQuery.trim().length > 0;
  const displayMatchNumber =
    pageSearchMatchCount > 0
      ? (pageSearchActiveIndex % pageSearchMatchCount) + 1
      : 0;
  const distinctSheetFunctions = useMemo(() => {
    const groups: {
      readonly key: string;
      readonly moduleId: string;
      readonly function: string;
      readonly label: string;
      readonly sourceHash: string;
      readonly calls: SheetInvocationEntry[];
    }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const inv of sheetInvocations) {
      const key = `${inv.moduleId}::${inv.function}`;
      let group = byKey.get(key);
      if (!group) {
        group = {
          key,
          moduleId: inv.moduleId,
          function: inv.function,
          label: inv.label,
          sourceHash: inv.sourceHash,
          calls: [],
        };
        byKey.set(key, group);
        groups.push(group);
      }
      group.calls.push(inv);
    }
    return groups;
  }, [sheetInvocations]);

  const activeInvocation = useMemo(() => {
    if (sheetInvocations.length === 0) return undefined;
    if (selectedInvocationId) {
      const found = sheetInvocations.find(
        (inv) => inv.id === selectedInvocationId,
      );
      if (found) return found;
    }
    return sheetInvocations[0];
  }, [selectedInvocationId, sheetInvocations]);

  const activeInvocationGroup = useMemo(() => {
    if (!activeInvocation) return undefined;
    return distinctSheetFunctions.find(
      (g) =>
        g.moduleId === activeInvocation.moduleId &&
        g.function === activeInvocation.function,
    );
  }, [activeInvocation, distinctSheetFunctions]);

  const handleSelectInvocation = useCallback((invocationId: string) => {
    setSelectedInvocationId(invocationId);
    setInvocationCopyState(undefined);
    setActiveSheet('functions');
  }, []);

  const openInvocationStandalone = useCallback(
    (invocation: SheetInvocationEntry) => {
      const link = resolveInvocationLink?.(invocation);
      const targetReportId = link?.reportId;
      if (!targetReportId) return;
      const stringInputs: Record<string, string> = {};
      for (const [key, value] of Object.entries(invocation.inputs)) {
        stringInputs[key] = String(value);
      }
      setActiveSheet(null);
      setSelectedInvocationId(undefined);
      lastAppliedAnchorRef.current = undefined;
      setOutlineScrollTarget(undefined);
      setPageSearchActiveIndex(0);
      activeRouter.navigate({
        kind: 'report',
        reportId: targetReportId,
        ...(Object.keys(stringInputs).length > 0
          ? { inputs: stringInputs }
          : {}),
      });
    },
    [activeRouter, resolveInvocationLink],
  );

  const buildInvocationHref = useCallback(
    (invocation: SheetInvocationEntry): string | undefined => {
      const link = resolveInvocationLink?.(invocation);
      if (!link?.reportId) return link?.href;
      const stringInputs: Record<string, string> = {};
      for (const [key, value] of Object.entries(invocation.inputs)) {
        stringInputs[key] = String(value);
      }
      return activeRouter.buildHref({
        kind: 'report',
        reportId: link.reportId,
        ...(Object.keys(stringInputs).length > 0
          ? { inputs: stringInputs }
          : {}),
      });
    },
    [activeRouter, resolveInvocationLink],
  );

  const handleOpenInvocationById = useCallback(
    (invocationId: string) => {
      const found = sheetInvocations.find((inv) => inv.id === invocationId);
      if (found) {
        openInvocationStandalone(found);
      }
    },
    [openInvocationStandalone, sheetInvocations],
  );

  useEffect(() => {
    if (activeSheet === 'functions' && sheetInvocations.length === 0) {
      setActiveSheet(null);
    }
  }, [activeSheet, sheetInvocations.length]);

  const copyInvocationCurl = useCallback(
    async (invocation: SheetInvocationEntry) => {
      const link = resolveInvocationLink?.(invocation);
      const reportId = link?.reportId;
      if (!reportId) return;
      const hasAuthority = /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(base);
      const origin =
        !hasAuthority && typeof window !== 'undefined'
          ? window.location.origin.replace(/\/+$/, '')
          : '';
      const endpoint = `${origin}${reportApiPath(base, reportId, '/api/calculate')}`;
      const quotedEndpoint = endpoint.replaceAll("'", "'\\''");
      const quotedBody = JSON.stringify({ inputs: invocation.inputs }).replaceAll(
        "'",
        "'\\''",
      );
      const command = `curl -sS -X POST '${quotedEndpoint}' -H 'Content-Type: application/json' -d '${quotedBody}'`;
      try {
        await navigator.clipboard.writeText(command);
        setInvocationCopyState('copied');
      } catch {
        setInvocationCopyState('failed');
      }
    },
    [base, resolveInvocationLink],
  );

  const hasOutline = outlineEntries.length > 0;
  const mountRightRail = hasOutline && previewFitsRail;
  const railObscured = activeSheet !== null;
  const showSubbarOutline = hasOutline && (!mountRightRail || railObscured);

  return (
    <CalculationWorkspace
      brand={brand}
      leadingNav={leadingNav}
      sidebar={sidebar}
      busy={!activeSurface && (busy || previewLoading)}
      previewRef={previewRef}
      previewLabel={activeSurface ? activeSurface.label : undefined}
      previewClassName={
        activeSurface
          ? isSidebarMode
            ? 'bg-background p-4 sm:px-6 sm:py-5'
            : 'block bg-background p-4 sm:px-6 sm:py-5'
          : undefined
      }
      outline={
        !activeSurface && mountRightRail ? (
          <SheetOutlineRail
            entries={outlineEntries}
            activeId={activeOutlineId}
            onSelect={jumpToOutlineSection}
            buildHref={buildOutlineHref}
            layout={isSidebarMode ? 'docked' : 'sticky'}
            stickyOffsetClassName="top-20"
            obscured={railObscured}
          />
        ) : undefined
      }
      reportTitle={reportTitle}
      className={className}
      hideInputsButton={Boolean(activeSurface)}
      onInputs={activeSurface ? undefined : () => setActiveSheet('inputs')}
      onClose={() => setActiveSheet(null)}
      beforeInputs={
        activeSurface ? (
          activeSurface.headerActions
        ) : (
          <>
            {headerActions}
            <Button
              type="button"
              variant="ghost"
              aria-haspopup="dialog"
              onClick={() => setActiveSheet('api')}
            >
              API
            </Button>
          </>
        )
      }
      afterInputs={
        activeSurface ? undefined : (
          <Button
            type="button"
            id="pdf"
            disabled={!run || busy}
            onClick={() => void downloadPdf()}
          >
            {run && !run.pdf ? 'Print / PDF' : 'PDF'}
          </Button>
        )
      }
      status={activeSurface ? undefined : status}
      problem={activeSurface ? undefined : problem}
      banner={
        customBanner || urlWarningBanner ? (
          <>
            {customBanner}
            {urlWarningBanner}
          </>
        ) : undefined
      }
      checks={
        activeSurface ? undefined : (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2 text-xs sm:px-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <dl
                id="checks"
                aria-label="Verification status"
                className="flex flex-wrap gap-x-5 gap-y-1"
              >
                {visibleChecks.map(([key, label]) => {
                  const value = run?.checks[key].status;
                  return (
                    <div key={key} className="flex items-baseline gap-1">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd
                        className={
                          value === 'passed'
                            ? 'font-medium text-primary'
                            : value === 'failed'
                              ? 'font-medium text-destructive'
                              : 'text-muted-foreground'
                        }
                      >
                        {checkText(value)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {typeof checksActions === 'function'
                ? checksActions(selected)
                : checksActions}
              {distinctSheetFunctions.length > 0 && (
                <button
                  type="button"
                  data-slot="functions-drawer-trigger"
                  aria-pressed={activeSheet === 'functions'}
                  onClick={() => {
                    setInvocationCopyState(undefined);
                    setActiveSheet((current) =>
                      current === 'functions' ? null : 'functions',
                    );
                  }}
                  className={cn(
                    'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-none border border-border px-2.5 text-xs font-medium transition-colors',
                    activeSheet === 'functions'
                      ? 'bg-muted text-foreground'
                      : 'bg-background text-foreground hover:bg-muted',
                  )}
                >
                  <span>Functions</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {distinctSheetFunctions.length}
                  </span>
                </button>
              )}
            </div>
            <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
              {showSubbarOutline && (
                <SheetOutlineMenu
                  entries={outlineEntries}
                  activeId={activeOutlineId}
                  onSelect={jumpToOutlineSection}
                  buildHref={buildOutlineHref}
                />
              )}
              <div
                data-slot="page-search"
                className={cn(
                  'flex h-7 w-72 max-w-full shrink-0 items-center gap-1 rounded-none border border-input bg-background pl-2 pr-0.5 transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/50 dark:bg-input/30 sm:w-80',
                  !run &&
                    'cursor-not-allowed bg-input/50 opacity-50 dark:bg-input/80',
                )}
              >
                <SearchIcon className="pointer-events-none size-3.5 shrink-0 text-muted-foreground" />
                <Input
                  id="page-search"
                  type="search"
                  value={pageSearchQuery}
                  disabled={!run}
                  onChange={(event) => {
                    setPageSearchQuery(event.currentTarget.value);
                    setPageSearchActiveIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      stepPageSearchMatch(event.shiftKey ? -1 : 1);
                    } else if (event.key === 'Escape' && pageSearchQuery) {
                      event.preventDefault();
                      setPageSearchQuery('');
                      setPageSearchActiveIndex(0);
                    }
                  }}
                  placeholder="Find text or glyph…"
                  aria-label="Find keyword or glyph on page"
                  className="h-full min-w-0 flex-1 border-0 bg-transparent px-0.5 py-0 text-xs focus-visible:border-transparent focus-visible:ring-0 disabled:bg-transparent disabled:opacity-100 dark:bg-transparent dark:disabled:bg-transparent [&::-webkit-search-cancel-button]:hidden"
                />
                {hasPageSearch && (
                  <span
                    id="page-search-count"
                    aria-live="polite"
                    className={cn(
                      'shrink-0 px-0.5 font-mono text-[11px] whitespace-nowrap tabular-nums',
                      pageSearchMatchCount > 0
                        ? 'text-muted-foreground'
                        : 'text-destructive',
                    )}
                  >
                    {displayMatchNumber}/{pageSearchMatchCount}
                  </span>
                )}
                {pageSearchQuery && (
                  <button
                    type="button"
                    aria-label="Clear page search"
                    onClick={() => {
                      setPageSearchQuery('');
                      setPageSearchActiveIndex(0);
                    }}
                    className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <CloseIcon className="size-3" />
                  </button>
                )}
                {hasPageSearch && (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-px shrink-0 bg-border"
                    />
                    <div className="flex shrink-0 items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Previous match"
                        disabled={pageSearchMatchCount === 0}
                        onClick={() => stepPageSearchMatch(-1)}
                      >
                        <ChevronUpIcon className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Next match"
                        disabled={pageSearchMatchCount === 0}
                        onClick={() => stepPageSearchMatch(1)}
                      >
                        <ChevronDownIcon className="size-3.5" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )
      }
      panel={
        activeSurface || activeSheet === null
          ? null
          : activeSheet === 'api'
            ? {
                title: 'API details',
                content: (
                  <section aria-label="Terminal command" className="space-y-3">
                    <fieldset className="grid grid-cols-3 border border-border bg-background/60 p-0.5 text-[11px]">
                      <legend className="sr-only">API endpoint mode</legend>
                      {API_SNIPPET_OPTIONS.map((option) => {
                        const active = apiMode === option.mode;
                        return (
                          <button
                            key={option.mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setApiMode(option.mode)}
                            className={cn(
                              'cursor-pointer px-2 py-1 text-center transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/60',
                              active
                                ? 'bg-muted font-medium text-foreground'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </fieldset>
                    <p className="text-xs text-muted-foreground">
                      {curl.description}
                    </p>
                    <div className="overflow-hidden rounded-md border bg-muted/30">
                      <div className="flex items-center justify-between border-b px-3 py-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          bash · {curl.endpoint}
                        </span>
                        <Button
                          id="copy-curl"
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={curl.kind !== 'ready'}
                          onClick={() => void copyCurl()}
                        >
                          {curl.kind === 'ready' &&
                          copyFeedback?.command === curl.command
                            ? copyFeedback.kind === 'copied'
                              ? 'Copied'
                              : 'Retry copy'
                            : 'Copy'}
                        </Button>
                      </div>
                      <pre
                        id="curl"
                        className="whitespace-pre-wrap break-all px-3 py-4 font-mono text-xs leading-6"
                      >
                        {curl.kind === 'ready'
                          ? curl.fragments.map((fragment, index) => (
                              <span
                                key={`${fragment.kind}-${index}`}
                                data-syntax={fragment.kind}
                                className={syntaxColor[fragment.kind]}
                              >
                                {fragment.text}
                              </span>
                            ))
                          : curl.message}
                      </pre>
                    </div>
                    {curl.kind === 'ready' &&
                      copyFeedback?.command === curl.command &&
                      copyFeedback.kind === 'failed' && (
                        <p role="alert" className="text-xs text-destructive">
                          Copy failed. Select the command to copy it manually.
                        </p>
                      )}
                    <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                      {curl.definitionUrl && (
                        <p>
                          Input schema:{' '}
                          <code className="break-all text-foreground">
                            GET {curl.definitionUrl}
                          </code>
                        </p>
                      )}
                      <p>
                        All routes:{' '}
                        <code className="break-all text-foreground">
                          GET {curl.discoveryUrl}
                        </code>
                      </p>
                    </div>
                  </section>
                ),
              }
            : activeSheet === 'functions'
              ? {
                  title: `Functions (${distinctSheetFunctions.length})`,
                  content: (() => {
                    const inv = activeInvocation;
                    const group = activeInvocationGroup;
                    const link = inv ? resolveInvocationLink?.(inv) : undefined;
                    const peerCalls = group?.calls ?? [];
                    const currentPeerIdx = inv
                      ? Math.max(
                          0,
                          peerCalls.findIndex((c) => c.id === inv.id),
                        )
                      : 0;
                    const stepPeer = (delta: number) => {
                      if (peerCalls.length <= 1) return;
                      const next =
                        peerCalls[
                          (currentPeerIdx + delta + peerCalls.length) %
                            peerCalls.length
                        ];
                      if (!next) return;
                      setSelectedInvocationId(next.id);
                      setInvocationCopyState(undefined);
                      if (next.sectionAnchorId) {
                        jumpToOutlineSection(next.sectionAnchorId);
                      }
                    };
                    return (
                      <section
                        aria-label="Composed functions"
                        className="space-y-4 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 border border-border bg-muted/20 px-3 py-2">
                          <span className="font-sans text-xs text-foreground">
                            Function labels in headings
                          </span>
                          <button
                            type="button"
                            data-slot="functions-headings-toggle"
                            aria-pressed={showFunctionLabels}
                            onClick={() =>
                              setShowFunctionLabels((current) => !current)
                            }
                            className={cn(
                              'inline-flex h-6 cursor-pointer items-center border px-2 font-mono text-[11px] transition-colors',
                              showFunctionLabels
                                ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                                : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                          >
                            {showFunctionLabels ? 'Shown' : 'Hidden'}
                          </button>
                        </div>
                        {inv && (
                          <div className="space-y-3 border border-border bg-muted/20 p-3">
                            <div className="space-y-0.5">
                              <div className="font-medium text-foreground">
                                {link?.shortTitle ?? link?.title ?? inv.label}
                              </div>
                              <div className="break-all font-mono text-[10.5px] text-muted-foreground">
                                {link?.reportId ?? inv.moduleId}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5 font-mono text-[10px] text-muted-foreground">
                              <span className="border border-border bg-background px-1.5 py-0.5">
                                {inv.label}
                              </span>
                              <span className="border border-border bg-background px-1.5 py-0.5">
                                sha256 {inv.sourceHash.slice(0, 8)}
                              </span>
                              {inv.callBindingName && (
                                <span className="border border-border bg-background px-1.5 py-0.5">
                                  {inv.callBindingName}
                                </span>
                              )}
                            </div>
                            {peerCalls.length > 1 && (
                              <div className="flex items-center justify-between border border-border bg-background px-2 py-1 text-[11px]">
                                <span className="font-mono text-muted-foreground">
                                  Call {currentPeerIdx + 1} of{' '}
                                  {peerCalls.length}
                                  {inv.sectionNumber
                                    ? ` (§${inv.sectionNumber})`
                                    : ''}
                                </span>
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => stepPeer(-1)}
                                  >
                                    Prev
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => stepPeer(1)}
                                  >
                                    Next
                                  </Button>
                                </div>
                              </div>
                            )}
                            {Object.keys(inv.inputs).length > 0 && (
                              <div className="space-y-1">
                                <p className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                  Inputs passed to this call
                                </p>
                                <dl className="divide-y divide-border/70 border-y border-border/70 font-mono text-[11px]">
                                  {Object.entries(inv.inputs).map(
                                    ([param, val]) => (
                                      <div
                                        key={param}
                                        className="flex items-baseline justify-between gap-2 py-1"
                                      >
                                        <dt className="min-w-0 truncate text-muted-foreground">
                                          {param}
                                        </dt>
                                        <dd className="shrink-0 font-medium text-foreground tabular-nums">
                                          {Number.isInteger(val)
                                            ? String(val)
                                            : Number(val.toPrecision(6))}
                                        </dd>
                                      </div>
                                    ),
                                  )}
                                </dl>
                              </div>
                            )}
                            {link?.reportId && (
                              <div className="flex flex-col gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openInvocationStandalone(inv)}
                                  className="w-full justify-between"
                                >
                                  <span>Open standalone with inputs</span>
                                  <span aria-hidden="true">→</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void copyInvocationCurl(inv)}
                                  className="w-full justify-between"
                                >
                                  <span>
                                    {invocationCopyState === 'copied'
                                      ? 'Copied API curl'
                                      : invocationCopyState === 'failed'
                                        ? 'Copy failed'
                                        : 'Copy standalone API curl'}
                                  </span>
                                  <span className="font-mono text-[10px]">
                                    POST
                                  </span>
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="space-y-1.5">
                          <p className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            All reused functions ({distinctSheetFunctions.length}{' '}
                            functions, {sheetInvocations.length} calls)
                          </p>
                          <ul className="divide-y divide-border/70 border-y border-border/70">
                            {distinctSheetFunctions.map((fnGroup) => {
                              const firstCall = fnGroup.calls[0];
                              const fnLink = firstCall
                                ? resolveInvocationLink?.(firstCall)
                                : undefined;
                              const isSelected =
                                activeInvocation?.moduleId ===
                                  fnGroup.moduleId &&
                                activeInvocation?.function === fnGroup.function;
                              return (
                                <li key={fnGroup.key}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!firstCall) return;
                                      setSelectedInvocationId(firstCall.id);
                                      setInvocationCopyState(undefined);
                                      if (firstCall.sectionAnchorId) {
                                        jumpToOutlineSection(
                                          firstCall.sectionAnchorId,
                                        );
                                      }
                                    }}
                                    className={cn(
                                      'flex w-full cursor-pointer items-baseline justify-between gap-2 px-1.5 py-1.5 text-left transition-colors hover:bg-muted/60',
                                      isSelected &&
                                        'bg-primary/5 font-medium text-primary',
                                    )}
                                  >
                                    <span className="min-w-0">
                                      <span className="block truncate">
                                        {fnLink?.shortTitle ?? fnGroup.label}
                                      </span>
                                      <span className="block truncate font-mono text-[10px] text-muted-foreground">
                                        {fnGroup.label}
                                      </span>
                                    </span>
                                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                                      {fnGroup.calls.length}x
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      </section>
                    );
                  })(),
                }
              : {
                  title: 'Inputs',
                content: (
                  <>
                    {renderInputToolbar &&
                      definition &&
                      selected &&
                      renderInputToolbar({
                        reportId: selected.id,
                        report: selected,
                        definition,
                        values,
                        busy,
                        applyInputs,
                      })}
                    <WorkspaceInputs
                      fields={definition?.inputs ?? []}
                      values={values}
                      onEdit={edit}
                      onCalculate={onSubmit}
                      disabled={!definition}
                      busy={busy}
                    />
                    <a
                      id="evidence"
                      hidden={
                        !run ||
                        busy ||
                        (run.pdf !== undefined &&
                          run.checks.rendering.status === 'not_applicable')
                      }
                      className="text-xs text-muted-foreground underline [hidden]:hidden"
                      href={
                        run && selected
                          ? resolveApiAsset(base, run.evidence)
                          : undefined
                      }
                      download
                    >
                      Download evidence
                    </a>
                  </>
                ),
              }
      }
    >
      {activeSurface ? (
        activeSurface.renderMain()
      ) : (
        <ReportPreview
          htmlUrl={run ? resolveApiAsset(base, run.html) : undefined}
          title={selected?.title}
          loading={busy}
          onLoadingChange={setPreviewLoading}
          iframeRef={previewIframeRef}
          searchQuery={pageSearchQuery}
          activeMatchIndex={pageSearchActiveIndex}
          onSearchMatchCountChange={(count) => {
            setPageSearchMatchCount(count);
            setPageSearchActiveIndex((current) =>
              count === 0 ? 0 : current % count,
            );
          }}
          onOutlineChange={setOutlineEntries}
          onActiveOutlineIdChange={setActiveOutlineId}
          onAnchorSelect={handlePreviewAnchorSelect}
          scrollTarget={outlineScrollTarget}
          showFunctionLabels={showFunctionLabels}
          activeInvocationId={
            activeSheet === 'functions' ? activeInvocation?.id : undefined
          }
          activeInvocationModule={
            activeSheet === 'functions' ? activeInvocation?.moduleId : undefined
          }
          buildInvocationHref={
            resolveInvocationLink ? buildInvocationHref : undefined
          }
          onInvocationsChange={setSheetInvocations}
          onSelectInvocation={handleSelectInvocation}
          onOpenInvocation={handleOpenInvocationById}
        />
      )}
    </CalculationWorkspace>
  );
}
