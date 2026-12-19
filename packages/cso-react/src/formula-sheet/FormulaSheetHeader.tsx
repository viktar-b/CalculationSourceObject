import type { ReactElement } from 'react';
import { FormulaSheetCommentCell } from './cells/FormulaSheetCommentCell.tsx';
import { FormulaSheetDescriptionCell } from './cells/FormulaSheetDescriptionCell.tsx';
import { FormulaSheetSymbolValueCell } from './cells/FormulaSheetSymbolValueCell.tsx';
import { FormulaSheetUnitCell } from './cells/FormulaSheetUnitCell.tsx';

export const FormulaSheetHeader = (): ReactElement => (
  <header className="min-w-0">
    <h2 className="text-[18px] font-semibold text-black">Calculations</h2>
    <div className="flex min-w-0 flex-row border-t border-slate-300">
      <FormulaSheetDescriptionCell>Description</FormulaSheetDescriptionCell>
      <FormulaSheetSymbolValueCell initColumn={true}>
        Symbol = Value
      </FormulaSheetSymbolValueCell>
      <FormulaSheetUnitCell initColumn={true}>Unit</FormulaSheetUnitCell>
      <FormulaSheetCommentCell>Comment</FormulaSheetCommentCell>
    </div>
  </header>
);
