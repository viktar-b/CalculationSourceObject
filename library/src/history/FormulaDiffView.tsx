import { FormulaMath, UnitBadge } from './FormulaMath.tsx';
import type { FormulaChangeEntry, FormulaSnapshot } from './types.ts';

function formatAspectLabel(aspect: string): string {
  if (aspect === 'formula') return 'Formula changed';
  if (aspect === 'value') return 'Value changed';
  if (aspect === 'unit') return 'Unit changed';
  if (aspect === 'symbol') return 'Symbol changed';
  if (aspect === 'added') return 'Added';
  if (aspect === 'removed') return 'Removed';
  if (aspect.startsWith('display:')) {
    const [, transition] = aspect.split(':');
    if (transition === 'table->brace') return 'Table → Brace';
    if (transition === 'brace->table') return 'Brace → Table';
    return `Display ${transition ?? ''}`;
  }
  return aspect;
}

function kindLabel(snapshot: FormulaSnapshot): string {
  if (snapshot.kind === 'constant') return 'Constant';
  if (snapshot.kind === 'check') return 'Pass criterion';
  if (snapshot.kind === 'applicable') return 'Applicability';
  return 'Formula';
}

function FormulaDiffCard({ change }: { readonly change: FormulaChangeEntry }) {
  const primary = change.after ?? change.before;
  if (!primary) return null;

  const unitChanged =
    change.before !== undefined &&
    change.after !== undefined &&
    change.before.unit !== change.after.unit;

  const statusPill =
    change.status === 'added'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
      : change.status === 'removed'
        ? 'border-rose-300 bg-rose-50 text-rose-800'
        : 'border-sky-300 bg-sky-50 text-sky-800';

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-2.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-sans text-[13px] font-semibold text-slate-900">
              {primary.description || primary.key}
            </span>
            {!unitChanged && primary.unit ? (
              <UnitBadge unit={primary.unit} />
            ) : null}
          </div>
          {primary.sectionTitle || primary.comment ? (
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-sans text-slate-500">
              {primary.sectionTitle ? <span>{primary.sectionTitle}</span> : null}
              {primary.sectionTitle && primary.comment ? <span>·</span> : null}
              {primary.comment ? <span>{primary.comment}</span> : null}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-medium uppercase tracking-wide text-slate-500">
            {kindLabel(primary)}
          </span>
          {change.changedAspects.map((aspect) => (
            <span
              key={aspect}
              className={`rounded border px-1.5 py-0.5 font-sans text-[10px] font-medium ${statusPill}`}
            >
              {formatAspectLabel(aspect)}
            </span>
          ))}
        </div>
      </div>

      <div className="divide-y divide-slate-200/80">
        {change.before ? (
          <div className="flex items-stretch bg-rose-50/65">
            <div className="flex w-16 shrink-0 flex-col items-center justify-center border-r border-rose-200/80 bg-rose-100/75 px-2 py-3 font-sans text-[11px] font-semibold text-rose-800 select-none">
              <span className="text-sm leading-none">−</span>
              <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide">
                Before
              </span>
            </div>
            <div className="min-w-0 flex-1 px-4 py-3 text-slate-900">
              <div className="flex flex-wrap items-center gap-3">
                <FormulaMath
                  snapshot={change.before}
                  other={change.after}
                  tone={change.after ? 'before' : 'neutral'}
                />
                {unitChanged && change.before.unit ? (
                  <UnitBadge unit={change.before.unit} highlightTone="before" />
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {change.after ? (
          <div className="flex items-stretch bg-emerald-50/65">
            <div className="flex w-16 shrink-0 flex-col items-center justify-center border-r border-emerald-200/80 bg-emerald-100/75 px-2 py-3 font-sans text-[11px] font-semibold text-emerald-800 select-none">
              <span className="text-sm leading-none">+</span>
              <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide">
                After
              </span>
            </div>
            <div className="min-w-0 flex-1 px-4 py-3 text-slate-900">
              <div className="flex flex-wrap items-center gap-3">
                <FormulaMath
                  snapshot={change.after}
                  other={change.before}
                  tone={change.before ? 'after' : 'neutral'}
                />
                {unitChanged && change.after.unit ? (
                  <UnitBadge unit={change.after.unit} highlightTone="after" />
                ) : null}
              </div>
            </div>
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
  return (
    <div className="space-y-3">
      {changes.map((change) => (
        <FormulaDiffCard
          key={`${change.status}-${change.key}`}
          change={change}
        />
      ))}
    </div>
  );
}
