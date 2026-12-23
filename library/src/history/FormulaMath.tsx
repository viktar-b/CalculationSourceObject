import { AsciiMathView } from '@cs-object/react';
import { Fragment, type ReactNode } from 'react';
import { exprEquals, type FormulaExpr, type FormulaSnapshot } from './types.ts';

type DiffTone = 'before' | 'after' | 'neutral';

const PRECEDENCE: Record<string, number> = {
  or: 1,
  and: 2,
  '^': 3,
  '==': 4,
  '!=': 4,
  '<': 5,
  '<=': 5,
  '>': 5,
  '>=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
  '**': 8,
};

const OP_DISPLAY: Record<string, string> = {
  '+': '+',
  '-': '\u2212',
  '*': '\u00b7',
  '<': '<',
  '<=': '\u2264',
  '>': '>',
  '>=': '\u2265',
  '==': '=',
  '!=': '\u2260',
  '^': '\u2295',
};

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) {
    return Math.abs(value) >= 10000
      ? value.toLocaleString('en-US').replaceAll(',', '\u2009')
      : String(value);
  }
  return String(Number(value.toPrecision(10)));
}

function diffClass(tone: DiffTone, changed: boolean): string | undefined {
  if (!changed || tone === 'neutral') return undefined;
  return tone === 'before'
    ? 'cso-fdiff-tok--before'
    : 'cso-fdiff-tok--after';
}

function needsParens(
  child: FormulaExpr,
  parentOp: string,
  side: 'left' | 'right',
): boolean {
  if (child.kind !== 'binop') return false;
  if (parentOp === '/') return false;
  if (child.op === '/') return parentOp === '**';
  const childPrec = PRECEDENCE[child.op] ?? 9;
  const parentPrec = PRECEDENCE[parentOp] ?? 9;
  if (childPrec < parentPrec) return true;
  if (childPrec === parentPrec) {
    if (parentOp === '-' && side === 'right') return true;
    if (parentOp === '**' && side === 'left') return true;
  }
  return false;
}

function renderExpr(
  node: FormulaExpr,
  other: FormulaExpr | undefined,
  tone: DiffTone,
  isRoot = false,
): ReactNode {
  const isDiff = !isRoot && other !== undefined && !exprEquals(node, other);

  if (node.kind === 'num') {
    return (
      <mn className={diffClass(tone, isDiff)}>{formatNum(node.value)}</mn>
    );
  }

  if (node.kind === 'sym') {
    return (
      <mrow className={diffClass(tone, isDiff)}>
        <AsciiMathView expression={node.glyph} />
      </mrow>
    );
  }

  if (node.kind === 'unary') {
    const otherArg =
      other?.kind === 'unary' && other.op === node.op ? other.arg : undefined;
    const highlightWhole =
      !isRoot &&
      other !== undefined &&
      (other.kind !== 'unary' || other.op !== node.op);
    const wrapArg =
      node.arg.kind === 'binop' && (PRECEDENCE[node.arg.op] ?? 9) < 7;
    return (
      <mrow className={diffClass(tone, highlightWhole)}>
        {node.op === 'not' ? (
          <mtext>not&nbsp;</mtext>
        ) : (
          <mo form="prefix">{'\u2212'}</mo>
        )}
        {wrapArg ? <mo>(</mo> : null}
        {renderExpr(node.arg, otherArg, highlightWhole ? 'neutral' : tone)}
        {wrapArg ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'binop') {
    const sameOp = other?.kind === 'binop' && other.op === node.op;
    const highlightWhole = !isRoot && other !== undefined && !sameOp;
    const childTone: DiffTone =
      highlightWhole || (isRoot && !sameOp) ? 'neutral' : tone;
    const otherLeft = sameOp ? other.left : undefined;
    const otherRight = sameOp ? other.right : undefined;

    if (node.op === '/') {
      return (
        <mfrac className={diffClass(tone, highlightWhole)}>
          <mrow>{renderExpr(node.left, otherLeft, childTone)}</mrow>
          <mrow>{renderExpr(node.right, otherRight, childTone)}</mrow>
        </mfrac>
      );
    }

    if (node.op === '**') {
      const wrapBase =
        node.left.kind === 'binop' || node.left.kind === 'unary';
      return (
        <msup className={diffClass(tone, highlightWhole)}>
          <mrow>
            {wrapBase ? <mo>(</mo> : null}
            {renderExpr(node.left, otherLeft, childTone)}
            {wrapBase ? <mo>)</mo> : null}
          </mrow>
          <mrow>{renderExpr(node.right, otherRight, childTone)}</mrow>
        </msup>
      );
    }

    const wrapLeft = needsParens(node.left, node.op, 'left');
    const wrapRight = needsParens(node.right, node.op, 'right');

    return (
      <mrow className={diffClass(tone, highlightWhole)}>
        {wrapLeft ? <mo>(</mo> : null}
        {renderExpr(node.left, otherLeft, childTone)}
        {wrapLeft ? <mo>)</mo> : null}
        {node.op === 'and' || node.op === 'or' ? (
          <mtext>{`\u00a0${node.op}\u00a0`}</mtext>
        ) : (
          <mo lspace="0.2em" rspace="0.2em">
            {OP_DISPLAY[node.op] ?? node.op}
          </mo>
        )}
        {wrapRight ? <mo>(</mo> : null}
        {renderExpr(node.right, otherRight, childTone)}
        {wrapRight ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'call') {
    const sameCall =
      other?.kind === 'call' &&
      other.fn === node.fn &&
      other.args.length === node.args.length;
    const highlightWhole = !isRoot && other !== undefined && !sameCall;
    const childTone: DiffTone =
      highlightWhole || (isRoot && !sameCall) ? 'neutral' : tone;

    if (node.fn === 'sqrt' && node.args[0]) {
      return (
        <msqrt className={diffClass(tone, highlightWhole)}>
          <mrow>
            {renderExpr(
              node.args[0],
              sameCall ? other.args[0] : undefined,
              childTone,
            )}
          </mrow>
        </msqrt>
      );
    }

    if (node.fn === 'abs' && node.args[0]) {
      return (
        <mrow className={diffClass(tone, highlightWhole)}>
          <mo>|</mo>
          {renderExpr(
            node.args[0],
            sameCall ? other.args[0] : undefined,
            childTone,
          )}
          <mo>|</mo>
        </mrow>
      );
    }

    return (
      <mrow className={diffClass(tone, highlightWhole)}>
        <mi mathvariant="normal">{node.fn}</mi>
        <mo>(</mo>
        {node.args.map((arg, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <mo lspace="0" rspace="0.25em">
                ,
              </mo>
            ) : null}
            {renderExpr(
              arg,
              sameCall ? other.args[index] : undefined,
              childTone,
            )}
          </Fragment>
        ))}
        <mo>)</mo>
      </mrow>
    );
  }

  // Piecewise brace (default)
  const sameCond = other?.kind === 'cond';
  const highlightWhole = !isRoot && other !== undefined && !sameCond;
  const childTone: DiffTone =
    highlightWhole || (isRoot && !sameCond) ? 'neutral' : tone;

  return (
    <mrow className={diffClass(tone, highlightWhole)}>
      <mo stretchy="true" fence="true" lspace="0" rspace="0.2em">
        {'{'}
      </mo>
      <mtable className="cso-cnd-table cso-fdiff-cnd-table">
        {node.branches.map((branch, index) => {
          const otherBranch = sameCond ? other.branches[index] : undefined;
          const branchAddedOrRemoved = sameCond && !otherBranch;
          return (
            <mtr
              key={index}
              className={diffClass(childTone, branchAddedOrRemoved)}
            >
              <mtd>
                {renderExpr(
                  branch.value,
                  otherBranch?.value,
                  branchAddedOrRemoved ? 'neutral' : childTone,
                )}
              </mtd>
              <mtd>
                <mrow>
                  <mtext>if&nbsp;</mtext>
                  {renderExpr(
                    branch.condition,
                    otherBranch?.condition,
                    branchAddedOrRemoved ? 'neutral' : childTone,
                  )}
                </mrow>
              </mtd>
            </mtr>
          );
        })}
        <mtr>
          <mtd>
            {renderExpr(
              node.otherwise,
              sameCond ? other.otherwise : undefined,
              childTone,
            )}
          </mtd>
          <mtd>
            <mtext>otherwise</mtext>
          </mtd>
        </mtr>
      </mtable>
    </mrow>
  );
}

export function FormulaMath({
  snapshot,
  other,
  tone,
}: {
  readonly snapshot: FormulaSnapshot;
  readonly other?: FormulaSnapshot;
  readonly tone: DiffTone;
}) {
  const isPredicate =
    snapshot.kind === 'check' || snapshot.kind === 'applicable';

  if (
    !isPredicate &&
    snapshot.conditional === 'table' &&
    snapshot.expr.kind === 'cond'
  ) {
    const cond = snapshot.expr;
    const otherCond = other?.expr.kind === 'cond' ? other.expr : undefined;
    return (
      <div className="cso-lookup-wrap overflow-x-auto">
        <table className="cso-lookup-table">
          <thead>
            <tr>
              <th scope="col" className="cso-lookup-corner">
                Condition
              </th>
              {cond.branches.map((branch, index) => {
                const otherBranch = otherCond?.branches[index];
                return (
                  <th key={index} scope="col">
                    <math className="cso-math cso-math--lookup" display="inline">
                      {renderExpr(branch.condition, otherBranch?.condition, tone)}
                    </math>
                  </th>
                );
              })}
              <th scope="col">otherwise</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="cso-lookup-corner">
                <math className="cso-math cso-math--lookup" display="inline">
                  <AsciiMathView expression={snapshot.glyph} />
                </math>
              </th>
              {cond.branches.map((branch, index) => {
                const otherBranch = otherCond?.branches[index];
                return (
                  <td key={index}>
                    <math className="cso-math cso-math--lookup" display="inline">
                      {renderExpr(branch.value, otherBranch?.value, tone)}
                    </math>
                  </td>
                );
              })}
              <td>
                <math className="cso-math cso-math--lookup" display="inline">
                  {renderExpr(cond.otherwise, otherCond?.otherwise, tone)}
                </math>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  const symbolChanged =
    other !== undefined && other.glyph !== snapshot.glyph;

  return (
    <div className="overflow-x-auto py-0.5">
      <math className="cso-math" display="inline">
        {isPredicate ? (
          <mrow>{renderExpr(snapshot.expr, other?.expr, tone, true)}</mrow>
        ) : (
          <mrow>
            <mrow className={diffClass(tone, symbolChanged)}>
              <AsciiMathView expression={snapshot.glyph} />
            </mrow>
            <mo form="infix" lspace="0.28em" rspace="0.28em">
              =
            </mo>
            {renderExpr(snapshot.expr, other?.expr, tone, true)}
          </mrow>
        )}
      </math>
    </div>
  );
}

export function UnitBadge({
  unit,
  highlightTone,
}: {
  readonly unit: string;
  readonly highlightTone?: DiffTone;
}) {
  if (!unit) return null;
  const toneCls =
    highlightTone === 'before'
      ? 'bg-rose-200/80 text-rose-900 border-rose-300'
      : highlightTone === 'after'
        ? 'bg-emerald-200/80 text-emerald-900 border-emerald-300'
        : 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] ${toneCls}`}
    >
      <math className="cso-math cso-math--unit" display="inline">
        <AsciiMathView expression={unit} />
      </math>
    </span>
  );
}
