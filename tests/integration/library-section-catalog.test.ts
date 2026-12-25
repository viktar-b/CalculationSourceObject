import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  executeDevBatch,
  parseDevBatchRequest,
  parseDevInputRequest,
} from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  CalculationDefinitionSchema,
} from '@cs-object/core';
import { beforeEach, describe, expect, test } from 'vitest';
import { extractFunctionParamNames } from '../../library/api/_lib/manifest.ts';
import type { buildOpenApiSpec } from '../../library/api/_lib/openapi.ts';
import { resetRateLimiter } from '../../library/api/_lib/rate-limit.ts';
import * as gateway from '../../library/api/gateway.ts';
import * as mcp from '../../library/api/mcp.ts';
import * as site from '../../library/api/site.ts';
import {
  getAllSectionListEntries,
  getAllSections,
  getSectionEntry,
  getSeriesSectionList,
  getSeriesSections,
  getTotalSectionCount,
  listSectionCatalogs,
  listSectionSeries,
  primaryWidthMm,
  projectInputsForReport,
  SECTION_CATALOG_IDS,
  SECTION_SERIES_IDS,
  type SectionCatalogEntry,
  SectionCatalogEntrySchema,
  SectionCatalogListEntrySchema,
  SectionCatalogMetadataSchema,
  SectionSeriesSummarySchema,
  searchSections,
} from '../../library/catalog/index.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';
import {
  checkBrandingGuardrail,
  checkCatalogStandardsGuardrail,
} from '../../library/scripts/verify-library.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');
const catalogDir = join(libraryDir, 'catalog');

const FORBIDDEN_COMPUTED_OR_COMMERCIAL_KEYS = new Set([
  'area',
  'mass_per_metre',
  'second_moment_y',
  'second_moment_z',
  'elastic_modulus_y',
  'plastic_modulus_y',
  'torsional_constant',
  'warping_constant',
  'bending_resistance',
  'compression_resistance',
  'stock',
  'availability',
  'supplier',
]);

const EN10365_NOMINAL_MASS_KG_M: Readonly<Record<string, number>> = {
  'ipe-80': 6.0,
  'ipe-100': 8.1,
  'ipe-120': 10.4,
  'ipe-140': 12.9,
  'ipe-160': 15.8,
  'ipe-180': 18.8,
  'ipe-200': 22.4,
  'ipe-220': 26.2,
  'ipe-240': 30.7,
  'ipe-270': 36.1,
  'ipe-300': 42.2,
  'ipe-330': 49.1,
  'ipe-360': 57.1,
  'ipe-400': 66.3,
  'ipe-450': 77.6,
  'ipe-500': 90.7,
  'ipe-550': 106.0,
  'ipe-600': 122.0,
  'hea-100': 16.7,
  'hea-120': 19.9,
  'hea-140': 24.7,
  'hea-160': 30.4,
  'hea-180': 35.5,
  'hea-200': 42.3,
  'hea-220': 50.5,
  'hea-240': 60.3,
  'hea-260': 68.2,
  'hea-280': 76.4,
  'hea-300': 88.3,
  'hea-320': 97.6,
  'hea-340': 105.0,
  'hea-360': 112.0,
  'hea-400': 125.0,
  'hea-450': 140.0,
  'hea-500': 155.0,
  'hea-550': 166.0,
  'hea-600': 178.0,
  'heb-100': 20.4,
  'heb-120': 26.7,
  'heb-140': 33.7,
  'heb-160': 42.6,
  'heb-180': 51.2,
  'heb-200': 61.3,
  'heb-220': 71.5,
  'heb-240': 83.2,
  'heb-260': 93.0,
  'heb-280': 103.0,
  'heb-300': 117.0,
  'heb-320': 127.0,
  'heb-340': 134.0,
  'heb-360': 142.0,
  'heb-400': 155.0,
  'heb-450': 171.0,
  'heb-500': 187.0,
  'heb-550': 199.0,
  'heb-600': 212.0,
  'hem-100': 41.8,
  'hem-120': 52.1,
  'hem-140': 63.2,
  'hem-160': 76.2,
  'hem-180': 88.9,
  'hem-200': 103.0,
  'hem-220': 117.0,
  'hem-240': 157.0,
  'hem-260': 172.0,
  'hem-280': 189.0,
  'hem-300': 238.0,
  'hem-320': 245.0,
  'hem-340': 248.0,
  'hem-360': 250.0,
  'hem-400': 256.0,
  'hem-450': 263.0,
  'hem-500': 270.0,
  'hem-550': 278.0,
  'hem-600': 285.0,
  'upe-80': 7.9,
  'upe-100': 9.82,
  'upe-120': 12.1,
  'upe-140': 14.5,
  'upe-160': 17.0,
  'upe-180': 19.7,
  'upe-200': 22.8,
  'upe-220': 26.6,
  'upe-240': 30.2,
  'upe-270': 35.2,
  'upe-300': 44.4,
  'upe-330': 53.2,
  'upe-360': 61.2,
  'upe-400': 72.2,
  '100x50x10': 10.2,
  '125x65x15': 14.8,
  '150x75x18': 17.9,
  '150x90x24': 23.9,
  '180x75x20': 20.3,
  '180x90x26': 26.1,
  '200x75x23': 23.4,
  '200x90x30': 29.7,
  '230x75x26': 25.7,
  '230x90x32': 32.2,
  '260x75x28': 27.6,
  '260x90x35': 34.8,
  '300x90x41': 41.4,
  '300x100x46': 45.5,
  '380x100x54': 54.0,
  '430x100x64': 64.4,
};

function describeCalc(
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
        'if not r["ok"]:',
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
    throw new Error(
      `describe failed for ${sourcePath}: ${res.error ?? res.stderr}`,
    );
  }
  return CalculationDefinitionSchema.parse(JSON.parse(res.stdout));
}

interface ReportManifestRef {
  readonly id: string;
  readonly source: string;
  readonly function: string;
  readonly projectRoot?: string;
}

function describeReportsBatch(
  python: string,
  tempDir: string,
  entries: readonly ReportManifestRef[],
): ReadonlyMap<string, CalculationDefinition> {
  const payload = JSON.stringify(
    entries.map((entry) => ({
      id: entry.id,
      source: join(tempDir, entry.source),
      function: entry.function,
      projectRoot: entry.projectRoot ? join(tempDir, entry.projectRoot) : null,
    })),
  );
  const res = spawnSync(
    python,
    [
      '-c',
      [
        'import json, sys',
        'from pathlib import Path',
        'from cso_python.describe import describe',
        'items = json.loads(sys.argv[1])',
        'defs = {}',
        'errors = []',
        'for item in items:',
        '    root = Path(item["projectRoot"]) if item["projectRoot"] else None',
        '    r = describe(Path(item["source"]), item["function"], root=root)',
        '    if not r.get("ok"):',
        '        errors.append({"id": item["id"], "diagnostics": r.get("diagnostics", [])})',
        '    else:',
        '        defs[item["id"]] = r["definition"]',
        'if errors:',
        '    sys.stderr.write(json.dumps(errors, indent=2))',
        '    sys.exit(1)',
        'print(json.dumps(defs))',
      ].join('\n'),
      payload,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.error || res.status !== 0) {
    throw new Error(`batch describe failed: ${res.error ?? res.stderr}`);
  }
  const raw = JSON.parse(res.stdout) as Record<string, unknown>;
  const map = new Map<string, CalculationDefinition>();
  for (const entry of entries) {
    map.set(entry.id, CalculationDefinitionSchema.parse(raw[entry.id]));
  }
  return map;
}

function expectedNominalMass(entry: SectionCatalogEntry): {
  readonly mass: number;
  readonly tolerance: number;
} {
  const inp = entry.inputs;
  if (
    entry.series === 'ipe' ||
    entry.series === 'hea' ||
    entry.series === 'heb' ||
    entry.series === 'hem' ||
    entry.series === 'upe'
  ) {
    return { mass: EN10365_NOMINAL_MASS_KG_M[entry.id], tolerance: 0.005 };
  }
  if (entry.series === 'pfc') {
    return { mass: EN10365_NOMINAL_MASS_KG_M[entry.id], tolerance: 0.012 };
  }
  if (
    entry.series === 'ub' ||
    entry.series === 'uc' ||
    entry.series === 'ubp' ||
    entry.series === 'tee-ub' ||
    entry.series === 'tee-uc'
  ) {
    return { mass: Number(entry.id.split('x')[2]), tolerance: 0.012 };
  }
  if (entry.series === 'chs-hf' || entry.series === 'chs-cf') {
    const d = inp.outside_diameter;
    const t = inp.wall_thickness;
    return {
      mass: (Math.PI * t * (d - t) * 7850) / 1e6,
      tolerance: 0.001,
    };
  }
  if (entry.series === 'shs-hf' || entry.series === 'shs-cf') {
    const h = inp.section_depth;
    const t = inp.wall_thickness;
    const mp = inp.manufacturing_process;
    const rIn = mp === 1 ? t : t <= 6 ? t : t <= 10 ? 1.5 * t : 2 * t;
    const rOut =
      mp === 1 ? 1.5 * t : t <= 6 ? 2 * t : t <= 10 ? 2.5 * t : 3 * t;
    return {
      mass:
        ((4 * t * (h - t) - (4 - Math.PI) * (rOut ** 2 - rIn ** 2)) * 7850) /
        1e6,
      tolerance: 0.001,
    };
  }
  if (entry.series === 'rhs-hf' || entry.series === 'rhs-cf') {
    const h = inp.section_depth;
    const b = inp.section_width;
    const t = inp.wall_thickness;
    const mp = inp.manufacturing_process;
    const rIn = mp === 1 ? t : t <= 6 ? t : t <= 10 ? 1.5 * t : 2 * t;
    const rOut =
      mp === 1 ? 1.5 * t : t <= 6 ? 2 * t : t <= 10 ? 2.5 * t : 3 * t;
    return {
      mass:
        ((2 * t * (h + b - 2 * t) - (4 - Math.PI) * (rOut ** 2 - rIn ** 2)) *
          7850) /
        1e6,
      tolerance: 0.001,
    };
  }
  if (entry.series === 'ehs-hf') {
    const h = inp.major_outer_diameter;
    const b = inp.minor_outer_diameter;
    const t = inp.wall_thickness;
    return {
      mass: ((Math.PI / 4) * (h * b - (h - 2 * t) * (b - 2 * t)) * 7850) / 1e6,
      tolerance: 0.001,
    };
  }
  if (entry.series === 'equal-angle') {
    const h = inp.side_length;
    const t = inp.thickness;
    const r1 = inp.root_radius;
    const r2 = inp.toe_radius;
    return {
      mass:
        (((2 * h - t) * t + (1 - Math.PI / 4) * (r1 ** 2 - 2 * r2 ** 2)) *
          7850) /
        1e6,
      tolerance: 0.001,
    };
  }
  const h = inp.long_leg;
  const b = inp.short_leg;
  const t = inp.thickness;
  const r1 = inp.root_radius;
  const r2 = inp.toe_radius;
  return {
    mass:
      (((h + b - t) * t + (1 - Math.PI / 4) * (r1 ** 2 - 2 * r2 ** 2)) * 7850) /
      1e6,
    tolerance: 0.001,
  };
}

describe('1. Section catalog schema, provenance, and clean-room hygiene', () => {
  test('1 catalog (en), 20 CEN-first series, and 975 structural steel entries validate strictly with no bolts', () => {
    const catalogs = listSectionCatalogs();
    expect(catalogs.map((c) => c.id)).toEqual([...SECTION_CATALOG_IDS]);
    expect(catalogs).toHaveLength(1);
    SectionCatalogMetadataSchema.parse(catalogs[0]);
    expect(catalogs[0]?.seriesCount).toBe(20);
    expect(catalogs[0]?.sectionCount).toBe(975);

    const seriesList = listSectionSeries();
    expect(seriesList).toHaveLength(20);
    expect(seriesList.map((s) => s.id)).toEqual([
      'ipe',
      'hea',
      'heb',
      'hem',
      'upe',
      'ub',
      'uc',
      'ubp',
      'pfc',
      'tee-ub',
      'tee-uc',
      'chs-hf',
      'chs-cf',
      'shs-hf',
      'shs-cf',
      'rhs-hf',
      'rhs-cf',
      'ehs-hf',
      'equal-angle',
      'unequal-angle',
    ]);
    expect(seriesList.map((s) => s.id)).toEqual([...SECTION_SERIES_IDS]);
    for (const seriesId of SECTION_SERIES_IDS) {
      expect(seriesId).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
    }
    expect(seriesList.some((s) => (s.id as string) === 'iso_bolts')).toBe(
      false,
    );

    const reports = JSON.parse(
      readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
    ) as readonly { readonly id: string }[];
    const knownReportIds = new Set(reports.map((r) => r.id));

    let counted = 0;
    for (const summary of seriesList) {
      SectionSeriesSummarySchema.parse(summary);
      expect(summary.catalog).toBe('en');
      expect(summary.unitSystem).toBe('mm');
      expect(summary.standard).not.toMatch(/\bBS\b/i);

      const listEntries = getSeriesSectionList(summary.catalog, summary.id);
      const entries = getSeriesSections(summary.catalog, summary.id);
      expect(listEntries.length).toBe(summary.count);
      expect(entries.length).toBe(summary.count);
      counted += entries.length;

      const seenIds = new Set<string>();
      for (let i = 0; i < entries.length; i += 1) {
        const listItem = listEntries[i];
        const entry = entries[i];
        SectionCatalogListEntrySchema.parse(listItem);
        expect('compatibleReportIds' in (listItem as object)).toBe(false);
        SectionCatalogEntrySchema.parse(entry);
        expect(seenIds.has(entry.id)).toBe(false);
        seenIds.add(entry.id);
        expect(entry.catalog).toBe(summary.catalog);
        expect(entry.series).toBe(summary.id);
        expect(entry.shape).toBe(summary.shape);
        expect(entry.unitSystem).toBe('mm');
        expect(Object.keys(entry.inputs).sort()).toEqual(
          [...summary.inputKeys].sort(),
        );
        for (const key of Object.keys(entry.inputs)) {
          expect(FORBIDDEN_COMPUTED_OR_COMMERCIAL_KEYS.has(key)).toBe(false);
        }
        for (const reportId of entry.compatibleReportIds) {
          expect(knownReportIds.has(reportId)).toBe(true);
        }
      }
    }

    expect(counted).toBe(975);
    expect(counted).toBe(getTotalSectionCount());
    expect(getAllSectionListEntries()).toHaveLength(975);
    expect(getAllSections()).toHaveLength(975);
    expect(getSeriesSections('en', 'hem')).toHaveLength(19);
    expect(getSeriesSections('en', 'upe')).toHaveLength(14);
    expect(getSeriesSections('en', 'ub').length).toBeGreaterThanOrEqual(50);

    // Check Layout-A CEN + UK overlay report coverage
    const ipeSummary = seriesList.find((s) => s.id === 'ipe');
    expect(ipeSummary?.compatibleReportIds).toContain(
      'en1993-hot-formed-i-beam-check',
    );
    expect(ipeSummary?.compatibleReportIds).toContain(
      'en1993-hot-formed-i-detailing-fire',
    );
    expect(ipeSummary?.compatibleReportIds).toContain(
      'uk-en1993-hot-rolled-i-beam-check',
    );
    const upeSummary = seriesList.find((s) => s.id === 'upe');
    expect(upeSummary?.compatibleReportIds).toContain('en1993-pfc');
    expect(upeSummary?.compatibleReportIds).toContain(
      'en1993-pfc-detailing-fire',
    );
    expect(upeSummary?.compatibleReportIds).toContain(
      'uk-en1993-pfc-beam-check',
    );
    const chsSummary = seriesList.find((s) => s.id === 'chs-hf');
    expect(chsSummary?.compatibleReportIds).toContain('en1993-chs');
    expect(chsSummary?.compatibleReportIds).toContain(
      'en1993-chs-detailing-fire',
    );

    const ub = getSeriesSections('en', 'ub');
    const teeUb = getSeriesSections('en', 'tee-ub');
    expect(teeUb.length).toBe(ub.length);
    for (let i = 0; i < ub.length; i += 1) {
      expect(teeUb[i]?.inputs.section_breadth).toBe(
        ub[i]?.inputs.section_width,
      );
      expect(teeUb[i]?.inputs.section_depth).toBeCloseTo(
        (ub[i]?.inputs.section_depth ?? 0) / 2,
        2,
      );
      expect(teeUb[i]?.inputs.web_thickness).toBe(ub[i]?.inputs.web_thickness);
      expect(teeUb[i]?.inputs.flange_thickness).toBe(
        ub[i]?.inputs.flange_thickness,
      );
      expect(teeUb[i]?.inputs.root_radius).toBe(ub[i]?.inputs.root_radius);
    }

    const uc = getSeriesSections('en', 'uc');
    const teeUc = getSeriesSections('en', 'tee-uc');
    expect(teeUc.length).toBe(uc.length);
  });

  test('nominal dimensions match EN 10365 HEM/UPE/UB and EN 10056-1 unequal angle radii', () => {
    const hem200 = getSectionEntry('en', 'hem', 'hem-200');
    expect(hem200?.designation).toBe('HEM 200');
    expect(hem200?.inputs).toEqual({
      section_depth: 220,
      section_width: 206,
      web_thickness: 15,
      flange_thickness: 25,
      root_radius: 18,
    });

    const upe200 = getSectionEntry('en', 'upe', 'upe-200');
    expect(upe200?.designation).toBe('UPE 200');
    expect(upe200?.inputs).toEqual({
      section_depth: 200,
      section_width: 80,
      web_thickness: 6,
      flange_thickness: 11,
      root_radius: 13,
    });

    const ua10 = getSectionEntry('en', 'unequal-angle', '150x75x10');
    expect(ua10?.inputs).toEqual({
      long_leg: 150,
      short_leg: 75,
      thickness: 10,
      root_radius: 12.0,
      toe_radius: 6.0,
    });

    const ua15 = getSectionEntry('en', 'unequal-angle', '150x75x15');
    expect(ua15?.inputs).toEqual({
      long_leg: 150,
      short_leg: 75,
      thickness: 15,
      root_radius: 11.0,
      toe_radius: 5.5,
    });

    const ub415 = getSectionEntry('en', 'ub', '1016x305x415');
    expect(ub415?.inputs).toEqual({
      section_depth: 1020.0,
      section_width: 304.0,
      web_thickness: 26.0,
      flange_thickness: 46.0,
      root_radius: 30.0,
    });

    const teeUb415 = getSectionEntry('en', 'tee-ub', '305x508x207.5');
    expect(teeUb415?.inputs.section_depth).toBe(510.0);
  });

  test('PROVENANCE.md documents pure EN standards and library/catalog has zero disallowed branding, national prefixes, or bolts', () => {
    expect(existsSync(join(catalogDir, 'data', 'bolts.ts'))).toBe(false);
    expect(existsSync(join(catalogDir, 'data', 'en', 'rolled-i.ts'))).toBe(
      true,
    );
    expect(existsSync(join(catalogDir, 'data', 'en', 'channels.ts'))).toBe(
      true,
    );
    expect(existsSync(join(catalogDir, 'data', 'en', 'angles.ts'))).toBe(true);
    expect(existsSync(join(catalogDir, 'data', 'en', 'hollow.ts'))).toBe(true);

    const provenancePath = join(catalogDir, 'PROVENANCE.md');
    expect(existsSync(provenancePath)).toBe(true);
    const provenance = readFileSync(provenancePath, 'utf8');
    for (const token of [
      'Apache License 2.0',
      'EN 10365',
      'EN 10056-1',
      'EN 10210-2',
      'EN 10219-2',
      '`hem`',
      '`upe`',
    ]) {
      expect(provenance).toContain(token);
    }
    expect(provenance).not.toContain('iso_bolts');

    const branding = checkBrandingGuardrail(libraryDir);
    expect(branding.ok).toBe(true);
    expect(branding.scannedFiles).toBeGreaterThanOrEqual(7);

    const catalogStandards = checkCatalogStandardsGuardrail(libraryDir);
    expect(catalogStandards.ok).toBe(true);
    expect(catalogStandards.scannedFiles).toBeGreaterThanOrEqual(7);
  });

  test('primaryWidthMm and searchSections width filters cover all 150 SHS entries (shs-hf and shs-cf)', () => {
    for (const entry of getAllSectionListEntries()) {
      const width = primaryWidthMm(entry);
      expect(
        width,
        `${entry.catalog}/${entry.series}/${entry.id} primaryWidthMm`,
      ).toBeGreaterThan(0);
      if (entry.shape === 'shs') {
        expect(width).toBe(entry.inputs.section_depth);
      }
    }

    const shsHfAll = searchSections({
      series: 'shs-hf',
      minWidth: 40,
      maxWidth: 400,
    });
    expect(shsHfAll.total).toBe(74);
    expect(shsHfAll.matched).toBe(74);
    expect(shsHfAll.sections).toHaveLength(74);

    const shsCfAll = searchSections({
      series: 'shs-cf',
      minWidth: 40,
      maxWidth: 400,
    });
    expect(shsCfAll.total).toBe(76);
    expect(shsCfAll.matched).toBe(76);
    expect(shsCfAll.sections).toHaveLength(76);

    const shsHfBand = searchSections({
      series: 'shs-hf',
      minWidth: 100,
      maxWidth: 150,
    });
    expect(shsHfBand.matched).toBe(20);
    expect(shsHfBand.sections).toHaveLength(20);
    for (const entry of shsHfBand.sections) {
      expect(entry.inputs.section_depth).toBeGreaterThanOrEqual(100);
      expect(entry.inputs.section_depth).toBeLessThanOrEqual(150);
    }

    const shsCfBand = searchSections({
      series: 'shs-cf',
      minWidth: 100,
      maxWidth: 150,
    });
    expect(shsCfBand.matched).toBe(21);
    expect(shsCfBand.sections).toHaveLength(21);
    for (const entry of shsCfBand.sections) {
      expect(entry.inputs.section_depth).toBeGreaterThanOrEqual(100);
      expect(entry.inputs.section_depth).toBeLessThanOrEqual(150);
    }
  });

  test('verify-library guardrails reject hyphenated/compact non-CEN citations, branding tokens, .json files, and paths', () => {
    const writeTempLibraryFile = (relPath: string, content: string): string => {
      const dir = mkdtempSync(join(tmpdir(), 'cso-guardrail-test-'));
      const full = join(dir, relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
      return dir;
    };

    const nonCenCases: readonly {
      readonly relPath: string;
      readonly content: string;
      readonly expected: RegExp;
    }[] = [
      {
        relPath: 'catalog/sample.ts',
        content: '// BS-EN 10365\n',
        expected: /BS EN/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// BS_EN_10365\n',
        expected: /BS EN/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// DIN-EN 10365\n',
        expected: /DIN EN/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// NF_EN 10365\n',
        expected: /NF EN/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// NEN-EN 10365\n',
        expected: /NEN EN/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// BS4-1\n',
        expected: /BS 4-1/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// BS5950\n',
        expected: /BS 5950/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// UK-NA and DIN_NA\n',
        expected: /UK\/DIN\/NF\/NEN NA/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// NF-NA and NEN_NA\n',
        expected: /UK\/DIN\/NF\/NEN NA/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// EN 1993-1-1/NA\n',
        expected: /EN 199x\/NA/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: '// EN1993/NA\n',
        expected: /EN 199x\/NA/u,
      },
      {
        relPath: 'catalog/sample.md',
        content: 'Legacy Layer C reference\n',
        expected: /Layer C/u,
      },
      {
        relPath: 'catalog/meta.json',
        content: '{"standard": "BS-EN 10210-2"}\n',
        expected: /meta\.json:1.*BS EN/u,
      },
      {
        relPath: 'catalog/bs_en_10365.json',
        content: '{"standard": "EN 10365"}\n',
        expected: /bs_en_10365\.json:0.*BS EN/u,
      },
      {
        relPath: 'catalog/uk-na-notes.md',
        content: 'Clean body\n',
        expected: /uk-na-notes\.md:0.*UK\/DIN\/NF\/NEN NA/u,
      },
    ];

    for (const tc of nonCenCases) {
      const dir = writeTempLibraryFile(tc.relPath, tc.content);
      try {
        expect(
          () => checkCatalogStandardsGuardrail(dir),
          `${tc.relPath} (${tc.content.trim()})`,
        ).toThrow(tc.expected);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    const brandingCases: readonly {
      readonly relPath: string;
      readonly content: string;
      readonly expected: RegExp;
    }[] = [
      {
        relPath: 'catalog/sample.ts',
        content: `// https://${['steel', 'for', 'life'].join('')}.example\n`,
        expected: /Steel for Life/u,
      },
      {
        relPath: 'catalog/sample.md',
        content: `${['steel', 'for', 'life'].join('-')}\n`,
        expected: /Steel for Life/u,
      },
      {
        relPath: 'catalog/sample.json',
        content: `{"ref": "${['sci', 'p363'].join('_')}"}\n`,
        expected: /SCI P363/u,
      },
      {
        relPath: 'catalog/sample.ts',
        content: `const ref = '${['sci', 'p202'].join('_')}';\n`,
        expected: /SCI P202/u,
      },
      {
        relPath: `catalog/${['steel', 'for', 'life'].join('-')}.json`,
        content: '{"standard": "EN 10365"}\n',
        expected: /:0.*Steel for Life/u,
      },
    ];

    for (const tc of brandingCases) {
      const dir = writeTempLibraryFile(tc.relPath, tc.content);
      try {
        expect(
          () => checkBrandingGuardrail(dir),
          `${tc.relPath} (${tc.content.trim()})`,
        ).toThrow(tc.expected);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('extractFunctionParamNames skips docstrings, comments, and escaped quotes inside triple-quoted strings', () => {
    const source = [
      '"""',
      'Module docstring example:',
      'def calculate(fake_in_docstring: float = 1.0):',
      '    pass',
      'Escaped triple quotes inside docstring: \\"\\"\\"',
      'def calculate(fake_after_escaped_triple: float = 2.0):',
      '    pass',
      '"""',
      '# def calculate(fake_in_comment: float = 3.0):',
      "EXAMPLE = 'line1 \\",
      "def calculate(fake_in_single_string: float = 4.0):'",
      '',
      'def calculate(',
      '    # leading comment',
      '    section_depth: Annotated[float, symbol(description="""Depth \\"\\"\\", fake_param: float""")] = 200.0,',
      "    section_width: Annotated[float, symbol(description='Width \\'quoted\\', other')] = 100.0,",
      '    wall_thickness: Annotated[float, bounds(gt=0)] = 6.3,',
      ') -> CalculationResults:',
      '    return {}',
    ].join('\n');

    expect(extractFunctionParamNames(source, 'calculate')).toEqual([
      'section_depth',
      'section_width',
      'wall_thickness',
    ]);
    expect(extractFunctionParamNames(source, 'missing_fn')).toBeUndefined();
  });
});

describe('2. Deterministic Python verification of all 975 catalog sections', () => {
  test('every catalog entry passes bounds, asserts, @cs-object/core verification, and nominal mass tolerance', {
    timeout: 60_000,
  }, async () => {
    const python = resolvePython(libraryDir);
    const prevPython = process.env.PYTHON;
    process.env.PYTHON = python;
    const tempDir = mkdtempSync(join(tmpdir(), 'cso-section-catalog-test-'));

    try {
      const calcsDst = join(tempDir, 'calculations');
      cpSync(join(libraryDir, 'calculations'), calcsDst, {
        recursive: true,
        filter: (p) =>
          !p.includes('__pycache__') && !p.includes('_cso_bindings'),
      });

      const bindRes = spawnSync(
        python,
        ['-m', 'cso_python', 'bindings', calcsDst],
        { encoding: 'utf8' },
      );
      expect(bindRes.status, bindRes.stderr || bindRes.stdout).toBe(0);

      const cenAssemblies = join(
        calcsDst,
        'standards/en1993/gen1/cen/assemblies',
      );
      const shapeSources: Readonly<Record<string, string>> = {
        hot_rolled_i: join(cenAssemblies, 'hot_rolled_i/properties.cso.py'),
        pfc: join(cenAssemblies, 'pfc/properties.cso.py'),
        equal_leg_angle: join(
          cenAssemblies,
          'equal_leg_angle/properties.cso.py',
        ),
        unequal_angle: join(cenAssemblies, 'unequal_angle/properties.cso.py'),
        tee_split_from_i: join(
          cenAssemblies,
          'tee_split_from_i/properties.cso.py',
        ),
        chs: join(cenAssemblies, 'chs/properties.cso.py'),
        shs: join(cenAssemblies, 'shs/properties.cso.py'),
        rhs: join(cenAssemblies, 'rhs/properties.cso.py'),
        ehs: join(cenAssemblies, 'ehs/properties.cso.py'),
      };

      const allSections = getAllSections();
      expect(allSections).toHaveLength(975);
      const byShape = new Map<string, SectionCatalogEntry[]>();
      for (const entry of allSections) {
        const list = byShape.get(entry.shape) ?? [];
        list.push(entry);
        byShape.set(entry.shape, list);
      }

      let verifiedCount = 0;

      for (const [shape, entries] of byShape) {
        const src = shapeSources[shape];
        expect(src, `missing properties source for ${shape}`).toBeDefined();
        const def = describeCalc(python, src, calcsDst);
        const declaredInputNames = def.inputs.map((inp) => inp.name);
        const rows = entries.map((entry) =>
          projectInputsForReport(entry, declaredInputNames),
        );
        const res = await executeDevBatch({
          sourcePath: src,
          functionName: 'calculate',
          projectRoot: calcsDst,
          definition: def,
          request: parseDevBatchRequest(
            JSON.stringify({ rows, outputs: ['area', 'mass_per_metre'] }),
            def,
          ),
        });
        expect(res.errors, `${shape} batch errors`).toEqual([]);
        expect(res.summary.succeeded).toBe(entries.length);
        expect(res.summary.verification.status).toBe('passed');

        const massIdx = res.columns.indexOf('mass_per_metre');
        expect(massIdx).toBeGreaterThanOrEqual(0);
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          const calcMass = res.rows[i]?.[massIdx];
          expect(typeof calcMass).toBe('number');
          const { mass: expectedMass, tolerance } = expectedNominalMass(entry);
          const relErr =
            Math.abs((calcMass as number) - expectedMass) / expectedMass;
          expect(
            relErr,
            `${entry.catalog}/${entry.series}/${entry.id}: calc=${calcMass} vs nominal=${expectedMass} (err=${(relErr * 100).toFixed(3)}%, tol=${(tolerance * 100).toFixed(2)}%)`,
          ).toBeLessThanOrEqual(tolerance);
        }
        verifiedCount += entries.length;
      }

      const chsEffSrc = join(cenAssemblies, 'chs/effective_compression.cso.py');
      const chsEffDef = describeCalc(python, chsEffSrc, calcsDst);
      const chsAll = [
        ...getSeriesSections('en', 'chs-hf'),
        ...getSeriesSections('en', 'chs-cf'),
      ];
      const chsEffRes = await executeDevBatch({
        sourcePath: chsEffSrc,
        functionName: 'calculate',
        projectRoot: calcsDst,
        definition: chsEffDef,
        request: parseDevBatchRequest(
          JSON.stringify({
            rows: chsAll.map((entry) =>
              projectInputsForReport(
                entry,
                chsEffDef.inputs.map((i) => i.name),
              ),
            ),
            outputs: ['area', 'section_class'],
          }),
          chsEffDef,
        ),
      });
      expect(chsEffRes.errors).toEqual([]);
      expect(chsEffRes.summary.succeeded).toBe(chsAll.length);
      expect(chsEffRes.summary.verification.status).toBe('passed');

      expect(verifiedCount).toBe(975);
    } finally {
      if (prevPython === undefined) {
        delete process.env.PYTHON;
      } else {
        process.env.PYTHON = prevPython;
      }
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('3. Option A REST /api/v1/sections endpoints, OpenAPI 3.1, and docs', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  test('GET /api/v1 and /api directories advertise Option A catalog-namespaced section routes', async () => {
    const v1Dir = (await (
      await gateway.GET(
        new Request(
          'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/',
        ),
      )
    ).json()) as { routes: Record<string, string> };
    expect(v1Dir.routes.sections).toBe('/api/v1/sections');
    expect(v1Dir.routes.sectionCatalog).toBe('/api/v1/sections/:catalog');
    expect(v1Dir.routes.sectionSeries).toBe(
      '/api/v1/sections/:catalog/:series',
    );
    expect(v1Dir.routes.section).toBe('/api/v1/sections/:catalog/:series/:id');

    const compatDir = (await (
      await gateway.GET(
        new Request('https://library.cs-object.com/api/gateway?__route=/'),
      )
    ).json()) as { routes: Record<string, string> };
    expect(compatDir.routes.sections).toBe('/api/sections');
    expect(compatDir.routes.sectionCatalog).toBe('/api/sections/:catalog');
    expect(compatDir.routes.sectionSeries).toBe(
      '/api/sections/:catalog/:series',
    );
    expect(compatDir.routes.section).toBe('/api/sections/:catalog/:series/:id');
  });

  test('all 4 Option A endpoints serve edge-cached payloads, filters, compact list items, and /api/* aliases', async () => {
    const listRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections'),
    );
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('api-version')).toBe('1');
    expect(listRes.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(listRes.headers.get('ratelimit-policy')).toContain('"public-api"');
    expect(listRes.headers.get('ratelimit-remaining')).toBeNull();
    const listBody = (await listRes.json()) as {
      totalCatalogs: number;
      totalSeries: number;
      totalSections: number;
      catalogs: {
        id: string;
        seriesCount: number;
        sectionCount: number;
        links: { self: string };
      }[];
      series: {
        catalog: string;
        id: string;
        count: number;
        regions: string[];
        shape: string;
        compatibleReportIds: string[];
        links: { self: string; catalog: string };
      }[];
    };
    expect(listBody.totalCatalogs).toBe(1);
    expect(listBody.totalSeries).toBe(20);
    expect(listBody.totalSections).toBe(975);
    expect(listBody.catalogs[0]?.id).toBe('en');
    expect(listBody.catalogs[0]?.links.self).toBe('/api/v1/sections/en');
    const hemSeries = listBody.series.find((s) => s.id === 'hem');
    expect(hemSeries?.links).toEqual({
      self: '/api/v1/sections/en/hem',
      catalog: '/api/v1/sections/en',
    });
    expect(hemSeries?.compatibleReportIds).toContain(
      'en1993-hot-formed-i-beam-check',
    );
    expect(hemSeries?.compatibleReportIds).toContain(
      'uk-en1993-hot-rolled-i-beam-check',
    );

    // Filter /api/v1/sections by region and shape
    const ukRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections?catalog=en&region=uk&shape=hot_rolled_i',
      ),
    );
    expect(ukRes.status).toBe(200);
    const ukBody = (await ukRes.json()) as {
      totalCatalogs: number;
      totalSeries: number;
      catalogs: { id: string }[];
      series: { id: string }[];
    };
    expect(ukBody.totalCatalogs).toBe(1);
    expect(ukBody.catalogs.map((c) => c.id)).toEqual(['en']);
    expect(ukBody.series.map((s) => s.id)).toEqual(['ub', 'uc', 'ubp']);
    expect(ukBody.totalSeries).toBe(3);

    // GET /api/v1/sections/{catalog}
    const catalogRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/en?shape=pfc'),
    );
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('cache-control')).toContain('s-maxage=86400');
    const catalogBody = (await catalogRes.json()) as {
      catalog: { id: string; links: { self: string; catalogs: string } };
      totalSeries: number;
      totalSections: number;
      series: { id: string }[];
    };
    expect(catalogBody.catalog.id).toBe('en');
    expect(catalogBody.catalog.links.self).toBe('/api/v1/sections/en');
    expect(catalogBody.series.map((s) => s.id)).toEqual(['upe', 'pfc']);
    expect(catalogBody.totalSeries).toBe(2);
    expect(catalogBody.totalSections).toBe(30);

    // GET /api/v1/sections/{catalog}/{series} — compact list payload without compatibleReportIds per item!
    const filterRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub?q=457x191&limit=3',
      ),
    );
    expect(filterRes.status).toBe(200);
    expect(filterRes.headers.get('cache-control')).toContain('s-maxage=86400');
    const filterBody = (await filterRes.json()) as {
      series: {
        catalog: string;
        id: string;
        compatibleReportIds: string[];
        links: { self: string; catalog: string };
      };
      matched: number;
      returned: number;
      sections: Record<string, unknown>[];
    };
    expect(filterBody.series.compatibleReportIds.length).toBeGreaterThan(0);
    expect(filterBody.series.links).toEqual({
      self: '/api/v1/sections/en/ub',
      catalog: '/api/v1/sections/en',
    });
    expect(filterBody.matched).toBeGreaterThanOrEqual(3);
    expect(filterBody.returned).toBe(3);
    for (const item of filterBody.sections) {
      expect('compatibleReportIds' in item).toBe(false);
    }
    expect(filterBody.sections[0]?.id).toContain('457x191');
    expect(
      (filterBody.sections[0]?.links as { self: string } | undefined)?.self,
    ).toMatch(/^\/api\/v1\/sections\/en\/ub\/457x191/);

    // GET /api/v1/sections/{catalog}/{series}/{id}
    const detailRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82',
      ),
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get('cache-control')).toContain('s-maxage=86400');
    const detail = (await detailRes.json()) as {
      section: {
        catalog: string;
        series: string;
        id: string;
        designation: string;
        shape: string;
        unitSystem: string;
        inputs: Record<string, number>;
        compatibleReportIds: string[];
      };
      links: {
        self: string;
        series: string;
        catalog: string;
        reports: {
          reportId: string;
          definition: string;
          calculate: string;
          calculateBatch: string;
          inputs: Record<string, number>;
        }[];
      };
    };
    expect(detail.section.catalog).toBe('en');
    expect(detail.section.id).toBe('457x191x82');
    expect(detail.section.designation).toBe('457x191x82 UB');
    expect(detail.section.inputs).toEqual({
      section_depth: 460.0,
      section_width: 191.3,
      web_thickness: 9.9,
      flange_thickness: 16.0,
      root_radius: 10.2,
    });
    expect(detail.links.self).toBe('/api/v1/sections/en/ub/457x191x82');
    expect(detail.links.series).toBe('/api/v1/sections/en/ub');
    expect(detail.links.catalog).toBe('/api/v1/sections/en');
    const beamLink = detail.links.reports.find(
      (r) => r.reportId === 'en1993-hot-formed-i-beam-check',
    );
    expect(beamLink?.calculate).toBe(
      '/api/v1/reports/en1993-hot-formed-i-beam-check/calculate',
    );
    expect(beamLink?.definition).toBe(
      '/api/v1/reports/en1993-hot-formed-i-beam-check/definition',
    );
    expect(beamLink?.inputs).toEqual(detail.section.inputs);

    // /api/sections* aliases emit successor-version Link headers across all 4 depths
    for (const path of [
      '/sections',
      '/sections/en',
      '/sections/en/hem',
      '/sections/en/hem/hem-200',
    ]) {
      const compatRes = await gateway.GET(
        new Request(`https://library.cs-object.com/api${path}`),
      );
      expect(compatRes.status, path).toBe(200);
      expect(compatRes.headers.get('link'), path).toContain(
        `<https://library.cs-object.com/api/v1${path}>; rel="successor-version"`,
      );
    }

    const compatDetailRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/sections/en/ub/457x191x82',
      ),
    );
    const compatDetail = (await compatDetailRes.json()) as {
      links: { self: string; reports: { calculate: string }[] };
    };
    expect(compatDetail.links.self).toBe('/api/sections/en/ub/457x191x82');
    expect(compatDetail.links.reports[0]?.calculate).toMatch(
      /^\/api\/reports\//,
    );
  });

  test('sections endpoints handle HEAD, OPTIONS, 405, 400 validation, and 404 errors cleanly', async () => {
    const headRes = await gateway.HEAD(
      new Request('https://library.cs-object.com/api/v1/sections/en/hem', {
        method: 'HEAD',
      }),
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const optRes = await gateway.OPTIONS(
      new Request('https://library.cs-object.com/api/v1/sections/en/ub', {
        method: 'OPTIONS',
      }),
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('allow')).toBe('GET, HEAD, OPTIONS');

    const postRes = await gateway.POST(
      new Request('https://library.cs-object.com/api/v1/sections', {
        method: 'POST',
      }),
    );
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get('allow')).toBe('GET, HEAD, OPTIONS');

    for (const badUrl of [
      'https://library.cs-object.com/api/v1/sections?catalog=bad',
      'https://library.cs-object.com/api/v1/sections?region=us',
      'https://library.cs-object.com/api/v1/sections?shape=bolts',
      'https://library.cs-object.com/api/v1/sections/en?region=invalid',
      'https://library.cs-object.com/api/v1/sections/en/ub?limit=',
      'https://library.cs-object.com/api/v1/sections/en/ub?limit=%20',
      'https://library.cs-object.com/api/v1/sections/en/ub?limit=0',
      'https://library.cs-object.com/api/v1/sections/en/ub?limit=501',
      'https://library.cs-object.com/api/v1/sections/en/ub?report_id=en1993-chs',
      'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82?report_id=en1993-chs',
      'https://library.cs-object.com/api/v1/sections/en/ub?report_id=',
      'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82?report_id=',
    ]) {
      const res = await gateway.GET(new Request(badUrl));
      expect(res.status, badUrl).toBe(400);
      expect(res.headers.get('content-type')).toBe(
        'application/problem+json; charset=utf-8',
      );
      const body = (await res.json()) as {
        code: string;
        error: string;
        resolution: string;
      };
      expect(body.code, badUrl).toBe('invalid_request');
      expect(body.resolution, badUrl).not.toContain('UTF-8 JSON');
      if (badUrl.includes('report_id=en1993-chs')) {
        expect(body.error, badUrl).toMatch(/^Query parameter "report_id"/u);
        expect(body.resolution, badUrl).toContain('report_id');
      }
    }

    const unknownCatalogRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/aisc'),
    );
    expect(unknownCatalogRes.status).toBe(404);
    expect(((await unknownCatalogRes.json()) as { code: string }).code).toBe(
      'section_catalog_not_found',
    );

    for (const unknownSeriesUrl of [
      'https://library.cs-object.com/api/v1/sections/en/nonexistent',
      'https://library.cs-object.com/api/v1/sections/en/iso_bolts',
      'https://library.cs-object.com/api/v1/sections/en/chs_hf',
      'https://library.cs-object.com/api/v1/sections/en/shs_hf',
      'https://library.cs-object.com/api/v1/sections/en/equal_angle',
      'https://library.cs-object.com/api/v1/sections/en/tee_ub',
    ]) {
      const res = await gateway.GET(new Request(unknownSeriesUrl));
      expect(res.status, unknownSeriesUrl).toBe(404);
      expect(((await res.json()) as { code: string }).code).toBe(
        'section_series_not_found',
      );
    }

    const unknownSectionRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub/999x999x9',
      ),
    );
    expect(unknownSectionRes.status).toBe(404);
    expect(((await unknownSectionRes.json()) as { code: string }).code).toBe(
      'section_not_found',
    );

    const tooDeepRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82/extra',
      ),
    );
    expect(tooDeepRes.status).toBe(404);

    for (const url of [
      'https://library.cs-object.com/api/v1/sections/en/ub?report_id=does-not-exist',
      'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82?report_id=does-not-exist',
    ]) {
      const res = await gateway.GET(new Request(url));
      expect(res.status, url).toBe(404);
      expect(res.headers.get('content-type')).toBe(
        'application/problem+json; charset=utf-8',
      );
      const body = (await res.json()) as { code: string };
      expect(body.code, url).toBe('report_not_found');
    }
  });

  test('100% compatibility matrix: every series x compatibleReportId (CEN + UK + detailing-fire) passes parseDevInputRequest', {
    timeout: 60_000,
  }, async () => {
    const python = resolvePython(libraryDir);
    const tempDir = mkdtempSync(join(tmpdir(), 'cso-section-rest-matrix-'));

    try {
      const calcsDst = join(tempDir, 'calculations');
      cpSync(join(libraryDir, 'calculations'), calcsDst, {
        recursive: true,
        filter: (p) =>
          !p.includes('__pycache__') && !p.includes('_cso_bindings'),
      });
      const bindRes = spawnSync(
        python,
        ['-m', 'cso_python', 'bindings', calcsDst],
        { encoding: 'utf8' },
      );
      expect(bindRes.status, bindRes.stderr || bindRes.stdout).toBe(0);

      const allReports = JSON.parse(
        readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
      ) as readonly ReportManifestRef[];
      const reportById = new Map(allReports.map((r) => [r.id, r]));

      const seriesList = listSectionSeries();
      expect(seriesList).toHaveLength(20);
      const neededReportIds = new Set<string>();
      for (const s of seriesList) {
        for (const rid of s.compatibleReportIds) {
          neededReportIds.add(rid);
        }
      }
      const reportRefs = Array.from(neededReportIds).map((id) => {
        const ref = reportById.get(id);
        if (!ref) throw new Error(`Missing report manifest entry for ${id}`);
        return ref;
      });
      const definitionsById = describeReportsBatch(python, tempDir, reportRefs);

      const representativeIdBySeries: Readonly<Record<string, string>> = {
        'chs-hf': '168.3x6.3',
        'chs-cf': '168.3x6',
        hem: 'hem-200',
        upe: 'upe-200',
      };

      let checkedPairs = 0;

      for (const summary of seriesList) {
        const entries = getSeriesSections(summary.catalog, summary.id);
        const sampleId =
          representativeIdBySeries[summary.id] ?? entries[0]?.id ?? '';
        const rawEntry = getSectionEntry(summary.catalog, summary.id, sampleId);
        expect(
          rawEntry,
          `${summary.catalog}/${summary.id}/${sampleId}`,
        ).toBeDefined();

        const unprojectedRes = await gateway.GET(
          new Request(
            `https://library.cs-object.com/api/v1/sections/${summary.catalog}/${summary.id}/${encodeURIComponent(sampleId)}`,
          ),
        );
        expect(unprojectedRes.status).toBe(200);
        const unprojected = (await unprojectedRes.json()) as {
          section: { inputs: Record<string, number> };
          links: {
            reports: {
              reportId: string;
              calculate: string;
              definition: string;
              inputs: Record<string, number>;
            }[];
          };
        };
        expect(unprojected.links.reports.map((r) => r.reportId)).toEqual(
          summary.compatibleReportIds,
        );
        for (const link of unprojected.links.reports) {
          const def = definitionsById.get(link.reportId);
          expect(def, `missing definition for ${link.reportId}`).toBeDefined();
          expect(() =>
            parseDevInputRequest(
              JSON.stringify({ inputs: link.inputs }),
              def as CalculationDefinition,
            ),
          ).not.toThrow();
          expect(link.inputs).toEqual(
            projectInputsForReport(
              rawEntry as SectionCatalogEntry,
              (def as CalculationDefinition).inputs.map((inp) => inp.name),
            ),
          );
        }

        for (const reportId of summary.compatibleReportIds) {
          const def = definitionsById.get(reportId) as CalculationDefinition;

          const detailRes = await gateway.GET(
            new Request(
              `https://library.cs-object.com/api/v1/sections/${summary.catalog}/${summary.id}/${encodeURIComponent(sampleId)}?report_id=${encodeURIComponent(reportId)}`,
            ),
          );
          expect(
            detailRes.status,
            `${summary.catalog}/${summary.id}/${sampleId}?report_id=${reportId}`,
          ).toBe(200);
          const detailBody = (await detailRes.json()) as {
            reportId: string;
            section: { inputs: Record<string, number> };
            links: {
              reports: {
                reportId: string;
                inputs: Record<string, number>;
              }[];
            };
          };
          expect(detailBody.reportId).toBe(reportId);
          expect(() =>
            parseDevInputRequest(
              JSON.stringify({ inputs: detailBody.section.inputs }),
              def,
            ),
          ).not.toThrow();
          for (const link of detailBody.links.reports) {
            const linkDef = definitionsById.get(
              link.reportId,
            ) as CalculationDefinition;
            expect(link.inputs).toEqual(
              projectInputsForReport(
                rawEntry as SectionCatalogEntry,
                linkDef.inputs.map((inp) => inp.name),
              ),
            );
            expect(() =>
              parseDevInputRequest(
                JSON.stringify({ inputs: link.inputs }),
                linkDef,
              ),
            ).not.toThrow();
          }

          const listRes = await gateway.GET(
            new Request(
              `https://library.cs-object.com/api/v1/sections/${summary.catalog}/${summary.id}?report_id=${encodeURIComponent(reportId)}&limit=3`,
            ),
          );
          expect(
            listRes.status,
            `${summary.catalog}/${summary.id}?report_id=${reportId}`,
          ).toBe(200);
          const listBody = (await listRes.json()) as {
            reportId: string;
            sections: Record<string, unknown>[];
          };
          expect(listBody.reportId).toBe(reportId);
          expect(listBody.sections.length).toBeGreaterThan(0);
          for (const item of listBody.sections) {
            expect('compatibleReportIds' in item).toBe(false);
            expect(() =>
              parseDevInputRequest(
                JSON.stringify({ inputs: item.inputs }),
                def,
              ),
            ).not.toThrow();
          }
          checkedPairs += 1;
        }
      }

      expect(checkedPairs).toBeGreaterThanOrEqual(200);

      // Explicit dynamic projection checks for narrower CHS schemas (both en1993-chs and en1993-chs-detailing-fire)
      for (const reportId of ['en1993-chs', 'en1993-chs-detailing-fire']) {
        const chsProj = (await (
          await gateway.GET(
            new Request(
              `https://library.cs-object.com/api/v1/sections/en/chs-hf/168.3x6.3?report_id=${reportId}`,
            ),
          )
        ).json()) as {
          reportId: string;
          section: { inputs: Record<string, number> };
          links: {
            reports: { reportId: string; inputs: Record<string, number> }[];
          };
        };
        expect(chsProj.reportId).toBe(reportId);
        expect(chsProj.section.inputs).toEqual({
          outside_diameter: 168.3,
          wall_thickness: 6.3,
        });
        expect(
          chsProj.links.reports.find((r) => r.reportId === reportId)?.inputs,
        ).toEqual({ outside_diameter: 168.3, wall_thickness: 6.3 });
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('OpenAPI 3.1 spec and site docs publish all 4 Option A endpoints with clean CEN wording', async () => {
    const specRes = site.GET(
      new Request('https://library.cs-object.com/openapi.json'),
    );
    expect(specRes.status).toBe(200);
    const specText = await specRes.text();
    expect(specText).not.toContain('Layer C');
    expect(specText).not.toContain('BS EN');
    expect(specText).not.toContain('BS 4-1');
    expect(specText).not.toContain('iso_bolts');

    const spec = JSON.parse(specText) as ReturnType<typeof buildOpenApiSpec>;
    expect(spec.paths['/api/v1/sections']?.get?.operationId).toBe(
      'listSectionSeries',
    );
    expect(spec.paths['/api/v1/sections/{catalog}']?.get?.operationId).toBe(
      'getSectionCatalog',
    );
    expect(
      spec.paths['/api/v1/sections/{catalog}/{series}']?.get?.operationId,
    ).toBe('listSectionsInSeries');
    expect(
      spec.paths['/api/v1/sections/{catalog}/{series}/{id}']?.get?.operationId,
    ).toBe('getSection');

    expect(spec.components.parameters.SectionCatalog?.name).toBe('catalog');
    expect(spec.components.parameters.SectionSeries?.name).toBe('series');
    expect(spec.components.parameters.SectionRegion?.name).toBe('region');
    expect(spec.components.parameters.SectionShape?.name).toBe('shape');
    expect(spec.components.parameters.SectionQuery?.name).toBe('q');
    expect(spec.components.parameters.SectionLimit?.name).toBe('limit');
    expect(spec.components.parameters.SectionReportId?.name).toBe('report_id');
    expect(spec.components.schemas.SectionListEntry.required).not.toContain(
      'compatibleReportIds',
    );
    expect(spec.components.schemas.SectionDetailResponse.required).toContain(
      'section',
    );
    expect(
      spec.components.schemas.SectionDetailResponse.properties.links.properties
        .reports.items.required,
    ).toEqual(
      expect.arrayContaining(['reportId', 'definition', 'calculate', 'inputs']),
    );

    const docsMd = await site
      .GET(new Request('https://library.cs-object.com/docs.md'))
      .text();
    expect(docsMd).toContain('/api/v1/sections/{catalog}');
    expect(docsMd).toContain('/api/v1/sections/{catalog}/{series}');
    expect(docsMd).toContain('/api/v1/sections/{catalog}/{series}/{id}');
    expect(docsMd).toContain('?report_id=');
    expect(docsMd).toContain('cso_list_section_series');
    expect(docsMd).toContain('cso_search_sections');
    expect(docsMd).toContain('section_catalog_not_found');
    expect(docsMd).toContain('section_series_not_found');
    expect(docsMd).toContain('section_not_found');
    expect(docsMd).toContain('/sections*');
    expect(docsMd).not.toContain('ISO bolt');

    const docsHtml = await site
      .GET(
        new Request('https://library.cs-object.com/docs', {
          headers: { Accept: 'text/html' },
        }),
      )
      .text();
    expect(docsHtml).toContain('/api/v1/sections/{catalog}/{series}');
    expect(docsHtml).toContain('?report_id=');
    expect(docsHtml).toContain('section_catalog_not_found');
    expect(docsHtml).toContain('section_series_not_found');
    expect(docsHtml).toContain('section_not_found');
    expect(docsHtml).toContain('/sections*');

    const llms = await site
      .GET(new Request('https://library.cs-object.com/llms.txt'))
      .text();
    expect(llms).toContain('https://library.cs-object.com/api/v1/sections');
    expect(llms).toContain('/api/v1/sections/{catalog}/{series}');
    expect(llms).toContain('HEM, UPE');
    expect(llms).not.toContain('ISO bolts');
  });
});

describe('4. MCP section lookup tools and cso://sections resource', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  function rpcPost(body: unknown) {
    return mcp.POST(
      new Request('https://library.cs-object.com/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
      }),
    );
  }

  test('cso_list_section_series and cso_search_sections filter by catalog/region/shape and project report inputs dynamically', async () => {
    const seriesRes = await rpcPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'cso_list_section_series',
        arguments: { catalog: 'en', shape: 'hot_rolled_i' },
      },
    });
    const seriesBody = (await seriesRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          total_catalogs: number;
          total_series: number;
          total_sections: number;
          matched: number;
          catalogs: { id: string }[];
          series: { id: string }[];
        };
      };
    };
    expect(seriesBody.result.isError).toBe(false);
    expect(seriesBody.result.structuredContent.total_catalogs).toBe(1);
    expect(seriesBody.result.structuredContent.total_series).toBe(20);
    expect(seriesBody.result.structuredContent.total_sections).toBe(975);
    expect(
      seriesBody.result.structuredContent.catalogs.map((c) => c.id),
    ).toEqual(['en']);
    expect(seriesBody.result.structuredContent.series.map((s) => s.id)).toEqual(
      ['ipe', 'hea', 'heb', 'hem', 'ub', 'uc', 'ubp'],
    );

    const ukSeriesRes = await rpcPost({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'cso_list_section_series',
        arguments: { region: 'uk', shape: 'pfc' },
      },
    });
    const ukSeriesBody = (await ukSeriesRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { series: { id: string }[] };
      };
    };
    expect(ukSeriesBody.result.isError).toBe(false);
    expect(
      ukSeriesBody.result.structuredContent.series.map((s) => s.id),
    ).toEqual(['pfc']);

    const searchRes = await rpcPost({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          catalog: 'en',
          series: 'hem',
          min_depth: 200,
          max_depth: 300,
          limit: 10,
        },
      },
    });
    const searchBody = (await searchRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          matched: number;
          returned: number;
          sections: SectionCatalogEntry[];
        };
      };
    };
    expect(searchBody.result.isError).toBe(false);
    expect(searchBody.result.structuredContent.matched).toBeGreaterThan(0);
    for (const entry of searchBody.result.structuredContent.sections) {
      expect(entry.catalog).toBe('en');
      expect(entry.series).toBe('hem');
      expect(entry.inputs.section_depth).toBeGreaterThanOrEqual(200);
      expect(entry.inputs.section_depth).toBeLessThanOrEqual(300);
    }

    const chsProjRes = await rpcPost({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          catalog: 'en',
          series: 'chs-cf',
          query: '168.3x6',
          report_id: 'en1993-chs',
        },
      },
    });
    const chsProjBody = (await chsProjRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { sections: SectionCatalogEntry[] };
      };
    };
    expect(chsProjBody.result.isError).toBe(false);
    expect(chsProjBody.result.structuredContent.sections[0]?.inputs).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.0,
    });

    const chsFireProjRes = await rpcPost({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          series: 'chs-hf',
          query: '168.3x6.3',
          report_id: 'en1993-chs-detailing-fire',
        },
      },
    });
    const chsFireProjBody = (await chsFireProjRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { sections: SectionCatalogEntry[] };
      };
    };
    expect(chsFireProjBody.result.isError).toBe(false);
    expect(
      chsFireProjBody.result.structuredContent.sections[0]?.inputs,
    ).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
    });

    const shsWidthSearchRes = await rpcPost({
      jsonrpc: '2.0',
      id: 41,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          series: 'shs-hf',
          min_width: 100,
          max_width: 150,
          limit: 100,
        },
      },
    });
    const shsWidthSearchBody = (await shsWidthSearchRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          matched: number;
          returned: number;
          sections: SectionCatalogEntry[];
        };
      };
    };
    expect(shsWidthSearchBody.result.isError).toBe(false);
    expect(shsWidthSearchBody.result.structuredContent.matched).toBe(20);
    expect(shsWidthSearchBody.result.structuredContent.returned).toBe(20);

    const badListCatalogRes = await rpcPost({
      jsonrpc: '2.0',
      id: 50,
      method: 'tools/call',
      params: {
        name: 'cso_list_section_series',
        arguments: { catalog: 'unknown_catalog' },
      },
    });
    const badListCatalogBody = (await badListCatalogRes.json()) as {
      result: { isError: boolean; structuredContent: { code: string } };
    };
    expect(badListCatalogBody.result.isError).toBe(true);
    expect(badListCatalogBody.result.structuredContent.code).toBe(
      'section_catalog_not_found',
    );

    const emptyStandardListRes = await rpcPost({
      jsonrpc: '2.0',
      id: 51,
      method: 'tools/call',
      params: {
        name: 'cso_list_section_series',
        arguments: { standard: 'NONEXISTENT_STD' },
      },
    });
    const emptyStandardListBody = (await emptyStandardListRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          matched: number;
          catalogs: { id: string }[];
          series: { id: string }[];
        };
      };
    };
    expect(emptyStandardListBody.result.isError).toBe(false);
    expect(emptyStandardListBody.result.structuredContent.matched).toBe(0);
    expect(emptyStandardListBody.result.structuredContent.catalogs).toEqual([]);
    expect(emptyStandardListBody.result.structuredContent.series).toEqual([]);

    for (const badReportId of ['', '   ', 123, null]) {
      const badReportIdRes = await rpcPost({
        jsonrpc: '2.0',
        id: 52,
        method: 'tools/call',
        params: {
          name: 'cso_search_sections',
          arguments: { series: 'ipe', report_id: badReportId },
        },
      });
      const badReportIdBody = (await badReportIdRes.json()) as {
        result: {
          isError: boolean;
          structuredContent: { status: number; code: string };
        };
      };
      expect(badReportIdBody.result.isError).toBe(true);
      expect(badReportIdBody.result.structuredContent.status).toBe(400);
      expect(badReportIdBody.result.structuredContent.code).toBe(
        'invalid_request',
      );
    }

    const badCatalogRes = await rpcPost({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: { catalog: 'unknown_catalog' },
      },
    });
    const badCatalogBody = (await badCatalogRes.json()) as {
      result: { isError: boolean; structuredContent: { code: string } };
    };
    expect(badCatalogBody.result.isError).toBe(true);
    expect(badCatalogBody.result.structuredContent.code).toBe(
      'section_catalog_not_found',
    );

    const badSeriesRes = await rpcPost({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: { series: 'iso_bolts' },
      },
    });
    const badSeriesBody = (await badSeriesRes.json()) as {
      result: { isError: boolean; structuredContent: { code: string } };
    };
    expect(badSeriesBody.result.isError).toBe(true);
    expect(badSeriesBody.result.structuredContent.code).toBe(
      'section_series_not_found',
    );

    const resourceRes = await rpcPost({
      jsonrpc: '2.0',
      id: 7,
      method: 'resources/read',
      params: { uri: 'cso://sections' },
    });
    const resourceBody = (await resourceRes.json()) as {
      result: { contents: { uri: string; text: string }[] };
    };
    expect(resourceBody.result.contents[0]?.uri).toBe('cso://sections');
    const parsedResource = JSON.parse(
      resourceBody.result.contents[0]?.text ?? '{}',
    ) as {
      totalCatalogs: number;
      totalSeries: number;
      totalSections: number;
      catalogs: { id: string; links: { self: string } }[];
      series: { catalog: string; id: string; links: { self: string } }[];
    };
    expect(parsedResource.totalCatalogs).toBe(1);
    expect(parsedResource.totalSeries).toBe(20);
    expect(parsedResource.totalSections).toBe(975);
    expect(parsedResource.catalogs[0]?.links.self).toBe('/api/v1/sections/en');
    expect(parsedResource.series[0]?.links.self).toBe(
      '/api/v1/sections/en/ipe',
    );
  });
});
