import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readInputOverridesFromUrl,
  readReportIdFromHash,
} from '@cs-object/react/workspace';
import { chromium } from 'playwright';
import { describe, expect, test } from 'vitest';
import * as site from '../../library/api/site.ts';
import {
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
  buildBatchCacheKey,
  buildDrilldownHref,
  chunkItems,
  executeChunkedBatch,
  filterAndSortTableRows,
  MAX_HOSTED_BATCH_ROWS,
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
  type TableColumnSpec,
} from '../../library/src/tables/table-config.ts';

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
          ? [{ row: 5, error: 'Simulated precondition failure' }]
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
      },
    },
  ];

  const payload = {
    metadata: {
      seriesName: 'Universal Beams (UB)',
      seriesId: 'ub',
      standard: 'BS EN 10365 / BS 4-1',
      modeLabel: 'Beam Sizing (ULS)',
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

  test('exports RFC-4180 CSV with UTF-8 BOM, parameter metadata, units row, and injection safety', () => {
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
  });

  test('exports valid OOXML .xlsx archive verified with zipfile and XML parser', () => {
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
            'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
            '    assert zf.testzip() is None',
            '    names = sorted(zf.namelist())',
            '    assert "xl/worksheets/sheet1.xml" in names',
            '    for name in names:',
            '        ET.fromstring(zf.read(name))',
            '    sheet = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")',
            '    assert "457x191x82 UB" in sheet',
            '    assert "37050" in sheet',
            '    assert "PASS" in sheet and "FAIL" in sheet',
            '    root = ET.fromstring(sheet)',
            '    texts = [el.text for el in root.iter() if el.text]',
            '    assert any(t.startswith("\'=HYPERLINK") for t in texts)',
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

describe('6. Live Playwright smoke test: /tables, batch sizer, export, drilldown, and preset picker', () => {
  test('renders /tables, computes UB/CHS/SHS via live /calculate/batch, filters, exports CSV/XLSX, drills into FormulaSheet, and applies presets', {
    timeout: 120_000,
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

      // 1. Load /tables and verify live UB gross properties batch
      await page.goto(`${server.origin}/tables`, {
        waitUntil: 'domcontentloaded',
      });
      await page.getByRole('heading', { name: /Series Resistance/i }).waitFor();
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      await page.getByText('Verified', { exact: true }).waitFor();

      // 2. Switch to CHS HF and SHS HF and verify live batch computation
      await page.getByRole('button', { name: 'CHS (HF)', exact: true }).click();
      await page.getByText('168.3x6.3 CHS').waitFor({ timeout: 30_000 });

      await page.getByRole('button', { name: 'SHS (HF)', exact: true }).click();
      await page.getByText('200x200x10 SHS').waitFor({ timeout: 30_000 });

      // 3. Switch back to UB and enter Beam Sizer mode
      await page.getByRole('button', { name: 'UB', exact: true }).click();
      await page.getByText('457x191x82 UB').waitFor({ timeout: 30_000 });
      await page.getByRole('tab', { name: /Beam Sizer/i }).click();

      const banner = page.locator('[data-slot="lightest-passing-banner"]');
      await banner.waitFor({ timeout: 30_000 });
      const bannerText = await banner.textContent();
      expect(bannerText).toContain('Lightest passing section');
      expect(bannerText).toContain('passing');

      // 4. Filter by designation and export CSV & Excel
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

      // 5. Click 457x191x82 UB row to drill down into pre-populated FormulaSheet
      await page.getByRole('link', { name: /457x191x82 UB/ }).click();
      await page.waitForFunction(() =>
        window.location.hash.startsWith('#en1993-hot-formed-i-beam-check?'),
      );
      expect(page.url()).toContain('section_depth=460');
      expect(page.url()).toContain('section_width=191.3');

      // Wait for FormulaSheet iframe to finish calculating and verify inputs pre-populated
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Inputs' }).click();
      expect(await page.locator('#input-section_depth').inputValue()).toBe(
        '460.0',
      );
      expect(await page.locator('#input-section_width').inputValue()).toBe(
        '191.3',
      );

      // 6. Use Standard Section Preset Picker inside Inputs drawer to pick IPE 300
      const picker = page.locator('[data-slot="section-preset-picker"]');
      await picker.waitFor();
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
