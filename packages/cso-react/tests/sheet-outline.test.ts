import { SheetDocumentSchema } from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { FormulaSheet } from '../src/FormulaSheet.tsx';
import {
  extractSheetOutline,
  KEY_RESULTS_OUTLINE_ID,
  resolveActiveOutlineId,
  type SheetOutlineEntry,
} from '../src/workspace/sheet-outline.ts';
import {
  SheetOutlineMenu,
  SheetOutlineRail,
} from '../src/workspace/SheetOutline.tsx';

function fakeElement(options: {
  tag: string;
  id?: string;
  attrs?: Record<string, string>;
  text?: string;
  titleChild?: string;
  parentSection?: Element | null;
}): Element {
  const attrs = new Map<string, string>(Object.entries(options.attrs ?? {}));
  if (options.id) attrs.set('id', options.id);
  const el = {
    tagName: options.tag.toUpperCase(),
    textContent: options.text ?? options.titleChild ?? '',
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    querySelector(selector: string) {
      if (selector === '.cso-section-title' && options.titleChild) {
        return { textContent: options.titleChild };
      }
      return null;
    },
    closest(selector: string) {
      if (selector === 'section[id]') {
        return options.parentSection ?? null;
      }
      return null;
    },
  };
  return el as unknown as Element;
}

function fakeDocument(
  headings: readonly Element[],
  hasKeyResults: boolean,
): Document {
  return {
    querySelectorAll(selector: string) {
      return selector === '.cso-section-heading' ? headings : [];
    },
    querySelector(selector: string) {
      return selector === '.cso-key-results' && hasKeyResults ? {} : null;
    },
  } as unknown as Document;
}

describe('sheet outline extraction and scrollspy', () => {
  test('returns an empty outline for single-section sheets', () => {
    const sec = fakeElement({ tag: 'section', id: 'cso-section-1' });
    const h2 = fakeElement({
      tag: 'h2',
      text: 'Internal compression element reduction',
      parentSection: sec,
    });
    expect(extractSheetOutline(fakeDocument([h2], true))).toEqual([]);
  });

  test('uses data-section-depth so unnumbered roots are not flattened with numbered children', () => {
    const rootSec = fakeElement({ tag: 'section', id: 'cso-section-1' });
    const s1 = fakeElement({ tag: 'section', id: 'cso-section-2' });
    const s11 = fakeElement({ tag: 'section', id: 'cso-section-3' });
    const s111 = fakeElement({ tag: 'section', id: 'cso-section-4' });
    const s1111 = fakeElement({ tag: 'section', id: 'cso-section-5' });
    const s2 = fakeElement({ tag: 'section', id: 'cso-section-6' });

    const doc = fakeDocument(
      [
        fakeElement({
          tag: 'h2',
          text: 'Compression resistance',
          attrs: { 'data-section-depth': '0' },
          parentSection: rootSec,
        }),
        fakeElement({
          tag: 'h3',
          text: '1 Effective section properties',
          titleChild: 'Effective section properties',
          attrs: { 'data-section-depth': '1', 'data-section-number': '1' },
          parentSection: s1,
        }),
        fakeElement({
          tag: 'h4',
          text: '1.1 Section properties',
          titleChild: 'Section properties',
          attrs: { 'data-section-depth': '2', 'data-section-number': '1.1' },
          parentSection: s11,
        }),
        fakeElement({
          tag: 'h5',
          text: '1.1.1 Material properties',
          titleChild: 'Material properties',
          attrs: { 'data-section-depth': '3', 'data-section-number': '1.1.1' },
          parentSection: s111,
        }),
        fakeElement({
          tag: 'h6',
          text: '1.1.1.1 Deep leaf',
          titleChild: 'Deep leaf',
          attrs: { 'data-section-depth': '4', 'data-section-number': '1.1.1.1' },
          parentSection: s1111,
        }),
        fakeElement({
          tag: 'h3',
          text: '2 Cross-section resistance',
          titleChild: 'Cross-section resistance',
          attrs: { 'data-section-depth': '1', 'data-section-number': '2' },
          parentSection: s2,
        }),
      ],
      true,
    );

    expect(extractSheetOutline(doc)).toEqual([
      {
        id: KEY_RESULTS_OUTLINE_ID,
        kind: 'key-results',
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-1',
        kind: 'section',
        title: 'Compression resistance',
        number: undefined,
        depth: 0,
      },
      {
        id: 'cso-section-2',
        kind: 'section',
        title: 'Effective section properties',
        number: '1',
        depth: 1,
      },
      {
        id: 'cso-section-3',
        kind: 'section',
        title: 'Section properties',
        number: '1.1',
        depth: 2,
      },
      {
        id: 'cso-section-4',
        kind: 'section',
        title: 'Material properties',
        number: '1.1.1',
        depth: 3,
      },
      {
        id: 'cso-section-5',
        kind: 'section',
        title: 'Deep leaf',
        number: '1.1.1.1',
        depth: 3,
      },
      {
        id: 'cso-section-6',
        kind: 'section',
        title: 'Cross-section resistance',
        number: '2',
        depth: 1,
      },
    ]);
  });

  test('extracts section number from numbered Key results heading when present', () => {
    const s2 = fakeElement({ tag: 'section', id: 'cso-section-1' });
    const s3 = fakeElement({ tag: 'section', id: 'cso-section-2' });
    const keyResultsEl = {
      querySelector(selector: string) {
        if (selector === '[data-section-number]') {
          return {
            getAttribute(name: string) {
              return name === 'data-section-number' ? '1' : null;
            },
          };
        }
        return null;
      },
    };
    const doc = {
      querySelectorAll(selector: string) {
        return selector === '.cso-section-heading'
          ? [
              fakeElement({
                tag: 'h2',
                text: '2 Constants',
                titleChild: 'Constants',
                attrs: { 'data-section-depth': '0', 'data-section-number': '2' },
                parentSection: s2,
              }),
              fakeElement({
                tag: 'h2',
                text: '3 Calculations',
                titleChild: 'Calculations',
                attrs: { 'data-section-depth': '0', 'data-section-number': '3' },
                parentSection: s3,
              }),
            ]
          : [];
      },
      querySelector(selector: string) {
        return selector === '.cso-key-results' ? keyResultsEl : null;
      },
    } as unknown as Document;

    expect(extractSheetOutline(doc)).toEqual([
      {
        id: KEY_RESULTS_OUTLINE_ID,
        kind: 'key-results',
        number: '1',
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-1',
        kind: 'section',
        number: '2',
        title: 'Constants',
        depth: 0,
      },
      {
        id: 'cso-section-2',
        kind: 'section',
        number: '3',
        title: 'Calculations',
        depth: 0,
      },
    ]);
  });

  test('falls back to section number depth for legacy sheets lacking valid data-section-depth', () => {
    const s1 = fakeElement({ tag: 'section', id: 'legacy-1' });
    const s11 = fakeElement({ tag: 'section', id: 'legacy-2' });
    const s111 = fakeElement({ tag: 'section', id: 'legacy-3' });
    const sUnnumbered = fakeElement({ tag: 'section', id: 'legacy-4' });

    const doc = fakeDocument(
      [
        fakeElement({
          tag: 'h2',
          text: '1 Geometry',
          titleChild: 'Geometry',
          attrs: { 'data-section-number': '1' },
          parentSection: s1,
        }),
        fakeElement({
          tag: 'h3',
          text: '1.1 Plate width',
          titleChild: 'Plate width',
          attrs: { 'data-section-depth': '', 'data-section-number': '1.1' },
          parentSection: s11,
        }),
        fakeElement({
          tag: 'h4',
          text: '1.1.1 Flanges',
          titleChild: 'Flanges',
          attrs: {
            'data-section-depth': 'invalid',
            'data-section-number': '1.1.1',
          },
          parentSection: s111,
        }),
        fakeElement({
          tag: 'h2',
          text: 'Summary',
          attrs: { 'data-section-depth': '-1' },
          parentSection: sUnnumbered,
        }),
      ],
      false,
    );

    expect(extractSheetOutline(doc)).toEqual([
      {
        id: 'legacy-1',
        kind: 'section',
        title: 'Geometry',
        number: '1',
        depth: 0,
      },
      {
        id: 'legacy-2',
        kind: 'section',
        title: 'Plate width',
        number: '1.1',
        depth: 1,
      },
      {
        id: 'legacy-3',
        kind: 'section',
        title: 'Flanges',
        number: '1.1.1',
        depth: 2,
      },
      {
        id: 'legacy-4',
        kind: 'section',
        title: 'Summary',
        number: undefined,
        depth: 0,
      },
    ]);
  });

  test('FormulaSheet emits true nesting data-section-depth on FormulaSheetSectionRow', () => {
    const sheet = SheetDocumentSchema.parse({
      id: 'nested-sheet',
      title: 'Nested sheet',
      rootSectionId: 'root',
      sections: [
        {
          id: 'root',
          title: 'Root',
          items: [{ kind: 'section', id: 'part-a' }],
        },
        {
          id: 'part-a',
          title: 'Part A',
          items: [{ kind: 'section', id: 'sub-a' }],
        },
        {
          id: 'sub-a',
          title: 'Sub A',
          items: [],
        },
      ],
      symbols: [],
    });

    const html = renderToStaticMarkup(createElement(FormulaSheet, { sheet }));
    expect(html).toContain('data-section-depth="0"');
    expect(html).toContain('data-section-depth="1"');
  });

  test('resolves active outline id from scroll positions', () => {
    const positions = [
      { id: KEY_RESULTS_OUTLINE_ID, top: -400 },
      { id: 'cso-section-1', top: -220 },
      { id: 'cso-section-2', top: 45 },
      { id: 'cso-section-3', top: 320 },
    ];
    expect(resolveActiveOutlineId(positions, 80)).toBe('cso-section-2');
    expect(
      resolveActiveOutlineId(
        [
          { id: 'cso-section-1', top: 150 },
          { id: 'cso-section-2', top: 400 },
        ],
        80,
      ),
    ).toBe('cso-section-1');
    expect(resolveActiveOutlineId([], 80)).toBeUndefined();
  });

  test('renders SheetOutlineRail and SheetOutlineMenu cleanly and omits empty outlines', () => {
    expect(
      renderToStaticMarkup(
        createElement(SheetOutlineRail, { entries: [], onSelect: () => {} }),
      ),
    ).toBe('');
    expect(
      renderToStaticMarkup(
        createElement(SheetOutlineMenu, { entries: [], onSelect: () => {} }),
      ),
    ).toBe('');

    const entries: SheetOutlineEntry[] = [
      {
        id: KEY_RESULTS_OUTLINE_ID,
        kind: 'key-results',
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-2',
        kind: 'section',
        number: '1',
        title: 'Section properties',
        depth: 0,
      },
      {
        id: 'cso-section-3',
        kind: 'section',
        number: '1.1',
        title: 'Material properties',
        depth: 1,
      },
    ];

    const railHtml = renderToStaticMarkup(
      createElement(SheetOutlineRail, {
        entries,
        activeId: 'cso-section-3',
        onSelect: () => {},
      }),
    );
    expect(railHtml).toContain('On this sheet');
    expect(railHtml).toContain('aria-current="location"');
    expect(railHtml).toContain('>1.1<');
    expect(railHtml).toContain('Material properties');
    expect(railHtml).toContain('sticky');

    const dockedObscuredHtml = renderToStaticMarkup(
      createElement(SheetOutlineRail, {
        entries,
        activeId: 'cso-section-3',
        layout: 'docked',
        obscured: true,
        onSelect: () => {},
      }),
    );
    expect(dockedObscuredHtml).not.toContain('sticky');
    expect(dockedObscuredHtml).toContain('aria-hidden="true"');
    expect(dockedObscuredHtml).toContain('tabindex="-1"');
    expect(dockedObscuredHtml).toContain('invisible');

    const menuHtml = renderToStaticMarkup(
      createElement(SheetOutlineMenu, {
        entries,
        activeId: 'cso-section-3',
        onSelect: () => {},
      }),
    );
    expect(menuHtml).toContain('id="sheet-outline-trigger"');
    expect(menuHtml).toContain('>1.1<');
    expect(menuHtml).toContain('Material properties');
  });
});
