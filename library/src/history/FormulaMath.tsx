import { AsciiMathView } from '@cs-object/react';
import { Fragment, type ReactNode } from 'react';
import { exprEquals, type FormulaExpr, type FormulaSnapshot } from './types.ts';

export type DiffTone = 'before' | 'after' | 'neutral';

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

export function formatMathNum(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) {
    return Math.abs(value) >= 10000
      ? value.toLocaleString('en-US').replaceAll(',', '\u2009')
      : String(value);
  }
  return String(Number(value.toPrecision(10)));
}

export function diffTokenClass(
  tone: DiffTone,
  changed: boolean,
): string | undefined {
  if (!changed || tone === 'neutral') return undefined;
  return tone === 'before'
    ? 'cso-fdiff-tok--before'
    : 'cso-fdiff-tok--after';
}

function flattenAssoc(node: FormulaExpr, op: '*' | '+'): FormulaExpr[] {
  if (node.kind === 'binop' && node.op === op) {
    return [...flattenAssoc(node.left, op), ...flattenAssoc(node.right, op)];
  }
  return [node];
}

function exprKey(node: FormulaExpr): string {
  switch (node.kind) {
    case 'num':
      return `N:${Number(node.value.toPrecision(12))}`;
    case 'sym':
      return `S:${node.glyph}`;
    case 'unary':
      return `U:${node.op}(${exprKey(node.arg)})`;
    case 'binop': {
      if (node.op === '*' || node.op === '+') {
        const parts = flattenAssoc(node, node.op).map(exprKey).sort();
        return `B:${node.op}(${parts.join(',')})`;
      }
      return `B:${node.op}(${exprKey(node.left)},${exprKey(node.right)})`;
    }
    case 'call':
      return `C:${node.fn}(${node.args.map(exprKey).join(',')})`;
    case 'cond': {
      const br = node.branches
        .map((b) => `${exprKey(b.condition)}?${exprKey(b.value)}`)
        .join(';');
      return `IF:${br}|${exprKey(node.otherwise)}`;
    }
  }
}

function bagKey(node: FormulaExpr, parentOp?: string): string {
  return node.kind === 'num' ? `${parentOp ?? ''}:${exprKey(node)}` : exprKey(node);
}

function addToBag(
  node: FormulaExpr,
  bag: Map<string, number>,
  parentOp?: string,
): void {
  const k = bagKey(node, parentOp);
  bag.set(k, (bag.get(k) ?? 0) + 1);
  if (node.kind === 'unary') {
    addToBag(node.arg, bag, node.op);
  } else if (node.kind === 'binop') {
    if (node.op === '*' || node.op === '+') {
      for (const term of flattenAssoc(node, node.op)) {
        addToBag(term, bag, node.op);
      }
    } else {
      addToBag(node.left, bag, node.op);
      addToBag(node.right, bag, node.op);
    }
  } else if (node.kind === 'call') {
    for (const arg of node.args) {
      addToBag(arg, bag, node.fn);
    }
  } else if (node.kind === 'cond') {
    for (const br of node.branches) {
      addToBag(br.condition, bag, 'cond');
      addToBag(br.value, bag, 'cond');
    }
    addToBag(node.otherwise, bag, 'cond');
  }
}

function buildBag(expr: FormulaExpr): Map<string, number> {
  const bag = new Map<string, number>();
  addToBag(expr, bag);
  return bag;
}

function hasBagHit(
  node: FormulaExpr,
  bag: Map<string, number>,
  parentOp?: string,
): boolean {
  if ((bag.get(bagKey(node, parentOp)) ?? 0) > 0) return true;
  if (node.kind === 'unary') return hasBagHit(node.arg, bag, node.op);
  if (node.kind === 'binop') {
    return (
      hasBagHit(node.left, bag, node.op) || hasBagHit(node.right, bag, node.op)
    );
  }
  if (node.kind === 'call') {
    return node.args.some((arg) => hasBagHit(arg, bag, node.fn));
  }
  if (node.kind === 'cond') {
    return (
      node.branches.some(
        (br) =>
          hasBagHit(br.condition, bag, 'cond') ||
          hasBagHit(br.value, bag, 'cond'),
      ) || hasBagHit(node.otherwise, bag, 'cond')
    );
  }
  return false;
}

function consumeBag(
  node: FormulaExpr,
  bag: Map<string, number>,
  parentOp?: string,
): boolean {
  const k = bagKey(node, parentOp);
  const count = bag.get(k) ?? 0;
  if (count <= 0) return false;
  bag.set(k, count - 1);
  return true;
}

function overlapScore(a: FormulaExpr, b: FormulaExpr): number {
  if (exprEquals(a, b)) return 1000;
  const bag = buildBag(b);
  let score = 0;
  const walk = (n: FormulaExpr, pOp?: string) => {
    const k = bagKey(n, pOp);
    const cnt = bag.get(k) ?? 0;
    if (cnt > 0) {
      bag.set(k, cnt - 1);
      score += n.kind === 'sym' || n.kind === 'num' ? 1 : 3;
      return;
    }
    if (n.kind === 'unary') walk(n.arg, n.op);
    else if (n.kind === 'binop') {
      walk(n.left, n.op);
      walk(n.right, n.op);
    } else if (n.kind === 'call') {
      for (const arg of n.args) walk(arg, n.fn);
    }
  };
  walk(a);
  return score;
}

function bestMatchingCondTarget(
  cond: Extract<FormulaExpr, { kind: 'cond' }>,
  nonCond: FormulaExpr,
): { readonly index: number; readonly expr: FormulaExpr } {
  // index === cond.branches.length represents `otherwise`
  let bestIdx = cond.branches.length;
  let bestExpr = cond.otherwise;
  let bestScore = overlapScore(cond.otherwise, nonCond);
  cond.branches.forEach((br, idx) => {
    const sc = overlapScore(br.value, nonCond);
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = idx;
      bestExpr = br.value;
    }
  });
  return { index: bestIdx, expr: bestExpr };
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

function renderOperator(op: string, cls?: string): ReactNode {
  if (op === 'and' || op === 'or') {
    return <mtext className={cls}>{`\u00a0${op}\u00a0`}</mtext>;
  }
  return (
    <mo className={cls} lspace="0.2em" rspace="0.2em">
      {OP_DISPLAY[op] ?? op}
    </mo>
  );
}

function renderBagDiff(
  node: FormulaExpr,
  bag: Map<string, number>,
  tone: DiffTone,
  parentOp?: string,
): ReactNode {
  if (tone === 'neutral') {
    return renderExpr(node, undefined, 'neutral');
  }
  if (consumeBag(node, bag, parentOp)) {
    return renderExpr(node, undefined, 'neutral');
  }
  const hasNestedHit =
    node.kind !== 'num' && node.kind !== 'sym' && hasBagHit(node, bag, parentOp);

  if (!hasNestedHit) {
    return (
      <mrow className={diffTokenClass(tone, true)}>
        {renderExpr(node, undefined, 'neutral')}
      </mrow>
    );
  }

  if (node.kind === 'unary') {
    const wrapArg =
      node.arg.kind === 'binop' && (PRECEDENCE[node.arg.op] ?? 9) < 7;
    return (
      <mrow>
        {node.op === 'not' ? (
          <mtext>not&nbsp;</mtext>
        ) : (
          <mo form="prefix">{'\u2212'}</mo>
        )}
        {wrapArg ? <mo>(</mo> : null}
        {renderBagDiff(node.arg, bag, tone, node.op)}
        {wrapArg ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'binop') {
    if (node.op === '/') {
      return (
        <mfrac>
          <mrow>{renderBagDiff(node.left, bag, tone, '/')}</mrow>
          <mrow>{renderBagDiff(node.right, bag, tone, '/')}</mrow>
        </mfrac>
      );
    }
    if (node.op === '**') {
      const wrapBase =
        node.left.kind === 'binop' || node.left.kind === 'unary';
      return (
        <msup>
          <mrow>
            {wrapBase ? <mo>(</mo> : null}
            {renderBagDiff(node.left, bag, tone, '**')}
            {wrapBase ? <mo>)</mo> : null}
          </mrow>
          <mrow>{renderBagDiff(node.right, bag, tone, '**')}</mrow>
        </msup>
      );
    }
    if (node.op === '*' || node.op === '+') {
      const terms = flattenAssoc(node, node.op);
      return (
        <mrow>
          {terms.map((term, idx) => {
            const wrap = needsParens(term, node.op, idx === 0 ? 'left' : 'right');
            return (
              <Fragment key={idx}>
                {idx > 0 ? renderOperator(node.op) : null}
                {wrap ? <mo>(</mo> : null}
                {renderBagDiff(term, bag, tone, node.op)}
                {wrap ? <mo>)</mo> : null}
              </Fragment>
            );
          })}
        </mrow>
      );
    }

    const wrapLeft = needsParens(node.left, node.op, 'left');
    const wrapRight = needsParens(node.right, node.op, 'right');
    return (
      <mrow>
        {wrapLeft ? <mo>(</mo> : null}
        {renderBagDiff(node.left, bag, tone, node.op)}
        {wrapLeft ? <mo>)</mo> : null}
        {renderOperator(node.op)}
        {wrapRight ? <mo>(</mo> : null}
        {renderBagDiff(node.right, bag, tone, node.op)}
        {wrapRight ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'call') {
    if (node.fn === 'sqrt' && node.args[0]) {
      return (
        <msqrt>
          <mrow>{renderBagDiff(node.args[0], bag, tone, 'sqrt')}</mrow>
        </msqrt>
      );
    }
    if (node.fn === 'abs' && node.args[0]) {
      return (
        <mrow>
          <mo>|</mo>
          {renderBagDiff(node.args[0], bag, tone, 'abs')}
          <mo>|</mo>
        </mrow>
      );
    }
    return (
      <mrow>
        <mi mathvariant="normal">{node.fn}</mi>
        <mo>(</mo>
        {node.args.map((arg, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <mo lspace="0" rspace="0.25em">
                ,
              </mo>
            ) : null}
            {renderBagDiff(arg, bag, tone, node.fn)}
          </Fragment>
        ))}
        <mo>)</mo>
      </mrow>
    );
  }

  return renderExpr(node, undefined, 'neutral');
}

function renderAssocDiff(
  node: Extract<FormulaExpr, { kind: 'binop' }>,
  other: Extract<FormulaExpr, { kind: 'binop' }>,
  op: '*' | '+',
  tone: DiffTone,
): ReactNode {
  const leftTerms = flattenAssoc(node, op);
  const rightTerms = flattenAssoc(other, op);
  const usedRight = new Array<boolean>(rightTerms.length).fill(false);
  const matchedOther: (FormulaExpr | undefined)[] = new Array(
    leftTerms.length,
  ).fill(undefined);

  // Pass 1: exact structural matches (order-independent)
  const rightKeys = rightTerms.map(exprKey);
  leftTerms.forEach((term, i) => {
    const tk = exprKey(term);
    const j = rightKeys.findIndex((rk, idx) => !usedRight[idx] && rk === tk);
    if (j !== -1) {
      usedRight[j] = true;
      matchedOther[i] = rightTerms[j];
    }
  });

  // Pass 2: pair remaining unmatched terms by best overlap (or 1-to-1)
  const remLeft = leftTerms
    .map((_, i) => i)
    .filter((i) => matchedOther[i] === undefined);
  const remRight = rightTerms
    .map((_, j) => j)
    .filter((j) => !usedRight[j]);

  for (const li of remLeft) {
    const leftTerm = leftTerms[li];
    if (!leftTerm) continue;
    let bestJ = -1;
    let bestSc = 0;
    for (const rj of remRight) {
      if (usedRight[rj]) continue;
      const rightTerm = rightTerms[rj];
      if (!rightTerm) continue;
      const sc = overlapScore(leftTerm, rightTerm);
      if (sc > bestSc) {
        bestSc = sc;
        bestJ = rj;
      }
    }
    if (bestJ !== -1) {
      usedRight[bestJ] = true;
      matchedOther[li] = rightTerms[bestJ];
    }
  }

  return (
    <mrow>
      {leftTerms.map((term, idx) => {
        const pair = matchedOther[idx];
        const wrap = needsParens(term, op, idx === 0 ? 'left' : 'right');
        const rendered =
          pair !== undefined ? (
            renderExpr(term, pair, tone)
          ) : (
            <mrow className={diffTokenClass(tone, true)}>
              {renderExpr(term, undefined, 'neutral')}
            </mrow>
          );
        return (
          <Fragment key={idx}>
            {idx > 0 ? renderOperator(op) : null}
            {wrap ? <mo>(</mo> : null}
            {rendered}
            {wrap ? <mo>)</mo> : null}
          </Fragment>
        );
      })}
    </mrow>
  );
}

function renderExpr(
  node: FormulaExpr,
  other: FormulaExpr | undefined,
  tone: DiffTone,
  isRoot = false,
): ReactNode {
  if (tone !== 'neutral' && other !== undefined && exprEquals(node, other)) {
    return renderExpr(node, undefined, 'neutral');
  }

  // Non-cond diffed against cond: compare against the closest branch of `other`
  if (
    tone !== 'neutral' &&
    node.kind !== 'cond' &&
    other?.kind === 'cond'
  ) {
    const best = bestMatchingCondTarget(other, node);
    return renderExpr(node, best.expr, tone, isRoot);
  }

  const isDiff = !isRoot && other !== undefined && !exprEquals(node, other);

  if (node.kind === 'num') {
    return (
      <mn className={diffTokenClass(tone, isDiff || (isRoot && other !== undefined))}>
        {formatMathNum(node.value)}
      </mn>
    );
  }

  if (node.kind === 'sym') {
    return (
      <mrow className={diffTokenClass(tone, isDiff || (isRoot && other !== undefined))}>
        <AsciiMathView expression={node.glyph} />
      </mrow>
    );
  }

  if (node.kind === 'unary') {
    const sameUnary = other?.kind === 'unary' && other.op === node.op;
    if (tone !== 'neutral' && other !== undefined && !sameUnary) {
      return renderBagDiff(node, buildBag(other), tone);
    }
    const wrapArg =
      node.arg.kind === 'binop' && (PRECEDENCE[node.arg.op] ?? 9) < 7;
    return (
      <mrow>
        {node.op === 'not' ? (
          <mtext>not&nbsp;</mtext>
        ) : (
          <mo form="prefix">{'\u2212'}</mo>
        )}
        {wrapArg ? <mo>(</mo> : null}
        {renderExpr(node.arg, sameUnary ? other.arg : undefined, tone)}
        {wrapArg ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'binop') {
    const sameOp = other?.kind === 'binop' && other.op === node.op;

    if (tone !== 'neutral' && sameOp && (node.op === '*' || node.op === '+')) {
      return renderAssocDiff(node, other, node.op, tone);
    }

    if (tone !== 'neutral' && other !== undefined && !sameOp) {
      return renderBagDiff(node, buildBag(other), tone);
    }

    const otherLeft = sameOp ? other.left : undefined;
    const otherRight = sameOp ? other.right : undefined;

    if (node.op === '/') {
      return (
        <mfrac>
          <mrow>{renderExpr(node.left, otherLeft, tone)}</mrow>
          <mrow>{renderExpr(node.right, otherRight, tone)}</mrow>
        </mfrac>
      );
    }

    if (node.op === '**') {
      const wrapBase =
        node.left.kind === 'binop' || node.left.kind === 'unary';
      return (
        <msup>
          <mrow>
            {wrapBase ? <mo>(</mo> : null}
            {renderExpr(node.left, otherLeft, tone)}
            {wrapBase ? <mo>)</mo> : null}
          </mrow>
          <mrow>{renderExpr(node.right, otherRight, tone)}</mrow>
        </msup>
      );
    }

    const wrapLeft = needsParens(node.left, node.op, 'left');
    const wrapRight = needsParens(node.right, node.op, 'right');

    return (
      <mrow>
        {wrapLeft ? <mo>(</mo> : null}
        {renderExpr(node.left, otherLeft, tone)}
        {wrapLeft ? <mo>)</mo> : null}
        {renderOperator(node.op)}
        {wrapRight ? <mo>(</mo> : null}
        {renderExpr(node.right, otherRight, tone)}
        {wrapRight ? <mo>)</mo> : null}
      </mrow>
    );
  }

  if (node.kind === 'call') {
    const sameCall =
      other?.kind === 'call' &&
      other.fn === node.fn &&
      other.args.length === node.args.length;

    if (tone !== 'neutral' && other !== undefined && !sameCall) {
      return renderBagDiff(node, buildBag(other), tone);
    }

    if (node.fn === 'sqrt' && node.args[0]) {
      return (
        <msqrt>
          <mrow>
            {renderExpr(node.args[0], sameCall ? other.args[0] : undefined, tone)}
          </mrow>
        </msqrt>
      );
    }

    if (node.fn === 'abs' && node.args[0]) {
      return (
        <mrow>
          <mo>|</mo>
          {renderExpr(node.args[0], sameCall ? other.args[0] : undefined, tone)}
          <mo>|</mo>
        </mrow>
      );
    }

    return (
      <mrow>
        <mi mathvariant="normal">{node.fn}</mi>
        <mo>(</mo>
        {node.args.map((arg, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <mo lspace="0" rspace="0.25em">
                ,
              </mo>
            ) : null}
            {renderExpr(arg, sameCall ? other.args[index] : undefined, tone)}
          </Fragment>
        ))}
        <mo>)</mo>
      </mrow>
    );
  }

  // Piecewise brace (default)
  const sameCond = other?.kind === 'cond';
  const nonCondMatch =
    tone !== 'neutral' && other !== undefined && !sameCond
      ? bestMatchingCondTarget(node, other)
      : undefined;

  return (
    <mrow>
      <mo stretchy="true" fence="true" lspace="0" rspace="0.2em">
        {'{'}
      </mo>
      <mtable className="cso-cnd-table cso-fdiff-cnd-table">
        {node.branches.map((branch, index) => {
          if (nonCondMatch !== undefined) {
            const isMatchedBranch = nonCondMatch.index === index;
            return (
              <mtr
                key={index}
                className={diffTokenClass(tone, !isMatchedBranch)}
              >
                <mtd>
                  {isMatchedBranch
                    ? renderExpr(branch.value, other, tone)
                    : renderExpr(branch.value, undefined, 'neutral')}
                </mtd>
                <mtd>
                  <mrow className={diffTokenClass(tone, isMatchedBranch)}>
                    <mtext>if&nbsp;</mtext>
                    {renderExpr(branch.condition, undefined, 'neutral')}
                  </mrow>
                </mtd>
              </mtr>
            );
          }
          const otherBranch = sameCond ? other.branches[index] : undefined;
          const branchAddedOrRemoved = sameCond && !otherBranch;
          return (
            <mtr
              key={index}
              className={diffTokenClass(tone, branchAddedOrRemoved)}
            >
              <mtd>
                {renderExpr(
                  branch.value,
                  otherBranch?.value,
                  branchAddedOrRemoved ? 'neutral' : tone,
                )}
              </mtd>
              <mtd>
                <mrow>
                  <mtext>if&nbsp;</mtext>
                  {renderExpr(
                    branch.condition,
                    otherBranch?.condition,
                    branchAddedOrRemoved ? 'neutral' : tone,
                  )}
                </mrow>
              </mtd>
            </mtr>
          );
        })}
        <mtr
          className={
            nonCondMatch !== undefined &&
            nonCondMatch.index !== node.branches.length
              ? diffTokenClass(tone, true)
              : undefined
          }
        >
          <mtd>
            {nonCondMatch !== undefined
              ? nonCondMatch.index === node.branches.length
                ? renderExpr(node.otherwise, other, tone)
                : renderExpr(node.otherwise, undefined, 'neutral')
              : renderExpr(
                  node.otherwise,
                  sameCond ? other.otherwise : undefined,
                  tone,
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
  if (!snapshot.expr) return null;

  const isPredicate =
    snapshot.kind === 'check' ||
    snapshot.kind === 'applicable' ||
    snapshot.kind === 'constraint';

  if (
    !isPredicate &&
    snapshot.conditional === 'table' &&
    snapshot.expr.kind === 'cond'
  ) {
    const cond = snapshot.expr;
    const otherCond = other?.expr?.kind === 'cond' ? other.expr : undefined;
    const nonCondMatch =
      tone !== 'neutral' && other?.expr && !otherCond
        ? bestMatchingCondTarget(cond, other.expr)
        : undefined;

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
                const isNewBranch =
                  (otherCond !== undefined && !otherBranch) ||
                  nonCondMatch !== undefined;
                return (
                  <th
                    key={index}
                    scope="col"
                    className={
                      isNewBranch ? diffTokenClass(tone, true) : undefined
                    }
                  >
                    <math className="cso-math cso-math--lookup" display="inline">
                      {renderExpr(
                        branch.condition,
                        otherBranch?.condition,
                        isNewBranch ? 'neutral' : tone,
                      )}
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
                if (nonCondMatch !== undefined) {
                  const isMatch = nonCondMatch.index === index;
                  return (
                    <td
                      key={index}
                      className={
                        !isMatch ? diffTokenClass(tone, true) : undefined
                      }
                    >
                      <math className="cso-math cso-math--lookup" display="inline">
                        {isMatch
                          ? renderExpr(branch.value, other?.expr, tone)
                          : renderExpr(branch.value, undefined, 'neutral')}
                      </math>
                    </td>
                  );
                }
                const isNewBranch = otherCond !== undefined && !otherBranch;
                return (
                  <td
                    key={index}
                    className={
                      isNewBranch ? diffTokenClass(tone, true) : undefined
                    }
                  >
                    <math className="cso-math cso-math--lookup" display="inline">
                      {renderExpr(
                        branch.value,
                        otherBranch?.value,
                        isNewBranch ? 'neutral' : tone,
                      )}
                    </math>
                  </td>
                );
              })}
              <td
                className={
                  nonCondMatch !== undefined &&
                  nonCondMatch.index !== cond.branches.length
                    ? diffTokenClass(tone, true)
                    : undefined
                }
              >
                <math className="cso-math cso-math--lookup" display="inline">
                  {nonCondMatch !== undefined
                    ? nonCondMatch.index === cond.branches.length
                      ? renderExpr(cond.otherwise, other?.expr, tone)
                      : renderExpr(cond.otherwise, undefined, 'neutral')
                    : renderExpr(cond.otherwise, otherCond?.otherwise, tone)}
                </math>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  const symbolChanged = other !== undefined && other.glyph !== snapshot.glyph;

  return (
    <div className="overflow-x-auto py-0.5">
      <math className="cso-math" display="inline">
        {isPredicate ? (
          <mrow>{renderExpr(snapshot.expr, other?.expr, tone, true)}</mrow>
        ) : (
          <mrow>
            <mrow className={diffTokenClass(tone, symbolChanged)}>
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
