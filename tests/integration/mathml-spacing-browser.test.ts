import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type {
  SheetDocument,
  SheetSymbol,
  SheetValueNode,
} from '@cs-object/core';
import { FormulaSheet } from '@cs-object/react';
import { chromium } from 'playwright';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

type Expression =
  | number
  | string
  | {
      readonly operation: string;
      readonly args: readonly Expression[];
    };
const operation = (id: string, ...args: Expression[]): Expression => ({
  operation: `fg.${id}`,
  args,
});
const condition = operation('gt', 'area', 'width');
const formulas = {
  simple: operation('cnd', condition, 'area', 'width'),
  tall: operation(
    'cnd',
    condition,
    operation('divide', operation('pow', 'area', 2), 'width'),
    operation('sqrt', 'factor'),
  ),
  nested: operation(
    'cnd',
    condition,
    operation('cnd', condition, 'area', 'width'),
    'factor',
  ),
  fractional: operation(
    'pow',
    operation('add', 'area', 'width'),
    operation('divide', 1, operation('add', 'factor', 2)),
  ),
  powers: operation('pow', 'area', operation('pow', 'width', 'factor')),
  square: operation('pow', 'area', 2),
};

const valueTree = (expression: Expression): SheetSymbol['valueTree'] => {
  const nodes: SheetValueNode[] = [];
  let nextKey = 0;
  const lower = (expression: Expression): string => {
    const key = `node-${nextKey++}`;
    if (typeof expression === 'number') {
      nodes.push({
        kind: 'literal',
        key,
        value: { kind: 'number', value: expression },
      });
    } else if (typeof expression === 'string') {
      nodes.push({ kind: 'symbol', key, symbolId: expression });
    } else {
      const argKeys = expression.args.map(lower);
      nodes.push({
        kind: 'function',
        key,
        functionId: expression.operation,
        argKeys,
      });
    }
    return key;
  };
  return {
    rootKey: lower(expression),
    nodes,
    result: {
      kind: 'number',
      value: typeof expression === 'number' ? expression : 0,
    },
  };
};

// Supplied results are placeholders. This fixture verifies layout, not arithmetic.
const inputSymbols: SheetSymbol[] = [
  {
    id: 'area',
    glyph: 'A_{eff}',
    description: 'Area',
    unit: '',
    valueTree: valueTree(1234.56),
  },
  {
    id: 'width',
    glyph: 'b_{web}',
    description: 'Width',
    unit: '',
    valueTree: valueTree(78.9),
  },
  {
    id: 'factor',
    glyph: 'gamma_{M0}',
    description: 'Factor',
    unit: '',
    valueTree: valueTree(1.25),
  },
];
const require = createRequire(import.meta.url);
const css = readFileSync(require.resolve('@cs-object/react/style.css'), 'utf8');
const markup = Object.entries(formulas)
  .map(([id, expression]) => {
    const sheet: SheetDocument = {
      id,
      title: `Synthetic ${id} layout probe`,
      rootSectionId: 'root',
      sections: [{ id: 'root', title: id, items: [{ kind: 'symbol', id }] }],
      symbols: [
        ...inputSymbols,
        {
          id,
          glyph: `Q_{${id === 'square' ? 'sqr' : id}}`,
          description: id,
          unit: '',
          valueTree: valueTree(expression),
        },
      ],
    };
    return `<section data-probe="${id}">${renderToStaticMarkup(createElement(FormulaSheet, { sheet }))}</section>`;
  })
  .join('');

test('conditional branches and power scripts stay legible in screen and print', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style>${markup}`);
    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      await page.evaluate(() => document.fonts.ready);
      const branches = await page.locator('mtable').evaluateAll((tables) =>
        tables.map((table) => {
          const rows = [...table.querySelectorAll(':scope > mtr')];
          const contentBounds = (row: Element) =>
            [...row.children].map((cell) => {
              const range = document.createRange();
              range.selectNodeContents(cell);
              return range.getBoundingClientRect();
            });
          const first = rows[0];
          const second = rows[1];
          if (!first || !second) throw new Error('Missing conditional branch');
          const firstBounds = contentBounds(first);
          const secondBounds = contentBounds(second);
          const value = firstBounds[0];
          const label = firstBounds[1];
          if (!value || !label)
            throw new Error('Missing branch value or label');
          return {
            formula: table.closest('[data-probe]')?.getAttribute('data-probe'),
            vertical:
              Math.min(...secondBounds.map((b) => b.top)) -
              Math.max(...firstBounds.map((b) => b.bottom)),
            horizontal: label.left - value.right,
          };
        }),
      );
      expect(branches.length).toBeGreaterThan(0);
      for (const gap of branches) {
        expect(
          gap.vertical,
          `${media} ${gap.formula} branch gap`,
        ).toBeGreaterThanOrEqual(4);
        expect(gap.vertical, `${media} excessive branch gap`).toBeLessThan(16);
        expect(
          gap.horizontal,
          `${media} value/condition gap`,
        ).toBeGreaterThanOrEqual(7);
      }
      const scripts = await page.locator('msup').evaluateAll((powers) =>
        powers.map((power) => {
          const base = power.children[0];
          const exponent = power.children[1];
          if (!base || !exponent) throw new Error('Missing power operand');
          const baseBounds = base.getBoundingClientRect();
          const exponentBounds = exponent.getBoundingClientRect();
          return {
            gap: exponentBounds.left - baseBounds.right,
            raised: baseBounds.bottom - exponentBounds.bottom,
            baseSize: Number.parseFloat(getComputedStyle(base).fontSize),
            exponentSize: Number.parseFloat(
              getComputedStyle(exponent).fontSize,
            ),
            leaves: [...exponent.querySelectorAll('mi, mn, mtext')].map(
              (leaf) => Number.parseFloat(getComputedStyle(leaf).fontSize),
            ),
          };
        }),
      );
      for (const script of scripts) {
        expect(script.gap, `${media} detached exponent`).toBeLessThan(3);
        expect(
          script.gap,
          `${media} colliding exponent`,
        ).toBeGreaterThanOrEqual(-0.5);
        expect(script.raised, `${media} exponent position`).toBeGreaterThan(2);
        expect(script.exponentSize, `${media} script size`).toBeLessThan(
          script.baseSize,
        );
        for (const size of script.leaves) {
          expect(size, `${media} exponent leaf size`).toBeLessThanOrEqual(
            script.exponentSize,
          );
          expect(size, `${media} exponent legibility`).toBeGreaterThanOrEqual(
            7,
          );
        }
      }
      // Compound bases and fractional/nested exponents retain their grouping.
      expect(
        await page.locator('[data-probe="fractional"] msup mfrac').count(),
      ).toBeGreaterThan(0);
      expect(
        await page.locator('[data-probe="powers"] msup msup').count(),
      ).toBeGreaterThan(0);
      expect(
        await page
          .locator('[data-probe="fractional"] msup > :first-child')
          .first()
          .textContent(),
      ).toMatch(/\(.*\)/);
    }
  } finally {
    await browser.close();
  }
});

test('split long additions stay inline and draft-literal operators keep horizontal spacing in screen and print', async () => {
  const longAddSheet: SheetDocument = {
    id: 'long-add',
    title: 'Long addition probe',
    rootSectionId: 'root',
    sections: [
      { id: 'root', title: 'Long addition', items: [{ kind: 'symbol', id: 'sum' }] },
    ],
    symbols: [
      ...[1, 2, 3, 4, 5].map((n) => ({
        id: `t${n}`,
        glyph: `A_${n}`,
        description: `Term ${n}`,
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number' as const, value: n * 10 },
          nodes: [{ kind: 'literal' as const, key: 'v', value: { kind: 'number' as const, value: n * 10 } }],
        },
      })),
      {
        id: 'sum',
        glyph: 'A_t',
        description: 'Total',
        valueTree: {
          rootKey: 's5',
          result: { kind: 'number', value: 150 },
          nodes: [
            ...[1, 2, 3, 4, 5].map((n) => ({ kind: 'symbol' as const, key: `r${n}`, symbolId: `t${n}` })),
            { kind: 'function', key: 's2', functionId: 'fg.add', argKeys: ['r1', 'r2'] },
            { kind: 'function', key: 's3', functionId: 'fg.add', argKeys: ['s2', 'r3'] },
            { kind: 'function', key: 's4', functionId: 'fg.add', argKeys: ['s3', 'r4'] },
            { kind: 'function', key: 's5', functionId: 'fg.add', argKeys: ['s4', 'r5'] },
          ],
        },
      },
    ],
  };
  const draftSubSheet: SheetDocument = {
    id: 'draft-sub',
    title: 'Draft subtraction probe',
    rootSectionId: 'root',
    sections: [
      { id: 'root', title: 'Draft subtraction', items: [{ kind: 'symbol', id: 'diff' }] },
    ],
    symbols: [
      {
        id: 'diff',
        glyph: 'e',
        description: 'Difference',
        valueTree: {
          rootKey: 'sub',
          result: { kind: 'number', value: 18.47 },
          nodes: [
            { kind: 'function', key: 'sub', functionId: 'fg.subtract', argKeys: ['l', 'r'] },
            { kind: 'literal', key: 'l', value: { kind: 'number', value: 18.47 }, draft: '18.47' },
            { kind: 'literal', key: 'r', value: { kind: 'number', value: -0 }, draft: '-0.0' },
          ],
        },
      },
    ],
  };
  const probeHtml = [
    `<style>${css}</style>`,
    `<section data-probe="long-add">${renderToStaticMarkup(createElement(FormulaSheet, { sheet: longAddSheet }))}</section>`,
    `<section data-probe="draft-sub">${renderToStaticMarkup(createElement(FormulaSheet, { sheet: draftSubSheet }))}</section>`,
  ].join('');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(probeHtml);
    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      await page.evaluate(() => document.fonts.ready);
      const termsLayout = await page
        .locator('[data-probe="long-add"] .cso-formula-terms')
        .evaluateAll((containers) =>
          containers.map((container) => ({
            termsDisplay: getComputedStyle(container).display,
            termDisplays: [...container.querySelectorAll('.cso-formula-term')].map(
              (term) => getComputedStyle(term).display,
            ),
            mathDisplays: [...container.querySelectorAll('.cso-formula-term > math')].map(
              (math) => getComputedStyle(math).display,
            ),
          })),
        );
      expect(termsLayout).toHaveLength(2);
      for (const group of termsLayout) {
        expect(group.termsDisplay, `${media} formula-terms display`).toBe('block');
        for (const display of group.termDisplays) {
          expect(display, `${media} formula-term display`).toBe('inline');
        }
        for (const display of group.mathDisplays) {
          expect(display, `${media} inline term math display`).toBe('math');
        }
      }

      const terms = await page
        .locator('[data-probe="long-add"] .cso-formula-term')
        .evaluateAll((els) =>
          els.map((el) => {
            const row = el.querySelector('math > mrow');
            const op = row?.children[0]?.getBoundingClientRect();
            const operand = row?.children[1]?.getBoundingClientRect();
            if (!op || !operand) throw new Error('Missing mrow operator/operand');
            const opMidY = (op.top + op.bottom) / 2;
            const operandMidY = (operand.top + operand.bottom) / 2;
            return {
              dx: operand.left - op.right,
              dy: Math.abs(opMidY - operandMidY),
            };
          }),
        );
      expect(terms).toHaveLength(10);
      for (const term of terms) {
        expect(term.dx, `${media} operator to left of operand`).toBeGreaterThanOrEqual(-0.5);
        expect(term.dy, `${media} operator vertically inline with operand`).toBeLessThan(8);
      }

      const minusGaps = await page
        .locator('[data-probe="draft-sub"] mo')
        .evaluateAll((mos) =>
          mos
            .filter((mo) => mo.textContent?.trim() === '\u2212')
            .map((mo) => {
              const prev = mo.previousElementSibling?.getBoundingClientRect();
              const cur = mo.getBoundingClientRect();
              const next = mo.nextElementSibling?.getBoundingClientRect();
              if (!prev || !next) throw new Error('Missing subtraction operands');
              return { left: cur.left - prev.right, right: next.left - cur.right };
            }),
        );
      expect(minusGaps.length).toBeGreaterThan(0);
      for (const gap of minusGaps) {
        expect(gap.left, `${media} space before minus`).toBeGreaterThanOrEqual(2);
        expect(gap.right, `${media} space after minus`).toBeGreaterThanOrEqual(2);
      }
    }
  } finally {
    await browser.close();
  }
});

test('overbar symbols hug their base width and keep tight subscript kerning in screen and print', async () => {
  const overbarSheet: SheetDocument = {
    id: 'overbar-probe',
    title: 'Overbar layout probe',
    rootSectionId: 'root',
    sections: [
      {
        id: 'root',
        title: 'Overbar symbols',
        items: [
          { kind: 'symbol', id: 'plain-lam' },
          { kind: 'symbol', id: 'bar-lam' },
          { kind: 'symbol', id: 'bar-i' },
          { kind: 'symbol', id: 'bar-multi' },
          { kind: 'symbol', id: 'bar-sq' },
        ],
      },
    ],
    symbols: [
      {
        id: 'plain-lam',
        glyph: 'lambda_{p}',
        description: 'Plain lambda',
        valueTree: valueTree(0.97),
      },
      {
        id: 'bar-lam',
        glyph: 'bar(lambda)_{p}',
        description: 'Overbarred lambda',
        valueTree: valueTree(0.97),
      },
      {
        id: 'bar-i',
        glyph: 'bar(i)_{p}',
        description: 'Narrow overbarred i',
        valueTree: valueTree(0.5),
      },
      {
        id: 'bar-multi',
        glyph: 'bar(a+b)',
        description: 'Multi-character overbar',
        valueTree: valueTree(3),
      },
      {
        id: 'bar-sq',
        glyph: 'r_{sq}',
        description: 'Squared overbarred lambda',
        valueTree: valueTree(operation('pow', 'bar-lam', 2)),
      },
    ],
  };
  const probeHtml = `<style>${css}</style><section data-probe="overbar">${renderToStaticMarkup(
    createElement(FormulaSheet, { sheet: overbarSheet }),
  )}</section>`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
    await page.setContent(probeHtml);
    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      await page.evaluate(() => document.fonts.ready);
      const metrics = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.cso-symbol-row')];
        const plainRow = rows[0];
        const plainMsub = plainRow?.querySelector('msub');
        const plainBase = plainMsub?.children[0]?.getBoundingClientRect();
        const plainSub = plainMsub?.children[1]?.getBoundingClientRect();
        if (!plainBase || !plainSub) throw new Error('Missing plain lambda_p');

        const movers = [...document.querySelectorAll('mover')].map((mover) => {
          const base = mover.children[0];
          const rule = mover.children[1];
          if (!base || !rule) throw new Error('Missing mover children');
          const parent = mover.parentElement;
          const sub =
            parent?.tagName.toLowerCase() === 'msub' ||
            parent?.tagName.toLowerCase() === 'msubsup'
              ? parent.children[1]
              : null;
          const rb = base.getBoundingClientRect();
          const rm = mover.getBoundingClientRect();
          const rr = rule.getBoundingClientRect();
          const rs = sub?.getBoundingClientRect();
          const style = getComputedStyle(mover);
          return {
            baseText: base.textContent ?? '',
            baseW: rb.width,
            moverW: rm.width,
            overhang: rm.width - rb.width,
            barTopClearance: rb.top - rm.top,
            borderTopPx: Number.parseFloat(style.borderTopWidth),
            ruleW: rr.width,
            ruleH: rr.height,
            subGap: rs ? rs.left - rb.right : null,
          };
        });
        return {
          plainGap: plainSub.left - plainBase.right,
          movers,
        };
      });

      expect(metrics.movers.length).toBeGreaterThanOrEqual(4);
      for (const item of metrics.movers) {
        expect(item.borderTopPx, `${media} ${item.baseText} border-top`).toBeGreaterThan(0.5);
        expect(item.barTopClearance, `${media} ${item.baseText} bar above base`).toBeGreaterThan(0.5);
        expect(Math.abs(item.overhang), `${media} ${item.baseText} width hugs base`).toBeLessThanOrEqual(0.5);
        expect(item.ruleW, `${media} ${item.baseText} rule width`).toBe(0);
        expect(item.ruleH, `${media} ${item.baseText} rule height`).toBe(0);
        if (item.subGap !== null) {
          expect(
            Math.abs(item.subGap - metrics.plainGap),
            `${media} ${item.baseText} subscript gap matches plain lambda_p`,
          ).toBeLessThanOrEqual(0.5);
        }
      }
    }
  } finally {
    await browser.close();
  }
});

test('equation parts and long-sum terms use inline flow so stretchy fences keep compact spacing and aligned wrapping', async () => {
  const fencedSheet: SheetDocument = {
    id: 'fenced-eq',
    title: 'Fenced equation spacing probe',
    rootSectionId: 'root',
    sections: [
      {
        id: 'root',
        title: 'Section properties',
        items: [
          { kind: 'symbol', id: 'plain' },
          { kind: 'symbol', id: 'fenced' },
        ],
      },
    ],
    symbols: [
      {
        id: 'h',
        glyph: 'h_t',
        description: 'Major outer diameter',
        valueTree: valueTree(300),
      },
      {
        id: 'b',
        glyph: 'b_t',
        description: 'Minor outer diameter',
        valueTree: valueTree(150),
      },
      {
        id: 't',
        glyph: 't_t',
        description: 'Wall thickness',
        valueTree: valueTree(8),
      },
      {
        id: 'plain',
        glyph: 'C_z',
        description: 'Plain fraction',
        valueTree: valueTree(operation('divide', 'h', 2)),
      },
      {
        id: 'fenced',
        glyph: 'Z_{yy}',
        description: 'Nested stretchy fences',
        valueTree: valueTree(
          operation(
            'multiply',
            operation('divide', 4, 3),
            operation(
              'subtract',
              operation(
                'multiply',
                operation('pow', operation('divide', 'h', 2), 2),
                operation('divide', 'b', 2),
              ),
              operation(
                'multiply',
                operation(
                  'pow',
                  operation('subtract', operation('divide', 'h', 2), 't'),
                  2,
                ),
                operation('subtract', operation('divide', 'b', 2), 't'),
              ),
            ),
          ),
        ),
      },
    ],
  };

  const sheetMarkup = renderToStaticMarkup(
    createElement(FormulaSheet, { sheet: fencedSheet }),
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 800 },
    });
    await page.setContent(
      `<style>${css} #narrow [data-formula-sheet]{width:380px;min-width:0;}</style><div id="wide">${sheetMarkup}</div><div id="narrow">${sheetMarkup}</div>`,
    );
    await page.evaluate(() => document.fonts.ready);

    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      const wide = await page.locator('#wide .cso-eq-grid').evaluateAll((grids) =>
        grids.map((grid) => {
          const rhs = grid.querySelector('.cso-eq-rhs');
          if (!rhs) throw new Error('Missing .cso-eq-rhs');
          const parts = [...rhs.querySelectorAll('.cso-eq-part')].map((part) => {
            const math = part.querySelector('math');
            const mrow = math?.firstElementChild;
            const eq = [...part.querySelectorAll('mo')].find(
              (mo) => mo.textContent?.trim() === '=',
            );
            if (!math || !mrow || !eq) {
              throw new Error('Missing equation part MathML nodes');
            }
            const partRect = part.getBoundingClientRect();
            const mathRect = math.getBoundingClientRect();
            const mrowRect = mrow.getBoundingClientRect();
            const eqRect = eq.getBoundingClientRect();
            return {
              partDisplay: getComputedStyle(part).display,
              mathDisplay: getComputedStyle(math).display,
              mathOver: mathRect.width - mrowRect.width,
              left: mathRect.left,
              right: mathRect.right,
              top: mathRect.top,
              bottom: mathRect.bottom,
              partTop: partRect.top,
              eqLeft: eqRect.left,
            };
          });
          return {
            rhsDisplay: getComputedStyle(rhs).display,
            parts,
          };
        }),
      );

      expect(wide).toHaveLength(2);
      for (const row of wide) {
        // Inline flow avoids WebKit's flex/inline-block preferred-width
        // overestimation of stretchy <mo> delimiters.
        expect(row.rhsDisplay, `${media} rhs display`).toBe('block');
        expect(row.parts).toHaveLength(2);
        const [sym, num] = row.parts;
        expect(sym.partDisplay, `${media} part display`).toBe('inline');
        expect(num.partDisplay, `${media} part display`).toBe('inline');
        expect(sym.mathDisplay, `${media} inline math display`).toBe('math');
        expect(num.mathDisplay, `${media} inline math display`).toBe('math');
        expect(Math.abs(sym.mathOver), `${media} sym math overhang`).toBeLessThan(1);
        expect(Math.abs(num.mathOver), `${media} num math overhang`).toBeLessThan(1);
        expect(Math.abs(sym.top - num.top), `${media} same-line parts`).toBeLessThan(10);
      }

      const plainGap = wide[0].parts[1].eqLeft - wide[0].parts[0].right;
      const fencedGap = wide[1].parts[1].eqLeft - wide[1].parts[0].right;
      expect(
        Math.abs(fencedGap - plainGap),
        `${media} fenced vs plain equals gap parity`,
      ).toBeLessThan(1.5);
    }

    await page.emulateMedia({ media: 'screen' });
    const wrapped = await page
      .locator('#narrow .cso-eq-grid')
      .last()
      .evaluate((grid) => {
        const parts = [...grid.querySelectorAll('.cso-eq-part')].map((part) => {
          const math = part.querySelector('math');
          const eq = [...part.querySelectorAll('mo')].find(
            (mo) => mo.textContent?.trim() === '=',
          );
          if (!math || !eq) throw new Error('Missing wrapped equation nodes');
          const mathRect = math.getBoundingClientRect();
          const eqRect = eq.getBoundingClientRect();
          return {
            top: mathRect.top,
            bottom: mathRect.bottom,
            eqLeft: eqRect.left,
          };
        });
        return parts;
      });
    expect(wrapped).toHaveLength(2);
    expect(wrapped[1].top - wrapped[0].bottom).toBeGreaterThanOrEqual(3);
    expect(Math.abs(wrapped[1].eqLeft - wrapped[0].eqLeft)).toBeLessThan(0.5);
  } finally {
    await browser.close();
  }
});
