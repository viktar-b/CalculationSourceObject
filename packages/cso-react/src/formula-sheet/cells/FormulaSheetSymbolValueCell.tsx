import type { ReactElement, ReactNode } from 'react';
import {
  FORMULA_SHEET_SYMBOL_VALUE_CELL_BASE_CLASS,
  FORMULA_SHEET_SYMBOL_VALUE_CELL_HEADER_CLASS,
  FORMULA_SHEET_SYMBOL_VALUE_CELL_VALUE_CLASS,
} from '../tokens.ts';

export interface FormulaSheetSymbolValueCellProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly initColumn?: boolean;
}

export const FormulaSheetSymbolValueCell = ({
  children,
  className = '',
  initColumn = false,
}: FormulaSheetSymbolValueCellProps): ReactElement => {
  const variantClass = initColumn
    ? FORMULA_SHEET_SYMBOL_VALUE_CELL_HEADER_CLASS
    : FORMULA_SHEET_SYMBOL_VALUE_CELL_VALUE_CLASS;

  return (
    <div
      className={`${FORMULA_SHEET_SYMBOL_VALUE_CELL_BASE_CLASS} ${variantClass} ${className}`}
    >
      {children}
    </div>
  );
};
