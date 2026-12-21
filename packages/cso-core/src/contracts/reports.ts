import { z } from 'zod';
import {
  DEFAULT_RELATIVE_TOLERANCE,
  type Diagnostic,
  DiagnosticSchema,
  ExecutionBindingSchema,
  HashSchema,
  NUMERIC_POLICY_ID,
  NonemptyStringSchema,
  ProvenanceSchema,
  VersionsSchema,
} from './common.ts';

function reportIssue(
  ctx: z.RefinementCtx,
  path: PropertyKey[],
  diagnosticCode: string,
  message: string,
) {
  ctx.addIssue({ code: 'custom', path, message, params: { diagnosticCode } });
}

const CountsSchema = z
  .strictObject({
    checked: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    passed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    failed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .superRefine((counts, ctx) => {
    if (counts.checked !== counts.passed + counts.failed) {
      reportIssue(
        ctx,
        ['checked'],
        'REPORT_COUNT_MISMATCH',
        'Checked count must equal passed plus failed.',
      );
    }
  });

export const CheckSchema = z
  .strictObject({
    status: z.enum(['passed', 'failed', 'not_applicable']),
    counts: CountsSchema.optional(),
    cacheCounts: CountsSchema.optional(),
  })
  .superRefine((check, ctx) => {
    const counts = [check.counts, check.cacheCounts].filter(
      (value) => value !== undefined,
    );
    if (
      check.status === 'not_applicable' &&
      counts.some((value) => value.checked !== 0)
    ) {
      reportIssue(
        ctx,
        ['status'],
        'REPORT_CHECK_STATUS_MISMATCH',
        'A check that did not apply cannot count comparisons.',
      );
    }
    if (check.status === 'passed' && counts.some((value) => value.failed > 0)) {
      reportIssue(
        ctx,
        ['status'],
        'REPORT_CHECK_STATUS_MISMATCH',
        'A passed check cannot contain failed comparisons.',
      );
    }
    if (
      check.status === 'passed' &&
      counts.length > 0 &&
      counts.every((value) => value.checked === 0)
    ) {
      reportIssue(
        ctx,
        ['status'],
        'REPORT_EMPTY_CHECK_PASSED',
        'An empty comparison category must be not_applicable.',
      );
    }
    if (
      check.status === 'failed' &&
      counts.length > 0 &&
      counts.every((value) => value.failed === 0)
    ) {
      reportIssue(
        ctx,
        ['status'],
        'REPORT_CHECK_STATUS_MISMATCH',
        'A failed comparison check must count a failure.',
      );
    }
  });
export type Check = z.infer<typeof CheckSchema>;

const LegacyNumericPolicySchema = z.strictObject({
  policy: z.undefined().optional(),
  absoluteTolerance: z.literal(1e-9),
  relativeTolerance: z.literal(1e-12),
  numberDomain: z.enum([
    'finite-real-safe-integer',
    'finite-real-typed-safe-integer',
  ]),
});

const ScaleAwareNumericPolicySchema = z.strictObject({
  policy: z.literal(NUMERIC_POLICY_ID),
  absoluteTolerance: z.literal(0).refine((value) => !Object.is(value, -0), {
    message: 'Expected zero without negative zero',
    params: { diagnosticCode: 'NEGATIVE_ZERO_NOT_ALLOWED' },
  }),
  relativeTolerance: z.literal(DEFAULT_RELATIVE_TOLERANCE),
  numberDomain: z.literal('finite-real-typed-safe-integer'),
  exactIntegerPair: z.literal(true),
  signedZeroEqual: z.literal(true),
  cancellationScale: z.literal('additive-operand-magnitude'),
});

export type ScaleAwareNumericPolicy = z.infer<
  typeof ScaleAwareNumericPolicySchema
>;

export const NumericPolicySchema = z
  .discriminatedUnion('policy', [
    LegacyNumericPolicySchema,
    ScaleAwareNumericPolicySchema,
  ])
  .superRefine((policy, ctx) => {
    if (policy.policy === undefined && Object.hasOwn(policy, 'policy')) {
      reportIssue(
        ctx,
        ['policy'],
        'REPORT_NUMERIC_POLICY_INVALID',
        'Legacy numeric policy must omit the policy field.',
      );
    }
  });
export type NumericPolicy = z.infer<typeof NumericPolicySchema>;

const VerificationChecksSchema = z.strictObject({
  executionValidity: CheckSchema,
  inputConsistency: CheckSchema,
  constantConsistency: CheckSchema,
  formulaConsistency: CheckSchema,
  externalResultConsistency: CheckSchema.optional(),
  outputConsistency: CheckSchema.optional(),
  sourceToDocumentConsistency: CheckSchema,
  independentReferenceAgreement: CheckSchema,
});

type VerificationChecks = z.infer<typeof VerificationChecksSchema>;

function verificationPassed(checks: VerificationChecks) {
  return (
    checks.sourceToDocumentConsistency.status === 'passed' &&
    checks.independentReferenceAgreement.status !== 'failed'
  );
}

function validateVerificationChecks(
  checks: VerificationChecks,
  ctx: z.RefinementCtx,
) {
  const categories = [
    'inputConsistency',
    'constantConsistency',
    'formulaConsistency',
  ] as const;
  const prerequisiteChecks = [
    checks.executionValidity,
    ...(checks.outputConsistency ? [checks.outputConsistency] : []),
    ...(checks.externalResultConsistency
      ? [checks.externalResultConsistency]
      : []),
    ...categories.map((key) => checks[key]),
  ];
  const expectedStatus = prerequisiteChecks.some(
    (check) => check.status === 'failed',
  )
    ? 'failed'
    : checks.executionValidity.status === 'passed'
      ? 'passed'
      : 'not_applicable';
  if (checks.sourceToDocumentConsistency.status !== expectedStatus) {
    reportIssue(
      ctx,
      ['checks', 'sourceToDocumentConsistency', 'status'],
      'REPORT_SOURCE_SUMMARY_MISMATCH',
      'Source consistency must summarize execution, input, constant and formula checks.',
    );
  }
  const output = checks.outputConsistency;
  if (output) {
    if (
      (checks.executionValidity.status !== 'passed' &&
        output.status !== 'not_applicable') ||
      (output.status === 'passed' && (output.counts?.checked ?? 0) === 0) ||
      (output.status === 'not_applicable' && output.counts?.checked !== 0)
    ) {
      reportIssue(
        ctx,
        ['checks', 'outputConsistency'],
        'REPORT_OUTPUT_CHECK_INVALID',
        'Output checks require valid execution and explicit comparison coverage.',
      );
    }
  }
  for (const key of categories) {
    if (
      checks.executionValidity.status !== 'passed' &&
      checks[key].status !== 'not_applicable'
    ) {
      reportIssue(
        ctx,
        ['checks', key, 'status'],
        'REPORT_PREREQUISITE_FAILED',
        'A consistency check requires valid execution.',
      );
    }
    if (
      checks.executionValidity.status === 'passed' &&
      checks[key].status === 'not_applicable' &&
      checks[key].counts?.checked !== 0
    ) {
      reportIssue(
        ctx,
        ['checks', key, 'counts'],
        'REPORT_EMPTY_CATEGORY_COUNT_REQUIRED',
        'An empty or skipped consistency category records zero checked, passed and failed.',
      );
    }
  }
  for (const key of [...categories, 'independentReferenceAgreement'] as const) {
    if (
      checks[key].status === 'passed' &&
      (checks[key].counts?.checked ?? 0) <= 0
    ) {
      reportIssue(
        ctx,
        ['checks', key, 'counts'],
        'REPORT_NUMERIC_COVERAGE_REQUIRED',
        'A passed numeric check requires positive documented-result comparison counts; cache counts do not establish this coverage.',
      );
    }
  }
  if (
    checks.executionValidity.status !== 'passed' &&
    checks.independentReferenceAgreement.status !== 'not_applicable'
  ) {
    reportIssue(
      ctx,
      ['checks', 'independentReferenceAgreement', 'status'],
      'REPORT_PREREQUISITE_FAILED',
      'Independent reference comparison requires valid execution.',
    );
  }
}

const verificationOwners = {
  executionValidity: ['source', 'execution', 'contract'],
  inputConsistency: ['verification'],
  constantConsistency: ['verification'],
  formulaConsistency: ['verification'],
  independentReferenceAgreement: ['reference'],
} as const;

function hasOwningDiagnostic(
  diagnostics: Diagnostic[],
  check: NonNullable<Diagnostic['check']>,
  stages: readonly Diagnostic['stage'][],
) {
  return diagnostics.some(
    (diagnostic) =>
      stages.includes(diagnostic.stage) &&
      (diagnostic.check === undefined || diagnostic.check === check),
  );
}

function validateCheckDiagnostics(
  checks: VerificationChecks,
  diagnostics: Diagnostic[],
  ctx: z.RefinementCtx,
) {
  if (
    checks.outputConsistency?.status === 'failed' &&
    !hasOwningDiagnostic(diagnostics, 'outputConsistency', ['verification'])
  )
    reportIssue(
      ctx,
      ['checks', 'outputConsistency'],
      'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
      'Failed output checks require a verification diagnostic',
    );
  for (const key of [
    'executionValidity',
    'inputConsistency',
    'constantConsistency',
    'formulaConsistency',
    'independentReferenceAgreement',
  ] as const) {
    if (
      checks[key].status === 'failed' &&
      !hasOwningDiagnostic(diagnostics, key, verificationOwners[key])
    ) {
      reportIssue(
        ctx,
        ['checks', key],
        'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
        'A failed check needs a diagnostic for that check or its owning stage.',
      );
    }
  }
}

const verificationFields = {
  verificationVersion: z.literal('2').optional(),
  executionBinding: ExecutionBindingSchema.optional(),
  externalCoverage: z
    .strictObject({
      calls: z.number().int().nonnegative(),
      results: z.number().int().nonnegative(),
      algorithmVerification: z.literal('excluded'),
    })
    .optional(),
  externalReferenceCoverage: z
    .strictObject({
      status: z.enum(['pending', 'partial', 'complete', 'not_applicable']),
      checked: z.array(
        z.strictObject({
          externalCallId: NonemptyStringSchema,
          outputName: NonemptyStringSchema,
          symbolId: NonemptyStringSchema,
        }),
      ),
      uncovered: z.array(
        z.strictObject({
          externalCallId: NonemptyStringSchema,
          outputName: NonemptyStringSchema,
          symbolId: NonemptyStringSchema,
        }),
      ),
    })
    .optional(),
  ok: z.boolean(),
  numericPolicy: NumericPolicySchema,
  checks: VerificationChecksSchema,
  diagnostics: z.array(DiagnosticSchema),
};
const VerificationReportObjectSchema = z.strictObject(verificationFields);
type VerificationData = z.infer<typeof VerificationReportObjectSchema>;
function validateExternalCoverage(
  report: VerificationData,
  ctx: z.RefinementCtx,
) {
  const external =
    report.externalReferenceCoverage !== undefined ||
    report.externalCoverage !== undefined ||
    report.verificationVersion !== undefined ||
    report.checks.externalResultConsistency !== undefined ||
    report.executionBinding?.captureHash !== undefined;
  if (!external) return;
  if (
    !report.externalCoverage ||
    report.verificationVersion !== '2' ||
    !report.executionBinding?.captureHash ||
    !report.executionBinding.runId ||
    !report.checks.externalResultConsistency ||
    report.checks.externalResultConsistency.counts?.checked !==
      report.externalCoverage.results ||
    report.externalCoverage.calls > report.externalCoverage.results
  ) {
    reportIssue(
      ctx,
      ['externalCoverage'],
      'REPORT_EXTERNAL_COVERAGE_MISMATCH',
      'External reports require exact capture binding and separate call/result coverage',
    );
  }
  const coverage = report.externalReferenceCoverage;
  if (!coverage) {
    reportIssue(
      ctx,
      ['externalReferenceCoverage'],
      'REPORT_REFERENCE_COVERAGE_REQUIRED',
      'External reports must list checked and uncovered external quantities',
    );
  } else {
    const all = [...coverage.checked, ...coverage.uncovered];
    const identities = all.map((slot) =>
      JSON.stringify([slot.externalCallId, slot.outputName]),
    );
    const expectedStatus =
      all.length === 0
        ? 'not_applicable'
        : coverage.checked.length === 0
          ? 'pending'
          : coverage.uncovered.length === 0
            ? 'complete'
            : 'partial';
    if (
      new Set(identities).size !== identities.length ||
      all.length !== report.externalCoverage?.results ||
      coverage.status !== expectedStatus
    )
      reportIssue(
        ctx,
        ['externalReferenceCoverage'],
        'REPORT_REFERENCE_COVERAGE_MISMATCH',
        'Reference coverage must partition external results exactly and retain pending quantities',
      );
  }
  if (
    report.checks.externalResultConsistency?.status === 'failed' &&
    !hasOwningDiagnostic(report.diagnostics, 'externalResultConsistency', [
      'verification',
    ])
  )
    reportIssue(
      ctx,
      ['checks', 'externalResultConsistency'],
      'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
      'Failed external consistency requires a verification diagnostic',
    );
}

function validateComparisonPolicyConsistency(
  report: VerificationData,
  ctx: z.RefinementCtx,
) {
  const reportPolicy = report.numericPolicy.policy ?? 'legacy';
  for (const [index, diagnostic] of report.diagnostics.entries()) {
    if (diagnostic.comparison === undefined) continue;
    const comparisonPolicy = diagnostic.comparison.policy ?? 'legacy';
    if (comparisonPolicy !== reportPolicy) {
      reportIssue(
        ctx,
        ['diagnostics', index, 'comparison'],
        'REPORT_COMPARISON_POLICY_MISMATCH',
        'Diagnostic comparison policy must match the report numeric policy.',
      );
    }
  }
}

export const VerificationReportSchema =
  VerificationReportObjectSchema.superRefine((report, ctx) => {
    validateVerificationChecks(report.checks, ctx);
    validateCheckDiagnostics(report.checks, report.diagnostics, ctx);
    validateExternalCoverage(report, ctx);
    validateComparisonPolicyConsistency(report, ctx);
    if (report.ok !== verificationPassed(report.checks)) {
      reportIssue(
        ctx,
        ['ok'],
        'REPORT_OK_MISMATCH',
        'Verification success must agree with the required checks.',
      );
    }
    if (!report.ok && report.diagnostics.length === 0) {
      reportIssue(
        ctx,
        ['diagnostics'],
        'REPORT_FAILURE_DIAGNOSTIC_REQUIRED',
        'A failed report must explain the failure.',
      );
    }
  });
export type VerificationReport = z.infer<typeof VerificationReportSchema>;

export const InspectionCheckSchema = z.strictObject({
  status: z.enum(['pending', 'not_applicable']),
});

const CommandChecksSchema = VerificationChecksSchema.extend({
  documentContent: CheckSchema,
  rendering: CheckSchema,
  visualInspection: InspectionCheckSchema,
});

const OutputSchema = z.strictObject({
  path: NonemptyStringSchema,
  sha256: HashSchema,
  pageCount: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
});

const CommandReportObjectSchema = z.strictObject({
  ...verificationFields,
  reportVersion: z.enum(['1', '2']),
  command: z.enum(['verify', 'pdf', 'html']).optional(),
  toolVersion: NonemptyStringSchema,
  provenance: ProvenanceSchema,
  checks: CommandChecksSchema,
  output: OutputSchema.optional(),
});

type CommandReportData = z.infer<typeof CommandReportObjectSchema>;

function validateCommandProvenance(
  report: CommandReportData,
  ctx: z.RefinementCtx,
) {
  if (
    report.checks.independentReferenceAgreement.status !== 'not_applicable' &&
    (!report.provenance.reference ||
      report.provenance.reference.revisions.length === 0)
  ) {
    reportIssue(
      ctx,
      ['provenance', 'reference'],
      'REPORT_REFERENCE_PROVENANCE_REQUIRED',
      'Numerical reference checks require the captured reference path, hash and matched revisions.',
    );
  }
  if (!report.ok) return;
  if (!VersionsSchema.safeParse(report.provenance.versions).success) {
    reportIssue(
      ctx,
      ['provenance', 'versions'],
      'REPORT_SUCCESS_PROVENANCE_REQUIRED',
      'Successful commands require complete execution versions.',
    );
  }
  for (const key of [
    'entryModuleId',
    'entrySourceHash',
    'sourceClosureHash',
    'function',
    'resolvedInputs',
    'sourceManifest',
    'versions',
  ] as const) {
    if (report.provenance[key] === undefined) {
      reportIssue(
        ctx,
        ['provenance', key],
        'REPORT_SUCCESS_PROVENANCE_REQUIRED',
        'A successful verified command must record complete execution provenance.',
      );
    }
  }
}

function validateCommandFailure(
  report: CommandReportData,
  ctx: z.RefinementCtx,
) {
  for (const [key, stage] of [
    ['documentContent', 'document'],
    ['rendering', 'rendering'],
  ] as const) {
    if (
      report.checks[key].status === 'failed' &&
      !hasOwningDiagnostic(report.diagnostics, key, [stage])
    ) {
      reportIssue(
        ctx,
        ['checks', key],
        'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
        'A failed check needs a diagnostic for that check or its owning stage.',
      );
    }
  }
  if (
    report.ok ||
    Object.values(report.checks).some((check) => check?.status === 'failed')
  )
    return;
  const explained = commandFailureExplained(report);
  if (!explained) {
    reportIssue(
      ctx,
      ['diagnostics'],
      'REPORT_FAILURE_STAGE_MISMATCH',
      'A failed command must identify the stage that failed before the remaining checks could run.',
    );
  }
}

function documentPolicy(report: CommandReportData) {
  const isDocument = report.command === 'pdf' || report.command === 'html';
  const renderingAccepted =
    report.checks.rendering.status === 'passed' ||
    (report.command === 'html' &&
      report.checks.rendering.status === 'not_applicable');
  return {
    isDocument,
    readyToWrite:
      isDocument &&
      report.checks.documentContent.status === 'passed' &&
      renderingAccepted,
  };
}

function commandFailureExplained(report: CommandReportData) {
  if (report.checks.executionValidity.status === 'not_applicable') {
    return hasOwningDiagnostic(report.diagnostics, 'executionValidity', [
      'usage',
      'source',
      'execution',
      'contract',
    ]);
  }
  const referenceFailure =
    report.checks.independentReferenceAgreement.status === 'not_applicable' &&
    hasOwningDiagnostic(report.diagnostics, 'independentReferenceAgreement', [
      'reference',
    ]);
  if (report.command === 'verify') return referenceFailure;
  const policy = documentPolicy(report);
  if (!policy.isDocument) return false;
  if (report.checks.documentContent.status === 'not_applicable')
    return referenceFailure;
  if (!policy.readyToWrite) return false;
  return report.diagnostics.some(
    (diagnostic) =>
      diagnostic.stage === 'write' && diagnostic.check === undefined,
  );
}

export const CommandReportSchema = CommandReportObjectSchema.superRefine(
  (report, ctx) => {
    validateExternalCoverage(report, ctx);
    validateComparisonPolicyConsistency(report, ctx);
    if (
      (report.reportVersion === '2') !==
      (report.externalCoverage !== undefined)
    )
      reportIssue(
        ctx,
        ['reportVersion'],
        'INCOMPATIBLE_CONTRACT',
        'External command reports use report version 2',
      );
    validateVerificationChecks(report.checks, ctx);
    validateCheckDiagnostics(report.checks, report.diagnostics, ctx);
    validateCommandProvenance(report, ctx);
    validateCommandFailure(report, ctx);
    const verified = verificationPassed(report.checks);
    const documentPassed = report.checks.documentContent.status === 'passed';
    const policy = documentPolicy(report);
    if (!report.ok && report.diagnostics.length === 0) {
      reportIssue(
        ctx,
        ['diagnostics'],
        'REPORT_FAILURE_DIAGNOSTIC_REQUIRED',
        'A failed command must explain the failure and any skipped stages.',
      );
    }
    if (
      report.command === undefined &&
      (report.ok ||
        !report.diagnostics.some((diagnostic) => diagnostic.stage === 'usage'))
    ) {
      reportIssue(
        ctx,
        ['command'],
        'REPORT_COMMAND_REQUIRED',
        'Only a usage failure may omit an unknown command.',
      );
    }
    if (
      report.ok &&
      (!verified ||
        (policy.isDocument && (!policy.readyToWrite || !report.output)))
    ) {
      reportIssue(
        ctx,
        ['ok'],
        'REPORT_OK_MISMATCH',
        'Command success requires verification and, for documents, prepared content and written output; PDF also requires browser rendering.',
      );
    }
    for (const key of ['documentContent', 'rendering'] as const) {
      if (
        (!policy.isDocument || !verified) &&
        report.checks[key].status !== 'not_applicable'
      ) {
        reportIssue(
          ctx,
          ['checks', key, 'status'],
          'REPORT_PREREQUISITE_FAILED',
          'Document stages require an HTML or PDF command and passed verification.',
        );
      }
    }
    if (
      !documentPassed &&
      report.checks.rendering.status !== 'not_applicable'
    ) {
      reportIssue(
        ctx,
        ['checks', 'rendering', 'status'],
        'REPORT_PREREQUISITE_FAILED',
        'Rendering requires passed document preparation.',
      );
    }
    if (report.output && (!report.ok || !verified || !policy.readyToWrite)) {
      reportIssue(
        ctx,
        ['output'],
        'REPORT_OUTPUT_WITHOUT_SUCCESS',
        'Output identifies a successfully verified and written document only.',
      );
    }
    const inspectionStatus = report.output ? 'pending' : 'not_applicable';
    if (report.checks.visualInspection.status !== inspectionStatus) {
      reportIssue(
        ctx,
        ['checks', 'visualInspection', 'status'],
        'REPORT_INSPECTION_STATUS_MISMATCH',
        'New document output awaits inspection; a command without output has no inspection.',
      );
    }
  },
);
export type CommandReport = z.infer<typeof CommandReportSchema>;

const PageInspectionSchema = z
  .strictObject({
    page: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    status: z.enum(['passed', 'failed']),
    findings: z.array(NonemptyStringSchema),
  })
  .superRefine((page, ctx) => {
    if (page.status === 'failed' && page.findings.length === 0) {
      reportIssue(
        ctx,
        ['findings'],
        'INSPECTION_FINDING_REQUIRED',
        'A failed page must record its findings.',
      );
    }
  });

export const InspectionEvidenceSchema = z
  .strictObject({
    status: z.enum(['passed', 'failed']),
    sha256: HashSchema,
    contentLedgerSha256: HashSchema,
    pageCount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    pages: z.array(PageInspectionSchema).min(1),
  })
  .superRefine((evidence, ctx) => {
    const seen = new Set(evidence.pages.map((page) => page.page));
    if (
      evidence.pages.length !== evidence.pageCount ||
      seen.size !== evidence.pageCount ||
      evidence.pages.some((page) => page.page > evidence.pageCount)
    ) {
      reportIssue(
        ctx,
        ['pages'],
        'INSPECTION_PAGE_COVERAGE',
        'Inspection must contain each page from 1 through pageCount exactly once.',
      );
    }
    const expectedStatus = evidence.pages.some(
      (page) => page.status === 'failed',
    )
      ? 'failed'
      : 'passed';
    if (evidence.status !== expectedStatus) {
      reportIssue(
        ctx,
        ['status'],
        'INSPECTION_STATUS_MISMATCH',
        'Inspection status must agree with every page finding.',
      );
    }
  });
export type InspectionEvidence = z.infer<typeof InspectionEvidenceSchema>;
