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
import { FormulaSheetValueTree } from './formula-sheet/FormulaSheetValueTree.tsx';

function numberText(value: number): string {
  return Object.is(value, -0) ? '-0' : String(value);
}

function sheetNode(node: ArtifactFormula['nodes'][number]): SheetValueNode {
  switch (node.mode) {
    case 'LITERAL':
      return {
        kind: 'literal',
        key: node.key,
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
  const symbols = new Map(sheet?.symbols.map((symbol) => [symbol.id, symbol]));
  return (
    <main className="cso-artifact">
      <h1>{plan.title}</h1>
      <fieldset>
        <legend>Inputs</legend>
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
                setEdits((previous) => new Map(previous).set(input.name, text));
              }}
            />
          </label>
        ))}
      </fieldset>
      {!evaluated.ok && <p role="alert">{evaluated.message}</p>}
      <section>
        <h2>{plan.sectionTitle}</h2>
        {plan.items.map((item, index) => {
          if (item.kind === 'text')
            return (
              <p key={`text-${index}`} style={{ whiteSpace: 'pre-wrap' }}>
                {item.content}
              </p>
            );
          const symbol = symbols.get(item.name);
          if (!sheet || !symbol || symbol.valueTree.result.kind !== 'number')
            return null;
          return (
            <div key={item.name} data-formula={item.name}>
              <h3>{item.description}</h3>
              <FormulaSheetValueTree sheet={sheet} symbol={symbol} />
              <p>
                {quantityNotation(symbol.glyph, '')} ={' '}
                {numberText(symbol.valueTree.result.value)}{' '}
                {item.unit && (
                  <math display="inline">
                    <AsciiMathView
                      expression={item.unit}
                      identifierMathVariant="normal"
                    />
                  </math>
                )}
              </p>
            </div>
          );
        })}
      </section>
      {evaluated.ok && (
        <section>
          <h2>Results</h2>
          <p>Calculated in browser</p>
          <dl>
            {plan.outputs.map((output) => {
              const symbol = symbols.get(output.symbol);
              return (
                <div key={output.name}>
                  <dt>{output.name}</dt>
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
