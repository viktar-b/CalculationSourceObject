// biome-ignore lint/performance/noBarrelFile: Public package entrypoint.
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
  PlaintextPrecedence,
  type PlaintextFormatOptions,
} from './sheet-model/plaintext.ts';

export { deriveGlyphCodeName } from './sheet-model/glyphCodeName.ts';

export {
  ValueTreeJsonValidationError,
  parseValueTreeJson,
  safeParseValueTreeJson,
  type SafeParseValueTreeJsonResult,
} from './value-tree-json/parse.ts';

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

export {
  createPythonFromCalculation,
  createPythonFromSheetDocument,
  createPythonFromValueTreeJson,
  type PythonExportOptions,
  type PythonFromValueTreeJsonOptions,
} from './python/to-python.ts';

export {
  ValueTreeJsonDocumentSchema,
  ValueTreeJsonLiteralSchema,
  ValueTreeJsonNodeSchema,
  ValueTreeJsonSectionSchema,
  ValueTreeJsonSymbolSchema,
} from './value-tree-json/schema.ts';

export {
  CalculationSourceObjectSchema,
  CalculationSourceDetachedItemSchema,
  CalculationSourceFunctionArgSchema,
  CalculationSourceFunctionSpecSchema,
  CalculationSourceLiteralSchema,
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
  type CalculationSourceObject,
  type CalculationSourceLiteral,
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
  createSheetFromCalculationSourceObject,
  createSheetFromCalculationSourceJson,
} from './calculation-source/to-sheet.ts';

export type {
  ValueTreeJsonDocument,
  ValueTreeJsonDocumentInput,
  ValueTreeJsonLiteral,
  ValueTreeJsonNode,
  ValueTreeJsonSection,
  ValueTreeJsonSymbol,
} from './value-tree-json/types.ts';

export {
  getRootSectionItems,
  getValueNodeByKey,
  getValueNodeByKeyOrUndefined,
  getSymbolById,
  type SheetRenderableItem,
} from './sheet-model/selectors.ts';
export {
  emptyLiteral,
  isSheetLiteralEmpty,
  sheetLiteralToDisplayString,
} from './sheet-model/literals.ts';
export { assertNever } from './shared/assertNever.ts';
export { formatNumerical, groupThousands } from './shared/formatNumerical.ts';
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
export { notationIdentity } from './notation/identity.ts';
export { parseNotation } from './notation/parse.ts';
export type {
  NotationDiagnostic,
  NotationExpression,
  NotationNode,
  NotationParseDiagnosticCode,
  NotationParseResult,
} from './notation/types.ts';

export {
  NUMERIC_POLICY_ID,
  type Comparison,
  type ComparisonPurpose,
  type ComparisonRule,
  type ScaleAwareComparison,
  type DiagnosticStage,
  type CheckName,
  type SourceManifest,
  ExecutionBindingSchema,
  executionBindingKey,
  type ExecutionBinding,
  AssetRecordSchema,
  CheckNameSchema,
  ComparisonPurposeSchema,
  ComparisonRuleSchema,
  ComparisonSchema,
  DiagnosticSchema,
  DiagnosticStageSchema,
  HashSchema,
  ModuleIdSchema,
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
  namespacedId,
  serializeSourceManifest,
  sourceClosureHash,
  type AssetRecord,
  type Diagnostic,
  type NodeAddress,
  type Provenance,
  type ResolvedInputs,
  type SourceManifestEntry,
  type SourceSpan,
  type Versions,
} from './contracts/common.ts';
export {
  executionBindingFrom,
  ExecutionPayloadSchema,
  ExecutionResponseSchema,
  GivenSourceSchema,
  InputBindingSchema,
  InvocationSchema,
  OperationObservationSchema,
  SymbolDefinitionSchema,
  SymbolObservationSchema,
  type ExecutionPayload,
  type ExecutionResponse,
  type EngineeringCheck,
  type MethodContentItem,
  type MethodHelperRecord,
  type GivenSource,
  type InputBinding,
  type Invocation,
  type OperationObservation,
  type SymbolDefinition,
  type SymbolObservation,
} from './contracts/execution.ts';
export {
  BoundReferenceCaseSchema,
  ReferenceBindingSchema,
  ExternalReferenceBindingSchema,
  ExternalOutputReferenceCaseSchema,
  LegacyReferenceCaseSchema,
  ReferenceCaseSchema,
  ReferenceCasesSchema,
  ReferenceFileSchema,
  ReferenceToleranceSchema,
  VerifyExecutionInputSchema,
  referenceBindingKey,
  referenceSourceBindingFrom,
  externalReferenceBindingFrom,
  referenceMatchesExecution,
  type BoundReferenceCase,
  type ReferenceBinding,
  type ExternalReferenceBinding,
  type ExternalOutputReferenceCase,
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
  BoundPreparedDocumentSchema,
  type BoundPreparedDocument,
  HistoricalReviewSchema,
  LegacyAssetManifestSchema,
  PreparedContextValueSchema,
  PreparedContextFieldSchema,
  type PreparedContextValue,
  type PreparedContextField,
  PreparedDocumentItemSchema,
  PreparedDocumentSchema,
  PreparedFunctionIdentitySchema,
  functionIdentityFrom,
  type PreparedFunctionIdentity,
  PreparedDocumentSectionSchema,
  PreparedInheritedBoundSchema,
  ResolvedAssetSchema,
  type HistoricalReview,
  type LegacyAssetManifest,
  type PreparedDocument,
  type PreparedDocumentItem,
  type PreparedInheritedBound,
  type PreparedMethodContent,
  type PreparedMethodHelper,
  type PreparedDocumentSection,
  type ResolvedAsset,
} from './contracts/document.ts';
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
} from './contracts/batch.ts';
export {
  parseExecutionResponse,
  prepareExecutionVerifier,
  verifyExecution,
  type PrepareExecutionVerifierOptions,
  type PreparedExecutionVerifier,
} from './verification/verify.ts';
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
  deriveApplicability,
  type ApplicabilityReason,
} from './semantics/applicability.ts';
export {
  compareNumbers,
  numericPolicy,
  type CompareNumbersOptions,
  type CompareNumbersResult,
} from './semantics/numeric.ts';

export {
  AuthoringEvidenceSchema,
  type AuthoringEvidence,
} from './contracts/authoring.ts';
export {
  CalculationDefinitionSchema,
  CalculationDefinitionResponseSchema,
  type CalculationDefinition,
  type CalculationDefinitionResponse,
} from './contracts/definition.ts';

export { methodInvocationBindings } from './semantics/method-bindings.ts';

export { tableOutcomeRows } from './semantics/table-outcomes.ts';
export {
  PreparedOutcomeRowSchema,
  type PreparedOutcomeRow,
} from './contracts/table-outcomes.ts';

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

export {
  CatalogReportListSchema,
  CatalogReportSummarySchema,
  ReportIdSchema,
  ReportKindSchema,
  ReportManifestEntrySchema,
  ReportManifestSchema,
  toCatalogReportSummary,
  uniqueReportIds,
  type CatalogReportList,
  type CatalogReportSummary,
  type ReportKind,
  type ReportManifest,
  type ReportManifestEntry,
} from './contracts/project-manifest.ts';
export {
  ArtifactPlanSchema,
  ArtifactManifestSchema,
  ArtifactReportSchema,
  ArtifactCollectionSchema,
  type ArtifactPlan,
  type ArtifactReport,
  type ArtifactCollection,
  type ArtifactFormula,
} from './contracts/artifact.ts';
export {
  evaluateArtifactPlan,
  type ArtifactEvaluation,
} from './verification/artifact.ts';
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
export {
  projectRunSteps,
  type ProjectRunStepsOptions,
} from './verification/run-steps.ts';
