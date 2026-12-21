import type { Diagnostic, PreparedDocument } from '@cs-object/core';
import { planComparisonParts } from '@cs-object/react/print';
import chromium from '@sparticuz/chromium';
import {
  type Browser,
  type BrowserContext,
  chromium as playwrightChromium,
} from 'playwright-core';
import { getPdfFontsCss, getPrintHelperScript } from './manifest.ts';
import { HttpError, sha256 } from './request-parsing.ts';

interface PrintHelperApi {
  measureComparisons(): Parameters<typeof planComparisonParts>[0];
  renderComparisonParts(
    plans: ReturnType<typeof planComparisonParts>,
  ): Diagnostic[];
}

type PrintHelperWindow = Window & { __csoPrintHelper?: PrintHelperApi };

let sharedBrowserPromise: Promise<Browser> | undefined;

async function getBrowser(): Promise<Browser> {
  if (sharedBrowserPromise) {
    try {
      const existing = await sharedBrowserPromise;
      if (existing.isConnected()) return existing;
    } catch {
      // Fall through to launch a fresh browser.
    }
    sharedBrowserPromise = undefined;
  }
  const launch = async (): Promise<Browser> => {
    if (process.env.CSO_USE_LOCAL_CHROMIUM === '1') {
      return playwrightChromium.launch({ headless: true, timeout: 30_000 });
    }
    chromium.setGraphicsMode = false;
    const executablePath = await chromium.executablePath();
    return playwrightChromium.launch({
      args: chromium.args,
      executablePath,
      headless: true,
      timeout: 30_000,
    });
  };
  sharedBrowserPromise = launch();
  try {
    return await sharedBrowserPromise;
  } catch (error) {
    sharedBrowserPromise = undefined;
    throw error;
  }
}

function assertPassiveSvgAssetsInPage(
  assets: PreparedDocument['assets'],
): void {
  for (const resolved of assets) {
    if (resolved.asset.mediaType !== 'image/svg+xml') continue;
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(resolved.dataUrl.split(',')[1]), (c) =>
        c.charCodeAt(0),
      ),
    );
    const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml');
    if (
      parsed.querySelector('parsererror') ||
      parsed.documentElement.localName !== 'svg' ||
      parsed.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg'
    ) {
      throw new Error('Invalid SVG XML');
    }
    const walker = parsed.createTreeWalker(
      parsed,
      NodeFilter.SHOW_PROCESSING_INSTRUCTION |
        NodeFilter.SHOW_DOCUMENT_TYPE |
        NodeFilter.SHOW_ENTITY_REFERENCE,
    );
    const disallowed = walker.nextNode();
    if (disallowed) throw new Error(`Active SVG node ${disallowed.nodeName}`);
    const forbidden = new Set([
      'script',
      'foreignobject',
      'iframe',
      'object',
      'embed',
      'audio',
      'video',
      'a',
      'animate',
      'animatetransform',
      'animatemotion',
      'discard',
      'set',
      'style',
    ]);
    for (const element of parsed.querySelectorAll('*')) {
      if (
        element.namespaceURI !== 'http://www.w3.org/2000/svg' ||
        forbidden.has(element.localName.toLowerCase())
      ) {
        throw new Error(`Active SVG element ${element.localName}`);
      }
      for (const attr of element.attributes) {
        const name = attr.localName.toLowerCase();
        if (
          name.startsWith('on') ||
          name === 'style' ||
          name === 'base' ||
          ((name === 'href' || name === 'src') &&
            !/^#[^\s]*$/.test(attr.value)) ||
          (attr.namespaceURI === null &&
            !name.startsWith('aria-') &&
            !name.startsWith('data-') &&
            /\\|\/\*/.test(attr.value)) ||
          (/url\s*\(/i.test(attr.value) &&
            !/^url\(\s*#[A-Za-z_][\w.-]*\s*\)$/.test(attr.value))
        ) {
          throw new Error(`Active or external SVG attribute ${attr.name}`);
        }
      }
    }
  }
}

async function waitForPrintAssetsInPage(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.ready,
        ...Array.from(document.images, async (image) => {
          await image.decode();
          if (!image.naturalWidth || !image.naturalHeight) {
            throw new Error('Image decoded without dimensions');
          }
        }),
      ]),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Image/font readiness timed out')),
          15_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function inspectSheetOverflowInPage(media: 'screen' | 'print'): Diagnostic[] {
  const tolerancePx = 2;
  const sheet = document.querySelector<HTMLElement>('[data-formula-sheet]');
  if (!sheet) {
    return [
      {
        code: 'DOCUMENT_LAYOUT_OVERFLOW',
        stage: 'rendering',
        check: 'rendering',
        message: 'Prepared formula sheet root is missing',
      },
    ];
  }
  const sheetBounds = sheet.getBoundingClientRect();
  const findings: Diagnostic[] = [];
  if (sheet.scrollWidth > sheet.clientWidth + tolerancePx) {
    findings.push({
      code: 'DOCUMENT_LAYOUT_OVERFLOW',
      stage: 'rendering',
      check: 'rendering',
      message: `Prepared sheet overflows ${media} container width (${Math.ceil(sheet.scrollWidth - sheet.clientWidth)}px)`,
    });
  }
  for (const math of sheet.querySelectorAll('math')) {
    const bounds = math.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    if (math.closest('[data-comparison-scroll]') && media === 'screen') {
      continue;
    }
    const overflowRight = bounds.right - sheetBounds.right;
    const overflowLeft = sheetBounds.left - bounds.left;
    if (overflowRight > tolerancePx || overflowLeft > tolerancePx) {
      findings.push({
        code: 'DOCUMENT_LAYOUT_OVERFLOW',
        stage: 'rendering',
        check: 'rendering',
        message: `Mathematical expression exceeds ${media} sheet width (${Math.ceil(Math.max(overflowRight, overflowLeft))}px)`,
      });
      break;
    }
  }
  return findings;
}

export async function renderVerifiedPdf(
  document: PreparedDocument,
  html: string,
): Promise<{ readonly bytes: Buffer; readonly sha256: string }> {
  const browser = await getBrowser();
  let context: BrowserContext | undefined;
  try {
    context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const blockedRequests: string[] = [];
    await page.route('**/*', (route) => {
      blockedRequests.push(route.request().url());
      return route.abort();
    });
    await page.evaluate(assertPassiveSvgAssetsInPage, document.assets);
    await page.addScriptTag({ content: getPrintHelperScript() });
    const pdfFontsCss = getPdfFontsCss();
    const htmlWithFonts = html.includes('</head>')
      ? html.replace('</head>', `<style>${pdfFontsCss}</style></head>`)
      : `<style>${pdfFontsCss}</style>${html}`;
    await page.setContent(htmlWithFonts, {
      waitUntil: 'load',
      timeout: 20_000,
    });

    const diagnostics: Diagnostic[] = [];
    let comparisonPlans: ReturnType<typeof planComparisonParts> = [];
    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      await page.evaluate(waitForPrintAssetsInPage);
      if (media === 'screen') {
        comparisonPlans = planComparisonParts(
          await page.evaluate(() => {
            const helper = (window as PrintHelperWindow).__csoPrintHelper;
            if (!helper) throw new Error('Missing CSO print helper');
            return helper.measureComparisons();
          }),
        );
      } else {
        diagnostics.push(
          ...(await page.evaluate((plans) => {
            const helper = (window as PrintHelperWindow).__csoPrintHelper;
            if (!helper) throw new Error('Missing CSO print helper');
            return helper.renderComparisonParts(plans);
          }, comparisonPlans)),
        );
      }
      diagnostics.push(
        ...(await page.evaluate(inspectSheetOverflowInPage, media)),
      );
    }

    if (blockedRequests.length > 0) {
      throw new HttpError(
        422,
        `Document attempted external requests: ${blockedRequests.join(', ')}`,
      );
    }
    if (diagnostics.length > 0) {
      throw new HttpError(
        422,
        diagnostics.map((d) => d.message).join('\n'),
        diagnostics,
      );
    }

    const bytes = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
    });
    return { bytes, sha256: sha256(bytes) };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
  }
}
