import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogReportSummary } from '@cs-object/core';
import type { WorkspaceReportsNavSection } from '@cs-object/react/workspace';
import { describe, expect, test } from 'vitest';
import { extractFunctionParamNames } from '../../library/api/_lib/manifest.ts';
import { listSectionSeries } from '../../library/catalog/index.ts';
import {
  buildLibraryNavSections,
  extractStickyInputsForProfile,
  filterPreservedInputsForRegionSwitch,
  projectStickyInputsForReport,
  type RegionScopeFilter,
  STEEL_PROFILES,
} from '../../library/src/lib/eurocode-catalog.tsx';
import {
  CEN_REPORT_SCALAR_NDP_KEYS,
  classifyReportRegionalStatus,
  type DesignBasisId,
  formatBasisNdpChips,
  hasDifferingScalarNdpsForReport,
  isCenReportAffectedByAnyBasis,
  isSeriesPrimaryForBasis,
  orderCompatibleSeriesForBasis,
  orderSeriesGroupsForBasis,
  resolveDifferingScalarNdpsForReport,
  resolveReportIdForRegion,
  resolveScalarNdpsForReport,
  SCALAR_NDP_TRACKED_KEYS,
  UK_CLASS3_OVERLAY_PAIRS,
} from '../../library/src/tables/table-config.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

function loadLibraryCatalog(): CatalogReportSummary[] {
  return JSON.parse(
    readFileSync(join(root, 'library/reports.json'), 'utf8'),
  ) as CatalogReportSummary[];
}

function buildSectionsForRegion(
  reports: readonly CatalogReportSummary[],
  region: DesignBasisId,
  explicitRouteReportId?: string,
  options?: {
    readonly sheetsRegionFilter?: RegionScopeFilter;
    readonly seriesRegionFilter?: RegionScopeFilter;
  },
) {
  return buildLibraryNavSections({
    reports,
    region,
    onRegionChange: () => {},
    sheetsRegionFilter: options?.sheetsRegionFilter,
    onSheetsRegionFilterChange: () => {},
    seriesRegionFilter: options?.seriesRegionFilter,
    onSeriesRegionFilterChange: () => {},
    activeReportId: explicitRouteReportId ?? reports[0]?.id,
    explicitRouteReportId,
    isTablesActive: false,
    activeSeriesId: 'ipe',
    activeTableMode: 'properties',
    seriesList: [],
    buildReportHref: (report, opts) =>
      opts?.syncRegion ? `/${report.id}?sync=${opts.syncRegion}` : `/${report.id}`,
    onSelectReport: () => {},
    onSelectSeries: () => {},
    tablesSurface: {
      label: 'Series Tables',
      shortLabel: 'Tables',
      railCode: '⊞',
      code: 'EN 1993',
      href: `/tables/en/ipe/properties?basis=${region}`,
      count: 20,
      renderSidebar: () => null,
      renderMain: () => null,
    },
  });
}

describe('library sidebar taxonomy, regional overlays, sticky inputs, and unified search', () => {
  test('accounts for all 174 library/reports.json sheets with three uniform EC3 tree sections and zero duplicate clause badges', () => {
    const reports = loadLibraryCatalog();
    expect(reports).toHaveLength(174);

    // Every profile accordion label is strictly under 17 characters
    expect(STEEL_PROFILES).toHaveLength(12);
    expect(STEEL_PROFILES.map((p) => p.label)).toEqual([
      'Hot-rolled I & H',
      'Welded I',
      'Channel (PFC)',
      'SHS (square)',
      'RHS (rect.)',
      'CHS (circular)',
      'EHS (elliptical)',
      'Equal angle',
      'Unequal angle',
      'Double equal L',
      'Double unequal L',
      'Tee (from I/H)',
    ]);
    for (const profile of STEEL_PROFILES) {
      expect(profile.label.length, profile.label).toBeLessThan(17);
    }

    const cenSections = buildSectionsForRegion(reports, 'cen');
    expect(cenSections.map((s) => s.id)).toEqual([
      'steel',
      'tables',
      'geometry',
    ]);

    const steel =
      cenSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const tables = cenSections[1];
    const geometry =
      cenSections[2] as WorkspaceReportsNavSection<CatalogReportSummary>;

    expect(steel.kind).toBe('reports');
    expect(steel.railCode).toBe('EC3');
    expect(steel.shortLabel).toBe('Sheets');
    expect(steel.headerSlot).toBeDefined();

    expect(tables?.kind).toBe('surface');
    expect(tables?.parentId).toBe('steel');
    expect(tables?.railCode).toBe('⊞');
    expect(tables?.headerSlot).toBeDefined();

    expect(geometry.kind).toBe('reports');
    expect(geometry.railCode).toBe('2D');
    expect(geometry.pinnedBottom).toBe(true);

    // Three uniform collapsible tree sections inside EC3 Sheets
    expect(steel.treeSections?.map((t) => t.label)).toEqual([
      'Members',
      'Connections · 1-8',
      'Clauses & Data',
    ]);
    expect(steel.treeSections?.[0]?.defaultOpen).toBe(true);
    expect(steel.treeSections?.[1]?.defaultOpen).toBe(false);
    expect(steel.treeSections?.[2]?.defaultOpen).toBe(false);

    const members = steel.treeSections?.[0]?.groups ?? [];
    const connections = steel.treeSections?.[1]?.items ?? [];
    const clauseGroups = steel.treeSections?.[2]?.groups ?? [];
    const geoGroups = geometry.groups ?? [];

    expect(members).toHaveLength(12);
    const memberItems = members.flatMap((g) => g.items);
    expect(memberItems).toHaveLength(106);
    expect(connections).toHaveLength(4);
    expect(clauseGroups.map((g) => [g.label, g.items.length])).toEqual([
      ['Materials', 3],
      ['Product tolerances', 5],
      ['EN 1993-1-1 · Members', 10],
      ['EN 1993-1-5 · Plates & Webs', 3],
      ['EN 1993-1-2 · Fire', 3],
    ]);
    expect(geoGroups.map((g) => [g.label, g.items.length])).toEqual([
      ['Solid Shapes', 4],
      ['Hollow Sections', 4],
      ['Open Profiles', 11],
      ['Geometry Helpers', 2],
    ]);

    // Zero duplicate per-row clause badges in CEN tree (no 1-1, 1-5, 1-8, 1-2, Mat, Tol, UK, DE)
    for (const item of [
      ...memberItems,
      ...connections,
      ...clauseGroups.flatMap((g) => g.items),
      ...geoGroups.flatMap((g) => g.items),
    ]) {
      expect(item.badge, item.report.id).toBeUndefined();
    }

    // Zero blank or duplicate item labels inside any group
    for (const group of [...members, ...clauseGroups, ...geoGroups]) {
      const seen = new Set<string>();
      for (const item of group.items) {
        const label = (item.label ?? '').trim();
        expect(
          label.length,
          `${group.label} / ${item.report.id}`,
        ).toBeGreaterThan(0);
        expect(seen.has(label), `Duplicate "${label}" in ${group.label}`).toBe(
          false,
        );
        seen.add(label);
      }
    }

    // Section & material summary lives in trailing reference slot inside Hot-rolled I & H (not between Gross properties & Effective area)
    const hotRolledI = members.find((g) => g.id === 'member:hot-rolled-i');
    expect(hotRolledI?.items.map((i) => [i.label, i.subGroup, i.separatorBefore])).toEqual([
      ['Gross properties', 'Section', undefined],
      ['Effective area (compression)', 'Section', undefined],
      ['Effective modulus (bending)', 'Section', undefined],
      ['Compression & buckling', 'Resistances', undefined],
      ['Bending & LTB', 'Resistances', undefined],
      ['Shear & web transverse force', 'Resistances', undefined],
      ['Axial tension', 'Resistances', undefined],
      ['Compression & biaxial bending', 'Resistances', undefined],
      ['ULS beam check', 'Design Checks', undefined],
      ['ULS beam-column check', 'Design Checks', undefined],
      ['Detailing & fire', undefined, true],
      ['Section & material summary', undefined, true],
    ]);

    // CHS/SHS bending & hollow shear render accurate non-LTB / non-web labels
    const chs = members.find((g) => g.id === 'member:chs');
    expect(
      chs?.items.find((i) => i.report.id === 'en1993-chs-bending-ltb')?.label,
    ).toBe('Bending resistance');
    expect(
      chs?.items.find((i) => i.report.id === 'en1993-chs-shear')?.label,
    ).toBe('Shear resistance');
    const shs = members.find((g) => g.id === 'member:shs');
    expect(
      shs?.items.find((i) => i.report.id === 'en1993-shs-bending-ltb')?.label,
    ).toBe('Bending resistance');
    const ehs = members.find((g) => g.id === 'member:ehs');
    expect(
      ehs?.items.find((i) => i.report.id === 'en1993-ehs-bending')?.label,
    ).toBe('Cross-section bending');

    // Every single report in reports.json is accounted for across CEN + UK + DE trees
    const ukSections = buildSectionsForRegion(reports, 'uk');
    const deSections = buildSectionsForRegion(reports, 'de');
    const collectIds = (
      sections: ReturnType<typeof buildSectionsForRegion>,
    ) => {
      const ids = new Set<string>();
      for (const s of sections) {
        if (s.kind !== 'reports') continue;
        for (const t of s.treeSections ?? []) {
          for (const g of t.groups ?? []) {
            for (const item of g.items) ids.add(item.report.id);
          }
          for (const item of t.items ?? []) ids.add(item.report.id);
        }
        for (const g of s.groups ?? []) {
          for (const item of g.items) ids.add(item.report.id);
        }
      }
      return ids;
    };
    const allReachableIds = new Set([
      ...collectIds(cenSections),
      ...collectIds(ukSections),
      ...collectIds(deSections),
    ]);
    expect(allReachableIds.size).toBe(reports.length);
    for (const report of reports) {
      expect(allReachableIds.has(report.id), `Missing ${report.id}`).toBe(true);
    }
  });

  test('swaps all 16 UK Class 3 overlays in place inside Members and exposes active region National Annex clauses', () => {
    const reports = loadLibraryCatalog();
    expect(UK_CLASS3_OVERLAY_PAIRS).toHaveLength(16);

    const ukSections = buildSectionsForRegion(reports, 'uk');
    const ukSteel =
      ukSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const ukMembers = ukSteel.treeSections?.[0]?.groups ?? [];
    const ukClauses = ukSteel.treeSections?.[2]?.groups ?? [];

    // Member total remains 106 (16 overlays swapped in place, never duplicated)
    const ukMemberItems = ukMembers.flatMap((g) => g.items);
    expect(ukMemberItems).toHaveLength(106);

    const ukSwappedItems = ukMemberItems.filter((item) =>
      item.report.id.startsWith('uk-'),
    );
    expect(ukSwappedItems).toHaveLength(16);
    for (const item of ukSwappedItems) {
      expect(item.badge).toBe('UK');
      expect(item.badgeTone).toBe('accent');
    }

    // Only the 4 profiles with Class 3 overlays get the group UK badge
    expect(ukMembers.filter((g) => g.badge === 'UK').map((g) => g.id)).toEqual([
      'member:hot-rolled-i',
      'member:welded-i',
      'member:pfc',
      'member:rhs',
    ]);

    // UK National Annex (2) appears at top of Clauses & Data under UK
    expect(ukClauses[0]?.label).toBe('UK National Annex');
    expect(ukClauses[0]?.items.map((i) => i.report.id)).toEqual([
      'uk-en1993-national-annex',
      'uk-en1993-ltb-curves',
    ]);
    expect(ukClauses.some((g) => g.label.includes('DE National Annex'))).toBe(
      false,
    );

    // DE National Annex (1) appears at top of Clauses & Data under DE
    const deSections = buildSectionsForRegion(reports, 'de');
    const deSteel =
      deSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const deClauses = deSteel.treeSections?.[2]?.groups ?? [];
    expect(deClauses[0]?.label).toBe('DE National Annex');
    expect(deClauses[0]?.items.map((i) => i.report.id)).toEqual([
      'de-en1993-national-annex',
    ]);
    expect(deClauses.some((g) => g.label.includes('UK National Annex'))).toBe(
      false,
    );

    // Round-trip resolution for every single one of the 16 Class 3 pairs
    for (const pair of UK_CLASS3_OVERLAY_PAIRS) {
      expect(resolveReportIdForRegion(pair.cenReportId, 'uk')).toBe(
        pair.ukReportId,
      );
      expect(resolveReportIdForRegion(pair.ukReportId, 'cen')).toBe(
        pair.cenReportId,
      );
      expect(resolveReportIdForRegion(pair.ukReportId, 'de')).toBe(
        pair.cenReportId,
      );
      expect(resolveReportIdForRegion(pair.cenReportId, 'de')).toBe(
        pair.cenReportId,
      );
    }
  });

  test('unified search spans all 174 sheets and all 20 series with cross-region discovery', () => {
    const reports = loadLibraryCatalog();
    const cenSections = buildSectionsForRegion(reports, 'cen');
    const steel =
      cenSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    expect(steel.search).toBeDefined();

    // Searching "NA.2.17" under CEN surfaces UK sheets under Other Regions (switches region)
    const naHits = steel.search?.('NA.2.17') ?? [];
    const otherGroup = naHits.find((g) => g.id === 'search-other-regions');
    expect(otherGroup).toBeDefined();
    expect(otherGroup?.label).toBe('Other Regions (switches region)');
    const ukLtbHit = otherGroup?.items.find(
      (i) => i.id === 'other:uk-en1993-ltb-curves',
    );
    expect(ukLtbHit).toBeDefined();
    expect(ukLtbHit?.label).toBe('LTB curves (NA.2.17)');
    expect(ukLtbHit?.title).toBe(
      'UK NA to BS EN 1993: Lateral-torsional buckling curve parameters (NA.2.17)',
    );
    expect(ukLtbHit?.subtext).toBe('National Annex · UK · NA to BS EN 1993-1-1');
    expect(ukLtbHit?.subtext).not.toContain('uk-en1993-ltb-curves');

    // Unified search matches shortTitle terms and uses clean Scope · Jurisdiction · Standard subtext (no raw IDs)
    const beamHits = steel.search?.('ULS beam check') ?? [];
    const matchingSheets = beamHits.find((g) => g.id === 'search-sheets');
    const hotRolledBeamHit = matchingSheets?.items.find(
      (i) => i.id === 'sheet:en1993-hot-formed-i-beam-check',
    );
    expect(hotRolledBeamHit?.label).toBe('ULS beam check');
    expect(hotRolledBeamHit?.subtext).toBe(
      'Hot-rolled I & H · CEN · EN 1993-1-1',
    );
    expect(hotRolledBeamHit?.subtext).not.toContain(
      'en1993-hot-formed-i-beam-check',
    );

    // Searching "IPE" surfaces Series Tables group AND matching sheets
    const ipeHits = steel.search?.('IPE') ?? [];
    const seriesGroup = ipeHits.find((g) => g.id === 'search-series');
    expect(seriesGroup).toBeDefined();
    expect(seriesGroup?.items.some((i) => i.id === 'series:ipe')).toBe(true);

    // Searching "EN" returns all 20 series in Series Tables with accurate fallback product standards
    const enHits = steel.search?.('EN') ?? [];
    const enSeriesGroup = enHits.find((g) => g.id === 'search-series');
    expect(enSeriesGroup?.items).toHaveLength(20);
    expect(
      enSeriesGroup?.items.find((i) => i.id === 'series:chs-hf')?.subtext,
    ).toContain('EN 10210-2');
    expect(
      enSeriesGroup?.items.find((i) => i.id === 'series:equal-angle')?.subtext,
    ).toContain('EN 10056-1');
  });

  test('filterPreservedInputsForRegionSwitch strips untouched NDPs and pair-specific keys while preserving shared inputs', () => {
    // CEN -> UK on hot-rolled-i strips CEN-only beta_lt/lambda_lt_0/gamma_m1 and omits ?basis=uk
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-beam-check',
        toReportId: 'uk-en1993-hot-rolled-i-beam-check',
        fromRegion: 'cen',
        toRegion: 'uk',
        currentInputs: {
          section_depth: '454.6',
          applied_moment_y: '250',
          gamma_m1: '1.0',
          beta_lt: '0.75',
          lambda_lt_0: '0.4',
        },
      }),
    ).toEqual({
      section_depth: '454.6',
      applied_moment_y: '250',
    });

    // UK -> CEN on PFC strips UK-only ltb_method & moment_modification_kc
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'uk-en1993-pfc-beam-check',
        toReportId: 'en1993-pfc-beam-check',
        fromRegion: 'uk',
        toRegion: 'cen',
        currentInputs: {
          section_depth: '300',
          ltb_method: '1',
          moment_modification_kc: '0.86',
          applied_moment_y: '80',
        },
      }),
    ).toEqual({
      section_depth: '300',
      applied_moment_y: '80',
    });

    // DE -> CEN on Class 1 sheet strips untouched gamma_m1=1.1, preserves custom eta=1.15 & loads
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-shear-web',
        toReportId: 'en1993-hot-formed-i-shear-web',
        fromRegion: 'de',
        toRegion: 'cen',
        currentInputs: {
          basis: 'de',
          gamma_m1: '1.1',
          eta: '1.15',
          applied_shear: '180',
        },
      }),
    ).toEqual({
      eta: '1.15',
      applied_shear: '180',
    });

    // CEN -> UK on Class 1 sheet sets basis=uk
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-shear-web',
        toReportId: 'en1993-hot-formed-i-shear-web',
        fromRegion: 'cen',
        toRegion: 'uk',
        currentInputs: {
          section_depth: '300',
        },
      }),
    ).toEqual({
      basis: 'uk',
      section_depth: '300',
    });
  });

  test('projectStickyInputsForReport omits steel_grade on properties/detailing-fire and manufacturing_process on CHS/EHS properties', () => {
    const hotRolledSticky = extractStickyInputsForProfile('hot-rolled-i', {
      section_depth: 454.6,
      section_width: 191.3,
      web_thickness: 9.9,
      flange_thickness: 16.0,
      root_radius: 10.2,
      steel_grade: 355,
      applied_moment_y: 250,
    });
    expect(hotRolledSticky).not.toHaveProperty('applied_moment_y');
    expect(hotRolledSticky.steel_grade).toBe(355);

    expect(
      projectStickyInputsForReport(
        'en1993-hot-formed-i-section',
        hotRolledSticky,
      ),
    ).not.toHaveProperty('steel_grade');
    expect(
      projectStickyInputsForReport(
        'en1993-hot-formed-i-detailing-fire',
        hotRolledSticky,
      ),
    ).not.toHaveProperty('steel_grade');
    expect(
      projectStickyInputsForReport(
        'uk-en1993-hot-rolled-i-bending-ltb',
        hotRolledSticky,
      ).steel_grade,
    ).toBe('355');

    const chsSticky = extractStickyInputsForProfile('chs', {
      outside_diameter: 168.3,
      wall_thickness: 6.3,
      manufacturing_process: 1,
      steel_grade: 355,
    });
    expect(projectStickyInputsForReport('en1993-chs', chsSticky)).toEqual({
      outside_diameter: '168.3',
      wall_thickness: '6.3',
    });
    expect(
      projectStickyInputsForReport(
        'en1993-chs-capacity-compression',
        chsSticky,
      ),
    ).toEqual({
      outside_diameter: '168.3',
      wall_thickness: '6.3',
      manufacturing_process: '1',
      steel_grade: '355',
    });
  });

  test('resolveScalarNdpsForReport preserves UK NA Table NA.1 gamma_m2 = 1.25 on EN 1993-1-8 connections while applying NA.2.15 gamma_m2 = 1.1 to EN 1993-1-1 tension', () => {
    expect(
      resolveScalarNdpsForReport('en1993-bolt-nonpreloaded', 'uk').gamma_m2,
    ).toBe(1.25);
    expect(
      resolveScalarNdpsForReport('en1993-fillet-weld', 'uk').gamma_m2,
    ).toBe(1.25);
    expect(
      resolveScalarNdpsForReport('en1993-hot-formed-i-tension', 'uk').gamma_m2,
    ).toBe(1.1);
    expect(
      resolveScalarNdpsForReport('en1993-tension-resistance', 'uk').gamma_m2,
    ).toBe(1.1);
    expect(
      resolveScalarNdpsForReport('en1993-welded-i-shear-web', 'uk').eta,
    ).toBe(1.0);
    expect(
      resolveScalarNdpsForReport('en1993-welded-i-shear-web', 'de').gamma_m1,
    ).toBe(1.1);

    // Switching UK -> CEN on a connection sheet preserves a custom gamma_m2 = 1.1 override (not treated as UK default)
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-bolt-nonpreloaded',
        toReportId: 'en1993-bolt-nonpreloaded',
        fromRegion: 'uk',
        toRegion: 'cen',
        currentInputs: {
          basis: 'uk',
          gamma_m2: '1.1',
        },
      }),
    ).toEqual({
      gamma_m2: '1.1',
    });

    // Switching UK -> CEN on a connection sheet strips untouched UK Table NA.1 default gamma_m2 = 1.25
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-fillet-weld',
        toReportId: 'en1993-fillet-weld',
        fromRegion: 'uk',
        toRegion: 'cen',
        currentInputs: {
          basis: 'uk',
          gamma_m2: '1.25',
        },
      }),
    ).toEqual({});

    // Unaffected CEN sheets omit noisy ?basis=de / ?basis=uk on region switch
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-section',
        toReportId: 'en1993-hot-formed-i-section',
        fromRegion: 'cen',
        toRegion: 'de',
        currentInputs: { section_depth: '300' },
      }),
    ).toEqual({ section_depth: '300' });
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-bolt-nonpreloaded',
        toReportId: 'en1993-bolt-nonpreloaded',
        fromRegion: 'cen',
        toRegion: 'uk',
        currentInputs: {},
      }),
    ).toEqual({});
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-tension',
        toReportId: 'en1993-hot-formed-i-tension',
        fromRegion: 'cen',
        toRegion: 'de',
        currentInputs: {},
      }),
    ).toEqual({});
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-tension',
        toReportId: 'en1993-hot-formed-i-tension',
        fromRegion: 'cen',
        toRegion: 'uk',
        currentInputs: {},
      }),
    ).toEqual({ basis: 'uk' });
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-capacity-compression',
        toReportId: 'en1993-hot-formed-i-capacity-compression',
        fromRegion: 'cen',
        toRegion: 'de',
        currentInputs: {},
      }),
    ).toEqual({ basis: 'de' });
    expect(
      filterPreservedInputsForRegionSwitch({
        fromReportId: 'en1993-hot-formed-i-capacity-compression',
        toReportId: 'en1993-hot-formed-i-capacity-compression',
        fromRegion: 'cen',
        toRegion: 'uk',
        currentInputs: {},
      }),
    ).toEqual({});
  });

  test('CEN_REPORT_SCALAR_NDP_KEYS matches every .cso.py calculate() signature with zero drift', () => {
    const manifest = JSON.parse(
      readFileSync(join(root, 'library/reports.json'), 'utf8'),
    ) as readonly {
      readonly id: string;
      readonly source: string;
      readonly function: string;
    }[];

    const actual: Record<string, string[]> = {};
    for (const entry of manifest) {
      if (!entry.source.includes('/cen/')) continue;
      const pySource = readFileSync(
        join(root, 'library', entry.source),
        'utf8',
      );
      const paramNames = extractFunctionParamNames(pySource, entry.function);
      expect(paramNames, `Failed to parse ${entry.source}`).toBeDefined();
      const matched = SCALAR_NDP_TRACKED_KEYS.filter((key) =>
        paramNames?.includes(key),
      );
      if (matched.length > 0) {
        actual[entry.id] = [...matched];
      }
    }

    expect(CEN_REPORT_SCALAR_NDP_KEYS).toEqual(actual);

    // Exact DE & UK scalar NDP footprints across all 174 reports
    const deAffected = manifest.filter((entry) =>
      hasDifferingScalarNdpsForReport(entry.id, 'de'),
    );
    const ukNonOverlayScalar = manifest.filter(
      (entry) =>
        !UK_CLASS3_OVERLAY_PAIRS.some((pair) => pair.cenReportId === entry.id) &&
        hasDifferingScalarNdpsForReport(entry.id, 'uk'),
    );
    expect(deAffected).toHaveLength(42);
    expect(ukNonOverlayScalar).toHaveLength(21);

    // Connection reports keep UK gamma_m2 = 1.25 (zero difference from CEN)
    expect(
      resolveDifferingScalarNdpsForReport('en1993-bolt-nonpreloaded', 'uk'),
    ).toEqual({});
    expect(
      resolveDifferingScalarNdpsForReport('en1993-fillet-weld', 'uk'),
    ).toEqual({});
    expect(isCenReportAffectedByAnyBasis('en1993-bolt-nonpreloaded')).toBe(
      false,
    );
    expect(isCenReportAffectedByAnyBasis('en1993-hot-formed-i-section')).toBe(
      false,
    );
    expect(
      isCenReportAffectedByAnyBasis('en1993-hot-formed-i-capacity-compression'),
    ).toBe(true);
    expect(
      isCenReportAffectedByAnyBasis('en1993-hot-formed-i-beam-check'),
    ).toBe(true);

    // Active basis NDP chips reflect defaults and custom explicit overrides
    expect(
      formatBasisNdpChips('en1993-hot-formed-i-capacity-compression', 'de'),
    ).toEqual([{ key: 'gamma_m1', label: 'γ_M1', value: '1.1', custom: false }]);
    expect(
      formatBasisNdpChips('en1993-hot-formed-i-shear-web', 'uk'),
    ).toEqual([{ key: 'eta', label: 'η', value: '1.0', custom: false }]);
    expect(
      formatBasisNdpChips('en1993-hot-formed-i-shear-web', 'uk', {
        eta: '1.15',
      }),
    ).toEqual([{ key: 'eta', label: 'η', value: '1.15', custom: true }]);
    expect(
      formatBasisNdpChips('en1993-hot-formed-i-tension', 'uk'),
    ).toEqual([{ key: 'gamma_m2', label: 'γ_M2', value: '1.1', custom: false }]);
    expect(
      formatBasisNdpChips('en1993-hot-formed-i-section', 'de'),
    ).toEqual([]);
  });

  test('badges Class 1 DE/UK sheets and filters sidebar trees accurately when regional-only scope is active', () => {
    const reports = loadLibraryCatalog();

    // DE all view: 42 muted DE Class 1 items + 1 accent DE NA clause, 92 unbadged CEN items
    const deAllSections = buildSectionsForRegion(reports, 'de');
    const deAllSteel =
      deAllSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const deAllMemberItems = (
      deAllSteel.treeSections?.[0]?.groups ?? []
    ).flatMap((g) => g.items);
    const deAllClauseItems = (
      deAllSteel.treeSections?.[2]?.groups ?? []
    ).flatMap((g) => g.items);

    const deBadgedMembers = deAllMemberItems.filter((i) => i.badge === 'DE');
    expect(deBadgedMembers).toHaveLength(38);
    expect(deBadgedMembers.every((i) => i.badgeTone === 'muted')).toBe(true);
    expect(
      deAllMemberItems.find(
        (i) => i.report.id === 'en1993-hot-formed-i-section',
      )?.badge,
    ).toBeUndefined();
    expect(
      deAllClauseItems.filter((i) => i.badge === 'DE' && i.badgeTone === 'muted'),
    ).toHaveLength(4);
    expect(
      deAllClauseItems.find(
        (i) => i.report.id === 'de-en1993-national-annex',
      ),
    ).toMatchObject({ badge: 'DE', badgeTone: 'accent' });

    // DE regional-only filter: exactly 43 sheets (38 members + 1 DE NA + 4 clauses), Connections hidden, Clauses auto-open
    const deDiffSections = buildSectionsForRegion(reports, 'de', undefined, {
      sheetsRegionFilter: 'regional',
    });
    const deDiffSteel =
      deDiffSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    expect(deDiffSteel.treeSections?.map((t) => t.label)).toEqual([
      'Members',
      'Clauses & Data',
    ]);
    const deDiffMembers = (
      deDiffSteel.treeSections?.[0]?.groups ?? []
    ).flatMap((g) => g.items);
    const deDiffClauses = (
      deDiffSteel.treeSections?.[1]?.groups ?? []
    ).flatMap((g) => g.items);
    expect(deDiffMembers).toHaveLength(38);
    expect(deDiffClauses).toHaveLength(5);
    expect(deDiffSteel.treeSections?.[1]?.id).toBe('ec3-clauses:regional');
    expect(deDiffSteel.treeSections?.[1]?.defaultOpen).toBe(true);

    // UK all view: 16 accent UK overlays + 19 muted NDP members + 2 accent UK NA clauses + 2 muted NDP clauses
    const ukAllSections = buildSectionsForRegion(reports, 'uk');
    const ukAllSteel =
      ukAllSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const ukAllMembers = (ukAllSteel.treeSections?.[0]?.groups ?? []).flatMap(
      (g) => g.items,
    );
    const ukAllClauses = (ukAllSteel.treeSections?.[2]?.groups ?? []).flatMap(
      (g) => g.items,
    );
    expect(
      ukAllMembers.filter((i) => i.badge === 'UK' && i.badgeTone === 'accent'),
    ).toHaveLength(16);
    expect(
      ukAllMembers.filter((i) => i.badge === 'NDP' && i.badgeTone === 'muted'),
    ).toHaveLength(19);
    expect(
      ukAllClauses.filter((i) => i.badge === 'UK' && i.badgeTone === 'accent'),
    ).toHaveLength(2);
    expect(
      ukAllClauses.filter((i) => i.badge === 'NDP' && i.badgeTone === 'muted'),
    ).toHaveLength(2);

    // UK regional-only filter: exactly 39 sheets (35 members + 4 clauses), Connections hidden, Clauses auto-open
    const ukDiffSections = buildSectionsForRegion(reports, 'uk', undefined, {
      sheetsRegionFilter: 'regional',
    });
    const ukDiffSteel =
      ukDiffSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    expect(ukDiffSteel.treeSections?.map((t) => t.label)).toEqual([
      'Members',
      'Clauses & Data',
    ]);
    const ukDiffMembers = (
      ukDiffSteel.treeSections?.[0]?.groups ?? []
    ).flatMap((g) => g.items);
    const ukDiffClauses = (
      ukDiffSteel.treeSections?.[1]?.groups ?? []
    ).flatMap((g) => g.items);
    expect(ukDiffMembers).toHaveLength(35);
    expect(ukDiffClauses).toHaveLength(4);
    expect(ukDiffSteel.treeSections?.[1]?.defaultOpen).toBe(true);

    // classifyReportRegionalStatus sanity checks
    expect(
      classifyReportRegionalStatus('uk-en1993-hot-rolled-i-beam-check', 'uk'),
    ).toBe('class3-overlay');
    expect(
      classifyReportRegionalStatus('de-en1993-national-annex', 'de'),
    ).toBe('region-clause');
    expect(
      classifyReportRegionalStatus('en1993-hot-formed-i-shear-web', 'uk'),
    ).toBe('scalar-ndp');
    expect(
      classifyReportRegionalStatus('en1993-hot-formed-i-section', 'de'),
    ).toBe('none');
  });

  test('orders and filters section series and unified search series results by design region', () => {
    const allSeries = listSectionSeries();
    expect(allSeries).toHaveLength(20);

    expect(orderSeriesGroupsForBasis('cen').map((g) => g.label)).toEqual([
      'European I & H',
      'UK Open Sections',
      'Hollow Sections',
      'Angles & Tees',
    ]);
    expect(orderSeriesGroupsForBasis('uk').map((g) => g.label)).toEqual([
      'UK Open Sections',
      'Hollow Sections',
      'Angles & Tees',
      'European I & H',
    ]);
    expect(orderSeriesGroupsForBasis('de').map((g) => g.label)).toEqual([
      'European I & H',
      'Hollow Sections',
      'Angles & Tees',
      'UK Open Sections',
    ]);

    expect(
      allSeries.filter((s) => isSeriesPrimaryForBasis(s, 'cen')),
    ).toHaveLength(20);
    expect(
      allSeries.filter((s) => isSeriesPrimaryForBasis(s, 'uk')),
    ).toHaveLength(15);
    expect(
      allSeries.filter((s) => isSeriesPrimaryForBasis(s, 'de')),
    ).toHaveLength(14);

    const iSeries = allSeries.filter((s) => s.shape === 'hot_rolled_i');
    expect(
      orderCompatibleSeriesForBasis(iSeries, 'uk').map((s) => s.id),
    ).toEqual(['ub', 'uc', 'ubp', 'ipe', 'hea', 'heb', 'hem']);
    expect(
      orderCompatibleSeriesForBasis(iSeries, 'de').map((s) => s.id),
    ).toEqual(['ipe', 'hea', 'heb', 'hem', 'ub', 'uc', 'ubp']);

    const channelSeries = allSeries.filter((s) => s.shape === 'pfc');
    expect(
      orderCompatibleSeriesForBasis(channelSeries, 'uk').map((s) => s.id),
    ).toEqual(['pfc', 'upe']);

    // Unified search under UK puts UB/UC/UBP/PFC series results ahead of IPE/HEA/HEB/HEM/UPE
    const reports = loadLibraryCatalog();
    const ukSections = buildSectionsForRegion(reports, 'uk');
    const ukSteel =
      ukSections[0] as WorkspaceReportsNavSection<CatalogReportSummary>;
    const ukEnSeries =
      ukSteel.search?.('EN 10365')?.find((g) => g.id === 'search-series')
        ?.items ?? [];
    expect(ukEnSeries.slice(0, 4).map((item) => item.id)).toEqual([
      'series:ub',
      'series:uc',
      'series:ubp',
      'series:pfc',
    ]);
  });
});
