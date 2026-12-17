import type { ReactElement, ReactNode } from 'react';
import { FormulaSheetCommentCell } from './cells/FormulaSheetCommentCell.tsx';
import { FormulaSheetDescriptionCell } from './cells/FormulaSheetDescriptionCell.tsx';
import { FormulaSheetSpacerCell } from './cells/FormulaSheetSpacerCell.tsx';
import { FormulaSheetSymbolCell } from './cells/FormulaSheetSymbolCell.tsx';
import { FormulaSheetUnitCell } from './cells/FormulaSheetUnitCell.tsx';
import { FormulaSheetValueCell } from './cells/FormulaSheetValueCell.tsx';
import { FormattedProse } from './FormattedProse.tsx';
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
  anchorId,
  title,
  placement,
  depth = 0,
  children,
}: {
  id: string;
  anchorId?: string;
  title: string;
  placement?: string;
  depth?: number;
  children: ReactNode;
}) {
  const level = Math.min(6, 2 + Math.max(0, depth));
  const HeadingTag = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return (
    <section id={anchorId} data-section-id={id} className="cso-section">
      <HeadingTag
        data-source-placement={placement}
        data-section-depth={depth}
        className="cso-section-heading"
      >
        {title}
      </HeadingTag>
      {children}
    </section>
  );
}

export function ReportText({
  placement,
  text,
  children,
}: {
  placement?: string;
  text?: string;
  children?: ReactNode;
}) {
  const prose = text ?? (typeof children === 'string' ? children : undefined);
  const trailing =
    text !== undefined || typeof children !== 'string' ? children : null;
  return (
    <div data-source-placement={placement} className="cso-text">
      {prose !== undefined ? (
        <FormattedProse text={prose} preserveRawText />
      ) : null}
      {trailing}
    </div>
  );
}

export function ReportFigure({
  placement,
  assetSha256,
  methodFigure,
  src,
  alt,
  width,
  caption,
  children,
}: {
  placement?: string;
  assetSha256?: string;
  methodFigure?: string;
  src: string;
  alt: string;
  width?: number | string;
  caption?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <figure
      data-source-placement={placement}
      data-asset-sha256={assetSha256}
      data-method-figure={methodFigure}
      className="cso-figure"
    >
      <img
        src={src}
        alt={alt}
        style={width === undefined ? undefined : { width }}
      />
      {caption ? (
        <figcaption>
          <FormattedProse text={caption} inline />
        </figcaption>
      ) : null}
      {children}
    </figure>
  );
}

export function ReportQuantityHeader({
  noNotes = false,
}: {
  readonly noNotes?: boolean;
}): ReactElement {
  return (
    <div className="cso-quantity-header flex min-w-0" aria-hidden="true">
      <FormulaSheetSpacerCell className="cso-quantity-spacer" />
      <FormulaSheetDescriptionCell className="cso-quantity-description">
        Quantity
      </FormulaSheetDescriptionCell>
      <FormulaSheetSymbolCell initColumn={true}>Symbol</FormulaSheetSymbolCell>
      <FormulaSheetValueCell initColumn={true}>Value</FormulaSheetValueCell>
      <FormulaSheetUnitCell initColumn={true}>Unit</FormulaSheetUnitCell>
      {noNotes ? null : (
        <FormulaSheetCommentCell className="cso-quantity-comment">
          Notes
        </FormulaSheetCommentCell>
      )}
    </div>
  );
}

export function ReportQuantity({
  placement,
  formula,
  children,
  ...rowProps
}: Pick<
  FormulaSheetSymbolRowProps,
  'sheet' | 'item' | 'sheetItemIndex' | 'compactBinding' | 'role'
> & {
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
