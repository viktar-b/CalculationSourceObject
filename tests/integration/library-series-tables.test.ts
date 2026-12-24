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
import {
  readInputOverridesFromUrl,
  readReportIdFromHash,
} from '@cs-object/react/workspace';
import { chromium } from 'playwright';
import { describe, expect, test } from 'vitest';
import * as site from '../../library/api/site.ts';
import {
  getSectionEntry,
  getSeriesSections,
  listSectionSeries,
  SECTION_SERIES_IDS,
} from '../../library/catalog/index.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';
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
import {
  buildBatchCacheKey,
  buildDrilldownHref,
  buildSeriesTableRows,
  chunkItems,
  evaluateSizingRow,
  executeChunkedBatch,
  filterAndSortTableRows,
  MAX_HOSTED_BATCH_ROWS,
  prepareBatchInputRows,
  type SeriesTableRow,
  selectLightestPassingSection,
} from '../../library/src/tables/batch-engine.ts';
import {
  buildCsvExport,
  buildExportFilename,
  buildXlsxExport,
} from '../../library/src/tables/export.ts';
import {
  getReportIdForProfileMode,
  getSupportedModesForProfile,
  resolveBatchOutputKeys,
  resolveTableColumns,
  type TableColumnSpec,
} from '../../library/src/tables/table-config.ts';
import { handleDevSectionsRequest } from '../../library/vite.config.ts';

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
  test('library/src and packages/cso-react/src contain zero disallowed branding terms and zero domain leakage', () => {
    const librarySrcFiles = collectSourceFiles(join(libraryDir, 'src'));
    expect(librarySrcFiles.length).toBeGreaterThanOrEqual(7);
    for (const filePath of librarySrcFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const regex of DISALLOWED_PATTERNS) {
        expect(regex.test(content), `${filePath} matched ${regex}`).toBe(false);
      }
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
    }
  });
});

describe('2. Section preset projection, compatibility, and filtering', () => {
  const seriesSummaries =
    listSectionSeries() as unknown as readonly SectionSeriesSummaryDto[];

  test('finds compatible series for steel reports, bolt reports, and none for pure material reports', () => {
    const iSeries = findCompatibleSeries(
      seriesSummaries,
      'en1993-hot-formed-i-beam-check',
    );
    expect(iSeries.map((s) => s.id)).toEqual([
      'ub',
      'uc',
      'ubp',
      'ipe',
      'hea',
      'heb',
    ]);

    const chsSeries = findCompatibleSeries(seriesSummaries, 'en1993-chs');
    expect(chsSeries.map((s) => s.id)).toEqual(['chs_hf', 'chs_cf']);

    const boltSeries = findCompatibleSeries(
      seriesSummaries,
      'en1993-bolt-nonpreloaded',
    );
    expect(boltSeries.map((s) => s.id)).toEqual(['iso_bolts']);

    expect(
      findCompatibleSeries(seriesSummaries, 'en1993-elastic-constants'),
    ).toEqual([]);
  });

  test('projects preset inputs accurately for CHS, bolts, and declared input schemas', () => {
    const chsEntry = getSeriesSections(
      'chs_hf',
    )[0] as unknown as SectionCatalogEntryDto;
    expect(projectPresetInputsForCalculation(chsEntry, 'en1993-chs')).toEqual({
      outside_diameter: chsEntry.inputs.outside_diameter,
      wall_thickness: chsEntry.inputs.wall_thickness,
    });
    expect(
      projectPresetInputsForCalculation(chsEntry, 'en1993-chs-beam-check'),
    ).toEqual(chsEntry.inputs);

    const m36 = getSeriesSections('iso_bolts').find(
      (b) => b.id === 'm36',
    ) as unknown as SectionCatalogEntryDto;
    expect(
      projectPresetInputsForCalculation(m36, 'en1993-bolt-preloaded'),
    ).toEqual({
      tensile_stress_area: 817,
    });

    const m36NonPreloaded = projectPresetInputsForCalculation(
      m36,
      'en1993-bolt-nonpreloaded',
      undefined,
      {
        end_distance: '35.0',
        edge_distance: '100.0',
        spacing_parallel: '70.0',
        spacing_perpendicular: '120.0',
      },
    );
    expect(m36NonPreloaded.bolt_diameter).toBe(36);
    expect(m36NonPreloaded.hole_diameter).toBe(39);
    expect(m36NonPreloaded.end_distance).toBe(Math.ceil(1.5 * 39));
    expect(m36NonPreloaded.edge_distance).toBeUndefined();
    expect(m36NonPreloaded.spacing_parallel).toBe(Math.ceil(2.5 * 39));
    expect(m36NonPreloaded.spacing_perpendicular).toBeUndefined();

    const ub = getSeriesSections('ub').find(
      (s) => s.id === '457x191x82',
    ) as unknown as SectionCatalogEntryDto;
    expect(
      projectPresetInputsForCalculation(
        ub,
        'en1993-hot-formed-i-beam-check',
        new Set(['section_depth', 'section_width']),
      ),
    ).toEqual({ section_depth: 460, section_width: 191.3 });
    expect(formatSectionDimensionsSummary(ub)).toContain('460×191.3');
    expect(
      formatSectionDimensionsSummary({
        profile: 'bolts',
        inputs: { tensile_stress_area: 245 },
      }),
    ).toBe('As 245 mm²');

    const chsHf = getSectionEntry('chs_hf', '48.3x5');
    const chsCf = getSectionEntry('chs_cf', '48.3x5');
    expect(chsHf?.designation).toBe('48.3x5 CHS');
    expect(chsHf?.designation).toBe(chsCf?.designation);
    expect(presetEntryKey(chsHf as unknown as SectionCatalogEntryDto)).not.toBe(
      presetEntryKey(chsCf as unknown as SectionCatalogEntryDto),
    );
    expect(MAX_VISIBLE_PRESETS).toBe(120);
  });

  test('filters designations across multi-token queries', () => {
    const combined = [
      ...getSeriesSections('ub'),
      ...getSeriesSections('ipe'),
    ] as unknown as readonly SectionCatalogEntryDto[];
    const matchUb = filterCatalogEntries(combined, '457x191 82');
    expect(matchUb.map((s) => s.id)).toEqual(['457x191x82']);

    const matchIpe = filterCatalogEntries(combined, 'ipe 300');
    expect(matchIpe.map((s) => s.id)).toEqual(['ipe-300']);
  });
});

describe('3. Series table config, batch chunking, sizer, sorting, and drilldown', () => {
  test('every catalog series mode maps to a valid compatible report in reports.json', () => {
    const reports = JSON.parse(
      readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
    ) as readonly { readonly id: string }[];
    const knownIds = new Set(reports.map((r) => r.id));

    for (const summary of listSectionSeries()) {
      expect(SECTION_SERIES_IDS).toContain(summary.id);
      const modes = getSupportedModesForProfile(summary.profile);
      expect(modes.length).toBeGreaterThanOrEqual(2);
      for (const mode of modes) {
        const reportId = getReportIdForProfileMode(summary.profile, mode.id);
        expect(reportId).toBeDefined();
        expect(knownIds.has(reportId as string)).toBe(true);
        expect(summary.compatibleReportIds).toContain(reportId);
      }
    }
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

    expect(buildBatchCacheKey('ub', 'r1', { b: 2, a: 1 }, ['y', 'x'])).toBe(
      buildBatchCacheKey('ub', 'r1', { a: 1, b: 2 }, ['x', 'y']),
    );
  });

  test('selects the lightest passing section, filters, sorts, and builds drilldown URLs', () => {
    const sampleEntry = (
      id: string,
      designation: string,
      depth: number,
    ): SectionCatalogEntryDto => ({
      id,
      designation,
      series: 'ub',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365 / BS 4-1',
      inputs: {
        section_depth: depth,
        section_width: 150,
        web_thickness: 8,
        flange_thickness: 12,
        root_radius: 10,
      },
      compatibleReportIds: ['en1993-hot-formed-i-beam-check'],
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
      { steel_grade: 355, applied_moment_y: 250, ignored_param: 99 },
      new Set([
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
        'steel_grade',
        'applied_moment_y',
      ]),
    );
    expect(href.startsWith('/#en1993-hot-formed-i-beam-check?')).toBe(true);
    const hash = href.slice(1);
    expect(readReportIdFromHash(hash)).toBe('en1993-hot-formed-i-beam-check');
    expect(readInputOverridesFromUrl('', hash)).toEqual({
      section_depth: 306.6,
      section_width: 150,
      web_thickness: 8,
      flange_thickness: 12,
      root_radius: 10,
      steel_grade: 355,
      applied_moment_y: 250,
    });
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
        id: '457x191x82',
        designation: '457x191x82 UB',
        series: 'ub',
        profile: 'hot_rolled_i',
        standard: 'BS EN 10365 / BS 4-1',
        inputs: { section_depth: 460 },
        compatibleReportIds: ['en1993-hot-formed-i-beam-check'],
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
        id: 'formula-injection-test',
        designation: '=HYPERLINK("bad"), test',
        series: 'ub',
        profile: 'hot_rolled_i',
        standard: 'BS EN 10365 / BS 4-1',
        inputs: { section_depth: 200 },
        compatibleReportIds: ['en1993-hot-formed-i-beam-check'],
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
        id: 'slender-web-not-applicable',
        designation: '  =SUM(1,2)\nnext',
        series: 'ub',
        profile: 'hot_rolled_i',
        standard: 'BS EN 10365 / BS 4-1',
        inputs: { section_depth: 914 },
        compatibleReportIds: ['en1993-hot-formed-i-beam-check'],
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
      standard: 'BS EN 10365 / BS 4-1',
      modeLabel: 'Beam Sizing (ULS)',
      modeId: 'beam_check' as const,
      reportId: 'en1993-hot-formed-i-beam-check',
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

  test('exports RFC-4180 CSV with UTF-8 BOM, parameter metadata, units row, N/A applicability status, and hardened injection safety', () => {
    expect(buildExportFilename('ub', 'beam_check', 'csv')).toBe(
      'cso-ub-beam_check.csv',
    );
    const csv = buildCsvExport(payload);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toContain('Universal Beams (UB)');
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

  test('exports valid OOXML .xlsx archive with unprefixed inlineStr, xml:space="preserve", and omitted Mass column for bolts', () => {
    const bytes = buildXlsxExport(payload);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const boltRows: readonly SeriesTableRow[] = [
      {
        index: 0,
        entry: {
          id: 'm20',
          designation: 'M20',
          series: 'iso_bolts',
          profile: 'bolts',
          standard: 'ISO 4014',
          inputs: {
            bolt_diameter: 20,
            tensile_stress_area: 245,
            hole_diameter: 22,
            mean_head_diameter: 31.5,
          },
          compatibleReportIds: ['en1993-bolt-nonpreloaded'],
        },
        designation: 'M20',
        depthMm: 20,
        outputs: {
          shear_utilization: 0,
          tension_utilization: 1.13,
          bearing_utilization: 0,
          punching_shear_utilization: 0.72,
          combined_shear_tension_ratio: 0.81,
        },
      },
    ];
    const boltColumns: readonly TableColumnSpec[] = [
      {
        key: 'tension_utilization',
        label: 'η_t',
        unit: '-',
        decimals: 2,
        kind: 'utilization',
      },
      {
        key: 'combined_shear_tension_ratio',
        label: 'η_V+T',
        unit: '-',
        decimals: 2,
        kind: 'utilization',
      },
    ];
    const boltPayload = {
      metadata: {
        seriesName: 'ISO Metric Structural Bolts (M12–M36)',
        seriesId: 'iso_bolts',
        standard: 'ISO 4014 / ISO 4017 / ISO 898-1 / EN 1090-2',
        modeLabel: 'Non-Preloaded Bolt Resistance',
        modeId: 'bolt_nonpreloaded' as const,
        reportId: 'en1993-bolt-nonpreloaded',
        parameters: [{ label: 'F_t,Ed', value: '160 kN' }],
        includeStatus: true,
      },
      columns: boltColumns,
      rows: boltRows,
    };
    const boltCsv = buildCsvExport(boltPayload);
    const boltLines = boltCsv.slice(1).trim().split('\r\n');
    expect(boltLines[3]).toBe('Designation,d_b,η_t,η_V+T,Status');
    expect(boltLines[4]).toBe('-,mm,-,-,-');
    expect(boltLines[5]).toBe('M20,20,1.13,0.81,FAIL');

    const boltXlsxBytes = buildXlsxExport(boltPayload);

    const tmp = mkdtempSync(join(tmpdir(), 'cso-xlsx-test-'));
    try {
      const xlsxPath = join(tmp, 'test.xlsx');
      const boltXlsxPath = join(tmp, 'bolts.xlsx');
      writeFileSync(xlsxPath, bytes);
      writeFileSync(boltXlsxPath, boltXlsxBytes);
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
            'with zipfile.ZipFile(sys.argv[2], "r") as zf:',
            '    assert zf.testzip() is None',
            '    bolt_sheet = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")',
            '    assert "Mass" not in bolt_sheet and "kg/m" not in bolt_sheet',
            '    assert "d_b" in bolt_sheet and "FAIL" in bolt_sheet',
            '    print("OK", len(names))',
          ].join('\n'),
          xlsxPath,
          boltXlsxPath,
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

describe('4b. Engineering safety regressions (live Python batch) & Vite dev sections parity', () => {
  test('Vite dev handleDevSectionsRequest matches gateway.ts for ?report_id= projection, validation, notes, and links.reports[].inputs', () => {
    const chsProj = invokeDevSections(
      '/api/v1/sections/chs_hf?report_id=en1993-chs&limit=2',
    );
    expect(chsProj.status).toBe(200);
    const chsBody = chsProj.body as {
      reportId?: string;
      sections: { inputs: Record<string, number> }[];
    };
    expect(chsBody.reportId).toBe('en1993-chs');
    expect(Object.keys(chsBody.sections[0].inputs).sort()).toEqual([
      'outside_diameter',
      'wall_thickness',
    ]);

    const boltDetail = invokeDevSections(
      '/api/v1/sections/iso_bolts/m20?report_id=en1993-bolt-preloaded',
    );
    expect(boltDetail.status).toBe(200);
    const boltBody = boltDetail.body as {
      reportId?: string;
      notes?: string;
      inputs: Record<string, number>;
      links: {
        reports: { id: string; inputs: Record<string, number> }[];
      };
    };
    expect(boltBody.reportId).toBe('en1993-bolt-preloaded');
    expect(boltBody.inputs).toEqual({ tensile_stress_area: 245 });
    expect(boltBody.notes).toContain('en1993-bolt-preloaded');
    const preLink = boltBody.links.reports.find(
      (r) => r.id === 'en1993-bolt-preloaded',
    );
    const nonPreLink = boltBody.links.reports.find(
      (r) => r.id === 'en1993-bolt-nonpreloaded',
    );
    expect(preLink?.inputs).toEqual({ tensile_stress_area: 245 });
    expect(Object.keys(nonPreLink?.inputs ?? {}).sort()).toEqual([
      'bolt_diameter',
      'hole_diameter',
      'mean_head_diameter',
      'tensile_stress_area',
    ]);

    expect(invokeDevSections('/api/v1/sections/chs_hf?report_id=').status).toBe(
      400,
    );
    expect(
      invokeDevSections('/api/v1/sections/chs_hf?report_id=nonexistent-report')
        .status,
    ).toBe(404);
    expect(
      invokeDevSections(
        '/api/v1/sections/chs_hf?report_id=en1993-bolt-nonpreloaded',
      ).status,
    ).toBe(400);
    expect(
      invokeDevSections('/api/v1/sections/iso_bolts/m20?report_id=en1993-chs')
        .status,
    ).toBe(400);
  });

  test('verifies bolt sizer, high-shear beam-column, slender-web & Class 4 CHS beam checks, and real BatchRowError.message parsing against live Python', {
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
        | 'bolt_nonpreloaded'
        | 'beam_column_check'
        | 'beam_check'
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
      const inputRows = prepareBatchInputRows(
        opts.entries,
        opts.reportId,
        declared,
      );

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

      const boltEntries = getSeriesSections(
        'iso_bolts',
      ) as unknown as readonly SectionCatalogEntryDto[];

      // 1a. Non-preloaded bolts — pure tension (F_t,Ed = 160 kN, Class 8.8): M20 must FAIL (tension_utilization ~1.13)
      const boltTension = await runLiveSeriesBatch({
        sourceRel: 'shared/en1993/connections/bolt_nonpreloaded.cso.py',
        reportId: 'en1993-bolt-nonpreloaded',
        mode: 'bolt_nonpreloaded',
        entries: boltEntries,
        fixed: {
          bolt_class: 88,
          plate_thickness: 12,
          plate_ultimate_strength: 490,
          number_of_shear_planes: 1,
          applied_shear: 0,
          applied_tension: 160,
        },
      });
      expect(boltTension.outputKeys).toEqual(
        expect.arrayContaining([
          'shear_utilization',
          'tension_utilization',
          'bearing_utilization',
          'punching_shear_utilization',
          'combined_shear_tension_ratio',
        ]),
      );
      const m20Tension = boltTension.rows.find((r) => r.entry.id === 'm20');
      expect(m20Tension).toBeDefined();
      expect(m20Tension?.outputs.combined_shear_tension_ratio).toBeLessThan(
        1.0,
      );
      expect(m20Tension?.outputs.tension_utilization).toBeGreaterThan(1.1);
      const m20Eval = evaluateSizingRow(m20Tension as SeriesTableRow, {
        mode: 'bolt_nonpreloaded',
        reportId: 'en1993-bolt-nonpreloaded',
      });
      expect(m20Eval.status).toBe('fail');
      expect(m20Eval.governingUtilization).toBeCloseTo(
        m20Tension?.outputs.tension_utilization ?? 0,
        6,
      );
      const boltTensionSummary = selectLightestPassingSection(
        boltTension.rows,
        { mode: 'bolt_nonpreloaded', reportId: 'en1993-bolt-nonpreloaded' },
      );
      expect(boltTensionSummary.lightest?.entry.id).toBe('m22');
      expect(boltTensionSummary.lightestUtilization).toBeLessThanOrEqual(1.0);
      expect(boltTensionSummary.lightestUtilization).toBeGreaterThan(0.9);

      // 1b. Non-preloaded bolts — thin plate bearing (t_p = 4, f_u = 360, 2 shear planes, V_Ed = 80 kN, Class 8.8): M14–M36 must ALL FAIL
      const boltBearing = await runLiveSeriesBatch({
        sourceRel: 'shared/en1993/connections/bolt_nonpreloaded.cso.py',
        reportId: 'en1993-bolt-nonpreloaded',
        mode: 'bolt_nonpreloaded',
        entries: boltEntries,
        fixed: {
          bolt_class: 88,
          plate_thickness: 4,
          plate_ultimate_strength: 360,
          number_of_shear_planes: 2,
          applied_shear: 80,
          applied_tension: 0,
        },
      });
      for (const row of boltBearing.rows) {
        expect(
          evaluateSizingRow(row, {
            mode: 'bolt_nonpreloaded',
            reportId: 'en1993-bolt-nonpreloaded',
          }).status,
          `${row.entry.id} must fail bearing`,
        ).toBe('fail');
      }
      const boltBearingSummary = selectLightestPassingSection(
        boltBearing.rows,
        { mode: 'bolt_nonpreloaded', reportId: 'en1993-bolt-nonpreloaded' },
      );
      expect(boltBearingSummary.lightest).toBeUndefined();
      expect(boltBearingSummary.passingCount).toBe(0);
      expect(boltBearingSummary.lowestUtilization?.entry.id).toBe('m36');
      expect(boltBearingSummary.lowestUtilizationValue).toBeGreaterThan(2.0);

      // 1c. Non-preloaded bolts — thin plate tension punching (t_p = 4, f_u = 360, F_t,Ed = 100 kN, Class 10.9): M14–M27 must FAIL
      const boltPunching = await runLiveSeriesBatch({
        sourceRel: 'shared/en1993/connections/bolt_nonpreloaded.cso.py',
        reportId: 'en1993-bolt-nonpreloaded',
        mode: 'bolt_nonpreloaded',
        entries: boltEntries,
        fixed: {
          bolt_class: 109,
          plate_thickness: 4,
          plate_ultimate_strength: 360,
          number_of_shear_planes: 1,
          applied_shear: 0,
          applied_tension: 100,
        },
      });
      for (const id of ['m12', 'm14', 'm16', 'm20', 'm22', 'm24', 'm27']) {
        const row = boltPunching.rows.find((r) => r.entry.id === id);
        expect(row).toBeDefined();
        expect(
          evaluateSizingRow(row as SeriesTableRow, {
            mode: 'bolt_nonpreloaded',
            reportId: 'en1993-bolt-nonpreloaded',
          }).status,
          `${id} must fail tension/punching shear`,
        ).toBe('fail');
      }
      const boltPunchingSummary = selectLightestPassingSection(
        boltPunching.rows,
        { mode: 'bolt_nonpreloaded', reportId: 'en1993-bolt-nonpreloaded' },
      );
      expect(boltPunchingSummary.lightest?.entry.id).toBe('m30');

      // 2. Beam-column check — high shear (V_Ed = 200 kN on 152x152x30 UC): must be NOT APPLICABLE, NEVER PASS
      const ucSample = getSeriesSections('uc').filter((e) =>
        [
          '152x152x23',
          '152x152x30',
          '152x152x37',
          '203x203x46',
          '254x254x73',
        ].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ucHighShear = await runLiveSeriesBatch({
        sourceRel: 'steel/en1993/hot_rolled_i/beam_column_check.cso.py',
        reportId: 'en1993-hot-formed-i-beam-column-check',
        mode: 'beam_column_check',
        entries: ucSample,
        fixed: {
          steel_grade: 355,
          national_annex: 1,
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
        mode: 'beam_column_check',
        reportId: 'en1993-hot-formed-i-beam-column-check',
      });
      expect(uc30Eval.status).toBe('not-applicable');
      expect(uc30Eval.reason).toContain('High shear');
      const ucHighShearSummary = selectLightestPassingSection(
        ucHighShear.rows,
        {
          mode: 'beam_column_check',
          reportId: 'en1993-hot-formed-i-beam-column-check',
        },
      );
      expect(ucHighShearSummary.lightest?.entry.id).not.toBe('152x152x30');
      expect(ucHighShearSummary.lightest?.entry.id).toBe('254x254x73');

      // 3a. Beam check — slender web shear-buckling exemption at S460: 914x305x201..1016x305x272 UB must be NOT APPLICABLE
      const slenderUbIds = [
        '914x305x201',
        '914x305x224',
        '1016x305x222',
        '1016x305x249',
        '1016x305x272',
      ];
      const ubBeamSample = getSeriesSections('ub').filter((e) =>
        [...slenderUbIds, '305x165x40'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ubBeamS460 = await runLiveSeriesBatch({
        sourceRel: 'steel/en1993/hot_rolled_i/beam_check.cso.py',
        reportId: 'en1993-hot-formed-i-beam-check',
        mode: 'beam_check',
        entries: ubBeamSample,
        fixed: {
          steel_grade: 460,
          national_annex: 1,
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
          mode: 'beam_check',
          reportId: 'en1993-hot-formed-i-beam-check',
        });
        expect(ev.status, `${id} must be not-applicable`).toBe(
          'not-applicable',
        );
        expect(ev.reason).toContain('shear-buckling exemption');
      }
      const ubBeamS460Summary = selectLightestPassingSection(ubBeamS460.rows, {
        mode: 'beam_check',
        reportId: 'en1993-hot-formed-i-beam-check',
      });
      expect(ubBeamS460Summary.passingCount).toBe(1);
      expect(ubBeamS460Summary.errorCount).toBe(slenderUbIds.length);
      expect(ubBeamS460Summary.lightest?.entry.id).toBe('305x165x40');

      // 3b. CHS beam check — Class 4 CHS shell shear exemption guard (live Python at S460 MH)
      const chsCfSample = getSeriesSections('chs_cf').filter((e) =>
        ['323.9x6', '323.9x10'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const chsBeamClass4 = await runLiveSeriesBatch({
        sourceRel: 'steel/en1993/chs/beam_check.cso.py',
        reportId: 'en1993-chs-beam-check',
        mode: 'beam_check',
        entries: chsCfSample,
        fixed: {
          steel_grade: 460,
          delivery_condition: 3,
          national_annex: 1,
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
          mode: 'beam_check',
          reportId: 'en1993-chs-beam-check',
        }).status,
      ).toBe('not-applicable');
      const chsCompact = chsBeamClass4.rows.find(
        (r) => r.entry.id === '323.9x10',
      );
      expect(
        evaluateSizingRow(chsCompact as SeriesTableRow, {
          mode: 'beam_check',
          reportId: 'en1993-chs-beam-check',
        }).status,
      ).toBe('pass');

      // 4. Real BatchRowError.message parsing against live executeDevBatch
      // 4a. Small equal-leg angles failing bolt hole precondition in tension
      const angleSample = getSeriesSections('equal_angle').slice(
        0,
        8,
      ) as unknown as readonly SectionCatalogEntryDto[];
      const angleTension = await runLiveSeriesBatch({
        sourceRel: 'steel/en1993/equal_leg_angle/tension.cso.py',
        reportId: 'en1993-equal-leg-angle-tension',
        mode: 'tension',
        entries: angleSample,
        fixed: { steel_grade: 355, national_annex: 1 },
        useProjectRoot: true,
      });
      expect(angleTension.merged.failed).toBeGreaterThan(0);
      expect(angleTension.rows[0]?.error).toBeDefined();
      expect(angleTension.rows[0]?.error).toContain('Bolt hole diameter');

      // 4b. Class 4 UB failing beam-column precondition in live executeDevBatch
      const class4UbSample = getSeriesSections('ub').filter((e) =>
        ['406x140x39', '305x165x54'].includes(e.id),
      ) as unknown as readonly SectionCatalogEntryDto[];
      const ubClass4Bc = await runLiveSeriesBatch({
        sourceRel: 'steel/en1993/hot_rolled_i/beam_column_check.cso.py',
        reportId: 'en1993-hot-formed-i-beam-column-check',
        mode: 'beam_column_check',
        entries: class4UbSample,
        fixed: {
          steel_grade: 355,
          national_annex: 1,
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
          mode: 'beam_column_check',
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
            mode: 'beam_column_check',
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
          { mode: 'beam_check', reportId: 'en1993-hot-formed-i-beam-check' },
        ).status,
      ).toBe('not-applicable');
      expect(
        evaluateSizingRow(
          {
            ...(chsCompact as SeriesTableRow),
            outputs: { governing_utilization: 0.4 },
          },
          { mode: 'beam_check', reportId: 'en1993-chs-beam-check' },
        ).status,
      ).toBe('not-applicable');
      expect(
        evaluateSizingRow(
          {
            ...(m20Tension as SeriesTableRow),
            outputs: { combined_shear_tension_ratio: 0.4 },
          },
          { mode: 'bolt_nonpreloaded', reportId: 'en1993-bolt-nonpreloaded' },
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
  test('/tables serves prerendered HTML and negotiates Markdown; /calc/:id validates report IDs', async () => {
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
    expect(html).toContain('https://library.cs-object.com/tables');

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
    expect(md).toContain('Universal Beams (UB)');
    expect(md).toContain('/api/v1/sections/ub');

    const validCalc = site.GET(
      new Request(
        'https://library.cs-object.com/calc/en1993-hot-formed-i-beam-check',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(validCalc.status).toBe(200);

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

describe('6. Live Playwright smoke test: Option 4 EC3 rail tables surface, sizer, export, round-trip persistence, and preset picker', () => {
  test('navigates between calculations and EC3 rail Tables inside persistent workspace shell, preserves state across round-trips, supports direct /tables URLs, and applies presets', {
    timeout: 150_000,
  }, async () => {
    const bindingsDir = join(libraryDir, 'calculations', '_cso_bindings');
    const hadBindings = existsSync(bindingsDir);
    if (!hadBindings) {
      const python = resolvePython(libraryDir);
      const res = spawnSync(
        python,
        ['-m', 'cso_python', 'bindings', join(libraryDir, 'calculations')],
        { encoding: 'utf8' },
      );
      expect(res.status, res.stderr || res.stdout).toBe(0);
    }

    const server = await startDevServer();
    const browser = await chromium.launch();
    try {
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
      //    and verify EC3 + Tables are grouped together in the left discipline rail.
      await page.goto(`${server.origin}/`, {
        waitUntil: 'domcontentloaded',
      });
      const toolbar = page.locator('.cso-workspace-toolbar');
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      expect(
        await toolbar
          .locator('a[href="/tables"], button', { hasText: 'Series Tables' })
          .count(),
      ).toBe(0);

      const sidebar = page.locator('.cso-workspace-sidebar');
      await sidebar.waitFor({ state: 'visible' });
      const steelGroup = sidebar.locator(
        '[data-slot="rail-discipline-group"][data-discipline-id="steel"]',
      );
      await steelGroup.waitFor({ state: 'visible' });
      const steelRailBtn = steelGroup.getByRole('button', {
        name: /Steel \(EN 1993\)/,
      });
      const tablesRailBtn = steelGroup.getByRole('button', {
        name: /Series Tables \(EN 1993\)/,
      });
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(await tablesRailBtn.getAttribute('aria-pressed')).toBe('false');

      // 2. Click Tables in the left rail -> persistent top bar stays mounted with contextual breadcrumb & export buttons
      await tablesRailBtn.click();
      await page.waitForFunction(() => window.location.pathname === '/tables');
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      expect(await toolbar.textContent()).toContain('Steel / Series Tables');
      await toolbar.locator('#export-csv').waitFor({ state: 'visible' });
      await toolbar.locator('#export-xlsx').waitFor({ state: 'visible' });
      expect(
        await toolbar.getByRole('button', { name: 'Inputs' }).count(),
      ).toBe(0);
      expect(await tablesRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('false');

      // Sidebar body switches to the 19-series catalog browser with all 5 groups
      const seriesSidebar = sidebar.locator(
        '[data-slot="series-tables-sidebar"]',
      );
      await seriesSidebar.waitFor({ state: 'visible' });
      expect(
        await seriesSidebar
          .locator('[data-slot="series-sidebar-item"]')
          .count(),
      ).toBe(19);
      const sidebarText = (await seriesSidebar.textContent()) ?? '';
      for (const groupName of [
        'Rolled I & H',
        'Channels & Tees',
        'Hollow Sections',
        'Angles',
        'Fasteners',
      ]) {
        expect(sidebarText).toContain(groupName);
      }

      // Live UB gross properties batch completes
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      await page.getByText('Verified', { exact: true }).waitFor();

      // 3. Pick CHS (HF) and SHS (HF) from the sidebar catalog browser (including search filter)
      await seriesSidebar.locator('[data-series-id="chs_hf"]').click();
      await page.getByText('168.3x6.3 CHS').waitFor({ timeout: 30_000 });

      const seriesFilter = seriesSidebar.getByRole('searchbox', {
        name: 'Filter series',
      });
      await seriesFilter.fill('SHS');
      await seriesSidebar.locator('[data-series-id="shs_hf"]').click();
      await page.getByText('200x200x10 SHS').waitFor({ timeout: 30_000 });
      await seriesFilter.fill('');

      // 4. Switch back to UB in sidebar and enter Beam Sizer mode
      await seriesSidebar.locator('[data-series-id="ub"]').click();
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();

      const banner = page.locator('[data-slot="lightest-passing-banner"]');
      await banner.waitFor({ timeout: 30_000 });
      const bannerText = await banner.textContent();
      expect(bannerText).toContain('Lightest passing section');
      expect(bannerText).toContain('passing');

      // 4b. Switch to Beam-Column Sizer on UB and verify Class 4 UB row errors render N/A with tooltip
      await page.getByRole('tab', { name: /Beam-Column Sizer/i }).click();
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

      // 4c. Switch back to Beam Sizer, set custom applied moment (250 kNm), filter by 457x191, and export CSV & Excel
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();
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
      expect(csvDownload.suggestedFilename()).toBe('cso-ub-beam_check.csv');
      const csvPath = await csvDownload.path();
      expect(csvPath).toBeTruthy();
      const csvContent = readFileSync(csvPath as string, 'utf8');
      expect(csvContent).toContain('457x191x82 UB');
      expect(csvContent).toContain('Designation,Mass,Depth');

      const [xlsxDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export-xlsx').click(),
      ]);
      expect(xlsxDownload.suggestedFilename()).toBe('cso-ub-beam_check.xlsx');
      const xlsxPath = await xlsxDownload.path();
      expect(xlsxPath).toBeTruthy();
      const xlsxBytes = readFileSync(xlsxPath as string);
      expect(xlsxBytes[0]).toBe(0x50);
      expect(xlsxBytes[1]).toBe(0x4b);

      // 5. Click 457x191x82 UB row -> opens FormulaSheet inside the SAME persistent CalculationApp shell
      await page.getByRole('link', { name: /457x191x82 UB/ }).click();
      await page.waitForFunction(() =>
        window.location.hash.startsWith('#en1993-hot-formed-i-beam-check?'),
      );
      expect(page.url()).toContain('section_depth=460');
      expect(page.url()).toContain('section_width=191.3');
      expect(page.url()).toContain('applied_moment_y=250');

      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await toolbar.waitFor({ state: 'visible' });
      expect(
        await toolbar
          .locator('a[href="/tables"], button', { hasText: 'Series Tables' })
          .count(),
      ).toBe(0);
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(await tablesRailBtn.getAttribute('aria-pressed')).toBe('false');
      await sidebar
        .locator(
          'a[aria-current="page"][href="#en1993-hot-formed-i-beam-check"]',
        )
        .waitFor({ state: 'visible' });
      const backToTableLink = page.locator('[data-slot="back-to-table-link"]', {
        hasText: '← Back to UB Table',
      });
      await backToTableLink.waitFor({ state: 'visible' });
      await page
        .locator('a[href="/calc/en1993-hot-formed-i-beam-check/changes"]', {
          hasText: 'See Changes',
        })
        .waitFor({ state: 'visible' });

      // Verify seeded inputs + SectionPresetPicker inside Inputs drawer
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

      // 6. Click "← Back to UB Table" -> instantaneous return with preserved series, mode, load, and filter
      await backToTableLink.click();
      await page.waitForFunction(() => window.location.pathname === '/tables');
      expect(await tablesRailBtn.getAttribute('aria-pressed')).toBe('true');
      expect(
        await seriesSidebar
          .locator('[data-series-id="ub"]')
          .getAttribute('aria-current'),
      ).toBe('true');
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

      // Clicking EC3 in the rail returns to calculation sheet in 1 click, and Tables returns again
      await steelRailBtn.click();
      await page.waitForFunction(() => window.location.pathname === '/');
      expect(await steelRailBtn.getAttribute('aria-pressed')).toBe('true');
      await tablesRailBtn.click();
      await page.waitForFunction(() => window.location.pathname === '/tables');
      expect(await page.locator('#param-applied_moment_y').inputValue()).toBe(
        '250',
      );

      // 7. Direct URL load /tables?series=shs&mode=beam_check opens persistent CalculationApp directly on SHS Beam Sizer
      await page.goto(`${server.origin}/tables?series=shs&mode=beam_check`, {
        waitUntil: 'domcontentloaded',
      });
      await toolbar.waitFor({ state: 'visible' });
      expect(await toolbar.textContent()).toContain('CSO Library');
      await toolbar.locator('#export-csv').waitFor({ state: 'visible' });
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      expect(
        await page
          .locator(
            '[data-slot="series-tables-sidebar"] [data-series-id="shs_hf"]',
          )
          .getAttribute('aria-current'),
      ).toBe('true');
      expect(
        await page
          .getByRole('tab', { name: /Beam Sizer/i })
          .getAttribute('aria-selected'),
      ).toBe('true');

      // 8. Verify HF vs CF CHS preset applied state + "Open tables ↗" inside SectionPresetPicker
      await page.goto(
        `${server.origin}/#en1993-chs-beam-check?outside_diameter=48.3&wall_thickness=5&manufacturing_process=1`,
        {
          waitUntil: 'domcontentloaded',
        },
      );
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Inputs' }).click();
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
      await chsPicker.getByRole('link', { name: /Open tables/i }).click();
      await page.waitForFunction(() => window.location.pathname === '/tables');
      await page
        .locator('[data-slot="lightest-passing-banner"]')
        .waitFor({ timeout: 30_000 });
      expect(
        await page
          .locator(
            '[data-slot="series-tables-sidebar"] [data-series-id="chs_hf"]',
          )
          .getAttribute('aria-current'),
      ).toBe('true');

      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.stop();
      if (!hadBindings) {
        rmSync(bindingsDir, { recursive: true, force: true });
      }
    }
  });
});
