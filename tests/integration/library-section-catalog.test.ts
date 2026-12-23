import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import type { buildOpenApiSpec } from '../../library/api/_lib/openapi.ts';
import { resetRateLimiter } from '../../library/api/_lib/rate-limit.ts';
import * as gateway from '../../library/api/gateway.ts';
import * as mcp from '../../library/api/mcp.ts';
import * as site from '../../library/api/site.ts';
import {
  getAllSections,
  getSectionEntry,
  getSeriesSections,
  getTotalSectionCount,
  listSectionSeries,
  projectInputsForReport,
  SECTION_SERIES_IDS,
  type SectionCatalogEntry,
  SectionEntrySchema,
  SectionSeriesSummarySchema,
} from '../../library/catalog/index.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');
const catalogDir = join(libraryDir, 'catalog');

function collectTextFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTextFiles(full));
    } else if (
      entry.name.endsWith('.ts') ||
      entry.name.endsWith('.md') ||
      entry.name.endsWith('.json')
    ) {
      out.push(full);
    }
  }
  return out.sort();
}

const DISALLOWED_PATTERNS: readonly {
  readonly label: string;
  readonly regex: RegExp;
}[] = [
  {
    label: 'term-1',
    regex: new RegExp(`\\b${['blue', 'book'].join('\\s+')}\\b`, 'i'),
  },
  { label: 'term-2', regex: new RegExp(['blue', 'book'].join('-'), 'i') },
  { label: 'term-3', regex: new RegExp(['blue', 'book'].join('_'), 'i') },
  {
    label: 'term-4',
    regex: new RegExp(`\\b${['steel', 'for', 'life'].join('\\s+')}\\b`, 'i'),
  },
  {
    label: 'term-5',
    regex: new RegExp(`\\b${['sci', 'p363'].join('[\\s-]?')}\\b`, 'i'),
  },
  {
    label: 'term-6',
    regex: new RegExp(`\\b${['sci', 'p202'].join('[\\s-]?')}\\b`, 'i'),
  },
  {
    label: 'term-7',
    regex: new RegExp(`\\b${['bs', '5950'].join('\\s*')}\\b`, 'i'),
  },
];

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
  if (EN10365_NOMINAL_MASS_KG_M[entry.id] !== undefined) {
    return { mass: EN10365_NOMINAL_MASS_KG_M[entry.id], tolerance: 0.015 };
  }
  if (
    entry.series === 'ub' ||
    entry.series === 'uc' ||
    entry.series === 'ubp' ||
    entry.series === 'tee_ub' ||
    entry.series === 'tee_uc'
  ) {
    return { mass: Number(entry.id.split('x')[2]), tolerance: 0.015 };
  }
  if (entry.series === 'chs_hf' || entry.series === 'chs_cf') {
    const d = inp.outside_diameter;
    const t = inp.wall_thickness;
    return {
      mass: (Math.PI * t * (d - t) * 7850) / 1e6,
      tolerance: 0.005,
    };
  }
  if (entry.series === 'shs_hf' || entry.series === 'shs_cf') {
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
      tolerance: 0.005,
    };
  }
  if (entry.series === 'rhs_hf' || entry.series === 'rhs_cf') {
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
      tolerance: 0.005,
    };
  }
  if (entry.series === 'ehs_hf') {
    const h = inp.major_outer_diameter;
    const b = inp.minor_outer_diameter;
    const t = inp.wall_thickness;
    return {
      mass: ((Math.PI / 4) * (h * b - (h - 2 * t) * (b - 2 * t)) * 7850) / 1e6,
      tolerance: 0.005,
    };
  }
  if (entry.series === 'equal_angle') {
    const h = inp.side_length;
    const t = inp.thickness;
    const r1 = inp.root_radius;
    const r2 = inp.toe_radius;
    return {
      mass:
        (((2 * h - t) * t + (1 - Math.PI / 4) * (r1 ** 2 - 2 * r2 ** 2)) *
          7850) /
        1e6,
      tolerance: 0.005,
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
    tolerance: 0.005,
  };
}

describe('1. Section catalog schema, provenance, and clean-room hygiene', () => {
  test('all 19 series and entries validate strictly with unique IDs and nominal geometric inputs only', () => {
    const seriesList = listSectionSeries();
    expect(seriesList.map((s) => s.id)).toEqual([...SECTION_SERIES_IDS]);

    const reports = JSON.parse(
      readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
    ) as readonly { readonly id: string }[];
    const knownReportIds = new Set(reports.map((r) => r.id));

    let counted = 0;
    for (const summary of seriesList) {
      SectionSeriesSummarySchema.parse(summary);
      const entries = getSeriesSections(summary.id);
      expect(entries.length).toBe(summary.count);
      counted += entries.length;

      const seenIds = new Set<string>();
      for (const entry of entries) {
        SectionEntrySchema.parse(entry);
        expect(seenIds.has(entry.id)).toBe(false);
        seenIds.add(entry.id);
        expect(entry.series).toBe(summary.id);
        expect(entry.profile).toBe(summary.profile);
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

    expect(counted).toBe(getTotalSectionCount());
    expect(getSeriesSections('ub').length).toBeGreaterThanOrEqual(50);

    const ub = getSeriesSections('ub');
    const teeUb = getSeriesSections('tee_ub');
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

    const uc = getSeriesSections('uc');
    const teeUc = getSeriesSections('tee_uc');
    expect(teeUc.length).toBe(uc.length);
  });

  test('nominal dimensions match BS EN 10056-1 Table 2 unequal angle radii and BS 4-1 1016x305x415 UB depth', () => {
    const ua10 = getSectionEntry('unequal_angle', '150x75x10');
    expect(ua10?.inputs).toEqual({
      long_leg: 150,
      short_leg: 75,
      thickness: 10,
      root_radius: 12.0,
      toe_radius: 6.0,
    });

    const ua12 = getSectionEntry('unequal_angle', '150x75x12');
    expect(ua12?.inputs).toEqual({
      long_leg: 150,
      short_leg: 75,
      thickness: 12,
      root_radius: 12.0,
      toe_radius: 6.0,
    });

    const ua15 = getSectionEntry('unequal_angle', '150x75x15');
    expect(ua15?.inputs).toEqual({
      long_leg: 150,
      short_leg: 75,
      thickness: 15,
      root_radius: 11.0,
      toe_radius: 5.5,
    });

    const ub415 = getSectionEntry('ub', '1016x305x415');
    expect(ub415?.inputs).toEqual({
      section_depth: 1020.0,
      section_width: 304.0,
      web_thickness: 26.0,
      flange_thickness: 46.0,
      root_radius: 30.0,
    });
    expect(
      (ub415?.inputs.section_depth ?? 0) -
        2 * (ub415?.inputs.flange_thickness ?? 0),
    ).toBeCloseTo(928.0, 6);

    const teeUb415 = getSectionEntry('tee_ub', '305x508x207.5');
    expect(teeUb415?.inputs.section_depth).toBe(510.0);
  });

  test('PROVENANCE.md documents clean-room standards and library/catalog has zero disallowed branding terms', () => {
    const provenancePath = join(catalogDir, 'PROVENANCE.md');
    expect(existsSync(provenancePath)).toBe(true);
    const provenance = readFileSync(provenancePath, 'utf8');
    for (const token of [
      'Apache License 2.0',
      'EN 10365',
      'EN 10056-1',
      'EN 10210-2',
      'EN 10219-2',
      'BS 4-1',
      'ISO 4014',
      'ISO 898-1',
    ]) {
      expect(provenance).toContain(token);
    }

    const files = collectTextFiles(catalogDir);
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const filePath of files) {
      const content = readFileSync(filePath, 'utf8');
      for (const { label, regex } of DISALLOWED_PATTERNS) {
        expect(regex.test(filePath), `${filePath} path matched ${label}`).toBe(
          false,
        );
        expect(
          regex.test(content),
          `${filePath} content matched ${label}`,
        ).toBe(false);
      }
    }
  });
});

describe('2. Deterministic Python verification of every catalog section', () => {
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

      const profileSources: Readonly<Record<string, string>> = {
        hot_rolled_i: join(
          calcsDst,
          'steel/en1993/hot_rolled_i/properties.cso.py',
        ),
        pfc: join(calcsDst, 'steel/en1993/pfc/properties.cso.py'),
        equal_leg_angle: join(
          calcsDst,
          'steel/en1993/equal_leg_angle/properties.cso.py',
        ),
        unequal_angle: join(
          calcsDst,
          'steel/en1993/unequal_angle/properties.cso.py',
        ),
        tee_split_from_i: join(
          calcsDst,
          'steel/en1993/tee_split_from_i/properties.cso.py',
        ),
        chs: join(calcsDst, 'steel/en1993/chs/properties.cso.py'),
        shs: join(calcsDst, 'steel/en1993/shs/properties.cso.py'),
        rhs: join(calcsDst, 'steel/en1993/rhs/properties.cso.py'),
        ehs: join(calcsDst, 'steel/en1993/ehs/properties.cso.py'),
      };

      const allSections = getAllSections();
      const byProfile = new Map<string, SectionCatalogEntry[]>();
      for (const entry of allSections) {
        const list = byProfile.get(entry.profile) ?? [];
        list.push(entry);
        byProfile.set(entry.profile, list);
      }

      let verifiedCount = 0;

      for (const [profile, entries] of byProfile) {
        if (profile === 'bolts') {
          const npSrc = join(
            calcsDst,
            'shared/en1993/connections/bolt_nonpreloaded.cso.py',
          );
          const preSrc = join(
            calcsDst,
            'shared/en1993/connections/bolt_preloaded.cso.py',
          );
          const npDef = describeCalc(python, npSrc);
          const preDef = describeCalc(python, preSrc);

          const npRows = entries.map((entry) => {
            const d0 = entry.inputs.hole_diameter;
            return {
              ...entry.inputs,
              end_distance: Math.ceil(1.5 * d0),
              edge_distance: Math.ceil(1.5 * d0),
              spacing_parallel: Math.ceil(2.5 * d0),
              spacing_perpendicular: Math.ceil(2.5 * d0),
            };
          });
          const preRows = entries.map((entry) =>
            projectInputsForReport(entry, 'en1993-bolt-preloaded'),
          );

          const npRes = await executeDevBatch({
            sourcePath: npSrc,
            functionName: 'calculate',
            definition: npDef,
            request: parseDevBatchRequest(
              JSON.stringify({ rows: npRows }),
              npDef,
            ),
          });
          expect(npRes.errors).toEqual([]);
          expect(npRes.summary.succeeded).toBe(entries.length);
          expect(npRes.summary.verification.status).toBe('passed');

          const preRes = await executeDevBatch({
            sourcePath: preSrc,
            functionName: 'calculate',
            definition: preDef,
            request: parseDevBatchRequest(
              JSON.stringify({ rows: preRows }),
              preDef,
            ),
          });
          expect(preRes.errors).toEqual([]);
          expect(preRes.summary.succeeded).toBe(entries.length);
          expect(preRes.summary.verification.status).toBe('passed');
          verifiedCount += entries.length;
          continue;
        }

        const src = profileSources[profile];
        expect(src, `missing properties source for ${profile}`).toBeDefined();
        const def = describeCalc(python, src, calcsDst);
        const rows = entries.map((entry) =>
          profile === 'chs'
            ? projectInputsForReport(entry, 'en1993-chs')
            : entry.inputs,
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
        expect(res.errors, `${profile} batch errors`).toEqual([]);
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
            `${entry.series}/${entry.id}: calc=${calcMass} vs nominal=${expectedMass}`,
          ).toBeLessThanOrEqual(tolerance);
        }
        verifiedCount += entries.length;
      }

      const chsEffSrc = join(
        calcsDst,
        'steel/en1993/chs/effective_compression.cso.py',
      );
      const chsEffDef = describeCalc(python, chsEffSrc, calcsDst);
      const chsAll = [
        ...getSeriesSections('chs_hf'),
        ...getSeriesSections('chs_cf'),
      ];
      const chsEffRes = await executeDevBatch({
        sourcePath: chsEffSrc,
        functionName: 'calculate',
        projectRoot: calcsDst,
        definition: chsEffDef,
        request: parseDevBatchRequest(
          JSON.stringify({
            rows: chsAll.map((entry) => entry.inputs),
            outputs: ['area', 'section_class'],
          }),
          chsEffDef,
        ),
      });
      expect(chsEffRes.errors).toEqual([]);
      expect(chsEffRes.summary.succeeded).toBe(chsAll.length);
      expect(chsEffRes.summary.verification.status).toBe('passed');

      expect(verifiedCount).toBe(allSections.length);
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

describe('3. REST /api/v1/sections endpoints, OpenAPI 3.1, and docs', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  test('GET /api/v1 and /api directories advertise section routes', async () => {
    const v1Dir = (await (
      await gateway.GET(
        new Request(
          'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/',
        ),
      )
    ).json()) as { routes: Record<string, string> };
    expect(v1Dir.routes.sections).toBe('/api/v1/sections');
    expect(v1Dir.routes.sectionSeries).toBe('/api/v1/sections/:series');
    expect(v1Dir.routes.section).toBe('/api/v1/sections/:series/:id');

    const compatDir = (await (
      await gateway.GET(
        new Request('https://library.cs-object.com/api/gateway?__route=/'),
      )
    ).json()) as { routes: Record<string, string> };
    expect(compatDir.routes.sections).toBe('/api/sections');
    expect(compatDir.routes.sectionSeries).toBe('/api/sections/:series');
    expect(compatDir.routes.section).toBe('/api/sections/:series/:id');
  });

  test('GET /api/v1/sections, /{series}, and /{series}/{id} serve edge-cached payloads and /api/* aliases', async () => {
    const listRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections'),
    );
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('api-version')).toBe('1');
    expect(listRes.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(listRes.headers.get('ratelimit-policy')).toContain('"public-api"');
    expect(listRes.headers.get('ratelimit-remaining')).toBeNull();
    const listBody = (await listRes.json()) as {
      totalSeries: number;
      totalSections: number;
      series: {
        id: string;
        count: number;
        compatibleReportIds: string[];
        links: { self: string };
      }[];
    };
    expect(listBody.totalSeries).toBe(SECTION_SERIES_IDS.length);
    expect(listBody.totalSections).toBe(getTotalSectionCount());
    const ubSeries = listBody.series.find((s) => s.id === 'ub');
    expect(ubSeries?.links.self).toBe('/api/v1/sections/ub');
    expect(ubSeries?.compatibleReportIds).toContain(
      'en1993-hot-formed-i-beam-check',
    );

    const filterRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/ub?q=457x191&limit=3',
      ),
    );
    expect(filterRes.status).toBe(200);
    expect(filterRes.headers.get('cache-control')).toContain('s-maxage=86400');
    const filterBody = (await filterRes.json()) as {
      matched: number;
      returned: number;
      sections: { id: string; designation: string; links: { self: string } }[];
    };
    expect(filterBody.matched).toBeGreaterThanOrEqual(3);
    expect(filterBody.returned).toBe(3);
    expect(filterBody.sections[0]?.id).toContain('457x191');
    expect(filterBody.sections[0]?.links.self).toMatch(
      /^\/api\/v1\/sections\/ub\/457x191/,
    );

    const detailRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/ub/457x191x82',
      ),
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get('cache-control')).toContain('s-maxage=86400');
    const detail = (await detailRes.json()) as {
      id: string;
      designation: string;
      inputs: Record<string, number>;
      compatibleReportIds: string[];
      links: {
        self: string;
        series: string;
        reports: {
          id: string;
          calculate: string;
          calculateBatch: string;
          inputs: Record<string, number>;
        }[];
      };
    };
    expect(detail.id).toBe('457x191x82');
    expect(detail.designation).toBe('457x191x82 UB');
    expect(detail.inputs).toEqual({
      section_depth: 460.0,
      section_width: 191.3,
      web_thickness: 9.9,
      flange_thickness: 16.0,
      root_radius: 10.2,
    });
    expect(detail.links.self).toBe('/api/v1/sections/ub/457x191x82');
    expect(detail.links.series).toBe('/api/v1/sections/ub');
    const beamLink = detail.links.reports.find(
      (r) => r.id === 'en1993-hot-formed-i-beam-check',
    );
    expect(beamLink?.calculate).toBe(
      '/api/v1/reports/en1993-hot-formed-i-beam-check/calculate',
    );
    expect(beamLink?.inputs).toEqual(detail.inputs);

    const compatDetailRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/sections/ub/457x191x82'),
    );
    expect(compatDetailRes.status).toBe(200);
    expect(compatDetailRes.headers.get('link')).toContain(
      '<https://library.cs-object.com/api/v1/sections/ub/457x191x82>; rel="successor-version"',
    );
    const compatDetail = (await compatDetailRes.json()) as {
      links: { self: string; reports: { calculate: string }[] };
    };
    expect(compatDetail.links.self).toBe('/api/sections/ub/457x191x82');
    expect(compatDetail.links.reports[0]?.calculate).toMatch(
      /^\/api\/reports\//,
    );
  });

  test('sections endpoints handle HEAD, OPTIONS, 405, 400 invalid limit, and 404 errors cleanly', async () => {
    const headRes = await gateway.HEAD(
      new Request('https://library.cs-object.com/api/v1/sections', {
        method: 'HEAD',
      }),
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const optRes = await gateway.OPTIONS(
      new Request('https://library.cs-object.com/api/v1/sections/ub', {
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

    const badLimitRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/ub?limit=0'),
    );
    expect(badLimitRes.status).toBe(400);
    const badLimit = (await badLimitRes.json()) as { code: string };
    expect(badLimit.code).toBe('invalid_request');

    const unknownSeriesRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/nonexistent'),
    );
    expect(unknownSeriesRes.status).toBe(404);
    const unknownSeries = (await unknownSeriesRes.json()) as { code: string };
    expect(unknownSeries.code).toBe('section_series_not_found');

    const unknownSectionRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/ub/999x999x9'),
    );
    expect(unknownSectionRes.status).toBe(404);
    const unknownSection = (await unknownSectionRes.json()) as { code: string };
    expect(unknownSection.code).toBe('section_not_found');

    for (const url of [
      'https://library.cs-object.com/api/v1/sections/ub?report_id=does-not-exist',
      'https://library.cs-object.com/api/v1/sections/ub/457x191x82?report_id=does-not-exist',
    ]) {
      const res = await gateway.GET(new Request(url));
      expect(res.status, url).toBe(404);
      expect(res.headers.get('content-type')).toBe(
        'application/problem+json; charset=utf-8',
      );
      const body = (await res.json()) as { code: string };
      expect(body.code, url).toBe('report_not_found');
    }

    for (const url of [
      'https://library.cs-object.com/api/v1/sections/ub?report_id=en1993-chs',
      'https://library.cs-object.com/api/v1/sections/ub/457x191x82?report_id=en1993-chs',
      'https://library.cs-object.com/api/v1/sections/ub?report_id=',
      'https://library.cs-object.com/api/v1/sections/ub/457x191x82?report_id=',
    ]) {
      const res = await gateway.GET(new Request(url));
      expect(res.status, url).toBe(400);
      expect(res.headers.get('content-type')).toBe(
        'application/problem+json; charset=utf-8',
      );
      const body = (await res.json()) as { code: string };
      expect(body.code, url).toBe('invalid_request');
    }
  });

  test('every series x compatibleReportId passes parseDevInputRequest via ?report_id= and links.reports[].inputs', {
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
        chs_hf: '168.3x6.3',
        chs_cf: '168.3x6',
        iso_bolts: 'm20',
      };

      let checkedPairs = 0;

      for (const summary of seriesList) {
        const entries = getSeriesSections(summary.id);
        const sampleId =
          representativeIdBySeries[summary.id] ?? entries[0]?.id ?? '';
        const rawEntry = getSectionEntry(summary.id, sampleId);
        expect(rawEntry, `${summary.id}/${sampleId}`).toBeDefined();

        const unprojectedRes = await gateway.GET(
          new Request(
            `https://library.cs-object.com/api/v1/sections/${summary.id}/${encodeURIComponent(sampleId)}`,
          ),
        );
        expect(unprojectedRes.status).toBe(200);
        const unprojected = (await unprojectedRes.json()) as {
          notes?: string;
          inputs: Record<string, number>;
          links: {
            reports: {
              id: string;
              calculate: string;
              inputs: Record<string, number>;
            }[];
          };
        };
        if (summary.notes) {
          expect(unprojected.notes).toBe(summary.notes);
        } else {
          expect(unprojected.notes).toBeUndefined();
        }
        expect(unprojected.links.reports.map((r) => r.id)).toEqual(
          summary.compatibleReportIds,
        );
        for (const link of unprojected.links.reports) {
          const def = definitionsById.get(link.id);
          expect(def, `missing definition for ${link.id}`).toBeDefined();
          expect(() =>
            parseDevInputRequest(
              JSON.stringify({ inputs: link.inputs }),
              def as CalculationDefinition,
            ),
          ).not.toThrow();
          expect(link.inputs).toEqual(
            projectInputsForReport(rawEntry as SectionCatalogEntry, link.id),
          );
        }

        for (const reportId of summary.compatibleReportIds) {
          const def = definitionsById.get(reportId) as CalculationDefinition;

          const detailRes = await gateway.GET(
            new Request(
              `https://library.cs-object.com/api/v1/sections/${summary.id}/${encodeURIComponent(sampleId)}?report_id=${encodeURIComponent(reportId)}`,
            ),
          );
          expect(
            detailRes.status,
            `${summary.id}/${sampleId}?report_id=${reportId}`,
          ).toBe(200);
          const detailBody = (await detailRes.json()) as {
            reportId: string;
            notes?: string;
            inputs: Record<string, number>;
            links: {
              reports: {
                id: string;
                inputs: Record<string, number>;
              }[];
            };
          };
          expect(detailBody.reportId).toBe(reportId);
          expect(() =>
            parseDevInputRequest(
              JSON.stringify({ inputs: detailBody.inputs }),
              def,
            ),
          ).not.toThrow();
          // Projecting top-level inputs must never strip sibling links.reports[].inputs
          for (const link of detailBody.links.reports) {
            const linkDef = definitionsById.get(
              link.id,
            ) as CalculationDefinition;
            expect(link.inputs).toEqual(
              projectInputsForReport(rawEntry as SectionCatalogEntry, link.id),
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
              `https://library.cs-object.com/api/v1/sections/${summary.id}?report_id=${encodeURIComponent(reportId)}&limit=3`,
            ),
          );
          expect(listRes.status, `${summary.id}?report_id=${reportId}`).toBe(
            200,
          );
          const listBody = (await listRes.json()) as {
            reportId: string;
            sections: { id: string; inputs: Record<string, number> }[];
          };
          expect(listBody.reportId).toBe(reportId);
          expect(listBody.sections.length).toBeGreaterThan(0);
          for (const item of listBody.sections) {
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

      expect(checkedPairs).toBeGreaterThanOrEqual(40);

      // Explicit projection checks for previously failing narrower schemas
      const chsHfProj = (await (
        await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/sections/chs_hf/168.3x6.3?report_id=en1993-chs',
          ),
        )
      ).json()) as {
        reportId: string;
        notes?: string;
        inputs: Record<string, number>;
        links: { reports: { id: string; inputs: Record<string, number> }[] };
      };
      expect(chsHfProj.reportId).toBe('en1993-chs');
      expect(chsHfProj.inputs).toEqual({
        outside_diameter: 168.3,
        wall_thickness: 6.3,
      });
      expect(chsHfProj.notes).toContain('en1993-chs');
      expect(
        chsHfProj.links.reports.find((r) => r.id === 'en1993-chs')?.inputs,
      ).toEqual({ outside_diameter: 168.3, wall_thickness: 6.3 });

      const chsCfProj = (await (
        await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/sections/chs_cf/168.3x6?report_id=en1993-chs',
          ),
        )
      ).json()) as {
        inputs: Record<string, number>;
        notes?: string;
      };
      expect(chsCfProj.inputs).toEqual({
        outside_diameter: 168.3,
        wall_thickness: 6.0,
      });
      expect(chsCfProj.notes).toContain('en1993-chs');

      const boltProj = (await (
        await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/sections/iso_bolts/m20?report_id=en1993-bolt-preloaded',
          ),
        )
      ).json()) as {
        reportId: string;
        notes?: string;
        inputs: Record<string, number>;
        links: { reports: { id: string; inputs: Record<string, number> }[] };
      };
      expect(boltProj.reportId).toBe('en1993-bolt-preloaded');
      expect(boltProj.inputs).toEqual({ tensile_stress_area: 245.0 });
      expect(boltProj.notes).toContain('en1993-bolt-preloaded');
      expect(
        boltProj.links.reports.find((r) => r.id === 'en1993-bolt-preloaded')
          ?.inputs,
      ).toEqual({ tensile_stress_area: 245.0 });
      expect(
        boltProj.links.reports.find((r) => r.id === 'en1993-bolt-nonpreloaded')
          ?.inputs,
      ).toEqual({
        bolt_diameter: 20.0,
        tensile_stress_area: 245.0,
        hole_diameter: 22.0,
        mean_head_diameter: 31.5,
      });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('OpenAPI 3.1 spec and site docs publish /api/v1/sections operations and ?report_id= projection', async () => {
    const specRes = site.GET(
      new Request('https://library.cs-object.com/openapi.json'),
    );
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as ReturnType<typeof buildOpenApiSpec>;
    expect(spec.paths['/api/v1/sections']?.get?.operationId).toBe(
      'listSectionSeries',
    );
    expect(spec.paths['/api/v1/sections/{series}']?.get?.operationId).toBe(
      'listSectionsInSeries',
    );
    expect(spec.paths['/api/v1/sections/{series}/{id}']?.get?.operationId).toBe(
      'getSection',
    );
    expect(spec.components.parameters.SectionReportId?.name).toBe('report_id');
    expect(
      spec.paths['/api/v1/sections/{series}']?.get?.parameters,
    ).toContainEqual({ $ref: '#/components/parameters/SectionReportId' });
    expect(
      spec.paths['/api/v1/sections/{series}/{id}']?.get?.parameters,
    ).toContainEqual({ $ref: '#/components/parameters/SectionReportId' });
    expect(
      spec.paths['/api/v1/sections/{series}/{id}']?.get?.responses['400'],
    ).toBeDefined();
    expect(
      spec.components.schemas.SectionDetailResponse.properties.notes,
    ).toBeDefined();
    expect(
      spec.components.schemas.SectionDetailResponse.properties.links.properties
        .reports.items.required,
    ).toContain('inputs');

    const docsMd = await site
      .GET(new Request('https://library.cs-object.com/docs.md'))
      .text();
    expect(docsMd).toContain('/api/v1/sections');
    expect(docsMd).toContain('?report_id=');
    expect(docsMd).toContain('cso_list_section_series');
    expect(docsMd).toContain('cso_search_sections');

    const docsHtml = await site
      .GET(
        new Request('https://library.cs-object.com/docs', {
          headers: { Accept: 'text/html' },
        }),
      )
      .text();
    expect(docsHtml).toContain('?report_id=');

    const llms = await site
      .GET(new Request('https://library.cs-object.com/llms.txt'))
      .text();
    expect(llms).toContain('https://library.cs-object.com/api/v1/sections');
    expect(llms).toContain('?report_id=');
    expect(llms).toContain('cso_search_sections');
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

  test('cso_list_section_series and cso_search_sections filter accurately and project report inputs', async () => {
    const seriesRes = await rpcPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'cso_list_section_series',
        arguments: { profile: 'hot_rolled_i' },
      },
    });
    const seriesBody = (await seriesRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          total_series: number;
          matched: number;
          series: { id: string }[];
        };
      };
    };
    expect(seriesBody.result.isError).toBe(false);
    expect(seriesBody.result.structuredContent.total_series).toBe(
      SECTION_SERIES_IDS.length,
    );
    expect(seriesBody.result.structuredContent.series.map((s) => s.id)).toEqual(
      ['ub', 'uc', 'ubp', 'ipe', 'hea', 'heb'],
    );

    const searchRes = await rpcPost({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          series: 'ub',
          min_depth: 450,
          max_depth: 470,
          min_width: 185,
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
      expect(entry.inputs.section_depth).toBeGreaterThanOrEqual(450);
      expect(entry.inputs.section_depth).toBeLessThanOrEqual(470);
      expect(entry.inputs.section_width).toBeGreaterThanOrEqual(185);
    }

    const chsProjRes = await rpcPost({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          series: 'chs_cf',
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

    const boltProjRes = await rpcPost({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: {
          series: 'iso_bolts',
          query: 'M20',
          report_id: 'en1993-bolt-preloaded',
        },
      },
    });
    const boltProjBody = (await boltProjRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { sections: SectionCatalogEntry[] };
      };
    };
    expect(boltProjBody.result.isError).toBe(false);
    expect(boltProjBody.result.structuredContent.sections[0]?.inputs).toEqual({
      tensile_stress_area: 245.0,
    });

    const badSeriesRes = await rpcPost({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'cso_search_sections',
        arguments: { series: 'unknown_series' },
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
      id: 6,
      method: 'resources/read',
      params: { uri: 'cso://sections' },
    });
    const resourceBody = (await resourceRes.json()) as {
      result: { contents: { uri: string; text: string }[] };
    };
    expect(resourceBody.result.contents[0]?.uri).toBe('cso://sections');
    const parsedResource = JSON.parse(
      resourceBody.result.contents[0]?.text ?? '{}',
    ) as { totalSeries: number; totalSections: number };
    expect(parsedResource.totalSeries).toBe(SECTION_SERIES_IDS.length);
    expect(parsedResource.totalSections).toBe(getTotalSectionCount());
  });
});
