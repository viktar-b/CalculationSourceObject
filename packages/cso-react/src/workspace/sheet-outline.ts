export const KEY_RESULTS_OUTLINE_ID = '__cso-key-results__';

export interface SheetOutlineEntry {
  readonly id: string;
  readonly kind: 'key-results' | 'section';
  readonly title: string;
  readonly number?: string;
  readonly depth: number;
  readonly invocationId?: string;
  readonly invocationLabel?: string;
}

export interface SheetInvocationEntry {
  readonly id: string;
  readonly parentInvocationId?: string;
  readonly callBindingName?: string;
  readonly moduleId: string;
  readonly function: string;
  readonly label: string;
  readonly sourceHash: string;
  readonly callIndex: number;
  readonly totalCalls: number;
  readonly sectionAnchorId?: string;
  readonly sectionNumber?: string;
  readonly sectionTitle?: string;
  readonly inputs: Readonly<Record<string, number>>;
}

export function extractSheetInvocations(
  doc: Document,
): readonly SheetInvocationEntry[] {
  const template =
    typeof doc.getElementById === 'function'
      ? doc.getElementById('cso-invocations')
      : doc.querySelector('#cso-invocations');
  if (!template) return [];
  const content =
    'content' in template
      ? (template as { content?: { textContent?: string | null } }).content
      : undefined;
  const raw = (
    typeof content?.textContent === 'string'
      ? content.textContent
      : template.textContent
  )?.trim();
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: SheetInvocationEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.id !== 'string' ||
        typeof rec.moduleId !== 'string' ||
        typeof rec.function !== 'string' ||
        typeof rec.label !== 'string' ||
        typeof rec.sourceHash !== 'string' ||
        typeof rec.callIndex !== 'number' ||
        typeof rec.totalCalls !== 'number'
      ) {
        continue;
      }
      const inputs: Record<string, number> = {};
      if (typeof rec.inputs === 'object' && rec.inputs !== null) {
        for (const [k, v] of Object.entries(
          rec.inputs as Record<string, unknown>,
        )) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            inputs[k] = v;
          }
        }
      }
      results.push({
        id: rec.id,
        ...(typeof rec.parentInvocationId === 'string'
          ? { parentInvocationId: rec.parentInvocationId }
          : {}),
        ...(typeof rec.callBindingName === 'string'
          ? { callBindingName: rec.callBindingName }
          : {}),
        moduleId: rec.moduleId,
        function: rec.function,
        label: rec.label,
        sourceHash: rec.sourceHash,
        callIndex: rec.callIndex,
        totalCalls: rec.totalCalls,
        ...(typeof rec.sectionAnchorId === 'string'
          ? { sectionAnchorId: rec.sectionAnchorId }
          : {}),
        ...(typeof rec.sectionNumber === 'string'
          ? { sectionNumber: rec.sectionNumber }
          : {}),
        ...(typeof rec.sectionTitle === 'string'
          ? { sectionTitle: rec.sectionTitle }
          : {}),
        inputs,
      });
    }
    return results;
  } catch {
    return [];
  }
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
    const invocationId =
      heading.getAttribute('data-invocation-id')?.trim() || undefined;
    const invocationLabel =
      heading.getAttribute('data-invocation-label')?.trim() || undefined;
    sections.push({
      id,
      kind: 'section',
      title,
      number,
      depth: explicitDepth ?? outlineIndentDepth(number),
      ...(invocationId !== undefined ? { invocationId } : {}),
      ...(invocationLabel !== undefined ? { invocationLabel } : {}),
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
