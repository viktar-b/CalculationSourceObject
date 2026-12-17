import { Fragment, type ReactElement, type ReactNode } from 'react';

const INLINE_TOKEN_PATTERN =
  /(https?:\/\/\S+)|(<=|>=|!=)|( \* )(?=[0-9A-Za-z\u0370-\u03FF([{])|([A-Za-z\u0370-\u03FF]\u0304?)(?:_\{([^}]+)\}|_([A-Za-z0-9\u0370-\u03FF](?:[A-Za-z0-9\u0370-\u03FF,]{0,8}[A-Za-z0-9\u0370-\u03FF])?))(?:\^\{([^}]+)\}|\^([−\-+]?\d+(?:\.\d+)?))?(?![A-Za-z0-9_])|([A-Za-z0-9\u0370-\u03FF])(?:\^\{([^}]+)\}|\^([−\-+]?\d+(?:\.\d+)?))(?![A-Za-z0-9_])/gu;

const BOUNDARY_BEFORE = /^$|^[\s([={,;:+−\-/<>"'“≤≥≠\u0394]$/u;
const MULTIPLY_BEFORE = /^[0-9A-Za-z\u0370-\u03FF)\]}]$/u;
const BULLET_LINE_PATTERN = /^(?:-\s+|•\s+)(.*)$/u;

const COMPARISON_GLYPHS: Readonly<Record<string, string>> = {
  '<=': '\u2264',
  '>=': '\u2265',
  '!=': '\u2260',
};

const formatExponent = (exponent: string): string =>
  exponent.replace(/-/gu, '\u2212');

const pushText = (nodes: ReactNode[], chunk: string): void => {
  if (!chunk) return;
  const lastIndex = nodes.length - 1;
  const last = lastIndex >= 0 ? nodes[lastIndex] : undefined;
  if (typeof last === 'string') {
    nodes[lastIndex] = last + chunk;
  } else {
    nodes.push(chunk);
  }
};

export function formatInlineMath(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  if (!text) return nodes;
  const pattern = new RegExp(INLINE_TOKEN_PATTERN.source, 'gu');
  let cursor = 0;
  let tokenKey = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    const start = match.index;
    const prev = start > 0 ? text[start - 1] : '';
    const [
      full,
      url,
      comparison,
      multiply,
      subBase,
      subBraced,
      subPlain,
      subSupBraced,
      subSupPlain,
      supBase,
      supBraced,
      supPlain,
    ] = match;

    if (multiply !== undefined && !MULTIPLY_BEFORE.test(prev)) {
      pushText(nodes, text.slice(cursor, start + 1));
      cursor = start + 1;
      pattern.lastIndex = cursor;
      match = pattern.exec(text);
      continue;
    }
    if (subBase !== undefined && !BOUNDARY_BEFORE.test(prev)) {
      pushText(nodes, text.slice(cursor, start + 1));
      cursor = start + 1;
      pattern.lastIndex = cursor;
      match = pattern.exec(text);
      continue;
    }

    pushText(nodes, text.slice(cursor, start));

    if (url !== undefined) {
      pushText(nodes, url);
    } else if (comparison !== undefined) {
      pushText(nodes, COMPARISON_GLYPHS[comparison] ?? comparison);
    } else if (multiply !== undefined) {
      pushText(nodes, ' \u00b7 ');
    } else if (subBase !== undefined) {
      const sub = subBraced ?? subPlain ?? '';
      const sup = subSupBraced ?? subSupPlain;
      const key = `m-${tokenKey++}`;
      nodes.push(
        <Fragment key={key}>
          <i>{subBase}</i>
          <sub>{sub}</sub>
          {sup !== undefined ? <sup>{formatExponent(sup)}</sup> : null}
        </Fragment>,
      );
    } else if (supBase !== undefined) {
      const sup = supBraced ?? supPlain ?? '';
      const key = `s-${tokenKey++}`;
      nodes.push(
        <Fragment key={key}>
          {supBase}
          <sup>{formatExponent(sup)}</sup>
        </Fragment>,
      );
    } else {
      pushText(nodes, full);
    }

    cursor = start + full.length;
    match = pattern.exec(text);
  }
  pushText(nodes, text.slice(cursor));
  return nodes;
}

export function formatUnitText(unit: string): ReactNode {
  if (!unit) return unit;
  const normalized = unit.replace(/\s*\*\s*/gu, '\u00b7');
  const nodes = formatInlineMath(normalized);
  return nodes.length === 1 ? nodes[0] : nodes;
}

export function FormattedProse({
  text,
  preserveRawText = false,
  inline = false,
  className,
}: {
  readonly text: string;
  readonly preserveRawText?: boolean;
  readonly inline?: boolean;
  readonly className?: string;
}): ReactElement {
  if (inline) {
    return <span className={className}>{formatInlineMath(text)}</span>;
  }

  const normalized = text.replace(/\r\n?/gu, '\n');
  const rawBlocks = normalized.split(/\n\s*\n/u);
  const blocks: ReactElement[] = [];
  let blockKey = 0;

  for (const rawBlock of rawBlocks) {
    if (!rawBlock.trim()) continue;
    const lines = rawBlock.split('\n');
    let paragraphLines: string[] = [];
    let bulletItems: string[] = [];

    const flushParagraph = (): void => {
      if (paragraphLines.length === 0) return;
      const joined = paragraphLines.join(' ').trim();
      paragraphLines = [];
      if (!joined) return;
      blocks.push(<p key={`p-${blockKey++}`}>{formatInlineMath(joined)}</p>);
    };

    const flushBullets = (): void => {
      if (bulletItems.length === 0) return;
      const items = bulletItems;
      bulletItems = [];
      const listKey = `u-${blockKey++}`;
      blocks.push(
        <ul key={listKey} className="cso-prose-list">
          {items.map((item, itemIndex) => (
            <li key={`${listKey}-${itemIndex}`}>{formatInlineMath(item)}</li>
          ))}
        </ul>,
      );
    };

    for (const line of lines) {
      const bulletMatch = BULLET_LINE_PATTERN.exec(line.trimStart());
      if (bulletMatch) {
        flushParagraph();
        bulletItems.push(bulletMatch[1].trim());
      } else {
        flushBullets();
        paragraphLines.push(line);
      }
    }
    flushParagraph();
    flushBullets();
  }

  const bodyClass = className ? `cso-prose-body ${className}` : 'cso-prose-body';
  if (preserveRawText) {
    return (
      <>
        <span className="sr-only">{text}</span>
        <div className={bodyClass} aria-hidden="true">
          {blocks}
        </div>
      </>
    );
  }
  return <div className={bodyClass}>{blocks}</div>;
}
