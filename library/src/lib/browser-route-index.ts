import rawReports from '../../reports.json';
import {
  buildLibraryRouteIndex,
  type LibraryRouteIndex,
  type RouteReportEntry,
} from './routes.ts';

export interface LibraryReportMeta {
  readonly id: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly source: string;
  readonly group?: string;
  readonly standards?: readonly string[];
}

const typedReports = rawReports as readonly LibraryReportMeta[];

export const LIBRARY_ROUTE_INDEX: LibraryRouteIndex = buildLibraryRouteIndex(
  typedReports as readonly RouteReportEntry[],
);

export const LIBRARY_REPORT_META_BY_ID: ReadonlyMap<string, LibraryReportMeta> =
  new Map(typedReports.map((report) => [report.id, report]));

export const LIBRARY_REPORT_META_BY_MODULE_ID: ReadonlyMap<
  string,
  LibraryReportMeta
> = new Map(
  typedReports.map((report) => [
    report.source.replace(/^calculations\//u, ''),
    report,
  ]),
);
