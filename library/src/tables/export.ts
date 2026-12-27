import { evaluateSizingRow, type SeriesTableRow } from './batch-engine.ts';
import {
  DESIGN_BASES,
  type DesignBasisId,
  scaleColumnNumber,
  type TableColumnSpec,
  type TableModeId,
} from './table-config.ts';

export interface TableExportMetadata {
  readonly seriesName: string;
  readonly seriesId: string;
  readonly standard: string;
  readonly modeLabel: string;
  readonly modeId?: TableModeId;
  readonly designBasis?: DesignBasisId;
  readonly designBasisLabel?: string;
  readonly reportId: string;
  readonly reportTitle?: string;
  readonly parameters: readonly {
    readonly label: string;
    readonly value: string;
  }[];
  readonly includeStatus?: boolean;
  readonly utilizationKey?: string;
}

export interface TableExportPayload {
  readonly metadata: TableExportMetadata;
  readonly columns: readonly TableColumnSpec[];
  readonly rows: readonly SeriesTableRow[];
}

function sanitizeSpreadsheetFormula(text: string): string {
  if (text === '-' || text === '—') return text;
  if (/^[=+\-@\t\r\n]/.test(text) || /^[\s\t\r\n]+[=+\-@]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

function escapeCsvCell(value: string): string {
  const safe = sanitizeSpreadsheetFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

function formatNumericForExport(
  value: number | undefined,
  decimals = 3,
): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function resolveRowStatus(
  row: SeriesTableRow,
  metadata: TableExportMetadata,
): string {
  if (row.error) return 'N/A';
  if (!metadata.includeStatus && !metadata.utilizationKey && !metadata.modeId) {
    return 'OK';
  }
  const evaluation = evaluateSizingRow(row, {
    mode: metadata.modeId,
    reportId: metadata.reportId,
    utilizationKey: metadata.utilizationKey,
  });
  if (evaluation.status === 'pass') return 'PASS';
  if (evaluation.status === 'fail') return 'FAIL';
  return 'N/A';
}

function formatDesignBasisMetadata(
  metadata: TableExportMetadata,
): string | undefined {
  if (!metadata.designBasis && !metadata.designBasisLabel) return undefined;
  const label =
    metadata.designBasisLabel ??
    (metadata.designBasis ? DESIGN_BASES[metadata.designBasis].label : '');
  return metadata.designBasis
    ? `Design Basis: ${label} (${metadata.designBasis})`
    : `Design Basis: ${label}`;
}

export function buildExportFilename(
  seriesId: string,
  modeId: string,
  extension: 'csv' | 'xlsx',
): string {
  const safeSeries = seriesId.replace(/[^a-z0-9_-]/gi, '-');
  const safeMode = modeId.replace(/[^a-z0-9_-]/gi, '-');
  return `cso-${safeSeries}-${safeMode}.${extension}`;
}

export function buildCsvExport(
  payload: TableExportPayload,
  options?: { readonly includeBom?: boolean },
): string {
  const { metadata, columns, rows } = payload;
  const lines: string[] = [];
  const basisMeta = formatDesignBasisMetadata(metadata);

  lines.push(
    [
      'CSO Calculation Library',
      `${metadata.seriesName} (${metadata.standard})`,
      metadata.modeLabel,
      ...(basisMeta ? [basisMeta] : []),
      `Report: ${metadata.reportTitle ?? metadata.reportId}`,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  if (metadata.parameters.length > 0) {
    const paramSummary = metadata.parameters
      .map((param) => `${param.label}=${param.value}`)
      .join('; ');
    lines.push(['Parameters', paramSummary].map(escapeCsvCell).join(','));
  }
  lines.push('');

  const headers = [
    'Designation',
    'Mass',
    'Depth',
    ...columns.map((col) => col.label),
    ...(metadata.includeStatus ? ['Status'] : []),
  ];
  const units = [
    '-',
    'kg/m',
    'mm',
    ...columns.map((col) => col.unit || '-'),
    ...(metadata.includeStatus ? ['-'] : []),
  ];
  lines.push(headers.map(escapeCsvCell).join(','));
  lines.push(units.map(escapeCsvCell).join(','));

  for (const row of rows) {
    const cells: string[] = [
      escapeCsvCell(row.designation),
      formatNumericForExport(row.massPerMetre, 2),
      formatNumericForExport(row.depthMm, 1),
    ];
    for (const col of columns) {
      const scaled = scaleColumnNumber(row.outputs[col.key], col);
      const decimals =
        col.kind === 'class' ? 0 : Math.max(col.decimals ?? 2, 2);
      cells.push(formatNumericForExport(scaled, decimals));
    }
    if (metadata.includeStatus) {
      cells.push(escapeCsvCell(resolveRowStatus(row, metadata)));
    }
    lines.push(cells.join(','));
  }

  const body = `${lines.join('\r\n')}\r\n`;
  return options?.includeBom === false ? body : `\uFEFF${body}`;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function excelColName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

type CellSpec =
  | { readonly kind: 'text'; readonly value: string; readonly style?: number }
  | {
      readonly kind: 'number';
      readonly value: number;
      readonly style?: number;
    };

function renderWorksheetXml(rows: readonly (readonly CellSpec[])[]): string {
  const rowXml = rows
    .map((cells, rowIdx) => {
      const r = rowIdx + 1;
      const cellXml = cells
        .map((cell, colIdx) => {
          const ref = `${excelColName(colIdx)}${r}`;
          const styleAttr =
            cell.style !== undefined ? ` s="${cell.style}"` : '';
          if (cell.kind === 'number') {
            return `<c r="${ref}"${styleAttr} t="n"><v>${cell.value}</v></c>`;
          }
          const needsPreserve =
            cell.value.length > 0 && /^\s|\s$|[\r\n\t]/.test(cell.value);
          const spaceAttr = needsPreserve ? ' xml:space="preserve"' : '';
          return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t${spaceAttr}>${escapeXml(cell.value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r}">${cellXml}</row>`;
    })
    .join('');

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
    `<sheetData>${rowXml}</sheetData>`,
    '</worksheet>',
  ].join('');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  readonly name: string;
  readonly data: Uint8Array;
}

function buildStoreZip(entries: readonly ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x21, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x21, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

export function buildXlsxExport(payload: TableExportPayload): Uint8Array {
  const { metadata, columns, rows } = payload;
  const sheetRows: CellSpec[][] = [];
  const basisMeta = formatDesignBasisMetadata(metadata);

  sheetRows.push([
    { kind: 'text', value: 'CSO Calculation Library', style: 1 },
    { kind: 'text', value: `${metadata.seriesName} (${metadata.standard})` },
    { kind: 'text', value: metadata.modeLabel },
    ...(basisMeta ? [{ kind: 'text', value: basisMeta } as const] : []),
    { kind: 'text', value: `Report: ${metadata.reportTitle ?? metadata.reportId}` },
  ]);

  if (metadata.parameters.length > 0) {
    sheetRows.push([
      { kind: 'text', value: 'Parameters', style: 1 },
      {
        kind: 'text',
        value: metadata.parameters
          .map((param) => `${param.label}=${param.value}`)
          .join('; '),
      },
    ]);
  }
  sheetRows.push([]);

  const headerCells: CellSpec[] = [
    { kind: 'text', value: 'Designation', style: 1 },
    { kind: 'text', value: 'Mass', style: 1 },
    { kind: 'text', value: 'Depth', style: 1 },
    ...columns.map(
      (col): CellSpec => ({ kind: 'text', value: col.label, style: 1 }),
    ),
    ...(metadata.includeStatus
      ? [{ kind: 'text', value: 'Status', style: 1 } as const]
      : []),
  ];
  const unitCells: CellSpec[] = [
    { kind: 'text', value: '-', style: 2 },
    { kind: 'text', value: 'kg/m', style: 2 },
    { kind: 'text', value: 'mm', style: 2 },
    ...columns.map(
      (col): CellSpec => ({
        kind: 'text',
        value: col.unit || '-',
        style: 2,
      }),
    ),
    ...(metadata.includeStatus
      ? [{ kind: 'text', value: '-', style: 2 } as const]
      : []),
  ];
  sheetRows.push(headerCells, unitCells);

  for (const row of rows) {
    const cells: CellSpec[] = [
      { kind: 'text', value: row.designation },
      row.massPerMetre !== undefined && Number.isFinite(row.massPerMetre)
        ? { kind: 'number', value: Number(row.massPerMetre.toFixed(3)) }
        : { kind: 'text', value: '' },
      row.depthMm !== undefined && Number.isFinite(row.depthMm)
        ? { kind: 'number', value: Number(row.depthMm.toFixed(2)) }
        : { kind: 'text', value: '' },
    ];
    for (const col of columns) {
      const scaled = scaleColumnNumber(row.outputs[col.key], col);
      if (scaled !== undefined && Number.isFinite(scaled)) {
        const decimals =
          col.kind === 'class' ? 0 : Math.max(col.decimals ?? 2, 3);
        cells.push({
          kind: 'number',
          value: Number(scaled.toFixed(decimals)),
        });
      } else {
        cells.push({ kind: 'text', value: '' });
      }
    }
    if (metadata.includeStatus) {
      cells.push({
        kind: 'text',
        value: resolveRowStatus(row, metadata),
      });
    }
    sheetRows.push(cells);
  }

  const encoder = new TextEncoder();
  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets><sheet name="Series Table" sheetId="1" r:id="rId1"/></sheets>',
    '</workbook>',
  ].join('');

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('');

  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="3">',
    '<font><sz val="11"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><name val="Calibri"/></font>',
    '<font><i/><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font>',
    '</fonts>',
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>',
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="3">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '</cellXfs>',
    '</styleSheet>',
  ].join('');

  const sheetXml = renderWorksheetXml(sheetRows);

  return buildStoreZip([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(workbookRelsXml),
    },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) },
  ]);
}

export function triggerFileDownload(
  filename: string,
  content: string | Uint8Array,
  mimeType: string,
): void {
  let blobPart: BlobPart;
  if (typeof content === 'string') {
    blobPart = content;
  } else {
    const copy = new Uint8Array(content.byteLength);
    copy.set(content);
    blobPart = copy;
  }
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
