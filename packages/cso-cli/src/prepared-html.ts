import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { PreparedDocument } from '@cs-object/core';
import { PreparedFormulaSheet } from '@cs-object/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function cssStringLiteral(value: string): string {
  let escaped = '"';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === '\\') {
      escaped += '\\\\';
    } else if (ch === '"') {
      escaped += '\\"';
    } else if (code === 0x0a || code === 0x0d || code === 0x0c) {
      escaped += ' ';
    } else if (ch === '<') {
      escaped += '\\3c ';
    } else if (ch === '>') {
      escaped += '\\3e ';
    } else if (ch === '/') {
      escaped += '\\2f ';
    } else if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      escaped += `\\${code.toString(16)} `;
    } else {
      escaped += ch;
    }
  }
  return `${escaped}"`;
}

export interface BuildPreparedHtmlOptions {
  readonly css?: string;
}

export function buildPreparedHtml(
  preparedDocument: PreparedDocument,
  options?: BuildPreparedHtmlOptions,
): string {
  const css =
    options?.css ??
    readFileSync(
      createRequire(import.meta.url).resolve('@cs-object/react/style.css'),
      'utf8',
    );
  const title = preparedDocument.title.trim();
  const runningTitleCss =
    title.length > 0
      ? `@media print{@page{margin:14mm 10mm 12mm 10mm;@top-left{content:${cssStringLiteral(title)};font-family:var(--cso-font-sans);font-size:8.5px;color:#667085;vertical-align:bottom;padding-bottom:2mm;max-width:140mm;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}}@page :first{margin-top:10mm;@top-left{content:none;}}}`
      : '';
  const markup = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document: preparedDocument }),
  );
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    renderToStaticMarkup(createElement('title', null, preparedDocument.title)),
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">',
    `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}${runningTitleCss}</style></head><body class="cso-standalone-report">`,
    `<div class="cso-standalone-page">${markup}</div></body></html>`,
  ].join('');
}
