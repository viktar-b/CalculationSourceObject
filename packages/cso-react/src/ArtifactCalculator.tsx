'use client';

import {
  type ArtifactFormula,
  type ArtifactPlan,
  type SheetDocument,
  type SheetSymbol,
  type SheetValueNode,
  evaluateArtifactPlan,
} from '@cs-object/core';
import { useMemo, useState } from 'react';
import {
  CalculationWorkspace,
  WorkspaceEmpty,
  WorkspaceInputs,
} from './workspace/CalculationWorkspace.tsx';
import {
  ReportQuantity,
  ReportSection,
  ReportSheet,
  ReportText,
} from './formula-sheet/ReportSheet.tsx';

function numberText(value: number): string {
  return Object.is(value, -0) ? '-0' : String(value);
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
): SheetDocument {
  const symbols: SheetSymbol[] = [];
  for (const item of [...plan.inputs, ...plan.items]) {
    if ('kind' in item && item.kind === 'text') continue;
    const value = values.get(item.name);
    if (value === undefined)
      throw Error(`Missing evaluated quantity ${item.name}`);
    const result = { kind: 'number', value } as const;
    symbols.push({
      id: item.name,
      glyph: item.glyph,
      description: item.description,
      comment: item.comment,
      unit: item.unit,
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
}: {
  readonly plan: ArtifactPlan;
  readonly values: ReadonlyMap<string, number>;
}) {
  const sheet = artifactSheet(plan, values);
  const rows = new Map<
    string,
    {
      symbol: SheetSymbol;
      index: number;
      outputNames: string[];
    }
  >();
  for (const [index, symbol] of sheet.symbols.entries()) {
    rows.set(symbol.id, { symbol, index, outputNames: [] });
  }
  for (const { name, symbol } of plan.outputs) {
    rows.get(symbol)?.outputNames.push(name);
  }

  function quantityRow(name: string, formula?: string) {
    const row = rows.get(name);
    const value = values.get(name);
    if (!row || value === undefined)
      throw Error(`Missing report quantity ${name}`);
    const aliases = row.outputNames.filter((output) => output !== name);
    return (
      <ReportQuantity
        key={name}
        sheet={sheet}
        item={row.symbol}
        sheetItemIndex={row.index}
        formula={formula}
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

  return (
    <div className="cso-workspace-paper cso-artifact-report">
      <ReportSheet title={plan.title}>
        <ReportSection id="root" title={plan.sectionTitle}>
          {plan.inputs.map((input) => quantityRow(input.name))}
          {plan.items.map((item, index) =>
            item.kind === 'text' ? (
              <ReportText key={`text-${index}`}>{item.content}</ReportText>
            ) : (
              quantityRow(item.name, item.name)
            ),
          )}
        </ReportSection>
        <footer className="cso-evidence-note">
          <p>Calculated in browser.</p>
        </footer>
      </ReportSheet>
    </div>
  );
}

export function ArtifactCalculator({ plan }: { readonly plan: ArtifactPlan }) {
  const [edits, setEdits] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [submitted, setSubmitted] = useState(true);
  const run = useMemo(
    () =>
      submitted
        ? evaluateArtifactPlan(plan, Object.fromEntries(edits))
        : undefined,
    [plan, submitted, edits],
  );
  const [open, setOpen] = useState(() => !run?.ok);
  const problem = run && !run.ok ? run.message : undefined;

  const values = Object.fromEntries(
    plan.inputs.map((input) => [
      input.name,
      edits.get(input.name) ??
        (input.default === undefined ? '' : numberText(input.default)),
    ]),
  );
  function edit(name: string, text: string) {
    setEdits((previous) => new Map(previous).set(name, text));
    setSubmitted(false);
  }

  return (
    <CalculationWorkspace
      reportTitle={plan.title}
      onInputs={() => setOpen(true)}
      onClose={() => setOpen(false)}
      panel={
        open
          ? {
              title: 'Inputs',
              content: (
                <>
                  <WorkspaceInputs
                    fields={plan.inputs}
                    values={values}
                    onEdit={edit}
                    onCalculate={() => setSubmitted(true)}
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
        <ArtifactReport plan={plan} values={run.values} />
      ) : (
        <WorkspaceEmpty>Calculate to preview the report.</WorkspaceEmpty>
      )}
    </CalculationWorkspace>
  );
}
