import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogReportSummary } from '@cs-object/core';
import {
  organizeWorkspaceCatalog,
  type WorkspaceCatalogGroup,
} from '@cs-object/react/workspace';
import { describe, expect, test } from 'vitest';
import {
  classifyEurocodeReport,
  eurocodeCatalog,
} from '../../library/src/lib/eurocode-catalog.tsx';

const root = fileURLToPath(new URL('../..', import.meta.url));

function loadLibraryCatalog(): CatalogReportSummary[] {
  const raw = JSON.parse(
    readFileSync(join(root, 'library/reports.json'), 'utf8'),
  ) as CatalogReportSummary[];
  return raw;
}

describe('library multi-Eurocode sidebar taxonomy', () => {
  test('classifies every calculation in library/reports.json with zero drops or collisions', () => {
    const reports = loadLibraryCatalog();
    const organized = organizeWorkspaceCatalog(reports, eurocodeCatalog);

    expect(organized.entries).toHaveLength(reports.length);
    expect(organized.disciplines.map((d) => d.discipline.id)).toEqual([
      'steel',
      'geometry',
    ]);

    const steel = organized.byDisciplineId.get('steel');
    const geometry = organized.byDisciplineId.get('geometry');
    expect(steel).toBeDefined();
    expect(geometry).toBeDefined();
    if (!steel || !geometry) return;

    const isNationalOverlay = (r: CatalogReportSummary) =>
      /^calculations\/standards\/en1993\/gen1\/(?!cen\/)/i.test(r.source ?? '');
    expect(steel.primaryCount).toBe(
      reports.filter((r) => r.kind !== 'shared' && !isNationalOverlay(r))
        .length,
    );
    expect(steel.referenceCount).toBe(
      reports.filter(
        (r) =>
          (r.kind === 'shared' && r.group?.includes('EN 1993')) ||
          isNationalOverlay(r),
      ).length,
    );
    expect(geometry.totalCount).toBe(
      reports.filter(
        (r) => r.kind === 'shared' && r.group?.includes('Geometry'),
      ).length,
    );
    expect(steel.totalCount + geometry.totalCount).toBe(reports.length);

    // Sections and Topics remain 100% pure CEN (zero uk-* or de-* overlays)
    for (const group of [...steel.sections, ...steel.topics]) {
      for (const item of group.items) {
        expect(item.report.id).not.toMatch(/^(?:uk|de)-/);
      }
    }

    // UK and DE overlays route cleanly under Clauses view into dedicated per-jurisdiction sections
    const ukGroup = steel.clauses.find(
      (g) => g.value === 'steel:cls:ec3-national-annex-uk',
    );
    expect(ukGroup).toBeDefined();
    expect(ukGroup?.label).toBe('National Annex · UK');
    expect(ukGroup?.order).toBe(70);
    expect(ukGroup?.items).toHaveLength(18);
    for (const item of ukGroup?.items ?? []) {
      expect(item.badge).toBe('UK');
      expect(item.report.id.startsWith('uk-')).toBe(true);
    }

    const deGroup = steel.clauses.find(
      (g) => g.value === 'steel:cls:ec3-national-annex-de',
    );
    expect(deGroup).toBeDefined();
    expect(deGroup?.label).toBe('National Annex · DE');
    expect(deGroup?.order).toBe(75);
    expect(deGroup?.items.map((item) => item.report.id)).toEqual([
      'de-en1993-national-annex',
    ]);
    expect(deGroup?.items[0]?.badge).toBe('DE');

    // All UK and DE shortLabels are compact (<= 28 chars) and distinct within their first 26 chars
    const seenNaPrefixes = new Set<string>();
    for (const item of [...(ukGroup?.items ?? []), ...(deGroup?.items ?? [])]) {
      const label = (item.shortLabel ?? '').trim();
      expect(label.length, item.report.id).toBeGreaterThan(0);
      expect(label.length, `${item.report.id}: "${label}"`).toBeLessThanOrEqual(
        28,
      );
      const prefix26 = label.slice(0, 26);
      expect(
        seenNaPrefixes.has(prefix26),
        `Ambiguous 26-char prefix "${prefix26}" for ${item.report.id} ("${label}")`,
      ).toBe(false);
      seenNaPrefixes.add(prefix26);
    }

    // Stripping optional `source` from every report preserves UK/DE Clauses classification with zero leak
    const withoutSource = reports.map(({ source: _source, ...rest }) => rest);
    const organizedNoSource = organizeWorkspaceCatalog(
      withoutSource,
      eurocodeCatalog,
    );
    const steelNoSource = organizedNoSource.byDisciplineId.get('steel');
    expect(steelNoSource).toBeDefined();
    if (steelNoSource) {
      for (const group of [
        ...steelNoSource.sections,
        ...steelNoSource.topics,
      ]) {
        for (const item of group.items) {
          expect(item.report.id).not.toMatch(/^(?:uk|de)-/);
        }
      }
      const ukNoSource = steelNoSource.clauses.find(
        (g) => g.value === 'steel:cls:ec3-national-annex-uk',
      );
      const deNoSource = steelNoSource.clauses.find(
        (g) => g.value === 'steel:cls:ec3-national-annex-de',
      );
      expect(ukNoSource?.items).toHaveLength(18);
      expect(deNoSource?.items).toHaveLength(1);
      expect(ukNoSource?.items.map((i) => i.shortLabel)).toEqual(
        ukGroup?.items.map((i) => i.shortLabel),
      );
      expect(deNoSource?.items.map((i) => i.shortLabel)).toEqual(
        deGroup?.items.map((i) => i.shortLabel),
      );
    }

    // Future non-Eurocode US standard (aisc360/ed2022/us/) is NOT misclassified as a National Annex
    const usBeam = classifyEurocodeReport({
      id: 'aisc360-w-shape-flexure',
      title: 'AISC 360: W-shape flexure resistance',
      source:
        'calculations/standards/aisc360/ed2022/us/assemblies/w_shape/flexure.cso.py',
      group: 'AISC 360 · Flexure',
      kind: 'report',
      standards: ['AISC 360-22'],
    });
    expect(usBeam.sectionKey).not.toContain('national-annex');
    expect(usBeam.badge).not.toBe('US');

    // Every steel report maps to a known profile (never the "other" fallback)
    expect(steel.sections.some((g) => g.value.endsWith(':other'))).toBe(false);
    expect(steel.hasSections).toBe(true);
    expect(steel.hasTopics).toBe(true);
    expect(steel.hasClauses).toBe(true);
    expect(geometry.hasClauses).toBe(false);
    expect(geometry.hasTopics).toBe(false);

    // Zero blank or duplicate display labels within any group across Sections, Topics, and Clauses
    const assertUniqueLabels = (
      groups: readonly WorkspaceCatalogGroup<CatalogReportSummary>[],
      labelOf: (
        item: WorkspaceCatalogGroup<CatalogReportSummary>['items'][number],
      ) => string,
    ) => {
      for (const group of groups) {
        const seen = new Set<string>();
        for (const item of group.items) {
          const label = labelOf(item).trim();
          expect(
            label.length,
            `${group.label} / ${item.report.id}`,
          ).toBeGreaterThan(0);
          expect(
            seen.has(label),
            `Duplicate label "${label}" in ${group.label}`,
          ).toBe(false);
          seen.add(label);
        }
      }
    };

    assertUniqueLabels(steel.sections, (i) => i.shortLabel ?? i.report.title);
    assertUniqueLabels(
      steel.topics,
      (i) => i.topicItemLabel ?? i.shortLabel ?? i.report.title,
    );
    assertUniqueLabels(steel.clauses, (i) => i.shortLabel ?? i.report.title);
    assertUniqueLabels(
      geometry.sections,
      (i) => i.shortLabel ?? i.report.title,
    );

    const tolerancesGroup = steel.clauses.find(
      (g) => g.value === 'steel:cls:ec3-tolerances',
    );
    expect(tolerancesGroup).toBeDefined();
    expect(tolerancesGroup?.label).toBe('Rolling Tolerances');
    expect(tolerancesGroup?.order).toBe(60);
    expect(tolerancesGroup?.items.map((item) => item.report.id)).toEqual([
      'en1993-tolerances-en10034-ih',
      'en1993-tolerances-en10279-channels',
      'en1993-tolerances-en10056-angles',
      'en1993-tolerances-en10210-hollow',
      'en1993-tolerances-en10219-hollow',
    ]);
    for (const item of tolerancesGroup?.items ?? []) {
      expect(item.badge).toBe('Tol');
      expect(item.shortLabel).toBeDefined();
      expect(item.shortLabel).not.toMatch(/^[\s:·\-–—]/);
    }

    const detailingFireTopic = steel.topics.find(
      (g) => g.value === 'steel:top:detailing-fire',
    );
    expect(detailingFireTopic).toBeDefined();
    expect(detailingFireTopic?.label).toBe('Detailing & Fire');
    expect(detailingFireTopic?.order).toBe(95);
    expect(detailingFireTopic?.items).toHaveLength(12);
    for (const item of detailingFireTopic?.items ?? []) {
      expect(item.shortLabel).toBe('Detailing & fire');
      expect(item.order).toBe(95);
      expect(item.topicItemLabel).toBe(item.sectionLabel);
    }
    for (const section of steel.sections) {
      const detailingItem = section.items.find((item) =>
        item.report.id.includes('detailing-fire'),
      );
      expect(
        detailingItem,
        `${section.label} missing detailing-fire`,
      ).toBeDefined();
      expect(detailingItem?.shortLabel).toBe('Detailing & fire');
      expect(detailingItem?.order).toBe(95);
    }

    const fireClauseGroup = steel.clauses.find(
      (g) => g.value === 'steel:cls:ec3-1-2',
    );
    expect(fireClauseGroup).toBeDefined();
    expect(fireClauseGroup?.label).toBe('EN 1993-1-2 · Fire');
    expect(fireClauseGroup?.order).toBe(50);
    expect(fireClauseGroup?.items.map((item) => item.report.id)).toEqual([
      'en1993-fire-section-factor',
      'en1993-fire-temperature-reduction',
      'en1993-fire-critical-temperature',
    ]);
    for (const item of fireClauseGroup?.items ?? []) {
      expect(item.badge).toBe('1-2');
      expect(item.shortLabel).toBeDefined();
      expect(item.shortLabel).not.toMatch(/^[\s:·\-–—]/);
    }
  });

  test('activates additional Eurocode disciplines automatically in canonical rail order', () => {
    const reports = loadLibraryCatalog();
    const extended: CatalogReportSummary[] = [
      ...reports,
      {
        id: 'en1992-rect-beam-flexure',
        title: 'EN 1992-1-1: Rectangular RC beam bending resistance',
        source:
          'calculations/standards/en1992/gen1/cen/assemblies/rect_beam/flexure.cso.py',
        group: 'EN 1992 · Flexure',
        kind: 'report',
        standards: ['EN 1992-1-1'],
        tags: ['ec2', 'concrete', 'beam'],
      },
      {
        id: 'en1992-concrete-grades',
        title: 'EN 1992-1-1 concrete strength classes',
        source:
          'calculations/standards/en1992/gen1/cen/clauses/material/grades.cso.py',
        group: 'Shared · EN 1992',
        kind: 'shared',
        standards: ['EN 1992-1-1'],
        tags: ['ec2', 'concrete', 'material'],
      },
      {
        id: 'en1995-glulam-bending',
        title: 'EN 1995-1-1: Glulam beam bending resistance',
        source:
          'calculations/standards/en1995/gen1/cen/assemblies/glulam/bending.cso.py',
        group: 'EN 1995 · Bending',
        kind: 'report',
        standards: ['EN 1995-1-1'],
        tags: ['ec5', 'timber', 'glulam'],
      },
      {
        id: 'en1990-uls-combinations',
        title: 'EN 1990: ULS STR/GEO load combinations',
        source:
          'calculations/standards/en1990/gen1/cen/assemblies/combinations/uls.cso.py',
        group: 'EN 1990 · Load Combinations',
        kind: 'report',
        standards: ['EN 1990'],
        tags: ['ec0', 'actions'],
      },
    ];

    const sampleConcreteBeam = extended[reports.length];
    expect(sampleConcreteBeam).toBeDefined();
    if (!sampleConcreteBeam) return;
    const concreteBeam = classifyEurocodeReport(sampleConcreteBeam);
    expect(concreteBeam.disciplineId).toBe('concrete');
    expect(concreteBeam.sectionLabel).toBe('Rect Beam');
    expect(concreteBeam.layer).toBe('primary');

    const organized = organizeWorkspaceCatalog(extended, eurocodeCatalog);
    expect(organized.disciplines.map((d) => d.discipline.id)).toEqual([
      'steel',
      'concrete',
      'timber',
      'actions',
      'geometry',
    ]);
    expect(organized.byDisciplineId.get('concrete')?.hasClauses).toBe(true);
    expect(
      organized.byDisciplineId.get('geometry')?.discipline.pinnedBottom,
    ).toBe(true);

    const ukAnnex = classifyEurocodeReport({
      id: 'uk-en1993-national-annex',
      title: 'UK NA to BS EN 1993: National Annex parameters',
      source:
        'calculations/standards/en1993/gen1/uk/clauses/national_annex.cso.py',
      group: 'National Annexes · UK',
      kind: 'shared',
      standards: ['NA to BS EN 1993-1-1'],
    });
    expect(ukAnnex.disciplineId).toBe('steel');
    expect(ukAnnex.layer).toBe('reference');
    expect(ukAnnex.sectionLabel).toBe('National Annex · UK');
    expect(ukAnnex.badge).toBe('UK');

    const icelandAnnex = classifyEurocodeReport({
      id: 'is-en1993-national-annex',
      title: 'EN 1993 Iceland National Annex parameters',
      source:
        'calculations/standards/en1993/gen1/is_na/clauses/national_annex.cso.py',
      group: 'National Annexes · IS',
      kind: 'shared',
    });
    expect(icelandAnnex.disciplineId).toBe('steel');
    expect(icelandAnnex.layer).toBe('reference');
    expect(icelandAnnex.sectionLabel).toBe('National Annex · IS');
    expect(icelandAnnex.badge).toBe('IS');
  });
});
