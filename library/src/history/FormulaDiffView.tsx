import { AsciiMathView } from '@cs-object/react';
import { Fragment, type ReactNode } from 'react';
import {
  type DiffTone,
  diffTokenClass,
  FormulaMath,
  formatMathNum,
} from './FormulaMath.tsx';
import {
  boundsEquals,
  exprEquals,
  type FormulaBounds,
  type FormulaChangeEntry,
  type FormulaChoice,
  type FormulaSnapshot,
} from './types.ts';

interface TextSegment {
  readonly text: string;
  readonly changed: boolean;
}

const INLINE_MATH_PATTERN =
  /([A-Za-z\u0370-\u03FF]\u0304?)(?:_\{([^}]+)\}|_([A-Za-z0-9\u0370-\u03FF](?:[A-Za-z0-9\u0370-\u03FF,]{0,8}[A-Za-z0-9\u0370-\u03FF])?))/gu;

function renderInlineSubscripts(text: string): ReactNode {
  if (!text.includes('_')) return text;
  const parts: ReactNode[] = [];
  const pattern = new RegExp(INLINE_MATH_PATTERN.source, 'gu');
  let cursor = 0;
  let key = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    const start = match.index;
    const prev = start > 0 ? text[start - 1] : '';
    if (prev && /[A-Za-z0-9_]/.test(prev)) {
      pattern.lastIndex = start + 1;
      match = pattern.exec(text);
      continue;
    }
    if (start > cursor) {
      parts.push(text.slice(cursor, start));
    }
    const base = match[1] ?? '';
    const sub = match[2] ?? match[3] ?? '';
    parts.push(
      <Fragment key={key++}>
        <i className="font-serif italic">{base}</i>
        <sub className="text-[0.74em] leading-none">{sub}</sub>
      </Fragment>,
    );
    cursor = start + match[0].length;
    match = pattern.exec(text);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts.length > 0 ? parts : text;
}

function tokenizeWords(text: string): string[] {
  if (!text) return [];
  return text.match(/\S+|\s+/g) ?? [];
}

function diffTextSegments(
  current: string,
  other: string | undefined,
): readonly TextSegment[] {
  if (!current) return [];
  if (other === undefined || current === other) {
    return [{ text: current, changed: false }];
  }
  const a = tokenizeWords(current);
  const b = tokenizeWords(other);
  if (a.length * b.length > 2500) {
    return [{ text: current, changed: true }];
  }
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    if (!row || !nextRow) continue;
    for (let j = n - 1; j >= 0; j -= 1) {
      row[j] =
        a[i] === b[j]
          ? (nextRow[j + 1] ?? 0) + 1
          : Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const matched = new Array<boolean>(m).fill(false);
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      matched[i] = true;
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  const tokenChanged = a.map(
    (token, k) => !matched[k] && token.trim().length > 0,
  );
  // Bridge single whitespace tokens sandwiched between two changed words so
  // multi-word edits render as one smooth highlight instead of choppy pills.
  for (let k = 1; k < m - 1; k += 1) {
    if (
      (a[k] ?? '').trim().length === 0 &&
      tokenChanged[k - 1] &&
      tokenChanged[k + 1]
    ) {
      tokenChanged[k] = true;
    }
  }
  const segments: TextSegment[] = [];
  for (let k = 0; k < m; k += 1) {
    const token = a[k] ?? '';
    const changed = Boolean(tokenChanged[k]);
    const prev = segments[segments.length - 1];
    if (prev && prev.changed === changed) {
      segments[segments.length - 1] = {
        text: prev.text + token,
        changed,
      };
    } else {
      segments.push({ text: token, changed });
    }
  }
  return segments;
}

function DiffText({
  text,
  other,
  tone,
}: {
  readonly text: string;
  readonly other?: string;
  readonly tone: DiffTone;
}) {
  if (!text) return null;
  if (other === undefined || text === other || tone === 'neutral') {
    return <>{renderInlineSubscripts(text)}</>;
  }
  const segments = diffTextSegments(text, other);
  const hlCls = diffTokenClass(tone, true);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.changed ? (
          <span key={idx} className={hlCls}>
            {renderInlineSubscripts(seg.text)}
          </span>
        ) : (
          <Fragment key={idx}>{renderInlineSubscripts(seg.text)}</Fragment>
        ),
      )}
    </>
  );
}

function formatBoundsLabel(bounds: FormulaBounds, unit: string): string {
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  const loOp = bounds.ge !== undefined ? '\u2264' : '<';
  const hiOp = bounds.le !== undefined ? '\u2264' : '<';
  const unitSuffix = unit && (lo !== 0 || hi !== 0) ? ` ${unit}` : '';
  if (lo !== undefined && hi !== undefined) {
    return `${formatMathNum(lo)} ${loOp} x ${hiOp} ${formatMathNum(hi)}${unitSuffix}`;
  }
  if (lo !== undefined) {
    return `${bounds.ge !== undefined ? '\u2265' : '>'} ${formatMathNum(lo)}${unitSuffix}`;
  }
  if (hi !== undefined) {
    return `${bounds.le !== undefined ? '\u2264' : '<'} ${formatMathNum(hi)}${unitSuffix}`;
  }
  return '';
}

function BoundsInline({
  bounds,
  glyph,
  unit,
  changed,
  tone,
}: {
  readonly bounds: FormulaBounds;
  readonly glyph: string;
  readonly unit: string;
  readonly changed: boolean;
  readonly tone: DiffTone;
}) {
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  const loInc = bounds.ge !== undefined;
  const hiInc = bounds.le !== undefined;
  const unitSuffix =
    unit.trim() && ((lo !== undefined && lo !== 0) || (hi !== undefined && hi !== 0))
      ? unit.trim()
      : '';

  if (lo === undefined && hi === undefined) return null;

  return (
    <div className="flex flex-col gap-0.5 text-[11px] leading-[1.3] text-slate-700">
      <span
        className={`inline-flex w-fit flex-wrap items-baseline gap-0.5 ${diffTokenClass(tone, changed) ?? ''}`}
        title={formatBoundsLabel(bounds, unit)}
      >
        <math className="cso-math cso-math--unit" display="inline">
          {lo !== undefined && hi !== undefined ? (
            <mrow>
              <mn>{formatMathNum(lo)}</mn>
              <mo lspace="0.15em" rspace="0.15em">
                {loInc ? '\u2264' : '<'}
              </mo>
              <AsciiMathView expression={glyph} />
              <mo lspace="0.15em" rspace="0.15em">
                {hiInc ? '\u2264' : '<'}
              </mo>
              <mn>{formatMathNum(hi)}</mn>
            </mrow>
          ) : lo !== undefined ? (
            <mrow>
              <AsciiMathView expression={glyph} />
              <mo lspace="0.15em" rspace="0.15em">
                {loInc ? '\u2265' : '>'}
              </mo>
              <mn>{formatMathNum(lo)}</mn>
            </mrow>
          ) : (
            <mrow>
              <AsciiMathView expression={glyph} />
              <mo lspace="0.15em" rspace="0.15em">
                {hiInc ? '\u2264' : '<'}
              </mo>
              <mn>{formatMathNum(hi ?? 0)}</mn>
            </mrow>
          )}
        </math>
        {unitSuffix ? (
          <span className="ml-0.5 text-[10px] text-slate-500">{unitSuffix}</span>
        ) : null}
      </span>
      {bounds.reason ? (
        <span
          className={`text-[10px] leading-[1.25] text-slate-500 ${diffTokenClass(tone, changed) ?? ''}`}
        >
          {renderInlineSubscripts(bounds.reason)}
        </span>
      ) : null}
    </div>
  );
}

function ChoicesSubRow({
  glyph,
  choices,
  otherChoices,
  tone,
}: {
  readonly glyph: string;
  readonly choices: readonly FormulaChoice[];
  readonly otherChoices?: readonly FormulaChoice[];
  readonly tone: DiffTone;
}) {
  if (choices.length === 0) return null;
  const hasLabels = choices.some((c) => c.label.length > 0);
  const otherMap = otherChoices
    ? new Map(otherChoices.map((c) => [c.value, c.label]))
    : undefined;

  return (
    <div className="cso-diff-sub border-t border-slate-200/80 py-[6px] pl-[10px] pr-[10px]">
      <div className="cso-domain-choices">
        <span className="cso-domain-choices-lhs">
          <math className="cso-math cso-math--unit" display="inline">
            <AsciiMathView expression={glyph} />
          </math>
          <span>{'\u2208'}</span>
        </span>
        <div
          className={
            hasLabels
              ? 'cso-domain-choices-list'
              : 'cso-domain-choices-list cso-domain-choices-list--codes-only'
          }
        >
          {choices.map((choice) => {
            const otherLabel = otherMap?.get(choice.value);
            const isMissingInOther =
              otherMap !== undefined && !otherMap.has(choice.value);
            const labelChanged = Boolean(
              otherMap?.has(choice.value) && otherLabel !== choice.label,
            );
            const codeCls = diffTokenClass(tone, isMissingInOther) ?? '';
            const labelCls =
              diffTokenClass(tone, isMissingInOther || labelChanged) ?? '';
            return (
              <span key={String(choice.value)} className="cso-domain-choice">
                <span className={`cso-domain-choice-code ${codeCls}`}>
                  {formatMathNum(choice.value)}
                </span>
                {hasLabels ? (
                  <span className={`cso-domain-choice-text ${labelCls}`}>
                    {renderInlineSubscripts(choice.label)}
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function roleBadgeText(kind: FormulaSnapshot['kind']): string | undefined {
  if (kind === 'constant') return 'Const';
  if (kind === 'input') return 'Input';
  return undefined;
}

function predicateLabel(kind: FormulaSnapshot['kind']): string {
  if (kind === 'check') return 'Pass criterion';
  if (kind === 'applicable') return 'Applicability';
  return 'Constraint';
}

function CalcSheetDiffRow({
  snapshot,
  other,
  side,
  tone,
}: {
  readonly snapshot: FormulaSnapshot;
  readonly other?: FormulaSnapshot;
  readonly side: 'before' | 'after';
  readonly tone: DiffTone;
}) {
  const isPredicate =
    snapshot.kind === 'check' ||
    snapshot.kind === 'applicable' ||
    snapshot.kind === 'constraint';

  const roleChanged = other !== undefined && other.kind !== snapshot.kind;
  const glyphChanged = other !== undefined && other.glyph !== snapshot.glyph;
  const unitChanged = other !== undefined && other.unit !== snapshot.unit;
  const boundsChanged =
    other !== undefined && !boundsEquals(snapshot.bounds, other.bounds);
  const scalarChanged =
    other !== undefined &&
    (snapshot.kind === 'constant' || snapshot.kind === 'input') &&
    !exprEquals(snapshot.expr, other.expr);

  const showDerivation =
    snapshot.expr !== undefined &&
    snapshot.kind !== 'constant' &&
    snapshot.kind !== 'input';

  const rowToneClass =
    side === 'before' ? 'cso-diff-row--before' : 'cso-diff-row--after';
  const gutterToneClass =
    side === 'before'
      ? 'border-rose-200/80 bg-rose-100/70 text-rose-700'
      : 'border-emerald-200/80 bg-emerald-100/70 text-emerald-700';
  const cellDividerClass =
    side === 'before' ? 'border-rose-200/55' : 'border-emerald-200/55';
  const subDividerClass =
    side === 'before' ? 'border-rose-200/60' : 'border-emerald-200/60';

  const roleText = roleBadgeText(snapshot.kind);
  const inlineScalarValue =
    (snapshot.kind === 'constant' || snapshot.kind === 'input') &&
    snapshot.expr?.kind === 'num'
      ? snapshot.expr.value
      : undefined;

  return (
    <div className={`cso-diff-row flex min-w-0 items-stretch ${rowToneClass}`}>
      <div
        className={`flex w-7 shrink-0 items-start justify-center border-r pt-[7px] font-mono text-[13px] font-semibold leading-none select-none ${gutterToneClass}`}
      >
        {side === 'before' ? '\u2212' : '+'}
      </div>

      <div className="min-w-0 flex-1">
        <div className="cso-diff-cells flex min-w-0">
          {/* Col 1: Quantity (41%) */}
          <div
            className={`cso-diff-cell-desc flex w-[41%] min-w-0 flex-col justify-start border-r py-[6px] pl-[10px] pr-[8px] font-sans text-[12px] leading-[1.45] text-slate-800 ${cellDividerClass}`}
          >
            <span>
              {snapshot.description ? (
                <DiffText
                  text={snapshot.description}
                  other={other?.description}
                  tone={tone}
                />
              ) : isPredicate ? (
                <span className="text-slate-500">
                  {predicateLabel(snapshot.kind)}
                </span>
              ) : (
                <span className="text-slate-500">{snapshot.key}</span>
              )}
            </span>
          </div>

          {/* Col 2: Symbol = Value (27%) */}
          <div
            className={`cso-diff-cell-sv flex w-[27%] min-w-[27%] items-center justify-end overflow-visible border-r px-[8px] py-[6px] ${cellDividerClass}`}
          >
            {isPredicate ? (
              <span className="rounded border border-slate-300/80 bg-white/80 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-600">
                {predicateLabel(snapshot.kind)}
              </span>
            ) : (
              <span className="cso-quantity-sv">
                <span
                  className={`cso-quantity-symbol ${diffTokenClass(tone, glyphChanged) ?? ''}`}
                >
                  <math className="cso-math" display="inline">
                    <AsciiMathView expression={snapshot.glyph} />
                  </math>
                </span>
                {inlineScalarValue !== undefined ? (
                  <>
                    <span className="cso-quantity-eq" aria-hidden="true">
                      =
                    </span>
                    <span
                      className={`cso-quantity-value cso-font-value text-[14px] tabular-nums ${diffTokenClass(tone, scalarChanged) ?? ''}`}
                    >
                      {formatMathNum(inlineScalarValue)}
                    </span>
                  </>
                ) : null}
              </span>
            )}
          </div>

          {/* Col 3: Unit (10.5%) */}
          <div
            className={`cso-diff-cell-unit flex w-[10.5%] items-center justify-start overflow-hidden border-r px-[8px] py-[6px] ${cellDividerClass}`}
          >
            {snapshot.unit ? (
              <span className={diffTokenClass(tone, unitChanged)}>
                <math className="cso-math cso-math--unit" display="inline">
                  <AsciiMathView
                    expression={snapshot.unit}
                    identifierMathVariant="normal"
                    fractionStyle="inline"
                  />
                </math>
              </span>
            ) : null}
          </div>

          {/* Col 4: Notes (21.5%) */}
          <div className="cso-diff-cell-notes flex w-[21.5%] min-w-0 flex-col justify-start gap-1 py-[6px] pl-[8px] pr-[10px] font-sans text-[11.5px] leading-[1.4] text-slate-600">
            {snapshot.bounds ? (
              <BoundsInline
                bounds={snapshot.bounds}
                glyph={snapshot.glyph}
                unit={snapshot.unit}
                changed={boundsChanged}
                tone={tone}
              />
            ) : null}
            {roleText || snapshot.comment ? (
              <div>
                {roleText ? (
                  <span
                    className={`cso-constant-badge ${diffTokenClass(tone, roleChanged) ?? ''}`}
                  >
                    {roleText}
                  </span>
                ) : null}
                {snapshot.comment ? (
                  <DiffText
                    text={snapshot.comment}
                    other={other?.comment}
                    tone={tone}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {snapshot.choices && snapshot.choices.length > 0 ? (
          <ChoicesSubRow
            glyph={snapshot.glyph}
            choices={snapshot.choices}
            otherChoices={other?.choices}
            tone={tone}
          />
        ) : null}

        {showDerivation ? (
          <div
            className={`cso-diff-derivation border-t py-[7px] pl-[10px] pr-[10px] text-[14px] ${subDividerClass}`}
          >
            <FormulaMath snapshot={snapshot} other={other} tone={tone} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function FormulaDiffView({
  changes,
}: {
  readonly changes: readonly FormulaChangeEntry[];
}) {
  let lastSection = '';

  return (
    <div className="cso-diff-sheet overflow-hidden rounded-lg border border-slate-300 bg-white">
      {/* Shared 4-column CSO sheet header matching PreparedFormulaSheet */}
      <div
        className="cso-diff-header flex min-w-0 border-b border-slate-300 bg-white"
        aria-hidden="true"
      >
        <div className="w-7 shrink-0 border-r border-slate-200 bg-slate-50/70" />
        <div className="flex min-w-0 flex-1">
          <div className="w-[41%] min-w-0 border-r border-slate-200 py-[5px] pl-[10px] pr-[8px] font-sans text-[10px] font-semibold uppercase tracking-[0.04em] text-slate-500">
            Quantity
          </div>
          <div className="flex w-[27%] min-w-[27%] items-center justify-end border-r border-slate-200 px-[8px] py-[5px] font-sans text-[10px] font-semibold uppercase tracking-[0.04em] text-slate-500">
            Symbol = Value
          </div>
          <div className="w-[10.5%] border-r border-slate-200 px-[8px] py-[5px] font-sans text-[10px] font-semibold uppercase tracking-[0.04em] text-slate-500">
            Unit
          </div>
          <div className="w-[21.5%] min-w-0 py-[5px] pl-[8px] pr-[10px] font-sans text-[10px] font-semibold uppercase tracking-[0.04em] text-slate-500">
            Notes
          </div>
        </div>
      </div>

      {changes.map((change, index) => {
        const primary = change.after ?? change.before;
        if (!primary) return null;
        const sectionTitle = primary.sectionTitle.trim();
        const showSectionBand =
          sectionTitle.length > 0 && sectionTitle !== lastSection;
        if (sectionTitle.length > 0) {
          lastSection = sectionTitle;
        }
        const pairTone: DiffTone =
          change.before && change.after ? 'before' : 'neutral';

        return (
          <Fragment key={`${change.status}-${change.key}-${index}`}>
            {showSectionBand ? (
              <div
                className={`flex items-center border-b border-slate-200 bg-slate-50/90 px-3 py-1.5 font-sans text-[11px] font-semibold text-slate-600 ${
                  index > 0 ? 'border-t border-slate-300' : ''
                }`}
              >
                {sectionTitle}
              </div>
            ) : null}

            <div
              className={
                index > 0 && !showSectionBand
                  ? 'border-t-2 border-slate-200'
                  : ''
              }
            >
              {change.before ? (
                <CalcSheetDiffRow
                  snapshot={change.before}
                  other={change.after}
                  side="before"
                  tone={pairTone}
                />
              ) : null}

              {change.after ? (
                <div
                  className={
                    change.before ? 'border-t border-dashed border-slate-300/90' : ''
                  }
                >
                  <CalcSheetDiffRow
                    snapshot={change.after}
                    other={change.before}
                    side="after"
                    tone={change.before ? 'after' : 'neutral'}
                  />
                </div>
              ) : null}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
