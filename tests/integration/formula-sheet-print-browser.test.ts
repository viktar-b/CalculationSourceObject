import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium, type Page } from 'playwright';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { printFormulaSheet } from '../../packages/cso-react/src/formula-sheet/print';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild') as typeof import('esbuild');

declare global {
  interface Window {
    specPrint: typeof printFormulaSheet;
    printProbe: {
      pending: { resolve: () => void; reject: (error: Error) => void }[];
      errors: string[];
      prints: number;
      listeners: Set<EventListenerOrEventListenerObject>;
    };
  }
}

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

const setup = async (): Promise<Page> => {
  const page = await browser.newPage();
  await page.clock.install();
  await page.setContent(
    '<title>Original</title><article data-formula-sheet><img></article>',
  );
  const source = new URL(
    '../../packages/cso-react/src/formula-sheet/print.ts',
    import.meta.url,
  );
  const bundled = esbuild.buildSync({
    entryPoints: [fileURLToPath(source)],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'specPrintBundle',
    platform: 'browser',
  });
  const outputText = bundled.outputFiles[0]?.text;
  if (!outputText) throw new Error('Missing print helper bundle');
  await page.addScriptTag({
    content: `${outputText}; window.specPrint = specPrintBundle.printFormulaSheet;`,
  });
  await page.evaluate(() => {
    window.printProbe = {
      pending: [],
      errors: [],
      prints: 0,
      listeners: new Set(),
    };
    window.print = () => {
      window.printProbe.prints++;
    };
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (
      ...args: Parameters<EventTarget['addEventListener']>
    ) {
      if (this === window && args[0] === 'afterprint' && args[1])
        window.printProbe.listeners.add(args[1]);
      return add.apply(this, args);
    };
    EventTarget.prototype.removeEventListener = function (
      ...args: Parameters<EventTarget['removeEventListener']>
    ) {
      if (this === window && args[0] === 'afterprint' && args[1])
        window.printProbe.listeners.delete(args[1]);
      return remove.apply(this, args);
    };
    HTMLImageElement.prototype.decode = () =>
      new Promise<void>((resolve, reject) => {
        window.printProbe.pending.push({ resolve, reject });
      });
  });
  return page;
};
const start = (page: Page, title = 'First') =>
  page.evaluate(
    (title) =>
      window.specPrint({
        title,
        onError: (error) => window.printProbe.errors.push(String(error)),
      }),
    title,
  );
const snapshot = (page: Page) =>
  page.evaluate(() => ({
    roots: document.querySelectorAll('[data-formula-sheet-print-root]').length,
    printing: document.body.classList.contains('formula-sheet-printing'),
    title: document.title,
    listeners: window.printProbe.listeners.size,
    prints: window.printProbe.prints,
    errors: [...window.printProbe.errors],
  }));
const clean = { roots: 0, printing: false, title: 'Original', listeners: 0 };

test.each(['resolve', 'reject'] as const)(
  'timeout releases ownership and ignores late %s during retry',
  async (settlement) => {
    const page = await setup();
    try {
      expect(await start(page)).toBe(true);
      expect(await start(page, 'Concurrent')).toBe(false);
      await page.clock.runFor(14_000);
      expect(await snapshot(page)).toMatchObject({
        roots: 1,
        printing: true,
        title: 'First',
        listeners: 1,
        prints: 0,
        errors: [],
      });
      await page.clock.runFor(1_100);
      expect(await snapshot(page)).toEqual({
        ...clean,
        prints: 0,
        errors: ['Error: Image preparation timed out before printing.'],
      });
      expect(await start(page, 'Second')).toBe(true);
      const second = await snapshot(page);
      await page.evaluate((settlement) => {
        const pending = window.printProbe.pending[0];
        if (settlement === 'resolve') pending?.resolve();
        else pending?.reject(new Error('Late failure'));
      }, settlement);
      expect(await snapshot(page)).toEqual(second);
      await page.evaluate(() => window.printProbe.pending[1]?.resolve());
      expect(await snapshot(page)).toMatchObject({
        roots: 1,
        title: 'Second',
        prints: 1,
      });
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await page.clock.runFor(30_000);
      expect(await snapshot(page)).toEqual({
        ...clean,
        prints: 1,
        errors: second.errors,
      });
    } finally {
      await page.close();
    }
  },
);

test('ready images print once and fallback cleanup cancels preparation timeout', async () => {
  const page = await setup();
  try {
    await start(page);
    await page.evaluate(() => window.printProbe.pending[0]?.resolve());
    expect(await snapshot(page)).toMatchObject({ roots: 1, prints: 1 });
    await page.clock.runFor(1_100);
    expect(await snapshot(page)).toEqual({ ...clean, prints: 1, errors: [] });
    await page.clock.runFor(30_000);
    expect(await snapshot(page)).toEqual({ ...clean, prints: 1, errors: [] });
  } finally {
    await page.close();
  }
});

test.each(['reject', 'throw', 'print'] as const)(
  '%s errors clean up and report once',
  async (failure) => {
    const page = await setup();
    try {
      await page.evaluate((failure) => {
        HTMLImageElement.prototype.decode = () => {
          if (failure === 'throw') throw new Error('Decode failure');
          return failure === 'reject'
            ? Promise.reject(new Error('Decode failure'))
            : Promise.resolve();
        };
        if (failure === 'print')
          window.print = () => {
            throw new Error('Print failure');
          };
      }, failure);
      await start(page);
      await page.clock.runFor(30_000);
      expect(await snapshot(page)).toEqual({
        ...clean,
        prints: 0,
        errors: [
          failure === 'print'
            ? 'Error: Print failure'
            : 'Error: Decode failure',
        ],
      });
    } finally {
      await page.close();
    }
  },
);

test('printFormulaSheet works on a standalone report DOM without falsely detecting an active print job', async () => {
  const css = readFileSync(
    new URL(import.meta.resolve('@cs-object/react/style.css')),
    'utf8',
  );
  const source = new URL(
    '../../packages/cso-react/src/formula-sheet/print.ts',
    import.meta.url,
  );
  const bundled = esbuild.buildSync({
    entryPoints: [fileURLToPath(source)],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'specPrintBundle',
    platform: 'browser',
  });
  const outputText = bundled.outputFiles[0]?.text;
  if (!outputText) throw new Error('Missing print helper bundle');

  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  try {
    await page.setContent(
      `<!doctype html><html lang="en"><head><title>Standalone Report</title><style>${css}</style></head><body class="cso-standalone-report"><div class="cso-standalone-page"><article data-formula-sheet="true" class="cso-document"><header class="cso-document-header"><h1>Standalone</h1></header></article></div></body></html>`,
    );
    await page.addScriptTag({
      content: `${outputText}; window.specPrint = specPrintBundle.printFormulaSheet;`,
    });
    await page.evaluate(() => {
      window.printProbe = {
        pending: [],
        errors: [],
        prints: 0,
        listeners: new Set(),
      };
      window.print = () => {
        window.printProbe.prints++;
      };
    });

    const before = await page.evaluate(() => ({
      standalone: document.body.classList.contains('cso-standalone-report'),
      printing: document.body.classList.contains('formula-sheet-printing'),
      roots: document.querySelectorAll('[data-formula-sheet-print-root]').length,
    }));
    expect(before).toEqual({ standalone: true, printing: false, roots: 0 });

    const accepted = await page.evaluate(() =>
      window.specPrint({ title: 'Printed standalone' }),
    );
    expect(accepted).toBe(true);

    const duringScreen = await page.evaluate(() => {
      const pageWrap = document.querySelector('.cso-standalone-page');
      const printRoot = document.querySelector('[data-formula-sheet-print-root]');
      if (!pageWrap || !printRoot) throw new Error('Missing wrapper or print root');
      return {
        printing: document.body.classList.contains('formula-sheet-printing'),
        prints: window.printProbe.prints,
        title: document.title,
        pageDisplay: getComputedStyle(pageWrap).display,
        printRootDisplay: getComputedStyle(printRoot).display,
      };
    });
    expect(duringScreen).toEqual({
      printing: true,
      prints: 1,
      title: 'Printed standalone',
      pageDisplay: 'block',
      printRootDisplay: 'none',
    });

    await page.emulateMedia({ media: 'print' });
    const duringPrint = await page.evaluate(() => {
      const pageWrap = document.querySelector('.cso-standalone-page');
      const printRoot = document.querySelector('[data-formula-sheet-print-root]');
      if (!pageWrap || !printRoot) throw new Error('Missing wrapper or print root');
      return {
        pageDisplay: getComputedStyle(pageWrap).display,
        printRootDisplay: getComputedStyle(printRoot).display,
        printRootWidth: printRoot.getBoundingClientRect().width,
      };
    });
    expect(duringPrint.pageDisplay).toBe('none');
    expect(duringPrint.printRootDisplay).toBe('block');
    expect(duringPrint.printRootWidth).toBeCloseTo((190 * 96) / 25.4, 1);

    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const after = await page.evaluate(() => ({
      standalone: document.body.classList.contains('cso-standalone-report'),
      printing: document.body.classList.contains('formula-sheet-printing'),
      roots: document.querySelectorAll('[data-formula-sheet-print-root]').length,
      pageExists: document.querySelector('.cso-standalone-page') !== null,
      title: document.title,
    }));
    expect(after).toEqual({
      standalone: true,
      printing: false,
      roots: 0,
      pageExists: true,
      title: 'Standalone Report',
    });
  } finally {
    await page.close();
  }
});
