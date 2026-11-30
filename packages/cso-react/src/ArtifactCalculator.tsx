'use client';

import {
  type ArtifactFormula,
  type ArtifactPlan,
  type SheetDocument,
  type SheetSymbol,
  type SheetValueNode,
  evaluateArtifactPlan,
} from '@cs-object/core';
import { useState } from 'react';
import { AsciiMathView } from './ascii-math/AsciiMathView.tsx';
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

function quantityNotation(glyph: string, unit: string) {
  return (
    <math display="inline">
      <AsciiMathView expression={glyph} />
      {unit && (
        <>
          <mspace width="0.4em" />
          <mo>[</mo>
          <AsciiMathView expression={unit} identifierMathVariant="normal" />
          <mo>]</mo>
        </>
      )}
    </math>
  );
}

export function ArtifactCalculator({ plan }: { readonly plan: ArtifactPlan }) {
  const [edits, setEdits] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const evaluated = evaluateArtifactPlan(plan, Object.fromEntries(edits));
  const sheet = evaluated.ok
    ? artifactSheet(plan, evaluated.values)
    : undefined;
  // Keep the browser's native open/close state when the edited calculation becomes valid.
  const [initiallyOpen] = useState(!evaluated.ok);
  const rows = new Map(
    sheet?.symbols.map((symbol, index) => [symbol.id, { symbol, index }]),
  );
  function quantityRow(name: string, formula?: string) {
    const row = rows.get(name);
    if (!sheet || !row) return null;
    return (
      <ReportQuantity
        key={name}
        sheet={sheet}
        item={row.symbol}
        sheetItemIndex={row.index}
        formula={formula}
      />
    );
  }
  return (
    <main className="cso-artifact">
      <details className="cso-artifact-controls" open={initiallyOpen}>
        <summary>Edit inputs</summary>
        <div className="cso-artifact-fields">
          {plan.inputs.map((input) => (
            <label key={input.name}>
              {input.description} {quantityNotation(input.glyph, input.unit)}
              <input
                type="number"
                name={input.name}
                step={input.numericType === 'int' ? '1' : 'any'}
                value={
                  edits.get(input.name) ??
                  (input.default === undefined ? '' : numberText(input.default))
                }
                onChange={(event) => {
                  const text = event.currentTarget.value;
                  setEdits((previous) =>
                    new Map(previous).set(input.name, text),
                  );
                }}
              />
            </label>
          ))}
        </div>
        {!evaluated.ok && <p role="alert">{evaluated.message}</p>}
      </details>
      <div className="cso-artifact-report">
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
          {evaluated.ok && (
            <footer className="cso-evidence-note">
              <p>Calculated in browser.</p>
            </footer>
          )}
        </ReportSheet>
      </div>
      {evaluated.ok && (
        <section className="cso-artifact-results">
          <h2>Results</h2>
          <dl>
            {plan.outputs.map((output) => {
              const symbol = rows.get(output.symbol)?.symbol;
              const label =
                output.name === output.symbol ? symbol?.description : undefined;
              return (
                <div key={output.name}>
                  <dt>{label ?? output.name.replaceAll('_', ' ')}</dt>
                  <dd>
                    <output data-output={output.name}>
                      {numberText(evaluated.outputs[output.name])}
                    </output>
                    {symbol?.unit && (
                      <>
                        {' '}
                        <math display="inline">
                          <AsciiMathView
                            expression={symbol.unit}
                            identifierMathVariant="normal"
                          />
                        </math>
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}
    </main>
  );
}
