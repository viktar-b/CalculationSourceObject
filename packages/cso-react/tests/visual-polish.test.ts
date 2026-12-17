import {
  type SheetDocument,
  SheetDocumentSchema,
  type SheetSymbol,
} from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { FormattedProse } from '../src/formula-sheet/FormattedProse.tsx';
import { FormulaSheetSymbolRow } from '../src/formula-sheet/FormulaSheetSymbolRow.tsx';
import { NumericalValue } from '../src/formula-sheet/NumericalValue.tsx';
import { GlyphMathBlock } from '../src/mathml/GlyphMathBlock.tsx';
import { SymbolValueMathBlock } from '../src/mathml/SymbolValueMathBlock.tsx';
import { SymbolValueDraftMathmlView } from '../src/mathml/symbol-value/components.tsx';
import {
  resolveSheetBranchMap,
  ValueTreeMathmlRenderer,
} from '../src/mathml/symbol-value/ValueTreeMathmlRenderer.tsx';
import { UnitMathBlock } from '../src/mathml/UnitMathBlock.tsx';

const htmlText = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const makeSheet = (symbols: readonly SheetSymbol[]): SheetDocument =>
  SheetDocumentSchema.parse({
    id: 'visual-polish',
    title: 'Visual polish',
    rootSectionId: 'root',
    sections: [
      {
        id: 'root',
        title: 'Checks',
        items: symbols.map((symbol) => ({
          kind: 'symbol' as const,
          id: symbol.id,
        })),
      },
    ],
    symbols: [...symbols],
  });

describe('visual polish contracts', () => {
  test('#211 emits cso-math without redundant inline style and preserves caller className', () => {
    const plain = renderToStaticMarkup(
      createElement(GlyphMathBlock, { glyph: 'x' }),
    );
    expect(plain).toMatch(/^<math class="cso-math">/);
    expect(plain).not.toContain('style=');

    const shrunk = renderToStaticMarkup(
      createElement(GlyphMathBlock, {
        glyph: 'L_e',
        mathProps: { className: 'shrink-0' },
      }),
    );
    expect(shrunk).toMatch(/^<math class="cso-math shrink-0">/);
    expect(shrunk).not.toContain('style=');

    const unit = renderToStaticMarkup(
      createElement(UnitMathBlock, {
        unit: 'mm',
        mathProps: { className: 'shrink-0' },
      }),
    );
    expect(unit).toMatch(/^<math class="cso-math cso-math--unit shrink-0">/);
    expect(unit).not.toContain('style=');
  });

  test('#200 and #193 UnitMathBlock omits empty optional unit, flags whitespace, and renders fractions inline', () => {
    expect(
      renderToStaticMarkup(
        createElement(UnitMathBlock, { unit: '', optional: true }),
      ),
    ).toBe('');

    const whitespace = renderToStaticMarkup(
      createElement(UnitMathBlock, { unit: '   ', optional: true }),
    );
    expect(whitespace).toContain('mathcolor="red"');
    expect(htmlText(whitespace)).toBe('?');

    const stress = renderToStaticMarkup(
      createElement(UnitMathBlock, { unit: 'N/mm^2' }),
    );
    expect(stress).toContain('<mo lspace="0.06em" rspace="0.06em">/</mo>');
    expect(stress).not.toContain('<mfrac');
    expect(stress).toContain('<msup>');
  });

  test('#188 renders fg.pi() squared without parentheses', () => {
    const sheet = makeSheet([
      {
        id: 'pi-sq',
        glyph: 'p',
        description: 'Pi squared',
        valueTree: {
          rootKey: 'pow',
          result: { kind: 'number', value: Math.PI ** 2 },
          nodes: [
            {
              kind: 'function',
              key: 'pow',
              functionId: 'fg.pow',
              argKeys: ['pi', 'two'],
            },
            { kind: 'function', key: 'pi', functionId: 'fg.pi', argKeys: [] },
            {
              kind: 'literal',
              key: 'two',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
    ]);
    const html = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet,
        valueTree: sheet.symbols[0].valueTree,
        viewOptions: {},
        noRootContainer: true,
      }),
    );
    expect(html).toContain('<msup>');
    expect(htmlText(html)).toBe('π 2');
    expect(html).not.toContain('fence="true"');
    expect(html).not.toContain('(');
  });

  test('#186 renders a subscripted symbol squared using msubsup', () => {
    const sheet = makeSheet([
      {
        id: 'tf',
        glyph: 't_f',
        description: 'Flange thickness',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 12 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: 12 } },
          ],
        },
      },
      {
        id: 'tf-sq',
        glyph: 'q',
        description: 'Squared thickness',
        valueTree: {
          rootKey: 'pow',
          result: { kind: 'number', value: 144 },
          nodes: [
            {
              kind: 'function',
              key: 'pow',
              functionId: 'fg.pow',
              argKeys: ['base', 'two'],
            },
            { kind: 'symbol', key: 'base', symbolId: 'tf' },
            {
              kind: 'literal',
              key: 'two',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
    ]);
    const html = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet,
        valueTree: sheet.symbols[1].valueTree,
        viewOptions: { numerical: false },
        noRootContainer: true,
      }),
    );
    expect(html).toBe(
      '<msubsup><mi>t</mi><mi>f</mi><mrow><mn>2</mn></mrow></msubsup>',
    );
  });

  test('#183 flattens right-nested fg.cnd, highlights active branch, and substitutes only the taken branch', () => {
    const sheet = makeSheet([
      {
        id: 'x',
        glyph: 'x',
        description: 'Input',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 15 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: 15 } },
          ],
        },
      },
      {
        id: 'y',
        glyph: 'y',
        description: 'Piecewise result',
        valueTree: {
          rootKey: 'cnd1',
          result: { kind: 'number', value: 20 },
          nodes: [
            {
              kind: 'function',
              key: 'cnd1',
              functionId: 'fg.cnd',
              argKeys: ['lt10', 'v1', 'cnd2'],
            },
            {
              kind: 'function',
              key: 'cnd2',
              functionId: 'fg.cnd',
              argKeys: ['lt20', 'v2', 'v3'],
            },
            {
              kind: 'function',
              key: 'lt10',
              functionId: 'fg.lt',
              argKeys: ['xref', 'n10'],
            },
            {
              kind: 'function',
              key: 'lt20',
              functionId: 'fg.lt',
              argKeys: ['xref', 'n20'],
            },
            {
              kind: 'function',
              key: 'v2',
              functionId: 'fg.add',
              argKeys: ['xref', 'n5'],
            },
            { kind: 'symbol', key: 'xref', symbolId: 'x' },
            { kind: 'literal', key: 'n5', value: { kind: 'number', value: 5 } },
            {
              kind: 'literal',
              key: 'n10',
              value: { kind: 'number', value: 10 },
            },
            {
              kind: 'literal',
              key: 'n20',
              value: { kind: 'number', value: 20 },
            },
            {
              kind: 'literal',
              key: 'v1',
              value: { kind: 'number', value: 100 },
            },
            {
              kind: 'literal',
              key: 'v3',
              value: { kind: 'number', value: 300 },
            },
          ],
        },
      },
    ]);
    const symbol = sheet.symbols[1];
    const branchMap = resolveSheetBranchMap(sheet, symbol.valueTree);
    expect(branchMap?.get('cnd1')).toBe(false);
    expect(branchMap?.get('cnd2')).toBe(true);

    const symbolicHtml = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet,
        valueTree: symbol.valueTree,
        viewOptions: { numerical: false },
        branchMap,
        noRootContainer: true,
      }),
    );
    expect(symbolicHtml.match(/<mtable\b/g)).toHaveLength(1);
    expect(symbolicHtml.match(/<mtr\b/g)).toHaveLength(3);
    expect(symbolicHtml).toContain('<mtext>otherwise</mtext>');
    expect(symbolicHtml).not.toContain('otherwise.');
    expect(symbolicHtml.match(/class="cso-cnd-row--active"/g)).toHaveLength(1);
    expect(symbolicHtml.match(/class="cso-cnd-row--inactive"/g)).toHaveLength(
      2,
    );
    expect(symbolicHtml).toContain('<mo class="cso-cnd-marker">◂</mo>');
    const activeRow =
      /<mtr class="cso-cnd-row--active">[\s\S]*?<\/mtr>/.exec(
        symbolicHtml,
      )?.[0] ?? '';
    expect(htmlText(activeRow)).toContain('x + 5');

    const numericHtml = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet,
        valueTree: symbol.valueTree,
        viewOptions: { numerical: true },
        branchMap,
        noRootContainer: true,
      }),
    );
    expect(numericHtml).not.toContain('<mtable');
    expect(htmlText(numericHtml)).toBe('15 + 5');

    const blockHtml = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol,
        showGlyph: true,
        showSymbolic: true,
        showNumeric: true,
      }),
    );
    expect(blockHtml.match(/<mtable\b/g)).toHaveLength(1);
    expect(blockHtml).toContain('class="cso-cnd-row--active"');
    expect(htmlText(blockHtml)).toContain('= 15 + 5');
  });

  test('#190 renders scientific drafts as mantissa × 10^n', () => {
    const html = renderToStaticMarkup(
      createElement(SymbolValueDraftMathmlView, { draft: '1e-06' }),
    );
    expect(html).toBe(
      '<mrow><mn>1</mn><mo lspace="0.15em" rspace="0.15em">×</mo><msup><mn>10</mn><mn>−6</mn></msup></mrow>',
    );
    expect(
      renderToStaticMarkup(
        createElement(SymbolValueDraftMathmlView, { draft: '2.0' }),
      ),
    ).toBe('<mrow><mtext>2</mtext></mrow>');
  });

  test('#196 renders -0 literals and drafts as 0 without parentheses', () => {
    expect(
      renderToStaticMarkup(createElement(NumericalValue, { value: -0 })),
    ).toBe('0');

    const sheet = makeSheet([
      {
        id: 'sum-literal',
        glyph: 'a',
        description: 'Add negative zero literal',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 5 },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['five', 'negZero'],
            },
            {
              kind: 'literal',
              key: 'five',
              value: { kind: 'number', value: 5 },
            },
            {
              kind: 'literal',
              key: 'negZero',
              value: { kind: 'number', value: -0 },
            },
          ],
        },
      },
      {
        id: 'sum-draft',
        glyph: 'b',
        description: 'Add negative zero draft',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 5 },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['five', 'negZero'],
            },
            {
              kind: 'literal',
              key: 'five',
              value: { kind: 'number', value: 5 },
            },
            {
              kind: 'literal',
              key: 'negZero',
              value: { kind: 'number', value: 0 },
              draft: '-0.0',
            },
          ],
        },
      },
    ]);

    for (const symbol of sheet.symbols) {
      const html = renderToStaticMarkup(
        createElement(ValueTreeMathmlRenderer, {
          sheet,
          valueTree: symbol.valueTree,
          viewOptions: { literalsAsDrafts: true },
          noRootContainer: true,
        }),
      );
      expect(htmlText(html)).toBe('5 + 0');
      expect(html).not.toContain('fence="true"');
      expect(html).not.toContain('−0');
      expect(html).not.toContain('-0');
    }
  });

  test('#210 renders an em dash instead of a cross for symbolic-only values', () => {
    const sheet = makeSheet([
      {
        id: 's',
        glyph: 's',
        description: 'Span',
        unit: 'm',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 4 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: 4 } },
          ],
        },
      },
    ]);
    const html = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[0],
        sheetItemIndex: 1,
        symbolicOnly: true,
      }),
    );
    expect(html).toContain(
      '<span class="cso-symbolic-value" role="img" aria-label="Value not yet defined">—</span>',
    );
    expect(html).not.toContain('>×<');
  });

  test('#205 FormattedProse formats blocks, inline math, comparisons, preserves snake_case, and supports preserveRawText', () => {
    const raw = [
      'Check h_t <= 10 and ΔM_Ed,x >= 0 with snake_case != 1.',
      '',
      'Limits:',
      '- Stress in N/mm^2',
      '- Keep snake_case intact',
    ].join('\n');

    const html = renderToStaticMarkup(
      createElement(FormattedProse, { text: raw, preserveRawText: true }),
    );
    expect(html).toContain(
      `<span class="sr-only">${raw.replaceAll('<=', '&lt;=').replaceAll('>=', '&gt;=')}</span>`,
    );
    expect(html).toContain('<div class="cso-prose-body" aria-hidden="true">');
    expect(html).toContain(
      '<p>Check <i>h</i><sub>t</sub> ≤ 10 and Δ<i>M</i><sub>Ed,x</sub> ≥ 0 with snake_case ≠ 1.</p>',
    );
    expect(html).toContain('<p>Limits:</p>');
    expect(html).toContain(
      '<ul class="cso-prose-list"><li>Stress in N/mm<sup>2</sup></li><li>Keep snake_case intact</li></ul>',
    );
  });

  test('#208 renders a choice label pill only when symbol.choices matches an evaluated value', () => {
    const sheet = makeSheet([
      {
        id: 'matched',
        glyph: 'c',
        description: 'Section class',
        choices: [
          { value: 1, label: 'Class 1' },
          { value: 2, label: 'Class 2' },
        ],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 1, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 1, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'unmatched',
        glyph: 'd',
        description: 'Other class',
        choices: [{ value: 1, label: 'Class 1' }],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 3, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 3, numericKind: 'int' },
            },
          ],
        },
      },
    ]);

    const matchedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[0],
        sheetItemIndex: 1,
      }),
    );
    expect(matchedHtml).toContain('class="cso-value-stack"');
    expect(matchedHtml).toContain(
      '<span class="cso-choice-pill" data-choice-label="Class 1"><span class="cso-choice-sep" aria-hidden="true">· </span>Class 1</span>',
    );

    const unmatchedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[1],
        sheetItemIndex: 2,
      }),
    );
    expect(unmatchedHtml).not.toContain('cso-choice-pill');

    const symbolicHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[0],
        sheetItemIndex: 1,
        symbolicOnly: true,
      }),
    );
    expect(symbolicHtml).not.toContain('cso-choice-pill');
  });
});
