import { HttpError } from '@cs-object/cli/server';
import {
  getSectionEntry,
  getSectionSeriesSummary,
  getSeriesSections,
  getTotalSectionCount,
  isSectionSeriesId,
  listSectionSeries,
  projectInputsForReport,
  SECTION_PROFILES,
  SECTION_SERIES_IDS,
  type SectionCatalogEntry,
  type SectionSearchFilter,
  type SectionSeriesId,
  type SectionSeriesSummary,
  searchSections,
} from '../../catalog/index.ts';
import { getCatalog, getCatalogEntry } from './manifest.ts';

export {
  getTotalSectionCount,
  isSectionSeriesId,
  projectInputsForReport,
  SECTION_PROFILES,
  SECTION_SERIES_IDS,
};

export function listHostedSectionSeries(): readonly SectionSeriesSummary[] {
  return listSectionSeries(getCatalog());
}

export function getHostedSectionSeriesSummary(
  seriesId: SectionSeriesId,
): SectionSeriesSummary {
  return getSectionSeriesSummary(seriesId, getCatalog());
}

export function resolveHostedSectionReportId(
  seriesId: SectionSeriesId,
  rawReportId: string | null | undefined,
): string | undefined {
  if (rawReportId === null || rawReportId === undefined) return undefined;
  const reportId = rawReportId.trim();
  if (!reportId) {
    throw new HttpError(
      400,
      'Query parameter "report_id" must be a non-empty report ID',
    );
  }
  if (!getCatalogEntry(reportId)) {
    throw new HttpError(404, `Unknown report ${reportId}`);
  }
  const seriesSummary = getHostedSectionSeriesSummary(seriesId);
  if (!seriesSummary.compatibleReportIds.includes(reportId)) {
    throw new HttpError(
      400,
      `Report ${reportId} is not compatible with section series ${seriesId}; compatible reports: ${seriesSummary.compatibleReportIds.join(', ')}`,
    );
  }
  return reportId;
}

export function getHostedSeriesSections(
  seriesId: SectionSeriesId,
): readonly SectionCatalogEntry[] {
  return getSeriesSections(seriesId, getCatalog());
}

export function getHostedSectionEntry(
  seriesId: SectionSeriesId,
  sectionId: string,
): SectionCatalogEntry | undefined {
  return getSectionEntry(seriesId, sectionId, getCatalog());
}

export function searchHostedSections(filter: SectionSearchFilter): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogEntry[];
} {
  return searchSections(filter, getCatalog());
}
