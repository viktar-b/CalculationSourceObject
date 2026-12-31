import type { ReactElement, ReactNode } from 'react';
import { FormulaSheetCommentCell } from './cells/FormulaSheetCommentCell.tsx';
import { FormulaSheetDescriptionCell } from './cells/FormulaSheetDescriptionCell.tsx';
import { FormulaSheetSymbolValueCell } from './cells/FormulaSheetSymbolValueCell.tsx';
import { FormulaSheetUnitCell } from './cells/FormulaSheetUnitCell.tsx';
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

export interface ReportSectionInvocation {
  readonly id: string;
  readonly moduleId: string;
  readonly function: string;
  readonly label: string;
  readonly callIndex: number;
  readonly totalCalls: number;
}

export function ReportSection({
  id,
  anchorId,
  sectionNumber,
  title,
  note,
  invocation,
  placement,
  depth = 0,
  constantsBand = false,
  children,
}: {
  id: string;
  anchorId?: string;
  sectionNumber?: string;
  title: string;
  note?: string;
  invocation?: ReportSectionInvocation;
  placement?: string;
  depth?: number;
  constantsBand?: boolean;
  children: ReactNode;
}) {
  const normalizedDepth = Number.isFinite(depth)
    ? Math.max(0, Math.floor(depth))
    : 0;
  const level = Math.min(6, 2 + normalizedDepth);
  const HeadingTag = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  const headingLabel = sectionNumber ? (
    <>
      <span className="cso-section-number">{sectionNumber}</span>{' '}
      <span className="cso-section-title">{title}</span>
    </>
  ) : note ? (
    <span className="cso-section-title">{title}</span>
  ) : (
    title
  );
  return (
    <section
      id={anchorId}
      data-section-id={id}
      data-invocation-id={invocation?.id}
      data-invocation-module={invocation?.moduleId}
      className="cso-section"
    >
      <HeadingTag
        data-source-placement={placement}
        data-section-depth={normalizedDepth}
        data-section-number={sectionNumber}
        data-constants-band={constantsBand || undefined}
        data-invocation-id={invocation?.id}
        data-invocation-module={invocation?.moduleId}
        data-invocation-label={invocation?.label}
        className="cso-section-heading"
      >
        {headingLabel}
        {note ? <span className="cso-section-note">{note}</span> : null}
      </HeadingTag>
      {invocation ? (
        <div
          className="cso-section-fn-bar"
          data-cso-invocation-bar={invocation.id}
          data-cso-invocation-module={invocation.moduleId}
        >
          <span className="cso-section-fn-glyph" aria-hidden="true">
            f(x)
          </span>
          <span
            className="cso-section-fn"
            data-cso-invocation-link={invocation.id}
            data-cso-invocation-module={invocation.moduleId}
            title={`${invocation.moduleId}::${invocation.function}`}
          >
            <span className="cso-section-fn-label">{invocation.label}</span>
            {invocation.totalCalls > 1 ? (
              <span className="cso-section-fn-index">
                {invocation.callIndex}/{invocation.totalCalls}
              </span>
            ) : null}
          </span>
          <span
            className="cso-section-fn-inspect"
            data-cso-invocation-trigger={invocation.id}
            data-cso-invocation-module={invocation.moduleId}
          >
            · inspect
          </span>
        </div>
      ) : null}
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

export function ReportQuantityHeader(): ReactElement {
  return (
    <div
      className="cso-quantity-header flex min-w-0 border-t border-slate-300"
      aria-hidden="true"
    >
      <FormulaSheetDescriptionCell className="cso-quantity-description">
        Quantity
      </FormulaSheetDescriptionCell>
      <FormulaSheetSymbolValueCell
        initColumn={true}
        className="cso-quantity-symbol-value"
      >
        Symbol = Value
      </FormulaSheetSymbolValueCell>
      <FormulaSheetUnitCell initColumn={true} className="cso-quantity-unit">
        Unit
      </FormulaSheetUnitCell>
      <FormulaSheetCommentCell className="cso-quantity-comment">
        Notes
      </FormulaSheetCommentCell>
    </div>
  );
}

export function ReportQuantity({
  anchorId,
  placement,
  formula,
  children,
  ...rowProps
}: Pick<
  FormulaSheetSymbolRowProps,
  | 'sheet'
  | 'item'
  | 'sheetItemIndex'
  | 'compactBinding'
  | 'role'
  | 'showConstantBadge'
> & {
  anchorId?: string;
  placement?: string;
  formula?: string;
  children?: ReactNode;
}) {
  return (
    <div
      id={anchorId}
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
