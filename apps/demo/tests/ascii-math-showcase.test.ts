import { parseNotation } from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import AsciiMathPage from '../app/ascii/page.tsx';
vi.mock('../app/RoutePrefetcher.tsx', () => ({ RoutePrefetcher: () => null }));
import {
  asciiMathPlaygroundPresets,
  asciiMathShowcaseGroups,
} from '../src/ascii-math/showcase.ts';

describe('ASCII notation playground page', () => {
  test('renders the interactive playground, curated groups, and upright units', () => {
    const html = renderToStaticMarkup(createElement(AsciiMathPage));

    expect(html).toContain('id="ascii-play-input"');
    for (const group of asciiMathShowcaseGroups) {
      expect(html).toContain(group.title);
    }

    const units = html.split('<tbody id="units">')[1]?.split('</tbody>')[0];
    expect(units).toBeDefined();
    expect(units).toContain('<mi mathvariant="normal">mm</mi>');
    expect(units).toContain('<mi mathvariant="normal">N</mi>');
    expect(units).toContain('<mi mathcolor="red">?</mi>');
  });

  test('curated playground presets parse cleanly', () => {
    expect(asciiMathPlaygroundPresets.length).toBeGreaterThan(0);
    for (const preset of asciiMathPlaygroundPresets) {
      expect(parseNotation(preset.expression).ok, preset.label).toBe(true);
    }
  });
});
