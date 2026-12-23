export const REPOSITORY_URL =
  'https://github.com/viktar-b/CalculationSourceObject';

export type FormulaExpr =
  | { readonly kind: 'num'; readonly value: number }
  | { readonly kind: 'sym'; readonly glyph: string; readonly name: string }
  | {
      readonly kind: 'unary';
      readonly op: '-' | 'not';
      readonly arg: FormulaExpr;
    }
  | {
      readonly kind: 'binop';
      readonly op: string;
      readonly left: FormulaExpr;
      readonly right: FormulaExpr;
    }
  | {
      readonly kind: 'call';
      readonly fn: string;
      readonly args: readonly FormulaExpr[];
    }
  | {
      readonly kind: 'cond';
      readonly branches: ReadonlyArray<{
        readonly condition: FormulaExpr;
        readonly value: FormulaExpr;
      }>;
      readonly otherwise: FormulaExpr;
    };

export interface FormulaBounds {
  readonly gt?: number;
  readonly ge?: number;
  readonly lt?: number;
  readonly le?: number;
  readonly reason?: string;
}

export interface FormulaChoice {
  readonly value: number;
  readonly label: string;
}

export type CalculationItemKind =
  | 'input'
  | 'constant'
  | 'formula'
  | 'check'
  | 'applicable'
  | 'constraint';

export interface FormulaSnapshot {
  readonly key: string;
  readonly symbolId: string;
  readonly kind: CalculationItemKind;
  readonly glyph: string;
  readonly description: string;
  readonly unit: string;
  readonly comment: string;
  readonly sectionTitle: string;
  readonly conditional: 'brace' | 'table';
  readonly expr?: FormulaExpr;
  readonly bounds?: FormulaBounds;
  readonly choices?: readonly FormulaChoice[];
}

export interface FormulaChangeEntry {
  readonly status: 'added' | 'modified' | 'removed';
  readonly key: string;
  readonly changedAspects: readonly string[];
  readonly before?: FormulaSnapshot;
  readonly after?: FormulaSnapshot;
}

export interface FormulaCommitEntry {
  readonly sha: string;
  readonly shortSha: string;
  readonly date: string;
  readonly author: string;
  readonly subject: string;
  readonly prNumber?: number;
  readonly addedCount: number;
  readonly modifiedCount: number;
  readonly removedCount: number;
  readonly changes: readonly FormulaChangeEntry[];
}

export interface BranchFormulaDiff {
  readonly baseRef: string;
  readonly addedCount: number;
  readonly modifiedCount: number;
  readonly removedCount: number;
  readonly changes: readonly FormulaChangeEntry[];
}

export interface CalcHistoryPayload {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly source: string;
  readonly headSha: string;
  readonly headShortSha: string;
  readonly branchName: string;
  readonly shallow: boolean;
  readonly branchDiff?: BranchFormulaDiff;
  readonly commits: readonly FormulaCommitEntry[];
}

export interface HistoryIndexReport {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly source: string;
  readonly revisionCount: number;
  readonly hasBranchDiff: boolean;
  readonly branchChangeCount?: number;
  readonly latestCommit?: {
    readonly sha: string;
    readonly shortSha: string;
    readonly date: string;
    readonly subject: string;
    readonly addedCount: number;
    readonly modifiedCount: number;
    readonly removedCount: number;
    readonly prNumber?: number;
  };
}

export interface HistoryIndexPayload {
  readonly generatedAt: string;
  readonly headSha: string;
  readonly headShortSha: string;
  readonly branchName: string;
  readonly baseRef?: string;
  readonly shallow: boolean;
  readonly reports: readonly HistoryIndexReport[];
}

export function githubCommitUrl(sha: string): string {
  return `${REPOSITORY_URL}/commit/${encodeURIComponent(sha)}`;
}

export function githubPrUrl(prNumber: number): string {
  return `${REPOSITORY_URL}/pull/${prNumber}`;
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function exprEquals(
  a: FormulaExpr | undefined,
  b: FormulaExpr | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'num':
      return b.kind === 'num' && Math.abs(a.value - b.value) <= 1e-12;
    case 'sym':
      return b.kind === 'sym' && a.glyph === b.glyph;
    case 'unary':
      return b.kind === 'unary' && a.op === b.op && exprEquals(a.arg, b.arg);
    case 'binop':
      return (
        b.kind === 'binop' &&
        a.op === b.op &&
        exprEquals(a.left, b.left) &&
        exprEquals(a.right, b.right)
      );
    case 'call':
      return (
        b.kind === 'call' &&
        a.fn === b.fn &&
        a.args.length === b.args.length &&
        a.args.every((arg, i) => exprEquals(arg, b.args[i]))
      );
    case 'cond':
      return (
        b.kind === 'cond' &&
        a.branches.length === b.branches.length &&
        a.branches.every(
          (br, i) =>
            exprEquals(br.condition, b.branches[i]?.condition) &&
            exprEquals(br.value, b.branches[i]?.value),
        ) &&
        exprEquals(a.otherwise, b.otherwise)
      );
  }
}

export function boundsEquals(
  a: FormulaBounds | undefined,
  b: FormulaBounds | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.gt === b.gt &&
    a.ge === b.ge &&
    a.lt === b.lt &&
    a.le === b.le &&
    (a.reason ?? '') === (b.reason ?? '')
  );
}
