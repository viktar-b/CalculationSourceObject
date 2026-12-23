export interface DiffLine {
  readonly kind: 'hunk' | 'context' | 'add' | 'del' | 'meta';
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
}

export interface SplitRow {
  readonly kind: 'hunk' | 'pair';
  readonly header?: string;
  readonly left?: {
    readonly line: number | null;
    readonly kind: 'context' | 'del' | 'empty';
    readonly text: string;
  };
  readonly right?: {
    readonly line: number | null;
    readonly kind: 'context' | 'add' | 'empty';
    readonly text: string;
  };
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedPatch(patch: string): DiffLine[] {
  if (!patch) return [];
  const rawLines = patch.replace(/\r?\n$/, '').split('\n');
  const out: DiffLine[] = [];
  let oldNum = 0;
  let newNum = 0;
  let inHunk = false;

  for (const line of rawLines) {
    if (!inHunk) {
      if (line.startsWith('@@')) {
        inHunk = true;
      } else {
        if (line.startsWith('Binary files ')) {
          out.push({ kind: 'meta', oldLine: null, newLine: null, text: line });
        }
        continue;
      }
    }

    if (line.startsWith('@@')) {
      const match = HUNK_RE.exec(line);
      oldNum = match?.[1] ? Number(match[1]) : 1;
      newNum = match?.[2] ? Number(match[2]) : 1;
      out.push({ kind: 'hunk', oldLine: null, newLine: null, text: line });
      continue;
    }

    if (line.startsWith('+')) {
      out.push({
        kind: 'add',
        oldLine: null,
        newLine: newNum,
        text: line.slice(1),
      });
      newNum += 1;
      continue;
    }

    if (line.startsWith('-')) {
      out.push({
        kind: 'del',
        oldLine: oldNum,
        newLine: null,
        text: line.slice(1),
      });
      oldNum += 1;
      continue;
    }

    if (line.startsWith('\\')) {
      out.push({ kind: 'meta', oldLine: null, newLine: null, text: line });
      continue;
    }

    out.push({
      kind: 'context',
      oldLine: oldNum,
      newLine: newNum,
      text: line.startsWith(' ') ? line.slice(1) : line,
    });
    oldNum += 1;
    newNum += 1;
  }

  return out;
}

export function toSplitRows(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    if (!cur) break;
    if (cur.kind === 'hunk' || cur.kind === 'meta') {
      rows.push({ kind: 'hunk', header: cur.text });
      i += 1;
      continue;
    }
    if (cur.kind === 'context') {
      rows.push({
        kind: 'pair',
        left: { line: cur.oldLine, kind: 'context', text: cur.text },
        right: { line: cur.newLine, kind: 'context', text: cur.text },
      });
      i += 1;
      continue;
    }
    // Collect contiguous deletions followed by contiguous additions and align them.
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i]?.kind === 'del') {
      const item = lines[i];
      if (item) dels.push(item);
      i += 1;
    }
    while (i < lines.length && lines[i]?.kind === 'add') {
      const item = lines[i];
      if (item) adds.push(item);
      i += 1;
    }
    const maxLen = Math.max(dels.length, adds.length);
    for (let j = 0; j < maxLen; j += 1) {
      const d = dels[j];
      const a = adds[j];
      rows.push({
        kind: 'pair',
        left: d
          ? { line: d.oldLine, kind: 'del', text: d.text }
          : { line: null, kind: 'empty', text: '' },
        right: a
          ? { line: a.newLine, kind: 'add', text: a.text }
          : { line: null, kind: 'empty', text: '' },
      });
    }
  }
  return rows;
}
