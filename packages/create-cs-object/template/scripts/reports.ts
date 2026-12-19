import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ReportManifest,
  type ReportManifestEntry,
  ReportManifestSchema,
} from '@cs-object/core';

export type Report = ReportManifestEntry;

export function loadReports(project: string): ReportManifest {
  return ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(project, 'reports.json'), 'utf8')),
  );
}
