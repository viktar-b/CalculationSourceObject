'use client';

export {
  API_SNIPPET_OPTIONS,
  type ApiSnippetMode,
  type ApiSnippetOption,
  type ApiSnippetPreview,
  type BuildApiSnippetOptions,
  buildApiSnippet,
  type ShellFragment,
} from './api-snippets.ts';
export {
  CalculationApp,
  type CalculationAppCommittedInputsContext,
  type CalculationAppDefaultInputContext,
  type CalculationAppInputToolbarContext,
  type CalculationAppInvocationLink,
  type CalculationAppProps,
  type CalculationAppReportRequest,
} from './CalculationApp.tsx';
export {
  CalculationWorkspace,
  type CalculationWorkspaceProps,
  WorkspaceEmpty,
  type WorkspaceInputBounds,
  type WorkspaceInputChoice,
  type WorkspaceInputField,
  WorkspaceInputs,
  type WorkspaceInputsProps,
  WorkspaceReportMenu,
  type WorkspaceReportMenuProps,
} from './CalculationWorkspace.tsx';
export {
  applyQueryInputOverrides,
  diffInputValuesFromDefaults,
  type QueryInputOverrideIssue,
  type QueryInputOverrideReason,
  type QueryInputOverrideResult,
} from './inputs.ts';
export {
  DEFAULT_GROUP_ID,
  effectiveReportKind,
  filterAndGroupReports,
  formatGroupLabel,
  hasMixedReportKinds,
  matchesReportQuery,
  type ReportGroup,
  type ReportKindFilter,
  type ResolvedNavigationMode,
  readReportIdFromHash,
  reportHashHref,
  reportSearchableText,
  resolveNavigationMode,
  SIDEBAR_REPORT_THRESHOLD,
  type WorkspaceNavigationMode,
  type WorkspaceReportItem,
} from './navigation.ts';
export {
  applyPageSearchHighlights,
  clearPageSearchHighlights,
  extractMathForms,
  matchesMathForms,
  type NormalizedSearchQuery,
  normalizePageSearchQuery,
  setActivePageSearchMatch,
} from './page-search.ts';
export {
  ReportPreview,
  type ReportPreviewProps,
  type ReportPreviewScrollTarget,
} from './ReportPreview.tsx';
export {
  type HashWorkspaceRouterOptions,
  type PathWorkspaceRouterCodec,
  type PathWorkspaceRouterOptions,
  useHashWorkspaceRouter,
  usePathWorkspaceRouter,
  type WorkspaceLocation,
  type WorkspaceNavigateOptions,
  type WorkspaceReportLocation,
  type WorkspaceRouter,
  type WorkspaceSurfaceLocation,
  type WorkspaceUrlParts,
} from './router.ts';
export {
  areWorkspaceInputsAllDefault,
  type BoundedLruCache,
  buildWorkspaceDefinitionCacheKey,
  buildWorkspaceResolveRunUrl,
  buildWorkspaceRunCacheKey,
  clearWorkspaceCaches,
  createBoundedLruCache,
  DEFAULT_MAX_RESOLVE_URL_LENGTH,
  type WorkspaceCachedPreviewHtml,
  type WorkspaceCachedRun,
} from './run-cache.ts';
export {
  SheetOutlineMenu,
  type SheetOutlineProps,
  SheetOutlineRail,
  type SheetOutlineRailProps,
} from './SheetOutline.tsx';
export {
  extractSheetOutline,
  findOutlineTarget,
  KEY_RESULTS_OUTLINE_ID,
  type OutlinePosition,
  resolveActiveOutlineId,
  type SheetInvocationEntry,
  type SheetOutlineEntry,
} from './sheet-outline.ts';
export {
  type WorkspaceNavGroup,
  type WorkspaceNavItem,
  type WorkspaceNavSearchGroup,
  type WorkspaceNavSearchResult,
  type WorkspaceNavSection,
  type WorkspaceNavTreeSection,
  type WorkspaceReportsNavSection,
  WorkspaceSidebar,
  type WorkspaceSidebarProps,
  type WorkspaceSurfaceNavSection,
  type WorkspaceSurfaceSidebarContext,
} from './WorkspaceNavigator.tsx';
