import { z } from 'zod';
import {
  InputBoundsSchema,
  addInputBoundsIssues,
  addInputParameterIssues,
  inputParameterShape,
} from '../contracts/input-parameter.ts';
import { NumericValueSchema } from '../contracts/numbers.ts';
import {
  ConditionalDisplaySchema,
  SymbolDisplaySchema,
  addSymbolDisplayIssues,
} from '../contracts/glyphs.ts';
import { parseNotation } from '../notation/parse.ts';
import { findValueTreeCycleEdges } from '../shared/valueTreeCycles.ts';
import { supportedValueFunctionIds } from './functions.ts';

const IdSchema = z.string().min(1);

export const SheetLiteralSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('empty') }).strict(),
  NumericValueSchema.safeExtend({ kind: z.literal('number') }),
  z.object({ kind: z.literal('string'), value: z.string() }).strict(),
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
]);

const SheetValueNodeMetadataSchema = {
  result: SheetLiteralSchema.optional(),
  tags: z.array(z.unknown()).optional(),
};

export const SheetValueNodeSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('literal'),
      key: IdSchema,
      value: SheetLiteralSchema,
      draft: z.string().optional(),
      ...SheetValueNodeMetadataSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('symbol'),
      key: IdSchema,
      symbolId: IdSchema,
      ...SheetValueNodeMetadataSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('function'),
      key: IdSchema,
      functionId: IdSchema,
      argKeys: z.array(IdSchema),
      ...SheetValueNodeMetadataSchema,
    })
    .strict(),
]);

export const SheetValueTreeSchema = z
  .object({
    rootKey: IdSchema,
    result: SheetLiteralSchema,
    nodes: z.array(SheetValueNodeSchema).min(1),
  })
  .strict()
  .superRefine((valueTree, ctx) => {
    for (const cycle of findValueTreeCycleEdges(valueTree.nodes, (node) =>
      node.kind === 'function' ? node.argKeys : [],
    )) {
      ctx.addIssue({
        code: 'custom',
        message: `Value tree contains a cycle involving node '${cycle.targetKey}'`,
        path: ['nodes', cycle.nodeIndex, 'argKeys', cycle.argIndex],
        params: { diagnosticCode: 'FORMULA_CYCLE' },
      });
    }
  });

export const SheetSymbolSchema = SymbolDisplaySchema.safeExtend({
  glyphCodeName: z.string().min(1).optional(),
  description: z.string(),
  unit: z.string().optional(),
  comment: z.string().optional(),
  choices: inputParameterShape.choices,
  bounds: InputBoundsSchema.optional(),
  conditional: ConditionalDisplaySchema.optional(),
  valueTree: SheetValueTreeSchema,
})
  .strict()
  .superRefine((symbol, ctx) => {
    for (const field of ['unit'] as const) {
      const value = symbol[field];
      if (field === 'unit' && (value === undefined || value === '')) continue;
      const parsed = parseNotation(value ?? '');
      if (!parsed.ok) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `Invalid ${field} notation at offset ${parsed.diagnostic.offset}: ${parsed.diagnostic.message}`,
          params: {
            diagnosticCode: 'INVALID_NOTATION',
            symbolId: symbol.id,
          },
        });
      }
    }
    if (symbol.choices !== undefined) {
      addInputParameterIssues(
        {
          numericType: 'float',
          choices: symbol.choices,
          ...(symbol.bounds !== undefined ? { bounds: symbol.bounds } : {}),
        },
        ctx,
      );
    } else if (symbol.bounds !== undefined) {
      addInputBoundsIssues(symbol.bounds, undefined, ctx);
    }
    if (symbol.conditional === 'table') {
      const root = symbol.valueTree.nodes.find(
        (node) => node.key === symbol.valueTree.rootKey,
      );
      if (
        root?.kind !== 'function' ||
        root.functionId !== 'fg.cnd' ||
        root.argKeys.length !== 3
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['conditional'],
          message: 'conditional "table" requires a root fg.cnd expression',
          params: {
            diagnosticCode: 'INVALID_METADATA',
            symbolId: symbol.id,
          },
        });
      }
    }
  });

export const SheetSectionItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('section'), id: IdSchema }).strict(),
  z.object({ kind: z.literal('symbol'), id: IdSchema }).strict(),
]);

export const SheetSectionSchema = z
  .object({
    id: IdSchema,
    title: z.string(),
    items: z.array(SheetSectionItemSchema),
  })
  .strict();

const SheetDocumentBaseSchema = z
  .object({
    id: IdSchema,
    title: z.string(),
    rootSectionId: IdSchema,
    sections: z.array(SheetSectionSchema).min(1),
    symbols: z.array(SheetSymbolSchema),
  })
  .strict();

type SheetDocumentForRefinement = z.infer<typeof SheetDocumentBaseSchema>;
type SheetSymbolForRefinement = z.infer<typeof SheetSymbolSchema>;
type SheetValueNodeForRefinement = z.infer<typeof SheetValueNodeSchema>;

const addRootSectionIssue = (
  sheet: SheetDocumentForRefinement,
  sectionIds: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void => {
  if (sectionIds.has(sheet.rootSectionId)) {
    return;
  }

  ctx.addIssue({
    code: 'custom',
    message: `Root section '${sheet.rootSectionId}' does not resolve`,
    path: ['rootSectionId'],
  });
};

const addSectionItemIssue = ({
  ctx,
  item,
  itemIndex,
  sectionIds,
  sectionIndex,
  symbolIds,
}: {
  readonly ctx: z.RefinementCtx;
  readonly item: z.infer<typeof SheetSectionItemSchema>;
  readonly itemIndex: number;
  readonly sectionIds: ReadonlySet<string>;
  readonly sectionIndex: number;
  readonly symbolIds: ReadonlySet<string>;
}): void => {
  const resolves =
    item.kind === 'section' ? sectionIds.has(item.id) : symbolIds.has(item.id);

  if (resolves) {
    return;
  }

  ctx.addIssue({
    code: 'custom',
    message: `${item.kind} item '${item.id}' does not resolve`,
    path: ['sections', sectionIndex, 'items', itemIndex, 'id'],
  });
};

const addSectionItemIssues = (
  sheet: SheetDocumentForRefinement,
  sectionIds: ReadonlySet<string>,
  symbolIds: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void => {
  for (const [sectionIndex, section] of sheet.sections.entries()) {
    for (const [itemIndex, item] of section.items.entries()) {
      addSectionItemIssue({
        ctx,
        item,
        itemIndex,
        sectionIds,
        sectionIndex,
        symbolIds,
      });
    }
  }
};

const collectNodeKeys = (
  symbol: SheetSymbolForRefinement,
): {
  readonly nodeKeys: ReadonlySet<string>;
  readonly duplicateNodeKeys: ReadonlySet<string>;
} => {
  const nodeKeys = new Set<string>();
  const duplicateNodeKeys = new Set<string>();

  for (const node of symbol.valueTree.nodes) {
    if (nodeKeys.has(node.key)) {
      duplicateNodeKeys.add(node.key);
    }
    nodeKeys.add(node.key);
  }

  return { nodeKeys, duplicateNodeKeys };
};

const addRootNodeIssue = ({
  ctx,
  nodeKeys,
  symbol,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly nodeKeys: ReadonlySet<string>;
  readonly symbol: SheetSymbolForRefinement;
  readonly symbolIndex: number;
}): void => {
  if (nodeKeys.has(symbol.valueTree.rootKey)) {
    return;
  }

  ctx.addIssue({
    code: 'custom',
    message: `Root node '${symbol.valueTree.rootKey}' does not resolve`,
    path: ['symbols', symbolIndex, 'valueTree', 'rootKey'],
  });
};

const addDuplicateNodeIssue = ({
  ctx,
  duplicateNodeKeys,
  node,
  nodeIndex,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly duplicateNodeKeys: ReadonlySet<string>;
  readonly node: SheetValueNodeForRefinement;
  readonly nodeIndex: number;
  readonly symbolIndex: number;
}): void => {
  if (!duplicateNodeKeys.has(node.key)) {
    return;
  }

  ctx.addIssue({
    code: 'custom',
    message: `Duplicate value-tree node key '${node.key}'`,
    path: ['symbols', symbolIndex, 'valueTree', 'nodes', nodeIndex, 'key'],
  });
};

const addSymbolNodeIssue = ({
  ctx,
  node,
  nodeIndex,
  symbolIds,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly node: Extract<SheetValueNodeForRefinement, { kind: 'symbol' }>;
  readonly nodeIndex: number;
  readonly symbolIds: ReadonlySet<string>;
  readonly symbolIndex: number;
}): void => {
  if (symbolIds.has(node.symbolId)) {
    return;
  }

  ctx.addIssue({
    code: 'custom',
    message: `Symbol reference '${node.symbolId}' does not resolve`,
    path: ['symbols', symbolIndex, 'valueTree', 'nodes', nodeIndex, 'symbolId'],
  });
};

const addFunctionNodeIssues = ({
  ctx,
  node,
  nodeIndex,
  nodeKeys,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly node: Extract<SheetValueNodeForRefinement, { kind: 'function' }>;
  readonly nodeIndex: number;
  readonly nodeKeys: ReadonlySet<string>;
  readonly symbolIndex: number;
}): void => {
  if (!supportedValueFunctionIds.has(node.functionId)) {
    ctx.addIssue({
      code: 'custom',
      message: `Unsupported value function '${node.functionId}'`,
      path: [
        'symbols',
        symbolIndex,
        'valueTree',
        'nodes',
        nodeIndex,
        'functionId',
      ],
    });
  }

  for (const [argIndex, argKey] of node.argKeys.entries()) {
    if (!nodeKeys.has(argKey)) {
      ctx.addIssue({
        code: 'custom',
        message: `Function argument '${argKey}' does not resolve inside this value tree`,
        path: [
          'symbols',
          symbolIndex,
          'valueTree',
          'nodes',
          nodeIndex,
          'argKeys',
          argIndex,
        ],
      });
    }
  }
};

const addValueNodeIssues = ({
  ctx,
  duplicateNodeKeys,
  node,
  nodeIndex,
  nodeKeys,
  symbolIds,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly duplicateNodeKeys: ReadonlySet<string>;
  readonly node: SheetValueNodeForRefinement;
  readonly nodeIndex: number;
  readonly nodeKeys: ReadonlySet<string>;
  readonly symbolIds: ReadonlySet<string>;
  readonly symbolIndex: number;
}): void => {
  addDuplicateNodeIssue({
    ctx,
    duplicateNodeKeys,
    node,
    nodeIndex,
    symbolIndex,
  });

  if (node.kind === 'symbol') {
    addSymbolNodeIssue({ ctx, node, nodeIndex, symbolIds, symbolIndex });
  }

  if (node.kind === 'function') {
    addFunctionNodeIssues({ ctx, node, nodeIndex, nodeKeys, symbolIndex });
  }
};

const addSymbolValueTreeIssues = ({
  ctx,
  symbol,
  symbolIds,
  symbolIndex,
}: {
  readonly ctx: z.RefinementCtx;
  readonly symbol: SheetSymbolForRefinement;
  readonly symbolIds: ReadonlySet<string>;
  readonly symbolIndex: number;
}): void => {
  const { duplicateNodeKeys, nodeKeys } = collectNodeKeys(symbol);

  addRootNodeIssue({ ctx, nodeKeys, symbol, symbolIndex });

  for (const [nodeIndex, node] of symbol.valueTree.nodes.entries()) {
    addValueNodeIssues({
      ctx,
      duplicateNodeKeys,
      node,
      nodeIndex,
      nodeKeys,
      symbolIds,
      symbolIndex,
    });
  }
};

const addSymbolReferenceIssues = (
  sheet: SheetDocumentForRefinement,
  symbolIds: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void => {
  for (const [symbolIndex, symbol] of sheet.symbols.entries()) {
    addSymbolValueTreeIssues({ ctx, symbol, symbolIds, symbolIndex });
  }
};

const addSectionGraphIssues = (
  sheet: SheetDocumentForRefinement,
  sectionById: ReadonlyMap<
    string,
    {
      readonly index: number;
      readonly section: SheetDocumentForRefinement['sections'][number];
    }
  >,
  duplicateSectionIds: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void => {
  const state = new Map<string, 1 | 2>();
  const placed = new Set<string>();
  const starts = [
    ...(sectionById.has(sheet.rootSectionId) ? [sheet.rootSectionId] : []),
    ...sectionById.keys(),
  ];

  for (const startId of starts) {
    if (duplicateSectionIds.has(startId) || state.has(startId)) {
      continue;
    }
    const entry = sectionById.get(startId);
    if (!entry) {
      continue;
    }
    state.set(startId, 1);
    const stack = [{ ...entry, itemIndex: 0 }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (!frame) {
        break;
      }
      if (frame.itemIndex >= frame.section.items.length) {
        state.set(frame.section.id, 2);
        stack.pop();
        continue;
      }
      const itemIndex = frame.itemIndex;
      frame.itemIndex += 1;
      const item = frame.section.items[itemIndex];
      if (!item || item.kind !== 'section') {
        continue;
      }
      if (duplicateSectionIds.has(item.id) || !sectionById.has(item.id)) {
        continue;
      }
      const path = ['sections', frame.index, 'items', itemIndex, 'id'];
      if (state.get(item.id) === 1) {
        ctx.addIssue({
          code: 'custom',
          message: `Section '${item.id}' creates a recursive sheet reference`,
          path,
        });
        continue;
      }
      if (item.id === sheet.rootSectionId) {
        ctx.addIssue({
          code: 'custom',
          message: `Root section '${item.id}' cannot be nested inside another section`,
          path,
        });
        continue;
      }
      if (placed.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Section '${item.id}' is referenced more than once`,
          path,
        });
        continue;
      }
      placed.add(item.id);
      if (!state.has(item.id)) {
        const next = sectionById.get(item.id);
        if (next) {
          state.set(item.id, 1);
          stack.push({ ...next, itemIndex: 0 });
        }
      }
    }
  }
};

const addSheetReferenceIssues = (
  sheet: SheetDocumentForRefinement,
  ctx: z.RefinementCtx,
): void => {
  const sectionIds = new Set<string>();
  const duplicateSectionIds = new Set<string>();
  const sectionById = new Map<
    string,
    {
      readonly index: number;
      readonly section: SheetDocumentForRefinement['sections'][number];
    }
  >();
  for (const [sectionIndex, section] of sheet.sections.entries()) {
    if (sectionIds.has(section.id)) {
      duplicateSectionIds.add(section.id);
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate section id '${section.id}'`,
        path: ['sections', sectionIndex, 'id'],
      });
      continue;
    }
    sectionIds.add(section.id);
    sectionById.set(section.id, { index: sectionIndex, section });
  }

  const symbolIds = new Set<string>();
  for (const [symbolIndex, symbol] of sheet.symbols.entries()) {
    if (symbolIds.has(symbol.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate symbol id '${symbol.id}'`,
        path: ['symbols', symbolIndex, 'id'],
      });
      continue;
    }
    symbolIds.add(symbol.id);
  }

  addRootSectionIssue(sheet, sectionIds, ctx);
  addSectionItemIssues(sheet, sectionIds, symbolIds, ctx);
  addSectionGraphIssues(sheet, sectionById, duplicateSectionIds, ctx);
  addSymbolReferenceIssues(sheet, symbolIds, ctx);

  addSymbolDisplayIssues(
    sheet.symbols.map((symbol, index) => ({
      symbol,
      path: ['symbols', index],
    })),
    ctx,
  );
};

export const SheetDocumentSchema = SheetDocumentBaseSchema.superRefine(
  addSheetReferenceIssues,
);

export type SheetLiteral = z.infer<typeof SheetLiteralSchema>;
export type SheetValueNode = z.infer<typeof SheetValueNodeSchema>;
export type SheetValueTree = z.infer<typeof SheetValueTreeSchema>;
export type SheetSymbol = z.infer<typeof SheetSymbolSchema>;
export type SheetSectionItem = z.infer<typeof SheetSectionItemSchema>;
export type SheetSection = z.infer<typeof SheetSectionSchema>;
export type SheetDocument = z.infer<typeof SheetDocumentSchema>;
