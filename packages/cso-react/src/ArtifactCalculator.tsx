'use client';

import {
  type ArtifactCollection,
  type ArtifactFormula,
  type ArtifactPlan,
  type NumericKind,
  type SheetDocument,
  type SheetSymbol,
  type SheetValueNode,
  evaluateArtifactPlan,
} from '@cs-object/core';
import { type ReactElement, useMemo, useState } from 'react';
import { isTrivialAlias } from './formula-sheet/FormulaSheetSymbolRow.tsx';
import {
  ReportQuantity,
  ReportQuantityHeader,
  ReportSection,
  ReportSheet,
  ReportText,
} from './formula-sheet/ReportSheet.tsx';
import {
  CalculationWorkspace,
  WorkspaceEmpty,
  WorkspaceInputs,
  WorkspaceReportMenu,
} from './workspace/CalculationWorkspace.tsx';

function numberText(value: number): string {
  return Object.is(value, -0) ? '-0' : String(value);
}

function defaultInputText(value: number, numericKind: NumericKind): string {
  if (numericKind !== 'float') return numberText(value);
  if (Object.is(value, -0)) return '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value))
    return value.toExponential();
  const text = String(value);
  return /[.e]/i.test(text) ? text : `${text}.0`;
}

function sheetNode(node: ArtifactFormula['nodes'][number]): SheetValueNode {
  switch (node.mode) {
    case 'LITERAL':
      return {
        kind: 'literal',
        key: node.key,
        draft: node.draft,
        value: {
          kind: 'number',
          value: node.value,
          numericKind: node.numericKind,
        },
      };
    case 'SYMBOL':
      return { kind: 'symbol', key: node.key, symbolId: node.name };
    case 'FUNCTION':
      return {
        kind: 'function',
        key: node.key,
        functionId: node.functionId,
        argKeys: node.args,
      };
  }
}

function artifactSheet(
  plan: ArtifactPlan,
  values: ReadonlyMap<string, number>,
  numericKinds: ReadonlyMap<string, NumericKind>,
): SheetDocument {
  const symbols: SheetSymbol[] = [];
  for (const item of [...plan.inputs, ...plan.items]) {
    if ('kind' in item && item.kind === 'text') continue;
    const value = values.get(item.name);
    const numericKind = numericKinds.get(item.name);
    if (value === undefined || numericKind === undefined)
      throw Error(`Missing evaluated quantity ${item.name}`);
    const result = { kind: 'number', value, numericKind } as const;
    symbols.push({
      id: item.name,
      glyph: item.glyph,
      description: item.description,
      comment: item.comment,
      unit: item.unit,
      ...(!('kind' in item) && item.bounds !== undefined
        ? { bounds: item.bounds }
        : {}),
      ...(!('kind' in item) && item.choices !== undefined
        ? { choices: item.choices }
        : {}),
      valueTree:
        'kind' in item
          ? { rootKey: item.rootKey, nodes: item.nodes.map(sheetNode), result }
          : {
              rootKey: 'input',
              nodes: [{ kind: 'literal', key: 'input', value: result }],
              result,
            },
    });
  }
  return {
    id: 'artifact',
    title: plan.title,
    rootSectionId: 'root',
    sections: [
      {
        id: 'root',
        title: plan.sectionTitle,
        items: symbols.map((symbol) => ({ kind: 'symbol', id: symbol.id })),
      },
    ],
    symbols,
  };
}

function ArtifactReport({
  plan,
  values,
  numericKinds,
}: {
  readonly plan: ArtifactPlan;
  readonly values: ReadonlyMap<string, number>;
  readonly numericKinds: ReadonlyMap<string, NumericKind>;
}) {
  const sheet = artifactSheet(plan, values, numericKinds);
  const rows = new Map<
    string,
    {
      symbol: SheetSymbol;
      index: number;
      outputNames: string[];
    }
  >();
  const inputNames = new Set(plan.inputs.map((input) => input.name));
  for (const [index, symbol] of sheet.symbols.entries()) {
    rows.set(symbol.id, { symbol, index: index + 1, outputNames: [] });
  }
  for (const { name, symbol } of plan.outputs) {
    rows.get(symbol)?.outputNames.push(name);
  }

  function isCompactQuantity(name: string, symbol: SheetSymbol): boolean {
    return !inputNames.has(name) && isTrivialAlias(sheet, symbol);
  }

  function quantityRow(name: string, formula?: string) {
    const row = rows.get(name);
    const value = values.get(name);
    if (!row || value === undefined)
      throw Error(`Missing report quantity ${name}`);
    const aliases = row.outputNames.filter((output) => output !== name);
    const compactBinding = isCompactQuantity(name, row.symbol);
    const role: 'input' | 'output' | undefined =
      row.outputNames.length > 0
        ? 'output'
        : inputNames.has(name)
          ? 'input'
          : undefined;
    return (
      <ReportQuantity
        key={name}
        sheet={sheet}
        item={row.symbol}
        sheetItemIndex={row.index}
        formula={formula}
        compactBinding={compactBinding}
        role={role}
      >
        {aliases.length > 0 && (
          <small className="cso-artifact-alias">
            Returned as {aliases.join(', ')}
          </small>
        )}
        {row.outputNames.map((output) => (
          <output
            key={output}
            className="sr-only"
            aria-label={output}
            data-output={output}
          >
            {numberText(value)}
          </output>
        ))}
      </ReportQuantity>
    );
  }

  type SequenceEntry =
    | {
        readonly kind: 'quantity';
        readonly name: string;
        readonly formula?: string;
      }
    | {
        readonly kind: 'text';
        readonly content: string;
        readonly index: number;
      };
  const sequence: SequenceEntry[] = [
    ...plan.inputs.map((input) => ({
      kind: 'quantity' as const,
      name: input.name,
    })),
    ...plan.items.map((item, index) =>
      item.kind === 'text'
        ? { kind: 'text' as const, content: item.content, index }
        : { kind: 'quantity' as const, name: item.name, formula: item.name },
    ),
  ];
  const renderedItems: ReactElement[] = [];
  for (let index = 0; index < sequence.length; ) {
    const entry = sequence[index];
    if (entry.kind === 'text') {
      renderedItems.push(
        <ReportText key={`text-${entry.index}`} text={entry.content} />,
      );
      index += 1;
      continue;
    }
    const run: Extract<SequenceEntry, { kind: 'quantity' }>[] = [entry];
    let next = index + 1;
    while (next < sequence.length && sequence[next].kind === 'quantity') {
      run.push(
        sequence[next] as Extract<SequenceEntry, { kind: 'quantity' }>,
      );
      next += 1;
    }
    const hasNotes = run.some((item) => {
      const row = rows.get(item.name);
      if (!row) return false;
      return (
        isCompactQuantity(item.name, row.symbol) ||
        row.symbol.bounds !== undefined ||
        Boolean(row.symbol.comment && row.symbol.comment.trim().length > 0)
      );
    });
    renderedItems.push(
      <div
        key={`quantity-group-${entry.name}`}
        className={
          hasNotes
            ? 'cso-quantity-group'
            : 'cso-quantity-group cso-quantity-group--no-notes'
        }
      >
        <ReportQuantityHeader noNotes={!hasNotes} />
        {run.map((item) => quantityRow(item.name, item.formula))}
      </div>,
    );
    index = next;
  }

  return (
    <div className="cso-workspace-paper cso-artifact-report">
      <ReportSheet title={plan.title}>
        <ReportSection id="root" title={plan.sectionTitle}>
          {renderedItems}
        </ReportSection>
        <footer className="cso-evidence-note">
          <p>Calculated in browser.</p>
        </footer>
      </ReportSheet>
    </div>
  );
}

interface ReportInputs {
  edits: ReadonlyMap<string, string>;
  submitted: boolean;
}

const defaultInputs: ReportInputs = { edits: new Map(), submitted: true };

export function ArtifactCalculator(
  props:
    | { readonly plan: ArtifactPlan }
    | { readonly collection: ArtifactCollection },
) {
  const reports =
    'collection' in props
      ? props.collection.reports
      : [{ id: 'report', title: props.plan.title, plan: props.plan }];
  const [selectedId, setSelectedId] = useState<string>();
  const report = reports.find(({ id }) => id === selectedId) ?? reports[0];
  const { plan } = report;
  const [inputsByReport, setInputsByReport] = useState<
    ReadonlyMap<string, ReportInputs>
  >(() => new Map());
  const { edits, submitted } = inputsByReport.get(report.id) ?? defaultInputs;
  const run = useMemo(
    () =>
      submitted
        ? evaluateArtifactPlan(plan, Object.fromEntries(edits))
        : undefined,
    [plan, submitted, edits],
  );
  const [panelOpen, setPanelOpen] = useState<boolean>();
  const open = panelOpen ?? !run?.ok;
  const problem = run && !run.ok ? run.message : undefined;

  const values = Object.fromEntries(
    plan.inputs.map((input) => [
      input.name,
      edits.get(input.name) ??
        (input.default === undefined
          ? ''
          : defaultInputText(
              input.default,
              input.choices
                ? input.numericType
                : (input.defaultNumericKind ?? input.numericType),
            )),
    ]),
  );
  function setInputs(next: ReportInputs) {
    setInputsByReport((previous) => new Map(previous).set(report.id, next));
  }
  function calculate() {
    setInputs({ edits, submitted: true });
    setPanelOpen(true);
  }

  return (
    <CalculationWorkspace
      reportTitle={
        reports.length === 1 ? (
          report.title
        ) : (
          <WorkspaceReportMenu
            reports={reports}
            selected={report}
            onSelect={(next) => {
              setSelectedId(next.id);
              setPanelOpen(undefined);
            }}
          />
        )
      }
      onInputs={() => setPanelOpen(true)}
      onClose={() => setPanelOpen(false)}
      panel={
        open
          ? {
              title: 'Inputs',
              content: (
                <>
                  <WorkspaceInputs
                    fields={plan.inputs}
                    values={values}
                    onEdit={(name, text) =>
                      setInputs({
                        edits: new Map(edits).set(name, text),
                        submitted: false,
                      })
                    }
                    onCalculate={calculate}
                  />
                  {problem && (
                    <p role="alert" className="text-sm text-destructive">
                      {problem}
                    </p>
                  )}
                </>
              ),
            }
          : null
      }
      status={
        run?.ok
          ? 'Report ready.'
          : !submitted
            ? 'Inputs changed. Calculate again to update the report.'
            : undefined
      }
      problem={open ? undefined : problem}
    >
      {run?.ok ? (
        <ArtifactReport
          plan={plan}
          values={run.values}
          numericKinds={run.numericKinds}
        />
      ) : (
        <WorkspaceEmpty>Calculate to preview the report.</WorkspaceEmpty>
      )}
    </CalculationWorkspace>
  );
}
