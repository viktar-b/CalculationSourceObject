'use client';

export {
  API_SNIPPET_OPTIONS,
  type ApiSnippetMode,
  type ApiSnippetOption,
  type ApiSnippetPreview,
  type BuildApiSnippetOptions,
  buildApiSnippet,
  buildCalculationRequestBody,
  inputJsonToken,
  numericJson,
  reportApiPath,
  type ShellFragment,
} from './api-snippets.ts';
export {
  CalculationApp,
  type CalculationAppProps,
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
  KEY_RESULTS_OUTLINE_ID,
  type OutlinePosition,
  type SheetOutlineEntry,
  extractSheetOutline,
  findOutlineTarget,
  resolveActiveOutlineId,
} from './sheet-outline.ts';
export {
  SheetOutlineMenu,
  SheetOutlineRail,
  type SheetOutlineProps,
  type SheetOutlineRailProps,
} from './SheetOutline.tsx';
export {
  WorkspaceCommandPalette,
  type WorkspaceCommandPaletteProps,
  WorkspaceSidebar,
  type WorkspaceSidebarProps,
} from './WorkspaceNavigator.tsx';
