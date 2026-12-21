import {
  LayoutInspectionError,
  type PresentationMapping,
  renderPreparedPdf,
} from '@cs-object/cli/pdf';
import { HttpError, sha256 } from '@cs-object/cli/server';
import type { PreparedDocument } from '@cs-object/core';
import chromium from '@sparticuz/chromium';
import { type Browser, chromium as playwrightChromium } from 'playwright-core';
import { getPdfFontsCss, getPrintHelperScript } from './manifest.ts';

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

export async function renderVerifiedPdf(
  document: PreparedDocument,
  html: string,
): Promise<{
  readonly bytes: Buffer;
  readonly sha256: string;
  readonly presentation: PresentationMapping[];
}> {
  const browser = await getBrowser();
  const pdfFontsCss = getPdfFontsCss();
  const htmlWithFonts = html.includes('</head>')
    ? html.replace('</head>', `<style>${pdfFontsCss}</style></head>`)
    : `<style>${pdfFontsCss}</style>${html}`;
  try {
    const rendered = await renderPreparedPdf(
      document,
      htmlWithFonts,
      AbortSignal.timeout(45_000),
      browser,
      getPrintHelperScript(),
    );
    return {
      bytes: rendered.pdf,
      sha256: sha256(rendered.pdf),
      presentation: rendered.presentation,
    };
  } catch (error) {
    if (error instanceof LayoutInspectionError) {
      throw new HttpError(422, error.message, error.diagnostics);
    }
    throw error;
  }
}
