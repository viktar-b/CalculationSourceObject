const headerTextClass = 'cso-font-sans text-[12px] text-slate-600';
const valueTextClass = 'cso-font-value text-[15px] tabular-nums';

export const FORMULA_SHEET_ROW_BORDER_CLASS = 'border-t border-slate-300';
export const FORMULA_SHEET_SPACER_CELL_CLASS = 'w-[1%] shrink-0 py-[4px]';
export const FORMULA_SHEET_DESCRIPTION_CELL_CLASS = `flex w-[41%] min-w-0 flex-col justify-start border-r border-slate-200 py-[5px] pl-[2px] pr-[8px] ${headerTextClass}`;
export const FORMULA_SHEET_COMMENT_CELL_CLASS = `flex w-[21.5%] min-w-0 flex-col justify-start py-[5px] pl-[8px] pr-[2px] ${headerTextClass}`;
export const FORMULA_SHEET_SYMBOL_VALUE_CELL_BASE_CLASS =
  'flex w-[27%] min-w-[27%] items-center justify-end overflow-visible border-r border-slate-200';
export const FORMULA_SHEET_SYMBOL_VALUE_CELL_HEADER_CLASS = `px-[8px] py-[4px] ${headerTextClass}`;
export const FORMULA_SHEET_SYMBOL_VALUE_CELL_VALUE_CLASS = `px-[8px] py-[5px] ${valueTextClass}`;
export const FORMULA_SHEET_SYMBOL_CELL_BASE_CLASS =
  'flex w-[12.5%] min-w-[12.5%] items-center justify-end overflow-visible border-r border-slate-200';
export const FORMULA_SHEET_SYMBOL_CELL_HEADER_CLASS = `px-[6px] py-[4px] ${headerTextClass}`;
export const FORMULA_SHEET_SYMBOL_CELL_VALUE_CLASS = `px-[6px] py-[4px] ${valueTextClass}`;
export const FORMULA_SHEET_VALUE_CELL_BASE_CLASS =
  'flex w-[14.5%] items-center justify-end border-r border-slate-200';
export const FORMULA_SHEET_VALUE_CELL_HEADER_CLASS = `px-[6px] py-[4px] ${headerTextClass}`;
export const FORMULA_SHEET_VALUE_CELL_VALUE_CLASS = `px-[6px] py-[4px] ${valueTextClass}`;
export const FORMULA_SHEET_UNIT_CELL_BASE_CLASS =
  'flex w-[10.5%] items-center justify-start overflow-hidden border-r border-slate-200';
export const FORMULA_SHEET_UNIT_CELL_HEADER_CLASS = `px-[8px] py-[4px] ${headerTextClass}`;
export const FORMULA_SHEET_UNIT_CELL_VALUE_CLASS = 'px-[8px] py-[5px]';
