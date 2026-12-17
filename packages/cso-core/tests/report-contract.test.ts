import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { NUMERIC_POLICY_ID, sourceClosureHash } from '../src/contracts/common.ts';
import {
  CheckSchema,
  CommandReportSchema,
  InspectionEvidenceSchema,
  NumericPolicySchema,
  VerificationReportSchema,
} from '../src/contracts/reports.ts';
import { numericPolicy as exportedNumericPolicy } from '../src/verification/numeric.ts';

const passed = { status: 'passed' };
const numericPassed = {
  status: 'passed',
  counts: { checked: 1, passed: 1, failed: 0 },
};
const skipped = { status: 'not_applicable' };
const empty = {
  status: 'not_applicable',
  counts: { checked: 0, passed: 0, failed: 0 },
};
const numericPolicy = {
  absoluteTolerance: 1e-9,
  relativeTolerance: 1e-12,
  numberDomain: 'finite-real-safe-integer',
};
const hash = 'a'.repeat(64);
const sourceManifest = [{ moduleId: 'illustration.cso.py', sha256: hash }];
const provenance = {
  entryModuleId: 'illustration.cso.py',
  entrySourceHash: hash,
  sourceClosureHash: sourceClosureHash(sourceManifest),
  function: 'calculate_illustration',
  resolvedInputs: { width: 2 },
  sourceManifest,
  versions: {
    pythonPackage: '0.1.0',
    pythonInterpreter: '/illustrative/venv/bin/python',
    pythonVersion: '3.11.0',
  },
};

function verificationReport() {
  return {
    ok: true,
    numericPolicy,
    checks: {
      executionValidity: passed,
      inputConsistency: numericPassed,
      constantConsistency: empty,
      formulaConsistency: empty,
      sourceToDocumentConsistency: passed,
      independentReferenceAgreement: skipped,
    },
    diagnostics: [],
  };
}

function pdfReport() {
  return {
    ...verificationReport(),
    reportVersion: '1',
    command: 'pdf',
    toolVersion: '0.1.0',
    provenance,
    checks: {
      ...verificationReport().checks,
      documentContent: passed,
      rendering: passed,
      visualInspection: { status: 'pending' },
    },
    output: { path: '/output/calculation.pdf', sha256: hash },
  };
}

function expectCode(schema: z.ZodType, input: unknown, diagnosticCode: string) {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  if (!result.success) {
    expect(
      result.error.issues.some(
        (issue) =>
          issue.code === 'custom' &&
          issue.params?.diagnosticCode === diagnosticCode,
      ),
    ).toBe(true);
  }
}

describe('HTML command reports', () => {
  it('separates verified HTML publication from optional browser inspection', () => {
    const report = { ...pdfReport(), command: 'html' };
    report.checks.rendering = skipped;
    expect(CommandReportSchema.parse(report).checks.rendering.status).toBe(
      'not_applicable',
    );
    report.checks.rendering = passed;
    expect(CommandReportSchema.parse(report).ok).toBe(true);
    expectCode(
      CommandReportSchema,
      { ...report, output: undefined },
      'REPORT_OK_MISMATCH',
    );
    expectCode(
      CommandReportSchema,
      { ...report, checks: { ...report.checks, documentContent: skipped } },
      'REPORT_OK_MISMATCH',
    );
    expectCode(
      CommandReportSchema,
      {
        ...report,
        command: 'pdf',
        checks: { ...report.checks, rendering: skipped },
      },
      'REPORT_OK_MISMATCH',
    );
  });

  it('accepts publication failure without inventing a browser check', () => {
    const report = pdfReport();
    expect(
      CommandReportSchema.parse({
        ...report,
        command: 'html',
        ok: false,
        output: undefined,
        checks: {
          ...report.checks,
          rendering: skipped,
          visualInspection: skipped,
        },
        diagnostics: [
          {
            code: 'HTML_PUBLICATION_FAILED',
            stage: 'write',
            message: 'Destination unavailable',
          },
        ],
      }).ok,
    ).toBe(false);
  });
});

describe('check and verification report contracts', () => {
  it('keeps input-only success separate from independent reference evidence', () => {
    const report = VerificationReportSchema.parse(verificationReport());
    expect(report.checks.formulaConsistency).toEqual(empty);
    expect(report.checks.independentReferenceAgreement.status).toBe(
      'not_applicable',
    );
  });

  it('rejects fictitious empty passes and inconsistent counts', () => {
    expectCode(
      CheckSchema,
      { status: 'passed', counts: { checked: 0, passed: 0, failed: 0 } },
      'REPORT_EMPTY_CHECK_PASSED',
    );
    expectCode(
      CheckSchema,
      { status: 'passed', counts: { checked: 2, passed: 1, failed: 0 } },
      'REPORT_COUNT_MISMATCH',
    );
    expectCode(
      CheckSchema,
      { status: 'passed', counts: { checked: 1, passed: 0, failed: 1 } },
      'REPORT_CHECK_STATUS_MISMATCH',
    );
    expectCode(
      CheckSchema,
      {
        status: 'not_applicable',
        counts: { checked: 1, passed: 1, failed: 0 },
      },
      'REPORT_CHECK_STATUS_MISMATCH',
    );
    expect(
      CheckSchema.safeParse({
        status: 'passed',
        counts: { checked: 0.5, passed: 0.5, failed: 0 },
      }).success,
    ).toBe(false);
  });

  it('records cache counts separately and propagates cache failures', () => {
    const check = {
      status: 'failed',
      counts: { checked: 1, passed: 1, failed: 0 },
      cacheCounts: { checked: 3, passed: 2, failed: 1 },
    };
    expect(CheckSchema.parse(check)).toEqual(check);
    expectCode(
      CheckSchema,
      { ...check, status: 'passed' },
      'REPORT_CHECK_STATUS_MISMATCH',
    );
  });

  it('rejects a summary that conceals a formula failure', () => {
    const report = verificationReport();
    expectCode(
      VerificationReportSchema,
      {
        ...report,
        checks: { ...report.checks, formulaConsistency: { status: 'failed' } },
      },
      'REPORT_SOURCE_SUMMARY_MISMATCH',
    );
  });

  it('preserves independent reference evidence when only a cache comparison fails', () => {
    const report = verificationReport();
    const failed = {
      ...report,
      ok: false,
      checks: {
        ...report.checks,
        formulaConsistency: {
          status: 'failed',
          counts: { checked: 1, passed: 1, failed: 0 },
          cacheCounts: { checked: 1, passed: 0, failed: 1 },
        },
        sourceToDocumentConsistency: { status: 'failed' },
        independentReferenceAgreement: {
          status: 'passed',
          counts: { checked: 1, passed: 1, failed: 0 },
        },
      },
      diagnostics: [
        {
          code: 'CACHE_VALUE_MISMATCH',
          message:
            'Stored cache differs from evaluation; runtime and independent reference agree.',
          stage: 'verification',
          check: 'formulaConsistency',
        },
      ],
    };
    expect(
      VerificationReportSchema.parse(failed).checks
        .independentReferenceAgreement.status,
    ).toBe('passed');
    expectCode(
      VerificationReportSchema,
      { ...failed, ok: true },
      'REPORT_OK_MISMATCH',
    );
  });

  it('requires valid execution for numerical reference agreement', () => {
    const report = verificationReport();
    expectCode(
      VerificationReportSchema,
      {
        ...report,
        ok: false,
        checks: {
          executionValidity: { status: 'failed' },
          inputConsistency: skipped,
          constantConsistency: skipped,
          formulaConsistency: skipped,
          sourceToDocumentConsistency: { status: 'failed' },
          independentReferenceAgreement: passed,
        },
        diagnostics: [
          {
            code: 'EXECUTION_FAILURE',
            message: 'Execution invalid; numeric checks did not run.',
            stage: 'execution',
          },
        ],
      },
      'REPORT_PREREQUISITE_FAILED',
    );
  });

  it('preserves passed consistency when an independent reference fails', () => {
    const report = verificationReport();
    const failed = {
      ...report,
      ok: false,
      checks: {
        ...report.checks,
        independentReferenceAgreement: { status: 'failed' },
      },
      diagnostics: [
        {
          code: 'REFERENCE_VALUE_MISMATCH',
          message: 'Expected value differs.',
          stage: 'reference',
        },
      ],
    };
    expect(
      VerificationReportSchema.parse(failed).checks.sourceToDocumentConsistency
        .status,
    ).toBe('passed');
    expectCode(
      VerificationReportSchema,
      { ...failed, ok: true },
      'REPORT_OK_MISMATCH',
    );
    expectCode(
      VerificationReportSchema,
      { ...failed, diagnostics: [] },
      'REPORT_FAILURE_DIAGNOSTIC_REQUIRED',
    );
  });
});

describe('command report contracts', () => {
  it('allows verified generation while every-page inspection is pending', () => {
    const report = CommandReportSchema.parse(pdfReport());
    expect(report.ok).toBe(true);
    expect(report.output?.pageCount).toBeUndefined();
    expect(report.checks.visualInspection.status).toBe('pending');
  });

  it('requires complete provenance for successful verified commands', () => {
    const report = pdfReport();
    expectCode(
      CommandReportSchema,
      { ...report, provenance: {} },
      'REPORT_SUCCESS_PROVENANCE_REQUIRED',
    );
    for (const field of [
      'entryModuleId',
      'entrySourceHash',
      'sourceClosureHash',
      'function',
      'resolvedInputs',
      'sourceManifest',
      'versions',
    ]) {
      const partial = Object.fromEntries(
        Object.entries(provenance).filter(([key]) => key !== field),
      );
      expectCode(
        CommandReportSchema,
        { ...report, provenance: partial },
        'REPORT_SUCCESS_PROVENANCE_REQUIRED',
      );
    }
  });

  it('requires diagnostics to explain the actual failed check', () => {
    const report = verificationReport();
    const failure = {
      ...report,
      ok: false,
      checks: {
        ...report.checks,
        formulaConsistency: { status: 'failed' },
        sourceToDocumentConsistency: { status: 'failed' },
      },
      diagnostics: [
        {
          code: 'UNRELATED',
          message: 'A reference file could not be read.',
          stage: 'reference',
        },
      ],
    };
    expectCode(
      VerificationReportSchema,
      failure,
      'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
    );
    expectCode(
      VerificationReportSchema,
      {
        ...failure,
        diagnostics: [
          {
            code: 'INPUT_FAILURE',
            message: 'Input differs.',
            stage: 'verification',
            check: 'inputConsistency',
          },
        ],
      },
      'REPORT_CHECK_DIAGNOSTIC_REQUIRED',
    );
    expect(
      VerificationReportSchema.parse({
        ...failure,
        diagnostics: [
          {
            code: 'FORMULA_FAILURE',
            message: 'Formula differs; reference checks did not run.',
            stage: 'verification',
            check: 'formulaConsistency',
          },
        ],
      }).ok,
    ).toBe(false);
  });

  it('keeps execution failure visible with skipped dependent checks', () => {
    const report = pdfReport();
    const failed = {
      ...report,
      ok: false,
      output: undefined,
      checks: {
        executionValidity: { status: 'failed' },
        inputConsistency: skipped,
        constantConsistency: skipped,
        formulaConsistency: skipped,
        sourceToDocumentConsistency: { status: 'failed' },
        independentReferenceAgreement: skipped,
        documentContent: skipped,
        rendering: skipped,
        visualInspection: skipped,
      },
      diagnostics: [
        {
          code: 'EXECUTION_FAILURE',
          message: 'Execution failed; dependent checks did not run.',
          stage: 'execution',
        },
      ],
    };
    expect(CommandReportSchema.parse(failed).ok).toBe(false);
    expectCode(
      CommandReportSchema,
      { ...failed, checks: { ...failed.checks, formulaConsistency: passed } },
      'REPORT_PREREQUISITE_FAILED',
    );
  });

  it('rejects successful output without verification or rendering', () => {
    const report = pdfReport();
    expectCode(
      CommandReportSchema,
      { ...report, output: undefined },
      'REPORT_OK_MISMATCH',
    );
    expectCode(
      CommandReportSchema,
      { ...report, checks: { ...report.checks, rendering: skipped } },
      'REPORT_OK_MISMATCH',
    );
    expectCode(
      CommandReportSchema,
      { ...report, ok: false },
      'REPORT_OUTPUT_WITHOUT_SUCCESS',
    );
    expectCode(
      CommandReportSchema,
      { ...report, command: 'verify' },
      'REPORT_OUTPUT_WITHOUT_SUCCESS',
    );
  });

  it('prevents new reports from claiming visual approval', () => {
    const report = pdfReport();
    expect(
      CommandReportSchema.safeParse({
        ...report,
        checks: { ...report.checks, visualInspection: { status: 'passed' } },
      }).success,
    ).toBe(false);
    expectCode(
      CommandReportSchema,
      { ...report, checks: { ...report.checks, visualInspection: skipped } },
      'REPORT_INSPECTION_STATUS_MISMATCH',
    );
  });

  it('keeps successful verify commands free of document and inspection claims', () => {
    const report = pdfReport();
    const verify = {
      ...report,
      command: 'verify',
      output: undefined,
      checks: {
        ...report.checks,
        documentContent: skipped,
        rendering: skipped,
        visualInspection: skipped,
      },
    };
    expect(CommandReportSchema.parse(verify).ok).toBe(true);
    expectCode(
      CommandReportSchema,
      {
        ...verify,
        checks: { ...verify.checks, visualInspection: { status: 'pending' } },
      },
      'REPORT_INSPECTION_STATUS_MISMATCH',
    );
  });

  it('does not let a write failure imply that output exists', () => {
    const report = pdfReport();
    expect(
      CommandReportSchema.parse({
        ...report,
        ok: false,
        output: undefined,
        checks: { ...report.checks, visualInspection: skipped },
        diagnostics: [
          {
            code: 'WRITE_FAILURE',
            message: 'Could not replace output.',
            stage: 'write',
          },
        ],
      }).ok,
    ).toBe(false);
  });
});

describe('standalone inspection evidence', () => {
  const evidence = {
    status: 'passed',
    sha256: hash,
    contentLedgerSha256: 'b'.repeat(64),
    pageCount: 2,
    pages: [
      {
        page: 1,
        status: 'passed',
        findings: ['Notation and content checked.'],
      },
      { page: 2, status: 'passed', findings: ['Pagination checked.'] },
    ],
  };

  it('binds complete per-page findings to the PDF and content ledger hashes', () => {
    expect(InspectionEvidenceSchema.parse(evidence)).toEqual(evidence);
    expect(
      InspectionEvidenceSchema.safeParse({
        ...evidence,
        contentLedgerSha256: undefined,
      }).success,
    ).toBe(false);
    expect(
      InspectionEvidenceSchema.safeParse({ ...evidence, sha256: 'not-a-hash' })
        .success,
    ).toBe(false);
  });

  it('rejects missing, duplicated and out-of-range pages', () => {
    for (const pages of [
      [evidence.pages[0]],
      [evidence.pages[0], evidence.pages[0]],
      [...evidence.pages, { page: 3, status: 'passed', findings: [] }],
      [
        { page: 1, status: 'passed', findings: [] },
        { page: 3, status: 'passed', findings: [] },
      ],
    ]) {
      expectCode(
        InspectionEvidenceSchema,
        { ...evidence, pages },
        'INSPECTION_PAGE_COVERAGE',
      );
    }
  });

  it('requires explained failures and agrees with page outcomes', () => {
    const pages = [
      { page: 1, status: 'passed', findings: [] },
      {
        page: 2,
        status: 'failed',
        findings: ['Formula clipped at right margin.'],
      },
    ];
    expectCode(
      InspectionEvidenceSchema,
      { ...evidence, pages },
      'INSPECTION_STATUS_MISMATCH',
    );
    expect(
      InspectionEvidenceSchema.parse({ ...evidence, status: 'failed', pages })
        .status,
    ).toBe('failed');
    expectCode(
      InspectionEvidenceSchema,
      {
        ...evidence,
        status: 'failed',
        pages: [pages[0], { page: 2, status: 'failed', findings: [] }],
      },
      'INSPECTION_FINDING_REQUIRED',
    );
  });
});

describe('numeric policy compatibility and consistency', () => {
  const scaleAwarePolicy = {
    policy: NUMERIC_POLICY_ID,
    absoluteTolerance: 0,
    relativeTolerance: 1e-12,
    numberDomain: 'finite-real-typed-safe-integer',
    exactIntegerPair: true,
    signedZeroEqual: true,
    cancellationScale: 'additive-operand-magnitude',
  };
  const legacyComparison = {
    actual: 9,
    expected: 8,
    absoluteError: 1,
    absoluteTolerance: 1e-9,
    relativeTolerance: 1e-12,
  };
  const scaleAwareComparison = {
    policy: NUMERIC_POLICY_ID,
    purpose: 'formula-evaluation',
    rule: 'relative-float',
    actual: 9,
    expected: 8,
    absoluteError: 1,
    absoluteTolerance: 0,
    relativeTolerance: 1e-12,
    scale: 9,
    effectiveTolerance: 9 * 1e-12,
  };
  const failedFormulaReport = (policy: unknown, comparison: unknown) => ({
    ...verificationReport(),
    ok: false,
    numericPolicy: policy,
    checks: {
      ...verificationReport().checks,
      formulaConsistency: {
        status: 'failed',
        counts: { checked: 1, passed: 0, failed: 1 },
      },
      sourceToDocumentConsistency: { status: 'failed' },
    },
    diagnostics: [
      {
        code: 'FORMULA_MISMATCH',
        message: 'Mismatch.',
        stage: 'verification',
        check: 'formulaConsistency',
        comparison,
      },
    ],
  });

  it('accepts matching legacy and scale-aware report policies and rejects mixed policy pairs', () => {
    expect(
      VerificationReportSchema.safeParse(
        failedFormulaReport(numericPolicy, legacyComparison),
      ).success,
    ).toBe(true);
    expect(
      VerificationReportSchema.safeParse(
        failedFormulaReport(scaleAwarePolicy, scaleAwareComparison),
      ).success,
    ).toBe(true);
    expectCode(
      VerificationReportSchema,
      failedFormulaReport(numericPolicy, scaleAwareComparison),
      'REPORT_COMPARISON_POLICY_MISMATCH',
    );
    expectCode(
      VerificationReportSchema,
      failedFormulaReport(scaleAwarePolicy, legacyComparison),
      'REPORT_COMPARISON_POLICY_MISMATCH',
    );
    const failedCommandReport = (policy: unknown, comparison: unknown) => ({
      ...pdfReport(),
      ok: false,
      output: undefined,
      numericPolicy: policy,
      checks: {
        ...pdfReport().checks,
        formulaConsistency: {
          status: 'failed',
          counts: { checked: 1, passed: 0, failed: 1 },
        },
        sourceToDocumentConsistency: { status: 'failed' },
        documentContent: skipped,
        rendering: skipped,
        visualInspection: skipped,
      },
      diagnostics: [
        {
          code: 'FORMULA_MISMATCH',
          message: 'Mismatch.',
          stage: 'verification',
          check: 'formulaConsistency',
          comparison,
        },
      ],
    });
    expect(
      CommandReportSchema.safeParse(
        failedCommandReport(scaleAwarePolicy, scaleAwareComparison),
      ).success,
    ).toBe(true);
    expectCode(
      CommandReportSchema,
      failedCommandReport(scaleAwarePolicy, legacyComparison),
      'REPORT_COMPARISON_POLICY_MISMATCH',
    );
    expectCode(
      CommandReportSchema,
      failedCommandReport(numericPolicy, scaleAwareComparison),
      'REPORT_COMPARISON_POLICY_MISMATCH',
    );
  });

  it('validates the exported numericPolicy and rejects negative zero or explicit undefined policy', () => {
    const parsed = NumericPolicySchema.parse(exportedNumericPolicy);
    expect(parsed.policy).toBe('scale-aware-typed-v1');
    expect(Object.isFrozen(exportedNumericPolicy)).toBe(true);
    expectCode(
      NumericPolicySchema,
      { ...scaleAwarePolicy, absoluteTolerance: -0 },
      'NEGATIVE_ZERO_NOT_ALLOWED',
    );
    expectCode(
      NumericPolicySchema,
      { ...numericPolicy, policy: undefined },
      'REPORT_NUMERIC_POLICY_INVALID',
    );
    const badField = NumericPolicySchema.safeParse({
      ...scaleAwarePolicy,
      exactIntegerPair: false,
    });
    expect(badField.success).toBe(false);
    if (!badField.success) {
      expect(badField.error.issues).toEqual([
        expect.objectContaining({
          code: 'invalid_value',
          path: ['exactIntegerPair'],
        }),
      ]);
    }
  });

  it('handles failed command reports with explicit undefined optional checks without throwing', () => {
    const failed = {
      reportVersion: '1',
      command: 'verify',
      toolVersion: '2.0.0',
      ok: false,
      numericPolicy,
      provenance: {},
      checks: {
        executionValidity: skipped,
        inputConsistency: skipped,
        constantConsistency: skipped,
        formulaConsistency: skipped,
        sourceToDocumentConsistency: skipped,
        independentReferenceAgreement: skipped,
        documentContent: skipped,
        rendering: skipped,
        visualInspection: skipped,
        outputConsistency: undefined,
        externalResultConsistency: undefined,
      },
      diagnostics: [{ code: 'E', message: 'Invalid usage', stage: 'usage' }],
    };
    expect(CommandReportSchema.safeParse(failed).success).toBe(true);
    expectCode(
      CommandReportSchema,
      {
        ...failed,
        diagnostics: [{ code: 'E', message: 'Unrelated', stage: 'write' }],
      },
      'REPORT_FAILURE_STAGE_MISMATCH',
    );
  });
});
