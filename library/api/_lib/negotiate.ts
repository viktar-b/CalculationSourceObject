export interface MediaRange {
  readonly type: string;
  readonly subtype: string;
  readonly q: number;
  readonly order: number;
  readonly specificity: number;
}

function parseQuality(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

export function parseAcceptHeader(
  header: string | null,
): readonly MediaRange[] {
  if (!header?.trim()) {
    return [{ type: '*', subtype: '*', q: 1, order: 0, specificity: 0 }];
  }
  const ranges: MediaRange[] = [];
  const parts = header.split(',');
  for (let index = 0; index < parts.length; index += 1) {
    const token = parts[index].trim();
    if (!token) continue;
    const segments = token.split(';').map((segment) => segment.trim());
    const media = segments[0]?.toLowerCase() ?? '';
    const slash = media.indexOf('/');
    if (slash <= 0 || slash === media.length - 1) continue;
    const type = media.slice(0, slash).trim();
    const subtype = media.slice(slash + 1).trim();
    if (!type || !subtype) continue;

    let q = 1;
    let valid = true;
    for (let i = 1; i < segments.length; i += 1) {
      const eq = segments[i].indexOf('=');
      if (eq <= 0) continue;
      const key = segments[i].slice(0, eq).trim().toLowerCase();
      const val = segments[i].slice(eq + 1).trim();
      if (key === 'q') {
        const parsedQ = parseQuality(val);
        if (parsedQ === undefined) {
          valid = false;
          break;
        }
        q = parsedQ;
        break;
      }
    }
    if (!valid) continue;

    const specificity = type === '*' ? 0 : subtype === '*' ? 1 : 2;
    ranges.push({ type, subtype, q, order: index, specificity });
  }

  if (ranges.length === 0) {
    return [{ type: '*', subtype: '*', q: 1, order: 0, specificity: 0 }];
  }
  return ranges;
}

function bestMatchForCandidate(
  candidate: string,
  ranges: readonly MediaRange[],
): {
  readonly q: number;
  readonly specificity: number;
  readonly order: number;
} {
  const [candType, candSubtype] = candidate.toLowerCase().split('/');
  let best:
    | {
        readonly q: number;
        readonly specificity: number;
        readonly order: number;
      }
    | undefined;

  for (const range of ranges) {
    const matches =
      (range.type === '*' && range.subtype === '*') ||
      (range.type === candType && range.subtype === '*') ||
      (range.type === candType && range.subtype === candSubtype);
    if (!matches) continue;
    if (
      !best ||
      range.specificity > best.specificity ||
      (range.specificity === best.specificity && range.q > best.q)
    ) {
      best = { q: range.q, specificity: range.specificity, order: range.order };
    }
  }
  return best ?? { q: 0, specificity: -1, order: Number.MAX_SAFE_INTEGER };
}

/**
 * Negotiate the best response media type from `candidates` (ordered by server
 * preference on ties when wildcards match) according to RFC 9110 `Accept`.
 * Returns `undefined` when every candidate is explicitly rejected (`q=0`).
 */
export function negotiateContentType<const T extends string>(
  acceptHeader: string | null,
  candidates: readonly T[],
): T | undefined {
  const ranges = parseAcceptHeader(acceptHeader);
  let winner:
    | {
        readonly candidate: T;
        readonly q: number;
        readonly specificity: number;
        readonly order: number;
        readonly candidateIndex: number;
      }
    | undefined;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const match = bestMatchForCandidate(candidate, ranges);
    if (match.q <= 0) continue;
    if (!winner) {
      winner = {
        candidate,
        q: match.q,
        specificity: match.specificity,
        order: match.order,
        candidateIndex: i,
      };
      continue;
    }
    if (
      match.q > winner.q ||
      (match.q === winner.q && match.specificity > winner.specificity) ||
      (match.q === winner.q &&
        match.specificity === winner.specificity &&
        match.specificity === 2 &&
        match.order < winner.order)
    ) {
      winner = {
        candidate,
        q: match.q,
        specificity: match.specificity,
        order: match.order,
        candidateIndex: i,
      };
    }
  }

  return winner?.candidate;
}

export function prefersMarkdown(acceptHeader: string | null): boolean {
  if (!acceptHeader?.trim()) return false;
  return (
    negotiateContentType(acceptHeader, ['text/html', 'text/markdown']) ===
    'text/markdown'
  );
}
