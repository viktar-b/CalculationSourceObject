import { FormulaSheetHeader } from './formula-sheet/FormulaSheetHeader.tsx';
import { FormulaSheetItem } from './formula-sheet/FormulaSheetItem.tsx';
import {
  type SheetRenderableItem,
  getRootSectionItems,
} from '@cs-object/core';
import type { SheetDocument } from '@cs-object/core';
import type { ReactElement } from 'react';

export interface FormulaSheetProps {
  sheet: SheetDocument;
}

const getFormulaSheetItemKey = (
  item: SheetRenderableItem,
  sheetItemIndex: number,
): string =>
  `${sheetItemIndex}-${item.kind}-${
    item.kind === 'section' ? item.section.id : item.symbol.id
  }`;

const computeSectionDepths = (
  sheet: SheetDocument,
): ReadonlyMap<string, number> => {
  const sectionsById = new Map(
    sheet.sections.map((section) => [section.id, section]),
  );
  const depths = new Map<string, number>();
  const visit = (sectionId: string, childDepth: number): void => {
    const section = sectionsById.get(sectionId);
    if (!section) return;
    for (const item of section.items) {
      if (item.kind !== 'section' || depths.has(item.id)) continue;
      depths.set(item.id, childDepth);
      visit(item.id, childDepth + 1);
    }
  };
  visit(sheet.rootSectionId, 0);
  return depths;
};

export const FormulaSheet = ({ sheet }: FormulaSheetProps): ReactElement => {
  const sheetItems = getRootSectionItems(sheet);
  const sectionDepths = computeSectionDepths(sheet);

  return (
    <article
      data-formula-sheet="true"
      className="flex min-h-[297mm] w-[210mm] min-w-[210mm] max-w-none flex-col items-stretch border border-gray-300 bg-white p-[5mm] [&_*:focus-visible]:outline-hidden"
    >
      <FormulaSheetHeader />

      {sheetItems.map((item, index) => {
        const sheetItemIndex = index + 1;
        return (
          <FormulaSheetItem
            sheet={sheet}
            key={getFormulaSheetItemKey(item, sheetItemIndex)}
            item={item}
            sheetItemIndex={sheetItemIndex}
            sectionDepth={
              item.kind === 'section'
                ? (sectionDepths.get(item.section.id) ?? 0)
                : undefined
            }
          />
        );
      })}
    </article>
  );
};
