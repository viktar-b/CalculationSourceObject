import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeDevBatch, parseDevBatchRequest } from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
} from '@cs-object/core';
import { readReportIdFromHash } from '@cs-object/react/workspace';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  getTablesIndexMetadata,
  renderSpaRouteHtml,
  renderTablesFallbackMarkup,
} from '../../library/api/_lib/site-content.ts';
import * as site from '../../library/api/site.ts';
import {
  getSectionEntry,
  getSeriesSectionList,
  listSectionSeries,
  SECTION_SERIES_IDS,
} from '../../library/catalog/index.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';
import { createLibraryRouterCodec } from '../../library/src/App.tsx';
import {
  filterCatalogEntries,
  findCompatibleSeries,
  formatSectionDimensionsSummary,
  projectPresetInputsForCalculation,
  type SectionCatalogEntryDto,
  type SectionSeriesSummaryDto,
} from '../../library/src/catalog/api.ts';
import {
  MAX_VISIBLE_PRESETS,
  presetEntryKey,
} from '../../library/src/catalog/SectionPresetPicker.tsx';
import { LIBRARY_ROUTE_INDEX } from '../../library/src/lib/browser-route-index.ts';
import { upgradeLegacyClientUrl } from '../../library/src/lib/routes.ts';
import {
  buildBatchCacheKey,
  buildDrilldownHref,
  buildReportDrilldownHref,
  buildSeriesTableGetUrl,
  buildSeriesTableRows,
  chunkItems,
  evaluateSizingRow,
  executeChunkedBatch,
  filterAndSortTableRows,
  MAX_HOSTED_BATCH_ROWS,
  prepareBatchInputRows,
  readInputOverridesFromLocation,
  type SeriesTableRow,
  selectLightestPassingSection,
} from '../../library/src/tables/batch-engine.ts';
import {
  buildCsvExport,
  buildExportFilename,
  buildXlsxExport,
} from '../../library/src/tables/export.ts';
import { resolveInitialDesignBasis } from '../../library/src/tables/SeriesTablesPage.tsx';
import {
  DESIGN_BASIS_IDS,
  DESIGN_BASIS_STORAGE_KEY,
  deriveUkMomentModificationKc,
  getReportIdForShapeMode,
  getSupportedModesForShape,
  resolveBatchOutputKeys,
  resolveEffectiveFixedInputs,
  resolveModeForReportId,
  resolveParameterControls,
  resolveTableColumns,
  SERIES_GROUPS,
  type TableColumnSpec,
} from '../../library/src/tables/table-config.ts';
import {
  handleDevSectionsRequest,
  handleDevSiteRequest,
  shouldRewriteSpaRouteToIndex,
} from '../../library/vite.config.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (
      entry.name.endsWith('.ts') ||
      entry.name.endsWith('.tsx') ||
      entry.name.endsWith('.css')
    ) {
      out.push(full);
    }
  }
  return out.sort();
}

const DISALLOWED_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b${['blue', 'book'].join('\\s+')}\\b`, 'i'),
  new RegExp(['blue', 'book'].join('-'), 'i'),
  new RegExp(['blue', 'book'].join('_'), 'i'),
  new RegExp(`\\b${['steel', 'for', 'life'].join('\\s+')}\\b`, 'i'),
  new RegExp(`\\b${['sci', 'p363'].join('[\\s-]?')}\\b`, 'i'),
  new RegExp(`\\b${['sci', 'p202'].join('[\\s-]?')}\\b`, 'i'),
  new RegExp(`\\b${['bs', '5950'].join('\\s*')}\\b`, 'i'),
];

describe('1. Clean-room hygiene and package ownership boundaries', () => {
  test('library/src and packages/cso-react/src contain zero disallowed branding terms, zero bolts, and zero ADR-0001 domain leakage', () => {
    const librarySrcFiles = collectSourceFiles(join(libraryDir, 'src'));
    expect(librarySrcFiles.length).toBeGreaterThanOrEqual(7);
    for (const filePath of librarySrcFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const regex of DISALLOWED_PATTERNS) {
        expect(regex.test(content), `${filePath} matched ${regex}`).toBe(false);
      }
      expect(content).not.toMatch(/\biso_bolts\b/);
      expect(content).not.toMatch(/\bbolt_nonpreloaded\b/);
      expect(content).not.toMatch(/\bbolt_preloaded\b/);
    }

    const reactSrcFiles = collectSourceFiles(
      join(repoRoot, 'packages/cso-react/src'),
    );
    for (const filePath of reactSrcFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const regex of DISALLOWED_PATTERNS) {
        expect(regex.test(content), `${filePath} matched ${regex}`).toBe(false);
      }
      expect(content).not.toMatch(/library\/catalog/);
      expect(content).not.toMatch(/en1993-/);
      expect(content).not.toMatch(/\beurocode\b/i);
      expect(content).not.toMatch(/\bsteel\b/i);
    }
  });
});

describe('2. Section preset projection, compatibility, and filtering (Option A + kebab-case + shape)', () => {
  const seriesSummaries =
    listSectionSeries() as unknown as readonly SectionSeriesSummaryDto[];

  test('finds compatible series for CEN, UK overlay, and detailing-fire reports, and none for pure material reports', () => {
    const iSeries = findCompatibleSeries(
      seriesSummaries,
      'en1993-hot-formed-i-beam-check',
    );
    expect(iSeries.map((s) => s.id)).toEqual([
      'ipe',
      'hea',
      'heb',
      'hem',
      'ub',
      'uc',
      'ubp',
    ]);

    const ukISeries = findCompatibleSeries(
      seriesSummaries,
      'uk-en1993-hot-rolled-i-beam-check',
    );
    expect(ukISeries.map((s) => s.id)).toEqual([
      'ipe',
      'hea',
      'heb',
      'hem',
      'ub',
      'uc',
      'ubp',
    ]);

    const iDetailingFire = findCompatibleSeries(
      seriesSummaries,
      'en1993-hot-formed-i-detailing-fire',
    );
    expect(iDetailingFire.map((s) => s.id)).toEqual([
      'ipe',
      'hea',
      'heb',
      'hem',
      'ub',
      'uc',
      'ubp',
    ]);

    const channelSeries = findCompatibleSeries(
      seriesSummaries,
      'uk-en1993-pfc-beam-check',
    );
    expect(channelSeries.map((s) => s.id)).toEqual(['upe', 'pfc']);

    const chsSeries = findCompatibleSeries(seriesSummaries, 'en1993-chs');
    expect(chsSeries.map((s) => s.id)).toEqual(['chs-hf', 'chs-cf']);

    expect(
      findCompatibleSeries(seriesSummaries, 'en1993-elastic-constants'),
    ).toEqual([]);
  });

  test('projects preset inputs dynamically against declaredInputNames without hardcoded report branches', () => {
    const chsEntry = getSeriesSectionList(
      'en',
      'chs-hf',
    )[0] as unknown as SectionCatalogEntryDto;
    expect(chsEntry.inputs.manufacturing_process).toBe(1);
    // Properties & detailing-fire drop undeclared manufacturing_process dynamically
    expect(
      projectPresetInputsForCalculation(
        chsEntry,
        new Set(['outside_diameter', 'wall_thickness', 'exposure_sides']),
      ),
    ).toEqual({
      outside_diameter: chsEntry.inputs.outside_diameter,
      wall_thickness: chsEntry.inputs.wall_thickness,
    });
    // Beam-check retains manufacturing_process when declared
    expect(
      projectPresetInputsForCalculation(
        chsEntry,
        new Set([
          'outside_diameter',
          'wall_thickness',
          'manufacturing_process',
          'steel_grade',
        ]),
      ),
    ).toEqual(chsEntry.inputs);

    const ub = getSeriesSectionList('en', 'ub').find(
      (s) => s.id === '457x191x82',
    ) as unknown as SectionCatalogEntryDto;
    expect(
      projectPresetInputsForCalculation(
        ub,
        new Set(['section_depth', 'section_width']),
      ),
    ).toEqual({ section_depth: 460, section_width: 191.3 });
    expect(formatSectionDimensionsSummary(ub)).toContain('460×191.3');

    const hem200 = getSeriesSectionList('en', 'hem').find(
      (s) => s.id === 'hem-200',
    ) as unknown as SectionCatalogEntryDto;
    expect(formatSectionDimensionsSummary(hem200)).toContain('220×206');

    const upe200 = getSeriesSectionList('en', 'upe').find(
      (s) => s.id === 'upe-200',
    ) as unknown as SectionCatalogEntryDto;
    expect(formatSectionDimensionsSummary(upe200)).toContain('200×80');

    const chsHf = getSectionEntry('en', 'chs-hf', '48.3x5');
    const chsCf = getSectionEntry('en', 'chs-cf', '48.3x5');
    expect(chsHf?.designation).toBe('48.3x5 CHS');
    expect(chsHf?.designation).toBe(chsCf?.designation);
    expect(presetEntryKey(chsHf as unknown as SectionCatalogEntryDto)).not.toBe(
      presetEntryKey(chsCf as unknown as SectionCatalogEntryDto),
    );
    expect(MAX_VISIBLE_PRESETS).toBe(120);
  });

  test('filters designations across multi-token queries including HEM and UPE', () => {
    const combined = [
      ...getSeriesSectionList('en', 'ipe'),
      ...getSeriesSectionList('en', 'hem'),
      ...getSeriesSectionList('en', 'upe'),
      ...getSeriesSectionList('en', 'ub'),
    ] as unknown as readonly SectionCatalogEntryDto[];
    const matchUb = filterCatalogEntries(combined, '457x191 82');
    expect(matchUb.map((s) => s.id)).toEqual(['457x191x82']);

    const matchIpe = filterCatalogEntries(combined, 'ipe 300');
    expect(matchIpe.map((s) => s.id)).toEqual(['ipe-300']);

    const matchHem = filterCatalogEntries(combined, 'hem 200');
    expect(matchHem.map((s) => s.id)).toEqual(['hem-200']);

    const matchUpe = filterCatalogEntries(combined, 'upe 200');
    expect(matchUpe.map((s) => s.id)).toEqual(['upe-200']);
  });
});

describe('3. Series table config, 20 series, Design Basis routing, UK NA.2.18 k_c, angle defaults, batch chunking, and drilldown', () => {
  test('all 20 catalog series appear in SERIES_GROUPS and every (series, mode, basis) maps to a compatible report in reports.json', () => {
    const reports = JSON.parse(
      readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
    ) as readonly { readonly id: string }[];
    const knownIds = new Set(reports.map((r) => r.id));

    expect(SERIES_GROUPS.map((g) => g.label)).toEqual([
      'European I & H',
      'UK Open Sections',
      'Hollow Sections',
      'Angles & Tees',
    ]);
    const groupedIds = SERIES_GROUPS.flatMap((g) => g.ids);
    expect(groupedIds).toHaveLength(20);
    expect([...groupedIds].sort()).toEqual([...SECTION_SERIES_IDS].sort());

    for (const summary of listSectionSeries()) {
      expect(SECTION_SERIES_IDS).toContain(summary.id);
      const modes = getSupportedModesForShape(summary.shape);
      expect(modes.length).toBeGreaterThanOrEqual(3);
      for (const mode of modes) {
        for (const basis of DESIGN_BASIS_IDS) {
          const reportId = getReportIdForShapeMode(
            summary.shape,
            mode.id,
            basis,
          );
          expect(reportId).toBeDefined();
          expect(knownIds.has(reportId as string)).toBe(true);
          expect(summary.compatibleReportIds).toContain(reportId);
          expect(resolveModeForReportId(summary.shape, reportId)).toBe(mode.id);
        }
      }
    }

    // Tension mode is present for EHS and split tees
    expect(getReportIdForShapeMode('ehs', 'tension', 'cen')).toBe(
      'en1993-ehs-tension',
    );
    expect(getReportIdForShapeMode('tee_split_from_i', 'tension', 'cen')).toBe(
      'en1993-tee-split-from-i-tension',
    );

    // UK overlays route LTB-affected modes for hot_rolled_i, pfc, rhs; DIN NA & CEN route pure CEN
    expect(getReportIdForShapeMode('hot_rolled_i', 'bending-ltb', 'uk')).toBe(
      'uk-en1993-hot-rolled-i-bending-ltb',
    );
    expect(getReportIdForShapeMode('pfc', 'beam-check', 'uk')).toBe(
      'uk-en1993-pfc-beam-check',
    );
    expect(getReportIdForShapeMode('rhs', 'beam-column-check', 'uk')).toBe(
      'uk-en1993-rhs-beam-column-check',
    );
    expect(getReportIdForShapeMode('hot_rolled_i', 'beam-check', 'cen')).toBe(
      'en1993-hot-formed-i-beam-check',
    );
    expect(getReportIdForShapeMode('hot_rolled_i', 'beam-check', 'de')).toBe(
      'en1993-hot-formed-i-beam-check',
    );
    expect(getReportIdForShapeMode('chs', 'beam-check', 'uk')).toBe(
      'en1993-chs-beam-check',
    );
  });

  test('filters NDPs by declared inputs and derives UK NA.2.18 moment_modification_kc unless explicitly overridden', () => {
    const ukOverlayDef = {
      inputs: [
        { name: 'steel_grade', default: 355 },
        { name: 'buckling_length_lt', default: 4000 },
        { name: 'moment_factor_c1', default: 1.0 },
        { name: 'ltb_method', default: 1 },
        { name: 'moment_modification_kc', default: 1.0 },
      ],
    } as unknown as Pick<CalculationDefinition, 'inputs'>;

    // UK overlay does NOT declare gamma_m0/gamma_m1/eta -> cleanly omitted; C1=1.5 with ltb_method=1 -> auto k_c
    const ukDerived = resolveEffectiveFixedInputs({
      basis: 'uk',
      definition: ukOverlayDef,
      params: {
        steel_grade: 355,
        moment_factor_c1: 1.5,
        ltb_method: 1,
        moment_modification_kc: 1.0,
      },
    });
    expect(ukDerived.gamma_m0).toBeUndefined();
    expect(ukDerived.gamma_m1).toBeUndefined();
    expect(ukDerived.eta).toBeUndefined();
    expect(ukDerived.moment_modification_kc).toBe(
      deriveUkMomentModificationKc(1.5),
    );
    expect(ukDerived.moment_modification_kc).toBe(0.816497);

    // Explicit user override of moment_modification_kc is respected
    const ukOverridden = resolveEffectiveFixedInputs({
      basis: 'uk',
      definition: ukOverlayDef,
      params: {
        steel_grade: 355,
        moment_factor_c1: 1.5,
        ltb_method: 1,
        moment_modification_kc: 0.9,
      },
      userOverriddenKeys: new Set(['moment_modification_kc']),
    });
    expect(ukOverridden.moment_modification_kc).toBe(0.9);

    // Explicit user override of moment_modification_kc = 1.0 under UK NA with C1 = 1.5
    // must be retained in the GET URL so the server does not auto-couple k_c = 0.816497
    const ukOverriddenOne = resolveEffectiveFixedInputs({
      basis: 'uk',
      definition: ukOverlayDef,
      params: {
        steel_grade: 355,
        buckling_length_lt: 4000,
        moment_factor_c1: 1.5,
        ltb_method: 1,
        moment_modification_kc: 1.0,
      },
      userOverriddenKeys: new Set(['moment_modification_kc']),
    });
    expect(ukOverriddenOne.moment_modification_kc).toBe(1.0);
    const ukOverrideOneUrl = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'pfc',
      mode: 'bending-ltb',
      basis: 'uk',
      fixedParams: ukOverriddenOne,
      controls: [
        {
          name: 'steel_grade',
          label: 'Steel Grade',
          unit: '-',
          numericType: 'int',
          defaultValue: 355,
        },
        {
          name: 'buckling_length_lt',
          label: 'L_LT',
          unit: 'mm',
          numericType: 'float',
          defaultValue: 4000,
        },
        {
          name: 'moment_factor_c1',
          label: 'C_1',
          unit: '-',
          numericType: 'float',
          defaultValue: 1.0,
        },
        {
          name: 'ltb_method',
          label: 'LTB Method',
          unit: '-',
          numericType: 'int',
          defaultValue: 1,
        },
        {
          name: 'moment_modification_kc',
          label: 'k_c',
          unit: '-',
          numericType: 'float',
          defaultValue: 1.0,
        },
      ],
      userOverriddenKeys: new Set(['moment_modification_kc']),
      definition: {
        inputs: [
          { name: 'steel_grade', numericType: 'int', default: 355 },
          { name: 'buckling_length_lt', numericType: 'float', default: 4000 },
          { name: 'moment_factor_c1', numericType: 'float', default: 1.0 },
          { name: 'ltb_method', numericType: 'int', default: 1 },
          {
            name: 'moment_modification_kc',
            numericType: 'float',
            default: 1.0,
          },
        ],
      } as unknown as CalculationDefinition,
    });
    expect(ukOverrideOneUrl).toBe(
      '/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5&moment_modification_kc=1.0',
    );

    // ltb_method === 2 (General case) does NOT apply NA.2.18 k_c derivation
    const ukGeneral = resolveEffectiveFixedInputs({
      basis: 'uk',
      definition: ukOverlayDef,
      params: {
        steel_grade: 355,
        moment_factor_c1: 1.5,
        ltb_method: 2,
        moment_modification_kc: 0.816497,
      },
    });
    expect(ukGeneral.moment_modification_kc).toBe(1.0);

    // CEN pure module with NDPs vs DE DIN NA (gamma_m1 = 1.1) vs UK scalar NDPs (gamma_m2 = 1.1, eta = 1.0)
    const cenNdpDef = {
      inputs: [
        { name: 'steel_grade', default: 355 },
        { name: 'gamma_m0', default: 1.0 },
        { name: 'gamma_m1', default: 1.0 },
        { name: 'gamma_m2', default: 1.25 },
        { name: 'eta', default: 1.2 },
      ],
    } as unknown as Pick<CalculationDefinition, 'inputs'>;

    expect(
      resolveEffectiveFixedInputs({
        basis: 'cen',
        definition: cenNdpDef,
        params: { steel_grade: 355 },
      }),
    ).toEqual({
      steel_grade: 355,
      gamma_m0: 1.0,
      gamma_m1: 1.0,
      gamma_m2: 1.25,
      eta: 1.2,
    });
    expect(
      resolveEffectiveFixedInputs({
        basis: 'de',
        definition: cenNdpDef,
        params: { steel_grade: 355 },
      }),
    ).toEqual({
      steel_grade: 355,
      gamma_m0: 1.0,
      gamma_m1: 1.1,
      gamma_m2: 1.25,
      eta: 1.2,
    });
    expect(
      resolveEffectiveFixedInputs({
        basis: 'uk',
        definition: cenNdpDef,
        params: { steel_grade: 355 },
      }),
    ).toEqual({
      steel_grade: 355,
      gamma_m0: 1.0,
      gamma_m1: 1.0,
      gamma_m2: 1.1,
      eta: 1.0,
    });
  });

  test('chunks >100-row batches cleanly, remaps error row indices, and reports progress', async () => {
    expect(
      chunkItems(Array.from({ length: 235 }, (_, i) => i)).map((c) => c.length),
    ).toEqual([MAX_HOSTED_BATCH_ROWS, MAX_HOSTED_BATCH_ROWS, 35]);

    const rows = Array.from({ length: 235 }, (_, idx) => ({
      section_depth: 100 + idx,
    }));
    const calls: number[] = [];
    const progressEvents: number[] = [];

    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as {
        rows: Record<string, number>[];
      };
      const chunkLen = body.rows.length;
      const callIdx = calls.length;
      calls.push(chunkLen);

      const outRows: (number[] | null)[] = body.rows.map((r, i) =>
        callIdx === 1 && i === 5 ? null : [r.section_depth * 2],
      );
      const errors =
        callIdx === 1
          ? [
              {
                row: 5,
                stage: 'execution',
                code: 'INPUT_PRECONDITION_FAILED',
                message: 'Simulated precondition failure',
                diagnostics: [],
              },
            ]
          : [];
      return new Response(
        JSON.stringify({
          columns: ['area'],
          rows: outRows,
          errors,
          summary: {
            total: chunkLen,
            succeeded: chunkLen - errors.length,
            failed: errors.length,
            verification: { status: 'passed' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const merged = await executeChunkedBatch({
      reportId: 'en1993-hot-formed-i-section',
      rows,
      fixed: { steel_grade: 355 },
      outputs: ['area'],
      fetchImpl: mockFetch,
      onProgress: (p) => progressEvents.push(p.completedRows),
    });

    expect(calls).toEqual([100, 100, 35]);
    expect(merged.succeeded).toBe(234);
    expect(merged.failed).toBe(1);
    expect(merged.errorsByRow.get(105)).toBe('Simulated precondition failure');
    expect(merged.outputsByRow[0]?.area).toBe(200);
    expect(merged.outputsByRow[234]?.area).toBe(668);
    expect(progressEvents.at(-1)).toBe(235);

    expect(
      buildBatchCacheKey('ub', 'r1', { b: 2, a: 1 }, ['y', 'x'], 'cen'),
    ).toBe(buildBatchCacheKey('ub', 'r1', { a: 1, b: 2 }, ['x', 'y'], 'cen'));
    expect(buildBatchCacheKey('ub', 'r1', { a: 1 }, ['x'], 'cen')).not.toBe(
      buildBatchCacheKey('ub', 'r1', { a: 1 }, ['x'], 'de'),
    );
  });

  test('selects the lightest passing section, filters, sorts, and builds/parses local drilldown URLs', () => {
    const sampleEntry = (
      id: string,
      designation: string,
      depth: number,
    ): SectionCatalogEntryDto => ({
      catalog: 'en',
      id,
      designation,
      series: 'ub',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      unitSystem: 'mm',
      inputs: {
        section_depth: depth,
        section_width: 150,
        web_thickness: 8,
        flange_thickness: 12,
        root_radius: 10,
      },
    });

    const rows: readonly SeriesTableRow[] = [
      {
        index: 0,
        entry: sampleEntry('254x146x31', '254x146x31 UB', 251.4),
        designation: '254x146x31 UB',
        depthMm: 251.4,
        massPerMetre: 31.1,
        outputs: { governing_utilization: 1.25 },
      },
      {
        index: 1,
        entry: sampleEntry('356x171x51', '356x171x51 UB', 355.0),
        designation: '356x171x51 UB',
        depthMm: 355.0,
        massPerMetre: 51.0,
        outputs: { governing_utilization: 0.72 },
      },
      {
        index: 2,
        entry: sampleEntry('305x165x46', '305x165x46 UB', 306.6),
        designation: '305x165x46 UB',
        depthMm: 306.6,
        massPerMetre: 46.1,
        outputs: { governing_utilization: 0.91 },
      },
      {
        index: 3,
        entry: sampleEntry('406x140x46', '406x140x46 UB', 403.2),
        designation: '406x140x46 UB',
        depthMm: 403.2,
        massPerMetre: 46.1,
        outputs: { governing_utilization: 0.85 },
      },
      {
        index: 4,
        entry: sampleEntry('127x76x13', '127x76x13 UB', 127.0),
        designation: '127x76x13 UB',
        depthMm: 127.0,
        massPerMetre: 13.0,
        outputs: {},
        error: 'Class 4 out of scope',
      },
    ];

    const summary = selectLightestPassingSection(rows, 'governing_utilization');
    expect(summary.passingCount).toBe(3);
    expect(summary.failingCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.lightest?.entry.id).toBe('305x165x46');

    const noPass = selectLightestPassingSection(
      [rows[0]],
      'governing_utilization',
    );
    expect(noPass.lightest).toBeUndefined();
    expect(noPass.lowestUtilization?.entry.id).toBe('254x146x31');

    const filtered = filterAndSortTableRows(
      rows,
      { query: '', maxDepthMm: 360, maxMassKgM: 52, passingOnly: true },
      { column: 'governing_utilization', direction: 'asc' },
      'governing_utilization',
    );
    expect(filtered.map((r) => r.entry.id)).toEqual([
      '356x171x51',
      '305x165x46',
    ]);

    const sortedWithError = filterAndSortTableRows(
      rows,
      { query: '', passingOnly: false },
      { column: 'governing_utilization', direction: 'desc' },
    );
    expect(sortedWithError.at(-1)?.entry.id).toBe('127x76x13');

    const href = buildDrilldownHref(
      'en1993-hot-formed-i-beam-check',
      rows[2].entry,
      {
        steel_grade: 355,
        applied_moment_y: 250,
        gamma_m1: 1.1,
        ignored_param: 99,
      },
      new Set([
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
        'steel_grade',
        'applied_moment_y',
        'gamma_m1',
      ]),
    );
    expect(
      href.startsWith('/standards/en1993/gen1/cen/hot-rolled-i/beam-check?'),
    ).toBe(true);
    const parsedDrilldown = new URL(href, 'https://library.cs-object.com');
    expect(parsedDrilldown.pathname).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
    );
    expect(readInputOverridesFromLocation(parsedDrilldown.search, '')).toEqual({
      section_depth: 306.6,
      section_width: 150,
      web_thickness: 8,
      flange_thickness: 12,
      root_radius: 10,
      steel_grade: 355,
      applied_moment_y: 250,
      gamma_m1: 1.1,
    });

    // Class 1 basis (DE on CEN sheet) attaches ?basis=de and default-diff prunes unchanged defaults
    const deHref = buildDrilldownHref(
      'en1993-hot-formed-i-beam-check',
      rows[2].entry,
      {
        steel_grade: 355,
        applied_moment_y: 250,
        gamma_m1: 1.1,
      },
      new Set([
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
        'steel_grade',
        'applied_moment_y',
        'gamma_m1',
      ]),
      {
        basis: 'de',
        definitionInputs: [
          {
            name: 'section_depth',
            numericType: 'float',
            glyph: 'h',
            description: 'h',
            unit: 'mm',
            default: 300,
          },
          {
            name: 'section_width',
            numericType: 'float',
            glyph: 'b',
            description: 'b',
            unit: 'mm',
            default: 150,
          },
          {
            name: 'web_thickness',
            numericType: 'float',
            glyph: 't_w',
            description: 'tw',
            unit: 'mm',
            default: 7.1,
          },
          {
            name: 'flange_thickness',
            numericType: 'float',
            glyph: 't_f',
            description: 'tf',
            unit: 'mm',
            default: 10.7,
          },
          {
            name: 'root_radius',
            numericType: 'float',
            glyph: 'r',
            description: 'r',
            unit: 'mm',
            default: 15,
          },
          {
            name: 'steel_grade',
            numericType: 'float',
            glyph: 'f_y',
            description: 'fy',
            unit: 'MPa',
            default: 355,
          },
          {
            name: 'applied_moment_y',
            numericType: 'float',
            glyph: 'M_{y,Ed}',
            description: 'My',
            unit: 'kNm',
            default: 200,
          },
          {
            name: 'gamma_m1',
            numericType: 'float',
            glyph: 'gamma_{M1}',
            description: 'gm1',
            unit: '-',
            default: 1.0,
          },
        ],
      },
    );
    const parsedDe = new URL(deHref, 'https://library.cs-object.com');
    expect(parsedDe.pathname).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
    );
    expect(parsedDe.searchParams.get('basis')).toBe('de');
    // Unchanged defaults (section_width=150, steel_grade=355) are omitted
    expect(parsedDe.searchParams.has('section_width')).toBe(false);
    expect(parsedDe.searchParams.has('steel_grade')).toBe(false);
    expect(parsedDe.searchParams.get('section_depth')).toBe('306.6');
    expect(parsedDe.searchParams.get('gamma_m1')).toBe('1.1');

    // Signed zero (-0) stays formatted as -0.0 consistently when definitionInputs is omitted
    const negZeroHref = buildReportDrilldownHref(
      'en1993-hot-formed-i-beam-check',
      { applied_moment_y: -0 },
    );
    expect(
      new URL(negZeroHref, 'https://library.cs-object.com').searchParams.get(
        'applied_moment_y',
      ),
    ).toBe('-0.0');

    // Legacy readReportIdFromHash export remains untouched
    expect(readReportIdFromHash('#en1993-hot-formed-i-beam-check?a=1')).toBe(
      'en1993-hot-formed-i-beam-check',
    );

    // Unaffected CEN sheet omits noisy ?basis=de / ?basis=uk in drilldown hrefs
    const propsDeHref = buildReportDrilldownHref(
      'en1993-hot-formed-i-section',
      { section_depth: 300 },
      { basis: 'de' },
    );
    expect(
      new URL(propsDeHref, 'https://library.cs-object.com').searchParams.has(
        'basis',
      ),
    ).toBe(false);

    // resolveInitialDesignBasis handles both uk- and de- report prefixes
    expect(
      resolveInitialDesignBasis({ report: 'uk-en1993-hot-rolled-i-beam-check' }),
    ).toBe('uk');
    expect(
      resolveInitialDesignBasis({ report: 'de-en1993-national-annex' }),
    ).toBe('de');
    expect(
      resolveInitialDesignBasis({
        report: 'uk-en1993-hot-rolled-i-beam-check',
        basis: 'de',
      }),
    ).toBe('de');
  });
});

describe('4. CSV and Excel (.xlsx) export formatting', () => {
  const columns: readonly TableColumnSpec[] = [
    { key: 'area', label: 'A', unit: 'cm²', scale: 1e-2, decimals: 1 },
    {
      key: 'second_moment_y',
      label: 'I_y',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 0,
    },
    {
      key: 'governing_utilization',
      label: 'η_max',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
  ];

  const rows: readonly SeriesTableRow[] = [
    {
      index: 0,
      entry: {
        catalog: 'en',
        id: '457x191x82',
        designation: '457x191x82 UB',
        series: 'ub',
        shape: 'hot_rolled_i',
        standard: 'EN 10365',
        unitSystem: 'mm',
        inputs: { section_depth: 460 },
      },
      designation: '457x191x82 UB',
      depthMm: 460,
      massPerMetre: 82.0,
      outputs: {
        area: 10450,
        second_moment_y: 370500000,
        governing_utilization: 0.78,
        web_slenderness_ratio: 43.2,
        shear_buckling_slenderness_limit: 58.6,
      },
    },
    {
      index: 1,
      entry: {
        catalog: 'en',
        id: 'formula-injection-test',
        designation: '=HYPERLINK("bad"), test',
        series: 'ub',
        shape: 'hot_rolled_i',
        standard: 'EN 10365',
        unitSystem: 'mm',
        inputs: { section_depth: 200 },
      },
      designation: '=HYPERLINK("bad"), test',
      depthMm: 200,
      massPerMetre: 25.0,
      outputs: {
        area: 3200,
        second_moment_y: 20000000,
        governing_utilization: 1.42,
        web_slenderness_ratio: 31.0,
        shear_buckling_slenderness_limit: 58.6,
      },
    },
    {
      index: 2,
      entry: {
        catalog: 'en',
        id: 'slender-web-not-applicable',
        designation: '  =SUM(1,2)\nnext',
        series: 'ub',
        shape: 'hot_rolled_i',
        standard: 'EN 10365',
        unitSystem: 'mm',
        inputs: { section_depth: 914 },
      },
      designation: '  =SUM(1,2)\nnext',
      depthMm: 914,
      massPerMetre: 201.0,
      outputs: {
        area: 25600,
        second_moment_y: 3250000000,
        governing_utilization: 0.03,
        web_slenderness_ratio: 56.8,
        shear_buckling_slenderness_limit: 51.5,
      },
    },
  ];

  const payload = {
    metadata: {
      seriesName: 'Universal Beams (UB)',
      seriesId: 'ub',
      standard: 'EN 10365',
      modeLabel: 'Beam Sizing (ULS)',
      modeId: 'beam-check' as const,
      designBasis: 'uk' as const,
      designBasisLabel: 'EN 1993 · UK NA',
      reportId: 'uk-en1993-hot-rolled-i-beam-check',
      parameters: [
        { label: 'Steel Grade', value: 'S355' },
        { label: 'M_y,Ed', value: '300 kNm' },
      ],
      includeStatus: true,
      utilizationKey: 'governing_utilization',
    },
    columns,
    rows,
  };

  test('exports RFC-4180 CSV with UTF-8 BOM, Design Basis, report ID, parameter metadata, units row, N/A status, and injection safety', () => {
    expect(buildExportFilename('ub', 'beam-check', 'csv')).toBe(
      'cso-ub-beam-check.csv',
    );
    const csv = buildCsvExport(payload);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toContain('Universal Beams (UB)');
    expect(lines[0]).toContain('Design Basis: EN 1993 · UK NA (uk)');
    expect(lines[0]).toContain('Report: uk-en1993-hot-rolled-i-beam-check');
    expect(lines[1]).toContain('Steel Grade=S355; M_y,Ed=300 kNm');
    expect(lines[3]).toBe('Designation,Mass,Depth,A,I_y,η_max,Status');
    expect(lines[4]).toBe('-,kg/m,mm,cm²,cm⁴,-,-');
    expect(lines[5]).toBe('457x191x82 UB,82,460,104.5,37050,0.78,PASS');
    expect(lines[6]).toBe(
      '"\'=HYPERLINK(""bad""), test",25,200,32,2000,1.42,FAIL',
    );
    expect(lines[7]).toBe('"\'  =SUM(1,2)\nnext",201,914,256,325000,0.03,N/A');

    const newlineFormulaCsv = buildCsvExport({
      ...payload,
      rows: [
        {
          ...rows[0],
          designation: '\n=HYPERLINK("evil")',
        },
      ],
    });
    expect(newlineFormulaCsv).toContain('"\'\n=HYPERLINK(""evil"")"');
  });

  test('exports valid OOXML .xlsx archive with Design Basis, report ID, unprefixed inlineStr, and xml:space="preserve"', () => {
    const bytes = buildXlsxExport(payload);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const tmp = mkdtempSync(join(tmpdir(), 'cso-xlsx-test-'));
    try {
      const xlsxPath = join(tmp, 'test.xlsx');
      writeFileSync(xlsxPath, bytes);
      const python = resolvePython(libraryDir);
      const res = spawnSync(
        python,
        [
          '-c',
          [
            'import sys, zipfile, xml.etree.ElementTree as ET',
            'XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"',
            'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
            '    assert zf.testzip() is None',
            '    names = sorted(zf.namelist())',
            '    assert "xl/worksheets/sheet1.xml" in names',
            '    for name in names:',
            '        ET.fromstring(zf.read(name))',
            '    sheet = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")',
            '    assert "Design Basis: EN 1993 · UK NA (uk)" in sheet',
            '    assert "Report: uk-en1993-hot-rolled-i-beam-check" in sheet',
            '    assert "457x191x82 UB" in sheet',
            '    assert "37050" in sheet',
            '    assert "PASS" in sheet and "FAIL" in sheet and "N/A" in sheet',
            '    assert "<f>" not in sheet',
            '    root = ET.fromstring(sheet)',
            '    t_els = [el for el in root.iter() if el.tag.endswith("}t")]',
            '    texts = [el.text for el in t_els if el.text is not None]',
            '    assert any(t == \'=HYPERLINK("bad"), test\' for t in texts), texts',
            '    assert not any(t.startswith("\'=HYPERLINK") for t in texts)',
            '    ws_el = [el for el in t_els if el.text == "  =SUM(1,2)\\nnext"]',
            '    assert len(ws_el) == 1 and ws_el[0].attrib.get(XML_SPACE) == "preserve"',
            '    print("OK", len(names))',
          ].join('\n'),
          xlsxPath,
        ],
        { encoding: 'utf8' },
      );
      expect(res.status, res.stderr || res.stdout).toBe(0);
      expect(res.stdout.trim()).toBe('OK 6');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

function invokeDevSections(
  url: string,
  method = 'GET',
): { readonly status: number; readonly body: unknown } {
  let status = 0;
  let raw = '';
  const req = { url, method, headers: {} } as unknown as IncomingMessage;
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string) {
      if (chunk) raw += chunk;
      return this;
    },
  } as unknown as ServerResponse;
  const handled = handleDevSectionsRequest(req, res);
  expect(handled).toBe(true);
  return { status, body: raw ? JSON.parse(raw) : undefined };
}

function describePythonCalc(
  python: string,
  sourcePath: string,
  projectRoot?: string,
): CalculationDefinition {
  const res = spawnSync(
    python,
    [
      '-c',
      [
        'import json, sys',
        'from pathlib import Path',
        'from cso_python.describe import describe',
        'r = describe(Path(sys.argv[1]), "calculate", root=Path(sys.argv[2]) if sys.argv[2] else None)',
        'if not r.get("ok"):',
        '    sys.stderr.write(json.dumps(r))',
        '    sys.exit(1)',
        'print(json.dumps(r["definition"]))',
      ].join('\n'),
      sourcePath,
      projectRoot ?? '',
    ],
    { encoding: 'utf8' },
  );
  if (res.error || res.status !== 0) {
    throw new Error(`describe failed for ${sourcePath}: ${res.stderr}`);
  }
  return CalculationDefinitionSchema.parse(JSON.parse(res.stdout));
}

describe('4b. Engineering safety regressions (live Python batch) & Vite dev Option A sections parity', () => {
  test('Vite dev handleDevSectionsRequest matches Option A gateway.ts routes, dynamic projection, dot IDs, and SPA fallback helper', () => {
    const rootRes = invokeDevSections('/api/v1/sections?region=eu&shape=pfc');
    expect(rootRes.status).toBe(200);
    const rootBody = rootRes.body as {
      totalCatalogs: number;
      totalSeries: number;
      totalSections: number;
      series: { id: string; catalog: string }[];
    };
    expect(rootBody.totalCatalogs).toBe(1);
    expect(rootBody.series.map((s) => s.id)).toEqual(['upe', 'pfc']);

    const catalogRes = invokeDevSections('/api/v1/sections/en');
    expect(catalogRes.status).toBe(200);
    const catalogBody = catalogRes.body as {
      totalSeries: number;
      totalSections: number;
      catalog: { id: string };
    };
    expect(catalogBody.catalog.id).toBe('en');
    expect(catalogBody.totalSeries).toBe(20);
    expect(catalogBody.totalSections).toBe(975);

    const chsProj = invokeDevSections(
      '/api/v1/sections/en/chs-hf?report_id=en1993-chs&limit=2',
    );
    expect(chsProj.status).toBe(200);
    const chsBody = chsProj.body as {
      reportId?: string;
      sections: Record<string, unknown>[];
    };
    expect(chsBody.reportId).toBe('en1993-chs');
    expect('compatibleReportIds' in chsBody.sections[0]).toBe(false);
    expect(
      Object.keys(chsBody.sections[0].inputs as Record<string, number>).sort(),
    ).toEqual(['outside_diameter', 'wall_thickness']);

    // Dot-containing section ID on 4-segment route
    const dotDetail = invokeDevSections(
      '/api/v1/sections/en/chs-hf/168.3x6.3?report_id=en1993-chs-detailing-fire',
    );
    expect(dotDetail.status).toBe(200);
    const dotBody = dotDetail.body as {
      reportId?: string;
      section: { id: string; inputs: Record<string, number> };
      links: {
        reports: { reportId: string; inputs: Record<string, number> }[];
      };
    };
    expect(dotBody.reportId).toBe('en1993-chs-detailing-fire');
    expect(dotBody.section.id).toBe('168.3x6.3');
    expect(dotBody.section.inputs).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
    });
    const beamLink = dotBody.links.reports.find(
      (r) => r.reportId === 'en1993-chs-beam-check',
    );
    expect(beamLink?.inputs).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
      manufacturing_process: 1,
    });

    // Validation errors matching gateway.ts
    expect(invokeDevSections('/api/v1/sections?catalog=invalid').status).toBe(
      400,
    );
    expect(invokeDevSections('/api/v1/sections?region=us').status).toBe(400);
    expect(invokeDevSections('/api/v1/sections?shape=bolts').status).toBe(400);
    expect(invokeDevSections('/api/v1/sections/unknown').status).toBe(404);
    expect(
      invokeDevSections('/api/v1/sections/en/chs-hf?report_id=').status,
    ).toBe(400);
    expect(invokeDevSections('/api/v1/sections/en/chs-hf?limit=').status).toBe(
      400,
    );
    expect(
      invokeDevSections(
        '/api/v1/sections/en/chs-hf?report_id=nonexistent-report',
      ).status,
    ).toBe(404);
    expect(
      invokeDevSections(
        '/api/v1/sections/en/chs-hf?report_id=en1993-hot-formed-i-beam-check',
      ).status,
    ).toBe(400);

    // Depth > 4 returns 404 BEFORE OPTIONS (204) / non-GET (405), matching gateway.ts
    expect(
      invokeDevSections('/api/v1/sections/en/chs-hf/168.3x6.3/extra', 'OPTIONS')
        .status,
    ).toBe(404);
    expect(
      invokeDevSections('/api/v1/sections/en/chs-hf/168.3x6.3/extra', 'POST')
        .status,
    ).toBe(404);
    expect(
      invokeDevSections('/api/v1/sections/en/chs-hf', 'OPTIONS').status,
    ).toBe(204);
    expect(invokeDevSections('/api/v1/sections/en/chs-hf', 'POST').status).toBe(
      405,
    );

    // SPA fallback middleware predicate matches hosted site.ts (canonical paths, /tables, /changes)
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/tables',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/tables?series=chs-hf&mode=properties',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/tables/en/chs-hf/properties',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/standards/en1993/gen1/cen/chs/properties?outside_diameter=168.3',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/standards/en1993/gen1/cen/chs/properties/changes',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/geometry/sections/i-beam',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(true);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/tables/chs-hf/168.3x6.3',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(false);
    // Legacy /calc/* is handled via 308 redirect in handleDevSiteRequest, not rewritten directly
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/calc/en1993-chs',
        headers: { accept: 'text/html' },
      } as IncomingMessage),
    ).toBe(false);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/api/v1/sections/en/chs-hf/168.3x6.3',
        headers: { accept: 'application/json' },
      } as IncomingMessage),
    ).toBe(false);
    expect(
      shouldRewriteSpaRouteToIndex({
        method: 'GET',
        url: '/src/App.tsx',
        headers: { accept: '*/*' },
      } as IncomingMessage),
    ).toBe(false);

    // Dev site middleware parity: 308 legacy redirects, 302 Class 1 fallback, 404 invalid routes, Accept: text/markdown
    const invokeDevSite = (
      url: string,
      accept = 'text/html',
      method = 'GET',
    ): {
      readonly handled: boolean;
      readonly status: number;
      readonly headers: Record<string, string>;
      readonly body: string;
    } => {
      let status = 0;
      let headers: Record<string, string> = {};
      let body = '';
      const req = {
        url,
        method,
        headers: { accept },
      } as unknown as IncomingMessage;
      const res = {
        writeHead(code: number, hdrs?: Record<string, string>) {
          status = code;
          if (hdrs) {
            headers = Object.fromEntries(
              Object.entries(hdrs).map(([k, v]) => [k.toLowerCase(), v]),
            );
          }
          return this;
        },
        end(chunk?: string) {
          if (chunk) body += chunk;
          return this;
        },
      } as unknown as ServerResponse;
      const handled = handleDevSiteRequest(req, res);
      return { handled, status, headers, body };
    };

    const dev308 = invokeDevSite('/calc/en1993-chs?outside_diameter=168.3');
    expect(dev308.handled).toBe(true);
    expect(dev308.status).toBe(308);
    expect(dev308.headers.location).toBe(
      '/standards/en1993/gen1/cen/chs/properties?outside_diameter=168.3',
    );

    const dev308Changes = invokeDevSite('/calc/en1993-chs/changes');
    expect(dev308Changes.handled).toBe(true);
    expect(dev308Changes.status).toBe(308);
    expect(dev308Changes.headers.location).toBe(
      '/standards/en1993/gen1/cen/chs/properties/changes',
    );

    const dev302 = invokeDevSite(
      '/standards/en1993/gen1/de/hot-rolled-i/beam-check?section_depth=460',
    );
    expect(dev302.handled).toBe(true);
    expect(dev302.status).toBe(302);
    expect(dev302.headers.location).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=460&basis=de',
    );

    expect(
      invokeDevSite('/standards/en1993/gen1/zz/hot-rolled-i/beam-check').status,
    ).toBe(404);
    expect(invokeDevSite('/tables/en/ehs-hf/beam-check').status).toBe(404);
    expect(invokeDevSite('/calc/does-not-exist').status).toBe(404);

    const devCalcMd = invokeDevSite(
      '/standards/en1993/gen1/cen/chs/properties',
      'text/markdown',
    );
    expect(devCalcMd.handled).toBe(true);
    expect(devCalcMd.status).toBe(200);
    expect(devCalcMd.headers['content-type']).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(devCalcMd.body).toContain('/api/v1/reports/en1993-chs');

    const devTableMd = invokeDevSite(
      '/tables/en/ub/beam-check',
      'text/markdown',
    );
    expect(devTableMd.handled).toBe(true);
    expect(devTableMd.status).toBe(200);
    expect(devTableMd.headers['content-type']).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(devTableMd.body).toContain('Universal Beams (UB)');

    // Pure legacy upgrade guardrails: root-only /#<validId>, never hijacks /docs#rate-limits or anchors
    expect(
      upgradeLegacyClientUrl(
        {
          pathname: '/',
          search: '',
          hash: '#en1993-chs-beam-check?outside_diameter=48.3',
        },
        LIBRARY_ROUTE_INDEX,
      ),
    ).toBe('/standards/en1993/gen1/cen/chs/beam-check?outside_diameter=48.3');
    for (const nonHijack of [
      { pathname: '/', search: '', hash: '#organization' },
      { pathname: '/', search: '', hash: '#website' },
      { pathname: '/', search: '', hash: '#app' },
      { pathname: '/', search: '', hash: '#api' },
      { pathname: '/', search: '', hash: '#unknown-fragment' },
      { pathname: '/docs', search: '', hash: '#rate-limits' },
      {
        pathname: '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
        search: '',
        hash: '#cso-key-results',
      },
      {
        pathname: '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
        search: '',
        hash: '#en1993-chs',
      },
    ]) {
      expect(
        upgradeLegacyClientUrl(nonHijack, LIBRARY_ROUTE_INDEX),
        `${nonHijack.pathname}${nonHijack.hash}`,
      ).toBeUndefined();
    }
    const codec = createLibraryRouterCodec(LIBRARY_ROUTE_INDEX);
    expect(
      codec.parse({
        pathname: '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
        search: '?section_depth=460',
        hash: '#cso-key-results',
      }),
    ).toEqual({
      kind: 'report',
      reportId: 'en1993-hot-formed-i-beam-check',
      inputs: { section_depth: '460' },
      anchor: 'cso-key-results',
    });
  });

  test('resolveTableColumns produces 100% unique column labels across all 20 series × supported modes × 3 design bases', {
    timeout: 60_000,
  }, () => {
    const python = resolvePython(libraryDir);
    const calcsRoot = join(libraryDir, 'calculations');
    const bindingsDir = join(calcsRoot, '_cso_bindings');
    const hadBindings = existsSync(bindingsDir);

    try {
      if (!hadBindings) {
        const bindRes = spawnSync(
          python,
          ['-m', 'cso_python', 'bindings', calcsRoot],
          { encoding: 'utf8' },
        );
        expect(bindRes.status, bindRes.stderr || bindRes.stdout).toBe(0);
      }

      const reports = JSON.parse(
        readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
      ) as readonly { readonly id: string; readonly source: string }[];
      const sourceById = new Map(reports.map((r) => [r.id, r.source]));
      const uniqueReportSources = new Map<string, string>();
      const allSeries = listSectionSeries();
      expect(allSeries).toHaveLength(20);

      for (const summary of allSeries) {
        for (const mode of getSupportedModesForShape(summary.shape)) {
          for (const basis of DESIGN_BASIS_IDS) {
            const reportId = getReportIdForShapeMode(
              summary.shape,
              mode.id,
              basis,
            );
            expect(reportId).toBeDefined();
            const src = sourceById.get(reportId as string);
            expect(src).toBeDefined();
            uniqueReportSources.set(reportId as string, src as string);
          }
        }
      }

      const describeAll = spawnSync(
        python,
        [
          '-c',
          [
            'import json, sys',
            'from pathlib import Path',
            'from cso_python.describe import describe',
            'library_dir = Path(sys.argv[1])',
            'root = library_dir / "calculations"',
            'items = json.loads(sys.argv[2])',
            'out = {}',
            'for rid, src in items:',
            '    r = describe(library_dir / src, "calculate", root=root)',
            '    if not r.get("ok"):',
            '        sys.stderr.write(f"{rid}: {json.dumps(r)}\\n")',
            '        sys.exit(1)',
            '    out[rid] = r["definition"]',
            'print(json.dumps(out))',
          ].join('\n'),
          libraryDir,
          JSON.stringify([...uniqueReportSources.entries()]),
        ],
        { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 },
      );
      expect(describeAll.status, describeAll.stderr).toBe(0);
      const rawDefs = JSON.parse(describeAll.stdout) as Record<string, unknown>;
      const defs = new Map<string, CalculationDefinition>();
      for (const [rid, rawDef] of Object.entries(rawDefs)) {
        defs.set(rid, CalculationDefinitionSchema.parse(rawDef));
      }

      let combinationsChecked = 0;
      for (const summary of allSeries) {
        for (const mode of getSupportedModesForShape(summary.shape)) {
          for (const basis of DESIGN_BASIS_IDS) {
            combinationsChecked += 1;
            const reportId = getReportIdForShapeMode(
              summary.shape,
              mode.id,
              basis,
            ) as string;
            const def = defs.get(reportId) as CalculationDefinition;
            const cols = resolveTableColumns(mode.id, def);
            const labels = cols.map((col) => col.label);
            const uniqueLabels = new Set(labels);
            expect(
              uniqueLabels.size,
              `Duplicate column labels for ${summary.id}/${mode.id}/${basis} (${reportId}): ${labels.join(', ')}`,
            ).toBe(labels.length);
            if (
              (summary.id === 'equal-angle' ||
                summary.id === 'unequal-angle') &&
              mode.id === 'tension'
            ) {
              expect(labels).toContain('N_u,Rd');
              expect(labels).toContain('N_u,1leg,Rd');
            }
          }
        }
      }
      expect(combinationsChecked).toBeGreaterThanOrEqual(360);
    } finally {
      if (!hadBindings) {
        rmSync(bindingsDir, { recursive: true, force: true });
      }
    }
  });

  test('verifies CEN/UK/DE design bases, chi_LT,mod, angle defaults, high-shear beam-column, slender-web & Class 4 CHS guards, and BatchRowError parsing against live Python', {
    timeout: 90_000,
  }, async () => {
    const python = resolvePython(libraryDir);
    const prevPython = process.env.PYTHON;
    process.env.PYTHON = python;
    const calcsRoot = join(libraryDir, 'calculations');
    const bindingsDir = join(calcsRoot, '_cso_bindings');
    const hadBindings = existsSync(bindingsDir);

    const runLiveSeriesBatch = async (opts: {
      readonly sourceRel: string;
      readonly reportId: string;
      readonly mode:
        | 'compression'
        | 'bending-ltb'
        | 'beam-column-check'
        | 'beam-check'
        | 'tension';
      readonly entries: readonly SectionCatalogEntryDto[];
      readonly fixed: Readonly<Record<string, number>>;
      readonly useProjectRoot?: boolean;
    }) => {
      const sourcePath = join(calcsRoot, opts.sourceRel);
      const def = describePythonCalc(
        python,
        sourcePath,
        opts.useProjectRoot ? calcsRoot : undefined,
      );
      const declared = new Set(def.inputs.map((i) => i.name));
      const columns = resolveTableColumns(opts.mode, def);
      const outputKeys = resolveBatchOutputKeys(opts.mode, def, columns);
      const inputRows = prepareBatchInputRows(opts.entries, declared);

      const mockLocalFetch: typeof fetch = async (_url, init) => {
        const parsed = parseDevBatchRequest(String(init?.body), def);
        const batchOut = await executeDevBatch({
          sourcePath,
          functionName: 'calculate',
          projectRoot: opts.useProjectRoot ? calcsRoot : undefined,
          definition: def,
          request: parsed,
        });
        return new Response(JSON.stringify(batchOut), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const merged = await executeChunkedBatch({
        reportId: opts.reportId,
        rows: inputRows,
        fixed: opts.fixed,
        outputs: outputKeys,
        fetchImpl: mockLocalFetch,
      });
      const rows = buildSeriesTableRows(opts.entries, merged);
      return { def, columns, outputKeys, merged, rows };
    };

    try {
      if (!hadBindings) {
        const bindRes = spawnSync(
          python,
          ['-m', 'cso_python', 'bindings', calcsRoot],
          { encoding: 'utf8' },
        );
        expect(bindRes.status, bindRes.stderr || bindRes.stdout).toBe(0);
      }

      // 1a. UK NA overlay bending-ltb with auto-derived k_c and chi_LT,mod column
      const ipeSample = getSeriesSectionList('en', 'ipe').filter((e) =>
        ['ipe-300', 'ipe-400'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ukLtbDef = describePythonCalc(
        python,
        join(
          calcsRoot,
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
        ),
        calcsRoot,
      );
      const ukFixed = resolveEffectiveFixedInputs({
        basis: 'uk',
        definition: ukLtbDef,
        params: {
          steel_grade: 355,
          buckling_length_lt: 6000,
          moment_factor_c1: 1.5,
          ltb_method: 1,
        },
      });
      expect(ukFixed.moment_modification_kc).toBe(
        deriveUkMomentModificationKc(1.5),
      );
      const ukLtb = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
        reportId: 'uk-en1993-hot-rolled-i-bending-ltb',
        mode: 'bending-ltb',
        entries: ipeSample,
        fixed: ukFixed,
        useProjectRoot: true,
      });
      expect(ukLtb.columns.map((c) => c.key)).toContain(
        'modified_ltb_reduction_factor',
      );
      expect(
        ukLtb.rows[0]?.outputs.modified_ltb_reduction_factor,
      ).toBeGreaterThan(ukLtb.rows[0]?.outputs.ltb_reduction_factor ?? 0);

      // 1b. CEN vs DE (DIN NA gamma_m1 = 1.1) compression buckling resistance ratio
      const cenComp = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
        reportId: 'en1993-hot-formed-i-capacity-compression',
        mode: 'compression',
        entries: ipeSample,
        fixed: {
          steel_grade: 355,
          buckling_length_y: 4000,
          buckling_length_z: 4000,
          gamma_m0: 1.0,
          gamma_m1: 1.0,
        },
        useProjectRoot: true,
      });
      const deComp = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
        reportId: 'en1993-hot-formed-i-capacity-compression',
        mode: 'compression',
        entries: ipeSample,
        fixed: {
          steel_grade: 355,
          buckling_length_y: 4000,
          buckling_length_z: 4000,
          gamma_m0: 1.0,
          gamma_m1: 1.1,
        },
        useProjectRoot: true,
      });
      const cenNb = cenComp.rows[0]?.outputs.governing_buckling_resistance ?? 0;
      const deNb = deComp.rows[0]?.outputs.governing_buckling_resistance ?? 0;
      expect(cenNb / deNb).toBeCloseTo(1.1, 4);

      // 1c. Profile-aware angle defaults: compression 2000 mm & equal-angle tension (d0=14, e2=15, p1=50)
      const eqAngleCompDef = describePythonCalc(
        python,
        join(
          calcsRoot,
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression.cso.py',
        ),
        calcsRoot,
      );
      const eqCompControls = resolveParameterControls(
        'compression',
        eqAngleCompDef,
        'equal_leg_angle',
      );
      for (const name of [
        'buckling_length_y',
        'buckling_length_u',
        'buckling_length_v',
        'buckling_length_t',
      ]) {
        expect(eqCompControls.find((c) => c.name === name)?.defaultValue).toBe(
          2000,
        );
      }

      const eqAngleTensionDef = describePythonCalc(
        python,
        join(
          calcsRoot,
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        ),
        calcsRoot,
      );
      const eqTensionControls = resolveParameterControls(
        'tension',
        eqAngleTensionDef,
        'equal_leg_angle',
      );
      expect(
        eqTensionControls.find((c) => c.name === 'hole_diameter')?.defaultValue,
      ).toBe(14);
      expect(
        eqTensionControls.find((c) => c.name === 'edge_distance_e2')
          ?.defaultValue,
      ).toBe(15);
      expect(
        eqTensionControls.find((c) => c.name === 'bolt_pitch_p1')?.defaultValue,
      ).toBe(50);

      // 2. Beam-column check — high shear (V_Ed = 200 kN on 152x152x30 UC): must be NOT APPLICABLE, NEVER PASS
      const ucSample = getSeriesSectionList('en', 'uc').filter((e) =>
        [
          '152x152x23',
          '152x152x30',
          '152x152x37',
          '203x203x46',
          '254x254x73',
        ].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ucHighShear = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_column_check.cso.py',
        reportId: 'en1993-hot-formed-i-beam-column-check',
        mode: 'beam-column-check',
        entries: ucSample,
        fixed: {
          steel_grade: 355,
          buckling_length_y: 4000,
          buckling_length_z: 4000,
          buckling_length_lt: 4000,
          applied_axial_force: 100,
          applied_moment_y: 20,
          applied_moment_z: 5,
          applied_shear: 200,
        },
        useProjectRoot: true,
      });
      expect(ucHighShear.outputKeys).toContain('shear_utilization');
      const uc30 = ucHighShear.rows.find((r) => r.entry.id === '152x152x30');
      expect(uc30).toBeDefined();
      expect(uc30?.outputs.governing_utilization).toBeLessThan(1.0);
      expect(uc30?.outputs.shear_utilization).toBeGreaterThan(0.5);
      const uc30Eval = evaluateSizingRow(uc30 as SeriesTableRow, {
        mode: 'beam-column-check',
        reportId: 'en1993-hot-formed-i-beam-column-check',
      });
      expect(uc30Eval.status).toBe('not-applicable');
      expect(uc30Eval.reason).toContain('High shear');
      const ucHighShearSummary = selectLightestPassingSection(
        ucHighShear.rows,
        {
          mode: 'beam-column-check',
          reportId: 'en1993-hot-formed-i-beam-column-check',
        },
      );
      expect(ucHighShearSummary.lightest?.entry.id).not.toBe('152x152x30');
      expect(ucHighShearSummary.lightest?.entry.id).toBe('254x254x73');

      // 3a. Beam check — slender web shear-buckling exemption at S460 (UK NA overlay): must be NOT APPLICABLE
      const slenderUbIds = [
        '914x305x201',
        '914x305x224',
        '1016x305x222',
        '1016x305x249',
        '1016x305x272',
      ];
      const ubBeamSample = getSeriesSectionList('en', 'ub').filter((e) =>
        [...slenderUbIds, '305x165x40'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ubBeamS460 = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_check.cso.py',
        reportId: 'uk-en1993-hot-rolled-i-beam-check',
        mode: 'beam-check',
        entries: ubBeamSample,
        fixed: {
          steel_grade: 460,
          buckling_length_lt: 4000,
          moment_factor_c1: 1.0,
          applied_moment_y: 100,
          applied_shear: 50,
          applied_transverse_force: 50,
        },
        useProjectRoot: true,
      });
      expect(ubBeamS460.outputKeys).toEqual(
        expect.arrayContaining([
          'web_slenderness_ratio',
          'shear_buckling_slenderness_limit',
        ]),
      );
      for (const id of slenderUbIds) {
        const row = ubBeamS460.rows.find((r) => r.entry.id === id);
        expect(row).toBeDefined();
        expect(row?.outputs.governing_utilization).toBeLessThan(1.0);
        expect(row?.outputs.web_slenderness_ratio).toBeGreaterThan(
          row?.outputs.shear_buckling_slenderness_limit ?? 0,
        );
        const ev = evaluateSizingRow(row as SeriesTableRow, {
          mode: 'beam-check',
          reportId: 'uk-en1993-hot-rolled-i-beam-check',
        });
        expect(ev.status, `${id} must be not-applicable`).toBe(
          'not-applicable',
        );
        expect(ev.reason).toContain('shear-buckling exemption');
      }
      const ubBeamS460Summary = selectLightestPassingSection(ubBeamS460.rows, {
        mode: 'beam-check',
        reportId: 'uk-en1993-hot-rolled-i-beam-check',
      });
      expect(ubBeamS460Summary.passingCount).toBe(1);
      expect(ubBeamS460Summary.errorCount).toBe(slenderUbIds.length);
      expect(ubBeamS460Summary.lightest?.entry.id).toBe('305x165x40');

      // 3b. CHS beam check — Class 4 CHS shell shear exemption guard (live Python at S460 MH)
      const chsCfSample = getSeriesSectionList('en', 'chs-cf').filter((e) =>
        ['323.9x6', '323.9x10'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const chsBeamClass4 = await runLiveSeriesBatch({
        sourceRel: 'standards/en1993/gen1/cen/assemblies/chs/beam_check.cso.py',
        reportId: 'en1993-chs-beam-check',
        mode: 'beam-check',
        entries: chsCfSample,
        fixed: {
          steel_grade: 460,
          delivery_condition: 3,
          applied_moment_y: 100,
          applied_shear: 50,
        },
        useProjectRoot: true,
      });
      const chsSlender = chsBeamClass4.rows.find(
        (r) => r.entry.id === '323.9x6',
      );
      expect(chsSlender?.outputs.section_class).toBe(4);
      expect(chsSlender?.outputs.governing_utilization).toBeLessThan(1.0);
      expect(
        evaluateSizingRow(chsSlender as SeriesTableRow, {
          mode: 'beam-check',
          reportId: 'en1993-chs-beam-check',
        }).status,
      ).toBe('not-applicable');
      const chsCompact = chsBeamClass4.rows.find(
        (r) => r.entry.id === '323.9x10',
      );
      expect(
        evaluateSizingRow(chsCompact as SeriesTableRow, {
          mode: 'beam-check',
          reportId: 'en1993-chs-beam-check',
        }).status,
      ).toBe('pass');

      // 4. Real BatchRowError.message parsing against live executeDevBatch
      // 4a. Small equal-leg angles failing bolt hole precondition when hole_diameter = 22
      const angleSample = getSeriesSectionList('en', 'equal-angle').slice(
        0,
        8,
      ) as unknown as readonly SectionCatalogEntryDto[];
      const angleTension = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        reportId: 'en1993-equal-leg-angle-tension',
        mode: 'tension',
        entries: angleSample,
        fixed: { steel_grade: 355, hole_diameter: 22 },
        useProjectRoot: true,
      });
      expect(angleTension.merged.failed).toBeGreaterThan(0);
      expect(angleTension.rows[0]?.error).toBeDefined();
      expect(angleTension.rows[0]?.error).toContain('Bolt hole diameter');

      // 4b. Class 4 UB failing beam-column precondition in live executeDevBatch
      const class4UbSample = getSeriesSectionList('en', 'ub').filter((e) =>
        ['406x140x39', '305x165x54'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ubClass4Bc = await runLiveSeriesBatch({
        sourceRel:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_column_check.cso.py',
        reportId: 'en1993-hot-formed-i-beam-column-check',
        mode: 'beam-column-check',
        entries: class4UbSample,
        fixed: {
          steel_grade: 355,
          applied_axial_force: 100,
          applied_moment_y: 20,
          applied_moment_z: 5,
          applied_shear: 20,
        },
        useProjectRoot: true,
      });
      const class4Row = ubClass4Bc.rows.find(
        (r) => r.entry.id === '406x140x39',
      );
      expect(class4Row?.error).toBeDefined();
      expect(class4Row?.error).toMatch(/Class 1|Class 4|section_class/i);
      expect(
        evaluateSizingRow(class4Row as SeriesTableRow, {
          mode: 'beam-column-check',
          reportId: 'en1993-hot-formed-i-beam-column-check',
        }),
      ).toMatchObject({ status: 'not-applicable', reason: class4Row?.error });

      // 5. Fail-closed checks when required guard or utilization outputs are missing
      expect(
        evaluateSizingRow(
          {
            ...(uc30 as SeriesTableRow),
            outputs: { governing_utilization: 0.4 },
          },
          {
            mode: 'beam-column-check',
            reportId: 'en1993-hot-formed-i-beam-column-check',
          },
        ).status,
      ).toBe('not-applicable');
      expect(
        evaluateSizingRow(
          {
            ...(ubBeamS460.rows[0] as SeriesTableRow),
            outputs: { governing_utilization: 0.4 },
          },
          { mode: 'beam-check', reportId: 'uk-en1993-hot-rolled-i-beam-check' },
        ).status,
      ).toBe('not-applicable');
      expect(
        evaluateSizingRow(
          {
            ...(chsCompact as SeriesTableRow),
            outputs: { governing_utilization: 0.4 },
          },
          { mode: 'beam-check', reportId: 'en1993-chs-beam-check' },
        ).status,
      ).toBe('not-applicable');
    } finally {
      if (prevPython === undefined) {
        delete process.env.PYTHON;
      } else {
        process.env.PYTHON = prevPython;
      }
      if (!hadBindings) {
        rmSync(bindingsDir, { recursive: true, force: true });
      }
    }
  });
});

describe('5. Hosted site routing for /tables and /calc/:id', () => {
  test('/tables serves prerendered HTML with updated meta/og tags for 20 series (975 sections) and CEN/UK/DE bases, and negotiates Markdown', async () => {
    const htmlRes = site.GET(
      new Request('https://library.cs-object.com/tables', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(htmlRes.headers.get('vary')).toBe('Accept');
    const html = await htmlRes.text();
    expect(html).toContain('Series Resistance');
    expect(html).toContain('<script type="module"');
    expect(html).toContain('20 standard');
    expect(html).toContain('975');
    expect(html).toContain('German DIN National Annex');
    expect(html).toContain(
      '<link rel="canonical" href="https://library.cs-object.com/tables" />',
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://library.cs-object.com/tables" />',
    );
    expect(html).toContain(
      '<meta property="og:title" content="Series Resistance &amp; Sizing Tables — CSO Calculation Library" />',
    );
    expect(html).toMatch(
      /<meta name="description" content="[^"]*20 standard EN steel series \(975 sections\)[^"]*" \/>/,
    );
    expect(html).toMatch(
      /<meta property="og:description" content="[^"]*20 standard EN steel series \(975 sections\)[^"]*" \/>/,
    );

    const mdRes = site.GET(
      new Request('https://library.cs-object.com/tables', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    const md = await mdRes.text();
    expect(md).toContain('20 standard EN steel series (975 nominal sections)');
    expect(md).toContain('Universal Beams (UB)');
    expect(md).toContain('European Heavy Wide-Flange Beams (HEM)');
    expect(md).toContain('European Parallel Flange Channels (UPE)');
    expect(md).toContain('/api/v1/sections/en/ipe');
    expect(md).toContain('/api/v1/sections/en/ub');
    expect(md).not.toContain('iso_bolts');

    const invalidTablesSubpath = site.GET(
      new Request('https://library.cs-object.com/tables/chs-hf/168.3x6.3', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(invalidTablesSubpath.status).toBe(404);

    const legacyCalc = site.GET(
      new Request(
        'https://library.cs-object.com/calc/en1993-hot-formed-i-beam-check',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(legacyCalc.status).toBe(308);
    expect(legacyCalc.headers.get('location')).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
    );

    const validCanonicalCalc = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(validCanonicalCalc.status).toBe(200);

    const invalidCalc = site.GET(
      new Request('https://library.cs-object.com/calc/not-a-real-report', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(invalidCalc.status).toBe(404);

    const sitemap = await site
      .GET(new Request('https://library.cs-object.com/sitemap.xml'))
      .text();
    expect(sitemap).toContain(
      '<loc>https://library.cs-object.com/tables</loc>',
    );
    expect(sitemap).toContain(
      '<loc>https://library.cs-object.com/tables/en/ub/beam-check</loc>',
    );
    expect(sitemap).toContain(
      '<loc>https://library.cs-object.com/standards/en1993/gen1/cen/hot-rolled-i/beam-check</loc>',
    );

    // Explicit template marker head renderer with `$` replacement-pattern safety
    const markerTemplate = [
      '<!doctype html><html><head>',
      '<!--cso-head-start-->',
      '<title>Old</title>',
      '<meta name="description" content="old">',
      '<link rel="canonical" href="https://old.example/">',
      '<meta property="og:title" content="old">',
      '<meta property="og:description" content="old">',
      '<meta property="og:url" content="https://old.example/">',
      '<meta name="twitter:title" content="old">',
      '<meta name="twitter:description" content="old">',
      '<!--cso-head-end-->',
      '</head><body><div id="root"></div></body></html>',
    ].join('\n');
    const injected = renderSpaRouteHtml(
      markerTemplate,
      getTablesIndexMetadata([]),
      renderTablesFallbackMarkup([], 'https://example.com/$&/$$'),
      'https://example.com/$&/$$',
    );
    expect(injected).toContain(
      '<title>Series Resistance &amp; Sizing Tables — CSO Calculation Library</title>',
    );
    expect(injected).toContain(
      '<link rel="canonical" href="https://example.com/$&amp;/$$/tables" />',
    );
    expect(injected).toContain(
      '<meta property="og:url" content="https://example.com/$&amp;/$$/tables" />',
    );
    expect(injected).toContain(
      '<meta name="twitter:title" content="Series Resistance &amp; Sizing Tables — CSO Calculation Library" />',
    );
    expect(injected).not.toContain('content="old"');
  });
});

function startDevServer(): Promise<{
  readonly origin: string;
  readonly stop: () => Promise<void>;
}> {
  return new Promise((resolveStart, rejectStart) => {
    const child: ChildProcess = spawn(
      process.execPath,
      [join(libraryDir, 'scripts/dev.ts'), '--port', '0'],
      {
        cwd: libraryDir,
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stdout = '';
    let stderr = '';
    let settled = false;
    const stop = async () => {
      if (child.exitCode === null && !child.killed) {
        child.kill('SIGTERM');
        await new Promise<void>((res) => {
          const timer = setTimeout(() => {
            child.kill('SIGKILL');
            res();
          }, 5000);
          child.once('exit', () => {
            clearTimeout(timer);
            res();
          });
        });
      }
    };
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        void stop();
        rejectStart(
          new Error(
            `Library dev server timed out.\nstdout: ${stdout}\nstderr: ${stderr}`,
          ),
        );
      }
    }, 60_000);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      const match = /CSO dev (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
      if (match?.[1] && !settled) {
        settled = true;
        clearTimeout(timeout);
        resolveStart({ origin: match[1], stop });
      }
    });
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        rejectStart(
          new Error(
            `Library dev server exited (${code}).\nstdout: ${stdout}\nstderr: ${stderr}`,
          ),
        );
      }
    });
  });
}

describe('6. Live Playwright smoke test: EC3 rail tables surface, 20 series, Design Basis, sizer, export, navigation state, and preset picker', () => {
  const bindingsDir = join(libraryDir, 'calculations', '_cso_bindings');
  let hadBindings = false;
  let server: Awaited<ReturnType<typeof startDevServer>>;
  let browser: Browser;

  beforeAll(async () => {
    hadBindings = existsSync(bindingsDir);
    if (!hadBindings) {
      const python = resolvePython(libraryDir);
      const res = spawnSync(
        python,
        ['-m', 'cso_python', 'bindings', join(libraryDir, 'calculations')],
        { encoding: 'utf8' },
      );
      expect(res.status, res.stderr || res.stdout).toBe(0);
    }
    server = await startDevServer();
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
    if (!hadBindings) {
      rmSync(bindingsDir, { recursive: true, force: true });
    }
  });

  test('navigates between calculations and EC3 rail Tables, switches CEN/UK/DE bases, persists state, clears stale drilldowns, and applies presets', {
    timeout: 240_000,
  }, async () => {
    try {
      // 0. Verify dev middleware HTTP parity: dot-containing section IDs, canonical tables,
      //    308 legacy /calc redirect, 302 Class 1 fallback, 404 invalid routes, and Markdown negotiation.
      const dotResp = await fetch(
        `${server.origin}/api/v1/sections/en/chs-hf/168.3x6.3`,
      );
      expect(dotResp.status).toBe(200);
      const dotPayload = (await dotResp.json()) as {
        section: { id: string; designation: string };
      };
      expect(dotPayload.section.id).toBe('168.3x6.3');
      expect(dotPayload.section.designation).toBe('168.3x6.3 CHS');

      const ipePropsApiResp = await fetch(
        `${server.origin}/api/v1/sections/en/ipe/tables/properties`,
      );
      expect(ipePropsApiResp.status).toBe(200);
      const ipePropsApiPayload = (await ipePropsApiResp.json()) as {
        reportId: string;
        reportTitle?: string;
      };
      expect(ipePropsApiPayload.reportId).toBe('en1993-hot-formed-i-section');
      expect(ipePropsApiPayload.reportTitle).toBe(
        'EN 1993: Hot-rolled I-section properties',
      );

      const tablesSpaResp = await fetch(
        `${server.origin}/tables?series=chs-hf&mode=properties`,
        { headers: { Accept: 'text/html' } },
      );
      expect(tablesSpaResp.status).toBe(200);
      expect(await tablesSpaResp.text()).toContain('<div id="root">');

      const canonicalTableSpaResp = await fetch(
        `${server.origin}/tables/en/chs-hf/properties`,
        { headers: { Accept: 'text/html' } },
      );
      expect(canonicalTableSpaResp.status).toBe(200);
      expect(await canonicalTableSpaResp.text()).toContain('<div id="root">');

      const legacyCalcRedirectResp = await fetch(
        `${server.origin}/calc/en1993-chs?outside_diameter=168.3`,
        { headers: { Accept: 'text/html' }, redirect: 'manual' },
      );
      expect(legacyCalcRedirectResp.status).toBe(308);
      expect(legacyCalcRedirectResp.headers.get('location')).toBe(
        '/standards/en1993/gen1/cen/chs/properties?outside_diameter=168.3',
      );

      const class1FallbackResp = await fetch(
        `${server.origin}/standards/en1993/gen1/de/hot-rolled-i/beam-check?section_depth=460`,
        { headers: { Accept: 'text/html' }, redirect: 'manual' },
      );
      expect(class1FallbackResp.status).toBe(302);
      expect(class1FallbackResp.headers.get('location')).toBe(
        '/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=460&basis=de',
      );

      expect(
        (
          await fetch(
            `${server.origin}/standards/en1993/gen1/zz/hot-rolled-i/beam-check`,
            { headers: { Accept: 'text/html' }, redirect: 'manual' },
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`${server.origin}/tables/en/ehs-hf/beam-check`, {
            headers: { Accept: 'text/html' },
            redirect: 'manual',
          })
        ).status,
      ).toBe(404);

      const devMdResp = await fetch(
        `${server.origin}/standards/en1993/gen1/cen/chs/properties`,
        { headers: { Accept: 'text/markdown' } },
      );
      expect(devMdResp.status).toBe(200);
      expect(devMdResp.headers.get('content-type')).toContain('text/markdown');
      expect(await devMdResp.text()).toContain('/api/v1/reports/en1993-chs');

      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') pageErrors.push(msg.text());
      });

      // 1. Start on / -> verify persistent top bar with NO disconnected "Series Tables" header button,
      //    and verify EC3 + Tables are grouped together in the left discipline rail with real <a href> links.
      await page.goto(`${server.origin}/`, {
        waitUntil: 'domcontentloaded',
      });
      const toolbar = page.locator('.cso-workspace-toolbar');
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      expect(
        await toolbar
          .locator('a[href^="/tables"], button', { hasText: 'Series Tables' })
          .count(),
      ).toBe(0);

      const sidebar = page.locator('.cso-workspace-sidebar');
      await sidebar.waitFor({ state: 'visible' });
      const steelGroup = sidebar.locator(
        '[data-slot="rail-section-group"][data-section-id="steel"]',
      );
      await steelGroup.waitFor({ state: 'visible' });
      const steelRailBtn = steelGroup.getByRole('button', {
        name: /Steel \(EN 1993\)/,
      });
      const tablesRailLink = steelGroup.getByRole('link', {
        name: /Series Tables \(EN 1993\)/,
      });
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(await tablesRailLink.getAttribute('aria-current')).toBeNull();
      expect(await tablesRailLink.getAttribute('href')).toBe(
        '/tables/en/ipe/properties?basis=cen',
      );
      expect(await steelGroup.locator('.rounded-full').count()).toBe(0);
      expect(await sidebar.getByRole('tablist').count()).toBe(0);

      // Verify sidebar report items render real canonical <a href> links and do NOT hijack modifier-clicks
      const hotRolledBeamLink = sidebar.locator(
        'a[href="/standards/en1993/gen1/cen/hot-rolled-i/beam-check"]',
      );
      await hotRolledBeamLink.waitFor({ state: 'visible' });
      const modifierDefaultPrevented = await hotRolledBeamLink.evaluate(
        (el) => {
          let wasPrevented = false;
          const probe = (event: MouseEvent) => {
            wasPrevented = event.defaultPrevented;
            event.preventDefault();
          };
          window.addEventListener('click', probe, false);
          el.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
              button: 0,
              metaKey: true,
            }),
          );
          window.removeEventListener('click', probe, false);
          return wasPrevented;
        },
      );
      expect(modifierDefaultPrevented).toBe(false);
      expect(await page.evaluate(() => window.location.pathname)).toBe('/');

      // 1b. Blocker 3 regression: load / -> navigate to another report -> Browser Back to /
      //     must restore the default root report instead of staying stuck on the second report.
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const initialRootTitle = (
        await toolbar.locator('.cso-workspace-title').textContent()
      )?.trim();
      const initialRootChangesHref = await page
        .getByRole('link', { name: 'See Changes' })
        .getAttribute('href');
      expect(initialRootTitle).toBeTruthy();
      expect(initialRootChangesHref).toBeTruthy();
      expect(initialRootChangesHref).not.toBe(
        '/standards/en1993/gen1/cen/hot-rolled-i/beam-check/changes',
      );

      await hotRolledBeamLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        await page
          .getByRole('link', { name: 'See Changes' })
          .getAttribute('href'),
      ).toBe('/standards/en1993/gen1/cen/hot-rolled-i/beam-check/changes');

      await page.goBack();
      await page.waitForFunction(() => window.location.pathname === '/');
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        await page
          .getByRole('link', { name: 'See Changes' })
          .getAttribute('href'),
      ).toBe(initialRootChangesHref);
      expect(
        (await toolbar.locator('.cso-workspace-title').textContent())?.trim(),
      ).toBe(initialRootTitle);

      // 2. Click Tables in the left rail -> canonical /tables/en/ipe/properties?basis=cen with persistent top bar
      await tablesRailLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/ipe/properties' &&
          new URLSearchParams(window.location.search).get('basis') === 'cen',
      );
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      expect(await toolbar.textContent()).toContain('Steel / Series Tables');
      await toolbar.locator('#export-csv').waitFor({ state: 'visible' });
      await toolbar.locator('#export-xlsx').waitFor({ state: 'visible' });
      expect(
        await toolbar.getByRole('button', { name: 'Inputs' }).count(),
      ).toBe(0);
      expect(await tablesRailLink.getAttribute('aria-current')).toBe('page');
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('false');

      // Sidebar body switches to the 20-series CEN-first catalog browser with 4 groups (no Fasteners!)
      const seriesSidebar = sidebar.locator(
        '[data-slot="series-tables-sidebar"]',
      );
      await seriesSidebar.waitFor({ state: 'visible' });
      expect(
        await seriesSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(20);
      expect(
        await seriesSidebar
          .locator('[data-series-id="ub"]')
          .getAttribute('href'),
      ).toBe('/tables/en/ub/properties?basis=cen');
      const sidebarText = (await seriesSidebar.textContent()) ?? '';
      for (const groupName of [
        'European I & H',
        'UK Open Sections',
        'Hollow Sections',
        'Angles & Tees',
      ]) {
        expect(sidebarText).toContain(groupName);
      }
      expect(sidebarText).not.toContain('Fasteners');
      expect(sidebarText).toContain('HEM');
      expect(sidebarText).toContain('UPE');

      // Duplicate #design-basis inside SeriesTablesPage is gone; shared sidebar [data-slot="region-select"] controls basis
      expect(await page.locator('#design-basis').count()).toBe(0);
      const basisSelect = sidebar.locator('[data-slot="region-select"]');
      expect(await basisSelect.inputValue()).toBe('cen');
      await page.getByText('IPE 300').waitFor({ timeout: 30_000 });
      await page.getByText('Verified', { exact: true }).waitFor();

      // 3. Pick CHS (HF) and SHS (HF) using canonical /tables/en/{series}/{mode} paths,
      //    and verify default-matching drilldown (168.3x6.3 CHS) preserves "← Back to CHS Table"
      await seriesSidebar.locator('[data-series-id="chs-hf"]').click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/chs-hf/properties',
      );
      await page.getByText('168.3x6.3 CHS').waitFor({ timeout: 30_000 });
      await page
        .locator('tbody')
        .getByRole('link', { name: '168.3x6.3 CHS', exact: true })
        .click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/chs/properties' &&
          window.location.search === '',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const backToChsLink = page.locator('[data-slot="back-to-table-link"]', {
        hasText: '← Back to CHS (HF) Properties Table',
      });
      await backToChsLink.waitFor({ state: 'visible' });
      await backToChsLink.click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/chs-hf/properties',
      );
      await page.getByText('168.3x6.3 CHS').waitFor({ timeout: 30_000 });

      const unifiedSearch = sidebar.getByRole('searchbox', {
        name: 'Filter calculations',
      });
      await unifiedSearch.fill('SHS');
      await sidebar.locator('a[href^="/tables/en/shs-hf/"]').first().click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/shs-hf/properties',
      );
      await page.getByText('200x200x10 SHS').waitFor({ timeout: 30_000 });
      await unifiedSearch.fill('');

      // 4. Switch to UB in sidebar, enter Beam Sizer mode, switch Design Basis to UK NA
      await seriesSidebar.locator('[data-series-id="ub"]').click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/properties',
      );
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-check',
      );

      const banner = page.locator('[data-slot="lightest-passing-banner"]');
      await banner.waitFor({ timeout: 30_000 });
      const bannerText = await banner.textContent();
      expect(bannerText).toContain('Lightest passing section');
      expect(bannerText).toContain('passing');

      await basisSelect.selectOption('uk');
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/ub/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'uk',
      );
      expect(
        await page.evaluate(
          (key) => window.localStorage.getItem(key),
          DESIGN_BASIS_STORAGE_KEY,
        ),
      ).toBe('uk');
      await banner.waitFor({ timeout: 30_000 });
      expect(
        await page
          .locator('[data-slot="series-tables-workspace"]')
          .textContent(),
      ).toContain(
        'UK NA to BS EN 1993: Hot-rolled I-section ULS beam design check',
      );

      // 4b. Switch to Beam-Column Sizer on UB and verify Class 4 UB row errors render N/A with tooltip
      await page.getByRole('tab', { name: /Beam-Column Sizer/i }).click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-column-check',
      );
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      await page
        .getByLabel('Filter sections by designation')
        .fill('406x140x39');
      const class4Badge = page.locator('tbody span[title]').filter({
        hasText: /^N\/A$/,
      });
      await class4Badge.first().waitFor({ timeout: 10_000 });
      const class4Tooltip = await class4Badge.first().getAttribute('title');
      expect(class4Tooltip?.length).toBeGreaterThan(10);

      // 4c. Switch back to Beam Sizer (UK NA), set custom applied moment (250 kNm), filter by 457x191, and export CSV & Excel
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-check',
      );
      await banner.waitFor({ timeout: 30_000 });
      await page.locator('#param-applied_moment_y').fill('250');
      await page.locator('#compute-table').click();
      await banner.waitFor({ timeout: 30_000 });
      await page.getByLabel('Filter sections by designation').fill('457x191');
      await page
        .locator('tbody')
        .getByRole('link', { name: /457x191x82 UB/ })
        .waitFor();

      const [csvDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export-csv').click(),
      ]);
      expect(csvDownload.suggestedFilename()).toBe('cso-ub-beam-check.csv');
      const csvPath = await csvDownload.path();
      expect(csvPath).toBeTruthy();
      const csvContent = readFileSync(csvPath as string, 'utf8');
      expect(csvContent).toContain('457x191x82 UB');
      expect(csvContent).toContain('Design Basis: EN 1993 · UK NA (uk)');
      expect(csvContent).toContain(
        'Report: UK NA to BS EN 1993: Hot-rolled I-section ULS beam design check',
      );
      expect(csvContent).toContain('Designation,Mass,Depth');

      const [xlsxDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export-xlsx').click(),
      ]);
      expect(xlsxDownload.suggestedFilename()).toBe('cso-ub-beam-check.xlsx');
      const xlsxPath = await xlsxDownload.path();
      expect(xlsxPath).toBeTruthy();
      const xlsxBytes = readFileSync(xlsxPath as string);
      expect(xlsxBytes[0]).toBe(0x50);
      expect(xlsxBytes[1]).toBe(0x4b);

      // 5. Click 457x191x82 UB row -> opens canonical /standards/en1993/gen1/uk/hot-rolled-i/beam-check inside SAME CalculationApp shell
      await page.getByRole('link', { name: /457x191x82 UB/ }).click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/uk/hot-rolled-i/beam-check',
      );
      expect(page.url()).toContain('section_depth=460');
      expect(page.url()).toContain('section_width=191.3');
      expect(page.url()).toContain('applied_moment_y=250');

      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await toolbar.waitFor({ state: 'visible' });
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(await tablesRailLink.getAttribute('aria-current')).toBeNull();
      const backToTableLink = page.locator('[data-slot="back-to-table-link"]', {
        hasText: '← Back to UB Beam Sizer Table',
      });
      await backToTableLink.waitFor({ state: 'visible' });
      await page
        .locator(
          'a[href="/standards/en1993/gen1/uk/hot-rolled-i/beam-check/changes"]',
          { hasText: 'See Changes' },
        )
        .waitFor({ state: 'visible' });

      // Verify seeded inputs + SectionPresetPicker inside Inputs drawer on UK overlay report,
      // and verify applying a preset syncs default-diff query params (clearing stale 460 / 191.3 params!)
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(await page.locator('#input-section_depth').inputValue()).toBe(
        '460.0',
      );
      expect(await page.locator('#input-section_width').inputValue()).toBe(
        '191.3',
      );
      expect(await page.locator('#input-applied_moment_y').inputValue()).toBe(
        '250.0',
      );

      const picker = page.locator('[data-slot="section-preset-picker"]');
      await picker.waitFor();
      expect(
        await picker
          .getByRole('link', { name: /Open tables/i })
          .getAttribute('href'),
      ).toContain('basis=uk');
      await picker
        .locator('[data-slot="preset-truncation-notice"]')
        .waitFor({ timeout: 10_000 });
      await picker
        .getByLabel('Search standard section presets')
        .fill('IPE 300');
      await picker.getByRole('option', { name: /IPE 300/ }).click();
      expect(await page.locator('#input-section_depth').inputValue()).toBe(
        '300.0',
      );
      expect(await page.locator('#input-section_width').inputValue()).toBe(
        '150.0',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      // Preset sync replaced URL query params with default-diff values (no stale 460/191.3)
      expect(page.url()).not.toContain('section_depth=460');
      expect(page.url()).not.toContain('section_width=191.3');
      expect(page.url()).toContain('applied_moment_y=250');

      // Manual input edit + Calculate updates URL query params via default-diff
      await page.locator('#input-applied_moment_y').fill('275');
      await page.getByRole('button', { name: 'Calculate' }).click();
      await page.waitForFunction(
        () =>
          new URLSearchParams(window.location.search).get(
            'applied_moment_y',
          ) === '275',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });

      // 6. Click "← Back to UB Table" -> instantaneous return to /tables/en/ub/beam-check?basis=uk with preserved state
      await backToTableLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/ub/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'uk',
      );
      expect(await tablesRailLink.getAttribute('aria-current')).toBe('page');
      expect(
        await seriesSidebar
          .locator('[data-series-id="ub"]')
          .getAttribute('aria-current'),
      ).toBe('true');
      expect(await basisSelect.inputValue()).toBe('uk');
      expect(
        await page
          .getByRole('tab', { name: /Beam Sizer/i })
          .getAttribute('aria-selected'),
      ).toBe('true');
      expect(await page.locator('#param-applied_moment_y').inputValue()).toBe(
        '250',
      );
      expect(
        await page.getByLabel('Filter sections by designation').inputValue(),
      ).toBe('457x191');
      await page
        .locator('tbody')
        .getByRole('link', { name: /457x191x82 UB/ })
        .waitFor({ state: 'visible' });

      // 6b. Drill down again -> sibling hop on same profile PRESERVES ← Back to UB Table + sticky section geometry,
      //     while Reset or cross-profile navigation clears both; Browser Back/Forward and See Changes stay canonical.
      await page.getByRole('link', { name: /457x191x82 UB/ }).click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await backToTableLink.waitFor({ state: 'visible' });
      const stickyChip = page.locator('[data-slot="sticky-section-chip"]');
      await stickyChip.waitFor({ state: 'visible' });
      expect((await stickyChip.textContent()) ?? '').toContain('457x191x82 UB');

      const hotRolledPropsLink = sidebar.locator(
        'a[href^="/standards/en1993/gen1/cen/hot-rolled-i/properties"]',
      );
      await hotRolledPropsLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          Number(
            new URLSearchParams(window.location.search).get('section_depth'),
          ) === 460 &&
          !new URLSearchParams(window.location.search).has('basis'),
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      // Same-profile sibling hop preserves ← Back to UB Table, sticky section chip, and active UK region
      await backToTableLink.waitFor({ state: 'visible' });
      await stickyChip.waitFor({ state: 'visible' });
      expect(await basisSelect.inputValue()).toBe('uk');
      expect(
        (await page.locator('[data-slot="active-basis-chip"]').textContent()) ??
          '',
      ).toContain('UK · CEN identical');
      expect(
        await page.locator('[data-slot="url-param-warning"]').count(),
      ).toBe(0);

      // Clicking Reset clears sticky section chip, ← Back to Table, and geometry overrides (URL stays clean on unaffected properties)
      await page.locator('[data-slot="reset-sticky-section"]').click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          window.location.search === '',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await basisSelect.inputValue()).toBe('uk');
      expect(
        await page.locator('[data-slot="back-to-table-link"]').count(),
      ).toBe(0);
      expect(
        await page.locator('[data-slot="sticky-section-chip"]').count(),
      ).toBe(0);

      // Switch Region back to CEN so subsequent Back/Forward + See Changes test runs on CEN
      await basisSelect.selectOption('cen');
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          window.location.search === '' &&
          document.querySelector('[data-slot="active-basis-chip"]')?.getAttribute('data-basis') === 'cen',
      );

      // Switch to a second report in sidebar, then verify Browser Back & Forward work cleanly
      await hotRolledBeamLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.goBack();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/properties',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.goForward();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
      );
      await page.goBack();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/properties',
      );

      await page
        .locator(
          'a[href="/standards/en1993/gen1/cen/hot-rolled-i/properties/changes"]',
        )
        .click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/properties/changes',
      );
      const openCalcLink = page.getByRole('link', { name: 'Open calculator' });
      expect(await openCalcLink.getAttribute('href')).toBe(
        '/standards/en1993/gen1/cen/hot-rolled-i/properties',
      );
      await openCalcLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          window.location.hash === '',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 60_000 });
      expect(
        await page.locator('[data-slot="back-to-table-link"]').count(),
      ).toBe(0);

      // 7. Direct URL load /tables?series=shs&mode=beam-check&basis=de upgrades via replaceState
      //    to /tables/en/shs-hf/beam-check?basis=de and overrides persisted localStorage ('uk')
      await page.goto(
        `${server.origin}/tables?series=shs&mode=beam-check&basis=de`,
        {
          waitUntil: 'domcontentloaded',
        },
      );
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/shs-hf/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'de',
      );
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      await toolbar.locator('#export-csv').waitFor({ state: 'visible' });
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      expect(await basisSelect.inputValue()).toBe('de');
      expect(
        await page
          .locator(
            '[data-slot="series-tables-sidebar"] [data-series-id="shs-hf"]',
          )
          .getAttribute('aria-current'),
      ).toBe('true');
      expect(
        await page
          .getByRole('tab', { name: /Beam Sizer/i })
          .getAttribute('aria-selected'),
      ).toBe('true');

      // 8. Legacy root-only /#<validReportId>?k=v upgrades via replaceState to canonical path;
      //    unaffected CHS beam-check preserves active localStorage region ('cen' here),
      //    and NDP-affected CEN sheet without ?basis= ALWAYS stays deterministic CEN even when localStorage is 'de'!
      await page.goto(
        `${server.origin}/#en1993-chs-beam-check?outside_diameter=48.3&wall_thickness=5&manufacturing_process=1`,
        {
          waitUntil: 'domcontentloaded',
        },
      );
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/chs/beam-check' &&
          window.location.hash === '' &&
          new URLSearchParams(window.location.search).get(
            'outside_diameter',
          ) === '48.3',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(await page.locator('#input-outside_diameter').inputValue()).toBe(
        '48.3',
      );
      const chsPicker = page.locator('[data-slot="section-preset-picker"]');
      await chsPicker.waitFor();
      await chsPicker
        .getByLabel('Search standard section presets')
        .fill('48.3x5');
      const chsOptions = chsPicker.getByRole('option', { name: /48\.3x5/ });
      await chsOptions.first().waitFor({ timeout: 10_000 });
      expect(await chsOptions.count()).toBe(2);
      await chsOptions.first().click();
      expect(
        await chsPicker
          .locator('[role="option"][aria-selected="true"]')
          .count(),
      ).toBe(1);
      const chsOpenTablesLink = chsPicker.getByRole('link', {
        name: /Open tables/i,
      });
      expect(await chsOpenTablesLink.getAttribute('href')).toBe(
        '/tables/en/chs-hf/beam-check?basis=cen',
      );
      await chsOpenTablesLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/chs-hf/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'cen',
      );
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      expect(await basisSelect.inputValue()).toBe('cen');
      expect(
        await page
          .locator(
            '[data-slot="series-tables-sidebar"] [data-series-id="chs-hf"]',
          )
          .getAttribute('aria-current'),
      ).toBe('true');

      // Direct load of an NDP-affected CEN sheet without ?basis= overrides persisted localStorage='de' back to deterministic CEN
      await page.evaluate(
        (key) => window.localStorage.setItem(key, 'de'),
        DESIGN_BASIS_STORAGE_KEY,
      );
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/compression`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await basisSelect.inputValue()).toBe('cen');
      expect(
        await page
          .locator('[data-slot="active-basis-chip"]')
          .getAttribute('data-basis'),
      ).toBe('cen');
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(
        await page
          .locator('[data-slot="section-preset-picker"]')
          .getByRole('link', { name: /Open tables/i })
          .getAttribute('href'),
      ).toBe('/tables/en/ipe/compression?basis=cen');

      // 9. Verify ← Back to <Series> Table restores exact canonical /tables/en/ub/beam-check?basis=uk
      //    even after browsing another series via the rail
      await page.goto(`${server.origin}/tables/en/ub/beam-check?basis=uk`, {
        waitUntil: 'domcontentloaded',
      });
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      await page.getByLabel('Filter sections by designation').fill('457x191');
      await page.getByRole('link', { name: /457x191x82 UB/ }).click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await backToTableLink.waitFor({ state: 'visible' });
      // Visit Tables via rail, switch to IPE, return to Steel via rail, then click "← Back to UB Table"
      await tablesRailLink.click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-check',
      );
      await page.getByLabel('Filter sections by designation').fill('');
      await seriesSidebar.locator('[data-series-id="ipe"]').click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ipe/beam-check',
      );
      await page.getByText('IPE 300').waitFor({ timeout: 30_000 });
      await steelRailBtn.click();
      await backToTableLink.waitFor({ state: 'visible' });
      await backToTableLink.click();
      await page.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/ub/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'uk',
      );
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      expect(
        await seriesSidebar
          .locator('[data-series-id="ub"]')
          .getAttribute('aria-current'),
      ).toBe('true');

      // 10. Verify k_c draft resets cleanly when switching ltb_method to 2 or changing Design Basis away from UK NA
      await page.getByRole('tab', { name: /Bending & LTB/i }).click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/bending-ltb',
      );
      await page.getByText('Verified', { exact: true }).waitFor({
        timeout: 30_000,
      });
      await page.locator('#param-moment_factor_c1').fill('1.5');
      expect(
        await page.locator('#param-moment_modification_kc').inputValue(),
      ).toBe('0.816497');
      await page.locator('#param-ltb_method').selectOption('2');
      await page.waitForFunction(
        () =>
          (
            document.getElementById(
              'param-moment_modification_kc',
            ) as HTMLInputElement | null
          )?.value === '1',
      );
      await page.locator('#param-moment_factor_c1').fill('1');
      expect(
        await page.locator('#compute-table').getAttribute('class'),
      ).not.toContain('bg-primary');
      await page.locator('#param-ltb_method').selectOption('1');
      await page.locator('#param-moment_factor_c1').fill('1.5');
      await page.locator('#compute-table').click();
      await page.getByText('Verified', { exact: true }).waitFor({
        timeout: 30_000,
      });
      expect(
        await page.locator('#param-moment_modification_kc').inputValue(),
      ).toBe('0.816497');
      await basisSelect.selectOption('cen');
      await page.waitForFunction(
        () =>
          new URLSearchParams(window.location.search).get('basis') === 'cen',
      );
      await page
        .locator('[data-slot="series-tables-workspace"]')
        .filter({
          hasText: 'EN 1993: Hot-rolled I-section bending and LTB resistance',
        })
        .waitFor({ timeout: 30_000 });
      await page.getByText('Verified', { exact: true }).waitFor({
        timeout: 30_000,
      });
      expect(
        await page.locator('#compute-table').getAttribute('class'),
      ).not.toContain('bg-primary');

      // 11. Browser Back navigation from drilldown -> tables -> clean canonical calculation resets overrides & clears ← Back to Table
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Inputs' }).click();
      const defaultBeamDepth = await page
        .locator('#input-section_depth')
        .inputValue();
      await tablesRailLink.click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ipe/properties',
      );
      await page.getByText('IPE 300').waitFor({ timeout: 30_000 });
      await seriesSidebar.locator('[data-series-id="ub"]').click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/properties',
      );
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      if ((await basisSelect.inputValue()) !== 'cen') {
        await basisSelect.selectOption('cen');
      }
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-check',
      );
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      await page.getByLabel('Filter sections by designation').fill('305x165');
      await page.getByRole('link', { name: /305x165x54 UB/ }).click();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/beam-check' &&
          new URLSearchParams(window.location.search).get('section_depth') ===
            '310.4',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await backToTableLink.waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(await page.locator('#input-section_depth').inputValue()).toBe(
        '310.4',
      );

      // Walk Back through table transitions back to the clean canonical calculation URL
      await page.goBack();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/beam-check',
      );
      await page.goBack();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ub/properties',
      );
      await page.goBack();
      await page.waitForFunction(
        () => window.location.pathname === '/tables/en/ipe/properties',
      );
      await page.goBack();
      await page.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/beam-check' &&
          window.location.search === '',
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        await page.locator('[data-slot="back-to-table-link"]').count(),
      ).toBe(0);
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(await page.locator('#input-section_depth').inputValue()).toBe(
        defaultBeamDepth,
      );

      // 11b. Direct canonical load of standards clause and core geometry paths
      await page.goto(
        `${server.origin}/standards/en1993/gen1/de/clauses/national-annex`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page
        .locator(
          'a[href="/standards/en1993/gen1/de/clauses/national-annex/changes"]',
          { hasText: 'See Changes' },
        )
        .waitFor({ state: 'visible' });

      await page.goto(`${server.origin}/geometry/sections/i-beam`, {
        waitUntil: 'domcontentloaded',
      });
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page
        .locator('a[href="/geometry/sections/i-beam/changes"]', {
          hasText: 'See Changes',
        })
        .waitFor({ state: 'visible' });

      // 11c. Real <a href> outline links (docked right rail visible at 1366px WITH 296px sidebar open!)
      await page.setViewportSize({ width: 1366, height: 900 });
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      // At 1366px with 296px sidebar open (1366 - 296 = 1070px), #sheet-outline-rail mounts without collapsing sidebar!
      const outlineRailLinks = page.locator(
        '#sheet-outline-rail a[href^="/standards/en1993/gen1/cen/hot-rolled-i/beam-check#"]',
      );
      await outlineRailLinks.first().waitFor({ state: 'visible' });
      const outlineCount = await outlineRailLinks.count();
      expect(outlineCount).toBeGreaterThanOrEqual(3);
      const midOutlineLink = outlineRailLinks.nth(Math.floor(outlineCount / 2));
      const midOutlineHref = (await midOutlineLink.getAttribute('href')) ?? '';
      const targetFragment = midOutlineHref.slice(
        midOutlineHref.indexOf('#') + 1,
      );
      expect(targetFragment.length).toBeGreaterThan(0);
      await midOutlineLink.click();
      await page.waitForFunction(
        (frag) => window.location.hash === `#${frag}`,
        targetFragment,
      );

      // Direct load with #fragment scrolls preview to align the target after doc.fonts.ready
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check#${targetFragment}`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.waitForFunction(
        (frag) => {
          const preview = document.querySelector<HTMLElement>(
            '.cso-workspace-preview',
          );
          const iframe = document.querySelector<HTMLIFrameElement>(
            '.cso-workspace-preview iframe',
          );
          const target = iframe?.contentDocument?.getElementById(frag);
          if (!preview || !iframe || !target) return false;
          const previewRect = preview.getBoundingClientRect();
          const iframeRect = iframe.getBoundingClientRect();
          const targetTopInPreview =
            iframeRect.top -
            previewRect.top +
            target.getBoundingClientRect().top;
          return preview.scrollTop > 0 && Math.abs(targetTopInPreview) < 120;
        },
        targetFragment,
        { timeout: 15_000 },
      );

      // Direct load with #cso-key-results preserves fragment and aligns cleanly
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check#cso-key-results`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await page.evaluate(() => window.location.hash)).toBe(
        '#cso-key-results',
      );
      await page.waitForFunction(
        () => {
          const iframe = document.querySelector<HTMLIFrameElement>(
            '.cso-workspace-preview iframe',
          );
          const keyResults =
            iframe?.contentDocument?.getElementById('cso-key-results') ??
            iframe?.contentDocument?.querySelector('.cso-key-results');
          return Boolean(keyResults);
        },
        undefined,
        { timeout: 15_000 },
      );

      // 11d. Visible dismissible warning banner for invalid/unrecognized/out-of-bounds URL params
      await page.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check?basis=de&bogus_key=42&section_depth=-10&steel_grade=999`,
        { waitUntil: 'domcontentloaded' },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const warningBanner = page.locator('[data-slot="url-param-warning"]');
      await warningBanner.waitFor({ state: 'visible' });
      const warningText = (await warningBanner.textContent()) ?? '';
      expect(warningText).toContain('bogus_key');
      expect(warningText).toContain('section_depth');
      expect(warningText).toContain('steel_grade');
      expect(warningText).not.toContain('basis');
      await warningBanner.getByRole('button', { name: 'Clean URL' }).click();
      await page.waitForFunction(
        () =>
          window.location.search === '?basis=de' &&
          document.querySelector('[data-slot="url-param-warning"]') === null,
      );

      // 11e. Root-only legacy non-hijack guarantees (#organization, #website, #app, #api, unknown hash)
      for (const safeHash of [
        '#organization',
        '#website',
        '#app',
        '#api',
        '#not-a-report-id',
      ]) {
        await page.goto(`${server.origin}/${safeHash}`, {
          waitUntil: 'domcontentloaded',
        });
        await toolbar.waitFor({ state: 'visible' });
        expect(
          await page.evaluate(() => ({
            pathname: window.location.pathname,
            hash: window.location.hash,
          })),
        ).toEqual({ pathname: '/', hash: safeHash });
      }

      expect(pageErrors).toEqual([]);

      // 12. Blocker 1 regression: same-reportId recompute failure (basis cen -> de returning HTTP 429
      //     and load update returning HTTP 500) must clear stale rows, hide Verified & lightest-section banner,
      //     and disable CSV/XLSX export buttons.
      const errorPage = await context.newPage();
      const errorPageUncaught: string[] = [];
      errorPage.on('pageerror', (err) => errorPageUncaught.push(err.message));

      await errorPage.goto(
        `${server.origin}/tables/en/ub/beam-check?basis=cen`,
        { waitUntil: 'domcontentloaded' },
      );
      await errorPage
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      await errorPage.getByText('Verified', { exact: true }).waitFor();
      expect(await errorPage.locator('#export-csv').isDisabled()).toBe(false);
      expect(await errorPage.locator('#export-xlsx').isDisabled()).toBe(false);
      expect(await errorPage.locator('tbody a').count()).toBeGreaterThan(0);

      // Intercept same-reportId table call on basis switch cen -> de with HTTP 429
      await errorPage.route(
        '**/api/v1/sections/en/ub/tables/beam-check*',
        async (route) => {
          await route.fulfill({
            status: 429,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Rate limit exceeded' }),
          });
        },
      );
      await errorPage
        .locator('.cso-workspace-sidebar [data-slot="region-select"]')
        .selectOption('de');
      await errorPage
        .getByRole('alert')
        .filter({ hasText: 'Rate limit exceeded' })
        .waitFor({ timeout: 15_000 });
      expect(await errorPage.locator('tbody a').count()).toBe(0);
      expect(
        await errorPage.getByText('Verified', { exact: true }).count(),
      ).toBe(0);
      expect(
        await errorPage
          .locator('[data-slot="lightest-passing-banner"]')
          .count(),
      ).toBe(0);
      expect(await errorPage.locator('#export-csv').isDisabled()).toBe(true);
      expect(await errorPage.locator('#export-xlsx').isDisabled()).toBe(true);

      // Switching back to cached cen recovers cleanly and clears the error banner
      await errorPage
        .locator('.cso-workspace-sidebar [data-slot="region-select"]')
        .selectOption('cen');
      await errorPage
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 15_000 });
      await errorPage.getByText('Verified', { exact: true }).waitFor();
      expect(await errorPage.getByRole('alert').count()).toBe(0);
      expect(await errorPage.locator('#export-csv').isDisabled()).toBe(false);
      expect(await errorPage.locator('#export-xlsx').isDisabled()).toBe(false);

      // Intercept load update on same basis & reportId with HTTP 500
      await errorPage.unroute('**/api/v1/sections/en/ub/tables/beam-check*');
      await errorPage.route(
        '**/api/v1/sections/en/ub/tables/beam-check*',
        async (route) => {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Simulated batch server failure' }),
          });
        },
      );
      await errorPage.locator('#param-applied_moment_y').fill('321');
      await errorPage.locator('#compute-table').click();
      await errorPage
        .getByRole('alert')
        .filter({ hasText: 'Simulated batch server failure' })
        .waitFor({ timeout: 15_000 });
      expect(await errorPage.locator('tbody a').count()).toBe(0);
      expect(
        await errorPage.getByText('Verified', { exact: true }).count(),
      ).toBe(0);
      expect(
        await errorPage
          .locator('[data-slot="lightest-passing-banner"]')
          .count(),
      ).toBe(0);
      expect(await errorPage.locator('#export-csv').isDisabled()).toBe(true);
      expect(await errorPage.locator('#export-xlsx').isDisabled()).toBe(true);

      expect(errorPageUncaught).toEqual([]);
      await errorPage.close();

      // 13. Sidebar redesign gates: Class 1 ?basis= NDP execution, Class 3 cached mid-sheet swap (zero blank flash),
      //     region-only clause non-destructive mismatch banner, cross-region search, Beam Sizer shortcut,
      //     and zero horizontal overflow at 375x812, 1024x768, and 1440x900 across Sheets, Tables, Geometry, & search "1993".
      const redesignPage = await context.newPage();
      const redesignErrors: string[] = [];
      redesignPage.on('pageerror', (err) => redesignErrors.push(err.message));

      const assertSidebarZeroOverflow = async (label: string) => {
        const result = await redesignPage.evaluate(() => {
          const isDesktop = window.innerWidth >= 1024;
          const container = isDesktop
            ? document.querySelector<HTMLElement>('.cso-workspace-sidebar')
            : document.querySelector<HTMLElement>('[data-slot="drawer-popup"]');
          if (!container) {
            return { missing: true, violations: [] as string[] };
          }
          const containerRect = container.getBoundingClientRect();
          const violations: string[] = [];
          if (container.scrollWidth > container.clientWidth + 1) {
            violations.push(
              `container:${container.scrollWidth}>${container.clientWidth}`,
            );
          }
          const scroller = container.querySelector<HTMLElement>(
            '[data-slot="sidebar-scroller"]',
          );
          if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) {
            violations.push(
              `scroller:${scroller.scrollWidth}>${scroller.clientWidth}`,
            );
          }
          for (const el of container.querySelectorAll<HTMLElement>(
            'a, button, select, input, [data-slot="tree-section"], [data-slot="region-picker"], [data-slot="series-sidebar-item"]',
          )) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (el.scrollWidth > el.clientWidth + 1) {
              const tag = el.tagName.toLowerCase();
              const text = (el.textContent ?? '').trim().slice(0, 28);
              violations.push(
                `${tag}-scroll[${text}]:${el.scrollWidth}>${el.clientWidth}`,
              );
            }
            if (rect.right > containerRect.right + 1) {
              const tag = el.tagName.toLowerCase();
              const text = (el.textContent ?? '').trim().slice(0, 28);
              violations.push(
                `${tag}-right[${text}]:${Math.round(rect.right)}>${Math.round(containerRect.right)}`,
              );
            }
          }
          return { missing: false, violations };
        });
        expect(result, `Overflow gate failed for ${label}`).toEqual({
          missing: false,
          violations: [],
        });
      };

      // 13a. Class 1 ?basis={region} NDP execution + explicit URL override precedence
      await redesignPage.setViewportSize({ width: 1440, height: 900 });
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/shear-web`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const redesignSidebar = redesignPage.locator('.cso-workspace-sidebar');
      const regionSelect = redesignSidebar.locator(
        '[data-slot="region-select"]',
      );
      expect(await regionSelect.inputValue()).toBe('cen');

      // Switch to UK on Class 1 CEN sheet -> URL gains ?basis=uk, Inputs shows eta = 1.0, FormulaSheet runs with eta = 1.0
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/shear-web' &&
          window.location.search === '?basis=uk',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      expect(
        Number(await redesignPage.locator('#input-eta').inputValue()),
      ).toBe(1);
      // Switch to DE -> URL becomes ?basis=de, gamma_m1 = 1.1, eta reverts to CEN 1.2
      await regionSelect.selectOption('de');
      await redesignPage.waitForFunction(
        () => window.location.search === '?basis=de',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        Number(await redesignPage.locator('#input-gamma_m1').inputValue()),
      ).toBe(1.1);
      expect(
        Number(await redesignPage.locator('#input-eta').inputValue()),
      ).toBe(1.2);

      // Explicit URL override ?basis=uk&eta=1.15 overrides UK contextual default eta = 1.0
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/shear-web?basis=uk&eta=1.15`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await regionSelect.inputValue()).toBe('uk');
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      expect(
        Number(await redesignPage.locator('#input-eta').inputValue()),
      ).toBeCloseTo(1.15, 6);

      // 13b. Class 3 mid-sheet region switch + zero blank flash + PR #320 zero-network cache hit
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=454.6&applied_moment_y=210`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/uk/hot-rolled-i/beam-check' &&
          new URLSearchParams(window.location.search).get('section_depth') ===
            '454.6' &&
          new URLSearchParams(window.location.search).get(
            'applied_moment_y',
          ) === '210' &&
          !new URLSearchParams(window.location.search).has('basis'),
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        await redesignPage.locator('[data-slot="url-param-warning"]').count(),
      ).toBe(0);

      // Switching back to CEN hits PR #320 cache (0 network requests) and NEVER flashes blank empty state
      const cachedApiHits: string[] = [];
      const trackApi = (req: { url: () => string }) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith('/api/')) cachedApiHits.push(u.pathname);
      };
      redesignPage.on('request', trackApi);
      await redesignPage.evaluate(() => {
        (
          window as unknown as { __csoBlankFlashed?: boolean }
        ).__csoBlankFlashed = false;
        const preview = document.querySelector('.cso-workspace-preview');
        if (!preview) return;
        const obs = new MutationObserver(() => {
          if (preview.querySelector('.cso-workspace-empty')) {
            (
              window as unknown as { __csoBlankFlashed?: boolean }
            ).__csoBlankFlashed = true;
          }
        });
        obs.observe(preview, { childList: true, subtree: true });
        (
          window as unknown as { __csoBlankObs?: MutationObserver }
        ).__csoBlankObs = obs;
      });

      await regionSelect.selectOption('cen');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 10_000 });
      await redesignPage.waitForTimeout(200);
      redesignPage.off('request', trackApi);
      const blankFlashed = await redesignPage.evaluate(() => {
        const w = window as unknown as {
          __csoBlankFlashed?: boolean;
          __csoBlankObs?: MutationObserver;
        };
        w.__csoBlankObs?.disconnect();
        return Boolean(w.__csoBlankFlashed);
      });
      expect(cachedApiHits).toEqual([]);
      expect(blankFlashed).toBe(false);

      // 13c. Region-only clause URL overrides localStorage, stays open with non-destructive mismatch banner
      await redesignPage.evaluate(() => {
        window.localStorage.setItem('cso-library-design-basis', 'de');
      });
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/uk/clauses/national-annex`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await regionSelect.inputValue()).toBe('uk');
      expect(
        await redesignPage
          .locator('[data-slot="region-mismatch-banner"]')
          .count(),
      ).toBe(0);
      await regionSelect.selectOption('de');
      expect(await redesignPage.evaluate(() => window.location.pathname)).toBe(
        '/standards/en1993/gen1/uk/clauses/national-annex',
      );
      const mismatchBanner = redesignPage.locator(
        '[data-slot="region-mismatch-banner"]',
      );
      await mismatchBanner.waitFor({ state: 'visible' });
      await mismatchBanner
        .getByRole('button', { name: 'Switch region to UK' })
        .click();
      expect(await regionSelect.inputValue()).toBe('uk');
      expect(await mismatchBanner.count()).toBe(0);

      // 13d. Cross-region discovery in unified search + Beam Sizer shortcut + Region hidden on 2D Geom
      await regionSelect.selectOption('cen');
      await redesignPage.goto(`${server.origin}/`, {
        waitUntil: 'domcontentloaded',
      });
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const redesignSearch = redesignSidebar.getByRole('searchbox', {
        name: 'Filter calculations',
      });
      await redesignSearch.fill('NA.2.17');
      expect((await redesignSidebar.textContent()) ?? '').toContain(
        'Other Regions (switches region)',
      );
      await redesignSidebar
        .locator('a[href="/standards/en1993/gen1/uk/clauses/ltb-curves"]')
        .first()
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/uk/clauses/ltb-curves',
      );
      expect(await regionSelect.inputValue()).toBe('uk');
      await redesignSearch.fill('');

      // Beam Sizer shortcut in Tables sidebar switches an unsupported shape (equal-angle) to UB beam-check under UK
      await redesignSidebar
        .getByRole('link', { name: /Series Tables \(EN 1993\)/ })
        .click();
      await redesignPage.waitForFunction(() =>
        window.location.pathname.startsWith('/tables/'),
      );
      await redesignSidebar
        .locator('[data-series-id="equal-angle"]')
        .waitFor({ state: 'visible' });
      await redesignSidebar.locator('[data-series-id="equal-angle"]').click();
      await redesignPage.waitForFunction(
        () => window.location.pathname === '/tables/en/equal-angle/properties',
      );
      await redesignSidebar
        .locator('[data-slot="beam-sizer-shortcut"]')
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname === '/tables/en/ub/beam-check' &&
          new URLSearchParams(window.location.search).get('basis') === 'uk',
      );

      // Switching to 2D Geom from Tables AFTER changing Region must stay on 2D Geom (never snapping back to EC3 Sheets!)
      await regionSelect.selectOption('cen');
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignSidebar
        .getByRole('link', { name: /Series Tables \(EN 1993\)/ })
        .click();
      await redesignPage.waitForFunction(() =>
        window.location.pathname.startsWith('/tables/'),
      );
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () => new URLSearchParams(window.location.search).get('basis') === 'uk',
      );
      const geomRailBtn = redesignSidebar.getByRole('button', {
        name: /Geometry \(Shared 2D\)/,
      });
      await geomRailBtn.click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/uk/hot-rolled-i/beam-check',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await geomRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(
        await redesignSidebar.locator('[data-slot="region-select"]').count(),
      ).toBe(0);

      // 13d2. Sticky section regressions: partial default revert drops stale dimension & label,
      //       full revert clears chip, and cross-region search hop clears stale sticky section.
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=460&section_width=191.3`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const redesignStickyChip = redesignPage.locator(
        '[data-slot="sticky-section-chip"]',
      );
      await redesignStickyChip.waitFor({ state: 'visible' });
      // Revert section_depth back to beam-check default 450.0 while keeping section_width=191.3
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      await redesignPage.locator('#input-section_depth').fill('450.0');
      await redesignPage.getByRole('button', { name: 'Calculate' }).click();
      await redesignPage.waitForFunction(
        () =>
          !new URLSearchParams(window.location.search).has('section_depth') &&
          new URLSearchParams(window.location.search).get('section_width') ===
            '191.3',
      );
      // Hopping to sibling properties must NOT resurrect stale section_depth=460
      await redesignSidebar
        .locator(
          'a[href^="/standards/en1993/gen1/cen/hot-rolled-i/properties"]',
        )
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          !new URLSearchParams(window.location.search).has('section_depth') &&
          new URLSearchParams(window.location.search).get('section_width') ===
            '191.3',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });

      // Reverting remaining section_width back to properties default 314.0 clears sticky chip completely
      if ((await redesignPage.locator('#input-section_width').count()) === 0) {
        await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      }
      await redesignPage.locator('#input-section_width').fill('314.0');
      await redesignPage.getByRole('button', { name: 'Calculate' }).click();
      await redesignPage.waitForFunction(() => window.location.search === '');
      expect(await redesignStickyChip.count()).toBe(0);

      // Cross-region search hop on same profile clears stale sticky section
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=460`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignStickyChip.waitFor({ state: 'visible' });
      await redesignSearch.fill('uk-en1993-hot-rolled-i-beam-check');
      await redesignSidebar
        .locator('a[href="/standards/en1993/gen1/uk/hot-rolled-i/beam-check"]')
        .first()
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/uk/hot-rolled-i/beam-check' &&
          window.location.search === '',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await redesignStickyChip.count()).toBe(0);
      await redesignSearch.fill('');

      // 13d3. Sticky catalog geometry preservation when dims match sheet defaults (IPE 450 on beam-check,
      //       300x90x41 PFC on bending-ltb) + unchecked Auto-calculate preset behavior.
      // Repro A: Drill down IPE 450 (h=450, b=190 match beam-check defaults) -> edit load + switch Region ->
      //          hop to Section properties must carry full 450x190x9.4x14.6x21.0 (NOT default 1056x314!).
      await redesignPage.goto(
        `${server.origin}/tables/en/ipe/beam-check?basis=cen`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      await redesignPage
        .locator('tbody')
        .getByRole('link', { name: /IPE 450\b/ })
        .first()
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignStickyChip.waitFor({ state: 'visible' });
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        'IPE 450',
      );
      // Edit applied_moment_y and Calculate -> IPE 450 chip + default-matching dims MUST stay intact
      if (
        (await redesignPage.locator('#input-applied_moment_y').count()) === 0
      ) {
        await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      }
      await redesignPage.locator('#input-applied_moment_y').fill('250');
      await redesignPage.getByRole('button', { name: 'Calculate' }).click();
      await redesignPage.waitForFunction(
        () =>
          new URLSearchParams(window.location.search).get(
            'applied_moment_y',
          ) === '250',
      );
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        'IPE 450',
      );
      // Switch Region CEN -> UK -> IPE 450 chip MUST stay intact
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/uk/hot-rolled-i/beam-check',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        'IPE 450',
      );
      // Hop to sibling Section properties -> URL MUST carry section_depth=450 & section_width=190
      await redesignSidebar
        .locator(
          'a[href^="/standards/en1993/gen1/cen/hot-rolled-i/properties"]',
        )
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          Number(
            new URLSearchParams(window.location.search).get('section_depth'),
          ) === 450 &&
          Number(
            new URLSearchParams(window.location.search).get('section_width'),
          ) === 190,
      );
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        'IPE 450',
      );

      // Repro C: Fully default-matching 300x90x41 PFC on bending-ltb survives CEN -> UK Region switch
      //          and carries full geometry + S355 to sibling Compression capacity.
      await redesignPage.goto(
        `${server.origin}/tables/en/pfc/bending-ltb?basis=cen`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .locator('tbody')
        .getByRole('link', { name: /300x90x41 PFC\b/ })
        .first()
        .waitFor({ timeout: 30_000 });
      await redesignPage
        .locator('tbody')
        .getByRole('link', { name: /300x90x41 PFC\b/ })
        .first()
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/cen/pfc/bending-ltb',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignStickyChip.waitFor({ state: 'visible' });
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        '300x90x41 PFC',
      );
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
          '/standards/en1993/gen1/uk/pfc/bending-ltb',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        '300x90x41 PFC',
      );
      await redesignSidebar
        .locator('a[href^="/standards/en1993/gen1/cen/pfc/compression"]')
        .first()
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/pfc/compression' &&
          Number(
            new URLSearchParams(window.location.search).get('section_depth'),
          ) === 300 &&
          new URLSearchParams(window.location.search).get('steel_grade') ===
            '355',
      );
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        '300x90x41 PFC',
      );

      // Blocker 2 regression: unchecked Auto-calculate preset must NOT falsely activate on Region switch,
      // and default-matching unchecked preset (168.3x6.3 CHS on chs/properties) activates on explicit Calculate.
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/shear-web`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      const shearPicker = redesignPage.locator(
        '[data-slot="section-preset-picker"]',
      );
      await shearPicker.waitFor();
      await shearPicker.getByLabel('Auto-calculate').uncheck();
      await shearPicker
        .getByLabel('Search standard section presets')
        .fill('457x191x82 UB');
      await shearPicker.getByRole('option', { name: /457x191x82 UB/ }).click();
      expect(await redesignStickyChip.count()).toBe(0);
      await regionSelect.selectOption('uk');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/shear-web' &&
          window.location.search === '?basis=uk',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await redesignStickyChip.count()).toBe(0);

      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/chs/properties`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      const chsPresetPicker = redesignPage.locator(
        '[data-slot="section-preset-picker"]',
      );
      await chsPresetPicker.waitFor();
      await chsPresetPicker.getByLabel('Auto-calculate').uncheck();
      await chsPresetPicker
        .getByLabel('Search standard section presets')
        .fill('168.3x6.3');
      await chsPresetPicker
        .getByRole('option', { name: /168\.3x6\.3/ })
        .first()
        .click();
      expect(await redesignStickyChip.count()).toBe(0);
      await redesignPage.getByRole('button', { name: 'Calculate' }).click();
      await redesignStickyChip.waitFor({ state: 'visible' });
      expect((await redesignStickyChip.textContent()) ?? '').toContain(
        '168.3x6.3 CHS',
      );

      // 13e. Zero horizontal overflow gate at 1440x900, 1024x768, and 375x812 across Sheets, Tables, Geometry, & search "1993"
      const checkOverflowAcrossViews = async (
        width: number,
        height: number,
        mobile: boolean,
      ) => {
        await redesignPage.setViewportSize({ width, height });
        await redesignPage.goto(`${server.origin}/`, {
          waitUntil: 'domcontentloaded',
        });
        await redesignPage
          .getByRole('status')
          .filter({ hasText: 'Report ready' })
          .waitFor({ timeout: 30_000 });

        const scope = mobile
          ? redesignPage.locator('[data-slot="drawer-popup"]')
          : redesignPage.locator('.cso-workspace-sidebar');

        if (mobile) {
          await redesignPage
            .getByRole('button', { name: 'Open calculations menu' })
            .click();
          await scope.waitFor({ state: 'visible' });
          // Verify desktop + mobile Region <select> elements have unique DOM IDs (no duplicate id collision)
          const regionIds = await redesignPage.evaluate(() =>
            Array.from(
              document.querySelectorAll<HTMLSelectElement>(
                '[data-slot="region-select"]',
              ),
            ).map((el) => el.id),
          );
          expect(regionIds.length).toBe(2);
          expect(new Set(regionIds).size).toBe(2);
        } else {
          await scope.waitFor({ state: 'visible' });
          const box = await scope.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(295);
          expect(box?.width).toBeLessThanOrEqual(297);
        }

        // Expand Hot-rolled I & H (verifying stage micro-labels, trailing dividers, and UK overlay badge fit),
        // plus Channel (PFC) and Clauses & Data -> EN 1993-1-5 · Plates & Webs
        await scope
          .getByRole('button', { name: /Hot-rolled I & H/ })
          .click();
        const subGroupLabels = await scope
          .locator('[data-slot="nav-subgroup-label"]:visible')
          .allTextContents();
        expect(subGroupLabels.map((s) => s.trim())).toEqual([
          'Section',
          'Resistances',
          'Design Checks',
        ]);
        expect(
          await scope
            .locator('[data-slot="nav-item-separator"]:visible')
            .count(),
        ).toBe(2);
        await scope.getByRole('button', { name: /Channel \(PFC\)/ }).click();
        await scope.getByRole('button', { name: /Clauses & Data/ }).click();
        await scope
          .getByRole('button', { name: /EN 1993-1-5 · Plates & Webs/ })
          .click();
        await assertSidebarZeroOverflow(`${width}x${height}:sheets-longest`);

        // Switch Region to UK and DE (both All and regional-diffs filter) so all badges & filter pills are overflow-tested
        const regionPicker = scope.locator('[data-slot="region-select"]');
        await regionPicker.selectOption('uk');
        await assertSidebarZeroOverflow(`${width}x${height}:sheets-uk-all`);
        await scope
          .locator('[data-slot="region-scope-filter"] [data-filter="regional"]')
          .click();
        await assertSidebarZeroOverflow(`${width}x${height}:sheets-uk-diffs`);
        await regionPicker.selectOption('de');
        await assertSidebarZeroOverflow(`${width}x${height}:sheets-de-diffs`);
        await scope
          .locator('[data-slot="region-scope-filter"] [data-filter="all"]')
          .click();
        await assertSidebarZeroOverflow(`${width}x${height}:sheets-de-all`);
        await regionPicker.selectOption('cen');

        // Search "1993"
        const searchBox = scope.getByRole('searchbox', {
          name: 'Filter calculations',
        });
        await searchBox.fill('1993');
        await assertSidebarZeroOverflow(`${width}x${height}:search-1993`);
        await searchBox.fill('');

        // Geometry -> expand Geometry Helpers
        await scope
          .getByRole('button', { name: /Geometry \(Shared 2D\)/ })
          .click();
        await scope.getByRole('button', { name: /Geometry Helpers/ }).click();
        await assertSidebarZeroOverflow(`${width}x${height}:geometry-helpers`);

        // Tables view
        await scope
          .getByRole('link', { name: /Series Tables \(EN 1993\)/ })
          .click();
        await redesignPage.waitForFunction(() =>
          window.location.pathname.startsWith('/tables/'),
        );
        if (mobile && (await scope.count()) === 0) {
          await redesignPage
            .getByRole('button', { name: 'Open calculations menu' })
            .click();
          await scope.waitFor({ state: 'visible' });
        }
        await scope
          .locator('[data-slot="series-sidebar-item"]')
          .first()
          .waitFor({ state: 'visible', timeout: 30_000 });
        await assertSidebarZeroOverflow(`${width}x${height}:tables`);
      };

      await checkOverflowAcrossViews(1440, 900, false);
      await checkOverflowAcrossViews(1024, 768, false);
      await checkOverflowAcrossViews(375, 812, true);

      // 13f. Verify compact top-bar shortTitle + iframe full title + SPA document.title + shape-accurate CHS tabs
      await redesignPage.setViewportSize({ width: 1440, height: 900 });
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/beam-check`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await redesignPage.title()).toBe(
        'EN 1993: Hot-rolled I-section ULS beam design check — CSO Calculation Library',
      );
      const topBarTitleEl = redesignPage.locator(
        'header span[title="EN 1993: Hot-rolled I-section ULS beam design check"]',
      );
      await topBarTitleEl.waitFor({ state: 'visible' });
      expect((await topBarTitleEl.textContent())?.trim()).toBe(
        'ULS beam check',
      );
      expect(
        await redesignPage.locator('iframe').first().getAttribute('title'),
      ).toBe('EN 1993: Hot-rolled I-section ULS beam design check');

      await redesignPage.goto(
        `${server.origin}/tables/en/chs-hf/bending-ltb?basis=cen`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .locator('[data-slot="series-tables-workspace"]')
        .waitFor({ state: 'visible' });
      await redesignPage.waitForFunction(() =>
        document.title.includes('Bending Resistance'),
      );
      expect(
        await redesignPage
          .getByRole('tab', { name: 'Bending', exact: true })
          .isVisible(),
      ).toBe(true);
      expect(
        await redesignPage
          .getByRole('tab', { name: 'Shear', exact: true })
          .isVisible(),
      ).toBe(true);
      expect(
        await redesignPage.getByRole('tab', { name: /Bending & LTB/ }).count(),
      ).toBe(0);

      expect(redesignErrors).toEqual([]);
      await redesignPage.close();
    } finally {
      // Shared browser and dev server are closed in afterAll.
    }
  });

  test('surfaces DE/UK active-basis chips, filters sidebar sheets and series tables by region, and prioritizes region presets (issue #351)', {
    timeout: 120_000,
  }, async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const redesignPage = await context.newPage();
    const redesignErrors: string[] = [];
    redesignPage.on('pageerror', (err) => redesignErrors.push(err.message));
    redesignPage.on('console', (msg) => {
      if (msg.type() === 'error') redesignErrors.push(msg.text());
    });

    try {
      const redesignSidebar = redesignPage.locator('.cso-workspace-sidebar');
      const regionSelect = redesignSidebar.locator(
        '[data-slot="region-select"]',
      );

      // 1. DE · DIN EN 1993 NA active-basis chip, sidebar badges, and DE diffs filter
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/compression`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      const activeBasisChip = redesignPage.locator(
        '[data-slot="active-basis-chip"]',
      );
      await activeBasisChip.waitFor({ state: 'visible' });
      expect((await activeBasisChip.textContent())?.trim()).toBe('CEN');
      expect(
        await redesignSidebar.locator('[data-slot="region-scope-filter"]').count(),
      ).toBe(0);

      // Switch CEN -> DE on compression: chip surfaces DE (DIN NA) · γ_M1 = 1.1, sidebar shows DE badges & filter toggle
      await regionSelect.selectOption('de');
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/compression' &&
          window.location.search === '?basis=de',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await activeBasisChip.getAttribute('data-basis-mode')).toBe(
        'scalar-ndp',
      );
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'DE (DIN NA) · γ_M1 = 1.1',
      );
      const regionSummary = redesignSidebar.locator(
        '[data-slot="region-basis-summary"]',
      );
      await regionSummary.waitFor({ state: 'visible' });
      expect((await regionSummary.textContent())?.trim()).toContain(
        'γ_M1 = 1.1',
      );

      // Click DE diffs (43) filter: Hot-rolled I & H hides unaffected Gross properties, Connections hides, Clauses auto-opens with DE National Annex
      const sheetsFilterBar = redesignSidebar.locator(
        '[data-slot="region-scope-filter"]',
      );
      await sheetsFilterBar.locator('[data-filter="regional"]').click();
      expect(
        await redesignSidebar
          .locator('a[href^="/standards/en1993/gen1/cen/hot-rolled-i/properties"]')
          .count(),
      ).toBe(0);
      expect(
        await redesignSidebar
          .getByRole('button', { name: /Connections · 1-8/ })
          .count(),
      ).toBe(0);
      await redesignSidebar
        .getByRole('button', { name: /DE National Annex/ })
        .waitFor({ state: 'visible' });

      // Restore All (135) and open unaffected Gross properties: URL stays clean (no ?basis=de), Region stays DE, chip says DE · CEN identical
      await sheetsFilterBar.locator('[data-filter="all"]').click();
      await redesignSidebar
        .locator('a[href="/standards/en1993/gen1/cen/hot-rolled-i/properties"]')
        .click();
      await redesignPage.waitForFunction(
        () =>
          window.location.pathname ===
            '/standards/en1993/gen1/cen/hot-rolled-i/properties' &&
          window.location.search === '',
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await regionSelect.inputValue()).toBe('de');
      expect(await activeBasisChip.getAttribute('data-basis-mode')).toBe(
        'cen-identical',
      );
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'DE · CEN identical',
      );

      // Reloading unaffected properties preserves DE from localStorage
      await redesignPage.reload({ waitUntil: 'domcontentloaded' });
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await regionSelect.inputValue()).toBe('de');
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'DE · CEN identical',
      );

      // 2. UK Class 1 scalar NDP chip (default η = 1.0 and custom override η = 1.15) + unaffected bolt connection
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/shear-web?basis=uk`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'UK NA · η = 1.0',
      );
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/cen/hot-rolled-i/shear-web?basis=uk&eta=1.15`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'UK NA · η = 1.15 (custom)',
      );

      // 3. UK Class 3 overlay chip + Preset Picker UK ordering & quick-filter + Open tables -> UB (not IPE!)
      await redesignPage.goto(
        `${server.origin}/standards/en1993/gen1/uk/hot-rolled-i/beam-check`,
        { waitUntil: 'domcontentloaded' },
      );
      await redesignPage
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(await activeBasisChip.getAttribute('data-basis-mode')).toBe(
        'dedicated',
      );
      expect((await activeBasisChip.textContent())?.trim()).toBe(
        'UK NA · BS EN 1993',
      );
      await redesignPage.getByRole('button', { name: 'Inputs' }).click();
      const ukPresetPicker = redesignPage.locator(
        '[data-slot="section-preset-picker"]',
      );
      await ukPresetPicker.waitFor({ state: 'visible' });
      expect(
        await ukPresetPicker
          .getByRole('link', { name: /Open tables/i })
          .getAttribute('href'),
      ).toBe('/tables/en/ub/beam-check?basis=uk');
      const firstUkPresetText =
        (await ukPresetPicker.getByRole('option').first().textContent()) ?? '';
      expect(firstUkPresetText).toContain('UB');
      const ukPresetRegionBtn = ukPresetPicker.locator(
        '[data-slot="preset-region-filter"]',
      );
      await ukPresetRegionBtn.waitFor({ state: 'visible' });
      expect((await ukPresetRegionBtn.textContent()) ?? '').toContain('UK');
      await ukPresetRegionBtn.click();
      await ukPresetPicker
        .getByLabel('Search standard section presets')
        .fill('IPE 300');
      expect(await ukPresetPicker.getByRole('option').count()).toBe(0);

      // 4. Series Tables regional group ordering and UK (15) / EU-DIN (14) filtering
      await redesignSidebar
        .getByRole('link', { name: /Series Tables \(EN 1993\)/ })
        .click();
      await redesignPage.waitForFunction(() =>
        window.location.pathname.startsWith('/tables/'),
      );
      await redesignSidebar
        .locator('[data-slot="series-sidebar-item"]')
        .first()
        .waitFor({ state: 'visible', timeout: 30_000 });

      // Under UK: UK Open Sections is first group and UK series (15) hides IPE/HEA/HEB/HEM/UPE
      expect(
        await redesignSidebar
          .locator('[data-slot="series-tables-sidebar"] section')
          .first()
          .getAttribute('aria-label'),
      ).toBe('UK Open Sections');
      expect(
        await redesignSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(20);
      await redesignSidebar
        .locator('[data-slot="region-scope-filter"] [data-filter="regional"]')
        .click();
      expect(
        await redesignSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(15);
      expect(
        await redesignSidebar.locator('[data-series-id="ipe"]').count(),
      ).toBe(0);
      expect(
        await redesignSidebar.locator('[data-series-id="ub"]').count(),
      ).toBe(1);

      // Under DE: European I & H is first group, UK Open Sections moves to last, and EU / DIN (14) hides UB/UC/UBP/PFC/Tees
      await regionSelect.selectOption('de');
      await redesignPage.waitForFunction(
        () => new URLSearchParams(window.location.search).get('basis') === 'de',
      );
      expect(
        await redesignSidebar
          .locator('[data-slot="series-tables-sidebar"] section')
          .first()
          .getAttribute('aria-label'),
      ).toBe('European I & H');
      expect(
        await redesignSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(14);
      expect(
        await redesignSidebar.locator('[data-series-id="ub"]').count(),
      ).toBe(0);
      expect(
        await redesignSidebar.locator('[data-series-id="ipe"]').count(),
      ).toBe(1);

      // Switching back to All (20) shows UK Open Sections at the bottom under DE
      await redesignSidebar
        .locator('[data-slot="region-scope-filter"] [data-filter="all"]')
        .click();
      expect(
        await redesignSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(20);
      expect(
        await redesignSidebar
          .locator('[data-slot="series-tables-sidebar"] section')
          .last()
          .getAttribute('aria-label'),
      ).toBe('UK Open Sections');

      expect(redesignErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
