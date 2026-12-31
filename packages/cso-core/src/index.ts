// ---------------------------------------------------------------------------
// Sheet model
// ---------------------------------------------------------------------------
export {
  SheetDocumentSchema,
  SheetLiteralSchema,
  SheetSectionItemSchema,
  SheetSectionSchema,
  SheetSymbolSchema,
  SheetValueNodeSchema,
  SheetValueTreeSchema,
  type SheetDocument,
  type SheetLiteral,
  type SheetSection,
  type SheetSectionItem,
  type SheetSymbol,
  type SheetValueNode,
  type SheetValueTree,
} from './sheet-model/schema.ts';

export {
  getFunctionBinaryOperatorById,
  getFunctionSpec,
  getValueFunctionGlyph,
  sheetFunctionSpecs,
  sheetFunctionSpecsById,
  supportedValueFunctionIds,
  SheetOperatorAssociativity,
  SheetOperatorPriority,
  type SheetBinaryOperator,
  type SheetFunctionPlaintextKind,
  type SheetFunctionSpec,
} from './sheet-model/functions.ts';

export {
  formatPlaintextNumber,
  formatValueTreePlaintext,
  type PlaintextFormatOptions,
} from './sheet-model/plaintext.ts';

export { deriveGlyphCodeName } from './sheet-model/glyphCodeName.ts';

export {
  getRootSectionItems,
  getSymbolById,
  getValueNodeByKey,
  getValueNodeByKeyOrUndefined,
  type SheetRenderableItem,
} from './sheet-model/selectors.ts';

export {
  emptyLiteral,
  isSheetLiteralEmpty,
  sheetLiteralToDisplayString,
} from './sheet-model/literals.ts';

// ---------------------------------------------------------------------------
// Notation
// ---------------------------------------------------------------------------
export { notationIdentity } from './notation/identity.ts';
export { parseNotation } from './notation/parse.ts';
export type {
  NotationDiagnostic,
  NotationExpression,
  NotationNode,
  NotationParseDiagnosticCode,
  NotationParseResult,
} from './notation/types.ts';

// ---------------------------------------------------------------------------
// Calculation source (CSO)
// ---------------------------------------------------------------------------
export {
  CalculationSourceDetachedItemSchema,
  CalculationSourceFunctionArgSchema,
  CalculationSourceFunctionSpecSchema,
  CalculationSourceLiteralSchema,
  CalculationSourceObjectSchema,
  CalculationSourcePreservedEntitySchema,
  CalculationSourceRootNodeSchema,
  CalculationSourceSectionItemSchema,
  CalculationSourceSectionSchema,
  CalculationSourceSymbolReferenceSchema,
  CalculationSourceSymbolSchema,
  CalculationSourceValueNodeSchema,
  CalculationSourceValueTreeSchema,
  type CalculationSourceDetachedItem,
  type CalculationSourceFunctionArg,
  type CalculationSourceFunctionSpec,
  type CalculationSourceLiteral,
  type CalculationSourceObject,
  type CalculationSourceSection,
  type CalculationSourceSectionItem,
  type CalculationSourceSymbol,
  type CalculationSourceValueNode,
  type CalculationSourceValueTree,
} from './calculation-source/object-schema.ts';

export {
  CalculationSourceValidationError,
  parseCalculationSourceJson,
  safeParseCalculationSourceJson,
  type SafeParseCalculationSourceJsonResult,
} from './calculation-source/parse.ts';

export {
  createSheetFromCalculationSourceJson,
  createSheetFromCalculationSourceObject,
} from './calculation-source/to-sheet.ts';

// ---------------------------------------------------------------------------
// Value-tree JSON
// ---------------------------------------------------------------------------
export {
  ValueTreeJsonValidationError,
  parseValueTreeJson,
  safeParseValueTreeJson,
  type SafeParseValueTreeJsonResult,
} from './value-tree-json/parse.ts';

export {
  ValueTreeJsonDocumentSchema,
  ValueTreeJsonLiteralSchema,
  ValueTreeJsonNodeSchema,
  ValueTreeJsonSectionSchema,
  ValueTreeJsonSymbolSchema,
} from './value-tree-json/schema.ts';

export {
  createCalculationFromValueTreeDocument,
  createCalculationFromValueTreeJson,
  createSheetFromValueTreeDocument,
  createSheetFromValueTreeJson,
  type Calculation,
  type CalculationOptions,
  type ValueTreeSheet,
  type ValueTreeSheetDiagnostics,
  type ValueTreeSheetOptions,
} from './value-tree-json/to-sheet.ts';

export type {
  ValueTreeJsonDocument,
  ValueTreeJsonDocumentInput,
  ValueTreeJsonLiteral,
  ValueTreeJsonNode,
  ValueTreeJsonSection,
  ValueTreeJsonSymbol,
} from './value-tree-json/types.ts';

// ---------------------------------------------------------------------------
// Python export
// ---------------------------------------------------------------------------
export {
  createPythonFromCalculation,
  createPythonFromSheetDocument,
  createPythonFromValueTreeJson,
  type PythonExportOptions,
  type PythonFromValueTreeJsonOptions,
} from './python/to-python.ts';

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------
export type { NumericKind } from './contracts/numbers.ts';

export {
  InputBoundsSchema,
  InputChoiceSchema,
  addInputBoundsIssues,
  boundsEqual,
  boundsImplies,
  formatBoundValue,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
  type InputBounds,
  type InputChoice,
} from './contracts/input-parameter.ts';

export {
  ConditionalDisplaySchema,
  compactGlyphScope,
  scopedGlyph,
  symbolDisplayIdentity,
  type ConditionalDisplay,
} from './contracts/glyphs.ts';

export {
  AssetRecordSchema,
  CheckNameSchema,
  ComparisonPurposeSchema,
  ComparisonRuleSchema,
  ComparisonSchema,
  DiagnosticSchema,
  DiagnosticStageSchema,
  ExecutionBindingSchema,
  HashSchema,
  ModuleIdSchema,
  NUMERIC_POLICY_ID,
  NodeAddressSchema,
  ProvenanceSchema,
  PythonIdentifierSchema,
  ResolvedInputsSchema,
  SourceManifestEntrySchema,
  SourceManifestSchema,
  SourceSpanSchema,
  SupportedNumberSchema,
  VersionsSchema,
  contractIssuesToDiagnostics,
  executionBindingKey,
  namespacedId,
  serializeSourceManifest,
  sourceClosureHash,
  type AssetRecord,
  type CheckName,
  type Comparison,
  type ComparisonPurpose,
  type ComparisonRule,
  type Diagnostic,
  type DiagnosticStage,
  type ExecutionBinding,
  type NodeAddress,
  type Provenance,
  type ResolvedInputs,
  type ScaleAwareComparison,
  type SourceManifest,
  type SourceManifestEntry,
  type SourceSpan,
  type Versions,
} from './contracts/common.ts';

export {
  AuthoringEvidenceSchema,
  type AuthoringEvidence,
} from './contracts/authoring.ts';

export {
  CalculationDefinitionResponseSchema,
  CalculationDefinitionSchema,
  type CalculationDefinition,
  type CalculationDefinitionResponse,
} from './contracts/definition.ts';

export {
  ExecutionPayloadSchema,
  ExecutionResponseSchema,
  GivenSourceSchema,
  InputBindingSchema,
  InvocationSchema,
  OperationObservationSchema,
  SymbolDefinitionSchema,
  SymbolObservationSchema,
  executionBindingFrom,
  type EngineeringCheck,
  type ExecutionPayload,
  type ExecutionResponse,
  type GivenSource,
  type InputBinding,
  type Invocation,
  type MethodContentItem,
  type MethodHelperRecord,
  type OperationObservation,
  type SymbolDefinition,
  type SymbolObservation,
} from './contracts/execution.ts';

export {
  BoundReferenceCaseSchema,
  ExternalOutputReferenceCaseSchema,
  ExternalReferenceBindingSchema,
  LegacyReferenceCaseSchema,
  ReferenceBindingSchema,
  ReferenceCaseSchema,
  ReferenceCasesSchema,
  ReferenceFileSchema,
  ReferenceToleranceSchema,
  VerifyExecutionInputSchema,
  externalReferenceBindingFrom,
  referenceBindingKey,
  referenceMatchesExecution,
  referenceSourceBindingFrom,
  type BoundReferenceCase,
  type ExternalOutputReferenceCase,
  type ExternalReferenceBinding,
  type ReferenceBinding,
  type ReferenceCase,
  type ReferenceFile,
  type ReferenceTolerance,
  type VerifyExecution,
  type VerifyExecutionInput,
} from './contracts/reference.ts';

export {
  CheckSchema,
  CommandReportSchema,
  InspectionEvidenceSchema,
  NumericPolicySchema,
  VerificationReportSchema,
  type Check,
  type CommandReport,
  type InspectionEvidence,
  type NumericPolicy,
  type ScaleAwareNumericPolicy,
  type VerificationReport,
} from './contracts/reports.ts';
export {
  BatchRowDeltaSchema,
  BatchRowEntryDeltaSchema,
  BatchRowExternalCallDeltaSchema,
  BatchRowExternalQuantityDeltaSchema,
  BatchRowInvocationDeltaSchema,
  BatchRowNodeResultDeltaSchema,
  BatchRowObservationDeltaSchema,
  BatchRowOutputDeltaSchema,
  BatchRowSymbolLiteralDeltaSchema,
  BatchRowSymbolResultDeltaSchema,
  PackedBatchRowDeltaSchema,
  PackedExternalCallDeltaSchema,
  type BatchRowDelta,
  type BatchRowEntryDelta,
  type BatchRowExternalCallDelta,
  type BatchRowExternalQuantityDelta,
  type BatchRowInvocationDelta,
  type BatchRowNodeResultDelta,
  type BatchRowObservationDelta,
  type BatchRowOutputDelta,
  type BatchRowSymbolLiteralDelta,
  type BatchRowSymbolResultDelta,
  type PackedBatchRowDelta,
  type PackedExternalCallDelta,
} from './contracts/batch.ts';

export {
  PreparedOutcomeRowSchema,
  type PreparedOutcomeRow,
} from './contracts/table-outcomes.ts';

export {
  BoundPreparedDocumentSchema,
  HistoricalReviewSchema,
  LegacyAssetManifestSchema,
  PreparedContextFieldSchema,
  PreparedContextValueSchema,
  PreparedDocumentItemSchema,
  PreparedDocumentSchema,
  PreparedDocumentSectionSchema,
  PreparedFunctionIdentitySchema,
  PreparedInheritedBoundSchema,
  ResolvedAssetSchema,
  functionIdentityFrom,
  type BoundPreparedDocument,
  type HistoricalReview,
  type LegacyAssetManifest,
  type PreparedContextField,
  type PreparedContextValue,
  type PreparedDocument,
  type PreparedDocumentItem,
  type PreparedDocumentSection,
  type PreparedFunctionIdentity,
  type PreparedInheritedBound,
  type PreparedInvocation,
  type PreparedMethodContent,
  type PreparedMethodHelper,
  type ResolvedAsset,
} from './contracts/document.ts';

export {
  CatalogReportListSchema,
  CatalogReportSummarySchema,
  ReportIdSchema,
  ReportKindSchema,
  ReportManifestEntrySchema,
  ReportManifestSchema,
  toCatalogReportSummary,
  type CatalogReportList,
  type CatalogReportSummary,
  type ReportKind,
  type ReportManifest,
  type ReportManifestEntry,
} from './contracts/project-manifest.ts';

export {
  ArtifactCollectionSchema,
  ArtifactManifestSchema,
  ArtifactPlanSchema,
  ArtifactReportSchema,
  type ArtifactCollection,
  type ArtifactFormula,
  type ArtifactPlan,
  type ArtifactReport,
} from './contracts/artifact.ts';

export {
  RunStepApplicabilitySchema,
  RunStepCheckSchema,
  RunStepEngineeringCheckSchema,
  RunStepInputSchema,
  RunStepItemSchema,
  RunStepOutputSchema,
  RunStepSectionSchema,
  RunStepsChecksSchema,
  RunStepsSchema,
  type RunStepApplicability,
  type RunStepCheck,
  type RunStepEngineeringCheck,
  type RunStepInput,
  type RunStepItem,
  type RunStepMethodContent,
  type RunStepMethodHelper,
  type RunStepOutput,
  type RunStepSection,
  type RunSteps,
  type RunStepsChecks,
} from './contracts/run-steps.ts';

// ---------------------------------------------------------------------------
// Semantics & verification
// ---------------------------------------------------------------------------
export {
  compareNumbers,
  numericPolicy,
  type CompareNumbersOptions,
  type CompareNumbersResult,
} from './semantics/numeric.ts';

export {
  collectSheetSymbolDependencies,
  referencedSymbolIds,
  reproduceBranches,
  reproduceSheetBranches,
  usedSymbolIds,
  type FormulaNode,
  type ReproducedBranch,
  type SheetSymbolDependencies,
} from './semantics/branches.ts';

export {
  applicabilityConditionKey,
  deriveApplicability,
  type ApplicabilityReason,
} from './semantics/applicability.ts';

export { methodInvocationBindings } from './semantics/method-bindings.ts';
export { tableOutcomeRows } from './semantics/table-outcomes.ts';

export {
  parseExecutionResponse,
  prepareExecutionVerifier,
  verifyExecution,
  type PrepareExecutionVerifierOptions,
  type PreparedExecutionVerifier,
} from './verification/verify.ts';

export {
  evaluateArtifactPlan,
  type ArtifactEvaluation,
} from './verification/artifact.ts';

export {
  projectRunSteps,
  type ProjectRunStepsOptions,
} from './verification/run-steps.ts';

// ---------------------------------------------------------------------------
// Document preparation
// ---------------------------------------------------------------------------
export {
  DocumentPreparationError,
  prepareExecutionDocument,
  prepareLegacyDocument,
  type PrepareExecutionDocumentOptions,
  type PrepareLegacyDocumentOptions,
} from './preparation/prepare-document.ts';

export { tableCaseQualifier } from './preparation/table-case-notation.ts';

export {
  createSheetFromPreparedDocument,
  createSheetFromSourceSymbols,
  type CreateSheetFromSourceSymbolsOptions,
} from './preparation/sheet-builder.ts';

// ---------------------------------------------------------------------------
// Shared utilities
// ---------------------------------------------------------------------------
export { assertNever } from './shared/assertNever.ts';
export { formatNumerical, groupThousands } from './shared/formatNumerical.ts';
