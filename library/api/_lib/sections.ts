import { HttpError } from '@cs-object/cli/server';
import {
  getSectionCatalogMetadata,
  getSectionEntry,
  getSectionSeriesSummary,
  getSeriesSections,
  getTotalSectionCount,
  isSectionCatalogId,
  isSectionRegion,
  isSectionSeriesId,
  isSectionShape,
  listSectionCatalogs,
  listSectionSeries,
  projectInputsForReport,
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SERIES_IDS,
  SECTION_SHAPES,
  type SectionCatalogEntry,
  type SectionCatalogId,
  type SectionCatalogListEntry,
  type SectionCatalogMetadata,
  type SectionSearchFilter,
  type SectionSeriesFilter,
  type SectionSeriesId,
  type SectionSeriesSummary,
  searchSections,
  searchSeriesSectionList,
} from '../../catalog/index.ts';
import {
  getCatalog,
  getCatalogEntry,
  getReportDeclaredInputNames,
} from './manifest.ts';

export {
  getSectionCatalogMetadata,
  getTotalSectionCount,
  isSectionCatalogId,
  isSectionRegion,
  isSectionSeriesId,
  isSectionShape,
  listSectionCatalogs,
  projectInputsForReport,
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SERIES_IDS,
  SECTION_SHAPES,
};

export function listHostedSectionCatalogs(): readonly SectionCatalogMetadata[] {
  return listSectionCatalogs();
}

export function listHostedSectionSeries(
  filter?: SectionSeriesFilter,
): readonly SectionSeriesSummary[] {
  return listSectionSeries(getCatalog(), filter);
}

export function getHostedSectionSeriesSummary(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
): SectionSeriesSummary | undefined {
  return getSectionSeriesSummary(catalogId, seriesId, getCatalog());
}

export function getHostedSeriesSections(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
): readonly SectionCatalogEntry[] {
  return getSeriesSections(catalogId, seriesId, getCatalog());
}

export function getHostedReportDeclaredInputNames(
  reportId: string,
): readonly string[] | undefined {
  return getReportDeclaredInputNames(reportId);
}

export function projectHostedInputsForReport(
  entry: Pick<SectionCatalogListEntry, 'inputs'>,
  reportId: string,
): Record<string, number> {
  const declaredInputNames = getHostedReportDeclaredInputNames(reportId);
  if (!declaredInputNames) {
    throw new HttpError(404, `Unknown report ${reportId}`);
  }
  return projectInputsForReport(entry, declaredInputNames);
}

export function resolveHostedSectionReportId(
  catalogId: SectionCatalogId,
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
  const seriesSummary = getHostedSectionSeriesSummary(catalogId, seriesId);
  if (!seriesSummary) {
    throw new HttpError(
      404,
      `Unknown section series ${seriesId} in catalog ${catalogId}`,
    );
  }
  if (!seriesSummary.compatibleReportIds.includes(reportId)) {
    throw new HttpError(
      400,
      `Query parameter "report_id" (${reportId}) is not compatible with section series ${catalogId}/${seriesId}; compatible reports: ${seriesSummary.compatibleReportIds.join(', ')}`,
    );
  }
  return reportId;
}

export function searchHostedSeriesSectionList(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  filter: {
    readonly query?: string;
    readonly limit?: number;
    readonly reportId?: string;
  } = {},
): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogListEntry[];
} {
  const declaredInputNames = filter.reportId
    ? getHostedReportDeclaredInputNames(filter.reportId)
    : undefined;
  return searchSeriesSectionList(catalogId, seriesId, {
    query: filter.query,
    limit: filter.limit,
    declaredInputNames,
  });
}

export function getHostedSectionEntry(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  sectionId: string,
): SectionCatalogEntry | undefined {
  return getSectionEntry(catalogId, seriesId, sectionId, getCatalog());
}

export function searchHostedSections(
  filter: Omit<SectionSearchFilter, 'declaredInputNames'>,
): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogEntry[];
} {
  const declaredInputNames = filter.reportId
    ? getHostedReportDeclaredInputNames(filter.reportId)
    : undefined;
  return searchSections(
    {
      ...filter,
      declaredInputNames,
    },
    getCatalog(),
  );
}
