import { createHash } from 'node:crypto';
import {
  PreparedDocumentSchema,
  type SheetDocument,
  SheetDocumentSchema,
  type SheetSymbol,
  type SheetValueNode,
} from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { FormattedProse } from '../src/formula-sheet/FormattedProse.tsx';
import { FormulaSheetSymbolRow } from '../src/formula-sheet/FormulaSheetSymbolRow.tsx';
import { FormulaSheetValueTree } from '../src/formula-sheet/FormulaSheetValueTree.tsx';
import { NumericalValue } from '../src/formula-sheet/NumericalValue.tsx';
import { GlyphMathBlock } from '../src/mathml/GlyphMathBlock.tsx';
import { SymbolValueMathBlock } from '../src/mathml/SymbolValueMathBlock.tsx';
import { SymbolValueDraftMathmlView } from '../src/mathml/symbol-value/components.tsx';
import {
  resolveSheetBranchMap,
  ValueTreeMathmlRenderer,
} from '../src/mathml/symbol-value/ValueTreeMathmlRenderer.tsx';
import { UnitMathBlock } from '../src/mathml/UnitMathBlock.tsx';
import { PreparedFormulaSheet } from '../src/PreparedFormulaSheet.tsx';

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

  test('#183 flattens right-nested fg.cnd into a neutral symbolic brace followed by a full substituted brace highlighting the active branch', () => {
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
        noRootContainer: true,
      }),
    );
    expect(symbolicHtml.match(/<mtable\b/g)).toHaveLength(1);
    expect(symbolicHtml.match(/<mtr\b/g)).toHaveLength(3);
    expect(symbolicHtml).toContain('<mtext>otherwise</mtext>');
    expect(symbolicHtml).not.toContain('otherwise.');
    expect(symbolicHtml).not.toContain('cso-cnd-row--active');
    expect(symbolicHtml).not.toContain('cso-cnd-row--inactive');
    expect(symbolicHtml).not.toContain('cso-cnd-marker');
    expect(htmlText(symbolicHtml)).toContain('x + 5');

    const numericHtml = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet,
        valueTree: symbol.valueTree,
        viewOptions: { numerical: true },
        branchMap,
        noRootContainer: true,
      }),
    );
    expect(numericHtml.match(/<mtable\b/g)).toHaveLength(1);
    expect(numericHtml.match(/<mtr\b/g)).toHaveLength(3);
    expect(numericHtml.match(/class="cso-cnd-row--active"/g)).toHaveLength(1);
    expect(numericHtml.match(/class="cso-cnd-row--inactive"/g)).toHaveLength(2);
    expect(numericHtml).toContain('<mo class="cso-cnd-marker">◂</mo>');
    const activeRow =
      /<mtr class="cso-cnd-row--active">[\s\S]*?<\/mtr>/.exec(
        numericHtml,
      )?.[0] ?? '';
    expect(htmlText(activeRow)).toContain('15 + 5');
    expect(htmlText(activeRow)).toContain('15 &lt; 20');
    expect(htmlText(numericHtml)).toContain('15 &lt; 10');
    expect(htmlText(numericHtml)).toContain('300 otherwise');

    const blockHtml = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol,
        showGlyph: true,
        showSymbolic: true,
        showNumeric: true,
      }),
    );
    expect(blockHtml.match(/<mtable\b/g)).toHaveLength(2);
    const parts = blockHtml.match(/<span class="cso-eq-part">[\s\S]*?<\/span>/g) ?? [];
    expect(parts).toHaveLength(2);
    const [symbolicPart = '', numericPart = ''] = parts;
    // Pass 1: purely formal symbolic brace, no branch highlighting.
    expect(symbolicPart).not.toContain('cso-cnd-row--active');
    expect(symbolicPart).not.toContain('cso-cnd-row--inactive');
    expect(symbolicPart).not.toContain('cso-cnd-marker');
    expect(htmlText(symbolicPart)).toContain('x + 5');
    // Pass 2: substituted brace with active branch highlighted.
    expect(numericPart).toContain('class="cso-cnd-row--active"');
    expect(numericPart).toContain('class="cso-cnd-row--inactive"');
    expect(numericPart).toContain('cso-cnd-marker');
    expect(htmlText(numericPart)).toContain('15 + 5');
    expect(htmlText(numericPart)).toContain('15 &lt; 20');
  });

  test('renders constant-branch and embedded conditionals as two full braces without spurious grouping', () => {
    const sheet = makeSheet([
      {
        id: 'psi',
        glyph: 'ψ_{w}',
        description: 'Stress ratio',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -1 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: -1 } },
          ],
        },
      },
      {
        id: 'ks1',
        glyph: 'k_{σ,1}',
        description: 'Constant otherwise branch',
        valueTree: {
          rootKey: 'c1',
          result: { kind: 'number', value: 7.81 },
          nodes: [
            { kind: 'function', key: 'c1', functionId: 'fg.cnd', argKeys: ['eq1', 'n4', 'c2'] },
            { kind: 'function', key: 'c2', functionId: 'fg.cnd', argKeys: ['gt0', 'frac', 'n781'] },
            { kind: 'function', key: 'eq1', functionId: 'fg.eq', argKeys: ['p', 'n1'] },
            { kind: 'function', key: 'gt0', functionId: 'fg.gt', argKeys: ['p', 'n0'] },
            { kind: 'function', key: 'frac', functionId: 'fg.divide', argKeys: ['n82', 'den'] },
            { kind: 'function', key: 'den', functionId: 'fg.add', argKeys: ['n105', 'p'] },
            { kind: 'symbol', key: 'p', symbolId: 'psi' },
            { kind: 'literal', key: 'n4', value: { kind: 'number', value: 4 } },
            { kind: 'literal', key: 'n1', value: { kind: 'number', value: 1 } },
            { kind: 'literal', key: 'n0', value: { kind: 'number', value: 0 } },
            { kind: 'literal', key: 'n82', value: { kind: 'number', value: 8.2 } },
            { kind: 'literal', key: 'n105', value: { kind: 'number', value: 1.05 } },
            { kind: 'literal', key: 'n781', value: { kind: 'number', value: 7.81 } },
          ],
        },
      },
      {
        id: 'embedded',
        glyph: 'z',
        description: 'Embedded conditional with negative active branch',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 5 },
          nodes: [
            { kind: 'function', key: 'add', functionId: 'fg.add', argKeys: ['n10', 'cnd'] },
            { kind: 'function', key: 'cnd', functionId: 'fg.cnd', argKeys: ['gt0', 'p', 'neg5'] },
            { kind: 'function', key: 'gt0', functionId: 'fg.gt', argKeys: ['p', 'n0'] },
            { kind: 'symbol', key: 'p', symbolId: 'psi' },
            { kind: 'literal', key: 'n10', value: { kind: 'number', value: 10 } },
            { kind: 'literal', key: 'n0', value: { kind: 'number', value: 0 } },
            { kind: 'literal', key: 'neg5', value: { kind: 'number', value: -5 } },
          ],
        },
      },
      {
        id: 'long-sum',
        glyph: 'S',
        description: 'Long addition chain containing a conditional term',
        valueTree: {
          rootKey: 'a4',
          result: { kind: 'number', value: 0 },
          nodes: [
            { kind: 'function', key: 'a1', functionId: 'fg.add', argKeys: ['t1', 't2'] },
            { kind: 'function', key: 'a2', functionId: 'fg.add', argKeys: ['a1', 't3'] },
            { kind: 'function', key: 'a3', functionId: 'fg.add', argKeys: ['a2', 't4'] },
            { kind: 'function', key: 'a4', functionId: 'fg.add', argKeys: ['a3', 'cnd'] },
            { kind: 'function', key: 'cnd', functionId: 'fg.cnd', argKeys: ['gt0', 'p', 'neg5'] },
            { kind: 'function', key: 'gt0', functionId: 'fg.gt', argKeys: ['p', 'n0'] },
            { kind: 'symbol', key: 'p', symbolId: 'psi' },
            { kind: 'literal', key: 't1', value: { kind: 'number', value: 1 } },
            { kind: 'literal', key: 't2', value: { kind: 'number', value: 2 } },
            { kind: 'literal', key: 't3', value: { kind: 'number', value: 1 } },
            { kind: 'literal', key: 't4', value: { kind: 'number', value: 1 } },
            { kind: 'literal', key: 'n0', value: { kind: 'number', value: 0 } },
            { kind: 'literal', key: 'neg5', value: { kind: 'number', value: -5 } },
          ],
        },
      },
    ]);

    const [, ks1Symbol, embeddedSymbol, longSumSymbol] = sheet.symbols;
    if (!ks1Symbol || !embeddedSymbol || !longSumSymbol) {
      throw new Error('Expected test symbols');
    }

    const ks1Html = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol: ks1Symbol,
        showGlyph: true,
        showSymbolic: true,
        showNumeric: true,
      }),
    );
    const ks1Parts = ks1Html.match(/<span class="cso-eq-part">[\s\S]*?<\/span>/g) ?? [];
    expect(ks1Parts).toHaveLength(2);
    const [ks1Symbolic = '', ks1Numeric = ''] = ks1Parts;
    expect(ks1Symbolic).toContain('<mtable');
    expect(ks1Symbolic).not.toContain('cso-cnd-row--active');
    expect(ks1Numeric).toContain('<mtable');
    expect(htmlText(ks1Numeric)).toContain('if −1 = 1');
    expect(htmlText(ks1Numeric)).toContain('if −1 &gt; 0');
    expect(ks1Numeric).toMatch(
      /<mtr class="cso-cnd-row--active">[\s\S]*7\.81[\s\S]*otherwise[\s\S]*◂[\s\S]*<\/mtr>/,
    );

    const embeddedHtml = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol: embeddedSymbol,
        showGlyph: true,
        showSymbolic: true,
        showNumeric: true,
      }),
    );
    const embeddedParts =
      embeddedHtml.match(/<span class="cso-eq-part">[\s\S]*?<\/span>/g) ?? [];
    expect(embeddedParts).toHaveLength(2);
    const [embeddedSymbolic = '', embeddedNumeric = ''] = embeddedParts;
    expect(embeddedSymbolic).not.toContain('<mo fence="true">(</mo>');
    expect(embeddedNumeric).not.toContain('<mo fence="true">(</mo>');
    expect(embeddedNumeric).toContain('cso-cnd-row--active');

    const longSumHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet,
        symbol: longSumSymbol,
      }),
    );
    const formulaGroup =
      /<div class="cso-formula-terms" role="group" aria-label="Formula">[\s\S]*?<\/div>/.exec(
        longSumHtml,
      )?.[0] ?? '';
    const subGroup =
      /<div class="cso-formula-terms" role="group" aria-label="Substitution">[\s\S]*?<\/div>/.exec(
        longSumHtml,
      )?.[0] ?? '';
    expect(formulaGroup).toContain('<mtable');
    expect(formulaGroup).not.toContain('cso-cnd-row--active');
    expect(formulaGroup).not.toContain('<mo>(</mo>');
    expect(subGroup).toContain('<mtable');
    expect(subGroup).toContain('cso-cnd-row--active');
    expect(subGroup).not.toContain('<mo>(</mo>');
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
    ).toBe('<mrow><mn>2</mn></mrow>');
    expect(
      renderToStaticMarkup(
        createElement(SymbolValueDraftMathmlView, { draft: '18.47' }),
      ),
    ).toBe('<mrow><mn>18.47</mn></mrow>');
    expect(
      renderToStaticMarkup(
        createElement(SymbolValueDraftMathmlView, { draft: 'abc' }),
      ),
    ).toBe('<mrow><mtext>abc</mtext></mrow>');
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

  test('#208 renders symbol.choices as a vertical left-bordered domain sub-row with purely numeric Value cell', () => {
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
        choices: [
          { value: 1, label: 'Class 1' },
          { value: 2, label: 'Class 2' },
        ],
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
      {
        id: 'unlabeled',
        glyph: 'k',
        description: 'Factor',
        choices: [{ value: 1 }, { value: 2 }],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 2, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'delegated',
        glyph: 'c_{ch}',
        description: 'Child section class',
        choices: [
          { value: 1, label: 'Class 1' },
          { value: 2, label: 'Class 2' },
        ],
        valueTree: {
          rootKey: 'r',
          result: { kind: 'number', value: 1, numericKind: 'int' },
          nodes: [{ kind: 'symbol', key: 'r', symbolId: 'matched' }],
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
    expect(matchedHtml).not.toContain('cso-value-stack');
    expect(matchedHtml).not.toContain('cso-choice-pill');
    expect(matchedHtml).not.toContain('cso-choice-sep');
    expect(matchedHtml).not.toContain('data-choice-label');
    expect(matchedHtml).not.toContain('cso-quantity-cells--derived');
    expect(matchedHtml).toContain('class="cso-domain-sub"');
    expect(matchedHtml).toContain('data-domain="choices"');
    expect(matchedHtml).toContain('<span>∈</span>');
    expect(matchedHtml).toContain(
      'class="cso-domain-choice cso-domain-choice--active" data-choice-value="1" data-choice-active="true"',
    );
    expect(matchedHtml).toContain('Class 1<span class="cso-domain-choice-marker" aria-hidden="true"> ◂</span>');
    expect(matchedHtml).toContain(
      'class="cso-domain-choice cso-domain-choice--dim" data-choice-value="2"',
    );
    expect(matchedHtml).not.toContain('Class 2<span class="cso-domain-choice-marker"');

    const unmatchedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[1],
        sheetItemIndex: 2,
      }),
    );
    expect(unmatchedHtml).toContain('data-domain="choices"');
    expect(unmatchedHtml).not.toContain('cso-domain-choice--active');
    expect(unmatchedHtml).not.toContain('◂');
    expect(unmatchedHtml.match(/cso-domain-choice--dim/g)).toHaveLength(2);

    const symbolicHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[0],
        sheetItemIndex: 1,
        symbolicOnly: true,
        showFormula: false,
      }),
    );
    expect(symbolicHtml).toContain('—');
    expect(symbolicHtml).toContain('data-domain="choices"');
    expect(symbolicHtml).not.toContain('cso-domain-choice--active');
    expect(symbolicHtml).not.toContain('cso-domain-choice--dim');
    expect(symbolicHtml).not.toContain('◂');

    const unlabeledHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[2],
        sheetItemIndex: 3,
      }),
    );
    expect(unlabeledHtml).toContain('cso-domain-choices-list--codes-only');
    expect(unlabeledHtml).not.toContain('cso-domain-choice-text');
    expect(unlabeledHtml).toContain(
      'class="cso-domain-choice-code">2<span class="cso-domain-choice-marker" aria-hidden="true"> ◂</span>',
    );

    const delegatedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[3],
        sheetItemIndex: 4,
        compactBinding: true,
      }),
    );
    expect(delegatedHtml).toContain('data-binding-origin="matched"');
    expect(delegatedHtml).not.toContain('cso-domain-sub');
    expect(delegatedHtml).not.toContain('data-domain="choices"');

    const emptySuppliedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet,
        item: sheet.symbols[0],
        sheetItemIndex: 5,
        domain: { kind: 'choices', choices: [], glyph: 'c' },
      }),
    );
    expect(emptySuppliedHtml).not.toContain('cso-domain-sub');

    const mixedSheet = makeSheet([
      {
        id: 'mixed',
        glyph: 'm',
        description: 'Mixed',
        choices: [{ value: 1, label: 'Named' }, { value: 2 }],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 2, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'signed',
        glyph: 'z',
        description: 'Signed zero',
        choices: [{ value: -0 }, { value: 0 }],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -0, numericKind: 'float' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: -0, numericKind: 'float' },
            },
          ],
        },
      },
      {
        id: 'formatted',
        glyph: 'n',
        description: 'Formatted codes',
        choices: [{ value: -5 }, { value: 10000 }],
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -5, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: -5, numericKind: 'int' },
            },
          ],
        },
      },
    ]);
    const mixedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet: mixedSheet,
        item: mixedSheet.symbols[0],
        sheetItemIndex: 6,
      }),
    );
    expect(mixedHtml).toContain(
      'class="cso-domain-choice-code">2<span class="cso-domain-choice-marker" aria-hidden="true"> ◂</span></span><span class="cso-domain-choice-text"></span>',
    );

    const signedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet: mixedSheet,
        item: mixedSheet.symbols[1],
        sheetItemIndex: 7,
      }),
    );
    expect(signedHtml).toMatch(/cso-quantity-value[^>]*>-0\.0</);
    expect(signedHtml).toContain(
      'data-choice-value="-0.0" data-choice-active="true"><span class="cso-domain-choice-code">-0.0<span class="cso-domain-choice-marker"',
    );
    expect(signedHtml).toContain(
      'data-choice-value="0"><span class="cso-domain-choice-code">0</span>',
    );

    const formattedHtml = renderToStaticMarkup(
      createElement(FormulaSheetSymbolRow, {
        sheet: mixedSheet,
        item: mixedSheet.symbols[2],
        sheetItemIndex: 8,
      }),
    );
    expect(formattedHtml).toContain(
      'data-choice-value="-5" data-choice-active="true"><span class="cso-domain-choice-code">\u22125<span class="cso-domain-choice-marker"',
    );
    expect(formattedHtml).toContain(
      'data-choice-value="10000"><span class="cso-domain-choice-code">10\u2009000</span>',
    );
  });

  test('#184 renders cso-lookup-table only when conditional is table, without branch or complexity caps', () => {
    const buildConditional = (
      thresholds: readonly number[],
      compoundFirst = false,
      conditional?: 'brace' | 'table',
    ): SheetDocument => {
      const nodes: SheetValueNode[] = [
        { kind: 'symbol', key: 'tref', symbolId: 't' },
      ];
      let otherwiseKey = 'v-else';
      nodes.push({
        kind: 'literal',
        key: otherwiseKey,
        value: { kind: 'number', value: 200 },
      });
      for (let i = thresholds.length - 1; i >= 0; i -= 1) {
        const cndKey = `cnd-${i}`;
        const condKey = `cond-${i}`;
        const limKey = `lim-${i}`;
        const valKey = `val-${i}`;
        nodes.push({
          kind: 'literal',
          key: limKey,
          value: { kind: 'number', value: thresholds[i] },
        });
        nodes.push({
          kind: 'function',
          key: condKey,
          functionId: 'fg.le',
          argKeys: ['tref', limKey],
        });
        if (compoundFirst && i === 0) {
          nodes.push({
            kind: 'function',
            key: valKey,
            functionId: 'fg.add',
            argKeys: ['tref', limKey],
          });
        } else {
          nodes.push({
            kind: 'literal',
            key: valKey,
            value: { kind: 'number', value: 275 - i * 10 },
          });
        }
        nodes.push({
          kind: 'function',
          key: cndKey,
          functionId: 'fg.cnd',
          argKeys: [condKey, valKey, otherwiseKey],
        });
        otherwiseKey = cndKey;
      }
      return makeSheet([
        {
          id: 't',
          glyph: 't',
          description: 'Thickness',
          valueTree: {
            rootKey: 'tv',
            result: { kind: 'number', value: 20 },
            nodes: [
              {
                kind: 'literal',
                key: 'tv',
                value: { kind: 'number', value: 20 },
              },
            ],
          },
        },
        {
          id: 'fy',
          glyph: 'f_y',
          description: 'Yield strength',
          ...(conditional !== undefined ? { conditional } : {}),
          valueTree: {
            rootKey: otherwiseKey,
            result: { kind: 'number', value: 265 },
            nodes,
          },
        },
      ]);
    };

    const fourBranchDefault = buildConditional([16, 40, 63]);
    const defaultHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: fourBranchDefault,
        symbol: fourBranchDefault.symbols[1],
      }),
    );
    expect(defaultHtml).not.toContain('cso-lookup-table');
    expect(defaultHtml).toContain('<mtable');

    const fourBranchBrace = buildConditional([16, 40, 63], false, 'brace');
    expect(
      renderToStaticMarkup(
        createElement(FormulaSheetValueTree, {
          sheet: fourBranchBrace,
          symbol: fourBranchBrace.symbols[1],
        }),
      ),
    ).not.toContain('cso-lookup-table');

    const fourBranchTable = buildConditional([16, 40, 63], false, 'table');
    const tableHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: fourBranchTable,
        symbol: fourBranchTable.symbols[1],
      }),
    );
    expect(tableHtml).toContain('class="cso-lookup-table"');
    expect(tableHtml.match(/cso-lookup-col--active/g)).toHaveLength(2);
    expect(tableHtml).toContain('<th scope="col">otherwise</th>');
    expect(tableHtml).not.toContain('cso-lookup-sub');

    const symbolicHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: fourBranchTable,
        symbol: fourBranchTable.symbols[1],
        symbolicOnly: true,
      }),
    );
    expect(symbolicHtml).toContain('class="cso-lookup-table"');
    expect(symbolicHtml).not.toContain('cso-lookup-col--active');

    const twoBranchTable = buildConditional([16], false, 'table');
    expect(
      renderToStaticMarkup(
        createElement(FormulaSheetValueTree, {
          sheet: twoBranchTable,
          symbol: twoBranchTable.symbols[1],
        }),
      ),
    ).toContain('class="cso-lookup-table"');

    const compoundTable = buildConditional([16, 40, 63], true, 'table');
    const compoundInactiveHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: compoundTable,
        symbol: compoundTable.symbols[1],
      }),
    );
    expect(compoundInactiveHtml).toContain('class="cso-lookup-table"');
    expect(compoundInactiveHtml).not.toContain('cso-lookup-sub');

    const compoundActiveSheet = makeSheet([
      {
        id: 't',
        glyph: 't',
        description: 'Thickness',
        valueTree: {
          rootKey: 'tv',
          result: { kind: 'number', value: 10 },
          nodes: [
            {
              kind: 'literal',
              key: 'tv',
              value: { kind: 'number', value: 10 },
            },
          ],
        },
      },
      compoundTable.symbols[1],
    ]);
    const compoundActiveHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: compoundActiveSheet,
        symbol: compoundActiveSheet.symbols[1],
      }),
    );
    expect(compoundActiveHtml).toContain('class="cso-lookup-sub"');
    expect(compoundActiveHtml).toMatch(
      /cso-lookup-sub[\s\S]*<mn>10<\/mn>[\s\S]*<mn>16<\/mn>/,
    );
    expect(
      renderToStaticMarkup(
        createElement(FormulaSheetValueTree, {
          sheet: compoundActiveSheet,
          symbol: compoundActiveSheet.symbols[1],
          symbolicOnly: true,
        }),
      ),
    ).not.toContain('cso-lookup-sub');

    const nestedSheet = makeSheet([
      {
        id: 't',
        glyph: 't',
        description: 'Thickness',
        valueTree: {
          rootKey: 'tv',
          result: { kind: 'number', value: 10 },
          nodes: [
            {
              kind: 'literal',
              key: 'tv',
              value: { kind: 'number', value: 10 },
            },
          ],
        },
      },
      {
        id: 'p',
        glyph: 'p',
        description: 'Case',
        valueTree: {
          rootKey: 'pv',
          result: { kind: 'number', value: 2 },
          nodes: [
            {
              kind: 'literal',
              key: 'pv',
              value: { kind: 'number', value: 2 },
            },
          ],
        },
      },
      {
        id: 'fy',
        glyph: 'f_y',
        description: 'Nested yield',
        conditional: 'table',
        valueTree: {
          rootKey: 'outer',
          result: { kind: 'number', value: 355 },
          nodes: [
            { kind: 'symbol', key: 'tref', symbolId: 't' },
            { kind: 'symbol', key: 'pref', symbolId: 'p' },
            { kind: 'literal', key: 'l16', value: { kind: 'number', value: 16 } },
            { kind: 'literal', key: 'l40', value: { kind: 'number', value: 40 } },
            { kind: 'literal', key: 'l2', value: { kind: 'number', value: 2 } },
            { kind: 'literal', key: 'l355', value: { kind: 'number', value: 355 } },
            { kind: 'literal', key: 'l345', value: { kind: 'number', value: 345 } },
            { kind: 'literal', key: 'l335', value: { kind: 'number', value: 335 } },
            { kind: 'literal', key: 'l325', value: { kind: 'number', value: 325 } },
            { kind: 'literal', key: 'l200', value: { kind: 'number', value: 200 } },
            { kind: 'function', key: 'oc1', functionId: 'fg.le', argKeys: ['tref', 'l16'] },
            { kind: 'function', key: 'oc2', functionId: 'fg.le', argKeys: ['tref', 'l40'] },
            { kind: 'function', key: 'ic1', functionId: 'fg.eq', argKeys: ['pref', 'l2'] },
            { kind: 'function', key: 'ic2', functionId: 'fg.eq', argKeys: ['pref', 'l2'] },
            { kind: 'function', key: 'in1', functionId: 'fg.cnd', argKeys: ['ic1', 'l355', 'l345'] },
            { kind: 'function', key: 'in2', functionId: 'fg.cnd', argKeys: ['ic2', 'l335', 'l325'] },
            { kind: 'function', key: 'mid', functionId: 'fg.cnd', argKeys: ['oc2', 'in2', 'l200'] },
            { kind: 'function', key: 'outer', functionId: 'fg.cnd', argKeys: ['oc1', 'in1', 'mid'] },
          ],
        },
      },
    ]);
    const nestedHtml = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet: nestedSheet,
        symbol: nestedSheet.symbols[2],
      }),
    );
    const tds = nestedHtml.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? [];
    expect(tds).toHaveLength(3);
    expect(tds[0]).toContain('cso-cnd-row--active');
    expect(tds[0]).toContain('cso-cnd-row--inactive');
    expect(tds[1]).toContain('cso-cnd-table');
    expect(tds[1]).not.toContain('cso-cnd-row--active');
    expect(tds[1]).not.toContain('cso-cnd-row--inactive');
    expect(nestedHtml).not.toContain('cso-lookup-sub');
  });

  test('#203, #204, #207 render key outputs, hoist hero figure once, and omit footer without external coverage', () => {
    const hash = 'b'.repeat(64);
    const moduleId = 'sec.cso.py';
    const loc = (line: number) => ({
      moduleId,
      start: { line, column: 0 },
      end: { line, column: 20 },
    });
    const symId = (name: string) => JSON.stringify(['symbol', 'root', name]);
    const rootSecId = JSON.stringify(['section', 'root', 'main']);
    const figId = JSON.stringify(['figure', 'root', 'fig-1']);
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const pngSha = createHash('sha256')
      .update(Buffer.from(pngBase64, 'base64'))
      .digest('hex');
    const makeNumItem = (
      name: string,
      description: string,
      value: number,
      line: number,
    ) => ({
      kind: 'symbol' as const,
      sourcePlacementId: `p-${name}`,
      invocationId: 'root',
      localId: name,
      location: loc(line),
      operands: [],
      context: [],
      symbol: {
        id: symId(name),
        glyph: name,
        description,
        unit: 'mm',
        valueTree: {
          rootKey: 'v',
          nodes: [
            {
              key: 'v',
              mode: 'LITERAL' as const,
              literal: { kind: 'number' as const, value },
            },
          ],
          result: { kind: 'number' as const, value },
        },
      },
    });
    const outputNames = Array.from({ length: 14 }, (_, i) => `r${i + 1}`);
    const outputIds = outputNames.map(symId);
    const buildDoc = (
      keyOutputSymbolIds?: string[],
      constantSymbolIds?: string[],
    ) =>
      PreparedDocumentSchema.parse({
        documentVersion: '2',
        title: 'Section check',
        context: [],
        source: {
          kind: 'execution',
          entryModuleId: moduleId,
          entrySourceHash: hash,
          sourceClosureHash: hash,
          function: 'calculate',
          resolvedInputs: {
            width: 100,
            axis: 1,
          },
        },
        rootSectionIds: [rootSecId],
        sections: [
          {
            id: rootSecId,
            title: 'Section check',
            sourcePlacementId: 'sec-root',
            invocationId: 'root',
            localId: 'main',
            location: loc(1),
            context: [],
            items: [
              makeNumItem(
                'width',
                'Flange width (BS EN 1993-1-1 Cl. 6.1)',
                100,
                2,
              ),
              makeNumItem('axis', 'Axis (y-y)', 1, 3),
              {
                kind: 'figure',
                id: figId,
                sourcePlacementId: 'p-fig-1',
                invocationId: 'root',
                localId: 'fig-1',
                location: loc(4),
                context: [],
                figure: {
                  assetId: 'asset-1',
                  alt: 'Cross-section diagram',
                  caption: 'Geometry',
                },
              },
              ...outputNames.map((name, i) =>
                makeNumItem(name, `Output ${i + 1}`, i + 1, 5 + i),
              ),
            ],
          },
        ],
        detachedSymbols: [],
        outputSymbolIds: outputIds,
        ...(keyOutputSymbolIds ? { keyOutputSymbolIds } : {}),
        ...(constantSymbolIds ? { constantSymbolIds } : {}),
        assets: [
          {
            asset: {
              id: 'asset-1',
              moduleId,
              path: 'diagram.png',
              mediaType: 'image/png',
              sha256: pngSha,
            },
            dataUrl: `data:image/png;base64,${pngBase64}`,
          },
        ],
        historicalReviews: [],
      });

    const fallbackHtml = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: buildDoc() }),
    );
    expect(fallbackHtml).toContain('4 of 14 outputs');
    expect(fallbackHtml).toContain(
      'cso-key-results-ledger cso-key-results-ledger--with-units',
    );
    expect(fallbackHtml).toContain('href="#cso-step-13">Step 13</a>');
    expect(fallbackHtml).toContain('id="cso-step-13"');
    expect(fallbackHtml).not.toContain('cso-key-results-grid');
    expect(fallbackHtml).not.toContain('cso-quantity-cells--derived');
    expect(fallbackHtml).not.toContain('cso-quantity-group--no-notes');
    expect(fallbackHtml.match(/class="cso-quantity-header\b/g)).toHaveLength(2);
    expect(fallbackHtml).toContain(
      'data-section-depth="0" data-section-number="1"',
    );
    expect(fallbackHtml).toContain(
      'data-section-depth="0" data-section-number="2" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">Inputs</span></h2>',
    );
    expect(fallbackHtml).toContain(
      'data-section-depth="0" data-section-number="3" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Calculations</span></h2>',
    );
    expect(fallbackHtml).toContain('Symbol = Value');
    expect(fallbackHtml.match(/class="cso-figure-hero"/g)).toHaveLength(1);
    expect(fallbackHtml.match(/data-source-placement="p-fig-1"/g)).toHaveLength(
      1,
    );
    expect(fallbackHtml.indexOf('cso-figure-hero')).toBeLessThan(
      fallbackHtml.indexOf('data-source-placement="p-width"'),
    );
    expect(fallbackHtml).not.toMatch(/<footer\b/);
    expect(fallbackHtml).not.toContain('cso-keep-with-footer');
    expect(fallbackHtml).not.toContain('Supplied values:');
    expect(fallbackHtml).not.toContain(
      'Numerical verification is reported separately.',
    );

    const declaredHtml = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document: buildDoc(outputIds.slice(0, 7)),
      }),
    );
    expect(declaredHtml).toContain('7 of 14 outputs');
    expect(declaredHtml.match(/class="cso-key-result-row"/g)).toHaveLength(7);
    expect(declaredHtml).toContain('href="#cso-step-3">Step 3</a>');

    const constantsExcludedHtml = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document: buildDoc(undefined, outputIds.slice(0, 12)),
      }),
    );
    const keyResultsSlice = /<aside id="cso-key-results"[\s\S]*?<\/aside>/.exec(
      constantsExcludedHtml,
    )?.[0];
    expect(keyResultsSlice).toBeDefined();
    expect(keyResultsSlice).toContain('2 of 14 outputs');
    expect(keyResultsSlice?.match(/class="cso-key-result-row"/g)).toHaveLength(
      2,
    );
    expect(keyResultsSlice).toContain('Output 13');
    expect(keyResultsSlice).toContain('Output 14');
    expect(keyResultsSlice).not.toContain('Output 12');
  });

  test('#189 wraps each split long-addition term in a single mrow with untrimmed + spacing', () => {
    const nodes: SheetValueNode[] = [];
    const symbols: SheetSymbol[] = [];
    for (let i = 1; i <= 5; i += 1) {
      symbols.push({
        id: `a${i}`,
        glyph: `A_${i}`,
        description: `Term ${i}`,
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: i * 10 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: i * 10 } },
          ],
        },
      });
      nodes.push({ kind: 'symbol', key: `r${i}`, symbolId: `a${i}` });
    }
    let acc = 'r1';
    for (let i = 2; i <= 5; i += 1) {
      const key = `s${i}`;
      nodes.push({
        kind: 'function',
        key,
        functionId: 'fg.add',
        argKeys: [acc, `r${i}`],
      });
      acc = key;
    }
    symbols.push({
      id: 'sum',
      glyph: 'A_t',
      description: 'Total',
      valueTree: {
        rootKey: acc,
        result: { kind: 'number', value: 150 },
        nodes,
      },
    });
    const sheet = makeSheet(symbols);
    const html = renderToStaticMarkup(
      createElement(FormulaSheetValueTree, {
        sheet,
        symbol: sheet.symbols[5],
      }),
    );
    const termMaths = [
      ...html.matchAll(
        /<span class="cso-formula-term"><math class="cso-math" display="inline">([\s\S]*?)<\/math><\/span>/g,
      ),
    ];
    expect(termMaths).toHaveLength(10);
    for (const [, inner] of termMaths) {
      expect(inner.startsWith('<mrow>')).toBe(true);
      expect(inner.endsWith('</mrow>')).toBe(true);
    }
    expect(html.match(/<mo form="infix" lspace="0" rspace="0\.25em">=<\/mo>/g)).toHaveLength(2);
    expect(html.match(/<mo form="infix" lspace="0\.22em" rspace="0\.22em">\+<\/mo>/g)).toHaveLength(8);
    expect(html.match(/<\/span><wbr\/><span class="cso-formula-term">/g)).toHaveLength(8);
  });

  test('SymbolValueMathBlock separates symbolic and numeric equation parts with wbr', () => {
    const sheet = makeSheet([
      {
        id: 'h',
        glyph: 'h_t',
        description: 'Height',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 300 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: 300 } },
          ],
        },
      },
      {
        id: 'half',
        glyph: 'C_z',
        description: 'Half height',
        valueTree: {
          rootKey: 'div',
          result: { kind: 'number', value: 150 },
          nodes: [
            { kind: 'symbol', key: 'h', symbolId: 'h' },
            { kind: 'literal', key: 'two', value: { kind: 'number', value: 2 } },
            {
              kind: 'function',
              key: 'div',
              functionId: 'fg.divide',
              argKeys: ['h', 'two'],
            },
          ],
        },
      },
    ]);
    const both = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol: sheet.symbols[1],
        showGlyph: true,
        showSymbolic: true,
        showNumeric: true,
      }),
    );
    expect(both).toContain('</span><wbr/><span class="cso-eq-part">');

    const symbolicOnly = renderToStaticMarkup(
      createElement(SymbolValueMathBlock, {
        sheet,
        symbol: sheet.symbols[1],
        showGlyph: true,
        showSymbolic: true,
        showNumeric: false,
      }),
    );
    expect(symbolicOnly).not.toContain('<wbr/>');
  });

  test('renders united right-aligned Symbol = Value with left-aligned Unit, single header across prose, and dimensionless Key Results ledger', () => {
    const hash = '0'.repeat(64);
    const moduleId = 'plate.cso.py';
    const loc = (line: number) => ({
      moduleId,
      start: { line, column: 0 },
      end: { line, column: 20 },
    });
    const ratioId = '["symbol","root","ratio"]';
    const rhoId = '["symbol","root","rho"]';
    const rootSecId = '["section","root","main"]';
    const doc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Plate reduction',
      context: [],
      source: {
        kind: 'execution',
        entryModuleId: moduleId,
        entrySourceHash: hash,
        sourceClosureHash: hash,
        function: 'calculate',
        resolvedInputs: { ratio: 45 },
      },
      rootSectionIds: [rootSecId],
      sections: [
        {
          id: rootSecId,
          title: 'Reduction',
          sourcePlacementId: 'sec-root',
          invocationId: 'root',
          localId: 'main',
          location: loc(1),
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-ratio',
              invocationId: 'root',
              localId: 'ratio',
              location: loc(2),
              context: [],
              operands: [],
              symbol: {
                id: ratioId,
                glyph: 'lambda_{ct}',
                description: 'Flat width-to-thickness ratio',
                valueTree: {
                  rootKey: 'v',
                  result: { kind: 'number', value: 45 },
                  nodes: [
                    {
                      mode: 'LITERAL',
                      key: 'v',
                      literal: { kind: 'number', value: 45 },
                    },
                  ],
                },
              },
            },
            {
              kind: 'text',
              id: '["text","root","note-1"]',
              sourcePlacementId: 'p-note',
              invocationId: 'root',
              localId: 'note-1',
              location: loc(3),
              context: [],
              text: { content: 'Compression is positive.' },
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-rho',
              invocationId: 'root',
              localId: 'rho',
              location: loc(4),
              context: [],
              operands: [],
              symbol: {
                id: rhoId,
                glyph: 'rho',
                description: 'Plate buckling reduction factor',
                valueTree: {
                  rootKey: 'v',
                  result: { kind: 'number', value: 0.79494 },
                  nodes: [
                    {
                      mode: 'LITERAL',
                      key: 'v',
                      literal: { kind: 'number', value: 0.79494 },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
      detachedSymbols: [],
      outputSymbolIds: [rhoId],
      assets: [],
      historicalReviews: [],
    });

    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: doc }),
    );
    expect(html).toContain('class="cso-key-results-ledger"');
    expect(html).not.toContain('cso-key-results-ledger--with-units');
    expect(html).not.toContain('cso-key-result-unit');
    expect(html).toContain('href="#cso-step-2">Step 2</a>');
    expect(html).toContain('id="cso-step-2"');
    expect(html.match(/class="cso-quantity-header\b/g)).toHaveLength(2);
    expect(html).toContain('justify-end overflow-visible border-r border-slate-200');
    expect(html).toContain('justify-start overflow-hidden border-r border-slate-200');
    expect(html).toContain('class="cso-quantity-eq" aria-hidden="true">=</span>');
    expect(html).not.toContain('cso-quantity-group--no-notes');
    expect(html).toContain(
      'data-section-depth="0" data-section-number="1"',
    );
    expect(html).toContain(
      'data-section-depth="0" data-section-number="2" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">Inputs</span></h2>',
    );
    expect(html).toContain(
      'data-section-depth="0" data-section-number="3" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Calculations</span></h2>',
    );
  });

  test('numbers nested section headings hierarchically (1, 1.1, 1.1.1) without rendering an inline Contents block', () => {
    const hash = '1'.repeat(64);
    const moduleId = 'nested.cso.py';
    const loc = (line: number) => ({
      moduleId,
      start: { line, column: 0 },
      end: { line, column: 20 },
    });
    const secId = (localId: string) => JSON.stringify(['section', 'root', localId]);
    const makeSection = (
      localId: string,
      title: string,
      line: number,
      childLocalIds: readonly string[] = [],
    ) => ({
      id: secId(localId),
      title,
      sourcePlacementId: `p-${localId}`,
      invocationId: 'root',
      localId,
      location: loc(line),
      context: [],
      items: childLocalIds.map((child, idx) => ({
        kind: 'section' as const,
        id: secId(child),
        sourcePlacementId: `ref-${localId}-${idx}`,
        invocationId: 'root',
        localId: child,
        location: loc(line + idx + 1),
        context: [],
      })),
    });

    const singleRootDoc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Member summary',
      context: [],
      source: {
        kind: 'execution',
        entryModuleId: moduleId,
        entrySourceHash: hash,
        sourceClosureHash: hash,
        function: 'calculate',
        resolvedInputs: {},
      },
      rootSectionIds: [secId('root')],
      sections: [
        makeSection('root', 'Overview', 1, ['props', 'yield-w', 'yield-f', 'gov']),
        makeSection('props', 'Section properties', 10, ['mat', 'geom']),
        makeSection('mat', 'Material properties', 20, ['detail']),
        makeSection('detail', 'Modulus details', 25),
        makeSection('geom', 'Geometry', 30),
        makeSection('yield-w', 'Web yield strength', 40),
        makeSection('yield-f', 'Flange yield strength', 50),
        makeSection('gov', 'Governing resistance', 60),
      ],
      detachedSymbols: [],
      outputSymbolIds: [],
      assets: [],
      historicalReviews: [],
    });

    const singleHtml = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: singleRootDoc }),
    );
    expect(singleHtml).not.toContain('>Overview</h2>');
    expect(singleHtml).toContain(
      'data-section-depth="0" data-section-number="1" class="cso-section-heading"><span class="cso-section-number">1</span> <span class="cso-section-title">Section properties</span></h2>',
    );
    expect(singleHtml).toContain(
      'data-section-depth="1" data-section-number="1.1" class="cso-section-heading"><span class="cso-section-number">1.1</span> <span class="cso-section-title">Material properties</span></h3>',
    );
    expect(singleHtml).toContain(
      'data-section-depth="2" data-section-number="1.1.1" class="cso-section-heading"><span class="cso-section-number">1.1.1</span> <span class="cso-section-title">Modulus details</span></h4>',
    );
    expect(singleHtml).toContain(
      'data-section-depth="1" data-section-number="1.2" class="cso-section-heading"><span class="cso-section-number">1.2</span> <span class="cso-section-title">Geometry</span></h3>',
    );
    expect(singleHtml).toContain(
      'data-section-depth="0" data-section-number="4" class="cso-section-heading"><span class="cso-section-number">4</span> <span class="cso-section-title">Governing resistance</span></h2>',
    );
    expect(singleHtml).not.toContain('cso-toc');
    expect(singleHtml).not.toContain('aria-label="Contents"');

    const multiRootDoc = PreparedDocumentSchema.parse({
      ...singleRootDoc,
      rootSectionIds: [secId('part-a'), secId('part-b')],
      sections: [
        makeSection('part-a', 'Part A', 1, ['sub-a']),
        makeSection('sub-a', 'Sub A', 5),
        makeSection('part-b', 'Part B', 10),
      ],
    });
    const multiHtml = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: multiRootDoc }),
    );
    expect(multiHtml).toContain(
      'data-section-depth="0" data-section-number="1" class="cso-section-heading"><span class="cso-section-number">1</span> <span class="cso-section-title">Part A</span></h2>',
    );
    expect(multiHtml).toContain(
      'data-section-depth="1" data-section-number="1.1" class="cso-section-heading"><span class="cso-section-number">1.1</span> <span class="cso-section-title">Sub A</span></h3>',
    );
    expect(multiHtml).toContain(
      'data-section-depth="0" data-section-number="2" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">Part B</span></h2>',
    );
  });
});
