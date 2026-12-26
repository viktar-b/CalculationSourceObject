export const KEY_RESULTS_OUTLINE_ID = '__cso-key-results__';

export interface SheetOutlineEntry {
  readonly id: string;
  readonly kind: 'key-results' | 'section';
  readonly title: string;
  readonly number?: string;
  readonly depth: number;
}

export interface OutlinePosition {
  readonly id: string;
  readonly top: number;
}

const MAX_OUTLINE_DEPTH = 3;

function clampOutlineDepth(depth: number): number {
  return Math.min(MAX_OUTLINE_DEPTH, Math.max(0, depth));
}

function parseSectionDepth(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/u.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? clampOutlineDepth(parsed) : undefined;
}

function outlineIndentDepth(sectionNumber: string | undefined): number {
  if (!sectionNumber) return 0;
  const parts = sectionNumber.split('.').filter((part) => part.length > 0);
  return clampOutlineDepth(parts.length - 1);
}

function extractHeadingTitle(heading: Element): string {
  const titleNode = heading.querySelector('.cso-section-title');
  const raw = titleNode?.textContent ?? heading.textContent ?? '';
  return raw.replace(/\s+/gu, ' ').trim();
}

/**
 * Extracts navigable outline entries from a prepared formula sheet document.
 * Returns an empty list for single-section sheets so simple reports stay calm.
 */
export function extractSheetOutline(
  doc: Document,
): readonly SheetOutlineEntry[] {
  const headings = [...doc.querySelectorAll('.cso-section-heading')];
  const sections: SheetOutlineEntry[] = [];
  let fallbackIndex = 0;

  for (const heading of headings) {
    const title = extractHeadingTitle(heading);
    if (title.length === 0) continue;
    const section = heading.closest('section[id]');
    let id = section?.getAttribute('id') ?? heading.getAttribute('id') ?? '';
    if (id.length === 0) {
      fallbackIndex += 1;
      id = `cso-outline-section-${fallbackIndex}`;
      (section ?? heading).setAttribute('id', id);
    }
    const number =
      heading.getAttribute('data-section-number')?.trim() || undefined;
    const explicitDepth = parseSectionDepth(
      heading.getAttribute('data-section-depth'),
    );
    sections.push({
      id,
      kind: 'section',
      title,
      number,
      depth: explicitDepth ?? outlineIndentDepth(number),
    });
  }

  if (sections.length < 2) {
    return [];
  }

  const entries: SheetOutlineEntry[] = [];
  const keyResultsEl = doc.querySelector('.cso-key-results');
  if (keyResultsEl) {
    const keyResultsHeading =
      typeof keyResultsEl.querySelector === 'function'
        ? keyResultsEl.querySelector('[data-section-number]')
        : null;
    const keyResultsNumber =
      keyResultsHeading?.getAttribute?.('data-section-number')?.trim() ||
      undefined;
    const keyResultsId =
      typeof keyResultsEl.getAttribute === 'function'
        ? keyResultsEl.getAttribute('id')?.trim() || undefined
        : undefined;
    entries.push({
      id: keyResultsId ?? KEY_RESULTS_OUTLINE_ID,
      kind: 'key-results',
      title: 'Key results',
      ...(keyResultsNumber !== undefined ? { number: keyResultsNumber } : {}),
      depth: 0,
    });
  }
  entries.push(...sections);
  return entries;
}

export function findOutlineTarget(doc: Document, id: string): Element | null {
  if (id === KEY_RESULTS_OUTLINE_ID || id === 'cso-key-results') {
    return (
      (typeof doc.getElementById === 'function'
        ? doc.getElementById('cso-key-results')
        : null) ?? doc.querySelector('.cso-key-results')
    );
  }
  return doc.getElementById(id);
}

/**
 * Resolves the active outline entry given viewport-relative top offsets.
 * Picks the last entry whose top has reached or passed `activationOffset`.
 */
export function resolveActiveOutlineId(
  positions: readonly OutlinePosition[],
  activationOffset = 80,
): string | undefined {
  if (positions.length === 0) return undefined;
  let active = positions[0].id;
  for (const position of positions) {
    if (position.top <= activationOffset) {
      active = position.id;
    } else {
      break;
    }
  }
  return active;
}
