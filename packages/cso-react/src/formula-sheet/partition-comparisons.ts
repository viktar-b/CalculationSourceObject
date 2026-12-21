export type ComparisonMeasurement = {
  comparisonId: string;
  sourcePlacementId: string;
  labelWidth: number;
  columnWidths: number[];
  availableWidth: number;
  cap?: number;
};

export type ComparisonPartPlan = ComparisonMeasurement & {
  groups: number[][];
  unfit?: { column: number; required: number; available: number };
};

export type ComparisonLayoutDiagnostic = {
  code: 'DOCUMENT_LAYOUT_OVERFLOW';
  message: string;
  stage: 'rendering';
  check: 'rendering';
  layout: {
    media: 'print';
    sourcePlacementId?: string;
    selector: string;
    left: number;
    right: number;
    containerLeft: number;
    containerRight: number;
    overflowPx: number;
  };
};

const FIT_TOLERANCE_PX = 2;

export function partitionColumnAxis(
  columnWidths: readonly number[],
  labelWidth: number,
  availableWidth: number,
  cap?: number,
): { groups: number[][]; unfit?: ComparisonPartPlan['unfit'] } {
  if (columnWidths.length === 0 || availableWidth <= 0) {
    return {
      groups: columnWidths.length
        ? [columnWidths.map((_, index) => index)]
        : [],
    };
  }
  const limit = cap && cap > 0 ? cap : Number.POSITIVE_INFINITY;
  const groups: number[][] = [];
  let current: number[] = [];
  let used = labelWidth;
  for (let index = 0; index < columnWidths.length; index += 1) {
    const width = columnWidths[index] ?? 0;
    const alone = labelWidth + width;
    if (alone > availableWidth + FIT_TOLERANCE_PX) {
      return {
        groups: [],
        unfit: { column: index, required: alone, available: availableWidth },
      };
    }
    if (
      current.length > 0 &&
      (current.length >= limit ||
        used + width > availableWidth + FIT_TOLERANCE_PX)
    ) {
      groups.push(current);
      current = [];
      used = labelWidth;
    }
    current.push(index);
    used += width;
  }
  if (current.length > 0) groups.push(current);
  return { groups };
}

export type RowSliceInput = {
  height: number;
  /** Group label repeated on every later slice that continues its rows. */
  repeat?: boolean;
};

export function partitionRowAxis(
  rows: readonly RowSliceInput[],
  chromeHeight: number,
  availableHeight: number,
  firstAvailable = availableHeight,
): {
  groups: number[][];
  unfit?: { row: number; required: number; available: number };
} {
  if (rows.length === 0 || availableHeight <= 0) {
    return { groups: rows.length ? [rows.map((_, index) => index)] : [] };
  }
  const groups: number[][] = [];
  let current: number[] = [];
  let used = chromeHeight;
  let limit = firstAvailable > 0 ? firstAvailable : availableHeight;
  let banner: number | null = null;
  let bannerIncluded = false;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row) continue;
    if (row.repeat) {
      banner = index;
      bannerIncluded = false;
      continue;
    }
    const bannerHeight =
      banner !== null && !bannerIncluded ? (rows[banner]?.height ?? 0) : 0;
    const required = chromeHeight + bannerHeight + row.height;
    if (required > availableHeight + FIT_TOLERANCE_PX) {
      return {
        groups: [],
        unfit: { row: index, required, available: availableHeight },
      };
    }
    if (current.length === 0 && required > limit + FIT_TOLERANCE_PX) {
      limit = availableHeight;
    }
    if (
      current.length > 0 &&
      used + bannerHeight + row.height > limit + FIT_TOLERANCE_PX
    ) {
      groups.push(current);
      current = [];
      used = chromeHeight;
      bannerIncluded = false;
      limit = availableHeight;
    }
    if (banner !== null && !bannerIncluded) {
      current.push(banner);
      used += rows[banner]?.height ?? 0;
      bannerIncluded = true;
    }
    current.push(index);
    used += row.height;
  }
  if (current.length > 0) groups.push(current);
  return { groups };
}

export function planComparisonParts(
  measurements: readonly ComparisonMeasurement[],
): ComparisonPartPlan[] {
  return measurements.map((measurement) => {
    const partitioned = partitionColumnAxis(
      measurement.columnWidths,
      measurement.labelWidth,
      measurement.availableWidth,
      measurement.cap,
    );
    return {
      ...measurement,
      groups: partitioned.groups,
      ...(partitioned.unfit ? { unfit: partitioned.unfit } : {}),
    };
  });
}

export function measureComparisons(
  root?: ParentNode | void,
): ComparisonMeasurement[] {
  const scope = root ?? document;
  const measurements: ComparisonMeasurement[] = [];
  for (const comparison of scope.querySelectorAll<HTMLElement>(
    '[data-comparison-id]',
  )) {
    const table = comparison.querySelector<HTMLTableElement>(
      'table[data-comparison-table="screen"]',
    );
    const scroll = comparison.querySelector<HTMLElement>(
      '[data-comparison-scroll]',
    );
    if (
      !table ||
      !scroll ||
      typeof table.getBoundingClientRect !== 'function'
    ) {
      continue;
    }
    const labelWidth = [
      ...table.querySelectorAll<HTMLElement>('[data-comparison-label]'),
    ].reduce(
      (max, cell) => Math.max(max, cell.getBoundingClientRect().width),
      0,
    );
    const columnWidths: number[] = [];
    for (const cell of table.querySelectorAll<HTMLElement>(
      'thead [data-comparison-column]',
    )) {
      const index = Number(cell.getAttribute('data-comparison-column'));
      if (!Number.isInteger(index) || columnWidths[index] !== undefined)
        continue;
      columnWidths[index] = cell.getBoundingClientRect().width;
    }
    const cap = Number(comparison.getAttribute('data-column-cap'));
    const measurement: ComparisonMeasurement = {
      comparisonId: comparison.getAttribute('data-comparison-id') || '',
      sourcePlacementId: comparison.getAttribute('data-source-placement') || '',
      labelWidth,
      columnWidths,
      availableWidth: scroll.clientWidth,
    };
    if (Number.isInteger(cap) && cap > 0) measurement.cap = cap;
    measurements.push(measurement);
  }
  return measurements;
}

function noteMatches(
  note: Element,
  comparison: Element,
  kept: ReadonlySet<number>,
): boolean {
  if (comparison.getAttribute('data-cases-axis') === 'rows') return true;
  const heading = note.getAttribute('data-case');
  if (!heading) return true;
  const header = [
    ...comparison.querySelectorAll<HTMLElement>(
      'thead [data-case-heading][data-comparison-column]',
    ),
  ].find((cell) => cell.getAttribute('data-case-heading') === heading);
  if (!header) return true;
  return kept.has(Number(header.getAttribute('data-comparison-column')));
}

function keepColumn(cell: Element, kept: ReadonlySet<number>): boolean {
  if (cell.hasAttribute('data-comparison-label')) return true;
  if (cell.hasAttribute('data-comparison-banner')) {
    (cell as HTMLTableCellElement).colSpan = kept.size + 1;
    return true;
  }
  const listed = cell.getAttribute('data-comparison-columns');
  if (listed !== null) {
    const next = listed.split(',').filter((value) => kept.has(Number(value)));
    if (next.length === 0) return false;
    (cell as HTMLTableCellElement).colSpan = next.length;
    cell.setAttribute('data-comparison-columns', next.join(','));
    return true;
  }
  const index = cell.getAttribute('data-comparison-column');
  return index === null || kept.has(Number(index));
}

function createOverflowDiagnostic(options: {
  readonly sourcePlacementId: string;
  readonly selector: string;
  readonly required: number;
  readonly available: number;
  readonly message: string;
}): ComparisonLayoutDiagnostic {
  const layout: ComparisonLayoutDiagnostic['layout'] = {
    media: 'print',
    selector: options.selector,
    left: 0,
    right: options.required,
    containerLeft: 0,
    containerRight: options.available,
    overflowPx: Math.max(0, options.required - options.available),
  };
  if (options.sourcePlacementId) {
    layout.sourcePlacementId = options.sourcePlacementId;
  }
  return {
    code: 'DOCUMENT_LAYOUT_OVERFLOW',
    stage: 'rendering',
    check: 'rendering',
    message: options.message,
    layout,
  };
}

function buildComparisonContextRow(options: {
  readonly comparison: HTMLElement;
  readonly table: HTMLTableElement;
  readonly clone: HTMLTableElement;
  readonly group: readonly number[];
  readonly partIndex: number;
  readonly partCount: number;
}): HTMLTableRowElement {
  const { comparison, table, clone, group, partIndex, partCount } = options;
  const contextRow = document.createElement('tr');
  const context = document.createElement('th');
  context.colSpan = group.length + 1;
  context.setAttribute('data-comparison-context', '');
  const title = document.createElement('strong');
  title.textContent =
    comparison.querySelector(':scope > :is(h3, h4, h5, h6)')?.textContent ||
    'Comparison';
  if (partCount > 1) {
    title.textContent += `. Part ${partIndex + 1} of ${partCount}`;
  }
  context.appendChild(title);
  const methodReference = comparison.querySelector(
    ':scope > [data-method-reference]',
  );
  if (methodReference) context.appendChild(methodReference.cloneNode(true));
  for (const limit of table.querySelectorAll(
    'th[data-outcome-kind="applicability"]',
  )) {
    const note = document.createElement('div');
    note.className = 'cso-result-status';
    note.appendChild(document.createTextNode('Applicability limit '));
    note.appendChild(
      limit.firstElementChild?.cloneNode(true) || document.createTextNode(''),
    );
    context.appendChild(note);
  }
  if (comparison.getAttribute('data-cases-axis') === 'columns') {
    const labels: string[] = [];
    let currentGroup = '';
    let indexes: string[] = [];
    const save = () => {
      if (currentGroup && indexes.length) {
        labels.push(
          `${currentGroup} ${indexes[0]}-${indexes[indexes.length - 1]}`,
        );
      }
    };
    for (const row of clone.tBodies[0]?.rows || []) {
      const banner = row.querySelector('[data-comparison-banner]');
      if (banner) {
        save();
        currentGroup = banner.textContent || '';
        indexes = [];
      } else {
        const index = row
          .querySelector('[data-formula-sheet-item-index]')
          ?.textContent?.replace('.', '');
        if (index) indexes.push(index);
      }
    }
    save();
    const key = document.createElement('div');
    key.className = 'cso-result-status';
    key.textContent = labels.join(' · ');
    context.appendChild(key);
  }
  contextRow.appendChild(context);
  return contextRow;
}

function assignComparisonHeaders(
  clone: HTMLTableElement,
  comparisonIndex: number,
  partIndex: number,
): void {
  let rowNumber = 0;
  for (const row of clone.querySelectorAll('tr')) {
    const label = row.querySelector<HTMLElement>('[data-comparison-label]');
    if (!label) continue;
    const rowId = `cso-c${comparisonIndex}-p${partIndex}-r${rowNumber}`;
    rowNumber += 1;
    label.id = rowId;
    for (const cell of row.querySelectorAll<HTMLTableCellElement>(
      '[data-comparison-column]',
    )) {
      const column = cell.getAttribute('data-comparison-column');
      const header = clone.querySelector<HTMLElement>(
        `thead [data-comparison-column="${column}"]`,
      );
      if (header && !header.id) {
        header.id = `cso-c${comparisonIndex}-p${partIndex}-c${column}`;
      }
      if (cell.tagName === 'TD' && header?.id) {
        cell.setAttribute('headers', `${rowId} ${header.id}`);
      }
    }
  }
}

function buildComparisonPart(options: {
  readonly comparison: HTMLElement;
  readonly table: HTMLTableElement;
  readonly plan: ComparisonPartPlan;
  readonly group: readonly number[];
  readonly comparisonIndex: number;
  readonly partIndex: number;
}): HTMLElement {
  const { comparison, table, plan, group, comparisonIndex, partIndex } =
    options;
  const kept = new Set(group);
  const part = document.createElement('section');
  part.className = 'cso-comparison-part';
  part.setAttribute('data-comparison-part', String(partIndex + 1));
  part.setAttribute('data-part-count', String(plan.groups.length));
  for (const note of comparison.querySelectorAll(':scope > p.cso-branch-note')) {
    if (noteMatches(note, comparison, kept)) {
      part.appendChild(note.cloneNode(true));
    }
  }
  const clone = table.cloneNode(true) as HTMLTableElement;
  clone.removeAttribute('data-comparison-table');
  clone.setAttribute('data-comparison-part-table', String(partIndex + 1));
  for (const row of clone.querySelectorAll('tr')) {
    for (const cell of [...row.children]) {
      if (!keepColumn(cell, kept)) cell.remove();
    }
  }
  const columns = document.createElement('colgroup');
  const widths = [
    plan.labelWidth,
    ...group.map((index) => plan.columnWidths[index] || 0),
  ];
  const dataWidth = widths.slice(1).reduce((sum, width) => sum + width, 0);
  for (const [index, width] of widths.entries()) {
    const column = document.createElement('col');
    column.style.width = `${index === 0 ? width : dataWidth ? (width / dataWidth) * (plan.availableWidth - plan.labelWidth) : 0}px`;
    columns.appendChild(column);
  }
  clone.prepend(columns);
  clone.style.tableLayout = 'fixed';
  clone.tHead?.prepend(
    buildComparisonContextRow({
      comparison,
      table,
      clone,
      group,
      partIndex,
      partCount: plan.groups.length,
    }),
  );
  assignComparisonHeaders(clone, comparisonIndex, partIndex);
  part.appendChild(clone);
  return part;
}

function validateComparisonPartHeights(
  parts: HTMLElement,
  rowPartitioner: typeof partitionRowAxis,
): { row: number; required: number; available: number } | undefined {
  // Measure readable rows, then let native table headers follow page flow.
  // The repeating header retains each group's indexed range and qualifications.
  const frame = document.createElement('div');
  frame.className = 'cso-comparison';
  Object.assign(frame.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    visibility: 'hidden',
  });
  frame.style.width =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--cso-print-content-width')
      .trim() || '190mm';
  const probe = document.createElement('div');
  probe.style.height = 'calc(297mm - 24mm)';
  frame.appendChild(probe);
  (
    document.querySelector('[data-formula-sheet]') || document.body
  ).appendChild(frame);
  frame.appendChild(parts);
  const available = probe.getBoundingClientRect().height;
  probe.remove();
  let unfit: { row: number; required: number; available: number } | undefined;
  for (const part of parts.querySelectorAll<HTMLElement>(':scope > section')) {
    const table = part.querySelector('table');
    const body = table?.tBodies[0];
    if (!table || !body) continue;
    const check = rowPartitioner(
      [...body.rows].map((row) => ({
        height: row.getBoundingClientRect().height,
        repeat: Boolean(row.querySelector('[data-comparison-banner]')),
      })),
      table.tHead?.getBoundingClientRect().height || 0,
      available,
    );
    if (check.unfit) unfit = check.unfit;
  }
  frame.remove();
  return unfit;
}

export function renderComparisonParts(
  plans: readonly ComparisonPartPlan[],
  root?: ParentNode,
  rowPartitioner = partitionRowAxis,
): ComparisonLayoutDiagnostic[] {
  const scope = root ?? document;
  const diagnostics: ComparisonLayoutDiagnostic[] = [];
  for (const [comparisonIndex, plan] of plans.entries()) {
    const comparison = [
      ...scope.querySelectorAll<HTMLElement>('[data-comparison-id]'),
    ].find(
      (element) =>
        element.getAttribute('data-comparison-id') === plan.comparisonId,
    );
    if (!comparison) continue;
    comparison.querySelector('[data-comparison-parts]')?.remove();
    const selector = `[data-source-placement=${JSON.stringify(plan.sourcePlacementId)}]`;
    if (plan.unfit) {
      diagnostics.push(
        createOverflowDiagnostic({
          sourcePlacementId: plan.sourcePlacementId,
          selector,
          required: plan.unfit.required,
          available: plan.unfit.available,
          message: `Comparison column ${plan.unfit.column + 1} cannot fit with its labels in print layout: ${selector}, required ${plan.unfit.required.toFixed(2)}px, available ${plan.unfit.available.toFixed(2)}px.`,
        }),
      );
      continue;
    }
    const table = comparison.querySelector<HTMLTableElement>(
      'table[data-comparison-table="screen"]',
    );
    if (!table || plan.groups.length === 0) continue;
    const parts = document.createElement('div');
    parts.setAttribute('data-comparison-parts', '');
    parts.className = 'cso-comparison-parts';
    for (const [partIndex, group] of plan.groups.entries()) {
      parts.appendChild(
        buildComparisonPart({
          comparison,
          table,
          plan,
          group,
          comparisonIndex,
          partIndex,
        }),
      );
    }
    const split = validateComparisonPartHeights(parts, rowPartitioner);
    if (split) {
      diagnostics.push(
        createOverflowDiagnostic({
          sourcePlacementId: plan.sourcePlacementId,
          selector,
          required: split.required,
          available: split.available,
          message: `Comparison row ${split.row + 1} cannot fit with its repeated headings in print layout: ${selector}, required ${split.required.toFixed(2)}px, available ${split.available.toFixed(2)}px.`,
        }),
      );
      continue;
    }
    comparison.appendChild(parts);
  }
  return diagnostics;
}
