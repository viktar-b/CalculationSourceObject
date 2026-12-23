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
import { getCatalog } from './manifest.ts';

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
