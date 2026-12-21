import type { CalculationSourceSymbol } from '../calculation-source/object-schema.ts';
import { convertSourceSymbol } from '../calculation-source/to-sheet.ts';
import type { PreparedDocument } from '../contracts/document.ts';
import { uniqueSectionId } from '../sheet-model/conversion.ts';
import type {
  SheetDocument,
  SheetSection,
  SheetSymbol,
} from '../sheet-model/types.ts';

export interface CreateSheetFromSourceSymbolsOptions {
  readonly id: string;
  readonly title?: string;
  readonly symbols: readonly CalculationSourceSymbol[];
}

/**
 * Directly converts already-validated calculation-source symbols into a
 * `SheetDocument` for mathematical notation rendering without constructing a
 * synthetic `CalculationSourceObject` wrapper.
 */
export function createSheetFromSourceSymbols(
  options: CreateSheetFromSourceSymbolsOptions,
): SheetDocument {
  const title = options.title || options.id;
  const symbols = options.symbols.map(convertSourceSymbol);
  return {
    id: options.id,
    title,
    rootSectionId: options.id,
    sections: [
      {
        id: options.id,
        title,
        items: symbols.map((symbol) => ({ kind: 'symbol', id: symbol.id })),
      },
    ],
    symbols,
  };
}

/**
 * Directly builds the mathematical notation `SheetDocument` backing a
 * validated `PreparedDocument` without routing through a synthetic
 * `CalculationSourceObject` round-trip.
 */
export function createSheetFromPreparedDocument(
  document: PreparedDocument,
): SheetDocument {
  const sourceSymbolsById = new Map<string, CalculationSourceSymbol>();
  for (const section of document.sections) {
    for (const item of section.items) {
      if (item.kind === 'symbol') {
        sourceSymbolsById.set(item.symbol.id, item.symbol);
      }
    }
  }
  for (const symbol of document.detachedSymbols) {
    sourceSymbolsById.set(symbol.id, symbol);
  }

  const convertedSections: SheetSection[] = document.sections.map(
    (section): SheetSection => ({
      id: section.id,
      title: section.title,
      items: section.items.flatMap((item): SheetSection['items'] => {
        if (item.kind === 'externalCall') {
          return [...item.call.inputs, ...item.call.outputs].map(
            (quantity) => ({
              kind: 'symbol',
              id: quantity.symbolId,
            }),
          );
        }
        if (item.kind === 'section') {
          return [{ kind: 'section', id: item.id }];
        }
        if (item.kind === 'symbol') {
          return [{ kind: 'symbol', id: item.symbol.id }];
        }
        if (item.kind === 'symbolRef') {
          return [{ kind: 'symbol', id: item.id }];
        }
        return [];
      }),
    }),
  );

  let rootSectionId: string;
  let sections: SheetSection[];
  if (document.rootSectionIds.length === 1) {
    rootSectionId = document.rootSectionIds[0] ?? 'prepared-math';
    sections = convertedSections;
  } else {
    rootSectionId = uniqueSectionId(
      'prepared-math-root-section',
      new Set(convertedSections.map((section) => section.id)),
    );
    sections = [
      {
        id: rootSectionId,
        title: document.title,
        items: document.rootSectionIds.map((id) => ({ kind: 'section', id })),
      },
      ...convertedSections,
    ];
  }

  const includedById = new Map<string, SheetSymbol>();
  const pendingIds: string[] = convertedSections.flatMap((section) =>
    section.items.flatMap((item) => (item.kind === 'symbol' ? [item.id] : [])),
  );
  let pendingIndex = 0;
  while (pendingIndex < pendingIds.length) {
    const symbolId = pendingIds[pendingIndex];
    pendingIndex += 1;
    if (!symbolId || includedById.has(symbolId)) {
      continue;
    }
    const symbol = sourceSymbolsById.get(symbolId);
    if (!symbol) {
      continue;
    }
    includedById.set(symbolId, convertSourceSymbol(symbol));
    for (const node of symbol.valueTree.nodes) {
      if (node.mode === 'SYMBOL' && node.symbol) {
        pendingIds.push(node.symbol.id);
      }
    }
  }

  return {
    id: 'prepared-math',
    title: document.title,
    rootSectionId,
    sections,
    symbols: [...includedById.values()],
  };
}
