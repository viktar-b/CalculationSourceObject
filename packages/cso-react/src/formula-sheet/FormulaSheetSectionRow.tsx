import type { SheetSection } from '@cs-object/core';
import type { ReactElement } from 'react';
import { FormulaSheetItemIndex } from './FormulaSheetItemIndex.tsx';
import type { FormulaSheetRowProps } from './FormulaSheetRowProps.ts';

export interface FormulaSheetSectionRowProps
  extends FormulaSheetRowProps<SheetSection> {
  readonly depth?: number;
}

export const FormulaSheetSectionRow = ({
  sheetItemIndex,
  item: section,
  depth = 0,
}: FormulaSheetSectionRowProps): ReactElement => {
  const normalizedDepth = Number.isFinite(depth)
    ? Math.max(0, Math.floor(depth))
    : 0;
  return (
    <div className="flex flex-col">
      <div
        data-section-depth={normalizedDepth}
        className="block flex-1 border-t border-gray-300 px-[3mm] py-[5px] font-['Plus_Jakarta_Sans'] text-[13px] font-semibold text-black/80 md:px-0"
      >
        <span>
          <FormulaSheetItemIndex index={sheetItemIndex} />{' '}
          {section.title || 'Untitled Section'}
        </span>
      </div>
    </div>
  );
};
