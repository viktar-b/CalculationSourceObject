import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { UsageError } from './arguments.ts';

export const renderPagesHelp = `Usage: cso render-pages <file.pdf> --out-dir <dir> [--dpi 140] [--prefix page] [--json]

Rasterize every page of a PDF to PNG using pdftoppm for visual inspection.
Exit codes: 0 rendered, 1 missing pdftoppm or render failure, 2 invalid usage.
`;

export function renderPagesCommand(args: string[]): number {
  let pdfArg: string | undefined;
  let outDirArg: string | undefined;
  let dpi = 140;
  let prefix = 'page';
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') asJson = true;
    else if (arg === '--out-dir') {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new UsageError('--out-dir requires a directory');
      outDirArg = value;
    } else if (arg === '--dpi') {
      const value = args[++i];
      const parsed = Number(value);
      if (!value || !Number.isInteger(parsed) || parsed < 36 || parsed > 600) {
        throw new UsageError('--dpi must be an integer between 36 and 600');
      }
      dpi = parsed;
    } else if (arg === '--prefix') {
      const value = args[++i];
      if (!value || value.startsWith('--') || /[/\\]/.test(value)) {
        throw new UsageError('--prefix must be a plain filename prefix');
      }
      prefix = value;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}`);
    } else if (!pdfArg) {
      pdfArg = arg;
    } else {
      throw new UsageError(`Unexpected argument ${arg}`);
    }
  }
  if (!pdfArg) throw new UsageError('A PDF file is required');
  if (!outDirArg) throw new UsageError('--out-dir is required');
  const pdfPath = resolve(pdfArg);
  if (!existsSync(pdfPath)) {
    const message = `PDF file not found: ${pdfPath}`;
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, diagnostics: [{ code: 'MISSING_PDF', message }] })}\n`,
      );
    } else {
      process.stderr.write(`error: ${message}\n`);
    }
    return 1;
  }
  const outDir = resolve(outDirArg);
  mkdirSync(outDir, { recursive: true });
  for (const existing of readdirSync(outDir)) {
    if (existing.startsWith(`${prefix}-`) && existing.endsWith('.png')) {
      rmSync(join(outDir, existing), { force: true });
    }
  }
  const result = spawnSync(
    'pdftoppm',
    ['-png', '-r', String(dpi), pdfPath, join(outDir, prefix)],
    { encoding: 'utf8' },
  );
  if (result.error || result.status !== 0) {
    const missing =
      (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
    const code = missing ? 'MISSING_PDFTOPPM' : 'RENDER_FAILED';
    const message = missing
      ? 'pdftoppm is not installed. Install poppler (for example, brew install poppler or apt install poppler-utils).'
      : (result.stderr || result.error?.message || `pdftoppm exited ${result.status}`).trim();
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, diagnostics: [{ code, message }] })}\n`,
      );
    } else {
      process.stderr.write(`error: ${message}\n`);
    }
    return 1;
  }
  const pages = readdirSync(outDir)
    .filter((name) => name.startsWith(`${prefix}-`) && name.endsWith('.png'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name) => join(outDir, name));
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, pdf: pdfPath, outDir, dpi, count: pages.length, pages })}\n`,
    );
  } else {
    for (const page of pages) process.stdout.write(`${page}\n`);
  }
  return 0;
}
