const GREEK_ASCII: Readonly<Record<string, string>> = {
  '\u03b1': 'alpha',
  '\u03b2': 'beta',
  '\u03b3': 'gamma',
  '\u03b4': 'delta',
  '\u03b5': 'epsilon',
  '\u03f5': 'epsilon',
  '\u03b6': 'zeta',
  '\u03b7': 'eta',
  '\u03b8': 'theta',
  '\u03d1': 'theta',
  '\u03b9': 'iota',
  '\u03ba': 'kappa',
  '\u03bb': 'lambda',
  '\u03bc': 'mu',
  '\u03bd': 'nu',
  '\u03be': 'xi',
  '\u03bf': 'omicron',
  '\u03c0': 'pi',
  '\u03d6': 'pi',
  '\u03c1': 'rho',
  '\u03f1': 'rho',
  '\u03c3': 'sigma',
  '\u03c2': 'sigma',
  '\u03c4': 'tau',
  '\u03c5': 'upsilon',
  '\u03c6': 'phi',
  '\u03d5': 'phi',
  '\u03c7': 'chi',
  '\u03c8': 'psi',
  '\u03c9': 'omega',
  '\u0391': 'alpha',
  '\u0392': 'beta',
  '\u0393': 'gamma',
  '\u0394': 'delta',
  '\u0395': 'epsilon',
  '\u0396': 'zeta',
  '\u0397': 'eta',
  '\u0398': 'theta',
  '\u0399': 'iota',
  '\u039a': 'kappa',
  '\u039b': 'lambda',
  '\u039c': 'mu',
  '\u039d': 'nu',
  '\u039e': 'xi',
  '\u039f': 'omicron',
  '\u03a0': 'pi',
  '\u03a1': 'rho',
  '\u03a3': 'sigma',
  '\u03a4': 'tau',
  '\u03a5': 'upsilon',
  '\u03a6': 'phi',
  '\u03a7': 'chi',
  '\u03a8': 'psi',
  '\u03a9': 'omega',
};

const SYMBOL_ASCII: Readonly<Record<string, string>> = {
  '\u2212': '-',
  '\u2264': '<=',
  '\u2265': '>=',
  '\u2260': '!=',
  '\u00d7': '*',
  '\u00b7': '*',
  '\u00b1': '+-',
  '\u221e': 'inf',
  '\u221a': 'sqrt',
  '\u2208': 'in',
};

const OVERBAR_CHARS = new Set(['\u00af', '\u203e', '\u0304', '\u0305', '_']);

const FORMULA_SPLIT_OPERATORS = new Set([
  '=',
  '+',
  '-',
  '\u2212',
  '\u00b7',
  '\u00d7',
  '*',
  '/',
  '<',
  '>',
  '\u2264',
  '\u2265',
  '\u2260',
  '\u2208',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
]);

const SKIP_TEXT_PARENTS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TITLE',
  'MATH',
  'SVG',
]);

export interface NormalizedSearchQuery {
  readonly rawLower: string;
  readonly asciiExpr: string;
  readonly asciiPlain: string;
  readonly compact: string;
  readonly requiresBar: boolean;
}

function replaceMathUnicode(input: string): string {
  let out = '';
  for (const ch of input) {
    if (ch === '\u0304' || ch === '\u0305') continue;
    const greek = GREEK_ASCII[ch];
    if (greek) {
      out += greek;
      continue;
    }
    const sym = SYMBOL_ASCII[ch];
    if (sym) {
      out += sym;
      continue;
    }
    out += ch;
  }
  return out;
}

function stripDecorators(input: string): string {
  return input
    .replaceAll('{', '')
    .replaceAll('}', '')
    .replaceAll('"', '')
    .replaceAll("'", '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([_,^])\s*/g, '$1')
    .trim();
}

function stripBarSyntax(input: string): string {
  return input.replace(/bar\(([^)]+)\)/g, '$1');
}

function toCompact(input: string): string {
  return stripBarSyntax(input).replace(/[\s_,^()]+/g, '');
}

export function normalizePageSearchQuery(
  raw: string,
): NormalizedSearchQuery | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const rawLower = trimmed.toLowerCase();
  const hasBarSyntax =
    /\bbar\(/i.test(trimmed) ||
    [...trimmed].some(
      (ch) =>
        ch === '\u00af' ||
        ch === '\u203e' ||
        ch === '\u0304' ||
        ch === '\u0305',
    );
  const asciiExpr = stripDecorators(replaceMathUnicode(trimmed).toLowerCase());
  const asciiPlain = stripBarSyntax(asciiExpr);
  const compact = toCompact(asciiPlain);
  return {
    rawLower,
    asciiExpr,
    asciiPlain,
    compact,
    requiresBar: hasBarSyntax,
  };
}

interface MathForms {
  readonly expr: string;
  readonly plain: string;
  readonly compact: string;
  readonly hasBar: boolean;
}

function elementTag(node: Element): string {
  return (node.localName || node.tagName).toLowerCase();
}

function isOverbarAccent(node: Element): boolean {
  const text = (node.textContent ?? '').trim();
  if (!text) return false;
  return [...text].every((ch) => OVERBAR_CHARS.has(ch));
}

function serializeMathNode(node: Element): { expr: string; hasBar: boolean } {
  const tag = elementTag(node);
  const children = [...node.children];
  if (tag === 'mi' || tag === 'mn' || tag === 'mtext' || tag === 'mo') {
    return { expr: (node.textContent ?? '').trim(), hasBar: false };
  }
  if (tag === 'msub' && children.length >= 2) {
    const base = serializeMathNode(children[0]);
    const sub = serializeMathNode(children[1]);
    return {
      expr: `${base.expr}_${sub.expr}`,
      hasBar: base.hasBar || sub.hasBar,
    };
  }
  if (tag === 'msup' && children.length >= 2) {
    const base = serializeMathNode(children[0]);
    const sup = serializeMathNode(children[1]);
    return {
      expr: `${base.expr}^${sup.expr}`,
      hasBar: base.hasBar || sup.hasBar,
    };
  }
  if (tag === 'msubsup' && children.length >= 3) {
    const base = serializeMathNode(children[0]);
    const sub = serializeMathNode(children[1]);
    const sup = serializeMathNode(children[2]);
    return {
      expr: `${base.expr}_${sub.expr}^${sup.expr}`,
      hasBar: base.hasBar || sub.hasBar || sup.hasBar,
    };
  }
  if (tag === 'mover' && children.length >= 2) {
    const base = serializeMathNode(children[0]);
    if (isOverbarAccent(children[1])) {
      return { expr: `bar(${base.expr})`, hasBar: true };
    }
    const over = serializeMathNode(children[1]);
    return { expr: `${base.expr}${over.expr}`, hasBar: base.hasBar };
  }
  if (tag === 'munder' && children.length >= 2) {
    const base = serializeMathNode(children[0]);
    const under = serializeMathNode(children[1]);
    return {
      expr: `${base.expr}_${under.expr}`,
      hasBar: base.hasBar || under.hasBar,
    };
  }
  if (tag === 'msqrt') {
    const inner = children.map(serializeMathNode);
    return {
      expr: `sqrt(${inner.map((part) => part.expr).join('')})`,
      hasBar: inner.some((part) => part.hasBar),
    };
  }
  if (tag === 'mfrac' && children.length >= 2) {
    const num = serializeMathNode(children[0]);
    const den = serializeMathNode(children[1]);
    return {
      expr: `${num.expr}/${den.expr}`,
      hasBar: num.hasBar || den.hasBar,
    };
  }
  const parts = children.map(serializeMathNode);
  return {
    expr: parts.map((part) => part.expr).join(''),
    hasBar: parts.some((part) => part.hasBar),
  };
}

export function extractMathForms(node: Element): MathForms {
  const { expr, hasBar } = serializeMathNode(node);
  const asciiExpr = stripDecorators(replaceMathUnicode(expr).toLowerCase());
  const asciiPlain = stripBarSyntax(asciiExpr);
  return {
    expr: asciiExpr,
    plain: asciiPlain,
    compact: toCompact(asciiPlain),
    hasBar,
  };
}

export function matchesMathForms(
  forms: MathForms,
  query: NormalizedSearchQuery,
): boolean {
  if (query.requiresBar && !forms.hasBar) return false;
  if (query.requiresBar) {
    if (forms.expr.includes(query.asciiExpr)) return true;
    const queryNoBar = query.asciiPlain;
    if (queryNoBar && forms.plain.includes(queryNoBar)) return true;
    return query.compact.length > 0 && forms.compact.includes(query.compact);
  }
  if (query.asciiPlain && forms.plain.includes(query.asciiPlain)) return true;
  if (query.asciiExpr && forms.expr.includes(query.asciiExpr)) return true;
  if (query.compact.length >= 2 && forms.compact.includes(query.compact)) {
    return true;
  }
  return false;
}

function containsFormulaOperator(node: Element): boolean {
  const tag = elementTag(node);
  if (tag === 'mo') {
    const text = (node.textContent ?? '').trim();
    return FORMULA_SPLIT_OPERATORS.has(text);
  }
  if (tag === 'mfrac' || tag === 'msqrt' || tag === 'mtable') return true;
  for (const child of node.children) {
    if (containsFormulaOperator(child)) return true;
  }
  return false;
}

function collectMathMatches(
  node: Element,
  query: NormalizedSearchQuery,
  out: Element[],
): boolean {
  if (isSrOnlyElement(node)) return false;
  const tag = elementTag(node);

  if (
    tag === 'mover' &&
    node.children.length >= 2 &&
    isOverbarAccent(node.children[1])
  ) {
    const forms = extractMathForms(node);
    if (matchesMathForms(forms, query)) {
      out.push(node);
      return true;
    }
    return false;
  }

  if (
    (tag === 'msub' ||
      tag === 'msup' ||
      tag === 'msubsup' ||
      tag === 'munder') &&
    !containsFormulaOperator(node)
  ) {
    const childHits: Element[] = [];
    for (const child of node.children) {
      collectMathMatches(child, query, childHits);
    }
    if (childHits.length > 0) {
      out.push(...childHits);
      return true;
    }
    const forms = extractMathForms(node);
    if (matchesMathForms(forms, query)) {
      out.push(node);
      return true;
    }
    return false;
  }

  if (tag === 'mi' || tag === 'mn' || tag === 'mtext') {
    const forms = extractMathForms(node);
    if (matchesMathForms(forms, query)) {
      out.push(node);
      return true;
    }
    return false;
  }

  let foundChild = false;
  for (const child of node.children) {
    if (collectMathMatches(child, query, out)) {
      foundChild = true;
    }
  }
  if (foundChild) return true;

  if (tag === 'math') {
    const forms = extractMathForms(node);
    if (matchesMathForms(forms, query)) {
      out.push(node);
      return true;
    }
  }
  return false;
}

interface TextMatchRange {
  readonly start: number;
  readonly end: number;
}

function findNormalizedTextMatches(
  text: string,
  query: NormalizedSearchQuery,
): TextMatchRange[] {
  const ranges: TextMatchRange[] = [];
  const lower = text.toLowerCase();
  const directNeedle = query.rawLower;
  if (directNeedle.length > 0) {
    let from = 0;
    while (from < lower.length) {
      const idx = lower.indexOf(directNeedle, from);
      if (idx === -1) break;
      ranges.push({ start: idx, end: idx + directNeedle.length });
      from = idx + directNeedle.length;
    }
    if (ranges.length > 0) return ranges;
  }

  // Fallback: Greek/bar-normalized text search (e.g. querying "lambda_p" finds "λ̄_p" in notes).
  const normChars: string[] = [];
  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    const step = ch.length;
    if (ch === '\u0304' || ch === '\u0305') {
      if (normToOrigEnd.length > 0) {
        normToOrigEnd[normToOrigEnd.length - 1] = i + step;
      }
      i += step;
      continue;
    }
    const mapped = GREEK_ASCII[ch] ?? SYMBOL_ASCII[ch] ?? ch.toLowerCase();
    for (const mch of mapped) {
      normChars.push(mch);
      normToOrigStart.push(i);
      normToOrigEnd.push(i + step);
    }
    i += step;
  }
  const normalized = normChars.join('');
  const needle = query.asciiPlain;
  if (!needle) return [];
  let from = 0;
  while (from < normalized.length) {
    const idx = normalized.indexOf(needle, from);
    if (idx === -1) break;
    const start = normToOrigStart[idx];
    const end = normToOrigEnd[idx + needle.length - 1];
    if (start !== undefined && end !== undefined && end > start) {
      ranges.push({ start, end });
    }
    from = idx + needle.length;
  }
  return ranges;
}

export function clearPageSearchHighlights(doc: Document): void {
  for (const mathHit of [...doc.querySelectorAll('[data-cso-math-hit]')]) {
    mathHit.removeAttribute('data-cso-math-hit');
    mathHit.removeAttribute('data-cso-search-active');
  }
  const parents = new Set<Node>();
  for (const mark of [...doc.querySelectorAll('mark[data-cso-search-hit]')]) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parents.add(parent);
  }
  for (const parent of parents) {
    parent.normalize();
  }
}

function isSrOnlyElement(el: Element): boolean {
  if (el.classList) return el.classList.contains('sr-only');
  const className = el.getAttribute?.('class');
  return (
    typeof className === 'string' &&
    className.trim().split(/\s+/).includes('sr-only')
  );
}

function isInsideSkippedElement(node: Node): boolean {
  let current: Node | null = node.parentNode;
  while (current && current.nodeType === 1) {
    const el = current as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP_TEXT_PARENTS.has(tag) || isSrOnlyElement(el)) return true;
    current = current.parentNode;
  }
  return false;
}

export function applyPageSearchHighlights(
  doc: Document,
  rawQuery: string,
): Element[] {
  clearPageSearchHighlights(doc);
  const query = normalizePageSearchQuery(rawQuery);
  if (!query || !doc.body) return [];

  const textNodes: Text[] = [];
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    if (
      textNode.nodeValue &&
      textNode.nodeValue.trim().length > 0 &&
      !isInsideSkippedElement(textNode)
    ) {
      textNodes.push(textNode);
    }
    current = walker.nextNode();
  }

  const hits: Element[] = [];
  for (const textNode of textNodes) {
    const content = textNode.nodeValue ?? '';
    const ranges = findNormalizedTextMatches(content, query);
    if (ranges.length === 0) continue;
    const parent = textNode.parentNode;
    if (!parent) continue;
    const frag = doc.createDocumentFragment();
    let cursor = 0;
    for (const range of ranges) {
      if (range.start > cursor) {
        frag.appendChild(
          doc.createTextNode(content.slice(cursor, range.start)),
        );
      }
      const mark = doc.createElement('mark');
      mark.setAttribute('data-cso-search-hit', 'true');
      mark.textContent = content.slice(range.start, range.end);
      frag.appendChild(mark);
      hits.push(mark);
      cursor = range.end;
    }
    if (cursor < content.length) {
      frag.appendChild(doc.createTextNode(content.slice(cursor)));
    }
    parent.replaceChild(frag, textNode);
  }

  for (const mathEl of doc.body.querySelectorAll('math')) {
    if (isSrOnlyElement(mathEl) || isInsideSkippedElement(mathEl)) continue;
    const mathHits: Element[] = [];
    collectMathMatches(mathEl, query, mathHits);
    for (const hit of mathHits) {
      hit.setAttribute('data-cso-math-hit', 'true');
      hits.push(hit);
    }
  }

  // Sort in visual DOM document order so Prev / Next flows top-to-bottom.
  hits.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    if (pos & 4 /* DOCUMENT_POSITION_FOLLOWING */) return -1;
    if (pos & 2 /* DOCUMENT_POSITION_PRECEDING */) return 1;
    return 0;
  });

  return hits;
}

export function setActivePageSearchMatch(
  matches: readonly Element[],
  activeIndex: number,
  options?: { readonly scroll?: boolean },
): void {
  for (const el of matches) {
    el.removeAttribute('data-cso-search-active');
  }
  if (matches.length === 0) return;
  const clamped =
    ((activeIndex % matches.length) + matches.length) % matches.length;
  const target = matches[clamped];
  if (!target) return;
  target.setAttribute('data-cso-search-active', 'true');
  if (
    options?.scroll !== false &&
    typeof target.scrollIntoView === 'function'
  ) {
    target.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest',
    });
  }
}
