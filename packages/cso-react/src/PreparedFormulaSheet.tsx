import {
  type CalculationSourceSectionItem,
  type CalculationSourceSymbol,
  createSheetFromCalculationSourceObject,
  getValueNodeByKey,
  parseNotation,
  type PreparedDocument,
  PreparedDocumentSchema,
  type PreparedDocumentItem,
  type PreparedDocumentSection,
  type PreparedInheritedBound,
  type PreparedMethodContent,
  type PreparedMethodHelper,
  type PreparedFunctionIdentity,
  type PreparedOutcomeRow,
  type SheetDocument,
} from '@cs-object/core';
import {
  Fragment,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';
import { NotationMathmlView } from './ascii-math/NotationMathmlView.tsx';
import { EngineeringMetadata } from './EngineeringMetadata.tsx';
import { FormulaSheetItemIndex } from './formula-sheet/FormulaSheetItemIndex.tsx';
import {
  ReportSheet,
  ReportSection,
  ReportText,
  ReportQuantity,
} from './formula-sheet/ReportSheet.tsx';
import {
  bindingOrigin,
  FormulaSheetSymbolRow,
  type FormulaSheetSymbolRowProps,
} from './formula-sheet/FormulaSheetSymbolRow.tsx';
import { NumericalValue } from './formula-sheet/NumericalValue.tsx';
import {
  renderScientificMathml,
  SymbolDomainView,
} from './formula-sheet/SymbolDomainView.tsx';
import { GlyphMathBlock } from './mathml/GlyphMathBlock.tsx';
import { InlineFormulaMath } from './mathml/InlineFormulaMath.tsx';
import { UnitMathBlock } from './mathml/UnitMathBlock.tsx';
import { tableCaseQualifier } from './table-case-notation.ts';

export interface PreparedFormulaSheetProps {
  readonly document: PreparedDocument;
  readonly showSourceDetails?: boolean;
}

// SheetDocument supplies only the existing mathematical notation renderer.
// PreparedDocument remains the sole content and placement authority.
const mathSheet = (document: PreparedDocument): SheetDocument =>
  createSheetFromCalculationSourceObject(
    {
      schemaVersion: '1.0.0',
      title: document.title,
      source: { id: 'prepared-math', metadata: {} },
      rootSectionIds: document.rootSectionIds,
      sections: document.sections.map((section) => ({
        id: section.id,
        title: section.title,
        items: section.items.flatMap((item): CalculationSourceSectionItem[] => {
          if (item.kind === 'externalCall') {
            return [...item.call.inputs, ...item.call.outputs].map(
              (quantity) => ({ kind: 'symbolRef', id: quantity.symbolId }),
            );
          }
          if (item.kind === 'section') {
            return [{ kind: 'section', id: item.id }];
          }
          if (item.kind === 'symbol') {
            return [{ kind: 'symbol', symbol: item.symbol }];
          }
          if (item.kind === 'symbolRef') {
            return [{ kind: 'symbolRef', id: item.id }];
          }
          return [];
        }),
      })),
      detachedItems: document.detachedSymbols.map((symbol) => ({
        kind: 'symbol',
        symbol,
      })),
    },
    { id: 'prepared-math', label: document.title },
  ).sheet;

const requiredItem = <T,>(items: ReadonlyMap<string, T>, id: string): T => {
  const item = items.get(id);
  if (item === undefined) {
    throw new Error(`Missing prepared item '${id}'`);
  }
  return item;
};

const notationSheet = (
  id: string,
  symbols: readonly CalculationSourceSymbol[],
) => {
  const sheet = createSheetFromCalculationSourceObject(
    {
      schemaVersion: '1.0.0',
      title: id,
      source: { id, metadata: {} },
      rootSectionIds: [id],
      sections: [
        {
          id,
          title: id,
          items: symbols.map((symbol) => ({ kind: 'symbol', symbol })),
        },
      ],
      detachedItems: [],
    },
    { id, label: id },
  ).sheet;
  const byId = new Map(sheet.symbols.map((symbol) => [symbol.id, symbol]));
  const forwarded = new Set(
    symbols
      .filter((symbol) => symbol.metadata?.csoForwardedReturn === true)
      .map((symbol) => symbol.id),
  );
  return {
    row: (
      symbolId: string,
      index: number,
      options: Pick<
        FormulaSheetSymbolRowProps,
        'bindingOrigin' | 'compactBinding'
      > = {},
    ): ReactElement => (
      <FormulaSheetSymbolRow
        sheet={sheet}
        item={requiredItem(byId, symbolId)}
        sheetItemIndex={index}
        symbolicOnly={true}
        compactBinding={options.compactBinding || forwarded.has(symbolId)}
        bindingOrigin={options.bindingOrigin}
      />
    ),
    origin: (symbolId: string, label: string): ReactNode =>
      bindingOrigin({
        sheet,
        symbol: requiredItem(byId, symbolId),
        label,
        computedReference: true,
      }),
    isConnection: (symbolId: string): boolean => {
      const symbol = requiredItem(byId, symbolId);
      const root = getValueNodeByKey(
        symbol.valueTree,
        symbol.valueTree.rootKey,
      );
      return root.kind === 'symbol' || root.kind === 'literal';
    },
    description: (symbolId: string): string =>
      requiredItem(byId, symbolId).description,
    formula: (symbolId: string, showGlyph = true): ReactElement => (
      <InlineFormulaMath
        sheet={sheet}
        symbol={requiredItem(byId, symbolId)}
        showGlyph={showGlyph}
      />
    ),
  };
};
type Notation = ReturnType<typeof notationSheet>;

const readableName = (name: string): string =>
  name
    .replaceAll('_', ' ')
    .replace(
      /\b(en|bs|as|nzs|iso|din|astm|aisc|ec)(\d+)\b/giu,
      (_, prefix: string, digits: string) =>
        `${prefix.toUpperCase()} ${digits}`,
    )
    .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());

const PRECONDITION_TEXT_PATTERN =
  /^Input requirement:\s*([\s\S]*?)\s*Condition:\s*([\s\S]+)$/u;
const CONDITION_KEYWORD_PATTERN = /^(and|or|not)(?![\p{L}\p{M}\p{N}_])/u;
const CONDITION_NUMBER_PATTERN = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/u;
const CONDITION_IDENT_PATTERN =
  /^[\p{L}\p{M}][\p{L}\p{M}\p{N}]*'*(?:_[\p{L}\p{M}\p{N}_']+(?:,[\p{L}\p{M}\p{N}_']+)*)?/u;
const MULTI_CHAR_OPS = new Map<string, string>([
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['==', '='],
  ['**', '^'],
  ['//', '//'],
]);
const SINGLE_CHAR_OPS = new Map<string, string>([
  ['*', '·'],
  ['+', '+'],
  ['-', '-'],
  ['/', '/'],
  ['<', '<'],
  ['>', '>'],
  ['(', '('],
  [')', ')'],
  ['[', '['],
  [']', ']'],
  [',', ','],
]);
const CONDITION_MATH_STYLE: CSSProperties = {
  fontSize: 'inherit',
  mathStyle: 'compact',
};

type PreparedTextItem = Extract<PreparedDocumentItem, { kind: 'text' }>;
interface ParsedPrecondition {
  readonly message: string;
  readonly condition: string;
}

const isPreconditionId = (id: string): boolean => {
  if (id.startsWith('input-precondition-')) return true;
  if (!id.startsWith('[')) return false;
  try {
    const parsed: unknown = JSON.parse(id);
    if (!Array.isArray(parsed) || parsed.length === 0) return false;
    const last: unknown = parsed[parsed.length - 1];
    return typeof last === 'string' && last.startsWith('input-precondition-');
  } catch {
    return false;
  }
};

const isPreconditionItem = (
  item: PreparedDocumentItem,
): ParsedPrecondition | undefined => {
  if (item.kind !== 'text' || !isPreconditionId(item.id)) return undefined;
  const match = PRECONDITION_TEXT_PATTERN.exec(item.text.content);
  if (!match) return undefined;
  const message = match[1]?.trim() ?? '';
  const condition = match[2]?.trim() ?? '';
  return condition ? { message, condition } : undefined;
};

const renderConditionVariable = (token: string, key: string): ReactElement => {
  const underscore = token.indexOf('_');
  const hasSub = underscore > 0 && underscore < token.length - 1;
  const base = hasSub ? token.slice(0, underscore) : token;
  const sub = hasSub ? token.slice(underscore + 1) : undefined;
  const baseExpr =
    base.length > 1 && base.endsWith('\u0304')
      ? `bar(${base.slice(0, -1)})`
      : base;
  const escapedSub = sub?.replace(/\\/gu, '\\\\').replace(/"/gu, '\\"');
  const expr =
    sub === undefined
      ? baseExpr
      : `${baseExpr}_${sub.length > 1 || sub.includes(',') ? `{"${escapedSub}"}` : sub}`;
  const parsed = parseNotation(expr);
  if (parsed.ok) {
    return <NotationMathmlView key={key} expression={parsed.value} />;
  }
  return sub === undefined ? (
    <mi key={key}>{base}</mi>
  ) : (
    <msub key={key}>
      <mi>{base}</mi>
      <mtext>{sub}</mtext>
    </msub>
  );
};

const ConstraintConditionView = ({
  condition,
}: {
  readonly condition: string;
}): ReactElement => {
  const parts: ReactElement[] = [];
  let partId = 0;
  for (const chunk of condition.trim().split(/\s+/u)) {
    if (!chunk) continue;
    let mathNodes: ReactElement[] = [];
    const flushMath = () => {
      if (mathNodes.length === 0) return;
      parts.push(
        <math key={`m-${partId++}`} style={CONDITION_MATH_STYLE}>
          {mathNodes}
        </math>,
      );
      mathNodes = [];
    };
    let cursor = 0;
    while (cursor < chunk.length) {
      const rest = chunk.slice(cursor);
      const kwMatch = CONDITION_KEYWORD_PATTERN.exec(rest);
      if (kwMatch) {
        flushMath();
        parts.push(
          <span key={`k-${partId++}`} className="cso-constraint-kw">
            {kwMatch[1]}
          </span>,
        );
        cursor += kwMatch[1].length;
        continue;
      }
      const multiOp = MULTI_CHAR_OPS.get(rest.slice(0, 2));
      if (multiOp !== undefined) {
        mathNodes.push(<mo key={`o-${cursor}`}>{multiOp}</mo>);
        cursor += 2;
        continue;
      }
      const numMatch = CONDITION_NUMBER_PATTERN.exec(rest);
      if (numMatch) {
        const text = numMatch[0];
        mathNodes.push(
          renderScientificMathml(text, `n-${cursor}`) ?? (
            <mn key={`n-${cursor}`}>{text}</mn>
          ),
        );
        cursor += text.length;
        continue;
      }
      const identMatch = CONDITION_IDENT_PATTERN.exec(rest);
      if (identMatch) {
        const ident = identMatch[0];
        mathNodes.push(renderConditionVariable(ident, `v-${cursor}`));
        cursor += ident.length;
        continue;
      }
      const singleOp = SINGLE_CHAR_OPS.get(rest[0]);
      if (singleOp !== undefined) {
        mathNodes.push(<mo key={`o-${cursor}`}>{singleOp}</mo>);
        cursor += 1;
        continue;
      }
      const codePoint = chunk.codePointAt(cursor);
      const glyph =
        codePoint === undefined ? rest[0] : String.fromCodePoint(codePoint);
      mathNodes.push(<mtext key={`t-${cursor}`}>{glyph}</mtext>);
      cursor += glyph.length;
    }
    flushMath();
  }
  return <>{parts}</>;
};

const renderConstraintsStrip = (
  key: string,
  inherited: readonly PreparedInheritedBound[],
  preconditions: readonly {
    readonly item: PreparedTextItem;
    readonly parsed: ParsedPrecondition;
  }[],
): ReactElement => (
  <div key={key} className="cso-input-constraints">
    <span className="cso-input-constraints-head">Input constraints</span>
    {inherited.map((bound) => (
      <div
        key={`inherited-${bound.symbolId}-${bound.parameterName}`}
        className="cso-input-constraint-item cso-inherited-bound-item"
      >
        <SymbolDomainView
          domain={{
            kind: 'bounds',
            bounds: bound.bounds,
            value: bound.value,
            glyph: bound.glyph,
            unit: bound.unit,
          }}
          showGlyphForOneSided
          hideReason
        />
        <span className="cso-input-constraint-msg">
          Inherited bound
          {bound.bounds.reason ? ` — ${bound.bounds.reason}` : ''}
        </span>
      </div>
    ))}
    {preconditions.map(({ item, parsed }) => (
      <div
        key={item.sourcePlacementId}
        data-source-placement={item.sourcePlacementId}
        className="cso-input-constraint-item"
      >
        <span className="sr-only">{item.text.content}</span>
        <span className="cso-input-constraint-math" aria-hidden="true">
          <ConstraintConditionView condition={parsed.condition} />
        </span>
        {parsed.message ? (
          <span className="cso-input-constraint-msg" aria-hidden="true">
            {parsed.message}
          </span>
        ) : null}
        <EngineeringMetadata entries={item.context} />
      </div>
    ))}
  </div>
);

const SymbolicValueNote = (): ReactElement => (
  <p className="cso-symbolic-note">
    Reusable function for downstream use. Values are not defined yet.
  </p>
);

const procedureAnchor = (id: string): string => `cso-procedure-${id}`;
const FunctionIdentity = ({
  identity,
}: {
  identity: PreparedFunctionIdentity;
}): ReactElement => (
  <p
    className="cso-function-identity"
    data-function-identity={`${identity.moduleId}::${identity.function}`}
  >
    Function:{' '}
    <code>
      {identity.moduleId}::{identity.function}
    </code>
  </p>
);

const Procedure = ({
  title,
  children,
  heading: Heading,
  functionIdentity,
}: {
  title: string;
  functionIdentity: PreparedFunctionIdentity;
  children: readonly ReactNode[];
  heading: 'h3' | 'h4';
}): ReactElement => (
  <table className="cso-procedure-table">
    <thead>
      <tr>
        <th>
          <Heading>{title}</Heading>
          <FunctionIdentity identity={functionIdentity} />
          <SymbolicValueNote />
        </th>
      </tr>
    </thead>
    <tbody>
      {children.map((child, index) => (
        <tr key={index}>
          <td>{child}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export const PreparedFormulaSheet = ({
  document: input,
  showSourceDetails = true,
}: PreparedFormulaSheetProps): ReactElement => {
  const document = PreparedDocumentSchema.parse(input);
  const procedures = new Map(
    document.sections
      .flatMap((section) =>
        section.items.flatMap((item) => (item.kind === 'method' ? [item] : [])),
      )
      .map((method, index) => [method.id, `P${index + 1}`]),
  );
  const sheet = mathSheet(document);
  const sections = new Map(
    document.sections.map((section) => [section.id, section]),
  );
  const assets = new Map(
    document.assets.map((asset) => [asset.asset.id, asset]),
  );
  const symbols = new Map(sheet.symbols.map((symbol) => [symbol.id, symbol]));
  const rootInputUnits = new Map(
    document.sections.flatMap((section) =>
      section.items.flatMap((item) => {
        const unit =
          item.kind === 'symbol' && item.invocationId === 'root' && item.localId
            ? item.symbol.unit?.trim()
            : undefined;
        return item.kind === 'symbol' && item.localId && unit
          ? [[item.localId, unit] as const]
          : [];
      }),
    ),
  );
  const capturedSymbols = [
    ...document.detachedSymbols,
    ...document.sections.flatMap((section) =>
      section.items.flatMap((item) =>
        item.kind === 'symbol' ? [item.symbol] : [],
      ),
    ),
  ];
  let symbolIndex = 0;
  const renderMethodContent = (
    content: readonly PreparedMethodContent[],
    helpers: readonly PreparedMethodHelper[],
    notation: Notation,
    shown: Set<string>,
  ): ReactElement[] => {
    const helperById = new Map<string, PreparedMethodHelper>();
    const indexHelpers = (records: readonly PreparedMethodHelper[]): void => {
      for (const helper of records) {
        helperById.set(helper.id, helper);
        indexHelpers(helper.helpers);
      }
    };
    indexHelpers(helpers);
    const origins = new Map<string, { path: string; symbolId: string }[]>();
    const inputRows = (
      items: readonly PreparedMethodContent[],
    ): Extract<PreparedMethodContent, { kind: 'quantity' }>[] =>
      items.flatMap((item) =>
        item.kind === 'quantity' && item.role === 'input'
          ? [item]
          : item.kind === 'section'
            ? inputRows(item.content)
            : [],
      );
    const collectOrigins = (
      items: readonly PreparedMethodContent[],
      path: string[] = [],
      active: ReadonlySet<string> = new Set(),
    ): void => {
      for (const item of items) {
        if (item.kind === 'section') collectOrigins(item.content, path, active);
        if (item.kind !== 'call') continue;
        const helper = requiredItem(helperById, item.helperId);
        if (active.has(helper.id))
          throw new Error(`Cyclic helper '${helper.id}'`);
        const callPath = [...path, item.binding];
        for (const input of item.inputs) {
          const quantity = inputRows(helper.content).find(
            (row) => row.selectionName === input.name,
          );
          if (!quantity)
            throw new Error(`Missing helper input '${input.name}'`);
          const bindings = origins.get(quantity.symbolId) ?? [];
          bindings.push({
            path: callPath.join(' / '),
            symbolId: input.symbolId,
          });
          origins.set(quantity.symbolId, bindings);
        }
        collectOrigins(
          helper.content,
          callPath,
          new Set([...active, helper.id]),
        );
      }
    };
    collectOrigins(content);
    const renderItems = (
      items: readonly PreparedMethodContent[],
    ): ReactElement[] =>
      items.map((item, index) => {
        if (item.kind === 'external') {
          return (
            <section
              key={`external-${item.binding}`}
              className="cso-method-external cso-external-call"
              data-method-external={item.binding}
            >
              <table>
                <thead>
                  <tr>
                    <th colSpan={2}>
                      <h4>{readableName(item.binding)}</h4>
                      <SymbolicValueNote />
                      <p>
                        External source: {item.adapter.moduleId},{' '}
                        {item.adapter.function}
                      </p>
                      <p>
                        CSO does not check the formulas inside this external
                        calculation.
                      </p>
                    </th>
                  </tr>
                </thead>
                <tbody className="cso-external-quantities">
                  <tr>
                    <th colSpan={2}>Inputs</th>
                  </tr>
                  {item.inputs.map((input) => (
                    <tr
                      key={input.name}
                      data-external-method-input={input.name}
                    >
                      <td colSpan={2} className="cso-external-quantity-cell">
                        {notation.row(input.symbolId, symbolIndex++, {
                          compactBinding: true,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tbody>
                  <tr>
                    <th colSpan={2}>Calculation procedure</th>
                  </tr>
                  {item.declaration.interface.description
                    .replace(/\r\n?/g, '\n')
                    .split(/\n\s*\n/u)
                    .map((paragraph, paragraphIndex) => (
                      <tr key={`paragraph-${paragraphIndex}`}>
                        <td colSpan={2}>{paragraph}</td>
                      </tr>
                    ))}
                </tbody>
                <tbody className="cso-external-quantities">
                  <tr>
                    <th colSpan={2}>Outputs</th>
                  </tr>
                  {item.outputs.map((output) => (
                    <tr
                      key={output.name}
                      data-external-method-output={output.name}
                    >
                      <td colSpan={2} className="cso-external-quantity-cell">
                        {notation.row(output.symbolId, symbolIndex++)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        }
        if (item.kind === 'boolean') {
          return (
            <p
              key={`boolean-${item.localId}-${index}`}
              className="cso-branch-note"
              data-boolean={item.localId}
              data-formula={item.predicateText}
            >
              {item.description.replace(/[.!?:]$/u, '')}:{' '}
              {item.predicateSymbolId
                ? notation.formula(item.predicateSymbolId, false)
                : item.predicateText}
            </p>
          );
        }
        if (item.kind === 'check' || item.kind === 'applicability') {
          return (
            <p
              key={`${item.kind}-${item.localId}-${index}`}
              className="cso-branch-note"
              data-check={item.kind === 'check' ? item.localId : undefined}
              data-applicability={
                item.kind === 'applicability' ? item.localId : undefined
              }
              data-formula={item.predicateText}
            >
              {item.explanation.replace(/[.!?:]$/u, '')}:{' '}
              {notation.formula(item.predicateSymbolId, false)}
            </p>
          );
        }
        if (item.kind === 'quantity') {
          return (
            <div
              key={`quantity-${item.selectionName}-${index}`}
              className="cso-method-quantity"
              data-quantity={item.selectionName}
              data-formula={item.formulaText || undefined}
            >
              {notation.row(item.symbolId, symbolIndex++, {
                bindingOrigin: origins
                  .get(item.symbolId)
                  ?.map((origin) => (
                    <div key={origin.path}>
                      {notation.origin(
                        origin.symbolId,
                        readableName(origin.path),
                      )}
                    </div>
                  )),
              })}
            </div>
          );
        }
        if (item.kind === 'text') {
          return (
            <p
              key={`text-${item.localId}`}
              className="cso-method-text"
              data-method-text={item.localId}
            >
              {item.content}
            </p>
          );
        }
        if (item.kind === 'figure') {
          const asset = assets.get(item.assetId);
          if (!asset) {
            throw new Error(`Missing method asset '${item.assetId}'`);
          }
          return (
            <figure
              key={`figure-${item.localId}`}
              className="cso-figure"
              data-method-figure={item.localId}
            >
              <img src={asset.dataUrl} alt={item.alt} />
              {item.caption ? <figcaption>{item.caption}</figcaption> : null}
            </figure>
          );
        }
        if (item.kind === 'section') {
          return (
            <section
              key={`section-${item.localId}`}
              className="cso-method-section"
              data-method-section={item.localId}
            >
              <h4>{item.title}</h4>
              <EngineeringMetadata entries={item.context ?? []} />
              {renderItems(item.content)}
            </section>
          );
        }
        const helper = helperById.get(item.helperId);
        let explanation: ReactElement | null = null;
        if (helper && !shown.has(helper.id)) {
          shown.add(helper.id);
          explanation = (
            <div className="cso-method-helper" data-helper={helper.function}>
              <Procedure
                title={readableName(helper.function)}
                heading="h4"
                functionIdentity={helper.functionIdentity}
              >
                {[
                  <EngineeringMetadata
                    key="context"
                    entries={helper.context ?? []}
                  />,
                  ...renderItems(helper.content),
                ]}
              </Procedure>
            </div>
          );
        }
        const calculations = item.inputs.filter(
          (input) => !notation.isConnection(input.symbolId),
        );
        return (
          <div
            key={`call-${item.binding}`}
            className={
              explanation || calculations.length ? 'cso-method-call' : undefined
            }
            data-call={item.binding}
          >
            {explanation}
            {calculations.length ? (
              <div className="cso-formula-terms">
                {calculations.map((input) => (
                  <span
                    key={input.name}
                    data-formula={input.formulaText}
                    className="cso-formula-term"
                  >
                    {notation.formula(input.symbolId)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        );
      });
    return renderItems(content);
  };
  const isLeadingInputItem = (item: PreparedDocumentItem): boolean => {
    if (item.kind !== 'symbol' && item.kind !== 'symbolRef') return false;
    const symbol = symbols.get(
      item.kind === 'symbol' ? item.symbol.id : item.id,
    );
    if (!symbol) return false;
    return (
      getValueNodeByKey(symbol.valueTree, symbol.valueTree.rootKey).kind ===
      'literal'
    );
  };
  const renderSectionItem = (item: PreparedDocumentItem): ReactElement => {
    switch (item.kind) {
          case 'externalCall': {
            const outputLabel = (name: string): string => {
              const output = item.call.outputs.find(
                (quantity) => quantity.name === name,
              );
              return output
                ? requiredItem(symbols, output.symbolId).description
                : name;
            };
            const quantityRow = (
              quantity: (typeof item.call.outputs)[number],
              role: string,
              index: number,
            ) => {
              const symbol = requiredItem(symbols, quantity.symbolId);
              const qualification = item.qualifications?.find(
                (note) => note.symbolId === quantity.symbolId,
              );
              return (
                <tr
                  key={`${role}-${quantity.name}`}
                  data-external-quantity={quantity.name}
                  data-external-role={role}
                  data-external-index={index}
                  data-symbol-id={quantity.symbolId}
                >
                  <td colSpan={2} className="cso-external-quantity-cell">
                    {qualification ? (
                      <p
                        className="cso-branch-note"
                        data-applicability="not-applicable"
                      >
                        Not applicable. {qualification.reasons.join(' ')}
                      </p>
                    ) : null}
                    <FormulaSheetSymbolRow
                      sheet={sheet}
                      item={symbol}
                      sheetItemIndex={symbolIndex++}
                      showFormula={false}
                      numericKind={quantity.numericKind}
                    />
                  </td>
                </tr>
              );
            };
            return (
              <section
                key={item.sourcePlacementId}
                data-source-placement={item.sourcePlacementId}
                data-external-call={item.call.id}
                className="cso-external-call"
              >
                <table>
                  <thead>
                    <tr>
                      <th colSpan={2}>
                        <h3>{readableName(item.title)}</h3>
                        <p>
                          External source: {item.call.adapter.moduleId},{' '}
                          {item.call.adapter.function}
                        </p>
                        <p>
                          CSO does not check the formulas inside this external
                          calculation.
                        </p>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="cso-external-quantities">
                    <tr>
                      <th colSpan={2}>Inputs</th>
                    </tr>
                    {item.call.inputs.map((quantity, index) =>
                      quantityRow(quantity, 'input', index),
                    )}
                  </tbody>
                  <tbody>
                    <tr>
                      <th colSpan={2}>Calculation procedure</th>
                    </tr>
                    {item.call.description
                      .replace(/\r\n?/g, '\n')
                      .split(/\n\s*\n/u)
                      .map((paragraph, index) => (
                        <tr key={`method-${index}`}>
                          <td colSpan={2}>{paragraph}</td>
                        </tr>
                      ))}
                  </tbody>
                  <tbody className="cso-external-quantities">
                    <tr>
                      <th colSpan={2}>Outputs</th>
                    </tr>
                    {item.call.outputs.map((quantity, index) =>
                      quantityRow(quantity, 'output', index),
                    )}
                    {item.call.warnings.map((warning, index) => (
                      <tr key={`warning-${index}`}>
                        <td colSpan={2}>{warning}</td>
                      </tr>
                    ))}
                    {document.verification?.externalReferenceCoverage ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="cso-external-reference-coverage"
                        >
                          <p>
                            Independent check coverage:{' '}
                            {
                              document.verification.externalReferenceCoverage
                                .status
                            }
                            .
                          </p>
                          <p>
                            Independently checked:{' '}
                            {document.verification.externalReferenceCoverage.checked
                              .filter(
                                (slot) => slot.externalCallId === item.call.id,
                              )
                              .map((slot) => outputLabel(slot.outputName))
                              .join(', ') || 'None'}
                            .
                          </p>
                          <p>
                            Without an independent check:{' '}
                            {document.verification.externalReferenceCoverage.uncovered
                              .filter(
                                (slot) => slot.externalCallId === item.call.id,
                              )
                              .map((slot) => outputLabel(slot.outputName))
                              .join(', ') || 'None'}
                            .
                          </p>
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                <EngineeringMetadata entries={item.context} />
              </section>
            );
          }
          case 'section': {
            const child = requiredItem(sections, item.id);
            return (
              <div
                key={item.sourcePlacementId}
                data-source-placement={item.sourcePlacementId}
              >
                <EngineeringMetadata entries={item.context} />
                {renderSection(child)}
              </div>
            );
          }
          case 'text': {
            return (
              <ReportText
                key={item.sourcePlacementId}
                placement={item.sourcePlacementId}
              >
                {item.text.content}
                <EngineeringMetadata entries={item.context} />
              </ReportText>
            );
          }
          case 'figure': {
            const asset = requiredItem(assets, item.figure.assetId);
            return (
              <figure
                key={item.sourcePlacementId}
                data-source-placement={item.sourcePlacementId}
                data-asset-sha256={asset.asset.sha256}
                className="cso-figure"
              >
                <img
                  src={asset.dataUrl}
                  alt={item.figure.alt}
                  style={
                    item.figure.width === undefined
                      ? undefined
                      : { width: item.figure.width }
                  }
                />
                {item.figure.caption && (
                  <figcaption>{item.figure.caption}</figcaption>
                )}
                <EngineeringMetadata entries={item.context} />
              </figure>
            );
          }
          case 'method': {
            return (
              <section
                key={item.sourcePlacementId}
                data-source-placement={item.sourcePlacementId}
                data-method-id={item.id}
                id={procedureAnchor(requiredItem(procedures, item.id))}
                className="cso-method"
              >
                <Procedure
                  title={`Procedure ${requiredItem(procedures, item.id)}: ${item.title}`}
                  heading="h3"
                  functionIdentity={item.functionIdentity}
                >
                  {[
                    <EngineeringMetadata
                      key="context"
                      entries={item.context}
                    />,
                    ...renderMethodContent(
                      item.content,
                      item.helpers,
                      notationSheet(item.id, item.symbols),
                      new Set(),
                    ),
                  ]}
                </Procedure>
              </section>
            );
          }
          case 'table': {
            const caseHeading = (caseItem: (typeof item.cases)[number]) => {
              const qualifier = tableCaseQualifier(
                caseItem.invocationId,
                capturedSymbols,
              );
              return (
                <>
                  {caseItem.heading}
                  {qualifier ? (
                    <span
                      className="cso-comparison-case-qualifier"
                      data-case-qualifier={qualifier}
                    >
                      Subscript: <GlyphMathBlock glyph={qualifier} />
                    </span>
                  ) : null}
                </>
              );
            };
            const outcomeRows = item.outcomeRows ?? [];
            const rowIndices = new Map<string, number>();
            for (const group of item.groups)
              for (const row of group.rows)
                rowIndices.set(`${group.role}:${row.quantity}`, symbolIndex++);
            for (const row of outcomeRows)
              rowIndices.set(row.id, symbolIndex++);
            const quantityHeading = (
              quantity: (typeof item.groups)[number]['rows'][number],
            ) => (
              <span className="cso-comparison-quantity">
                <span className="cso-comparison-description">
                  <FormulaSheetItemIndex
                    index={requiredItem(
                      rowIndices,
                      `${quantity.role}:${quantity.quantity}`,
                    )}
                  />{' '}
                  {quantity.description}
                </span>
                <span className="cso-comparison-notation">
                  <GlyphMathBlock glyph={quantity.glyph} />
                  {quantity.unit ? (
                    <span className="cso-comparison-unit">
                      <UnitMathBlock unit={quantity.unit} />
                    </span>
                  ) : null}
                </span>
              </span>
            );
            const shownCell = (
              cell: (typeof item.groups)[number]['rows'][number]['cells'][number],
            ) =>
              cell.applicability ? (
                <span>
                  <NumericalValue
                    value={cell.value}
                    numericKind={cell.numericKind}
                  />
                  <span
                    className="cso-result-status"
                    title={cell.applicability.reasons.join(' ')}
                  >
                    Not applicable
                  </span>
                </span>
              ) : (
                <NumericalValue
                  value={cell.value}
                  numericKind={cell.numericKind}
                />
              );
            const notation = item.symbols
              ? notationSheet(item.id, item.symbols)
              : undefined;
            const outcomeHeading = (row: PreparedOutcomeRow) => {
              const predicate =
                row.predicateSymbolId ??
                (row.kind === 'branch'
                  ? row.cells.flatMap((cell) => cell.results)[0]
                      ?.conditionSymbolId
                  : undefined);
              return (
                <span className="cso-comparison-description">
                  <FormulaSheetItemIndex
                    index={requiredItem(rowIndices, row.id)}
                  />{' '}
                  {row.kind === 'branch'
                    ? `Rule used for ${row.label.toLowerCase()}`
                    : row.label}
                  {predicate ? (
                    <span className="cso-result-status">
                      {notation?.formula(predicate, false)}
                    </span>
                  ) : null}
                </span>
              );
            };
            const outcomeCell = (
              row: PreparedOutcomeRow,
              heading: string,
            ): ReactNode => {
              if (row.kind === 'branch') {
                const results =
                  row.cells.find((cell) => cell.heading === heading)?.results ??
                  [];
                return results.length
                  ? results.map((result) => (
                      <div
                        key={`${result.invocationId}:${result.nodeKey}`}
                        data-branch-note={heading}
                        data-case={heading}
                        data-symbol-id={result.symbolId}
                        data-node-key={result.nodeKey}
                        data-formula={result.value}
                      >
                        {result.callPath ? (
                          <span className="cso-result-status">
                            {readableName(result.callPath)}
                          </span>
                        ) : null}
                        {notation?.formula(result.branchSymbolId, false)}
                        <span className="cso-result-status">
                          {result.conditionHolds
                            ? 'Condition holds'
                            : 'Otherwise'}
                        </span>
                      </div>
                    ))
                  : 'Not evaluated';
              }
              const results =
                row.cells.find((cell) => cell.heading === heading)?.results ??
                [];
              return results.length
                ? results.map((result) => {
                    const qualified = Boolean(result.reasons?.length);
                    const label =
                      row.kind === 'boolean'
                        ? result.value
                          ? 'True'
                          : 'False'
                        : qualified
                          ? 'Not applicable'
                          : row.kind === 'check'
                            ? result.value
                              ? 'Pass'
                              : 'Fail'
                            : result.value
                              ? 'Applicable'
                              : 'Not applicable';
                    return (
                      <div
                        key={result.invocationId}
                        data-case={heading}
                        data-invocation-id={result.invocationId}
                        data-boolean={
                          row.kind === 'boolean' ? row.id : undefined
                        }
                        data-value={result.value}
                        data-check={
                          row.kind === 'check'
                            ? (row.localId ?? row.id)
                            : undefined
                        }
                        data-check-result={
                          row.kind === 'check'
                            ? qualified
                              ? 'not-applicable'
                              : result.value
                                ? 'pass'
                                : 'fail'
                            : undefined
                        }
                        data-applicability={
                          row.kind === 'applicability'
                            ? (row.localId ?? row.id)
                            : undefined
                        }
                        data-applicability-result={
                          row.kind === 'applicability'
                            ? qualified || !result.value
                              ? 'not-applicable'
                              : 'applicable'
                            : undefined
                        }
                      >
                        {result.callPath ? (
                          <span className="cso-result-status">
                            {readableName(result.callPath)}
                          </span>
                        ) : null}
                        <strong>{label}</strong>
                        {(() => {
                          const notes = result.reasonSources?.length
                            ? result.reasonSources
                                .filter((source) => source.id !== row.id)
                                .map((source) => {
                                  const limit = outcomeRows.find(
                                    (candidate) =>
                                      candidate.kind === 'applicability' &&
                                      candidate.id === source.id,
                                  );
                                  return limit
                                    ? `See limit ${requiredItem(rowIndices, limit.id)}.`
                                    : source.label;
                                })
                            : (result.reasons ?? [])
                                .filter((reason) => reason !== row.label)
                                .map((reason) => {
                                  const matches = outcomeRows.filter(
                                    (
                                      candidate,
                                    ): candidate is Extract<
                                      PreparedOutcomeRow,
                                      { kind: 'applicability' }
                                    > =>
                                      candidate.kind === 'applicability' &&
                                      candidate.label === reason,
                                  );
                                  const limit =
                                    matches.find((candidate) =>
                                      candidate.cells
                                        .find(
                                          (cell) => cell.heading === heading,
                                        )
                                        ?.results.some(
                                          (entry) =>
                                            !entry.value ||
                                            Boolean(entry.reasons?.length),
                                        ),
                                    ) ?? matches[0];
                                  return limit
                                    ? `See limit ${requiredItem(rowIndices, limit.id)}.`
                                    : reason;
                                });
                          const unique = [...new Set(notes)];
                          return unique.length ? (
                            <span className="cso-result-status">
                              {unique.join(' ')}
                            </span>
                          ) : null;
                        })()}
                      </div>
                    );
                  })
                : 'Not evaluated';
            };
            const quantityColumn = new Map<string, number>();
            for (const group of item.groups) {
              for (const row of group.rows) {
                quantityColumn.set(
                  `${group.role}:${row.quantity}`,
                  quantityColumn.size,
                );
              }
            }
            const groupColumns = (group: (typeof item.groups)[number]) =>
              group.rows
                .map((row) =>
                  quantityColumn.get(`${group.role}:${row.quantity}`),
                )
                .join(',');
            return (
              <div
                key={item.sourcePlacementId}
                data-source-placement={item.sourcePlacementId}
                data-comparison-id={item.id}
                data-cases-axis={item.casesAxis}
                data-column-cap={item.columnCap}
                className="cso-comparison"
              >
                <h3>{item.title}</h3>
                <p
                  className="cso-function-identity"
                  data-method-reference={item.methodId}
                  data-function-identity={`${item.functionIdentity.moduleId}::${item.functionIdentity.function}`}
                >
                  <a
                    href={`#${procedureAnchor(requiredItem(procedures, item.methodId))}`}
                  >
                    Uses procedure {requiredItem(procedures, item.methodId)}
                  </a>
                  {': '}
                  <code>
                    {item.functionIdentity.moduleId}::
                    {item.functionIdentity.function}
                  </code>
                </p>
                {!item.outcomeRows &&
                  item.engineeringChecks?.map((check) =>
                    check.results.map((result) => (
                      <p
                        key={`${check.id}-${result.invocationId}`}
                        className="cso-branch-note"
                        data-check={check.id}
                        data-check-result={
                          result.reasons
                            ? 'not-applicable'
                            : result.value
                              ? 'pass'
                              : 'fail'
                        }
                        data-case={result.heading}
                        data-formula={check.predicateText}
                      >
                        {result.heading}
                        {result.callPath ? ` / ${result.callPath}` : ''}:{' '}
                        {result.reasons
                          ? `Not applicable. ${result.reasons.join(' ')}`
                          : `${result.value ? 'Pass' : 'Fail'}. ${check.explanation}`}
                      </p>
                    )),
                  )}
                {!item.outcomeRows &&
                  item.applicabilityNotes?.map((condition) =>
                    condition.results.map((result) => (
                      <p
                        key={`${condition.id}-${result.invocationId}`}
                        className="cso-branch-note"
                        data-applicability={condition.id}
                        data-applicability-result={
                          result.value ? 'applicable' : 'not-applicable'
                        }
                        data-case={result.heading}
                        data-formula={condition.predicateText}
                      >
                        {result.heading}
                        {result.callPath ? ` / ${result.callPath}` : ''}:{' '}
                        {result.reasons
                          ? `Not applicable. ${result.reasons.join(' ')}`
                          : condition.explanation}
                      </p>
                    )),
                  )}
                {!item.outcomeRows &&
                  item.branchNotes?.map((note) => (
                    <p
                      key={`${note.invocationId}-${note.symbolId}-${note.nodeKey}`}
                      className="cso-branch-note"
                      data-branch-note={note.heading}
                      data-case={note.heading}
                      data-symbol-id={note.symbolId}
                      data-node-key={note.nodeKey}
                      data-formula={note.label}
                    >
                      {note.heading}
                      {note.callPath ? ` / ${note.callPath}` : ''}:{' '}
                      {notation?.description(note.branchSymbolId)}{' '}
                      {notation?.formula(note.branchSymbolId)}, because{' '}
                      {notation?.formula(note.conditionSymbolId, false)}{' '}
                      {note.conditionHolds ? 'holds' : 'does not hold'}.
                    </p>
                  ))}
                {item.emptyState ? (
                  <p className="cso-comparison-empty">{item.emptyState}</p>
                ) : null}
                {item.casesAxis === 'rows' ? (
                  <div
                    className="cso-comparison-scroll"
                    data-comparison-scroll=""
                  >
                    <table data-comparison-table="screen">
                      <thead>
                        <tr>
                          <th scope="col" data-comparison-label="">
                            Case
                          </th>
                          {item.groups.map((group) => (
                            <th
                              key={group.role}
                              scope="colgroup"
                              colSpan={group.rows.length}
                              data-comparison-columns={groupColumns(group)}
                            >
                              {group.label}
                            </th>
                          ))}
                          {outcomeRows.length ? (
                            <th
                              scope="colgroup"
                              colSpan={outcomeRows.length}
                              data-comparison-columns={outcomeRows
                                .map((_, index) => quantityColumn.size + index)
                                .join(',')}
                            >
                              Checks and conditions
                            </th>
                          ) : null}
                        </tr>
                        <tr>
                          <th scope="col" data-comparison-label="">
                            Quantity
                          </th>
                          {item.groups.flatMap((group) =>
                            group.rows.map((row) => (
                              <th
                                key={`${group.role}-${row.quantity}`}
                                scope="col"
                                data-quantity={row.quantity}
                                data-comparison-column={quantityColumn.get(
                                  `${group.role}:${row.quantity}`,
                                )}
                              >
                                {quantityHeading(row)}
                              </th>
                            )),
                          )}
                          {outcomeRows.map((row, index) => (
                            <th
                              key={row.id}
                              scope="col"
                              data-outcome-kind={row.kind}
                              data-comparison-column={
                                quantityColumn.size + index
                              }
                            >
                              {outcomeHeading(row)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {item.cases.map((caseItem) => (
                          <tr key={caseItem.invocationId}>
                            <th
                              scope="row"
                              data-comparison-label=""
                              data-case-heading={caseItem.heading}
                            >
                              {caseHeading(caseItem)}
                            </th>
                            {item.groups.flatMap((group) =>
                              group.rows.map((row) => {
                                const cell = row.cells.find(
                                  (candidate) =>
                                    candidate.invocationId ===
                                    caseItem.invocationId,
                                );
                                if (!cell) {
                                  throw new Error(
                                    `Missing ${row.quantity} for ${caseItem.heading}`,
                                  );
                                }
                                return (
                                  <td
                                    key={`${caseItem.invocationId}-${row.quantity}`}
                                    data-quantity={row.quantity}
                                    data-case={caseItem.heading}
                                    data-symbol-id={cell.symbolId}
                                    data-value={cell.value}
                                    data-comparison-column={quantityColumn.get(
                                      `${group.role}:${row.quantity}`,
                                    )}
                                    data-applicability={
                                      cell.applicability
                                        ? 'not-applicable'
                                        : undefined
                                    }
                                  >
                                    {shownCell(cell)}
                                  </td>
                                );
                              }),
                            )}
                            {outcomeRows.map((row, index) => (
                              <td
                                key={row.id}
                                data-outcome-kind={row.kind}
                                data-comparison-column={
                                  quantityColumn.size + index
                                }
                              >
                                {outcomeCell(row, caseItem.heading)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div
                    className="cso-comparison-scroll"
                    data-comparison-scroll=""
                  >
                    <table data-comparison-table="screen">
                      <thead>
                        <tr>
                          <th scope="col" data-comparison-label="">
                            Quantity
                          </th>
                          {item.cases.map((caseItem, index) => (
                            <th
                              key={caseItem.invocationId}
                              scope="col"
                              data-case-heading={caseItem.heading}
                              data-comparison-column={index}
                            >
                              {caseHeading(caseItem)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {item.groups.map((group) => (
                          <Fragment key={group.role}>
                            <tr>
                              <th
                                scope="colgroup"
                                colSpan={item.cases.length + 1}
                                data-comparison-banner=""
                              >
                                {group.label}
                              </th>
                            </tr>
                            {group.rows.map((row) => (
                              <tr key={`${group.role}-${row.quantity}`}>
                                <th
                                  scope="row"
                                  data-quantity={row.quantity}
                                  data-comparison-label=""
                                >
                                  {quantityHeading(row)}
                                </th>
                                {row.cells.map((cell, index) => (
                                  <td
                                    key={cell.invocationId}
                                    data-quantity={row.quantity}
                                    data-case={cell.heading}
                                    data-symbol-id={cell.symbolId}
                                    data-value={cell.value}
                                    data-comparison-column={index}
                                    data-applicability={
                                      cell.applicability
                                        ? 'not-applicable'
                                        : undefined
                                    }
                                  >
                                    {shownCell(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                        {outcomeRows.length ? (
                          <tr>
                            <th
                              scope="colgroup"
                              colSpan={item.cases.length + 1}
                              data-comparison-banner=""
                            >
                              Checks and conditions
                            </th>
                          </tr>
                        ) : null}
                        {outcomeRows.map((row) => (
                          <tr key={row.id}>
                            <th
                              scope="row"
                              data-comparison-label=""
                              data-outcome-kind={row.kind}
                            >
                              {outcomeHeading(row)}
                            </th>
                            {item.cases.map((caseItem, index) => (
                              <td
                                key={caseItem.invocationId}
                                data-outcome-kind={row.kind}
                                data-comparison-column={index}
                              >
                                {outcomeCell(row, caseItem.heading)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <EngineeringMetadata entries={item.context} />
              </div>
            );
          }
          case 'symbol':
          case 'symbolRef': {
            const symbolId = item.kind === 'symbol' ? item.symbol.id : item.id;
            const symbol = requiredItem(symbols, symbolId);
            const index = symbolIndex++;
            return (
              <ReportQuantity
                key={item.sourcePlacementId}
                placement={item.sourcePlacementId}
                sheet={sheet}
                item={symbol}
                sheetItemIndex={index}
              >
                <EngineeringMetadata entries={item.context} />
                {'applicability' in item && item.applicability ? (
                  <p
                    className="cso-branch-note"
                    data-applicability="not-applicable"
                    data-symbol-id={symbolId}
                  >
                    Not applicable. {item.applicability.reasons.join(' ')}
                  </p>
                ) : null}
                {item.operands.map(({ symbolId: id, context }) => (
                  <EngineeringMetadata
                    key={id}
                    entries={context}
                    subject={
                      <>
                        Operand{' '}
                        <GlyphMathBlock
                          glyph={requiredItem(symbols, id).glyph}
                        />
                      </>
                    }
                  />
                ))}
              </ReportQuantity>
            );
          }
      default: {
        const exhaustive: never = item;
        return exhaustive;
      }
    }
  };
  const renderSection = (section: PreparedDocumentSection): ReactElement => {
    const inheritedBounds = section.inheritedBounds ?? [];
    let inheritedInsertIndex = 0;
    if (inheritedBounds.length > 0) {
      while (
        inheritedInsertIndex < section.items.length &&
        isLeadingInputItem(section.items[inheritedInsertIndex])
      ) {
        inheritedInsertIndex += 1;
      }
    }
    let inheritedEmitted = inheritedBounds.length === 0;
    const renderedItems: ReactElement[] = [];
    for (let index = 0; index < section.items.length; ) {
      const item = section.items[index];
      const parsed = isPreconditionItem(item);
      if (parsed && item.kind === 'text') {
        const run: {
          readonly item: PreparedTextItem;
          readonly parsed: ParsedPrecondition;
        }[] = [{ item, parsed }];
        let next = index + 1;
        while (next < section.items.length) {
          const candidate = section.items[next];
          const candidateParsed = isPreconditionItem(candidate);
          if (!candidateParsed || candidate.kind !== 'text') break;
          run.push({ item: candidate, parsed: candidateParsed });
          next += 1;
        }
        const attachInherited =
          !inheritedEmitted && index === inheritedInsertIndex;
        if (attachInherited) inheritedEmitted = true;
        renderedItems.push(
          renderConstraintsStrip(
            `constraints-${item.sourcePlacementId}`,
            attachInherited ? inheritedBounds : [],
            run,
          ),
        );
        index = next;
        continue;
      }
      if (!inheritedEmitted && index === inheritedInsertIndex) {
        inheritedEmitted = true;
        renderedItems.push(
          renderConstraintsStrip(
            `constraints-${section.id}-inherited`,
            inheritedBounds,
            [],
          ),
        );
      }
      renderedItems.push(renderSectionItem(item));
      index += 1;
    }
    if (!inheritedEmitted) {
      renderedItems.push(
        renderConstraintsStrip(
          `constraints-${section.id}-inherited`,
          inheritedBounds,
          [],
        ),
      );
    }
    return (
      <ReportSection
        key={section.id}
        id={section.id}
        title={section.title}
        placement={section.sourcePlacementId}
      >
        <EngineeringMetadata entries={section.context} />
        {section.engineeringChecks?.map((check) => (
          <p
            key={check.id}
            className="cso-branch-note"
            data-check={check.id}
            data-check-result={
              check.reasons ? 'not-applicable' : check.value ? 'pass' : 'fail'
            }
            data-formula={check.predicateText}
          >
            {check.reasons
              ? `Not applicable. ${check.reasons.join(' ')}`
              : `${check.value ? 'Pass' : 'Fail'}. ${check.explanation} ${check.predicateText}`}
          </p>
        ))}
        {renderedItems}
      </ReportSection>
    );
  };
  return (
    <ReportSheet
      title={document.title}
      prepared
      headerNote={
        showSourceDetails && document.source.kind === 'legacy' ? (
          <p>Preview only. Numerical agreement has not been verified.</p>
        ) : null
      }
    >
      <EngineeringMetadata entries={document.context} />
      {document.rootSectionIds.map((id) => {
        const section = sections.get(id);
        if (!section) {
          throw new Error(`Missing prepared root '${id}'`);
        }
        return renderSection(section);
      })}
      <footer className="cso-evidence-note">
        {!document.verification && document.source.kind === 'execution' ? (
          <p>Numerical verification is reported separately.</p>
        ) : null}
        {showSourceDetails && document.source.kind === 'execution' ? (
          <p>
            Source calculation: {readableName(document.source.function)}.
            {Object.keys(document.source.resolvedInputs).length ? (
              <>
                {' '}
                Supplied values:{' '}
                {Object.entries(document.source.resolvedInputs)
                  .map(([key, value]) => {
                    const unit = rootInputUnits.get(key);
                    const formattedValue = Object.is(value, -0) ? '-0' : value;
                    return `${readableName(key)} = ${formattedValue}${unit ? ` ${unit}` : ''}`;
                  })
                  .join(', ')}
                .
              </>
            ) : null}
          </p>
        ) : null}
        {document.verification?.externalCoverage ? (
          <p>
            External-result consistency:{' '}
            {document.verification.checks.externalResultConsistency?.status}.
            Formula checks:{' '}
            {document.verification.checks.formulaConsistency.counts?.checked ??
              0}
            . Captured external calls:{' '}
            {document.verification.externalCoverage.calls}. External results:{' '}
            {document.verification.externalCoverage.results}.
          </p>
        ) : null}
      </footer>
    </ReportSheet>
  );
};
