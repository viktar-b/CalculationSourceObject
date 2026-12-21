import { parseNotation, type PreparedDocumentItem } from '@cs-object/core';
import type { CSSProperties, ReactElement } from 'react';
import { NotationMathmlView } from '../ascii-math/NotationMathmlView.tsx';
import { renderScientificMathml } from './SymbolDomainView.tsx';

const PRECONDITION_PREFIX = 'Input requirement:';
const PRECONDITION_CONDITION_MARKER = 'Condition:';
const CONDITION_KEYWORD_PATTERN = /^(and|or|not|xor)(?![\p{L}\p{M}\p{N}_])/u;
const CONDITION_NUMBER_PATTERN = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/u;
const CONDITION_NOTATION_PATTERN =
  /^(?:\\bar\{[^{}]+\}|\\[A-Za-z]+|[\p{L}\p{M}][\p{L}\p{M}\p{N}]*'*)(?:_(?:\{[^{}]+\}|[\p{L}\p{M}\p{N}_']+(?:,[\p{L}\p{M}\p{N}_']+)*))?(?:\^(?:\{[^{}]+\}|[\p{L}\p{M}\p{N}]+))?/u;

const MULTI_CHAR_OPS = new Map<string, string>([
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['==', '='],
  ['**', '^'],
  ['//', '//'],
]);

const SINGLE_CHAR_OPS = new Map<string, string>([
  ['*', '·'],
  ['+', '+'],
  ['-', '\u2212'],
  ['/', '/'],
  ['<', '<'],
  ['>', '>'],
  ['(', '('],
  [')', ')'],
  ['[', '['],
  [']', ']'],
  [',', ','],
]);

const CONDITION_MATH_STYLE: CSSProperties = {
  fontSize: 'inherit',
  mathStyle: 'compact',
};

export interface ParsedPrecondition {
  readonly message: string;
  readonly condition: string;
}

export const isPreconditionId = (id: string): boolean => {
  if (id.startsWith('input-precondition-')) return true;
  if (!id.startsWith('[')) return false;
  try {
    const parsed: unknown = JSON.parse(id);
    if (!Array.isArray(parsed) || parsed.length === 0) return false;
    const last: unknown = parsed[parsed.length - 1];
    return typeof last === 'string' && last.startsWith('input-precondition-');
  } catch {
    return false;
  }
};

/**
 * Parses authored precondition text of the form:
 * `Input requirement: <message> Condition: <condition>`
 * Uses strictly linear string scanning (no polynomial regexes).
 */
export const parsePreconditionText = (
  content: string,
): ParsedPrecondition | undefined => {
  if (!content.startsWith(PRECONDITION_PREFIX)) return undefined;
  const markerIndex = content.indexOf(
    PRECONDITION_CONDITION_MARKER,
    PRECONDITION_PREFIX.length,
  );
  if (markerIndex < 0) return undefined;
  const message = content.slice(PRECONDITION_PREFIX.length, markerIndex).trim();
  const condition = content
    .slice(markerIndex + PRECONDITION_CONDITION_MARKER.length)
    .trim();
  return condition ? { message, condition } : undefined;
};

export const isPreconditionItem = (
  item: PreparedDocumentItem,
): ParsedPrecondition | undefined => {
  if (item.kind !== 'text' || !isPreconditionId(item.id)) return undefined;
  return parsePreconditionText(item.text.content);
};

const renderConditionVariable = (token: string, key: string): ReactElement => {
  const underscore = token.indexOf('_');
  const hasSub = underscore > 0 && underscore < token.length - 1;
  const base = hasSub ? token.slice(0, underscore) : token;
  const sub = hasSub ? token.slice(underscore + 1) : undefined;
  const baseExpr =
    base.length > 1 && base.endsWith('\u0304')
      ? `bar(${base.slice(0, -1)})`
      : base;
  const escapedSub = sub?.replace(/\\/gu, '\\\\').replace(/"/gu, '\\"');
  const expr =
    sub === undefined
      ? baseExpr
      : `${baseExpr}_${sub.length > 1 || sub.includes(',') ? `{"${escapedSub}"}` : sub}`;
  const parsed = parseNotation(expr);
  if (parsed.ok) {
    return <NotationMathmlView key={key} expression={parsed.value} />;
  }
  return sub === undefined ? (
    <mi key={key}>{base}</mi>
  ) : (
    <msub key={key}>
      <mi>{base}</mi>
      <mtext>{sub}</mtext>
    </msub>
  );
};

export const ConstraintConditionView = ({
  condition,
}: {
  readonly condition: string;
}): ReactElement => {
  const parts: ReactElement[] = [];
  let partId = 0;
  for (const chunk of condition.trim().split(/\s+/u)) {
    if (!chunk) continue;
    let mathNodes: ReactElement[] = [];
    const flushMath = () => {
      if (mathNodes.length === 0) return;
      parts.push(
        <math key={`m-${partId++}`} style={CONDITION_MATH_STYLE}>
          {mathNodes}
        </math>,
      );
      mathNodes = [];
    };
    let cursor = 0;
    while (cursor < chunk.length) {
      const rest = chunk.slice(cursor);
      const kwMatch = CONDITION_KEYWORD_PATTERN.exec(rest);
      if (kwMatch) {
        flushMath();
        parts.push(
          <span key={`k-${partId++}`} className="cso-constraint-kw">
            {kwMatch[1]}
          </span>,
        );
        cursor += kwMatch[1].length;
        continue;
      }
      const multiOp = MULTI_CHAR_OPS.get(rest.slice(0, 2));
      if (multiOp !== undefined) {
        mathNodes.push(<mo key={`o-${cursor}`}>{multiOp}</mo>);
        cursor += 2;
        continue;
      }
      const numMatch = CONDITION_NUMBER_PATTERN.exec(rest);
      if (numMatch) {
        const text = numMatch[0];
        mathNodes.push(
          renderScientificMathml(text, `n-${cursor}`) ?? (
            <mn key={`n-${cursor}`}>{text}</mn>
          ),
        );
        cursor += text.length;
        continue;
      }
      const identMatch = CONDITION_NOTATION_PATTERN.exec(rest);
      if (identMatch) {
        const ident = identMatch[0];
        if (
          ident.includes('\\') ||
          ident.includes('{') ||
          ident.includes('^')
        ) {
          const parsed = parseNotation(ident);
          if (parsed.ok) {
            mathNodes.push(
              <NotationMathmlView
                key={`v-${cursor}`}
                expression={parsed.value}
              />,
            );
            cursor += ident.length;
            continue;
          }
        }
        mathNodes.push(renderConditionVariable(ident, `v-${cursor}`));
        cursor += ident.length;
        continue;
      }
      const singleOp = SINGLE_CHAR_OPS.get(rest[0]);
      if (singleOp !== undefined) {
        mathNodes.push(<mo key={`o-${cursor}`}>{singleOp}</mo>);
        cursor += 1;
        continue;
      }
      const codePoint = chunk.codePointAt(cursor);
      const glyph =
        codePoint === undefined ? rest[0] : String.fromCodePoint(codePoint);
      mathNodes.push(<mtext key={`t-${cursor}`}>{glyph}</mtext>);
      cursor += glyph.length;
    }
    flushMath();
  }
  return <>{parts}</>;
};
