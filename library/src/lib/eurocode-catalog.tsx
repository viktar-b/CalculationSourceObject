import type { CatalogReportSummary } from '@cs-object/core';
import type {
  WorkspaceCatalogConfig,
  WorkspaceCatalogDiscipline,
  WorkspaceCatalogItem,
} from '@cs-object/react/workspace';
import type { ReactNode } from 'react';

export const EUROCODE_DISCIPLINES: readonly WorkspaceCatalogDiscipline[] = [
  {
    id: 'steel',
    label: 'Steel',
    shortLabel: 'Steel',
    railCode: 'EC3',
    code: 'EN 1993',
  },
  {
    id: 'concrete',
    label: 'Concrete',
    shortLabel: 'Conc',
    railCode: 'EC2',
    code: 'EN 1992',
  },
  {
    id: 'composite',
    label: 'Composite',
    shortLabel: 'Comp',
    railCode: 'EC4',
    code: 'EN 1994',
  },
  {
    id: 'timber',
    label: 'Timber',
    shortLabel: 'Timb',
    railCode: 'EC5',
    code: 'EN 1995',
  },
  {
    id: 'masonry',
    label: 'Masonry',
    shortLabel: 'Mas',
    railCode: 'EC6',
    code: 'EN 1996',
  },
  {
    id: 'geotech',
    label: 'Geotech',
    shortLabel: 'Geo',
    railCode: 'EC7',
    code: 'EN 1997',
  },
  {
    id: 'actions',
    label: 'Actions',
    shortLabel: 'Act',
    railCode: 'EC1',
    code: 'EN 1990/91',
  },
  {
    id: 'seismic',
    label: 'Seismic',
    shortLabel: 'Seis',
    railCode: 'EC8',
    code: 'EN 1998',
  },
  {
    id: 'aluminium',
    label: 'Aluminium',
    shortLabel: 'Alu',
    railCode: 'EC9',
    code: 'EN 1999',
  },
  {
    id: 'geometry',
    label: 'Geometry',
    shortLabel: 'Geom',
    railCode: '2D',
    code: 'Shared 2D',
    pinnedBottom: true,
  },
];

interface SteelProfileSpec {
  readonly key: string;
  readonly label: string;
  readonly order: number;
}

const STEEL_PROFILES: readonly SteelProfileSpec[] = [
  { key: 'hot-rolled-i', label: 'Hot-rolled I-section', order: 10 },
  { key: 'welded-i', label: 'Welded I-section', order: 20 },
  { key: 'pfc', label: 'Parallel flange channel (PFC)', order: 30 },
  { key: 'shs', label: 'Square hollow (SHS)', order: 40 },
  { key: 'rhs', label: 'Rectangular hollow (RHS)', order: 50 },
  { key: 'chs', label: 'Circular hollow (CHS)', order: 60 },
  { key: 'ehs', label: 'Elliptical hollow (EHS)', order: 70 },
  { key: 'equal-angle', label: 'Equal leg angle', order: 80 },
  { key: 'unequal-angle', label: 'Unequal leg angle', order: 90 },
  { key: 'b2b-equal-angle', label: 'Back-to-back equal angles', order: 100 },
  {
    key: 'b2b-unequal-angle',
    label: 'Back-to-back unequal angles',
    order: 110,
  },
  { key: 'tee-from-i', label: 'Tee split from I-section', order: 120 },
];

const STEEL_PROFILE_BY_KEY = new Map(
  STEEL_PROFILES.map((profile) => [profile.key, profile]),
);

const STEEL_TOPIC_ORDER = new Map<string, number>([
  ['Sections', 10],
  ['Summaries', 15],
  ['Effective Compression', 20],
  ['Compression Capacity', 30],
  ['Effective Bending', 40],
  ['Bending & LTB', 50],
  ['Shear & Web Force', 60],
  ['Tension Capacity', 70],
  ['Combined Interaction', 80],
  ['Member Design Checks', 90],
  ['Detailing & Fire', 95],
]);

function capitalizeFirst(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function slugToTitle(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) =>
      /^en\d+$/i.test(word) ? word.toUpperCase() : capitalizeFirst(word),
    )
    .join(' ');
}

const STANDARD_TO_DISCIPLINE: Record<string, string> = {
  en1990: 'actions',
  en1991: 'actions',
  en1992: 'concrete',
  en1993: 'steel',
  en1994: 'composite',
  en1995: 'timber',
  en1996: 'masonry',
  en1997: 'geotech',
  en1998: 'seismic',
  en1999: 'aluminium',
};

type ParsedCalculationSource =
  | {
      readonly kind: 'core';
      readonly domain: string;
      readonly rest: readonly string[];
    }
  | {
      readonly kind: 'standard';
      readonly standard: string;
      readonly edition: string;
      readonly jurisdiction: string;
      readonly layer: string;
      readonly rest: readonly string[];
    };

function parseCalculationSource(
  source: string | undefined,
): ParsedCalculationSource | null {
  if (!source) return null;
  const normalized = source.replace(/^calculations\//i, '').toLowerCase();
  const parts = normalized.split('/').filter(Boolean);
  if (parts[0] === 'core' && parts.length >= 2) {
    return {
      kind: 'core',
      domain: parts[1] ?? '',
      rest: parts.slice(2),
    };
  }
  if (parts[0] === 'standards' && parts.length >= 5) {
    return {
      kind: 'standard',
      standard: parts[1] ?? '',
      edition: parts[2] ?? '',
      jurisdiction: parts[3] ?? '',
      layer: parts[4] ?? '',
      rest: parts.slice(5),
    };
  }
  return null;
}

function formatJurisdictionBadge(jurisdiction: string): string {
  return jurisdiction.replace(/_na$/i, '').toUpperCase();
}

const NATIONAL_ANNEX_ID_RE =
  /^(uk|de|fr|nl|es|it|pl|se|no|dk|fi|at|ch|be|ie|pt|cz|sk|hu|ro|bg|hr|si|gr|is|in|is_na|in_na)-en199\d-/i;
const NATIONAL_ANNEX_GROUP_RE = /^National\s+Annexes\s*·\s*([A-Za-z_]+)/i;

function detectNationalAnnexJurisdiction(
  report: CatalogReportSummary,
  parsedSource: ParsedCalculationSource | null,
): string | null {
  if (parsedSource?.kind === 'standard') {
    if (
      parsedSource.standard.startsWith('en199') &&
      parsedSource.jurisdiction !== 'cen'
    ) {
      return parsedSource.jurisdiction;
    }
    return null;
  }
  const idMatch = NATIONAL_ANNEX_ID_RE.exec(report.id);
  if (idMatch?.[1]) {
    return idMatch[1].toLowerCase();
  }
  const groupMatch = NATIONAL_ANNEX_GROUP_RE.exec((report.group ?? '').trim());
  if (groupMatch?.[1]) {
    return groupMatch[1].toLowerCase();
  }
  return null;
}

function detectDisciplineId(
  report: CatalogReportSummary,
  parsedSource: ParsedCalculationSource | null,
): string {
  if (parsedSource?.kind === 'core') {
    return 'geometry';
  }
  if (parsedSource?.kind === 'standard') {
    const mapped = STANDARD_TO_DISCIPLINE[parsedSource.standard];
    if (mapped) return mapped;
  }

  const source = (report.source ?? '').toLowerCase();
  const group = (report.group ?? '').toLowerCase();
  const standards = (report.standards ?? []).map((s) => s.toLowerCase());
  const tags = new Set((report.tags ?? []).map((t) => t.toLowerCase()));

  if (
    source.includes('/core/geometry/') ||
    source.startsWith('calculations/core/geometry/') ||
    source.includes('/shared/geometry/') ||
    source.startsWith('calculations/shared/geometry/') ||
    group.includes('geometry')
  ) {
    return 'geometry';
  }
  if (
    source.includes('/steel/') ||
    source.includes('/en1993/') ||
    group.includes('en 1993') ||
    group.includes('steel')
  ) {
    return 'steel';
  }
  if (
    source.includes('/concrete/') ||
    source.includes('/en1992/') ||
    group.includes('en 1992') ||
    group.includes('concrete')
  ) {
    return 'concrete';
  }
  if (
    source.includes('/composite/') ||
    source.includes('/en1994/') ||
    group.includes('en 1994') ||
    group.includes('composite')
  ) {
    return 'composite';
  }
  if (
    source.includes('/timber/') ||
    source.includes('/en1995/') ||
    group.includes('en 1995') ||
    group.includes('timber')
  ) {
    return 'timber';
  }
  if (
    source.includes('/masonry/') ||
    source.includes('/en1996/') ||
    group.includes('en 1996') ||
    group.includes('masonry')
  ) {
    return 'masonry';
  }
  if (
    source.includes('/geotech/') ||
    source.includes('/en1997/') ||
    group.includes('en 1997') ||
    group.includes('geotech')
  ) {
    return 'geotech';
  }
  if (
    source.includes('/seismic/') ||
    source.includes('/en1998/') ||
    group.includes('en 1998') ||
    group.includes('seismic')
  ) {
    return 'seismic';
  }
  if (
    source.includes('/aluminium/') ||
    source.includes('/en1999/') ||
    group.includes('en 1999') ||
    group.includes('aluminium')
  ) {
    return 'aluminium';
  }
  if (
    source.includes('/actions/') ||
    source.includes('/en1990/') ||
    source.includes('/en1991/') ||
    group.includes('en 1990') ||
    group.includes('en 1991') ||
    group.includes('actions')
  ) {
    return 'actions';
  }

  if (standards.some((s) => s.includes('1993')) || tags.has('ec3'))
    return 'steel';
  if (standards.some((s) => s.includes('1992')) || tags.has('ec2'))
    return 'concrete';
  if (standards.some((s) => s.includes('1994')) || tags.has('ec4'))
    return 'composite';
  if (standards.some((s) => s.includes('1995')) || tags.has('ec5'))
    return 'timber';
  if (standards.some((s) => s.includes('1996')) || tags.has('ec6'))
    return 'masonry';
  if (standards.some((s) => s.includes('1997')) || tags.has('ec7'))
    return 'geotech';
  if (standards.some((s) => s.includes('1998')) || tags.has('ec8'))
    return 'seismic';
  if (standards.some((s) => s.includes('1999')) || tags.has('ec9'))
    return 'aluminium';
  if (
    standards.some((s) => s.includes('1990') || s.includes('1991')) ||
    tags.has('ec0') ||
    tags.has('ec1')
  ) {
    return 'actions';
  }

  return tags.has('geometry') ? 'geometry' : 'steel';
}

function detectSteelProfileKey(report: CatalogReportSummary): string {
  const tags = new Set((report.tags ?? []).map((t) => t.toLowerCase()));
  const id = report.id.toLowerCase();
  const title = report.title.toLowerCase();

  if (
    tags.has('welded-i') ||
    id.includes('welded-i') ||
    title.includes('welded i-section')
  ) {
    return 'welded-i';
  }
  if (
    tags.has('i-section') ||
    id.includes('hot-formed-i') ||
    title.includes('hot-rolled i-section')
  ) {
    return 'hot-rolled-i';
  }
  if (
    tags.has('pfc') ||
    id.includes('-pfc') ||
    title.includes('parallel flange channel')
  ) {
    return 'pfc';
  }
  if (
    tags.has('shs') ||
    id.includes('-shs') ||
    title.includes('square hollow')
  ) {
    return 'shs';
  }
  if (
    tags.has('rhs') ||
    id.includes('-rhs') ||
    title.includes('rectangular hollow')
  ) {
    return 'rhs';
  }
  if (
    tags.has('chs') ||
    id.includes('-chs') ||
    title.includes('circular hollow')
  ) {
    return 'chs';
  }
  if (
    tags.has('ehs') ||
    id.includes('-ehs') ||
    title.includes('elliptical hollow')
  ) {
    return 'ehs';
  }
  if (
    tags.has('double-angle') ||
    id.includes('back-to-back') ||
    title.includes('back-to-back')
  ) {
    return tags.has('unequal-angle') ||
      id.includes('unequal') ||
      title.includes('unequal')
      ? 'b2b-unequal-angle'
      : 'b2b-equal-angle';
  }
  if (
    tags.has('unequal-angle') ||
    id.includes('unequal-leg-angle') ||
    title.includes('unequal leg angle')
  ) {
    return 'unequal-angle';
  }
  if (
    tags.has('angle') ||
    id.includes('equal-leg-angle') ||
    title.includes('equal leg angle')
  ) {
    return 'equal-angle';
  }
  if (tags.has('tee') || id.includes('-tee-') || title.includes('tee split')) {
    return 'tee-from-i';
  }
  return 'other';
}

function detectSteelStep(report: CatalogReportSummary): {
  readonly order: number;
  readonly label: string;
} {
  const group = report.group ?? '';
  const id = report.id.toLowerCase();
  const title = report.title;
  const tags = new Set((report.tags ?? []).map((t) => t.toLowerCase()));

  if (group.includes('Sections') || tags.has('section-properties')) {
    return { order: 10, label: 'Section properties' };
  }
  if (group.includes('Summaries') || tags.has('summary')) {
    return { order: 15, label: 'Yield strength summary' };
  }
  if (
    group.includes('Effective Compression') ||
    id.includes('effective-compression')
  ) {
    return { order: 20, label: 'Effective compression' };
  }
  if (group.includes('Compression Capacity') || id.includes('compression')) {
    if (id.includes('web-connected') || /web-connected/i.test(title)) {
      return { order: 32, label: 'Compression (web-connected)' };
    }
    if (
      id.includes('one-leg') ||
      tags.has('annex-bb') ||
      /one-leg|bb\.1\.2/i.test(title)
    ) {
      return { order: 32, label: 'Compression (1-leg, BB.1.2)' };
    }
    return { order: 30, label: 'Compression capacity' };
  }
  if (group.includes('Effective Bending') || id.includes('effective-bending')) {
    return { order: 40, label: 'Effective bending' };
  }
  if (group.includes('Bending & LTB') || id.includes('bending')) {
    return tags.has('ltb') || /\bltb\b/i.test(title)
      ? { order: 50, label: 'Bending & LTB' }
      : { order: 50, label: 'Bending resistance' };
  }
  if (group.includes('Shear & Web Force') || tags.has('shear')) {
    return tags.has('web-bearing') ||
      tags.has('transverse-force') ||
      /web transverse/i.test(title)
      ? { order: 60, label: 'Shear & web force' }
      : { order: 60, label: 'Shear resistance' };
  }
  if (group.includes('Tension Capacity') || tags.has('tension')) {
    return /single-leg/i.test(title)
      ? { order: 70, label: 'Single-leg tension' }
      : { order: 70, label: 'Tension resistance' };
  }
  if (group.includes('Combined Interaction') || tags.has('interaction')) {
    return { order: 80, label: 'Combined interaction' };
  }
  if (group.includes('Member Design Checks') || tags.has('uls')) {
    if (tags.has('beam-column-check') || /beam-column/i.test(title)) {
      return { order: 92, label: 'ULS beam-column check' };
    }
    if (tags.has('beam-check') || /\bbeam\b/i.test(title)) {
      return { order: 90, label: 'ULS beam check' };
    }
  }
  if (group.includes('Detailing & Fire') || id.includes('detailing-fire')) {
    return { order: 95, label: 'Detailing & fire' };
  }
  return {
    order: 99,
    label: title.replace(/^EN\s*1993:\s*/i, '').trim() || report.id,
  };
}

function classifySteelClause(
  report: CatalogReportSummary,
): WorkspaceCatalogItem<CatalogReportSummary> {
  const id = report.id.toLowerCase();
  const title = report.title;
  const standards = report.standards ?? [];
  const stripEc3 = (text: string) =>
    capitalizeFirst(text.replace(/^EN\s*1993(?:-\d-\d)?\s+/i, '').trim());

  if (
    id.includes('elastic-constants') ||
    id.includes('yield-strength') ||
    id.includes('hollow-section-strength')
  ) {
    const badge = id.includes('elastic') ? '1-1' : 'Mat';
    const shortLabel = id.includes('yield-strength')
      ? 'EN 10025 / Table 3.1 yield & ultimate'
      : id.includes('hollow-section-strength')
        ? 'EN 10210 / 10219 hollow strength'
        : stripEc3(title);
    return {
      report,
      disciplineId: 'steel',
      layer: 'reference',
      sectionKey: 'ec3-materials',
      sectionLabel: 'Materials',
      sectionOrder: 10,
      shortLabel,
      badge,
    };
  }

  if (id.includes('tolerance')) {
    const cleaned = stripEc3(title)
      .replace(/\s+(?:rolling\s+)?tolerances$/i, '')
      .trim();
    return {
      report,
      disciplineId: 'steel',
      layer: 'reference',
      sectionKey: 'ec3-tolerances',
      sectionLabel: 'Rolling Tolerances',
      sectionOrder: 60,
      shortLabel: cleaned || stripEc3(title),
      badge: 'Tol',
    };
  }

  if (
    standards.some((s) => s.includes('1993-1-8')) ||
    id.includes('weld') ||
    id.includes('bolt')
  ) {
    return {
      report,
      disciplineId: 'steel',
      layer: 'reference',
      sectionKey: 'ec3-1-8',
      sectionLabel: 'EN 1993-1-8 · Connections',
      sectionOrder: 40,
      shortLabel: stripEc3(title),
      badge: '1-8',
    };
  }

  if (standards.some((s) => s.includes('1993-1-2')) || id.includes('fire')) {
    return {
      report,
      disciplineId: 'steel',
      layer: 'reference',
      sectionKey: 'ec3-1-2',
      sectionLabel: 'EN 1993-1-2 · Fire',
      sectionOrder: 50,
      shortLabel: stripEc3(title),
      badge: '1-2',
    };
  }

  if (
    id.includes('plate') ||
    id.includes('outstand') ||
    id.includes('internal-compression') ||
    id.includes('web-transverse') ||
    (standards.length === 1 && standards[0]?.includes('1993-1-5'))
  ) {
    return {
      report,
      disciplineId: 'steel',
      layer: 'reference',
      sectionKey: 'ec3-1-5',
      sectionLabel: 'EN 1993-1-5 · Plates & Webs',
      sectionOrder: 30,
      shortLabel: stripEc3(title),
      badge: '1-5',
    };
  }

  return {
    report,
    disciplineId: 'steel',
    layer: 'reference',
    sectionKey: 'ec3-1-1',
    sectionLabel: 'EN 1993-1-1 · Members',
    sectionOrder: 20,
    shortLabel: stripEc3(title),
    badge: '1-1',
  };
}

function classifyGeometryReport(
  report: CatalogReportSummary,
): WorkspaceCatalogItem<CatalogReportSummary> {
  const id = report.id.toLowerCase();
  const cleanTitle = (value: string) =>
    value.replace(/\s+section properties$/i, '').trim() || value;

  if (id.includes('fillet') || id.includes('toe-strip')) {
    return {
      report,
      disciplineId: 'geometry',
      layer: 'primary',
      sectionKey: 'geo-helpers',
      sectionLabel: 'Geometry Helpers',
      sectionIcon: 'clause',
      sectionOrder: 40,
      shortLabel: report.title,
    };
  }
  if (id.includes('hollow')) {
    const icon = id.includes('circle')
      ? 'chs'
      : id.includes('ellipse')
        ? 'ehs'
        : id.includes('square')
          ? 'shs'
          : 'rhs';
    return {
      report,
      disciplineId: 'geometry',
      layer: 'primary',
      sectionKey: 'geo-hollow',
      sectionLabel: 'Hollow Sections',
      sectionIcon: icon,
      sectionOrder: 20,
      shortLabel: cleanTitle(report.title),
    };
  }
  if (
    id.startsWith('square-') ||
    id.startsWith('rectangle-') ||
    id.startsWith('circle-') ||
    id.startsWith('ellipse-')
  ) {
    return {
      report,
      disciplineId: 'geometry',
      layer: 'primary',
      sectionKey: 'geo-solid',
      sectionLabel: 'Solid Shapes',
      sectionIcon: 'solid',
      sectionOrder: 10,
      shortLabel: cleanTitle(report.title),
    };
  }
  return {
    report,
    disciplineId: 'geometry',
    layer: 'primary',
    sectionKey: 'geo-open',
    sectionLabel: 'Open Profiles',
    sectionIcon: 'hot-rolled-i',
    sectionOrder: 30,
    shortLabel: cleanTitle(report.title),
  };
}

function classifyNationalAnnexReport(
  report: CatalogReportSummary,
  disciplineId: string,
  jurisdiction: string,
): WorkspaceCatalogItem<CatalogReportSummary> {
  const badge = formatJurisdictionBadge(jurisdiction);
  const jurKey = badge.toLowerCase();
  const sectionOrder = jurKey === 'uk' ? 70 : jurKey === 'de' ? 75 : 80;
  const isClause = report.kind === 'shared';
  const id = report.id.toLowerCase();

  let shortLabel: string | undefined;
  let order = isClause ? 10 : 20;

  if (id === 'uk-en1993-national-annex') {
    shortLabel = 'UK NDPs (NA.2.15 / NA.2.17)';
    order = 10;
  } else if (id === 'uk-en1993-ltb-curves') {
    shortLabel = 'UK LTB curves (NA.2.17)';
    order = 12;
  } else if (id === 'de-en1993-national-annex') {
    shortLabel = 'German NDPs (DIN /NA)';
    order = 10;
  } else if (!isClause) {
    const profileMeta: readonly [string, number] | null =
      id.includes('hot-rolled-i') || id.includes('hot-formed-i')
        ? ['I-section', 20]
        : id.includes('welded-i')
          ? ['Welded I', 30]
          : id.includes('-pfc-')
            ? ['PFC', 40]
            : id.includes('-rhs-')
              ? ['RHS', 50]
              : null;
    const stepMeta: readonly [string, number] | null = id.endsWith(
      '-bending-ltb',
    )
      ? ['Bending & LTB', 0]
      : id.endsWith('-beam-column-check')
        ? ['ULS beam-column', 3]
        : id.endsWith('-beam-check')
          ? ['ULS beam', 1]
          : id.endsWith('-interaction')
            ? ['Interaction', 2]
            : null;
    if (profileMeta && stepMeta) {
      shortLabel = `${profileMeta[0]}: ${stepMeta[0]}`;
      order = profileMeta[1] + stepMeta[1];
    }
  }

  if (!shortLabel) {
    const cleanedTitle = report.title
      .replace(/^UK\s+NA\s+to\s+BS\s+EN\s*199\d(?:-\d-\d)?\s*[:·-]?\s*/i, '')
      .replace(/^UK\s+NA\.2\.\d+\s*[:·-]?\s*/i, '')
      .replace(
        /^DIN\s+EN\s*199\d(?:-\d-\d)?\/NA(?:\s*\([^)]*\))?\s*[:·-]?\s*/i,
        '',
      )
      .replace(/^EN\s*199\d(?:-\d-\d)?\s*[:·-]?\s*/i, '')
      .trim();
    shortLabel = capitalizeFirst(cleanedTitle) || report.title;
  }

  return {
    report,
    disciplineId,
    layer: 'reference',
    sectionKey:
      disciplineId === 'steel'
        ? `ec3-national-annex-${jurKey}`
        : `${disciplineId}-national-annex-${jurKey}`,
    sectionLabel: `National Annex · ${badge}`,
    sectionOrder,
    shortLabel,
    badge,
    order,
  };
}

function classifyFutureEurocodeReport(
  report: CatalogReportSummary,
  disciplineId: string,
  parsedSource: ParsedCalculationSource | null,
): WorkspaceCatalogItem<CatalogReportSummary> {
  const isShared =
    report.kind === 'shared' ||
    (parsedSource?.kind === 'standard' && parsedSource.layer === 'clauses');
  const rawGroup = (report.group ?? '').trim();
  const cleanedGroup =
    rawGroup
      .replace(/^(?:Shared|EN\s*199\d(?:\/\d+)?)\s*[·:/]\s*/i, '')
      .trim() || 'General';

  // Prefer profile/element folder when source follows Layout A
  // calculations/standards/<std>/<ed>/<jur>/assemblies/<element>/<file>.cso.py
  // (with legacy calculations/<material>/en199X/<element>/<file>.cso.py fallback).
  let elementSlug: string | undefined;
  if (
    parsedSource?.kind === 'standard' &&
    parsedSource.layer === 'assemblies' &&
    parsedSource.rest.length >= 2
  ) {
    elementSlug = parsedSource.rest[0];
  } else {
    const sourceParts = (report.source ?? '').split('/').filter(Boolean);
    if (
      sourceParts.length >= 5 &&
      !isShared &&
      sourceParts[1] !== 'standards'
    ) {
      elementSlug = sourceParts[3];
    }
  }
  const sectionLabel = elementSlug ? slugToTitle(elementSlug) : cleanedGroup;
  const sectionKey = sectionLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const shortLabel =
    capitalizeFirst(
      report.title.replace(/^EN\s*199\d(?:-\d-\d)?\s*[:·-]?\s*/i, '').trim(),
    ) || report.title;

  const firstStd = report.standards?.[0] ?? '';
  const partMatch = /199\d-(\d-\d)/.exec(firstStd);

  return {
    report,
    disciplineId,
    layer: isShared ? 'reference' : 'primary',
    sectionKey,
    sectionLabel,
    topicKey: cleanedGroup.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    topicLabel: cleanedGroup,
    shortLabel,
    topicItemLabel: shortLabel,
    ...(isShared && partMatch?.[1] ? { badge: partMatch[1] } : {}),
  };
}

export function classifyEurocodeReport(
  report: CatalogReportSummary,
): WorkspaceCatalogItem<CatalogReportSummary> {
  const parsedSource = parseCalculationSource(report.source);
  const disciplineId = detectDisciplineId(report, parsedSource);

  if (disciplineId === 'geometry') {
    return classifyGeometryReport(report);
  }

  const nationalAnnexJurisdiction = detectNationalAnnexJurisdiction(
    report,
    parsedSource,
  );
  if (nationalAnnexJurisdiction) {
    return classifyNationalAnnexReport(
      report,
      disciplineId,
      nationalAnnexJurisdiction,
    );
  }

  if (disciplineId === 'steel') {
    if (
      report.kind === 'shared' ||
      (parsedSource?.kind === 'standard' && parsedSource.layer === 'clauses')
    ) {
      return classifySteelClause(report);
    }
    const profileKey = detectSteelProfileKey(report);
    const profile = STEEL_PROFILE_BY_KEY.get(profileKey) ?? {
      key: 'other',
      label: 'Other sections',
      order: 999,
    };
    const step = detectSteelStep(report);
    const topicLabel =
      (report.group ?? 'General').replace(/^EN\s*1993\s*[·:]\s*/i, '').trim() ||
      'General';
    let topicItemLabel = profile.label;
    if (step.label.includes('web-connected')) {
      topicItemLabel += ' (web-conn.)';
    } else if (step.label.includes('BB.1.2')) {
      topicItemLabel += ' (1-leg, BB.1.2)';
    } else if (step.label === 'Single-leg tension') {
      topicItemLabel += ' (1-leg)';
    } else if (step.label === 'ULS beam check') {
      topicItemLabel += ' · Beam';
    } else if (step.label === 'ULS beam-column check') {
      topicItemLabel += ' · Beam-col';
    } else if (step.label === 'Shear & web force') {
      topicItemLabel += ' · shear + web';
    } else if (step.label === 'Bending resistance') {
      topicItemLabel += ' (bending)';
    }

    return {
      report,
      disciplineId: 'steel',
      layer: 'primary',
      sectionKey: profile.key,
      sectionLabel: profile.label,
      sectionOrder: profile.order,
      sectionIcon: profile.key,
      topicKey: topicLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      topicLabel,
      topicOrder: STEEL_TOPIC_ORDER.get(topicLabel) ?? 500,
      shortLabel: step.label,
      topicItemLabel,
      order: step.order,
    };
  }

  return classifyFutureEurocodeReport(report, disciplineId, parsedSource);
}

export function renderEurocodeSectionIcon(iconKey: string): ReactNode {
  const common = {
    className: 'size-3.5 shrink-0',
    viewBox: '0 0 14 14',
    fill: 'none',
    stroke: 'currentColor',
  };

  switch (iconKey) {
    case 'hot-rolled-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.5 2.25h9M2.5 11.75h9M7 2.25v9.5"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M5.6 2.8q1.4 0 1.4 1.4m1.4-1.4q-1.4 0-1.4 1.4m-1.4 7q1.4 0 1.4-1.4m1.4 1.4q-1.4 0-1.4-1.4"
            strokeWidth="0.9"
          />
        </svg>
      );
    case 'welded-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.25 2.25h9.5M2.25 11.75h9.5M7 2.25v9.5"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      );
    case 'pfc':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M10.25 2.25h-6v9.5h6"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'shs':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="2.75"
            y="2.75"
            width="8.5"
            height="8.5"
            rx="1.4"
            strokeWidth="1.45"
          />
        </svg>
      );
    case 'rhs':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="3.75"
            y="1.85"
            width="6.5"
            height="10.3"
            rx="1.3"
            strokeWidth="1.45"
          />
        </svg>
      );
    case 'chs':
      return (
        <svg aria-hidden="true" {...common}>
          <circle cx="7" cy="7" r="4.5" strokeWidth="1.45" />
        </svg>
      );
    case 'ehs':
      return (
        <svg aria-hidden="true" {...common}>
          <ellipse cx="7" cy="7" rx="3.3" ry="4.9" strokeWidth="1.45" />
        </svg>
      );
    case 'equal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M3.25 2.5v8.75h8.25"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'unequal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M4.25 1.85v9.9h5.75"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'b2b-equal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M5.75 3.25v7.5H1.75M8.25 3.25v7.5h4"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'b2b-unequal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M5.75 2v9.5H2.5M8.25 2v9.5h3.25"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'tee-from-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.25 2.75h9.5M7 2.75v8.75"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'solid':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="2.75"
            y="2.75"
            width="8.5"
            height="8.5"
            rx="1"
            fill="currentColor"
            fillOpacity="0.16"
            strokeWidth="1.35"
          />
        </svg>
      );
    case 'clause':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M3 3.5h8M3 7h8M3 10.5h5"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="3"
            y="3"
            width="8"
            height="8"
            strokeWidth="1.3"
            strokeDasharray="2 1.5"
          />
        </svg>
      );
  }
}

export const eurocodeCatalog: WorkspaceCatalogConfig<CatalogReportSummary> = {
  disciplines: EUROCODE_DISCIPLINES,
  classify: classifyEurocodeReport,
  renderIcon: renderEurocodeSectionIcon,
  viewLabels: {
    sections: 'Sections',
    topics: 'Topics',
    clauses: 'Clauses',
  },
  railGrowthHint: 'EN 1990–1999 disciplines appear here as modules are added',
};
