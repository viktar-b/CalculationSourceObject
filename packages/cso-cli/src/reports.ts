import {
  CommandReportSchema,
  numericPolicy,
  type CommandReport,
} from '@cs-object/core';
import { version } from '../package.json';

export function initialReport(
  command?: 'verify' | 'pdf' | 'html',
): CommandReport {
  return {
    reportVersion: '1',
    command,
    toolVersion: version,
    ok: false,
    provenance: {},
    numericPolicy,
    checks: {
      executionValidity: { status: 'not_applicable' },
      inputConsistency: { status: 'not_applicable' },
      constantConsistency: { status: 'not_applicable' },
      formulaConsistency: { status: 'not_applicable' },
      outputConsistency: {
        status: 'not_applicable',
        counts: { checked: 0, passed: 0, failed: 0 },
      },
      sourceToDocumentConsistency: { status: 'not_applicable' },
      independentReferenceAgreement: { status: 'not_applicable' },
      documentContent: { status: 'not_applicable' },
      rendering: { status: 'not_applicable' },
      visualInspection: { status: 'not_applicable' },
    },
    diagnostics: [],
  };
}

export function usageReport(failure: {
  kind: 'unknown';
  command: string;
}): CommandReport {
  const report = initialReport();
  report.diagnostics.push({
    code: 'UNKNOWN_COMMAND',
    stage: 'usage',
    message: `Unknown command ${failure.command}. Use cso --help for supported commands. No checks ran.`,
  });
  return CommandReportSchema.parse(report);
}
