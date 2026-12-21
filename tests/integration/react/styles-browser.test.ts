import { readFileSync } from 'node:fs';
import {
  createSheetFromCalculationSourceObject,
  ExecutionResponseSchema,
} from '@cs-object/core';
import {
  FormulaSheet,
  PreparedFormulaSheet,
  prepareExecutionDocument,
} from '@cs-object/react';
import { chromium } from 'playwright';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

test('packaged styles retain sheet utilities, responsive spacing and print dimensions', async () => {
  const response = ExecutionResponseSchema.parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../fixtures/contract-cases/two-panel-success.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  if (!response.ok) {
    throw new Error('Expected the synthetic calculation to succeed');
  }
  const { sheet } = createSheetFromCalculationSourceObject(
    response.execution.cso,
    {
      id: 'style-check',
      label: 'Synthetic style check',
    },
  );
  const css = readFileSync(
    new URL(import.meta.resolve('@cs-object/react/style.css')),
    'utf8',
  );
  const html = renderToStaticMarkup(createElement(FormulaSheet, { sheet }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    await page.setContent(`<style>${css}</style>${html}`);
    const element = page.locator('[data-formula-sheet]');
    const dimensions = await element.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        width: node.getBoundingClientRect().width,
        padding: Number.parseFloat(style.paddingLeft),
        border: style.borderTopWidth,
      };
    });
    expect(dimensions.width).toBeCloseTo((210 * 96) / 25.4, 1);
    expect(dimensions.padding).toBeCloseTo((5 * 96) / 25.4, 1);
    expect(dimensions.border).toBe('1px');
    const section = page.locator('[class~="md:px-0"]').first();
    expect(
      await section.evaluate((node) => getComputedStyle(node).borderTopWidth),
    ).toBe('1px');
    expect(
      await section.evaluate((node) => getComputedStyle(node).paddingLeft),
    ).toBe('0px');
    await page.setViewportSize({ width: 768, height: 1000 });
    expect(
      await section.evaluate((node) => getComputedStyle(node).paddingLeft),
    ).toBe('0px');
    await page.setViewportSize({ width: 767, height: 1000 });
    expect(
      await section.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).paddingLeft),
      ),
    ).toBeCloseTo((3 * 96) / 25.4, 1);
    await page.setViewportSize({ width: 390, height: 1000 });
    expect(
      await section.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).paddingLeft),
      ),
    ).toBeCloseTo((3 * 96) / 25.4, 1);
    await page.emulateMedia({ media: 'print' });
    expect(
      await element.evaluate((node) => node.getBoundingClientRect().width),
    ).toBeCloseTo((190 * 96) / 25.4, 1);
    expect(
      await element.evaluate((node) => getComputedStyle(node).paddingLeft),
    ).toBe('0px');
  } finally {
    await browser.close();
  }
});

test('standalone and direct prepared reports render an A4 frame on screen while keeping a 190mm printable sheet', async () => {
  const response = ExecutionResponseSchema.parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../fixtures/contract-cases/two-panel-success.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  if (!response.ok) {
    throw new Error('Expected the synthetic calculation to succeed');
  }
  const document = prepareExecutionDocument({
    execution: response.execution,
    assets: [],
  });
  const css = readFileSync(
    new URL(import.meta.resolve('@cs-object/react/style.css')),
    'utf8',
  );
  const markup = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document }),
  );
  const mm = (value: number) => (value * 96) / 25.4;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1200 },
    });
    await page.setContent(
      `<!doctype html><html lang="en"><head><style>${css}</style></head><body class="cso-standalone-report"><div class="cso-standalone-page">${markup}</div></body></html>`,
    );
    const standalone = await page.evaluate(() => {
      const root = globalThis.document.querySelector('.cso-standalone-page');
      const sheet = globalThis.document.querySelector('[data-formula-sheet]');
      if (!root || !sheet) throw new Error('Missing standalone report nodes');
      const rootRect = root.getBoundingClientRect();
      const sheetRect = sheet.getBoundingClientRect();
      const rootStyle = getComputedStyle(root);
      const sheetStyle = getComputedStyle(sheet);
      return {
        rootWidth: rootRect.width,
        rootHeight: rootRect.height,
        rootBorder: rootStyle.borderTopWidth,
        rootShadow: rootStyle.boxShadow,
        insetLeft: sheetRect.left - rootRect.left,
        insetRight: rootRect.right - sheetRect.right,
        sheetWidth: sheetRect.width,
        sheetPadding: Number.parseFloat(sheetStyle.paddingLeft),
        sheetBorder: sheetStyle.borderTopWidth,
      };
    });
    expect(standalone.rootWidth).toBeCloseTo(mm(210), 1);
    expect(standalone.rootHeight).toBeGreaterThanOrEqual(mm(297) - 1);
    expect(standalone.rootBorder).toBe('1px');
    expect(standalone.rootShadow).not.toBe('none');
    expect(standalone.insetLeft).toBeCloseTo(mm(10), 1);
    expect(standalone.insetRight).toBeCloseTo(mm(10), 1);
    expect(standalone.sheetWidth).toBeCloseTo(mm(190), 1);
    expect(standalone.sheetPadding).toBe(0);
    expect(standalone.sheetBorder).toBe('0px');

    // Narrow viewports preserve right desk padding when scrolling horizontally.
    await page.setViewportSize({ width: 600, height: 1000 });
    const narrow = await page.evaluate(() => {
      const root = globalThis.document.querySelector('.cso-standalone-page');
      if (!root) throw new Error('Missing standalone page');
      const rootRect = root.getBoundingClientRect();
      return {
        right: rootRect.right,
        scrollWidth: globalThis.document.documentElement.scrollWidth,
      };
    });
    expect(narrow.scrollWidth - narrow.right).toBeGreaterThanOrEqual(7);

    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => {
      const root = globalThis.document.querySelector('.cso-standalone-page');
      const sheet = globalThis.document.querySelector('[data-formula-sheet]');
      if (!root || !sheet) throw new Error('Missing standalone report nodes');
      const rootStyle = getComputedStyle(root);
      const sheetStyle = getComputedStyle(sheet);
      return {
        rootWidth: root.getBoundingClientRect().width,
        rootPadding: Number.parseFloat(rootStyle.paddingLeft),
        rootBorder: rootStyle.borderTopWidth,
        rootShadow: rootStyle.boxShadow,
        sheetWidth: sheet.getBoundingClientRect().width,
        sheetShadow: sheetStyle.boxShadow,
      };
    });
    expect(printed.rootWidth).toBeCloseTo(mm(190), 1);
    expect(printed.rootPadding).toBe(0);
    expect(printed.rootBorder).toBe('0px');
    expect(printed.rootShadow).toBe('none');
    expect(printed.sheetWidth).toBeCloseTo(mm(190), 1);
    expect(printed.sheetShadow).toBe('none');

    // Embedded preview attribute lets styles.css adapt standalone reports natively
    // without injected override sheets.
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 820, height: 1000 });
    await page.setContent(
      `<!doctype html><html lang="en" data-cso-preview="embedded"><head><style>${css}</style></head><body class="cso-standalone-report" data-cso-preview="embedded"><div class="cso-standalone-page">${markup}</div></body></html>`,
    );
    const embedded = await page.evaluate(() => {
      const root = globalThis.document.querySelector('.cso-standalone-page');
      const sheet = globalThis.document.querySelector('[data-formula-sheet]');
      if (!root || !sheet) throw new Error('Missing embedded preview nodes');
      const bodyStyle = getComputedStyle(globalThis.document.body);
      const rootStyle = getComputedStyle(root);
      return {
        bodyBg: bodyStyle.backgroundColor,
        bodyPadding: Number.parseFloat(bodyStyle.paddingLeft),
        rootWidth: root.getBoundingClientRect().width,
        rootBorder: rootStyle.borderTopWidth,
        rootShadow: rootStyle.boxShadow,
        sheetWidth: sheet.getBoundingClientRect().width,
      };
    });
    expect(embedded.bodyBg).toBe('rgb(255, 255, 255)');
    expect(embedded.bodyPadding).toBe(0);
    expect(embedded.rootWidth).toBeCloseTo(820, 1);
    expect(embedded.rootBorder).toBe('0px');
    expect(embedded.rootShadow).toBe('none');
    expect(embedded.sheetWidth).toBeLessThan(820);

    // Direct PreparedFormulaSheet (.cso-document) shares the same A4 screen frame.
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.setContent(`<style>${css}</style>${markup}`);
    const direct = await page.evaluate(() => {
      const sheet = globalThis.document.querySelector('[data-formula-sheet]');
      if (!sheet) throw new Error('Missing direct sheet');
      const rect = sheet.getBoundingClientRect();
      const style = getComputedStyle(sheet);
      return {
        width: rect.width,
        height: rect.height,
        border: style.borderTopWidth,
        shadow: style.boxShadow,
        innerWidth:
          rect.width -
          Number.parseFloat(style.borderLeftWidth) -
          Number.parseFloat(style.borderRightWidth) -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight),
      };
    });
    expect(direct.width).toBeCloseTo(mm(210), 1);
    expect(direct.height).toBeGreaterThanOrEqual(mm(297) - 1);
    expect(direct.border).toBe('1px');
    expect(direct.shadow).not.toBe('none');
    expect(direct.innerWidth).toBeCloseTo(mm(190), 1);

    // Host apps importing @cs-object/react/style.css keep their own :root and body styles.
    await page.setContent(
      `<!doctype html><html lang="en"><head><style>:root { color-scheme: dark; background: rgb(17, 24, 39); } body { background: rgb(17, 24, 39); color: rgb(249, 250, 251); font-family: Georgia, serif; }</style><style>${css}</style></head><body>${markup}</body></html>`,
    );
    const hostStyles = await page.evaluate(() => {
      const rootStyle = getComputedStyle(globalThis.document.documentElement);
      const bodyStyle = getComputedStyle(globalThis.document.body);
      const sheet = globalThis.document.querySelector('[data-formula-sheet]');
      if (!sheet) throw new Error('Missing hosted sheet');
      const sheetStyle = getComputedStyle(sheet);
      return {
        rootColorScheme: rootStyle.colorScheme,
        rootBg: rootStyle.backgroundColor,
        bodyBg: bodyStyle.backgroundColor,
        bodyColor: bodyStyle.color,
        bodyFont: bodyStyle.fontFamily,
        sheetBg: sheetStyle.backgroundColor,
        sheetColor: sheetStyle.color,
      };
    });
    expect(hostStyles.rootColorScheme).toBe('dark');
    expect(hostStyles.rootBg).toBe('rgb(17, 24, 39)');
    expect(hostStyles.bodyBg).toBe('rgb(17, 24, 39)');
    expect(hostStyles.bodyColor).toBe('rgb(249, 250, 251)');
    expect(hostStyles.bodyFont).toContain('Georgia');
    expect(hostStyles.sheetBg).toBe('rgb(255, 255, 255)');
    expect(hostStyles.sheetColor).toBe('rgb(16, 24, 40)');
  } finally {
    await browser.close();
  }
});
