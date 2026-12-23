import { AsciiMathView } from '@cs-object/react';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import {
  type DiffTone,
  diffTokenClass,
  FormulaMath,
  formatMathNum,
} from './FormulaMath.tsx';
import {
  boundsEquals,
  choicesEquals,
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

type DiffFilter = 'all' | 'math' | 'editorial';

const INLINE_MATH_PATTERN =
  /([A-Za-z\u0370-\u03FF]\u0304?)(?:_\{([^}]+)\}|_([A-Za-z0-9\u0370-\u03FF](?:[A-Za-z0-9\u0370-\u03FF,]{0,8}[A-Za-z0-9\u0370-\u03FF])?))/gu;

export function renderInlineSubscripts(text: string): ReactNode {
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

function formatChangePhrase(change: FormulaChangeEntry): string {
  if (change.status === 'added') return 'Added';
  if (change.status === 'removed') return 'Removed';
  const labels: string[] = [];
  for (const aspect of change.changedAspects) {
    if (aspect === 'formula') labels.push('Formula');
    else if (aspect === 'value') labels.push('Value');
    else if (aspect === 'default') labels.push('Default');
    else if (aspect === 'unit') labels.push('Unit');
    else if (aspect === 'bounds') labels.push('Bounds');
    else if (aspect === 'choices') labels.push('Choices');
    else if (aspect === 'symbol') labels.push('Symbol');
    else if (aspect === 'description') labels.push('Description');
    else if (aspect === 'comment') labels.push('Note');
    else if (aspect === 'display:table->brace') labels.push('Table → Brace');
    else if (aspect === 'display:brace->table') labels.push('Brace → Table');
    else if (aspect === 'role:input->constant') labels.push('Input → Constant');
    else if (aspect === 'role:constant->input') labels.push('Constant → Input');
  }
  if (labels.length === 0) return 'Updated';
  if (labels.length === 1) {
    const only = labels[0] ?? 'Updated';
    if (only.includes('→')) return only;
    return change.category === 'editorial' ? `${only} only` : `${only} updated`;
  }
  if (labels.length === 2) return `${labels[0]} & ${labels[1].toLowerCase()}`;
  return `${labels[0]}, ${labels[1].toLowerCase()} +${labels.length - 2}`;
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
    unit.trim() &&
    ((lo !== undefined && lo !== 0) || (hi !== undefined && hi !== 0))
      ? unit.trim()
      : '';

  if (lo === undefined && hi === undefined) return null;

  return (
    <div className="flex flex-col gap-0.5 text-[11px] leading-[1.3] text-slate-700">
      <span
        className={`inline-flex w-fit flex-wrap items-baseline gap-0.5 ${diffTokenClass(tone, changed) ?? ''}`}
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
          <span className="ml-0.5 text-[10px] text-slate-500">
            {unitSuffix}
          </span>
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

function ChoicesBand({
  glyph,
  choices,
  otherChoices,
  side,
  tone,
}: {
  readonly glyph: string;
  readonly choices: readonly FormulaChoice[];
  readonly otherChoices?: readonly FormulaChoice[];
  readonly side: 'before' | 'after' | 'neutral';
  readonly tone: DiffTone;
}) {
  if (choices.length === 0) return null;
  const hasLabels = choices.some((c) => c.label.length > 0);
  const otherMap = otherChoices
    ? new Map(otherChoices.map((c) => [c.value, c.label]))
    : undefined;

  const rowBg =
    side === 'before'
      ? 'cso-diff-row--before'
      : side === 'after'
        ? 'cso-diff-row--after'
        : 'bg-white';
  const gutterCls =
    side === 'before'
      ? 'border-rose-200/80 bg-rose-100/70 text-rose-700'
      : side === 'after'
        ? 'border-emerald-200/80 bg-emerald-100/70 text-emerald-700'
        : 'border-slate-200/80 bg-slate-50/60 text-slate-300';

  return (
    <div className={`flex min-w-0 items-stretch border-t border-slate-200/80 ${rowBg}`}>
      <div
        className={`flex w-7 shrink-0 items-start justify-center border-r pt-[7px] font-mono text-[13px] font-semibold leading-none select-none ${gutterCls}`}
      >
        {side === 'before' ? '\u2212' : side === 'after' ? '+' : ''}
      </div>
      <div className="min-w-0 flex-1 py-[6px] pl-[10px] pr-[10px]">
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

function SummaryBand({
  snapshot,
  other,
  side,
  tone,
  cellScoped = false,
}: {
  readonly snapshot: FormulaSnapshot;
  readonly other?: FormulaSnapshot;
  readonly side: 'before' | 'after' | 'neutral';
  readonly tone: DiffTone;
  readonly cellScoped?: boolean;
}) {
  const isPredicate =
    snapshot.kind === 'check' ||
    snapshot.kind === 'applicable' ||
    snapshot.kind === 'constraint';

  const descChanged =
    other !== undefined && other.description !== snapshot.description;
  const roleChanged = other !== undefined && other.kind !== snapshot.kind;
  const glyphChanged = other !== undefined && other.glyph !== snapshot.glyph;
  const unitChanged = other !== undefined && other.unit !== snapshot.unit;
  const commentChanged =
    other !== undefined && other.comment !== snapshot.comment;
  const boundsChanged =
    other !== undefined && !boundsEquals(snapshot.bounds, other.bounds);
  const scalarChanged =
    other !== undefined &&
    (snapshot.kind === 'constant' || snapshot.kind === 'input') &&
    !exprEquals(snapshot.expr, other.expr);

  const svChanged = glyphChanged || scalarChanged;
  const notesChanged = roleChanged || commentChanged || boundsChanged;

  const washCls =
    side === 'before'
      ? 'cso-diff-row--before'
      : side === 'after'
        ? 'cso-diff-row--after'
        : 'bg-white';

  const cellBg = (changed: boolean): string => {
    if (side === 'neutral') return 'bg-white';
    if (!cellScoped) return '';
    return changed ? washCls : 'bg-white';
  };

  const gutterCls =
    side === 'before'
      ? 'border-rose-200/80 bg-rose-100/70 text-rose-700'
      : side === 'after'
        ? 'border-emerald-200/80 bg-emerald-100/70 text-emerald-700'
        : 'border-slate-200/80 bg-slate-50/60 text-slate-300';

  const dividerCls =
    !cellScoped && side === 'before'
      ? 'border-rose-200/55'
      : !cellScoped && side === 'after'
        ? 'border-emerald-200/55'
        : 'border-slate-200/80';

  const roleText = roleBadgeText(snapshot.kind);
  const inlineScalarValue =
    (snapshot.kind === 'constant' || snapshot.kind === 'input') &&
    snapshot.expr?.kind === 'num'
      ? snapshot.expr.value
      : undefined;

  return (
    <div
      className={`cso-diff-row flex min-w-0 items-stretch ${cellScoped ? 'bg-white' : washCls}`}
    >
      <div
        className={`flex w-7 shrink-0 items-start justify-center border-r pt-[7px] font-mono text-[13px] font-semibold leading-none select-none ${gutterCls}`}
      >
        {side === 'before' ? '\u2212' : side === 'after' ? '+' : ''}
      </div>

      <div className="cso-diff-cells flex min-w-0 flex-1">
        {/* Col 1: Quantity (41%) */}
        <div
          className={`cso-diff-cell-desc flex w-[41%] min-w-0 flex-col justify-start border-r py-[6px] pl-[10px] pr-[8px] font-sans text-[12px] leading-[1.45] ${
            cellScoped && !descChanged ? 'text-slate-500' : 'text-slate-800'
          } ${dividerCls} ${cellBg(descChanged)}`}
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
          className={`cso-diff-cell-sv flex w-[27%] min-w-[27%] items-center justify-end overflow-visible border-r px-[8px] py-[6px] ${dividerCls} ${cellBg(svChanged)}`}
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
          className={`cso-diff-cell-unit flex w-[10.5%] items-center justify-start overflow-hidden border-r px-[8px] py-[6px] ${dividerCls} ${cellBg(unitChanged)}`}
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
        <div
          className={`cso-diff-cell-notes flex w-[21.5%] min-w-0 flex-col justify-start gap-1 py-[6px] pl-[8px] pr-[10px] font-sans text-[11.5px] leading-[1.4] ${
            cellScoped && !notesChanged ? 'text-slate-400' : 'text-slate-600'
          } ${cellBg(notesChanged)}`}
        >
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
    </div>
  );
}

function DerivationBand({
  snapshot,
  other,
  side,
  tone,
  dashedTop = false,
}: {
  readonly snapshot: FormulaSnapshot;
  readonly other?: FormulaSnapshot;
  readonly side: 'before' | 'after' | 'neutral';
  readonly tone: DiffTone;
  readonly dashedTop?: boolean;
}) {
  if (
    !snapshot.expr ||
    snapshot.kind === 'constant' ||
    snapshot.kind === 'input'
  ) {
    return null;
  }

  const rowBg =
    side === 'before'
      ? 'cso-diff-row--before'
      : side === 'after'
        ? 'cso-diff-row--after'
        : 'bg-white';
  const gutterCls =
    side === 'before'
      ? 'border-rose-200/80 bg-rose-100/70 text-rose-700'
      : side === 'after'
        ? 'border-emerald-200/80 bg-emerald-100/70 text-emerald-700'
        : 'border-slate-200/80 bg-slate-50/60 text-slate-300';
  const topBorder = dashedTop
    ? 'border-t border-dashed border-slate-300/90'
    : 'border-t border-slate-200/80';

  return (
    <div className={`cso-diff-row flex min-w-0 items-stretch ${topBorder} ${rowBg}`}>
      <div
        className={`flex w-7 shrink-0 items-center justify-center border-r font-mono text-[13px] font-semibold leading-none select-none ${gutterCls}`}
      >
        {side === 'before' ? '\u2212' : side === 'after' ? '+' : ''}
      </div>
      <div className="min-w-0 flex-1 py-[8px] pl-[10px] pr-[10px] text-[14px]">
        <FormulaMath snapshot={snapshot} other={other} tone={tone} />
      </div>
    </div>
  );
}

function ModifiedStepBody({
  before,
  after,
}: {
  readonly before: FormulaSnapshot;
  readonly after: FormulaSnapshot;
}) {
  const metaChanged =
    before.description !== after.description ||
    before.glyph !== after.glyph ||
    before.unit !== after.unit ||
    before.comment !== after.comment ||
    before.kind !== after.kind ||
    !boundsEquals(before.bounds, after.bounds) ||
    ((before.kind === 'constant' ||
      before.kind === 'input' ||
      after.kind === 'constant' ||
      after.kind === 'input') &&
      !exprEquals(before.expr, after.expr));

  const choicesChanged = !choicesEquals(before.choices, after.choices);
  const hasChoices =
    (after.choices?.length ?? 0) > 0 || (before.choices?.length ?? 0) > 0;

  const hasDerivation =
    (after.expr !== undefined &&
      after.kind !== 'constant' &&
      after.kind !== 'input') ||
    (before.expr !== undefined &&
      before.kind !== 'constant' &&
      before.kind !== 'input');

  const derivationChanged =
    hasDerivation &&
    (!exprEquals(before.expr, after.expr) ||
      before.conditional !== after.conditional ||
      before.glyph !== after.glyph);

  return (
    <div>
      {/* Band A: 4-column summary (render once on white if unchanged) */}
      {metaChanged ? (
        <>
          <SummaryBand
            snapshot={before}
            other={after}
            side="before"
            tone="before"
            cellScoped={true}
          />
          <div className="border-t border-dashed border-slate-200">
            <SummaryBand
              snapshot={after}
              other={before}
              side="after"
              tone="after"
              cellScoped={true}
            />
          </div>
        </>
      ) : (
        <SummaryBand
          snapshot={after}
          side="neutral"
          tone="neutral"
          cellScoped={false}
        />
      )}

      {/* Band B: discrete choices */}
      {hasChoices ? (
        choicesChanged ? (
          <>
            {before.choices && before.choices.length > 0 ? (
              <ChoicesBand
                glyph={before.glyph}
                choices={before.choices}
                otherChoices={after.choices}
                side="before"
                tone="before"
              />
            ) : null}
            {after.choices && after.choices.length > 0 ? (
              <ChoicesBand
                glyph={after.glyph}
                choices={after.choices}
                otherChoices={before.choices}
                side="after"
                tone="after"
              />
            ) : null}
          </>
        ) : after.choices && after.choices.length > 0 ? (
          <ChoicesBand
            glyph={after.glyph}
            choices={after.choices}
            side="neutral"
            tone="neutral"
          />
        ) : null
      ) : null}

      {/* Band C: derivation / formula (stacked directly together when changed, once on white when unchanged) */}
      {hasDerivation ? (
        derivationChanged ? (
          <>
            <DerivationBand
              snapshot={before}
              other={after}
              side="before"
              tone="before"
            />
            <DerivationBand
              snapshot={after}
              other={before}
              side="after"
              tone="after"
              dashedTop={true}
            />
          </>
        ) : (
          <DerivationBand snapshot={after} side="neutral" tone="neutral" />
        )
      ) : null}
    </div>
  );
}

function StepDiffCard({
  change,
  anchorId,
}: {
  readonly change: FormulaChangeEntry;
  readonly anchorId: string;
}) {
  const primary = change.after ?? change.before;
  if (!primary) return null;

  const isPredicate =
    primary.kind === 'check' ||
    primary.kind === 'applicable' ||
    primary.kind === 'constraint';

  const railCls =
    change.status === 'added'
      ? 'border-l-emerald-500'
      : change.status === 'removed'
        ? 'border-l-rose-400'
        : change.category === 'editorial'
          ? 'border-l-slate-400'
          : 'border-l-amber-400';

  const phraseCls =
    change.status === 'added'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : change.status === 'removed'
        ? 'border-rose-200 bg-rose-50 text-rose-800'
        : change.category === 'editorial'
          ? 'border-slate-200 bg-slate-100/90 text-slate-600'
          : 'border-amber-200/90 bg-amber-50 text-amber-800';

  const stepLabel =
    primary.stepNumber !== undefined
      ? change.status === 'removed'
        ? `Was Step ${primary.stepNumber}`
        : `Step ${primary.stepNumber}`
      : predicateLabel(primary.kind);

  const before = change.before;
  const after = change.after;

  return (
    <div
      id={anchorId}
      className={`scroll-mt-20 overflow-hidden rounded-lg border border-slate-200/90 border-l-[3px] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${railCls}`}
    >
      {/* Slim 1-line step header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/85 px-3 py-1.5 font-sans">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">
            {stepLabel}
          </span>
          {!isPredicate ? (
            <>
              <span className="text-slate-300">·</span>
              <span className="shrink-0 text-[13px] text-slate-900">
                <math className="cso-math cso-math--unit" display="inline">
                  <AsciiMathView expression={primary.glyph} />
                </math>
              </span>
            </>
          ) : null}
          {primary.description ? (
            <span className="min-w-0 truncate text-[12px] font-medium text-slate-700">
              {renderInlineSubscripts(primary.description)}
            </span>
          ) : null}
          {primary.isKeyOutput ? (
            <span className="shrink-0 rounded border border-amber-200 bg-amber-50/90 px-1.5 py-0 text-[10px] font-semibold text-amber-800">
              Key result
            </span>
          ) : null}
        </div>

        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${phraseCls}`}
        >
          {formatChangePhrase(change)}
        </span>
      </div>

      {/* Band-split unified CSO calculation rows */}
      {change.status === 'modified' && before && after ? (
        <ModifiedStepBody before={before} after={after} />
      ) : change.status === 'added' && after ? (
        <div>
          <SummaryBand snapshot={after} side="after" tone="neutral" />
          {after.choices && after.choices.length > 0 ? (
            <ChoicesBand
              glyph={after.glyph}
              choices={after.choices}
              side="after"
              tone="neutral"
            />
          ) : null}
          <DerivationBand snapshot={after} side="after" tone="neutral" />
        </div>
      ) : change.status === 'removed' && before ? (
        <div>
          <SummaryBand snapshot={before} side="before" tone="neutral" />
          {before.choices && before.choices.length > 0 ? (
            <ChoicesBand
              glyph={before.glyph}
              choices={before.choices}
              side="before"
              tone="neutral"
            />
          ) : null}
          <DerivationBand snapshot={before} side="before" tone="neutral" />
        </div>
      ) : null}
    </div>
  );
}

interface SectionGroup {
  readonly title: string;
  readonly items: readonly {
    readonly change: FormulaChangeEntry;
    readonly anchorId: string;
  }[];
}

export function FormulaDiffView({
  changes,
  scopeId = 'diff',
}: {
  readonly changes: readonly FormulaChangeEntry[];
  readonly scopeId?: string;
}) {
  const [filter, setFilter] = useState<DiffFilter>('all');

  const substantiveCount = useMemo(
    () => changes.filter((c) => c.category !== 'editorial').length,
    [changes],
  );
  const editorialCount = changes.length - substantiveCount;
  const showFilter = substantiveCount > 0 && editorialCount > 0;

  const visible = useMemo(() => {
    if (filter === 'math') {
      return changes.filter((c) => c.category !== 'editorial');
    }
    if (filter === 'editorial') {
      return changes.filter((c) => c.category === 'editorial');
    }
    return changes;
  }, [changes, filter]);

  const sections = useMemo<readonly SectionGroup[]>(() => {
    const groups: {
      title: string;
      items: { change: FormulaChangeEntry; anchorId: string }[];
    }[] = [];
    const byTitle = new Map<string, (typeof groups)[number]>();

    visible.forEach((change, index) => {
      const primary = change.after ?? change.before;
      const title = primary?.sectionTitle.trim() || 'Calculations';
      let group = byTitle.get(title);
      if (!group) {
        group = { title, items: [] };
        byTitle.set(title, group);
        groups.push(group);
      }
      group.items.push({
        change,
        anchorId: `${scopeId}-step-${index}`,
      });
    });

    return groups;
  }, [visible, scopeId]);

  const flatVisible = useMemo(
    () => sections.flatMap((sec) => sec.items),
    [sections],
  );

  return (
    <div className="space-y-4">
      {showFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 font-sans">
          <div className="inline-flex overflow-hidden rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setFilter('all')}
              aria-pressed={filter === 'all'}
              className={`rounded px-2.5 py-1 transition-colors ${
                filter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              All ({changes.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('math')}
              aria-pressed={filter === 'math'}
              className={`rounded px-2.5 py-1 transition-colors ${
                filter === 'math'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Math &amp; Limits ({substantiveCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('editorial')}
              aria-pressed={filter === 'editorial'}
              className={`rounded px-2.5 py-1 transition-colors ${
                filter === 'editorial'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Notes &amp; Labels ({editorialCount})
            </button>
          </div>
        </div>
      ) : null}

      {flatVisible.length >= 6 ? (
        <div className="rounded-lg border border-slate-200/90 bg-white px-3 py-2.5 font-sans">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Jump to step ({flatVisible.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {flatVisible.map(({ change, anchorId }) => {
              const primary = change.after ?? change.before;
              if (!primary) return null;
              const dotCls =
                change.status === 'added'
                  ? 'bg-emerald-500'
                  : change.status === 'removed'
                    ? 'bg-rose-400'
                    : change.category === 'editorial'
                      ? 'bg-slate-400'
                      : 'bg-amber-400';
              const isPred =
                primary.kind === 'check' ||
                primary.kind === 'applicable' ||
                primary.kind === 'constraint';
              return (
                <a
                  key={anchorId}
                  href={`#${anchorId}`}
                  title={primary.description || primary.key}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50/80 px-2 py-0.5 text-[11px] text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100"
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`}
                    aria-hidden="true"
                  />
                  {primary.stepNumber !== undefined ? (
                    <span className="text-[10px] tabular-nums text-slate-400">
                      #{primary.stepNumber}
                    </span>
                  ) : null}
                  {isPred ? (
                    <span>{predicateLabel(primary.kind)}</span>
                  ) : (
                    <math className="cso-math cso-math--unit" display="inline">
                      <AsciiMathView expression={primary.glyph} />
                    </math>
                  )}
                  {primary.isKeyOutput ? (
                    <span
                      className="text-[10px] text-amber-600"
                      title="Key result"
                    >
                      ★
                    </span>
                  ) : null}
                </a>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="space-y-5">
        {sections.map((section) => (
          <section key={section.title} className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-1 font-sans">
              <h3 className="text-[12px] font-semibold text-slate-700">
                {section.title}
              </h3>
              <span className="text-[11px] text-slate-400">
                {section.items.length}{' '}
                {section.items.length === 1 ? 'step' : 'steps'}
              </span>
            </div>

            {/* Aligned 4-column micro-guide shown once per section */}
            <div
              className="cso-diff-header flex min-w-0 px-[1px]"
              aria-hidden="true"
            >
              <div className="w-[31px] shrink-0" />
              <div className="flex min-w-0 flex-1 font-sans text-[9.5px] font-semibold uppercase tracking-[0.04em] text-slate-400">
                <div className="w-[41%] min-w-0 pl-[10px] pr-[8px]">
                  Quantity
                </div>
                <div className="flex w-[27%] min-w-[27%] justify-end px-[8px]">
                  Symbol = Value
                </div>
                <div className="w-[10.5%] px-[8px]">Unit</div>
                <div className="w-[21.5%] min-w-0 pl-[8px] pr-[10px]">
                  Notes
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {section.items.map(({ change, anchorId }) => (
                <StepDiffCard
                  key={anchorId}
                  change={change}
                  anchorId={anchorId}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
