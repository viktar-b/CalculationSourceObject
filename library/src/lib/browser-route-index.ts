import rawReports from '../../reports.json';
import {
  buildLibraryRouteIndex,
  type LibraryRouteIndex,
  type RouteReportEntry,
} from './routes.ts';

export const LIBRARY_ROUTE_INDEX: LibraryRouteIndex = buildLibraryRouteIndex(
  rawReports as readonly RouteReportEntry[],
);
