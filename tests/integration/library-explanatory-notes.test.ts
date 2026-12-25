import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReferenceFileSchema, ReportManifestSchema } from '@cs-object/core';
import { beforeEach, describe, expect, test } from 'vitest';
import { EXPLANATORY_NOTES_SECTIONS } from '../../library/api/_lib/explanatory-notes.ts';
import { getCatalog } from '../../library/api/_lib/manifest.ts';
import { resetRateLimiter } from '../../library/api/_lib/rate-limit.ts';
import * as mcp from '../../library/api/mcp.ts';
import * as site from '../../library/api/site.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');
const cliPath = join(repoRoot, 'packages', 'cso-cli', 'dist', 'cli.js');

function headingLevels(html: string): number[] {
  const levels: number[] = [];
  for (const match of html.matchAll(/<h([1-6])\b/gi)) {
    levels.push(Number(match[1]));
  }
  return levels;
}

function assertSequentialHeadings(html: string): void {
  const levels = headingLevels(html);
  expect(levels.length).toBeGreaterThanOrEqual(12);
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (let i = 1; i < levels.length; i += 1) {
    expect(levels[i]).toBeLessThanOrEqual(levels[i - 1] + 1);
  }
}

describe('EN 1993 Explanatory Notes hub (/notes, /notes.md, discovery, and MCP cso://notes)', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  test('GET /notes serves complete 11-section HTML with dynamic catalog deep links and negotiates Markdown', async () => {
    const catalog = getCatalog();
    expect(EXPLANATORY_NOTES_SECTIONS).toHaveLength(11);

    const htmlRes = site.GET(
      new Request('https://library.cs-object.com/notes', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(htmlRes.headers.get('vary')).toBe('Accept');
    expect(htmlRes.headers.get('cache-control')).toContain('s-maxage=3600');
    expect(htmlRes.headers.get('link')).toContain('rel="api-catalog"');

    const html = await htmlRes.text();
    assertSequentialHeadings(html);
    expect(html).not.toContain('<script');
    expect(html).toContain(
      '<h1>EN 1993 Explanatory Notes and Design Basis</h1>',
    );

    for (const section of EXPLANATORY_NOTES_SECTIONS) {
      expect(html).toContain(`id="${section.id}"`);
      expect(html).toContain(`${section.number}. ${section.title}`);
      const matched = catalog.filter(section.matchCatalog);
      expect(matched.length).toBeGreaterThan(0);
      for (const report of matched) {
        expect(html).toContain(`href="/#${encodeURIComponent(report.id)}"`);
      }
    }

    const mdRes = site.GET(
      new Request('https://library.cs-object.com/notes', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(mdRes.headers.get('vary')).toBe('Accept');
    const md = await mdRes.text();
    expect(md.startsWith('# EN 1993 Explanatory Notes and Design Basis')).toBe(
      true,
    );

    const directMdRes = site.GET(
      new Request('https://library.cs-object.com/notes.md'),
    );
    expect(directMdRes.status).toBe(200);
    expect(directMdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(directMdRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(await directMdRes.text()).toBe(md);

    const headRes = site.HEAD(
      new Request('https://library.cs-object.com/notes', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const postNotes = site.POST(
      new Request('https://library.cs-object.com/notes', { method: 'POST' }),
    );
    expect(postNotes.status).toBe(405);
    expect(postNotes.headers.get('allow')).toBe('GET, HEAD, OPTIONS');

    const postNotesMd = site.POST(
      new Request('https://library.cs-object.com/notes.md', { method: 'POST' }),
    );
    expect(postNotesMd.status).toBe(405);
  });

  test('navigation, llms.txt, sitemap.xml, agent skill, and vercel.json expose /notes and /notes.md', async () => {
    for (const path of ['/', '/docs', '/developers', '/about']) {
      const html = await site
        .GET(
          new Request(`https://library.cs-object.com${path}`, {
            headers: { Accept: 'text/html' },
          }),
        )
        .text();
      expect(html).toContain('href="/notes"');
    }

    const mcpHtml = await mcp
      .GET(
        new Request('https://library.cs-object.com/mcp', {
          headers: { Accept: 'text/html' },
        }),
      )
      .text();
    expect(mcpHtml).toContain('href="/notes"');
    expect(mcpHtml).toContain('cso://notes');

    const llms = await site
      .GET(new Request('https://library.cs-object.com/llms.txt'))
      .text();
    expect(llms).toContain('https://library.cs-object.com/notes');
    expect(llms).toContain('https://library.cs-object.com/notes.md');
    expect(llms).toContain('cso://notes');

    const sitemap = await site
      .GET(new Request('https://library.cs-object.com/sitemap.xml'))
      .text();
    expect(sitemap).toContain('<loc>https://library.cs-object.com/notes</loc>');

    const skillMd = await site
      .GET(
        new Request(
          'https://library.cs-object.com/.well-known/agent-skills/cso-library/SKILL.md',
        ),
      )
      .text();
    expect(skillMd).toContain('https://library.cs-object.com/notes');
    expect(skillMd).toContain('cso://notes');

    const vercelConfig = JSON.parse(
      readFileSync(join(libraryDir, 'vercel.json'), 'utf8'),
    ) as { rewrites: { source: string; destination: string }[] };
    const catchAllRule = vercelConfig.rewrites.find(
      (rule) => rule.destination === '/api/site?__path=/$1',
    );
    expect(catchAllRule).toBeDefined();
    const catchAllRegex = new RegExp(`^${catchAllRule?.source}$`);
    expect(catchAllRegex.test('/notes')).toBe(true);
    expect(catchAllRegex.test('/notes.md')).toBe(true);
  });

  test('MCP resources/list and resources/read expose cso://notes as Markdown', async () => {
    const rpcPost = (body: unknown) =>
      mcp.POST(
        new Request('https://library.cs-object.com/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-forwarded-for': '198.51.100.77',
          },
          body: JSON.stringify(body),
        }),
      );

    const listRes = await rpcPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'resources/list',
      params: {},
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      result: { resources: { uri: string; mimeType: string }[] };
    };
    const notesResource = listBody.result.resources.find(
      (item) => item.uri === 'cso://notes',
    );
    expect(notesResource).toBeDefined();
    expect(notesResource?.mimeType).toBe('text/markdown');

    const readRes = await rpcPost({
      jsonrpc: '2.0',
      id: 2,
      method: 'resources/read',
      params: { uri: 'cso://notes' },
    });
    expect(readRes.status).toBe(200);
    const readBody = (await readRes.json()) as {
      result: { contents: { uri: string; mimeType: string; text: string }[] };
    };
    expect(readBody.result.contents[0]?.uri).toBe('cso://notes');
    expect(readBody.result.contents[0]?.mimeType).toBe('text/markdown');
    const notesText = readBody.result.contents[0]?.text ?? '';
    expect(notesText).toContain('# EN 1993 Explanatory Notes and Design Basis');
    expect(notesText).toContain('## 11. Fire design parameters');
    expect(notesText).toContain('https://library.cs-object.com/#en1993-chs');
  });
});

describe('Library README and flagship analytical reference.json benchmarks', () => {
  test('library/README.md matches live reports.json count and verify-library covers notes and references', () => {
    const reports = ReportManifestSchema.parse(
      JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
    );
    const readme = readFileSync(join(libraryDir, 'README.md'), 'utf8');
    expect(readme).toContain(`${reports.length} runnable`);
    expect(readme).toContain('/notes');
    expect(readme).toContain('cso://notes');
    expect(readme).not.toContain('effective_compression/');
    expect(readme).not.toContain('capacity_compression/');

    const verifyScript = readFileSync(
      join(libraryDir, 'scripts', 'verify-library.mjs'),
      'utf8',
    );
    expect(verifyScript).toContain('explanatory-notes.ts');
    expect(verifyScript).toContain("'references'");
  });

  test('all 5 flagship analytical reference.json fixtures pass cso verify across every case', () => {
    expect(existsSync(cliPath)).toBe(true);
    const python = resolvePython(libraryDir);
    const reports = ReportManifestSchema.parse(
      JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
    );

    const flagshipIds = [
      'en1993-elastic-constants',
      'en1993-perry-robertson-buckling',
      'en1993-chs',
      'en1993-tension-resistance',
      'en1993-fillet-weld',
    ];

    const temp = mkdtempSync(join(tmpdir(), 'cso-ref-bench-'));
    try {
      const workCalcs = join(temp, 'calculations');
      cpSync(join(libraryDir, 'calculations'), workCalcs, {
        recursive: true,
        filter: (filePath) =>
          !filePath.includes('__pycache__') &&
          !filePath.includes('_cso_bindings'),
      });
      const bindingsRes = spawnSync(
        process.execPath,
        [cliPath, 'bindings', workCalcs],
        {
          env: { ...process.env, PYTHON: python },
          encoding: 'utf8',
        },
      );
      expect(bindingsRes.status, bindingsRes.stderr).toBe(0);

      for (const reportId of flagshipIds) {
        const entry = reports.find((item) => item.id === reportId);
        expect(
          entry,
          `Missing reports.json entry for ${reportId}`,
        ).toBeDefined();
        if (!entry?.reference) {
          throw new Error(`Missing reference for ${reportId}`);
        }
        const refPath = join(libraryDir, entry.reference);
        const refRaw = readFileSync(refPath, 'utf8');
        const refFile = ReferenceFileSchema.parse(JSON.parse(refRaw));
        expect(refFile.cases.length).toBeGreaterThanOrEqual(1);

        for (const refCase of refFile.cases) {
          const args = [
            cliPath,
            'verify',
            join(temp, entry.source),
            '--function',
            entry.function,
            '--reference',
            refPath,
            '--format',
            'json',
          ];
          if (entry.projectRoot) {
            args.push('--project-root', join(temp, entry.projectRoot));
          }
          for (const [name, value] of Object.entries(
            refCase.binding.resolvedInputs,
          )) {
            args.push('--input', `${name}=${String(value)}`);
          }

          const res = spawnSync(process.execPath, args, {
            env: { ...process.env, PYTHON: python },
            encoding: 'utf8',
          });
          expect(
            res.status,
            `${reportId}/${refCase.id} stderr: ${res.stderr}\nstdout: ${res.stdout}`,
          ).toBe(0);
          const payload = JSON.parse(res.stdout) as {
            ok: boolean;
            checks: {
              independentReferenceAgreement: {
                status: string;
                counts: { checked: number; passed: number; failed: number };
              };
            };
          };
          expect(payload.ok).toBe(true);
          expect(payload.checks.independentReferenceAgreement.status).toBe(
            'passed',
          );
          expect(
            payload.checks.independentReferenceAgreement.counts.passed,
          ).toBe(refCase.expected.length);
          expect(
            payload.checks.independentReferenceAgreement.counts.failed,
          ).toBe(0);
        }
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);
});
