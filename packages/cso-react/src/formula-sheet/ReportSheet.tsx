import type { ReactNode } from 'react';
import {
  FormulaSheetSymbolRow,
  type FormulaSheetSymbolRowProps,
} from './FormulaSheetSymbolRow.tsx';

export function ReportSheet({
  title,
  prepared,
  headerNote,
  children,
}: {
  title: string;
  prepared?: boolean;
  headerNote?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      data-formula-sheet="true"
      data-prepared-document={prepared || undefined}
      className="cso-document"
    >
      <header className="cso-document-header">
        <h1>{title}</h1>
        {headerNote}
      </header>
      {children}
    </article>
  );
}

export function ReportSection({
  id,
  title,
  placement,
  children,
}: {
  id: string;
  title: string;
  placement?: string;
  children: ReactNode;
}) {
  return (
    <section data-section-id={id} className="cso-section">
      <h2 data-source-placement={placement} className="cso-section-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function ReportText({
  placement,
  children,
}: {
  placement?: string;
  children: ReactNode;
}) {
  return (
    <div data-source-placement={placement} className="cso-text">
      {children}
    </div>
  );
}

export function ReportQuantity({
  placement,
  formula,
  children,
  ...rowProps
}: Pick<FormulaSheetSymbolRowProps, 'sheet' | 'item' | 'sheetItemIndex'> & {
  placement?: string;
  formula?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-source-placement={placement}
      data-symbol-id={rowProps.item.id}
      data-formula={formula}
      className="cso-symbol-placement"
    >
      {children}
      <FormulaSheetSymbolRow {...rowProps} />
    </div>
  );
}
