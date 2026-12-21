import {
  type CalculationSourceSymbol,
  createSheetFromPreparedDocument,
  createSheetFromSourceSymbols,
  getValueNodeByKey,
  parseNotation,
  type PreparedDocument,
  PreparedDocumentSchema,
  type PreparedDocumentItem,
  type PreparedDocumentSection,
  type PreparedFunctionIdentity,
  type PreparedInheritedBound,
  type PreparedMethodContent,
  type PreparedMethodHelper,
  type PreparedOutcomeRow,
  type ResolvedAsset,
  type SheetDocument,
  type SheetSymbol,
  tableCaseQualifier,
} from '@cs-object/core';
import {
  Fragment,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useMemo,
} from 'react';
import { NotationMathmlView } from './ascii-math/NotationMathmlView.tsx';
import { EngineeringMetadata } from './EngineeringMetadata.tsx';
import { FormulaSheetItemIndex } from './formula-sheet/FormulaSheetItemIndex.tsx';
import {
  bindingOrigin,
  FormulaSheetSymbolRow,
  type FormulaSheetSymbolRowProps,
  isTrivialAlias,
} from './formula-sheet/FormulaSheetSymbolRow.tsx';
import { NumericalValue } from './formula-sheet/NumericalValue.tsx';
import {
  ReportFigure,
  ReportQuantity,
  ReportQuantityHeader,
  ReportSection,
  ReportSheet,
  ReportText,
} from './formula-sheet/ReportSheet.tsx';
import {
  renderScientificMathml,
  SymbolDomainView,
} from './formula-sheet/SymbolDomainView.tsx';
import { GlyphMathBlock } from './mathml/GlyphMathBlock.tsx';
import { InlineFormulaMath } from './mathml/InlineFormulaMath.tsx';
import { UnitMathBlock } from './mathml/UnitMathBlock.tsx';

export interface PreparedFormulaSheetProps {
  readonly document: PreparedDocument;
  readonly showSourceDetails?: boolean;
}

const requiredItem = <T,>(items: ReadonlyMap<string, T>, id: string): T => {
  const item = items.get(id);
  if (item === undefined) {
    throw new Error(`Missing prepared item '${id}'`);
  }
  return item;
};

const createNotationRenderer = (
  sheet: SheetDocument,
  symbols: readonly CalculationSourceSymbol[],
) => {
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
type Notation = ReturnType<typeof createNotationRenderer>;

const readableName = (name: string): string =>
  name
    .replaceAll('_', ' ')
    .replace(
      /\b(en|bs|as|nzs|iso|din|astm|aisc|ec)(\d+)\b/giu,
      (_, prefix: string, digits: string) =>
        `${prefix.toUpperCase()} ${digits}`,
    )
    .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());

const PRECONDITION_PREFIX = 'Input requirement:';
const PRECONDITION_CONDITION_MARKER = 'Condition:';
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
  ['-', '\u2212'],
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
type PreparedFigureItem = Extract<PreparedDocumentItem, { kind: 'figure' }>;
type QuantityItem = Extract<
  PreparedDocumentItem,
  { kind: 'symbol' | 'symbolRef' }
>;
type SectionBlock =
  | {
      readonly kind: 'constraints';
      readonly key: string;
      readonly inherited: readonly PreparedInheritedBound[];
      readonly preconditions: readonly {
        readonly item: PreparedTextItem;
        readonly parsed: ParsedPrecondition;
      }[];
    }
  | {
      readonly kind: 'quantities';
      readonly run: readonly QuantityItem[];
      readonly showHeader: boolean;
    }
  | {
      readonly kind: 'item';
      readonly item: PreparedDocumentItem;
    };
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

const parsePreconditionText = (
  content: string,
): ParsedPrecondition | undefined => {
  if (!content.startsWith(PRECONDITION_PREFIX)) return undefined;
  const markerIndex = content.indexOf(
    PRECONDITION_CONDITION_MARKER,
    PRECONDITION_PREFIX.length,
  );
  if (markerIndex < 0) return undefined;
  const message = content
    .slice(PRECONDITION_PREFIX.length, markerIndex)
    .trim();
  const condition = content
    .slice(markerIndex + PRECONDITION_CONDITION_MARKER.length)
    .trim();
  return condition ? { message, condition } : undefined;
};

const isPreconditionItem = (
  item: PreparedDocumentItem,
): ParsedPrecondition | undefined => {
  if (item.kind !== 'text' || !isPreconditionId(item.id)) return undefined;
  return parsePreconditionText(item.text.content);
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

type SubHeadingTag = 'h3' | 'h4' | 'h5' | 'h6';
const subHeadingTag = (level: number): SubHeadingTag =>
  `h${Math.min(6, Math.max(3, level))}` as SubHeadingTag;

const StatusBadge = ({
  tone,
  label,
}: {
  readonly tone: 'pass' | 'fail' | 'na';
  readonly label: string;
}): ReactElement => (
  <span className={`cso-status-badge cso-status-badge--${tone}`}>
    <span aria-hidden="true">
      {tone === 'pass' ? '\u2713' : tone === 'fail' ? '\u2715' : '\u2014'}
    </span>{' '}
    {label}
  </span>
);

const Procedure = ({
  title,
  badge,
  children,
  heading: Heading,
  functionIdentity,
}: {
  title: string;
  badge?: string;
  functionIdentity: PreparedFunctionIdentity;
  children: readonly ReactNode[];
  heading: SubHeadingTag;
}): ReactElement => (
  <table className="cso-procedure-table">
    <thead>
      <tr>
        <th>
          <div className="cso-procedure-head">
            <Heading>{title}</Heading>
            {badge ? (
              <span className="cso-procedure-badge">{badge}</span>
            ) : null}
          </div>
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

interface StepPlacement {
  readonly index: number;
  readonly isFirstOccurrence: boolean;
}

interface ExternalCallStepPlan {
  readonly inputs: readonly StepPlacement[];
  readonly outputs: readonly StepPlacement[];
}

interface MethodRenderPlan {
  readonly notation: Notation;
  readonly helperById: ReadonlyMap<string, PreparedMethodHelper>;
  readonly origins: ReadonlyMap<
    string,
    readonly { readonly path: string; readonly symbolId: string }[]
  >;
  readonly expandedCalls: ReadonlySet<string>;
  readonly stepIndices: ReadonlyMap<string, number>;
}

interface TocEntry {
  readonly id: string;
  readonly anchorId: string;
  readonly number?: string;
  readonly title: string;
  readonly depth: number;
}

type FooterTarget =
  | {
      readonly kind: 'constraints';
      readonly sectionId: string;
      readonly blockKey: string;
    }
  | { readonly kind: 'item'; readonly sourcePlacementId: string }
  | { readonly kind: 'standalone' }
  | { readonly kind: 'none' };

interface PreparedDocumentRenderPlan {
  readonly sheet: SheetDocument;
  readonly procedures: ReadonlyMap<string, string>;
  readonly sections: ReadonlyMap<string, PreparedDocumentSection>;
  readonly assets: ReadonlyMap<string, ResolvedAsset>;
  readonly symbols: ReadonlyMap<string, SheetSymbol>;
  readonly capturedSymbols: readonly CalculationSourceSymbol[];
  readonly outputSet: ReadonlySet<string>;
  readonly outputSymbols: readonly SheetSymbol[];
  readonly keyResultSymbols: readonly SheetSymbol[];
  readonly inputSet: ReadonlySet<string>;
  readonly sectionAnchors: ReadonlyMap<string, string>;
  readonly sectionNumbers: ReadonlyMap<string, string>;
  readonly tocEntries: readonly TocEntry[];
  readonly firstRootSectionId: string | undefined;
  readonly heroFigure: PreparedFigureItem | undefined;
  readonly sectionBlocks: ReadonlyMap<string, readonly SectionBlock[]>;
  readonly symbolStepIndex: ReadonlyMap<string, number>;
  readonly placementSteps: ReadonlyMap<string, StepPlacement>;
  readonly externalCallSteps: ReadonlyMap<string, ExternalCallStepPlan>;
  readonly tableRowIndices: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly tableNotations: ReadonlyMap<string, Notation>;
  readonly methodPlans: ReadonlyMap<string, MethodRenderPlan>;
  readonly footerTarget: FooterTarget;
}

const methodInputRows = (
  items: readonly PreparedMethodContent[],
): Extract<PreparedMethodContent, { kind: 'quantity' }>[] =>
  items.flatMap((item) =>
    item.kind === 'quantity' && item.role === 'input'
      ? [item]
      : item.kind === 'section'
        ? methodInputRows(item.content)
        : [],
  );

/**
 * Pure pre-pass computing sheet notation, section blocks, step numbering,
 * helper expansion, and footer attachment before JSX rendering.
 */
const planPreparedDocumentRender = (
  document: PreparedDocument,
): PreparedDocumentRenderPlan => {
  const procedures = new Map(
    document.sections
      .flatMap((section) =>
        section.items.flatMap((item) => (item.kind === 'method' ? [item] : [])),
      )
      .map((method, index) => [method.id, `P${index + 1}`]),
  );
  const sheet = createSheetFromPreparedDocument(document);
  const sections = new Map(
    document.sections.map((section) => [section.id, section]),
  );
  const assets = new Map(
    document.assets.map((asset) => [asset.asset.id, asset]),
  );
  const symbols = new Map(sheet.symbols.map((symbol) => [symbol.id, symbol]));
  const capturedSymbols = [
    ...document.detachedSymbols,
    ...document.sections.flatMap((section) =>
      section.items.flatMap((item) =>
        item.kind === 'symbol' ? [item.symbol] : [],
      ),
    ),
  ];
  const outputSet = new Set(document.outputSymbolIds ?? []);
  const outputSymbols = (document.outputSymbolIds ?? [])
    .map((id) => symbols.get(id))
    .filter(
      (symbol): symbol is SheetSymbol =>
        symbol !== undefined && symbol.valueTree.result.kind === 'number',
    );
  const declaredKeyOutputs =
    document.keyOutputSymbolIds && document.keyOutputSymbolIds.length > 0
      ? document.keyOutputSymbolIds
          .map((id) => symbols.get(id))
          .filter(
            (symbol): symbol is SheetSymbol =>
              symbol !== undefined && symbol.valueTree.result.kind === 'number',
          )
      : [];
  const keyResultSymbols =
    declaredKeyOutputs.length > 0
      ? declaredKeyOutputs
      : outputSymbols.length <= 12
        ? outputSymbols
        : outputSymbols.slice(-6);
  const inputSet = new Set<string>();
  if (document.source.kind === 'execution') {
    const rootInputNames = new Set(Object.keys(document.source.resolvedInputs));
    for (const section of document.sections) {
      for (const item of section.items) {
        if (
          item.kind !== 'symbol' ||
          item.invocationId !== 'root' ||
          item.localId === undefined ||
          !rootInputNames.has(item.localId)
        ) {
          continue;
        }
        const rootNode = item.symbol.valueTree.nodes.find(
          (node) => node.key === item.symbol.valueTree.rootKey,
        );
        if (rootNode?.mode === 'LITERAL') {
          inputSet.add(item.symbol.id);
        }
      }
    }
  }
  const sectionAnchors = new Map<string, string>();
  const sectionNumbers = new Map<string, string>();
  const numberRootSections = document.rootSectionIds.length > 1;
  const tocEntries: TocEntry[] = [];
  const collectSections = (
    sectionId: string,
    depth: number,
    prefix: readonly number[],
    visited: Set<string>,
  ): void => {
    if (visited.has(sectionId)) return;
    const section = sections.get(sectionId);
    if (!section) return;
    visited.add(sectionId);
    const anchorId = `cso-section-${sectionAnchors.size + 1}`;
    sectionAnchors.set(sectionId, anchorId);
    const hasTitle = section.title.trim().length > 0;
    const sectionNumber =
      hasTitle && prefix.length > 0 ? prefix.join('.') : undefined;
    if (sectionNumber !== undefined) {
      sectionNumbers.set(sectionId, sectionNumber);
    }
    if (depth <= 1 && hasTitle) {
      tocEntries.push({
        id: sectionId,
        anchorId,
        number: sectionNumber,
        title: section.title,
        depth,
      });
    }
    let childIndex = 0;
    for (const item of section.items) {
      if (item.kind !== 'section') continue;
      const child = sections.get(item.id);
      if (!child || visited.has(item.id)) continue;
      const childHasTitle = child.title.trim().length > 0;
      const nextPrefix = childHasTitle ? [...prefix, ++childIndex] : prefix;
      collectSections(item.id, depth + 1, nextPrefix, visited);
    }
  };
  const visitedSections = new Set<string>();
  let rootIndex = 0;
  for (const id of document.rootSectionIds) {
    const root = sections.get(id);
    const rootHasTitle = Boolean(root && root.title.trim().length > 0);
    const initialPrefix =
      numberRootSections && rootHasTitle ? [++rootIndex] : [];
    collectSections(id, 0, initialPrefix, visitedSections);
  }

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
  const findLeadingFigure = (
    section: PreparedDocumentSection,
  ): PreparedFigureItem | undefined => {
    for (const item of section.items) {
      if (item.kind === 'figure') return item;
      if (item.kind === 'text') continue;
      if (item.kind === 'symbol' || item.kind === 'symbolRef') {
        const id = item.kind === 'symbol' ? item.symbol.id : item.id;
        if (inputSet.has(id)) continue;
        const symbol = symbols.get(id);
        if (
          symbol &&
          item.invocationId === section.invocationId &&
          getValueNodeByKey(symbol.valueTree, symbol.valueTree.rootKey).kind ===
            'literal'
        ) {
          continue;
        }
        return undefined;
      }
      return undefined;
    }
    return undefined;
  };
  const firstRootSectionId = document.rootSectionIds[0];
  const firstRootSection = firstRootSectionId
    ? sections.get(firstRootSectionId)
    : undefined;
  let heroFigure = firstRootSection
    ? findLeadingFigure(firstRootSection)
    : undefined;
  if (!heroFigure && firstRootSection) {
    const firstChildItem = firstRootSection.items.find(
      (item) => item.kind === 'section',
    );
    const firstChildSection = firstChildItem
      ? sections.get(firstChildItem.id)
      : undefined;
    if (
      firstChildSection &&
      (firstRootSection.invocationId === undefined ||
        firstChildSection.invocationId !== firstRootSection.invocationId)
    ) {
      heroFigure = findLeadingFigure(firstChildSection);
    }
  }
  const hoistedFigurePlacement = heroFigure?.sourcePlacementId;

  const buildSectionBlocks = (
    section: PreparedDocumentSection,
  ): SectionBlock[] => {
    const items =
      hoistedFigurePlacement !== undefined
        ? section.items.filter(
            (item) =>
              !(
                item.kind === 'figure' &&
                item.sourcePlacementId === hoistedFigurePlacement
              ),
          )
        : section.items;
    const inheritedBounds = section.inheritedBounds ?? [];
    let inheritedInsertIndex = 0;
    if (inheritedBounds.length > 0) {
      while (
        inheritedInsertIndex < items.length &&
        isLeadingInputItem(items[inheritedInsertIndex])
      ) {
        inheritedInsertIndex += 1;
      }
    }
    let inheritedEmitted = inheritedBounds.length === 0;
    let headerShownInSection = false;
    const blocks: SectionBlock[] = [];
    for (let index = 0; index < items.length; ) {
      const item = items[index];
      const parsed = isPreconditionItem(item);
      if (parsed && item.kind === 'text') {
        const run: {
          readonly item: PreparedTextItem;
          readonly parsed: ParsedPrecondition;
        }[] = [{ item, parsed }];
        let next = index + 1;
        while (next < items.length) {
          const candidate = items[next];
          const candidateParsed = isPreconditionItem(candidate);
          if (!candidateParsed || candidate.kind !== 'text') break;
          run.push({ item: candidate, parsed: candidateParsed });
          next += 1;
        }
        const attachInherited =
          !inheritedEmitted && index === inheritedInsertIndex;
        if (attachInherited) inheritedEmitted = true;
        blocks.push({
          kind: 'constraints',
          key: `constraints-${item.sourcePlacementId}`,
          inherited: attachInherited ? inheritedBounds : [],
          preconditions: run,
        });
        index = next;
        continue;
      }
      if (!inheritedEmitted && index === inheritedInsertIndex) {
        inheritedEmitted = true;
        blocks.push({
          kind: 'constraints',
          key: `constraints-${section.id}-inherited`,
          inherited: inheritedBounds,
          preconditions: [],
        });
      }
      if (item.kind === 'symbol' || item.kind === 'symbolRef') {
        const run: QuantityItem[] = [item];
        let next = index + 1;
        while (
          next < items.length &&
          (inheritedEmitted || next !== inheritedInsertIndex)
        ) {
          const candidate = items[next];
          if (candidate.kind !== 'symbol' && candidate.kind !== 'symbolRef') {
            break;
          }
          run.push(candidate);
          next += 1;
        }
        blocks.push({
          kind: 'quantities',
          run,
          showHeader: !headerShownInSection,
        });
        headerShownInSection = true;
        index = next;
        continue;
      }
      blocks.push({ kind: 'item', item });
      index += 1;
    }
    if (!inheritedEmitted) {
      blocks.push({
        kind: 'constraints',
        key: `constraints-${section.id}-inherited`,
        inherited: inheritedBounds,
        preconditions: [],
      });
    }
    return blocks;
  };

  const sectionBlocks = new Map<string, readonly SectionBlock[]>();
  for (const section of document.sections) {
    sectionBlocks.set(section.id, buildSectionBlocks(section));
  }

  let nextStepIndex = 1;
  const symbolStepIndex = new Map<string, number>();
  const placementSteps = new Map<string, StepPlacement>();
  const externalCallSteps = new Map<string, ExternalCallStepPlan>();
  const tableRowIndices = new Map<string, ReadonlyMap<string, number>>();
  const tableNotations = new Map<string, Notation>();
  const methodPlans = new Map<string, MethodRenderPlan>();

  const claimSymbolStep = (symbolId: string): StepPlacement => {
    const index = nextStepIndex++;
    const isFirstOccurrence = !symbolStepIndex.has(symbolId);
    if (isFirstOccurrence) {
      symbolStepIndex.set(symbolId, index);
    }
    return { index, isFirstOccurrence };
  };

  const planMethod = (
    item: Extract<PreparedDocumentItem, { kind: 'method' }>,
  ): MethodRenderPlan => {
    const helperById = new Map<string, PreparedMethodHelper>();
    const indexHelpers = (records: readonly PreparedMethodHelper[]): void => {
      for (const helper of records) {
        helperById.set(helper.id, helper);
        indexHelpers(helper.helpers);
      }
    };
    indexHelpers(item.helpers);
    const origins = new Map<string, { path: string; symbolId: string }[]>();
    const collectOrigins = (
      items: readonly PreparedMethodContent[],
      path: string[] = [],
      active: ReadonlySet<string> = new Set(),
    ): void => {
      for (const entry of items) {
        if (entry.kind === 'section') {
          collectOrigins(entry.content, path, active);
        }
        if (entry.kind !== 'call') continue;
        const helper = requiredItem(helperById, entry.helperId);
        if (active.has(helper.id)) {
          throw new Error(`Cyclic helper '${helper.id}'`);
        }
        const callPath = [...path, entry.binding];
        for (const input of entry.inputs) {
          const quantity = methodInputRows(helper.content).find(
            (row) => row.selectionName === input.name,
          );
          if (!quantity) {
            throw new Error(`Missing helper input '${input.name}'`);
          }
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
    collectOrigins(item.content);

    const shown = new Set<string>();
    const expandedCalls = new Set<string>();
    const stepIndices = new Map<string, number>();
    const walkItems = (
      items: readonly PreparedMethodContent[],
      pathPrefix: string,
    ): void => {
      for (const [index, entry] of items.entries()) {
        const entryPath = `${pathPrefix}/${index}`;
        if (entry.kind === 'external') {
          for (let inputIndex = 0; inputIndex < entry.inputs.length; inputIndex++) {
            stepIndices.set(`${entryPath}/in/${inputIndex}`, nextStepIndex++);
          }
          for (
            let outputIndex = 0;
            outputIndex < entry.outputs.length;
            outputIndex++
          ) {
            stepIndices.set(`${entryPath}/out/${outputIndex}`, nextStepIndex++);
          }
        } else if (entry.kind === 'quantity') {
          stepIndices.set(`${entryPath}/qty`, nextStepIndex++);
        } else if (entry.kind === 'section') {
          walkItems(entry.content, `${entryPath}/sec`);
        } else if (entry.kind === 'call') {
          const helper = helperById.get(entry.helperId);
          if (helper && !shown.has(helper.id)) {
            shown.add(helper.id);
            expandedCalls.add(entryPath);
            walkItems(helper.content, `${entryPath}/helper`);
          }
        }
      }
    };
    walkItems(item.content, '');

    const methodSheet = createSheetFromSourceSymbols({
      id: item.id,
      symbols: item.symbols,
    });
    return {
      notation: createNotationRenderer(methodSheet, item.symbols),
      helperById,
      origins,
      expandedCalls,
      stepIndices,
    };
  };

  const planSectionSteps = (section: PreparedDocumentSection): void => {
    const blocks = sectionBlocks.get(section.id) ?? [];
    for (const block of blocks) {
      if (block.kind === 'constraints') continue;
      if (block.kind === 'quantities') {
        for (const entry of block.run) {
          const symbolId = entry.kind === 'symbol' ? entry.symbol.id : entry.id;
          placementSteps.set(entry.sourcePlacementId, claimSymbolStep(symbolId));
        }
        continue;
      }
      const { item } = block;
      if (item.kind === 'externalCall') {
        externalCallSteps.set(item.sourcePlacementId, {
          inputs: item.call.inputs.map((quantity) =>
            claimSymbolStep(quantity.symbolId),
          ),
          outputs: item.call.outputs.map((quantity) =>
            claimSymbolStep(quantity.symbolId),
          ),
        });
      } else if (item.kind === 'section') {
        planSectionSteps(requiredItem(sections, item.id));
      } else if (item.kind === 'method') {
        methodPlans.set(item.sourcePlacementId, planMethod(item));
      } else if (item.kind === 'table') {
        const rowIndices = new Map<string, number>();
        for (const group of item.groups) {
          for (const row of group.rows) {
            rowIndices.set(`${group.role}:${row.quantity}`, nextStepIndex++);
          }
        }
        for (const row of item.outcomeRows ?? []) {
          rowIndices.set(row.id, nextStepIndex++);
        }
        tableRowIndices.set(item.sourcePlacementId, rowIndices);
        if (item.symbols) {
          const tableSheet = createSheetFromSourceSymbols({
            id: item.id,
            symbols: item.symbols,
          });
          tableNotations.set(
            item.sourcePlacementId,
            createNotationRenderer(tableSheet, item.symbols),
          );
        }
      }
    }
  };

  for (const id of document.rootSectionIds) {
    const section = sections.get(id);
    if (!section) {
      throw new Error(`Missing prepared root '${id}'`);
    }
    planSectionSteps(section);
  }

  const hasFooter = Boolean(
    document.verification && document.verification.externalCoverage,
  );
  const resolveFooterTarget = (sectionId: string): FooterTarget => {
    const blocks = sectionBlocks.get(sectionId) ?? [];
    const last = blocks[blocks.length - 1];
    if (!last) return { kind: 'standalone' };
    if (last.kind === 'constraints') {
      return { kind: 'constraints', sectionId, blockKey: last.key };
    }
    if (last.kind === 'quantities') {
      const lastEntry = last.run[last.run.length - 1];
      return lastEntry
        ? { kind: 'item', sourcePlacementId: lastEntry.sourcePlacementId }
        : { kind: 'standalone' };
    }
    if (last.item.kind === 'section') {
      return resolveFooterTarget(last.item.id);
    }
    if (
      last.item.kind === 'text' ||
      last.item.kind === 'figure' ||
      last.item.kind === 'externalCall'
    ) {
      return { kind: 'item', sourcePlacementId: last.item.sourcePlacementId };
    }
    return { kind: 'standalone' };
  };
  const lastRootId = document.rootSectionIds[document.rootSectionIds.length - 1];
  const footerTarget: FooterTarget =
    !hasFooter || !lastRootId
      ? { kind: 'none' }
      : resolveFooterTarget(lastRootId);

  return {
    sheet,
    procedures,
    sections,
    assets,
    symbols,
    capturedSymbols,
    outputSet,
    outputSymbols,
    keyResultSymbols,
    inputSet,
    sectionAnchors,
    sectionNumbers,
    tocEntries,
    firstRootSectionId,
    heroFigure,
    sectionBlocks,
    symbolStepIndex,
    placementSteps,
    externalCallSteps,
    tableRowIndices,
    tableNotations,
    methodPlans,
    footerTarget,
  };
};

export const PreparedFormulaSheet = ({
  document: input,
  showSourceDetails = true,
}: PreparedFormulaSheetProps): ReactElement => {
  const document = useMemo(() => PreparedDocumentSchema.parse(input), [input]);
  const plan = useMemo(() => planPreparedDocumentRender(document), [document]);
  const {
    sheet,
    procedures,
    sections,
    assets,
    symbols,
    capturedSymbols,
    outputSet,
    outputSymbols,
    keyResultSymbols,
    inputSet,
    sectionAnchors,
    sectionNumbers,
    tocEntries,
    firstRootSectionId,
    heroFigure,
    sectionBlocks,
    symbolStepIndex,
    placementSteps,
    externalCallSteps,
    tableRowIndices,
    tableNotations,
    methodPlans,
    footerTarget,
  } = plan;
  const shouldCompactSymbol = (
    item: Extract<PreparedDocumentItem, { kind: 'symbol' | 'symbolRef' }>,
    symbol: SheetSymbol,
  ): boolean =>
    !('applicability' in item && item.applicability) &&
    !inputSet.has(symbol.id) &&
    isTrivialAlias(sheet, symbol);
  const renderMethodContent = (
    content: readonly PreparedMethodContent[],
    methodPlan: MethodRenderPlan,
    baseHeadingLevel: number,
  ): ReactElement[] => {
    const { notation, helperById, origins, expandedCalls, stepIndices } =
      methodPlan;
    const renderItems = (
      items: readonly PreparedMethodContent[],
      currentLevel: number,
      pathPrefix: string,
    ): ReactElement[] =>
      items.map((item, index) => {
        const entryPath = `${pathPrefix}/${index}`;
        if (item.kind === 'external') {
          const ExternalHeading = subHeadingTag(currentLevel + 1);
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
                      <div className="cso-procedure-head">
                        <ExternalHeading>
                          {readableName(item.binding)}
                        </ExternalHeading>
                        <span className="cso-procedure-badge">
                          External solver · formulas not checked by CSO
                        </span>
                      </div>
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
                  {item.inputs.map((input, inputIndex) => (
                    <tr
                      key={input.name}
                      data-external-method-input={input.name}
                    >
                      <td colSpan={2} className="cso-external-quantity-cell">
                        {notation.row(
                          input.symbolId,
                          requiredItem(
                            stepIndices,
                            `${entryPath}/in/${inputIndex}`,
                          ),
                          {
                            compactBinding: true,
                          },
                        )}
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
                  {item.outputs.map((output, outputIndex) => (
                    <tr
                      key={output.name}
                      data-external-method-output={output.name}
                    >
                      <td colSpan={2} className="cso-external-quantity-cell">
                        {notation.row(
                          output.symbolId,
                          requiredItem(
                            stepIndices,
                            `${entryPath}/out/${outputIndex}`,
                          ),
                        )}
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
              {notation.row(
                item.symbolId,
                requiredItem(stepIndices, `${entryPath}/qty`),
                {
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
                },
              )}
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
            <ReportFigure
              key={`figure-${item.localId}`}
              methodFigure={item.localId}
              src={asset.dataUrl}
              alt={item.alt}
              caption={item.caption}
            />
          );
        }
        if (item.kind === 'section') {
          const MethodSectionHeading = subHeadingTag(currentLevel + 1);
          return (
            <section
              key={`section-${item.localId}`}
              className="cso-method-section"
              data-method-section={item.localId}
            >
              <MethodSectionHeading>{item.title}</MethodSectionHeading>
              <EngineeringMetadata entries={item.context ?? []} />
              {renderItems(item.content, currentLevel + 1, `${entryPath}/sec`)}
            </section>
          );
        }
        const helper = helperById.get(item.helperId);
        let explanation: ReactElement | null = null;
        if (helper && expandedCalls.has(entryPath)) {
          explanation = (
            <div className="cso-method-helper" data-helper={helper.function}>
              <Procedure
                title={readableName(helper.function)}
                badge="Helper procedure"
                heading={subHeadingTag(currentLevel + 1)}
                functionIdentity={helper.functionIdentity}
              >
                {[
                  <EngineeringMetadata
                    key="context"
                    entries={helper.context ?? []}
                  />,
                  ...renderItems(
                    helper.content,
                    currentLevel + 1,
                    `${entryPath}/helper`,
                  ),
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
                {calculations.map((input, inputIndex) => (
                  <Fragment key={input.name}>
                    {inputIndex > 0 && <wbr />}
                    <span
                      data-formula={input.formulaText}
                      className="cso-formula-term"
                    >
                      {notation.formula(input.symbolId)}
                    </span>
                  </Fragment>
                ))}
              </div>
            ) : null}
          </div>
        );
      });
    return renderItems(content, baseHeadingLevel, '');
  };
  const verification = document.verification;
  const externalCoverage = verification?.externalCoverage;
  const footerNode =
    verification && externalCoverage ? (
      <footer className="cso-evidence-note">
        <p>
          External-result consistency:{' '}
          {verification.checks.externalResultConsistency?.status}. Formula
          checks: {verification.checks.formulaConsistency.counts?.checked ?? 0}.
          Captured external calls: {externalCoverage.calls}. External results:{' '}
          {externalCoverage.results}.
        </p>
      </footer>
    ) : undefined;
  const wrapWithFooter = (
    content: ReactElement,
    footer: ReactElement,
  ): ReactElement => (
    <div key="keep-with-footer" className="cso-keep-with-footer">
      {content}
      {footer}
    </div>
  );
  const renderSectionItem = (
    item: PreparedDocumentItem,
    depth: number,
  ): ReactElement => {
    switch (item.kind) {
          case 'externalCall': {
            const ExternalHeading = subHeadingTag(depth + 3);
            const callSteps = requiredItem(
              externalCallSteps,
              item.sourcePlacementId,
            );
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
              role: 'input' | 'output',
              index: number,
            ) => {
              const symbol = requiredItem(symbols, quantity.symbolId);
              const qualification = item.qualifications?.find(
                (note) => note.symbolId === quantity.symbolId,
              );
              const step =
                (role === 'input' ? callSteps.inputs : callSteps.outputs)[
                  index
                ];
              if (!step) {
                throw new Error(
                  `Missing external step placement for '${quantity.symbolId}'`,
                );
              }
              return (
                <tr
                  key={`${role}-${quantity.name}`}
                  id={
                    step.isFirstOccurrence
                      ? `cso-step-${step.index}`
                      : undefined
                  }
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
                      sheetItemIndex={step.index}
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
                        <div className="cso-procedure-head">
                          <ExternalHeading>
                            {readableName(item.title)}
                          </ExternalHeading>
                          <span className="cso-procedure-badge">
                            External solver · formulas not checked by CSO
                          </span>
                        </div>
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
                {renderSection(child, depth + 1)}
              </div>
            );
          }
          case 'text': {
            return (
              <ReportText
                key={item.sourcePlacementId}
                placement={item.sourcePlacementId}
                text={item.text.content}
              >
                <EngineeringMetadata entries={item.context} />
              </ReportText>
            );
          }
          case 'figure': {
            const asset = requiredItem(assets, item.figure.assetId);
            return (
              <ReportFigure
                key={item.sourcePlacementId}
                placement={item.sourcePlacementId}
                assetSha256={asset.asset.sha256}
                src={asset.dataUrl}
                alt={item.figure.alt}
                width={item.figure.width}
                caption={item.figure.caption}
              >
                <EngineeringMetadata entries={item.context} />
              </ReportFigure>
            );
          }
          case 'method': {
            const methodHeadingLevel = depth + 3;
            const methodPlan = requiredItem(
              methodPlans,
              item.sourcePlacementId,
            );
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
                  badge="Reusable procedure · applied per table case"
                  heading={subHeadingTag(methodHeadingLevel)}
                  functionIdentity={item.functionIdentity}
                >
                  {[
                    <EngineeringMetadata
                      key="context"
                      entries={item.context}
                    />,
                    ...renderMethodContent(
                      item.content,
                      methodPlan,
                      methodHeadingLevel,
                    ),
                  ]}
                </Procedure>
              </section>
            );
          }
          case 'table': {
            const TableHeading = subHeadingTag(depth + 3);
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
            const rowIndices = requiredItem(
              tableRowIndices,
              item.sourcePlacementId,
            );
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
            const notation = tableNotations.get(item.sourcePlacementId);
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
                        {label === 'Pass' ? (
                          <StatusBadge tone="pass" label="Pass" />
                        ) : label === 'Fail' ? (
                          <StatusBadge tone="fail" label="Fail" />
                        ) : label === 'Not applicable' ? (
                          <StatusBadge tone="na" label="Not applicable" />
                        ) : (
                          <strong>{label}</strong>
                        )}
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
                <TableHeading>{item.title}</TableHeading>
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
                        {result.reasons ? (
                          <>
                            <StatusBadge tone="na" label="Not applicable" />{' '}
                            {result.reasons.join(' ')}
                          </>
                        ) : (
                          <>
                            <StatusBadge
                              tone={result.value ? 'pass' : 'fail'}
                              label={result.value ? 'Pass' : 'Fail'}
                            />{' '}
                            {check.explanation}
                          </>
                        )}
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
            const { index, isFirstOccurrence } = requiredItem(
              placementSteps,
              item.sourcePlacementId,
            );
            const rowRole: 'input' | 'output' | undefined = outputSet.has(
              symbolId,
            )
              ? 'output'
              : inputSet.has(symbolId)
                ? 'input'
                : undefined;
            return (
              <ReportQuantity
                key={item.sourcePlacementId}
                anchorId={isFirstOccurrence ? `cso-step-${index}` : undefined}
                placement={item.sourcePlacementId}
                sheet={sheet}
                item={symbol}
                sheetItemIndex={index}
                compactBinding={shouldCompactSymbol(item, symbol)}
                role={rowRole}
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
  const renderSection = (
    section: PreparedDocumentSection,
    depth = 0,
  ): ReactElement => {
    const blocks = sectionBlocks.get(section.id) ?? [];
    const renderedItems = blocks.map((block) => {
      if (block.kind === 'constraints') {
        const strip = renderConstraintsStrip(
          block.key,
          block.inherited,
          block.preconditions,
        );
        return footerNode &&
          footerTarget.kind === 'constraints' &&
          footerTarget.sectionId === section.id &&
          footerTarget.blockKey === block.key
          ? wrapWithFooter(strip, footerNode)
          : strip;
      }
      if (block.kind === 'quantities') {
        const firstEntry = block.run[0];
        const lastEntry = block.run[block.run.length - 1];
        const attachToLastEntry =
          footerNode !== undefined &&
          footerTarget.kind === 'item' &&
          footerTarget.sourcePlacementId === lastEntry.sourcePlacementId;
        return (
          <div
            key={`quantity-group-${firstEntry.sourcePlacementId}`}
            className="cso-quantity-group"
          >
            {block.showHeader ? <ReportQuantityHeader /> : null}
            {attachToLastEntry ? (
              <>
                {block.run
                  .slice(0, -1)
                  .map((entry) => renderSectionItem(entry, depth))}
                {wrapWithFooter(
                  renderSectionItem(lastEntry, depth),
                  footerNode,
                )}
              </>
            ) : (
              block.run.map((entry) => renderSectionItem(entry, depth))
            )}
          </div>
        );
      }
      const rendered = renderSectionItem(block.item, depth);
      if (
        footerNode &&
        footerTarget.kind === 'item' &&
        footerTarget.sourcePlacementId === block.item.sourcePlacementId
      ) {
        return wrapWithFooter(rendered, footerNode);
      }
      return rendered;
    });
    return (
      <ReportSection
        key={section.id}
        id={section.id}
        anchorId={sectionAnchors.get(section.id)}
        sectionNumber={sectionNumbers.get(section.id)}
        title={section.title}
        placement={section.sourcePlacementId}
        depth={depth}
      >
        <EngineeringMetadata entries={section.context} />
        {section.engineeringChecks?.map((check) => (
          <p
            key={check.id}
            className="cso-branch-note"
            data-check={check.id}
            data-formula={check.predicateText}
            data-check-result={
              check.reasons ? 'not-applicable' : check.value ? 'pass' : 'fail'
            }
          >
            {check.reasons ? (
              <>
                <StatusBadge tone="na" label="Not applicable" />{' '}
                {check.reasons.join(' ')}
              </>
            ) : (
              <>
                <StatusBadge
                  tone={check.value ? 'pass' : 'fail'}
                  label={check.value ? 'Pass' : 'Fail'}
                />{' '}
                {check.explanation}{' '}
                <span className="cso-input-constraint-math">
                  <ConstraintConditionView condition={check.predicateText} />
                </span>
              </>
            )}
          </p>
        ))}
        {depth === 0 && heroFigure && section.id === firstRootSectionId ? (
          <div className="cso-figure-hero">
            {renderSectionItem(heroFigure, 0)}
          </div>
        ) : null}
        {renderedItems}
      </ReportSection>
    );
  };
  const renderedRootSections = document.rootSectionIds.map((id) =>
    renderSection(requiredItem(sections, id), 0),
  );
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
      <EngineeringMetadata entries={document.context} variant="header" />
      {keyResultSymbols.length >= 1
        ? (() => {
            const keyResultsHaveUnits = keyResultSymbols.some((symbol) =>
              Boolean(symbol.unit?.trim()),
            );
            return (
              <aside className="cso-key-results" aria-label="Key results">
                <div className="cso-summary-head">
                  <span>Key results</span>
                  {keyResultSymbols.length < outputSymbols.length ? (
                    <span className="cso-summary-note">
                      {keyResultSymbols.length} of {outputSymbols.length}{' '}
                      outputs
                    </span>
                  ) : null}
                </div>
                <div
                  className={
                    keyResultsHaveUnits
                      ? 'cso-key-results-ledger cso-key-results-ledger--with-units'
                      : 'cso-key-results-ledger'
                  }
                >
                  {keyResultSymbols.map((symbol) => {
                    const result = symbol.valueTree.result;
                    if (result.kind !== 'number') return null;
                    const unit = symbol.unit?.trim() ?? '';
                    const stepNum = symbolStepIndex.get(symbol.id);
                    return (
                      <div key={symbol.id} className="cso-key-result-row">
                        <div className="cso-key-result-label">
                          {symbol.description}
                        </div>
                        <div className="cso-key-result-sv">
                          <span className="cso-key-result-glyph">
                            <GlyphMathBlock glyph={symbol.glyph} />
                          </span>
                          <span
                            className="cso-key-result-eq"
                            aria-hidden="true"
                          >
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
                          {stepNum !== undefined ? (
                            <a href={`#cso-step-${stepNum}`}>Step {stepNum}</a>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </aside>
            );
          })()
        : null}
      {tocEntries.length >= 5 ? (
        <nav className="cso-toc" aria-label="Contents">
          <div className="cso-summary-head">Contents</div>
          <ol className="cso-toc-list">
            {tocEntries.map((entry) => (
              <li
                key={entry.id}
                className={
                  entry.depth > 0
                    ? 'cso-toc-item cso-toc-item--child'
                    : 'cso-toc-item'
                }
              >
                <a href={`#${entry.anchorId}`}>
                  {entry.number ? (
                    <>
                      <span className="cso-toc-number">{entry.number}</span>{' '}
                    </>
                  ) : null}
                  {entry.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      {renderedRootSections}
      {footerTarget.kind === 'standalone' ? footerNode : null}
    </ReportSheet>
  );
};
