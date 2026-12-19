import { describe, expect, test } from 'vitest';
import {
  extractMathForms,
  matchesMathForms,
  type NormalizedSearchQuery,
  normalizePageSearchQuery,
} from '../src/workspace/page-search.ts';

interface FakeElement {
  readonly localName: string;
  readonly tagName: string;
  readonly textContent: string;
  readonly children: readonly FakeElement[];
}

function el(tag: string, childrenOrText: string | readonly Element[]): Element {
  if (typeof childrenOrText === 'string') {
    const node: FakeElement = {
      localName: tag,
      tagName: tag.toUpperCase(),
      textContent: childrenOrText,
      children: [],
    };
    return node as unknown as Element;
  }
  const node: FakeElement = {
    localName: tag,
    tagName: tag.toUpperCase(),
    textContent: childrenOrText.map((c) => c.textContent ?? '').join(''),
    children: childrenOrText as unknown as readonly FakeElement[],
  };
  return node as unknown as Element;
}

function mustNormalize(query: string): NormalizedSearchQuery {
  const normalized = normalizePageSearchQuery(query);
  if (!normalized) throw new Error(`Expected non-empty query: ${query}`);
  return normalized;
}

describe('page search query normalization and MathML glyph matching', () => {
  test('matches overbarred subscripted Greek glyph with ASCII, Unicode, or bar() syntax', () => {
    for (const accent of ['¯', '‾']) {
      const lambdaPLim = el('msub', [
        el('mover', [el('mi', 'λ'), el('mo', accent)]),
        el('mrow', [el('mi', 'p'), el('mo', ','), el('mtext', 'lim')]),
      ]);
      const forms = extractMathForms(lambdaPLim);
      expect(forms.hasBar).toBe(true);
      expect(forms.expr).toBe('bar(lambda)_p,lim');
      expect(forms.plain).toBe('lambda_p,lim');
      expect(forms.compact).toBe('lambdaplim');

      for (const query of [
        'lambda_p',
        'λ_p',
        'bar(lambda)_p',
        'bar(lambda)_{p,"lim"}',
        'λ_p,lim',
        'lambda_p,lim',
        'bar(λ)',
      ]) {
        expect(matchesMathForms(forms, mustNormalize(query)), query).toBe(true);
      }
    }

    const lambdaCt = el('msub', [el('mi', 'λ'), el('mtext', 'ct')]);
    const ctForms = extractMathForms(lambdaCt);
    expect(ctForms.hasBar).toBe(false);
    expect(matchesMathForms(ctForms, mustNormalize('bar(lambda)'))).toBe(false);
    expect(matchesMathForms(ctForms, mustNormalize('lambda_ct'))).toBe(true);
    expect(matchesMathForms(ctForms, mustNormalize('λ_ct'))).toBe(true);
  });

  test('matches Greek subscript and multi-letter engineering glyphs', () => {
    const kSigma = el('msub', [el('mi', 'k'), el('mi', 'σ')]);
    const kForms = extractMathForms(kSigma);
    expect(matchesMathForms(kForms, mustNormalize('k_sigma'))).toBe(true);
    expect(matchesMathForms(kForms, mustNormalize('k_σ'))).toBe(true);
    expect(matchesMathForms(kForms, mustNormalize('ksigma'))).toBe(true);
    expect(matchesMathForms(kForms, mustNormalize('f_y'))).toBe(false);

    const nPlRd = el('msub', [
      el('mi', 'N'),
      el('mrow', [el('mtext', 'pl'), el('mo', ','), el('mtext', 'Rd')]),
    ]);
    const nForms = extractMathForms(nPlRd);
    expect(matchesMathForms(nForms, mustNormalize('N_{pl,Rd}'))).toBe(true);
    expect(matchesMathForms(nForms, mustNormalize('n_pl'))).toBe(true);
    expect(matchesMathForms(nForms, mustNormalize('Npl,Rd'))).toBe(true);
  });

  test('returns null for empty or whitespace queries', () => {
    expect(normalizePageSearchQuery('')).toBeNull();
    expect(normalizePageSearchQuery('   ')).toBeNull();
  });
});
