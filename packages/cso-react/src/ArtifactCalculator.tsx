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
import { GlyphMathBlock } from './mathml/GlyphMathBlock.tsx';
import { UnitMathBlock } from './mathml/UnitMathBlock.tsx';
import { isTrivialAlias } from './formula-sheet/FormulaSheetSymbolRow.tsx';
import { NumericalValue } from './formula-sheet/NumericalValue.tsx';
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
import {
  defaultInputValues,
  formatSignedNumber,
} from './workspace/inputs.ts';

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
  const constantNames = new Set<string>();
  for (const item of plan.items) {
    if (item.kind !== 'formula') continue;
    const root = item.nodes.find((node) => node.key === item.rootKey);
    if (root?.mode === 'LITERAL') {
      constantNames.add(item.name);
    }
  }
  for (const [index, symbol] of sheet.symbols.entries()) {
    rows.set(symbol.id, { symbol, index: index + 1, outputNames: [] });
  }
  for (const { name, symbol } of plan.outputs) {
    rows.get(symbol)?.outputNames.push(name);
  }

  function isCompactQuantity(name: string, symbol: SheetSymbol): boolean {
    return !inputNames.has(name) && isTrivialAlias(sheet, symbol);
  }

  function quantityRow(
    name: string,
    formula?: string,
    inConstantsSection = false,
  ) {
    const row = rows.get(name);
    const value = values.get(name);
    if (!row || value === undefined)
      throw Error(`Missing report quantity ${name}`);
    const aliases = row.outputNames.filter((output) => output !== name);
    const compactBinding = isCompactQuantity(name, row.symbol);
    const isConstant = constantNames.has(name);
    const role: 'input' | 'constant' | 'output' | undefined =
      row.outputNames.length > 0
        ? 'output'
        : inputNames.has(name)
          ? 'input'
          : isConstant
            ? 'constant'
            : undefined;
    return (
      <ReportQuantity
        key={name}
        anchorId={`cso-step-${row.index}`}
        sheet={sheet}
        item={row.symbol}
        sheetItemIndex={row.index}
        formula={formula}
        compactBinding={compactBinding}
        role={role}
        showConstantBadge={isConstant && !inConstantsSection}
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
            {formatSignedNumber(value)}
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
  const renderSequence = (
    entries: readonly SequenceEntry[],
    inConstantsSection = false,
  ): ReactElement[] => {
    const rendered: ReactElement[] = [];
    let headerShown = inConstantsSection;
    for (let index = 0; index < entries.length; ) {
      const entry = entries[index];
      if (entry.kind === 'text') {
        rendered.push(
          <ReportText key={`text-${entry.index}`} text={entry.content} />,
        );
        index += 1;
        continue;
      }
      const run: Extract<SequenceEntry, { kind: 'quantity' }>[] = [entry];
      let next = index + 1;
      while (next < entries.length && entries[next].kind === 'quantity') {
        run.push(
          entries[next] as Extract<SequenceEntry, { kind: 'quantity' }>,
        );
        next += 1;
      }
      const showHeader = !headerShown;
      headerShown = true;
      rendered.push(
        <div
          key={`quantity-group-${entry.name}`}
          className={
            inConstantsSection
              ? 'cso-quantity-group cso-quantity-group--constants'
              : 'cso-quantity-group'
          }
          data-constants-group={inConstantsSection || undefined}
        >
          {showHeader ? <ReportQuantityHeader /> : null}
          {run.map((item) =>
            quantityRow(item.name, item.formula, inConstantsSection),
          )}
        </div>,
      );
      index = next;
    }
    return rendered;
  };

  const seenKeyResultIds = new Set<string>();
  const keyResultRows: {
    readonly symbol: SheetSymbol;
    readonly index: number;
  }[] = [];
  for (const output of plan.outputs) {
    if (seenKeyResultIds.has(output.symbol)) continue;
    const row = rows.get(output.symbol);
    if (!row || row.symbol.valueTree.result.kind !== 'number') continue;
    seenKeyResultIds.add(output.symbol);
    keyResultRows.push({ symbol: row.symbol, index: row.index });
  }
  const keyResultsHaveUnits = keyResultRows.some(({ symbol }) =>
    Boolean(symbol.unit?.trim()),
  );
  let nextSectionNumber = 1;
  const keyResultsNumber =
    keyResultRows.length >= 1 ? String(nextSectionNumber++) : undefined;
  const inputEntries: SequenceEntry[] = plan.inputs.map((input) => ({
    kind: 'quantity' as const,
    name: input.name,
  }));
  const itemEntries: SequenceEntry[] = plan.items.map((item, index) =>
    item.kind === 'text'
      ? { kind: 'text' as const, content: item.content, index }
      : { kind: 'quantity' as const, name: item.name, formula: item.name },
  );
  let constantEntries: SequenceEntry[] = [];
  let calculationEntries: SequenceEntry[] = itemEntries;
  let firstQtyIdx = 0;
  while (
    firstQtyIdx < itemEntries.length &&
    itemEntries[firstQtyIdx].kind === 'text'
  ) {
    firstQtyIdx += 1;
  }
  const firstQty = itemEntries[firstQtyIdx];
  if (
    firstQty &&
    firstQty.kind === 'quantity' &&
    constantNames.has(firstQty.name)
  ) {
    let endIdx = firstQtyIdx + 1;
    while (endIdx < itemEntries.length) {
      const candidate = itemEntries[endIdx];
      if (candidate.kind !== 'quantity' || !constantNames.has(candidate.name)) {
        break;
      }
      endIdx += 1;
    }
    constantEntries = itemEntries.slice(0, endIdx);
    calculationEntries = itemEntries.slice(endIdx);
  }
  const inputsSectionNumber =
    inputEntries.length > 0 ? String(nextSectionNumber++) : undefined;
  const constantsSectionNumber =
    constantEntries.length > 0 ? String(nextSectionNumber++) : undefined;
  const calculationsSectionNumber =
    calculationEntries.length > 0 ? String(nextSectionNumber++) : undefined;
  const fallbackSectionNumber =
    inputEntries.length === 0 &&
    constantEntries.length === 0 &&
    calculationEntries.length === 0
      ? String(nextSectionNumber++)
      : undefined;

  return (
    <div className="cso-workspace-paper cso-artifact-report">
      <ReportSheet title={plan.title}>
        {keyResultsNumber !== undefined ? (
          <aside
            id="cso-key-results"
            className="cso-key-results"
            aria-label="Key results"
          >
            <h2
              className="cso-summary-head"
              data-section-depth="0"
              data-section-number={keyResultsNumber}
            >
              <span className="cso-section-number">{keyResultsNumber}</span>{' '}
              <span className="cso-section-title">Key results</span>
            </h2>
            <div
              className={
                keyResultsHaveUnits
                  ? 'cso-key-results-ledger cso-key-results-ledger--with-units'
                  : 'cso-key-results-ledger'
              }
            >
              {keyResultRows.map(({ symbol, index }) => {
                const result = symbol.valueTree.result;
                if (result.kind !== 'number') return null;
                const unit = symbol.unit?.trim() ?? '';
                return (
                  <div key={symbol.id} className="cso-key-result-row">
                    <div className="cso-key-result-label">
                      {symbol.description}
                    </div>
                    <div className="cso-key-result-sv">
                      <span className="cso-key-result-glyph">
                        <GlyphMathBlock glyph={symbol.glyph} />
                      </span>
                      <span className="cso-key-result-eq" aria-hidden="true">
                        =
                      </span>
                      <span className="cso-font-value cso-key-result-num">
                        <NumericalValue
                          value={result.value}
                          numericKind={result.numericKind}
                        />
                      </span>
                    </div>
                    {keyResultsHaveUnits ? (
                      <div className="cso-key-result-unit">
                        {unit ? <UnitMathBlock unit={unit} /> : null}
                      </div>
                    ) : null}
                    <div className="cso-key-result-step">
                      <a href={`#cso-step-${index}`}>Step {index}</a>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        ) : null}
        {inputsSectionNumber !== undefined ? (
          <ReportSection
            id="inputs"
            anchorId="cso-section-inputs"
            sectionNumber={inputsSectionNumber}
            title="Inputs"
            depth={0}
          >
            {renderSequence(inputEntries)}
          </ReportSection>
        ) : null}
        {constantsSectionNumber !== undefined ? (
          <ReportSection
            id="constants"
            anchorId="cso-section-constants"
            sectionNumber={constantsSectionNumber}
            title="Constants"
            note="Fixed basis (non-input)"
            depth={0}
            constantsBand={true}
          >
            {renderSequence(constantEntries, true)}
          </ReportSection>
        ) : null}
        {calculationsSectionNumber !== undefined ? (
          <ReportSection
            id="calculations"
            anchorId="cso-section-calculations"
            sectionNumber={calculationsSectionNumber}
            title="Calculations"
            depth={0}
          >
            {renderSequence(calculationEntries, false)}
          </ReportSection>
        ) : null}
        {fallbackSectionNumber !== undefined ? (
          <ReportSection
            id="root"
            anchorId="cso-section-root"
            sectionNumber={fallbackSectionNumber}
            title={plan.sectionTitle}
            depth={0}
          >
            {null}
          </ReportSection>
        ) : null}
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

  const values = defaultInputValues(plan.inputs, edits);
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
