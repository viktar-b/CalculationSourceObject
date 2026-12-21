import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Diagnostic, PreparedDocument } from '@cs-object/core';
import { planComparisonParts } from '@cs-object/react/print';
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from 'playwright';
import type { PresentationMapping } from './evidence.ts';
import { buildPreparedHtml } from './prepared-html.ts';
import type { CsoPrintHelper } from './print-helper.ts';

let cachedPrintHelperScript: string | undefined;

function loadPrintHelperScript(): string {
  if (cachedPrintHelperScript !== undefined) {
    return cachedPrintHelperScript;
  }
  const adjacent = fileURLToPath(new URL('./print-helper.js', import.meta.url));
  const path = existsSync(adjacent)
    ? adjacent
    : fileURLToPath(new URL('../dist/print-helper.js', import.meta.url));
  if (!existsSync(path)) {
    throw new Error(
      `Bundled print helper not found at ${adjacent} or ${path}. Run npm run build --workspace @cs-object/cli first.`,
    );
  }
  cachedPrintHelperScript = readFileSync(path, 'utf8');
  return cachedPrintHelperScript;
}

type PrintHelperGlobal = Window & { __csoPrintHelper?: CsoPrintHelper };

export class LayoutInspectionError extends Error {
  constructor(readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map((diagnostic) => diagnostic.message).join('\n'));
  }
}

// Each page.evaluate callback must be self-contained in the browser realm.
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
    )
      throw new Error('Invalid SVG XML');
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
      )
        throw new Error(`Active SVG element ${element.localName}`);
      for (const attr of element.attributes) {
        const name = attr.localName.toLowerCase();
        // Reject styles instead of attempting to sanitize CSS escape syntax.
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
        )
          throw new Error(`Active or external SVG attribute ${attr.name}`);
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
          if (!image.naturalWidth || !image.naturalHeight)
            throw new Error('Image decoded without dimensions');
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

function presentationInput(preparedDocument: PreparedDocument) {
  const symbols = new Map(
    [
      ...preparedDocument.detachedSymbols,
      ...preparedDocument.sections.flatMap((section) =>
        section.items.flatMap((item) =>
          item.kind === 'symbol' ? [item.symbol] : [],
        ),
      ),
    ].map((symbol) => [symbol.id, symbol]),
  );
  return {
    rootSectionIds: preparedDocument.rootSectionIds,
    sections: preparedDocument.sections.map((section) => ({
      id: section.id,
      title: section.title,
      sourcePlacementId: section.sourcePlacementId,
      items: section.items.map((item) => ({
        kind: item.kind,
        sourcePlacementId: item.sourcePlacementId,
        text: item.kind === 'text' ? item.text.content : undefined,
        figure: item.kind === 'figure' ? item.figure : undefined,
        external:
          item.kind === 'externalCall'
            ? {
                id: item.call.id,
                description: item.call.description,
                adapterModuleId: item.call.adapter.moduleId,
                adapterFunction: item.call.adapter.function,
                warnings: item.call.warnings,
                quantities: [
                  ...item.call.inputs.map((quantity, index) => ({
                    quantity,
                    role: 'input',
                    index,
                  })),
                  ...item.call.outputs.map((quantity, index) => ({
                    quantity,
                    role: 'output',
                    index,
                  })),
                ].map(({ quantity, role, index }) => ({
                  name: quantity.name,
                  symbolId: quantity.symbolId,
                  role,
                  index,
                  description:
                    symbols.get(quantity.symbolId)?.description ?? '',
                  comment: symbols.get(quantity.symbolId)?.comment ?? '',
                })),
              }
            : undefined,
      })),
    })),
    assets: preparedDocument.assets.map(({ asset }) => asset),
  };
}

function inspectPreparedPresentationInPage(
  prepared: ReturnType<typeof presentationInput>,
): PresentationMapping[] {
  const normalize = (value: string) => value.replace(/\r\n?/g, '\n');
  const mappings: PresentationMapping[] = [
    { pointer: '/title', role: 'document title', selector: 'h1' },
  ];
  const placements = Array.from(
    document.querySelectorAll<HTMLElement>('[data-source-placement]'),
  );
  function mapItemPlacement(
    item: (typeof prepared.sections)[number]['items'][number],
    itemPointer: string,
  ): void {
    const element = placements.find(
      (element) => element.dataset.sourcePlacement === item.sourcePlacementId,
    );
    if (!element)
      throw new Error(`Missing ordered placement ${item.sourcePlacementId}`);
    const itemSelector = `[data-source-placement=${JSON.stringify(item.sourcePlacementId)}]`;
    switch (item.kind) {
      case 'text':
        if (
          !normalize(element.textContent ?? '').includes(
            normalize(item.text ?? ''),
          )
        )
          throw new Error('Missing authored text');
        mappings.push({
          pointer: `${itemPointer}/text/content`,
          role: 'authored text',
          selector: itemSelector,
        });
        break;
      case 'figure': {
        const image = element.querySelector('img');
        if (
          !image ||
          item.figure?.alt === undefined ||
          normalize(image.alt) !== normalize(item.figure.alt) ||
          element.dataset.assetSha256 !==
            prepared.assets.find((asset) => asset.id === item.figure?.assetId)
              ?.sha256
        )
          throw new Error('Figure identity mismatch');
        mappings.push({
          pointer: `${itemPointer}/figure`,
          role: 'figure with caption and alt text',
          selector: itemSelector,
        });
        break;
      }
      case 'symbol':
      case 'symbolRef':
        if (!element.querySelector('math'))
          throw new Error('Missing mathematical notation');
        mappings.push({
          pointer:
            item.kind === 'symbol'
              ? `${itemPointer}/symbol`
              : `${itemPointer}/id`,
          role: 'engineering row projection: glyph, description, units, active formula, substitution, result and comment; internal fields remain evidence',
          selector: itemSelector,
        });
        break;
      case 'section':
        break;
      case 'externalCall': {
        const external = item.external;
        if (!external || element.dataset.externalCall !== external.id)
          throw new Error('External call identity mismatch');
        const text = normalize(element.textContent ?? '');
        for (const paragraph of normalize(external.description).split(
          /\n\s*\n/u,
        )) {
          if (!text.includes(paragraph))
            throw new Error('Missing external method paragraph');
        }
        if (
          !text.includes(external.adapterModuleId) ||
          !text.includes(external.adapterFunction) ||
          !text.includes(
            'CSO does not check the formulas inside this external calculation.',
          )
        )
          throw new Error('Missing external source or algorithm exclusion');
        const quantities = [
          ...element.querySelectorAll<HTMLElement>('[data-external-quantity]'),
        ];
        if (quantities.length !== external.quantities.length)
          throw new Error('Missing or repeated external input/output row');
        for (const quantity of external.quantities) {
          const row = quantities.find(
            (row) =>
              row.dataset.externalRole === quantity.role &&
              row.dataset.externalIndex === String(quantity.index) &&
              row.dataset.symbolId === quantity.symbolId,
          );
          const rowText = row ? normalize(row.textContent ?? '') : '';
          if (
            !row?.querySelector('.cso-symbol-row math') ||
            !rowText.includes(normalize(quantity.description)) ||
            (quantity.comment && !rowText.includes(normalize(quantity.comment)))
          )
            throw new Error(
              'External quantity must preserve its indexed row, description and comment',
            );
          mappings.push({
            pointer: `${itemPointer}/call/${quantity.role === 'input' ? 'inputs' : 'outputs'}/${quantity.index}`,
            role: `external ${quantity.role} indexed quantity`,
            selector: `${itemSelector} [data-external-role="${quantity.role}"][data-external-index="${quantity.index}"]`,
          });
        }
        for (const warning of external.warnings)
          if (!text.includes(normalize(warning)))
            throw new Error('Missing captured external warning');
        mappings.push({
          pointer: `${itemPointer}/call/description`,
          role: 'external method explanation',
          selector: itemSelector,
        });
        mappings.push({
          pointer: `${itemPointer}/call/adapter`,
          role: 'external adapter label and formula verification exclusion',
          selector: itemSelector,
        });
        break;
      }
      case 'method':
      case 'table':
        mappings.push({
          pointer: itemPointer,
          role:
            item.kind === 'method' ? 'calculation method' : 'comparison table',
          selector: itemSelector,
        });
        break;
    }
  }

  for (const [sectionIndex, section] of prepared.sections.entries()) {
    const pointer = `/sections/${sectionIndex}`;
    const heading = placements.find(
      (element) =>
        element.dataset.sourcePlacement === section.sourcePlacementId,
    );
    const isSingleRoot =
      prepared.rootSectionIds.length === 1 &&
      prepared.rootSectionIds[0] === section.id;
    const isUnwrappedRoot =
      isSingleRoot && heading?.dataset.unwrappedRoot === 'true';
    const headingTitle = isUnwrappedRoot
      ? (heading.dataset.unwrappedRootTitle ?? '')
      : (heading?.querySelector('.cso-section-title')?.textContent ??
        heading?.textContent ??
        '');
    if (!heading || normalize(headingTitle) !== normalize(section.title))
      throw new Error(`Missing section ${section.id}`);
    const selector = `[data-source-placement=${JSON.stringify(section.sourcePlacementId)}]`;
    mappings.push({
      pointer: `${pointer}/title`,
      role: isUnwrappedRoot
        ? 'unwrapped single-root section container (represented by document title)'
        : 'section title',
      selector,
    });
    for (const [itemIndex, item] of section.items.entries()) {
      mapItemPlacement(item, `${pointer}/items/${itemIndex}`);
    }
  }
  for (const element of document.querySelectorAll<HTMLElement>(
    '[data-engineering-value]',
  )) {
    const pointer = element.dataset.engineeringValue;
    if (pointer)
      mappings.push({
        pointer,
        role: 'selected engineering context',
        selector: `[data-engineering-value=${JSON.stringify(pointer)}]`,
      });
  }
  return mappings;
}

// Runs in the browser realm. Descendant bounds matter: an mfrac numerator can
// overflow while the outer math box and its immediate parent still fit.
function inspectLayoutInPage(media: 'screen' | 'print'): Diagnostic[] {
  const sheet = document.querySelector('[data-formula-sheet]');
  if (!sheet) throw new Error('Missing formula sheet');
  const sheetBounds = sheet.getBoundingClientRect();
  const findings = new Map<Element, Diagnostic>();
  function recordOverflow({
    element,
    bounds,
    containerLeft,
    containerRight,
    placement,
    fallback,
    message,
  }: {
    element: Element;
    bounds: DOMRect;
    containerLeft: number;
    containerRight: number;
    placement: Element | null;
    fallback: Element;
    message: string;
  }) {
    if (!bounds.width || !bounds.height) return;
    const overflowPx = Math.max(
      0,
      containerLeft - bounds.left,
      bounds.right - containerRight,
    );
    if (overflowPx <= 2) return;
    const key = placement ?? fallback;
    const previous = findings.get(key);
    if (previous && (previous.layout?.overflowPx ?? 0) >= overflowPx) return;
    const sourcePlacementId =
      placement?.getAttribute('data-source-placement') ?? undefined;
    const selector = sourcePlacementId
      ? `[data-source-placement=${JSON.stringify(sourcePlacementId)}]`
      : '[data-formula-sheet]';
    findings.set(key, {
      code: 'DOCUMENT_LAYOUT_OVERFLOW',
      stage: 'rendering',
      check: 'rendering',
      message: `${message} in ${media} layout: ${selector}, ${element.tagName}, ${overflowPx.toFixed(2)}px beyond content bounds.`,
      layout: {
        media,
        sourcePlacementId,
        selector,
        left: bounds.left,
        right: bounds.right,
        containerLeft,
        containerRight,
        overflowPx,
      },
    });
  }
  for (const math of sheet.querySelectorAll('math')) {
    const placement = math.closest('[data-source-placement]');
    const scroll = math.closest('[data-comparison-scroll]');
    if (scroll) {
      const cell = math.closest('td, th') ?? scroll;
      const cellBounds = cell.getBoundingClientRect();
      for (const element of [math, ...math.querySelectorAll('*')]) {
        recordOverflow({
          element,
          bounds: element.getBoundingClientRect(),
          containerLeft: cellBounds.left,
          containerRight: cellBounds.right,
          placement,
          fallback: cell,
          message: 'Mathematical notation overflows its comparison cell',
        });
      }
      continue;
    }
    const row = math.closest('.cso-symbol-row') ?? sheet;
    const cell = math.closest('td, th') ?? row;
    const rowBounds = cell.getBoundingClientRect();
    let containerLeft = Math.max(sheetBounds.left, rowBounds.left);
    let containerRight = Math.min(sheetBounds.right, rowBounds.right);
    const parent =
      math.closest(
        'td, th, .cso-quantity-symbol-value, .cso-quantity-unit, .cso-key-result-sv, .cso-key-result-unit',
      ) ?? math.parentElement;
    const mathBounds = math.getBoundingClientRect();
    const parentBounds = parent?.getBoundingClientRect();
    const parentOverflow =
      parentBounds !== undefined &&
      (mathBounds.width > parentBounds.width + 2 ||
        mathBounds.left < parentBounds.left - 2 ||
        mathBounds.right > parentBounds.right + 2);
    if (parentOverflow && parentBounds) {
      containerLeft = Math.max(containerLeft, parentBounds.left);
      containerRight = Math.min(containerRight, parentBounds.right);
    }
    for (const element of [math, ...math.querySelectorAll('*')]) {
      recordOverflow({
        element,
        bounds: element.getBoundingClientRect(),
        containerLeft,
        containerRight,
        placement,
        fallback: row,
        message: 'Mathematical notation overflows its cell or sheet',
      });
    }
  }
  for (const svg of sheet.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg')) continue;
    const placement = svg.closest('[data-source-placement]');
    const scroll = svg.closest('[data-comparison-scroll]');
    if (scroll) {
      const cell = svg.closest('td, th') ?? scroll;
      const cellBounds = cell.getBoundingClientRect();
      recordOverflow({
        element: svg,
        bounds: svg.getBoundingClientRect(),
        containerLeft: cellBounds.left,
        containerRight: cellBounds.right,
        placement,
        fallback: cell,
        message: 'Inline graphic overflows its comparison cell',
      });
      continue;
    }
    const container = svg.closest('td, th, .cso-symbol-row') ?? sheet;
    const containerBounds = container.getBoundingClientRect();
    recordOverflow({
      element: svg,
      bounds: svg.getBoundingClientRect(),
      containerLeft: Math.max(sheetBounds.left, containerBounds.left),
      containerRight: Math.min(sheetBounds.right, containerBounds.right),
      placement,
      fallback: container,
      message: 'Inline graphic overflows its cell or sheet',
    });
  }
  // Element boxes alone miss text painted beyond an otherwise fitting block.
  // Range rectangles measure that text against the same printable sheet bounds.
  for (const element of sheet.querySelectorAll('*')) {
    if (element.closest('math') || element.closest('svg')) continue;
    const rectangles = [element.getBoundingClientRect()];
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim())
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      rectangles.push(...range.getClientRects());
    }
    for (const bounds of rectangles) {
      const scroll = element.closest('[data-comparison-scroll]');
      if (scroll) {
        const cell = element.closest('td, th');
        if (cell && cell !== element) {
          const cellBounds = cell.getBoundingClientRect();
          recordOverflow({
            element,
            bounds,
            containerLeft: cellBounds.left,
            containerRight: cellBounds.right,
            placement: element.closest('[data-source-placement]'),
            fallback: cell,
            message: 'Comparison cell content overflows its cell',
          });
        }
        continue;
      }
      recordOverflow({
        element,
        bounds,
        containerLeft: sheetBounds.left,
        containerRight: sheetBounds.right,
        placement: element.closest('[data-source-placement]'),
        fallback: sheet,
        message: 'Document content exceeds printable sheet width',
      });
    }
  }
  for (const scroll of sheet.querySelectorAll('[data-comparison-scroll]')) {
    const bounds = scroll.getBoundingClientRect();
    recordOverflow({
      element: scroll,
      bounds,
      containerLeft: sheetBounds.left,
      containerRight: sheetBounds.right,
      placement: scroll.closest('[data-source-placement]'),
      fallback: sheet,
      message: 'Comparison scroll region exceeds the sheet',
    });
    if (media === 'screen') {
      const contentLeft = bounds.left;
      const contentRight = contentLeft + scroll.scrollWidth;
      for (const cell of scroll.querySelectorAll(
        '[data-comparison-column], [data-comparison-label]',
      )) {
        const cellBounds = cell.getBoundingClientRect();
        recordOverflow({
          element: cell,
          bounds: cellBounds,
          containerLeft: contentLeft,
          containerRight: contentRight,
          placement: scroll.closest('[data-source-placement]'),
          fallback: scroll,
          message: 'Comparison cell is outside its scroll region',
        });
      }
    }
  }
  return [...findings.values()];
}

export function launchSharedBrowser(): Promise<Browser> {
  return chromium.launch({ headless: true, timeout: 30_000 });
}

async function withPreparedPage<T>(
  document: PreparedDocument,
  html: string,
  usePage: (page: Page, presentation: PresentationMapping[]) => Promise<T>,
  signal?: AbortSignal,
  sharedBrowser?: Browser,
  printHelperScript?: string,
): Promise<T> {
  const ownsBrowser = sharedBrowser === undefined;
  const browser = sharedBrowser ?? (await launchSharedBrowser());
  let context: BrowserContext | undefined;
  const abort = () => {
    if (ownsBrowser) {
      void browser.close().catch(() => {});
    } else if (context) {
      void context.close().catch(() => {});
    }
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    signal?.throwIfAborted();
    context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const requests: string[] = [];
    await page.route('**/*', (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.evaluate(assertPassiveSvgAssetsInPage, document.assets);
    // Inject the bundled print helper into the blank page before setContent(html)
    // so window.__csoPrintHelper persists without disabling the document's strict CSP.
    await page.addScriptTag({
      content: printHelperScript ?? loadPrintHelperScript(),
    });
    await page.setContent(html, { waitUntil: 'load', timeout: 15_000 });
    const diagnostics: Diagnostic[] = [];
    let comparisonPlans: ReturnType<typeof planComparisonParts> = [];
    for (const media of ['screen', 'print'] satisfies Array<
      'screen' | 'print'
    >) {
      await page.emulateMedia({ media });
      await page.evaluate(waitForPrintAssetsInPage);
      if (media === 'screen') {
        comparisonPlans = planComparisonParts(
          await page.evaluate(() => {
            const helper = (window as PrintHelperGlobal).__csoPrintHelper;
            if (!helper) throw new Error('Missing CSO print helper');
            return helper.measureComparisons();
          }),
        );
      }
      if (media === 'print') {
        diagnostics.push(
          ...(await page.evaluate((plans) => {
            const helper = (window as PrintHelperGlobal).__csoPrintHelper;
            if (!helper) throw new Error('Missing CSO print helper');
            return helper.renderComparisonParts(plans);
          }, comparisonPlans)),
        );
      }
      diagnostics.push(...(await page.evaluate(inspectLayoutInPage, media)));
    }
    if (requests.length)
      throw new Error(
        `Document attempted external requests: ${requests.join(', ')}`,
      );
    if (diagnostics.length) throw new LayoutInspectionError(diagnostics);
    const presentation = await page.evaluate(
      inspectPreparedPresentationInPage,
      presentationInput(document),
    );
    return await usePage(page, presentation);
  } finally {
    signal?.removeEventListener('abort', abort);
    if (ownsBrowser) {
      await browser.close();
    } else if (context) {
      await context.close().catch(() => {});
    }
  }
}

export function inspectPreparedHtml(
  document: PreparedDocument,
  html: string,
  browser?: Browser,
  printHelperScript?: string,
): Promise<PresentationMapping[]> {
  return withPreparedPage(
    document,
    html,
    async (_page, presentation) => presentation,
    undefined,
    browser,
    printHelperScript,
  );
}

export function renderPreparedPdf(
  document: PreparedDocument,
  html = buildPreparedHtml(document),
  signal?: AbortSignal,
  browser?: Browser,
  printHelperScript?: string,
): Promise<{ pdf: Buffer; presentation: PresentationMapping[] }> {
  return withPreparedPage(
    document,
    html,
    async (page, presentation) => {
      let printTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const pdf = await Promise.race([
          page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '0', right: '0', bottom: '0', left: '0' },
          }),
          new Promise<never>((_, reject) => {
            printTimer = setTimeout(
              () => reject(new Error('PDF printing timed out')),
              30_000,
            );
          }),
        ]);
        return { pdf, presentation };
      } finally {
        clearTimeout(printTimer);
      }
    },
    signal,
    browser,
    printHelperScript,
  );
}
