import { describe, expect, test } from 'vitest';
import {
  ArtifactManifestSchema,
  type CatalogReportList,
  CatalogReportListSchema,
  type CatalogReportSummary,
  CatalogReportSummarySchema,
  ReportIdSchema,
  type ReportKind,
  ReportKindSchema,
  type ReportManifest,
  type ReportManifestEntry,
  ReportManifestEntrySchema,
  ReportManifestSchema,
  toCatalogReportSummary,
} from '../src/index.ts';

const minimalEntry: ReportManifestEntry = {
  id: 'beam-bending',
  title: 'Beam bending check',
  source: 'calculations/beam_bending.cso.py',
  function: 'beam_bending_check',
};

const richEntry: ReportManifestEntry = {
  id: 'column-buckling',
  title: 'Column buckling verification',
  shortTitle: 'Compression & buckling',
  source: 'calculations/structural/column_buckling.cso.py',
  function: 'column_buckling_check',
  projectRoot: 'calculations',
  reference: 'references/column_buckling.json',
  group: 'Structural',
  description: 'Ultimate limit state flexural buckling check for steel columns',
  standards: ['EN 1993-1-1:2005', 'EN 1990:2002'],
  tags: ['steel', 'uls', 'buckling'],
  kind: 'report',
};

describe('project manifest contracts', () => {
  test('accepts minimal legacy reports.json entries in both ReportManifestSchema and ArtifactManifestSchema', () => {
    const manifest: ReportManifest = ReportManifestSchema.parse([minimalEntry]);
    expect(manifest).toEqual([minimalEntry]);
    expect(ArtifactManifestSchema.parse([minimalEntry])).toEqual([
      minimalEntry,
    ]);
    expect(ArtifactManifestSchema).toBe(ReportManifestSchema);

    const summary: CatalogReportSummary = toCatalogReportSummary(manifest[0]);
    expect(summary).toEqual({
      id: minimalEntry.id,
      title: minimalEntry.title,
      source: minimalEntry.source,
    });
    expect(Object.keys(summary)).toEqual(['id', 'title', 'source']);
    expect(CatalogReportSummarySchema.parse(summary)).toEqual(summary);
  });

  test('accepts rich multi-calculation entries and projects them cleanly via toCatalogReportSummary', () => {
    const sharedHelper: ReportManifestEntry = {
      id: 'section-properties',
      title: 'Section properties',
      source: 'calculations/shared/section_properties.cso.py',
      function: 'section_properties',
      projectRoot: 'calculations',
      group: 'Shared Libraries',
      description: 'Reusable cross-section property helper',
      standards: ['EN 1993-1-1:2005'],
      tags: ['shared', 'geometry'],
      kind: 'shared',
    };

    const parsed = ReportManifestSchema.parse([richEntry, sharedHelper]);
    expect(parsed).toEqual([richEntry, sharedHelper]);
    expect(ArtifactManifestSchema.parse([richEntry, sharedHelper])).toEqual([
      richEntry,
      sharedHelper,
    ]);

    const projected: CatalogReportList = parsed.map(toCatalogReportSummary);
    expect(projected).toEqual([
      {
        id: richEntry.id,
        title: richEntry.title,
        shortTitle: richEntry.shortTitle,
        source: richEntry.source,
        group: richEntry.group,
        description: richEntry.description,
        standards: richEntry.standards,
        tags: richEntry.tags,
        kind: richEntry.kind,
      },
      {
        id: sharedHelper.id,
        title: sharedHelper.title,
        source: sharedHelper.source,
        group: sharedHelper.group,
        description: sharedHelper.description,
        standards: sharedHelper.standards,
        tags: sharedHelper.tags,
        kind: sharedHelper.kind,
      },
    ]);

    for (const summary of projected) {
      expect(Object.hasOwn(summary, 'function')).toBe(false);
      expect(Object.hasOwn(summary, 'projectRoot')).toBe(false);
      expect(Object.hasOwn(summary, 'reference')).toBe(false);
      expect(CatalogReportSummarySchema.parse(summary)).toEqual(summary);
    }

    expect(CatalogReportListSchema.parse(projected)).toEqual(projected);
    expect(projected[0]?.standards).not.toBe(richEntry.standards);
    expect(projected[0]?.tags).not.toBe(richEntry.tags);
  });

  test('omits explicitly undefined optional fields in toCatalogReportSummary', () => {
    const entryWithUndefined: ReportManifestEntry = {
      ...minimalEntry,
      shortTitle: undefined,
      group: undefined,
      description: undefined,
      standards: undefined,
      tags: undefined,
      kind: undefined,
    };

    const summary = toCatalogReportSummary(entryWithUndefined);
    expect(Object.keys(summary)).toEqual(['id', 'title', 'source']);
    expect(CatalogReportSummarySchema.parse(summary)).toEqual({
      id: minimalEntry.id,
      title: minimalEntry.title,
      source: minimalEntry.source,
    });
  });

  test('validates CatalogReportListSchema with empty lists and summaries omitting source', () => {
    expect(CatalogReportListSchema.parse([])).toEqual([]);
    expect(
      CatalogReportListSchema.parse([
        { id: 'overview', title: 'Overview report' },
      ]),
    ).toEqual([{ id: 'overview', title: 'Overview report' }]);
  });

  test('validates ReportIdSchema and ReportKindSchema values', () => {
    for (const validId of ['a', 'beam-check', 'check-1-uls']) {
      expect(ReportIdSchema.parse(validId)).toBe(validId);
    }
    for (const invalidId of ['', 'Beam', '1beam', '-beam', 'beam_check']) {
      expect(ReportIdSchema.safeParse(invalidId).success).toBe(false);
    }

    const kinds: ReportKind[] = ['report', 'shared'];
    for (const kind of kinds) {
      expect(ReportKindSchema.parse(kind)).toBe(kind);
    }
    for (const invalidKind of ['', 'library', 'helper', 'REPORT']) {
      expect(ReportKindSchema.safeParse(invalidKind).success).toBe(false);
    }
  });

  test('rejects duplicate report IDs across manifest and catalog list schemas', () => {
    const duplicateManifest = ReportManifestSchema.safeParse([
      minimalEntry,
      { ...richEntry, id: minimalEntry.id },
    ]);
    expect(duplicateManifest.success).toBe(false);
    if (!duplicateManifest.success) {
      expect(duplicateManifest.error.issues[0]).toMatchObject({
        path: [1, 'id'],
        message: `Duplicate report ID ${minimalEntry.id}`,
      });
    }

    expect(
      ArtifactManifestSchema.safeParse([
        minimalEntry,
        { ...richEntry, id: minimalEntry.id },
      ]).success,
    ).toBe(false);

    const duplicateCatalog = CatalogReportListSchema.safeParse([
      { id: 'beam-bending', title: 'First' },
      { id: 'beam-bending', title: 'Second' },
    ]);
    expect(duplicateCatalog.success).toBe(false);
    if (!duplicateCatalog.success) {
      expect(duplicateCatalog.error.issues[0]).toMatchObject({
        path: [1, 'id'],
        message: 'Duplicate report ID beam-bending',
      });
    }
  });

  test('rejects empty manifests, empty metadata arrays, unknown fields, and invalid kinds', () => {
    expect(ReportManifestSchema.safeParse([]).success).toBe(false);
    expect(ArtifactManifestSchema.safeParse([]).success).toBe(false);

    const invalidEntries = [
      { ...minimalEntry, shortTitle: '' },
      { ...minimalEntry, standards: [] },
      { ...minimalEntry, standards: [''] },
      { ...minimalEntry, tags: [] },
      { ...minimalEntry, tags: [''] },
      { ...minimalEntry, group: '' },
      { ...minimalEntry, description: '' },
      { ...minimalEntry, kind: 'helper' },
      { ...minimalEntry, unknownField: true },
    ];

    for (const entry of invalidEntries) {
      expect(ReportManifestEntrySchema.safeParse(entry).success).toBe(false);
      expect(ReportManifestSchema.safeParse([entry]).success).toBe(false);
      expect(ArtifactManifestSchema.safeParse([entry]).success).toBe(false);
    }

    const invalidSummaries = [
      { id: 'beam-bending', title: 'Beam', shortTitle: '' },
      { id: 'beam-bending', title: 'Beam', standards: [] },
      { id: 'beam-bending', title: 'Beam', tags: [] },
      { id: 'beam-bending', title: 'Beam', kind: 'invalid' },
      { id: 'beam-bending', title: 'Beam', function: 'beam_check' },
      { id: 'beam-bending', title: 'Beam', projectRoot: 'calculations' },
      { id: 'beam-bending', title: 'Beam', reference: 'ref.json' },
      { id: 'beam-bending', title: 'Beam', extra: 'nope' },
    ];

    for (const summary of invalidSummaries) {
      expect(CatalogReportSummarySchema.safeParse(summary).success).toBe(false);
    }
  });

  test('rejects path traversal and non-relative POSIX paths in source and projectRoot', () => {
    const invalidSources = [
      '../outside.cso.py',
      'calculations/../outside.cso.py',
      '/abs/beam.cso.py',
      'C:/calculations/beam.cso.py',
      'calculations\\beam.cso.py',
      'calculations/beam.py',
    ];
    for (const source of invalidSources) {
      expect(
        ReportManifestEntrySchema.safeParse({ ...minimalEntry, source })
          .success,
      ).toBe(false);
    }

    const invalidProjectRoots = [
      '',
      '../outside',
      'calculations/../outside',
      '/abs/root',
      'C:/calculations',
      'calculations\\nested',
      'calculations/',
      'calculations//nested',
    ];
    for (const projectRoot of invalidProjectRoots) {
      expect(
        ReportManifestEntrySchema.safeParse({ ...minimalEntry, projectRoot })
          .success,
      ).toBe(false);
    }

    expect(
      ReportManifestEntrySchema.safeParse({
        ...minimalEntry,
        projectRoot: 'calculations/structural',
      }).success,
    ).toBe(true);
  });
});
