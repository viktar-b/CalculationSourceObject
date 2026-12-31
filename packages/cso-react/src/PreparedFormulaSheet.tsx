import {
  type CalculationSourceSymbol,
  createSheetFromPreparedDocument,
  createSheetFromSourceSymbols,
  getValueNodeByKey,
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
  type ReactElement,
  type ReactNode,
  useMemo,
} from 'react';
import { EngineeringMetadata } from './EngineeringMetadata.tsx';
import {
  ConstraintConditionView,
  isPreconditionItem,
  type ParsedPrecondition,
} from './formula-sheet/ConstraintConditionView.tsx';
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
  type ReportSectionInvocation,
  ReportSheet,
  ReportText,
} from './formula-sheet/ReportSheet.tsx';
import { SymbolDomainView } from './formula-sheet/SymbolDomainView.tsx';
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

const formatInvocationCallLabel = (moduleId: string, fn: string): string => {
  const parts = moduleId
    .replace(/\.cso\.py$/u, '')
    .split('/')
    .filter(Boolean);
  const stem = parts.at(-1) ?? fn;
  const parent = parts.at(-2);
  const base =
    (stem === 'calculate' || stem === 'properties' || stem === 'index') &&
    parent
      ? `${parent}.${stem}`
      : stem;
  return fn === 'calculate' || fn === stem ? `${base}()` : `${base}.${fn}()`;
};

const readableName = (name: string): string =>
  name
    .replaceAll('_', ' ')
    .replace(
      /\b(en|bs|as|nzs|iso|din|astm|aisc|ec)(\d+)\b/giu,
      (_, prefix: string, digits: string) =>
        `${prefix.toUpperCase()} ${digits}`,
    )
    .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());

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
      readonly band?: 'inputs' | 'constants' | 'calculations';
      readonly run: readonly QuantityItem[];
      readonly showHeader: boolean;
    }
  | {
      readonly kind: 'item';
      readonly item: PreparedDocumentItem;
    };

type RenderNode =
  | {
      readonly kind: 'promoted';
      readonly id: string;
      readonly role: 'inputs' | 'constants' | 'calculations';
      readonly title: string;
      readonly note?: string;
      readonly anchorId: string;
      readonly number: string;
      readonly depth: number;
      readonly sectionId: string;
      readonly blocks: readonly SectionBlock[];
      readonly heroFigure?: PreparedFigureItem;
    }
  | {
      readonly kind: 'authored';
      readonly section: PreparedDocumentSection;
      readonly placementId?: string;
      readonly placementContext?: PreparedDocumentItem['context'];
      readonly anchorId: string;
      readonly number?: string;
      readonly depth: number;
      readonly note?: string;
      readonly constantsOnly: boolean;
      readonly children: readonly RenderNode[];
      readonly heroFigure?: PreparedFigureItem;
    }
  | {
      readonly kind: 'block';
      readonly sectionId: string;
      readonly block: SectionBlock;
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
  readonly tone: 'pass' | 'fail' | 'na' | 'applicable';
  readonly label: string;
}): ReactElement => (
  <span className={`cso-status-badge cso-status-badge--${tone}`}>
    <span aria-hidden="true">
      {tone === 'pass'
        ? '\u2713'
        : tone === 'fail'
          ? '\u2715'
          : tone === 'applicable'
            ? '\u2022'
            : '\u2014'}
    </span>{' '}
    {label}
  </span>
);

type PreparedSectionCondition = NonNullable<
  PreparedDocumentSection['engineeringChecks']
>[number];

const SectionConditionNote = ({
  kind,
  condition,
}: {
  readonly kind: 'check' | 'applicability';
  readonly condition: PreparedSectionCondition;
}): ReactElement => {
  const hasReasons = Boolean(condition.reasons?.length);
  const dataAttrs =
    kind === 'check'
      ? {
          'data-check': condition.id,
          'data-check-result': hasReasons
            ? 'not-applicable'
            : condition.value
              ? 'pass'
              : 'fail',
        }
      : {
          'data-applicability': condition.id,
          'data-applicability-result':
            hasReasons || !condition.value ? 'not-applicable' : 'applicable',
        };
  const badgeTone: 'pass' | 'fail' | 'na' | 'applicable' =
    kind === 'check'
      ? condition.value
        ? 'pass'
        : 'fail'
      : condition.value
        ? 'applicable'
        : 'na';
  const badgeLabel =
    kind === 'check'
      ? condition.value
        ? 'Pass'
        : 'Fail'
      : condition.value
        ? 'Applicable'
        : 'Not applicable';
  return (
    <p
      className="cso-branch-note"
      data-formula={condition.predicateText}
      {...dataAttrs}
    >
      {hasReasons ? (
        <>
          <StatusBadge tone="na" label="Not applicable" />{' '}
          {condition.reasons?.join(' ')}
        </>
      ) : (
        <>
          <StatusBadge tone={badgeTone} label={badgeLabel} />{' '}
          {condition.explanation}{' '}
          <span className="cso-input-constraint-math">
            <ConstraintConditionView condition={condition.predicateText} />
          </span>
        </>
      )}
    </p>
  );
};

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
  readonly keyResultsNumber: string | undefined;
  readonly inputSet: ReadonlySet<string>;
  readonly constantSet: ReadonlySet<string>;
  readonly unwrapSingleRoot: boolean;
  readonly singleRootSection: PreparedDocumentSection | undefined;
  readonly rootNodes: readonly RenderNode[];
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
  const constantSet = new Set(document.constantSymbolIds ?? []);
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
  const derivedOutputSymbols = outputSymbols.filter(
    (symbol) => !constantSet.has(symbol.id),
  );
  const fallbackOutputPool =
    derivedOutputSymbols.length > 0 ? derivedOutputSymbols : outputSymbols;
  const keyResultSymbols =
    declaredKeyOutputs.length > 0
      ? declaredKeyOutputs
      : fallbackOutputPool.length <= 4
        ? fallbackOutputPool
        : fallbackOutputPool.slice(-4);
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
  const isLeadingInputItem = (item: PreparedDocumentItem): boolean => {
    if (item.kind !== 'symbol' && item.kind !== 'symbolRef') return false;
    const id = item.kind === 'symbol' ? item.symbol.id : item.id;
    if (constantSet.has(id)) return false;
    const symbol = symbols.get(id);
    if (!symbol) return false;
    return (
      getValueNodeByKey(symbol.valueTree, symbol.valueTree.rootKey).kind ===
      'literal'
    );
  };
  const isRootInputItem = (item: PreparedDocumentItem): boolean => {
    if (item.kind !== 'symbol' && item.kind !== 'symbolRef') return false;
    const id = item.kind === 'symbol' ? item.symbol.id : item.id;
    if (constantSet.has(id)) return false;
    if (document.source.kind === 'execution') {
      return inputSet.has(id);
    }
    if (outputSet.has(id)) return false;
    return isLeadingInputItem(item);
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
    splitLeadingInputs: boolean,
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
    let seenInputBandInSection = false;
    let seenConstantInSection = false;
    let seenFormulaInSection = false;
    const blocks: SectionBlock[] = [];
    const itemSymbolId = (entry: QuantityItem): string =>
      entry.kind === 'symbol' ? entry.symbol.id : entry.id;
    const isFormulaQuantity = (entry: QuantityItem): boolean => {
      const id = itemSymbolId(entry);
      return (
        !inputSet.has(id) &&
        !constantSet.has(id) &&
        !(splitLeadingInputs ? isRootInputItem(entry) : isLeadingInputItem(entry))
      );
    };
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
        const startIsLeadingInput =
          splitLeadingInputs &&
          !seenInputBandInSection &&
          !seenConstantInSection &&
          !seenFormulaInSection &&
          isRootInputItem(item);
        const startIsLeadingConstant =
          !startIsLeadingInput &&
          !seenFormulaInSection &&
          constantSet.has(itemSymbolId(item));
        let runHasFormula =
          !startIsLeadingInput &&
          !startIsLeadingConstant &&
          isFormulaQuantity(item);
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
          const candidateIsConstant = constantSet.has(itemSymbolId(candidate));
          if (startIsLeadingInput) {
            if (!isRootInputItem(candidate)) break;
          } else if (startIsLeadingConstant) {
            if (!candidateIsConstant) break;
          } else if (
            !seenFormulaInSection &&
            !runHasFormula &&
            candidateIsConstant
          ) {
            break;
          }
          if (
            !startIsLeadingInput &&
            !startIsLeadingConstant &&
            isFormulaQuantity(candidate)
          ) {
            runHasFormula = true;
          }
          run.push(candidate);
          next += 1;
        }
        if (startIsLeadingInput) {
          seenInputBandInSection = true;
          blocks.push({
            kind: 'quantities',
            band: 'inputs',
            run,
            showHeader: true,
          });
        } else if (startIsLeadingConstant) {
          seenConstantInSection = true;
          blocks.push({
            kind: 'quantities',
            band: 'constants',
            run,
            showHeader: false,
          });
        } else {
          if (runHasFormula) {
            seenFormulaInSection = true;
          }
          blocks.push({
            kind: 'quantities',
            ...(runHasFormula ? { band: 'calculations' as const } : {}),
            run,
            showHeader: !headerShownInSection,
          });
          headerShownInSection = true;
        }
        index = next;
        continue;
      }
      if (item.kind === 'section') {
        headerShownInSection = false;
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

  const singleRootSection =
    document.rootSectionIds.length === 1
      ? sections.get(document.rootSectionIds[0])
      : undefined;
  const singleRootBlocks = singleRootSection
    ? buildSectionBlocks(singleRootSection, true)
    : undefined;
  const unwrapSingleRoot = Boolean(
    singleRootSection &&
      singleRootBlocks &&
      singleRootBlocks.some(
        (block) =>
          block.kind === 'quantities' ||
          (block.kind === 'item' && block.item.kind === 'section'),
      ),
  );

  const sectionAnchors = new Map<string, string>();
  const sectionNumbers = new Map<string, string>();
  let nextAnchorCounter = 0;
  const claimAnchor = (): string => `cso-section-${++nextAnchorCounter}`;
  let topLevelCounter = 0;
  const keyResultsNumber =
    keyResultSymbols.length >= 1 ? String(++topLevelCounter) : undefined;

  const isProseOrFigureBlock = (block: SectionBlock): boolean =>
    block.kind === 'item' &&
    (block.item.kind === 'text' || block.item.kind === 'figure');

  const isSectionItemBlock = (
    block: SectionBlock,
  ): block is {
    readonly kind: 'item';
    readonly item: Extract<PreparedDocumentItem, { kind: 'section' }>;
  } => block.kind === 'item' && block.item.kind === 'section';

  const ensureFirstQuantityHeader = (
    blocks: readonly SectionBlock[],
  ): SectionBlock[] => {
    let seen = false;
    return blocks.map((block) => {
      if (block.kind !== 'quantities' || block.band === 'constants') {
        return block;
      }
      const showHeader = !seen;
      seen = true;
      return showHeader === block.showHeader ? block : { ...block, showHeader };
    });
  };

  const visitedSections = new Set<string>();
  let pendingHeroFigure: PreparedFigureItem | undefined = heroFigure;
  const takePendingHero = (): PreparedFigureItem | undefined => {
    const taken = pendingHeroFigure;
    pendingHeroFigure = undefined;
    return taken;
  };

  const buildAuthoredNode = (
    section: PreparedDocumentSection,
    depth: number,
    prefix: readonly number[],
    placement?: {
      readonly placementId: string;
      readonly context: PreparedDocumentItem['context'];
    },
  ): Extract<RenderNode, { kind: 'authored' }> => {
    visitedSections.add(section.id);
    const anchorId = claimAnchor();
    sectionAnchors.set(section.id, anchorId);
    const hasTitle = section.title.trim().length > 0;
    const number = hasTitle && prefix.length > 0 ? prefix.join('.') : undefined;
    if (number !== undefined) {
      sectionNumbers.set(section.id, number);
    }
    const blocks = buildSectionBlocks(section, false);
    const hasConstantsBand = blocks.some(
      (block) => block.kind === 'quantities' && block.band === 'constants',
    );
    const hasNonConstantsContent = blocks.some(
      (block) =>
        (block.kind === 'quantities' && block.band !== 'constants') ||
        (block.kind === 'item' &&
          (block.item.kind === 'section' ||
            block.item.kind === 'method' ||
            block.item.kind === 'table' ||
            block.item.kind === 'externalCall')),
    );
    const constantsOnly = hasConstantsBand && !hasNonConstantsContent;
    const nodeHero = depth === 0 ? takePendingHero() : undefined;
    const children: RenderNode[] = [];
    let childCounter = 0;
    const nextChildPrefix = (): readonly number[] => [...prefix, ++childCounter];
    let promotedConstantsCount = 0;
    let promotedCalculationsCount = 0;

    if (hasConstantsBand && !constantsOnly) {
      let index = 0;
      let promotedConstantsEmitted = false;
      while (index < blocks.length) {
        const block = blocks[index];
        if (isSectionItemBlock(block)) {
          const child = sections.get(block.item.id);
          if (child && !visitedSections.has(child.id)) {
            const childHasTitle = child.title.trim().length > 0;
            const childPrefix = childHasTitle ? nextChildPrefix() : prefix;
            children.push(
              buildAuthoredNode(child, depth + 1, childPrefix, {
                placementId: block.item.sourcePlacementId,
                context: block.item.context,
              }),
            );
          }
          index += 1;
          continue;
        }
        if (block.kind === 'quantities' && block.band === 'constants') {
          const slice: SectionBlock[] = [block];
          let next = index + 1;
          let probe = next;
          while (probe < blocks.length && isProseOrFigureBlock(blocks[probe])) {
            probe += 1;
          }
          if (probe === blocks.length || isSectionItemBlock(blocks[probe])) {
            while (next < probe) {
              slice.push(blocks[next]);
              next += 1;
            }
          }
          const childPrefix = nextChildPrefix();
          const childNumber = childPrefix.join('.');
          const childAnchor = claimAnchor();
          const promotedId = `${section.id}::constants-${++promotedConstantsCount}`;
          children.push({
            kind: 'promoted',
            id: promotedId,
            role: 'constants',
            title: 'Constants',
            note: 'Fixed basis (non-input)',
            anchorId: childAnchor,
            number: childNumber,
            depth: depth + 1,
            sectionId: section.id,
            blocks: slice,
          });
          promotedConstantsEmitted = true;
          index = next;
          continue;
        }
        if (promotedConstantsEmitted) {
          const slice: SectionBlock[] = [];
          let next = index;
          while (next < blocks.length) {
            const candidate = blocks[next];
            if (
              isSectionItemBlock(candidate) ||
              (candidate.kind === 'quantities' &&
                candidate.band === 'constants')
            ) {
              break;
            }
            slice.push(candidate);
            next += 1;
          }
          const hasSubstantiveCalculation = slice.some(
            (entry) =>
              entry.kind === 'quantities' ||
              (entry.kind === 'item' &&
                (entry.item.kind === 'method' ||
                  entry.item.kind === 'table' ||
                  entry.item.kind === 'externalCall')),
          );
          if (hasSubstantiveCalculation) {
            const childPrefix = nextChildPrefix();
            const childNumber = childPrefix.join('.');
            const childAnchor = claimAnchor();
            const promotedId = `${section.id}::calculations-${++promotedCalculationsCount}`;
            children.push({
              kind: 'promoted',
              id: promotedId,
              role: 'calculations',
              title: 'Calculations',
              anchorId: childAnchor,
              number: childNumber,
              depth: depth + 1,
              sectionId: section.id,
              blocks: ensureFirstQuantityHeader(slice),
            });
          } else {
            for (const entry of slice) {
              children.push({ kind: 'block', sectionId: section.id, block: entry });
            }
          }
          index = next;
          continue;
        }
        children.push({ kind: 'block', sectionId: section.id, block });
        index += 1;
      }
    } else {
      for (const block of blocks) {
        if (isSectionItemBlock(block)) {
          const child = sections.get(block.item.id);
          if (child && !visitedSections.has(child.id)) {
            const childHasTitle = child.title.trim().length > 0;
            const childPrefix = childHasTitle ? nextChildPrefix() : prefix;
            children.push(
              buildAuthoredNode(child, depth + 1, childPrefix, {
                placementId: block.item.sourcePlacementId,
                context: block.item.context,
              }),
            );
          }
        } else {
          children.push({ kind: 'block', sectionId: section.id, block });
        }
      }
    }

    return {
      kind: 'authored',
      section,
      ...(placement
        ? {
            placementId: placement.placementId,
            placementContext: placement.context,
          }
        : {}),
      anchorId,
      number,
      depth,
      ...(constantsOnly ? { note: 'Fixed basis (non-input)' } : {}),
      constantsOnly,
      children,
      ...(nodeHero ? { heroFigure: nodeHero } : {}),
    };
  };

  const rootNodes: RenderNode[] = [];
  if (unwrapSingleRoot && singleRootSection && singleRootBlocks) {
    visitedSections.add(singleRootSection.id);
    let promotedCount = 0;
    let leadBuffer: SectionBlock[] = [];
    let index = 0;
    while (index < singleRootBlocks.length) {
      const block = singleRootBlocks[index];
      if (isProseOrFigureBlock(block)) {
        leadBuffer.push(block);
        index += 1;
        continue;
      }
      if (block.kind === 'quantities' && block.band === 'inputs') {
        const slice: SectionBlock[] = [...leadBuffer, block];
        leadBuffer = [];
        let next = index + 1;
        if (next < singleRootBlocks.length && singleRootBlocks[next].kind === 'constraints') {
          slice.push(singleRootBlocks[next]);
          next += 1;
        }
        const number = String(++topLevelCounter);
        const anchorId = claimAnchor();
        const promotedId = `${singleRootSection.id}::inputs-${++promotedCount}`;
        rootNodes.push({
          kind: 'promoted',
          id: promotedId,
          role: 'inputs',
          title: 'Inputs',
          anchorId,
          number,
          depth: 0,
          sectionId: singleRootSection.id,
          blocks: ensureFirstQuantityHeader(slice),
          heroFigure: takePendingHero(),
        });
        index = next;
        continue;
      }
      if (block.kind === 'quantities' && block.band === 'constants') {
        const slice: SectionBlock[] = [...leadBuffer, block];
        leadBuffer = [];
        let next = index + 1;
        let probe = next;
        while (
          probe < singleRootBlocks.length &&
          isProseOrFigureBlock(singleRootBlocks[probe])
        ) {
          probe += 1;
        }
        if (
          probe === singleRootBlocks.length ||
          isSectionItemBlock(singleRootBlocks[probe])
        ) {
          while (next < probe) {
            slice.push(singleRootBlocks[next]);
            next += 1;
          }
        }
        const number = String(++topLevelCounter);
        const anchorId = claimAnchor();
        const promotedId = `${singleRootSection.id}::constants-${++promotedCount}`;
        rootNodes.push({
          kind: 'promoted',
          id: promotedId,
          role: 'constants',
          title: 'Constants',
          note: 'Fixed basis (non-input)',
          anchorId,
          number,
          depth: 0,
          sectionId: singleRootSection.id,
          blocks: slice,
          heroFigure: takePendingHero(),
        });
        index = next;
        continue;
      }
      if (isSectionItemBlock(block)) {
        if (leadBuffer.length > 0) {
          for (const buffered of leadBuffer) {
            rootNodes.push({
              kind: 'block',
              sectionId: singleRootSection.id,
              block: buffered,
            });
          }
          leadBuffer = [];
        }
        const child = sections.get(block.item.id);
        if (child && !visitedSections.has(child.id)) {
          const childHasTitle = child.title.trim().length > 0;
          const prefix = childHasTitle ? [++topLevelCounter] : [];
          rootNodes.push(
            buildAuthoredNode(child, 0, prefix, {
              placementId: block.item.sourcePlacementId,
              context: block.item.context,
            }),
          );
        }
        index += 1;
        continue;
      }
      const slice: SectionBlock[] = [...leadBuffer];
      leadBuffer = [];
      let next = index;
      while (next < singleRootBlocks.length) {
        const candidate = singleRootBlocks[next];
        if (
          isSectionItemBlock(candidate) ||
          (candidate.kind === 'quantities' &&
            (candidate.band === 'inputs' || candidate.band === 'constants'))
        ) {
          break;
        }
        slice.push(candidate);
        next += 1;
      }
      const number = String(++topLevelCounter);
      const anchorId = claimAnchor();
      const promotedId = `${singleRootSection.id}::calculations-${++promotedCount}`;
      rootNodes.push({
        kind: 'promoted',
        id: promotedId,
        role: 'calculations',
        title: 'Calculations',
        anchorId,
        number,
        depth: 0,
        sectionId: singleRootSection.id,
        blocks: ensureFirstQuantityHeader(slice),
        heroFigure: takePendingHero(),
      });
      index = next;
    }
    if (leadBuffer.length > 0) {
      for (const buffered of leadBuffer) {
        rootNodes.push({
          kind: 'block',
          sectionId: singleRootSection.id,
          block: buffered,
        });
      }
    }
  } else {
    for (const id of document.rootSectionIds) {
      const root = sections.get(id);
      if (!root) {
        throw new Error(`Missing prepared root '${id}'`);
      }
      if (visitedSections.has(root.id)) continue;
      const rootHasTitle = root.title.trim().length > 0;
      const prefix = rootHasTitle ? [++topLevelCounter] : [];
      rootNodes.push(buildAuthoredNode(root, 0, prefix));
    }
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

  const planBlockSteps = (block: SectionBlock): void => {
    if (block.kind === 'constraints') return;
    if (block.kind === 'quantities') {
      for (const entry of block.run) {
        const symbolId = entry.kind === 'symbol' ? entry.symbol.id : entry.id;
        placementSteps.set(entry.sourcePlacementId, claimSymbolStep(symbolId));
      }
      return;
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
  };

  const planNodeSteps = (node: RenderNode): void => {
    if (node.kind === 'block') {
      planBlockSteps(node.block);
      return;
    }
    if (node.kind === 'promoted') {
      for (const block of node.blocks) {
        planBlockSteps(block);
      }
      return;
    }
    for (const child of node.children) {
      planNodeSteps(child);
    }
  };

  for (const node of rootNodes) {
    planNodeSteps(node);
  }

  const hasFooter = Boolean(
    document.verification && document.verification.externalCoverage,
  );
  const resolveBlockFooterTarget = (
    sectionId: string,
    block: SectionBlock,
  ): FooterTarget => {
    if (block.kind === 'constraints') {
      return { kind: 'constraints', sectionId, blockKey: block.key };
    }
    if (block.kind === 'quantities') {
      const lastEntry = block.run[block.run.length - 1];
      return lastEntry
        ? { kind: 'item', sourcePlacementId: lastEntry.sourcePlacementId }
        : { kind: 'standalone' };
    }
    if (
      block.item.kind === 'text' ||
      block.item.kind === 'figure' ||
      block.item.kind === 'externalCall'
    ) {
      return { kind: 'item', sourcePlacementId: block.item.sourcePlacementId };
    }
    return { kind: 'standalone' };
  };
  const resolveNodeFooterTarget = (node: RenderNode): FooterTarget => {
    if (node.kind === 'block') {
      return resolveBlockFooterTarget(node.sectionId, node.block);
    }
    if (node.kind === 'promoted') {
      const last = node.blocks[node.blocks.length - 1];
      return last
        ? resolveBlockFooterTarget(node.sectionId, last)
        : { kind: 'standalone' };
    }
    const last = node.children[node.children.length - 1];
    return last ? resolveNodeFooterTarget(last) : { kind: 'standalone' };
  };
  const lastRootNode = rootNodes[rootNodes.length - 1];
  const footerTarget: FooterTarget =
    !hasFooter || !lastRootNode
      ? { kind: 'none' }
      : resolveNodeFooterTarget(lastRootNode);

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
    keyResultsNumber,
    inputSet,
    constantSet,
    unwrapSingleRoot,
    singleRootSection,
    rootNodes,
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
    assets,
    symbols,
    capturedSymbols,
    outputSet,
    outputSymbols,
    keyResultSymbols,
    keyResultsNumber,
    inputSet,
    constantSet,
    unwrapSingleRoot,
    singleRootSection,
    rootNodes,
    symbolStepIndex,
    placementSteps,
    externalCallSteps,
    tableRowIndices,
    tableNotations,
    methodPlans,
    footerTarget,
  } = plan;
  const { invocationByRootSectionId, serializedInvocations } = useMemo(() => {
    const rawInvocations = document.invocations ?? [];
    if (rawInvocations.length === 0) {
      return {
        invocationByRootSectionId: new Map<string, ReportSectionInvocation>(),
        serializedInvocations: [] as readonly Record<string, unknown>[],
      };
    }
    const sectionInfoById = new Map<
      string,
      {
        readonly anchorId: string;
        readonly number?: string;
        readonly title: string;
      }
    >();
    const walkNodes = (nodes: readonly RenderNode[]): void => {
      for (const node of nodes) {
        if (node.kind === 'authored') {
          sectionInfoById.set(node.section.id, {
            anchorId: node.anchorId,
            number: node.number,
            title: node.section.title,
          });
          walkNodes(node.children);
        }
      }
    };
    walkNodes(rootNodes);
    const totalByKey = new Map<string, number>();
    for (const inv of rawInvocations) {
      const key = `${inv.moduleId}::${inv.function}`;
      totalByKey.set(key, (totalByKey.get(key) ?? 0) + 1);
    }
    const seenByKey = new Map<string, number>();
    const bySection = new Map<string, ReportSectionInvocation>();
    const serialized: Record<string, unknown>[] = [];
    for (const inv of rawInvocations) {
      const key = `${inv.moduleId}::${inv.function}`;
      const callIndex = (seenByKey.get(key) ?? 0) + 1;
      seenByKey.set(key, callIndex);
      const totalCalls = totalByKey.get(key) ?? 1;
      const label = formatInvocationCallLabel(inv.moduleId, inv.function);
      const sectionInfo = inv.rootSectionId
        ? sectionInfoById.get(inv.rootSectionId)
        : undefined;
      if (inv.rootSectionId) {
        bySection.set(inv.rootSectionId, {
          id: inv.id,
          moduleId: inv.moduleId,
          function: inv.function,
          label,
          callIndex,
          totalCalls,
        });
      }
      serialized.push({
        id: inv.id,
        ...(inv.parentInvocationId !== undefined
          ? { parentInvocationId: inv.parentInvocationId }
          : {}),
        ...(inv.callBindingName !== undefined
          ? { callBindingName: inv.callBindingName }
          : {}),
        moduleId: inv.moduleId,
        function: inv.function,
        label,
        sourceHash: inv.sourceHash,
        callIndex,
        totalCalls,
        ...(sectionInfo
          ? {
              sectionAnchorId: sectionInfo.anchorId,
              ...(sectionInfo.number !== undefined
                ? { sectionNumber: sectionInfo.number }
                : {}),
              sectionTitle: sectionInfo.title,
            }
          : {}),
        inputs: inv.inputs,
      });
    }
    return {
      invocationByRootSectionId: bySection,
      serializedInvocations: serialized,
    };
  }, [document.invocations, rootNodes]);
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
    inConstantsBand = false,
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
            return null as unknown as ReactElement;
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
            const isConstant = constantSet.has(symbolId);
            const rowRole: 'input' | 'constant' | 'output' | undefined =
              outputSet.has(symbolId)
                ? 'output'
                : inputSet.has(symbolId)
                  ? 'input'
                  : isConstant
                    ? 'constant'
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
                showConstantBadge={isConstant && !inConstantsBand}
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
  const renderSectionBlock = (
    block: SectionBlock,
    sectionId: string,
    depth: number,
    inConstantsSection: boolean,
  ): ReactElement => {
    if (block.kind === 'constraints') {
      const strip = renderConstraintsStrip(
        block.key,
        block.inherited,
        block.preconditions,
      );
      return footerNode &&
        footerTarget.kind === 'constraints' &&
        footerTarget.sectionId === sectionId &&
        footerTarget.blockKey === block.key
        ? wrapWithFooter(strip, footerNode)
        : strip;
    }
    if (block.kind === 'quantities') {
      const firstEntry = block.run[0];
      const lastEntry = block.run[block.run.length - 1];
      const isConstantsBand =
        inConstantsSection || block.band === 'constants';
      const attachToLastEntry =
        footerNode !== undefined &&
        footerTarget.kind === 'item' &&
        footerTarget.sourcePlacementId === lastEntry.sourcePlacementId;
      const groupClasses = isConstantsBand
        ? 'cso-quantity-group cso-quantity-group--constants'
        : 'cso-quantity-group';
      return (
        <div
          key={`quantity-group-${firstEntry.sourcePlacementId}`}
          className={groupClasses}
          data-constants-group={isConstantsBand || undefined}
        >
          {block.showHeader ? <ReportQuantityHeader /> : null}
          {attachToLastEntry ? (
            <>
              {block.run
                .slice(0, -1)
                .map((entry) =>
                  renderSectionItem(entry, depth, isConstantsBand),
                )}
              {wrapWithFooter(
                renderSectionItem(lastEntry, depth, isConstantsBand),
                footerNode,
              )}
            </>
          ) : (
            block.run.map((entry) =>
              renderSectionItem(entry, depth, isConstantsBand),
            )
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
  };

  const renderNode = (node: RenderNode): ReactElement => {
    if (node.kind === 'block') {
      return renderSectionBlock(node.block, node.sectionId, 0, false);
    }
    if (node.kind === 'promoted') {
      const isConstants = node.role === 'constants';
      return (
        <ReportSection
          key={node.id}
          id={node.id}
          anchorId={node.anchorId}
          sectionNumber={node.number}
          title={node.title}
          note={node.note}
          depth={node.depth}
          constantsBand={isConstants}
        >
          {node.heroFigure ? (
            <div className="cso-figure-hero">
              {renderSectionItem(node.heroFigure, node.depth)}
            </div>
          ) : null}
          {node.blocks.map((block) =>
            renderSectionBlock(block, node.sectionId, node.depth, isConstants),
          )}
        </ReportSection>
      );
    }
    const { section } = node;
    const sectionElement = (
      <ReportSection
        key={section.id}
        id={section.id}
        anchorId={node.anchorId}
        sectionNumber={node.number}
        title={section.title}
        note={node.note}
        invocation={invocationByRootSectionId.get(section.id)}
        placement={section.sourcePlacementId}
        depth={node.depth}
        constantsBand={node.constantsOnly}
      >
        <EngineeringMetadata entries={section.context} />
        {section.engineeringChecks?.map((check) => (
          <SectionConditionNote
            key={check.id}
            kind="check"
            condition={check}
          />
        ))}
        {section.applicabilityNotes?.map((condition) => (
          <SectionConditionNote
            key={condition.id}
            kind="applicability"
            condition={condition}
          />
        ))}
        {node.heroFigure ? (
          <div className="cso-figure-hero">
            {renderSectionItem(node.heroFigure, node.depth)}
          </div>
        ) : null}
        {node.children.map((child) =>
          child.kind === 'block'
            ? renderSectionBlock(
                child.block,
                child.sectionId,
                node.depth,
                node.constantsOnly,
              )
            : renderNode(child),
        )}
      </ReportSection>
    );
    if (node.placementId !== undefined) {
      return (
        <div
          key={node.placementId}
          data-source-placement={node.placementId}
          className="cso-section-placement"
        >
          {node.placementContext ? (
            <EngineeringMetadata entries={node.placementContext} />
          ) : null}
          {sectionElement}
        </div>
      );
    }
    return sectionElement;
  };

  const renderedBody =
    unwrapSingleRoot && singleRootSection ? (
      <div
        className="cso-root-body"
        data-section-id={singleRootSection.id}
        data-source-placement={singleRootSection.sourcePlacementId}
        data-unwrapped-root="true"
        data-unwrapped-root-title={singleRootSection.title}
      >
        <EngineeringMetadata entries={singleRootSection.context} />
        {singleRootSection.engineeringChecks?.map((check) => (
          <SectionConditionNote
            key={check.id}
            kind="check"
            condition={check}
          />
        ))}
        {singleRootSection.applicabilityNotes?.map((condition) => (
          <SectionConditionNote
            key={condition.id}
            kind="applicability"
            condition={condition}
          />
        ))}
        {rootNodes.map((node) => renderNode(node))}
      </div>
    ) : (
      rootNodes.map((node) => renderNode(node))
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
                  {keyResultsNumber ? (
                    <>
                      <span className="cso-section-number">
                        {keyResultsNumber}
                      </span>{' '}
                      <span className="cso-section-title">Key results</span>
                    </>
                  ) : (
                    <span className="cso-section-title">Key results</span>
                  )}
                  {keyResultSymbols.length < outputSymbols.length ? (
                    <span className="cso-summary-note">
                      {keyResultSymbols.length} of {outputSymbols.length}{' '}
                      outputs
                    </span>
                  ) : null}
                </h2>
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
      {renderedBody}
      {footerTarget.kind === 'standalone' ? footerNode : null}
      {serializedInvocations.length > 0 ? (
        <template id="cso-invocations">
          {JSON.stringify(serializedInvocations)}
        </template>
      ) : null}
    </ReportSheet>
  );
};
