import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, parseDevInputRequest } from '@cs-object/cli/server';
import { beforeEach, describe, expect, test } from 'vitest';
import { buildProblemDetails } from '../../library/api/_lib/http.ts';
import {
  getCatalog,
  getDefinition,
  getRouteIndex,
} from '../../library/api/_lib/manifest.ts';
import {
  negotiateContentType,
  prefersMarkdown,
} from '../../library/api/_lib/negotiate.ts';
import type {
  buildApiCatalog,
  buildOpenApiSpec,
} from '../../library/api/_lib/openapi.ts';
import {
  consumeRateLimit,
  DEFAULT_RATE_LIMIT_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  RATE_LIMIT_POLICY_NAME,
  resetRateLimiter,
} from '../../library/api/_lib/rate-limit.ts';
import {
  deterministicDefaultRunId,
  HOSTED_BATCH_MAX_BODY_BYTES,
  HOSTED_BATCH_MAX_ROWS,
} from '../../library/api/_lib/runtime.ts';
import {
  buildHomeJsonLd,
  renderDocsHtml,
  renderHomeFallbackMarkup,
} from '../../library/api/_lib/site-content.ts';
import * as gateway from '../../library/api/gateway.ts';
import * as mcp from '../../library/api/mcp.ts';
import * as site from '../../library/api/site.ts';
import { listAllValidTablePaths } from '../../library/src/lib/routes.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');

function stripHtmlText(html: string): string {
  const out: string[] = [];
  let i = 0;
  const len = html.length;
  let skipUntilTag: 'script' | 'style' | undefined;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      if (skipUntilTag === undefined) {
        out.push(html.slice(i));
      }
      break;
    }
    if (skipUntilTag === undefined && lt > i) {
      out.push(html.slice(i, lt));
    }
    const gt = html.indexOf('>', lt + 1);
    if (gt === -1) break;

    const rawTag = html
      .slice(lt + 1, gt)
      .trim()
      .toLowerCase();
    if (skipUntilTag !== undefined) {
      if (
        rawTag.startsWith(`/${skipUntilTag}`) &&
        (rawTag.length === skipUntilTag.length + 1 ||
          /[\s/]/.test(rawTag[skipUntilTag.length + 1] ?? ''))
      ) {
        skipUntilTag = undefined;
      }
    } else {
      const tagName = rawTag.split(/[\s/]/, 1)[0];
      if (tagName === 'script' || tagName === 'style') {
        skipUntilTag = tagName;
      } else {
        out.push(' ');
      }
    }
    i = gt + 1;
  }

  return out.join('').replace(/\s+/g, ' ').trim();
}

function headingLevels(html: string): number[] {
  const levels: number[] = [];
  for (const match of html.matchAll(/<h([1-6])\b/gi)) {
    levels.push(Number(match[1]));
  }
  return levels;
}

function assertSequentialHeadings(html: string): void {
  const levels = headingLevels(html);
  expect(levels.length).toBeGreaterThanOrEqual(2);
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1).length).toBe(1);
  for (let i = 1; i < levels.length; i += 1) {
    expect(levels[i]).toBeLessThanOrEqual(levels[i - 1] + 1);
  }
}

describe('Accept header content negotiation', () => {
  test('prefers Markdown only when negotiated by RFC 9110 Accept rules', () => {
    expect(prefersMarkdown(null)).toBe(false);
    expect(prefersMarkdown('')).toBe(false);
    expect(prefersMarkdown('*/*')).toBe(false);
    expect(
      prefersMarkdown(
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ),
    ).toBe(false);
    expect(prefersMarkdown('text/html')).toBe(false);
    expect(prefersMarkdown('text/markdown;q=0.5, text/html;q=0.9')).toBe(false);
    expect(prefersMarkdown('text/markdown;q=0, */*')).toBe(false);
    expect(prefersMarkdown('text/html, text/markdown')).toBe(false);

    expect(prefersMarkdown('text/markdown')).toBe(true);
    expect(prefersMarkdown('text/markdown; charset=utf-8')).toBe(true);
    expect(prefersMarkdown('text/markdown, */*;q=0.8')).toBe(true);
    expect(prefersMarkdown('text/markdown, */*')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/html;q=0.9')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/html')).toBe(true);
  });

  test('negotiates JSON problem details on 404 when requested', () => {
    expect(
      negotiateContentType('application/json', [
        'text/html',
        'text/markdown',
        'application/problem+json',
        'application/json',
      ]),
    ).toBe('application/json');
    expect(
      negotiateContentType('application/problem+json, */*;q=0.1', [
        'text/html',
        'text/markdown',
        'application/problem+json',
        'application/json',
      ]),
    ).toBe('application/problem+json');
  });
});

describe('1. Content available without JavaScript', () => {
  test('homepage HTML serves rich semantic content inside #root with sequential headings and metadata', async () => {
    const res = site.GET(
      new Request('https://library.cs-object.com/', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('cache-control')).toContain('s-maxage=3600');

    const html = await res.text();
    const visibleText = stripHtmlText(html);
    expect(visibleText.length).toBeGreaterThan(1500);
    assertSequentialHeadings(html);

    // Mount node is populated (not empty) and Vite script remains intact
    expect(html).not.toContain('<div id="root"></div>');
    expect(html).toContain('<h1>CSO Calculation Library</h1>');
    expect(html).toContain('<script type="module"');

    // Discovery and metadata links
    expect(html).toContain('<html lang="en">');
    expect(html).toContain(
      '<link rel="canonical" href="https://library.cs-object.com/"',
    );
    expect(html).toContain('<meta name="is-agentic-site-type" content="app"');
    expect(html).toContain('property="og:type"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('application/ld+json');
    expect(html).toContain('/docs');
    expect(html).toContain('/openapi.json');
    expect(html).toContain('/llms.txt');
    expect(html).toContain('/.well-known/api-catalog');

    // Public OG image & favicon assets exist for Vite to copy into dist/
    expect(existsSync(join(libraryDir, 'public', 'og-image.png'))).toBe(true);
    expect(existsSync(join(libraryDir, 'public', 'favicon.svg'))).toBe(true);
  });

  test('inner /docs page serves complete raw HTML without JavaScript', async () => {
    const res = site.GET(
      new Request('https://library.cs-object.com/docs', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('cache-control')).toContain('s-maxage=3600');

    const html = await res.text();
    expect(stripHtmlText(html).length).toBeGreaterThan(1500);
    assertSequentialHeadings(html);
    expect(html).not.toContain('<script');
    expect(html).toContain('/openapi.json');
    expect(html).toContain('id="versioning-and-deprecation"');
    expect(html).toContain('id="rate-limits"');
    expect(html).toContain('id="local-pdf"');
    expect(html).toContain('id="errors"');
    expect(html).toContain('rate_limit_exceeded');
    expect(html).toContain('pdf_not_hosted');
    expect(html).toContain('PreparedFormulaSheet');
  });

  test('stripHtmlText ignores script/style bodies even with whitespace in end tags', () => {
    const sample =
      '<h1>Title</h1><script type="text/javascript">secret()</script ><style>body{color:red}</style ><p>Visible text</p>';
    expect(stripHtmlText(sample)).toBe('Title Visible text');
  });

  test('fallback markup and JSON-LD builders reflect live catalog count', () => {
    const catalog = getCatalog();
    expect(catalog.length).toBeGreaterThan(100);
    const markup = renderHomeFallbackMarkup(catalog);
    expect(markup).toContain(`${catalog.length} calculations`);
    expect(markup).not.toContain('UK National Annex (default)');
    expect(markup).toContain('CEN recommended parameters');
    expect(markup).toContain('uk-en1993-*');
    expect(markup).toContain('de-en1993-national-annex');
    const jsonLd = buildHomeJsonLd(catalog);
    expect(jsonLd['@graph']).toHaveLength(4);
    expect(jsonLd['@graph'][0]?.['@type']).toBe('Organization');
    const docsHtml = renderDocsHtml(catalog);
    expect(docsHtml).toContain(String(catalog.length));
  });
});

describe('2. Agent-friendly 404s', () => {
  test('unknown path returns real HTTP 404 with Markdown body for Accept: text/markdown', async () => {
    const res = site.GET(
      new Request(
        'https://library.cs-object.com/api/site?__path=/some-path-that-does-not-exist',
        { headers: { Accept: 'text/markdown' } },
      ),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');

    const body = await res.text();
    expect(body.length).toBeGreaterThan(100);
    expect(body).toContain('# 404');
    expect(body).toContain('/some-path-that-does-not-exist');
    expect(body).toContain('https://library.cs-object.com/docs');
    expect(body).toContain('https://library.cs-object.com/llms.txt');
    expect(body).toContain('https://library.cs-object.com/sitemap.xml');
    expect(body).toContain('https://library.cs-object.com/openapi.json');
  });

  test('unknown path returns real HTTP 404 HTML for browsers and Problem JSON for JSON clients', async () => {
    const htmlRes = site.GET(
      new Request('https://library.cs-object.com/nonexistent-page', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(htmlRes.status).toBe(404);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(htmlRes.headers.get('vary')).toBe('Accept');
    expect(await htmlRes.text()).toContain('404 — Page not found');

    const jsonRes = site.GET(
      new Request('https://library.cs-object.com/nonexistent-page', {
        headers: { Accept: 'application/json' },
      }),
    );
    expect(jsonRes.status).toBe(404);
    expect(jsonRes.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const problem = (await jsonRes.json()) as Record<string, unknown>;
    expect(problem.status).toBe(404);
    expect(problem.code).toBe('not_found');
    expect(typeof problem.resolution).toBe('string');
  });

  test('direct un-rewritten /api/site returns real 404 and vercel.json does not soft-404 to index.html', () => {
    const directRes = site.GET(
      new Request('https://library.cs-object.com/api/site', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(directRes.status).toBe(404);

    const vercelConfig = JSON.parse(
      readFileSync(join(libraryDir, 'vercel.json'), 'utf8'),
    ) as { rewrites: { source: string; destination: string }[] };
    expect(
      vercelConfig.rewrites.some((rule) => rule.destination === '/index.html'),
    ).toBe(false);
    expect(
      vercelConfig.rewrites.some(
        (rule) =>
          rule.source === '/' && rule.destination === '/api/site?__path=/',
      ),
    ).toBe(true);
  });
});

describe('3. OpenAPI 3.1 spec, RFC 9727 API catalog, llms.txt, sitemap, robots', () => {
  test('/openapi.json returns a complete OpenAPI 3.1.0 specification', async () => {
    const res = site.GET(
      new Request('https://library.cs-object.com/openapi.json'),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain(
      'application/vnd.oai.openapi+json',
    );
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('link')).toContain('rel="api-catalog"');

    const spec = (await res.json()) as ReturnType<typeof buildOpenApiSpec>;
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.servers[0]?.url).toBe('https://library.cs-object.com');

    const opIds = new Set<string>();
    const paths = Object.entries(spec.paths);
    expect(paths.length).toBeGreaterThanOrEqual(12);
    for (const [pathKey, pathItem] of paths) {
      expect(pathKey.startsWith('/api/v1')).toBe(true);
      for (const op of Object.values(pathItem)) {
        expect(typeof op.operationId).toBe('string');
        expect(opIds.has(op.operationId)).toBe(false);
        opIds.add(op.operationId);
        expect(typeof op.description).toBe('string');
        expect(op.description.length).toBeGreaterThan(20);
        expect(op.responses['429']).toBeDefined();
      }
    }
    expect(spec.info.description).toContain('RFC 9745');
    expect(spec.components.headers.RateLimitPolicy).toBeDefined();
    expect(spec.components.headers.RateLimit).toBeDefined();
    expect(spec.components.headers.RetryAfter).toBeDefined();
    expect(spec.components.parameters.SectionReportId?.name).toBe('report_id');
    expect(opIds.has('listReports')).toBe(true);
    expect(opIds.has('listSectionSeries')).toBe(true);
    expect(opIds.has('listSectionsInSeries')).toBe(true);
    expect(opIds.has('getSection')).toBe(true);
    expect(opIds.has('getReportDefinition')).toBe(true);
    expect(opIds.has('getDefaultReportRun')).toBe(true);
    expect(opIds.has('calculateReport')).toBe(true);
    expect(opIds.has('calculateReportBatch')).toBe(true);
    expect(opIds.has('createReportRun')).toBe(true);
    expect(opIds.has('getReportRunSteps')).toBe(true);
    expect(opIds.has('getReportRunPdf')).toBe(false);
    expect(spec.components.schemas.BatchRequest.properties.rows.maxItems).toBe(
      HOSTED_BATCH_MAX_ROWS,
    );
    expect(spec.components.schemas.CreateRunResponse.required).not.toContain(
      'pdf',
    );
  });

  test('/.well-known/api-catalog conforms to RFC 9727', async () => {
    const res = site.GET(
      new Request('https://library.cs-object.com/.well-known/api-catalog'),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"; charset=utf-8',
    );
    expect(res.headers.get('link')).toContain('rel="api-catalog"');
    expect(res.headers.get('link')).toContain('rel="deprecation"');

    const catalog = (await res.json()) as ReturnType<typeof buildApiCatalog>;
    expect(catalog.linkset).toHaveLength(1);
    expect(catalog.linkset[0]?.anchor).toBe(
      'https://library.cs-object.com/api/v1',
    );
    expect(catalog.linkset[0]?.['service-desc'][0]?.href).toBe(
      'https://library.cs-object.com/openapi.json',
    );
    expect(catalog.linkset[0]?.['service-doc'][0]?.href).toBe(
      'https://library.cs-object.com/docs',
    );
    expect(catalog.linkset[0]?.deprecation[0]?.href).toBe(
      'https://library.cs-object.com/docs#versioning-and-deprecation',
    );
  });

  test('/llms.txt, /sitemap.xml, and /robots.txt are valid and cross-linked', async () => {
    const llmsRes = site.GET(
      new Request('https://library.cs-object.com/llms.txt'),
    );
    expect(llmsRes.status).toBe(200);
    const llms = await llmsRes.text();
    expect(llms).toContain('# CSO Calculation Library');
    expect(llms).toContain('## When to use CSO Calculation Library');
    expect(llms).toContain('https://library.cs-object.com/openapi.json');
    expect(llms).toContain(
      'https://library.cs-object.com/.well-known/api-catalog',
    );
    expect(llms).toContain('https://library.cs-object.com/docs');
    expect(llms).toContain(
      'https://library.cs-object.com/docs#versioning-and-deprecation',
    );
    expect(llms).toContain('https://library.cs-object.com/docs#rate-limits');
    expect(llms).toContain('https://library.cs-object.com/docs#local-pdf');
    expect(llms).toContain('https://library.cs-object.com/api/v1');
    expect(llms).not.toContain('UK National Annex (default)');
    expect(llms).toContain('CEN recommended parameters');
    expect(llms).toContain('uk-en1993-*');
    expect(llms).toContain('de-en1993-national-annex');

    const sitemapRes = site.GET(
      new Request('https://library.cs-object.com/sitemap.xml'),
    );
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers.get('content-type')).toBe(
      'application/xml; charset=utf-8',
    );
    const sitemap = await sitemapRes.text();
    expect(sitemap).toContain('<urlset');
    expect(sitemap).toContain('<loc>https://library.cs-object.com/</loc>');
    expect(sitemap).toContain('<loc>https://library.cs-object.com/docs</loc>');
    expect(sitemap).toContain(
      '<loc>https://library.cs-object.com/changes</loc>',
    );
    expect(sitemap).toContain(
      '<loc>https://library.cs-object.com/tables</loc>',
    );
    expect(sitemap).not.toContain('/calc/');
    expect(sitemap).not.toContain('/#');

    const routeIndex = getRouteIndex();
    expect(routeIndex.entries).toHaveLength(174);
    for (const entry of routeIndex.entries) {
      expect(sitemap).toContain(
        `<loc>https://library.cs-object.com${entry.canonicalPath}</loc>`,
      );
    }
    const validTablePaths = listAllValidTablePaths();
    expect(validTablePaths).toHaveLength(121);
    for (const tableEntry of validTablePaths) {
      expect(sitemap).toContain(
        `<loc>https://library.cs-object.com${tableEntry.path}</loc>`,
      );
    }

    expect(llms).toContain(
      'https://library.cs-object.com/standards/en1993/gen1/cen/hot-rolled-i/properties',
    );
    expect(llms).toContain(
      'https://library.cs-object.com/tables/en/ipe/properties',
    );
    expect(llms).toContain('/api/v1/reports/');

    const robotsRes = site.GET(
      new Request('https://library.cs-object.com/robots.txt'),
    );
    expect(robotsRes.status).toBe(200);
    expect(await robotsRes.text()).toContain(
      'Sitemap: https://library.cs-object.com/sitemap.xml',
    );
  });
});

describe('4. Structured JSON error responses and HTTP method handling on /api', () => {
  test('GET /api advertises api-catalog Link header and CORS', async () => {
    const res = await gateway.GET(
      new Request('https://library.cs-object.com/api/gateway?__route=/'),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('link')).toContain('rel="api-catalog"');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('unknown /api route returns structured RFC 9457 JSON error with code and resolution', async () => {
    const res = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/gateway?__route=/nonexistent',
      ),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe(404);
    expect(body.code).toBe('not_found');
    expect(typeof body.error).toBe('string');
    expect(typeof body.detail).toBe('string');
    expect(typeof body.resolution).toBe('string');
    expect(body.documentation_url).toBe(
      'https://library.cs-object.com/docs#errors',
    );
    expect(Array.isArray(body.diagnostics)).toBe(true);
  });

  test('unknown report ID returns structured 404 report_not_found JSON error', async () => {
    const res = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/gateway?__route=/reports/does-not-exist',
      ),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe('report_not_found');
    expect(body.error).toBe('Unknown report does-not-exist');
    expect(String(body.resolution)).toContain('/api/reports');
  });

  test('unsupported HTTP methods on /api return structured 405 JSON with Allow', async () => {
    const putApi = await gateway.PUT(
      new Request('https://library.cs-object.com/api/gateway?__route=/', {
        method: 'PUT',
      }),
    );
    expect(putApi.status).toBe(405);
    expect(putApi.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    expect(putApi.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
    const putBody = (await putApi.json()) as Record<string, unknown>;
    expect(putBody.code).toBe('method_not_allowed');
    expect(typeof putBody.resolution).toBe('string');

    const delReports = await gateway.DELETE(
      new Request(
        'https://library.cs-object.com/api/gateway?__route=/reports',
        { method: 'DELETE' },
      ),
    );
    expect(delReports.status).toBe(405);
    expect(delReports.headers.get('allow')).toBe('GET, HEAD, OPTIONS');

    const optsApi = await gateway.OPTIONS(
      new Request(
        'https://library.cs-object.com/api/gateway?__route=/reports',
        { method: 'OPTIONS' },
      ),
    );
    expect(optsApi.status).toBe(204);
    expect(optsApi.headers.get('access-control-allow-origin')).toBe('*');

    const headApi = await gateway.HEAD(
      new Request('https://library.cs-object.com/api/gateway?__route=/', {
        method: 'HEAD',
      }),
    );
    expect(headApi.status).toBe(200);
    expect(await headApi.text()).toBe('');
  });

  test('buildProblemDetails classifies input preconditions, media type, payload limits, and verification errors', () => {
    const precondition = buildProblemDetails(
      new HttpError(400, 'Section depth must exceed flange thickness', [
        {
          code: 'INPUT_PRECONDITION_FAILED',
          stage: 'execution',
          message: 'Section depth must exceed flange thickness',
        },
      ]),
    );
    expect(precondition.status).toBe(400);
    expect(precondition.body.code).toBe('input_precondition_failed');

    const media = buildProblemDetails(
      new HttpError(415, 'Content-Type must be application/json'),
    );
    expect(media.body.code).toBe('unsupported_media_type');
    expect(media.body.resolution).toContain('application/json');

    const tooLarge = buildProblemDetails(
      new HttpError(413, 'Request body exceeds 65536 bytes'),
    );
    expect(tooLarge.body.code).toBe('payload_too_large');

    const verifyFail = buildProblemDetails(
      new HttpError(422, 'Calculation failed verification'),
    );
    expect(verifyFail.body.code).toBe('verification_failed');

    const rateLimited = buildProblemDetails(
      new HttpError(429, 'Rate limit exceeded'),
    );
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.code).toBe('rate_limit_exceeded');
    expect(rateLimited.body.resolution).toContain('Retry-After');
  });
});

describe('5. Markdown content negotiation on homepage and docs', () => {
  test('GET / returns Markdown with Vary: Accept for Accept: text/markdown and HTML with Vary: Accept for Accept: text/html', async () => {
    const mdRes = site.GET(
      new Request('https://library.cs-object.com/api/site?__path=/', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(mdRes.headers.get('vary')).toBe('Accept');
    const mdBody = await mdRes.text();
    expect(mdBody.startsWith('# CSO Calculation Library')).toBe(true);
    expect(mdBody).toContain('https://library.cs-object.com/openapi.json');
    expect(mdBody).toContain('https://library.cs-object.com/docs');

    const htmlRes = site.GET(
      new Request('https://library.cs-object.com/api/site?__path=/', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(htmlRes.headers.get('vary')).toBe('Accept');
    const htmlBody = await htmlRes.text();
    expect(htmlBody.toLowerCase()).toContain('<!doctype html>');
    expect(htmlBody).toContain('<div id="root">');

    const headMd = site.HEAD(
      new Request('https://library.cs-object.com/', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(headMd.status).toBe(200);
    expect(headMd.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(headMd.headers.get('vary')).toBe('Accept');
    expect(await headMd.text()).toBe('');
  });

  test('GET /docs negotiates Markdown and HTML with Vary: Accept, and /docs.md serves Markdown', async () => {
    const mdRes = site.GET(
      new Request('https://library.cs-object.com/docs', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(mdRes.headers.get('vary')).toBe('Accept');
    expect(await mdRes.text()).toContain(
      '# CSO Calculation Library API Documentation',
    );

    const directMd = site.GET(
      new Request('https://library.cs-object.com/docs.md'),
    );
    expect(directMd.status).toBe(200);
    expect(directMd.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
  });
});

describe('6. Trust anchor pages, developer portal, and Organization JSON-LD', () => {
  test.each([
    ['/about', 'About CSO Calculation Library'],
    ['/contact', 'https://github.com/viktar-b/CalculationSourceObject/issues'],
    ['/privacy', 'no cookies'],
    ['/developers', '@cs-object/cli'],
  ])(
    '%s serves >=500 chars raw HTML without JS and negotiates Markdown with Vary: Accept',
    async (path, expectedToken) => {
      const htmlRes = site.GET(
        new Request(`https://library.cs-object.com${path}`, {
          headers: { Accept: 'text/html' },
        }),
      );
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(htmlRes.headers.get('vary')).toBe('Accept');
      const html = await htmlRes.text();
      expect(stripHtmlText(html).length).toBeGreaterThan(500);
      assertSequentialHeadings(html);
      expect(html).not.toContain('<script');
      expect(html).toContain(expectedToken);
      expect(html).not.toContain('UK National Annex (default)');

      const mdRes = site.GET(
        new Request(`https://library.cs-object.com${path}`, {
          headers: { Accept: 'text/markdown' },
        }),
      );
      expect(mdRes.status).toBe(200);
      expect(mdRes.headers.get('content-type')).toBe(
        'text/markdown; charset=utf-8',
      );
      expect(mdRes.headers.get('vary')).toBe('Accept');
      const md = await mdRes.text();
      expect(md.length).toBeGreaterThan(500);
      expect(md).toContain(expectedToken);
      expect(md).not.toContain('UK National Annex (default)');
    },
  );

  test('sitemap lists trust anchors, developer portal, and MCP page', async () => {
    const sitemap = await site
      .GET(new Request('https://library.cs-object.com/sitemap.xml'))
      .text();
    for (const path of [
      '/developers',
      '/mcp',
      '/about',
      '/contact',
      '/privacy',
    ]) {
      expect(sitemap).toContain(
        `<loc>https://library.cs-object.com${path}</loc>`,
      );
    }
  });
});

describe('7. Streamable HTTP MCP server, discovery cards, and agent skills index', () => {
  test('serves MCP server cards, registry server.json, AI catalog, and verified SHA-256 agent skill index', async () => {
    for (const cardPath of [
      '/mcp/server-card',
      '/.well-known/mcp/server-card.json',
    ]) {
      const res = site.GET(
        new Request(`https://library.cs-object.com${cardPath}`),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(
        'application/mcp-server-card+json; charset=utf-8',
      );
      const card = (await res.json()) as {
        remotes: { type: string; url: string }[];
      };
      expect(card.remotes[0]).toMatchObject({
        type: 'streamable-http',
        url: 'https://library.cs-object.com/mcp',
      });
    }

    const serverJson = (await site
      .GET(new Request('https://library.cs-object.com/server.json'))
      .json()) as { remotes: { type: string; url: string }[] };
    expect(serverJson.remotes[0]?.url).toBe(
      'https://library.cs-object.com/mcp',
    );

    const aiCatalog = (await site
      .GET(
        new Request(
          'https://library.cs-object.com/.well-known/ai-catalog.json',
        ),
      )
      .json()) as {
      specVersion: string;
      entries: { type: string; url: string }[];
    };
    expect(aiCatalog.specVersion).toBe('1.0');
    expect(aiCatalog.entries[0]?.url).toBe(
      'https://library.cs-object.com/mcp/server-card',
    );

    const skillsIndex = (await site
      .GET(
        new Request(
          'https://library.cs-object.com/.well-known/agent-skills/index.json',
        ),
      )
      .json()) as {
      $schema: string;
      skills: { name: string; url: string; digest: string }[];
    };
    expect(skillsIndex.$schema).toContain('schemas.agentskills.io');
    const skillEntry = skillsIndex.skills[0];
    expect(skillEntry?.name).toBe('cso-library');

    const skillRes = site.GET(new Request(skillEntry.url));
    expect(skillRes.status).toBe(200);
    expect(skillRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    const skillText = await skillRes.text();
    expect(skillText).not.toContain('UK National Annex (default)');
    expect(skillText).toContain('CEN recommended parameters');
    expect(skillText).toContain('uk-en1993-*');
    expect(skillText).toContain('de-en1993-national-annex');
    const expectedDigest = `sha256:${createHash('sha256').update(skillText, 'utf8').digest('hex')}`;
    expect(skillEntry.digest).toBe(expectedDigest);
  });

  test('GET /mcp negotiates HTML and Markdown and rejects pure SSE listener', async () => {
    const htmlRes = mcp.GET(
      new Request('https://library.cs-object.com/mcp', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(htmlRes.headers.get('vary')).toBe('Accept');
    const html = await htmlRes.text();
    expect(stripHtmlText(html).length).toBeGreaterThan(500);
    assertSequentialHeadings(html);

    const mdRes = mcp.GET(
      new Request('https://library.cs-object.com/mcp', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(mdRes.headers.get('vary')).toBe('Accept');

    const sseRes = mcp.GET(
      new Request('https://library.cs-object.com/mcp', {
        headers: { Accept: 'text/event-stream' },
      }),
    );
    expect(sseRes.status).toBe(405);
    expect(sseRes.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    expect(sseRes.headers.get('allow')).toBe('POST, OPTIONS');
    expect(sseRes.headers.get('vary')).toBe('Accept');
    const sseBody = (await sseRes.json()) as Record<string, unknown>;
    expect(sseBody.code).toBe('method_not_allowed');
    expect(String(sseBody.error)).toContain('GET /mcp');
    expect(String(sseBody.error)).toContain('POST /mcp');
  });

  test('POST /mcp handles initialize, notifications, tools/list, cso_search_calculations, resources, SSE, and errors', async () => {
    const rpcPost = (
      body: unknown,
      accept = 'application/json, text/event-stream',
    ) =>
      mcp.POST(
        new Request('https://library.cs-object.com/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: accept,
          },
          body: JSON.stringify(body),
        }),
      );

    const initRes = await rpcPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
    });
    expect(initRes.status).toBe(200);
    const initBody = (await initRes.json()) as {
      result: { protocolVersion: string; serverInfo: { name: string } };
    };
    expect(initBody.result.protocolVersion).toBe('2025-06-18');
    expect(initBody.result.serverInfo.name).toBe(
      'io.github.viktar-b/cso-library',
    );

    const notifRes = await rpcPost({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notifRes.status).toBe(202);

    const toolsRes = await rpcPost({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    const toolsBody = (await toolsRes.json()) as {
      result: {
        tools: {
          name: string;
          inputSchema?: { properties?: Record<string, { enum?: string[] }> };
        }[];
      };
    };
    expect(toolsBody.result.tools.map((t) => t.name)).toEqual([
      'cso_search_calculations',
      'cso_get_definition',
      'cso_calculate',
      'cso_calculate_batch',
      'cso_list_section_series',
      'cso_search_sections',
    ]);
    for (const toolName of ['cso_calculate', 'cso_calculate_batch'] as const) {
      const tool = toolsBody.result.tools.find((t) => t.name === toolName);
      expect(tool?.inputSchema?.properties?.basis?.enum).toEqual([
        'cen',
        'uk',
        'de',
      ]);
    }

    const searchRes = await rpcPost({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'cso_search_calculations',
        arguments: { query: 'beam', standard: 'EN 1993-1-1', limit: 5 },
      },
    });
    const searchBody = (await searchRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          matched: number;
          returned: number;
          reports: { id: string }[];
        };
      };
    };
    expect(searchBody.result.isError).toBe(false);
    expect(searchBody.result.structuredContent.matched).toBeGreaterThan(0);
    expect(searchBody.result.structuredContent.returned).toBeLessThanOrEqual(5);

    const resRead = await rpcPost({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'mcp://server-card.json' },
    });
    const resReadBody = (await resRead.json()) as {
      result: { contents: { uri: string; text: string }[] };
    };
    expect(resReadBody.result.contents[0]?.uri).toBe('mcp://server-card.json');
    expect(resReadBody.result.contents[0]?.text).toContain(
      'https://library.cs-object.com/mcp',
    );

    const sseOnlyRes = await rpcPost(
      { jsonrpc: '2.0', id: 5, method: 'ping' },
      'text/event-stream',
    );
    expect(sseOnlyRes.status).toBe(200);
    expect(sseOnlyRes.headers.get('content-type')).toContain(
      'text/event-stream',
    );
    expect(await sseOnlyRes.text()).toContain('event: message\ndata: ');

    const unknownMethod = await rpcPost({
      jsonrpc: '2.0',
      id: 6,
      method: 'does/not/exist',
    });
    const unknownBody = (await unknownMethod.json()) as {
      error: { code: number };
    };
    expect(unknownBody.error.code).toBe(-32601);

    const delMcp = mcp.DELETE(
      new Request('https://library.cs-object.com/mcp', { method: 'DELETE' }),
    );
    expect(delMcp.status).toBe(405);
    expect(delMcp.headers.get('allow')).toBe('GET, HEAD, POST, OPTIONS');
  });
});

describe('8. REST API versioning (/api/v1), RFC 9745 Link headers, and per-IP rate limiting', () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  test('/api/v1 serves versioned routes and links while keeping /api backward-compatible', async () => {
    const v1DirRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/',
        { headers: { 'x-forwarded-for': '198.51.100.10' } },
      ),
    );
    expect(v1DirRes.status).toBe(200);
    expect(v1DirRes.headers.get('api-version')).toBe('1');
    expect(v1DirRes.headers.get('cache-control')).toBe(
      'private, max-age=0, must-revalidate',
    );
    const v1Link = v1DirRes.headers.get('link') ?? '';
    expect(v1Link).toContain('rel="service-desc"');
    expect(v1Link).toContain('rel="api-catalog"');
    expect(v1Link).toContain('rel="service-doc"');
    expect(v1Link).toContain(
      '<https://library.cs-object.com/docs#versioning-and-deprecation>; rel="deprecation"',
    );
    expect(v1Link).not.toContain('rel="successor-version"');
    expect(v1DirRes.headers.get('ratelimit-policy')).toBe(
      `"${RATE_LIMIT_POLICY_NAME}";q=${DEFAULT_RATE_LIMIT_MAX};w=${DEFAULT_RATE_LIMIT_WINDOW_SECONDS}`,
    );
    expect(v1DirRes.headers.get('ratelimit')).toMatch(
      /^"public-api";r=\d+;t=\d+$/,
    );
    expect(v1DirRes.headers.get('ratelimit-limit')).toBe(
      String(DEFAULT_RATE_LIMIT_MAX),
    );
    expect(v1DirRes.headers.get('ratelimit-remaining')).toBe(
      String(DEFAULT_RATE_LIMIT_MAX - 1),
    );

    const v1Dir = (await v1DirRes.json()) as {
      mode: string;
      apiVersion: number;
      routes: Record<string, string>;
    };
    expect(v1Dir.mode).toBe('manifest');
    expect(v1Dir.routes.api).toBe('/api/v1');
    expect(v1Dir.routes.reports).toBe('/api/v1/reports');
    expect(v1Dir.routes.calculate).toBe('/api/v1/reports/:id/calculate');

    const unversionedDirRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/gateway?__route=/', {
        headers: { 'x-forwarded-for': '198.51.100.11' },
      }),
    );
    expect(unversionedDirRes.status).toBe(200);
    expect(unversionedDirRes.headers.get('api-version')).toBe('1');
    expect(unversionedDirRes.headers.get('link')).toContain(
      '<https://library.cs-object.com/api/v1>; rel="successor-version"',
    );
    const unversionedDir = (await unversionedDirRes.json()) as {
      routes: Record<string, string>;
    };
    expect(unversionedDir.routes.api).toBe('/api');
    expect(unversionedDir.routes.reports).toBe('/api/reports');

    const firstReportId = getCatalog()[0]?.id ?? 'square';
    const v1DetailRes = await gateway.GET(
      new Request(
        `https://library.cs-object.com/api/v1/reports/${firstReportId}`,
        { headers: { 'x-forwarded-for': '198.51.100.12' } },
      ),
    );
    expect(v1DetailRes.status).toBe(200);
    expect(v1DetailRes.headers.get('cache-control')).toContain(
      's-maxage=86400',
    );
    expect(v1DetailRes.headers.get('ratelimit-policy')).toContain(
      `"${RATE_LIMIT_POLICY_NAME}"`,
    );
    expect(v1DetailRes.headers.get('ratelimit-remaining')).toBeNull();
    const v1Detail = (await v1DetailRes.json()) as {
      id: string;
      links: Record<string, string>;
    };
    expect(v1Detail.id).toBe(firstReportId);
    expect(v1Detail.links.definition).toBe(
      `/api/v1/reports/${firstReportId}/definition`,
    );
    expect(v1Detail.links.calculate).toBe(
      `/api/v1/reports/${firstReportId}/calculate`,
    );

    const reportsListRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/reports', {
        headers: { 'x-forwarded-for': '198.51.100.12' },
      }),
    );
    expect(reportsListRes.status).toBe(200);
    expect(reportsListRes.headers.get('cache-control')).toContain(
      's-maxage=86400',
    );
    expect(reportsListRes.headers.get('ratelimit-remaining')).toBeNull();

    const compatDetailRes = await gateway.GET(
      new Request(
        `https://library.cs-object.com/api/reports/${firstReportId}`,
        { headers: { 'x-forwarded-for': '198.51.100.13' } },
      ),
    );
    expect(compatDetailRes.status).toBe(200);
    expect(compatDetailRes.headers.get('link')).toContain(
      `<https://library.cs-object.com/api/v1/reports/${firstReportId}>; rel="successor-version"`,
    );
    const compatDetail = (await compatDetailRes.json()) as {
      links: Record<string, string>;
    };
    expect(compatDetail.links.definition).toBe(
      `/api/reports/${firstReportId}/definition`,
    );
  });

  test('/api/v1/sections supports Option A catalog routes, dynamic ?report_id= projection, compact list items, and problem+json errors', async () => {
    const chsListRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/chs-hf?q=168.3x6.3&report_id=en1993-chs',
      ),
    );
    expect(chsListRes.status).toBe(200);
    const chsList = (await chsListRes.json()) as {
      reportId: string;
      sections: Record<string, unknown>[];
    };
    expect(chsList.reportId).toBe('en1993-chs');
    expect(chsList.sections[0]?.inputs).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
    });
    expect('compatibleReportIds' in (chsList.sections[0] ?? {})).toBe(false);

    const chsFireDetailRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/chs-hf/168.3x6.3?report_id=en1993-chs-detailing-fire',
      ),
    );
    expect(chsFireDetailRes.status).toBe(200);
    const chsFireDetail = (await chsFireDetailRes.json()) as {
      reportId: string;
      section: {
        catalog: string;
        series: string;
        id: string;
        inputs: Record<string, number>;
        compatibleReportIds: string[];
      };
      links: {
        self: string;
        series: string;
        catalog: string;
        reports: { reportId: string; inputs: Record<string, number> }[];
      };
    };
    expect(chsFireDetail.reportId).toBe('en1993-chs-detailing-fire');
    expect(chsFireDetail.section.catalog).toBe('en');
    expect(chsFireDetail.section.inputs).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
    });
    expect(chsFireDetail.links.catalog).toBe('/api/v1/sections/en');
    expect(
      chsFireDetail.links.reports.find(
        (r) => r.reportId === 'en1993-chs-detailing-fire',
      )?.inputs,
    ).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
    });
    expect(
      chsFireDetail.links.reports.find(
        (r) => r.reportId === 'en1993-chs-effective-compression',
      )?.inputs,
    ).toEqual({
      outside_diameter: 168.3,
      wall_thickness: 6.3,
      manufacturing_process: 1,
    });

    if (existsSync(join(libraryDir, 'api', '_generated', 'definitions.json'))) {
      const chsDef = getDefinition('en1993-chs');
      const chsFireDef = getDefinition('en1993-chs-detailing-fire');
      const chsEffDef = getDefinition('en1993-chs-effective-compression');
      expect(chsDef).toBeDefined();
      expect(chsFireDef).toBeDefined();
      expect(chsEffDef).toBeDefined();
      if (!chsDef || !chsFireDef || !chsEffDef) {
        throw new Error('Expected generated definitions for CHS checks');
      }
      expect(() =>
        parseDevInputRequest(
          JSON.stringify({ inputs: chsList.sections[0]?.inputs }),
          chsDef,
        ),
      ).not.toThrow();
      expect(() =>
        parseDevInputRequest(
          JSON.stringify({ inputs: chsFireDetail.section.inputs }),
          chsFireDef,
        ),
      ).not.toThrow();
      expect(() =>
        parseDevInputRequest(
          JSON.stringify({
            inputs: chsFireDetail.links.reports.find(
              (r) => r.reportId === 'en1993-chs-effective-compression',
            )?.inputs,
          }),
          chsEffDef,
        ),
      ).not.toThrow();
    }

    const unknownCatalogRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1/sections/unknown'),
    );
    expect(unknownCatalogRes.status).toBe(404);
    expect(unknownCatalogRes.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const unknownCatalogBody = (await unknownCatalogRes.json()) as {
      code: string;
    };
    expect(unknownCatalogBody.code).toBe('section_catalog_not_found');

    const incompatibleRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub/457x191x82?report_id=en1993-chs',
      ),
    );
    expect(incompatibleRes.status).toBe(400);
    expect(incompatibleRes.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const incompatibleBody = (await incompatibleRes.json()) as { code: string };
    expect(incompatibleBody.code).toBe('invalid_request');

    const unknownReportRes = await gateway.GET(
      new Request(
        'https://library.cs-object.com/api/v1/sections/en/ub?report_id=does-not-exist',
      ),
    );
    expect(unknownReportRes.status).toBe(404);
    expect(unknownReportRes.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    const unknownReportBody = (await unknownReportRes.json()) as {
      code: string;
    };
    expect(unknownReportBody.code).toBe('report_not_found');
  });

  test('vercel.json drops api/pdf, enforces 15s maxDuration, rewrites /api/v1 before /api, and returns 410 Gone for report.pdf', async () => {
    const vercelConfig = JSON.parse(
      readFileSync(join(libraryDir, 'vercel.json'), 'utf8'),
    ) as {
      functions: Record<string, { maxDuration: number; memory: number }>;
      rewrites: { source: string; destination: string }[];
    };
    expect(vercelConfig.functions['api/pdf.ts']).toBeUndefined();
    expect(vercelConfig.functions['api/gateway.ts']?.maxDuration).toBe(15);
    expect(vercelConfig.functions['api/mcp.ts']?.maxDuration).toBe(15);
    expect(vercelConfig.functions['api/py/execute.py']?.maxDuration).toBe(15);

    const idxV1Root = vercelConfig.rewrites.findIndex(
      (r) => r.source === '/api/v1',
    );
    const idxV1Wild = vercelConfig.rewrites.findIndex(
      (r) => r.source === '/api/v1/:path*',
    );
    const idxApiWild = vercelConfig.rewrites.findIndex(
      (r) => r.source === '/api/:path*',
    );
    expect(idxV1Root).toBeGreaterThan(-1);
    expect(idxV1Wild).toBeGreaterThan(idxV1Root);
    expect(idxApiWild).toBeGreaterThan(idxV1Wild);

    const catchAllRule = vercelConfig.rewrites.find(
      (r) => r.destination === '/api/site?__path=/$1',
    );
    expect(catchAllRule).toBeDefined();
    const catchAllRegex = new RegExp(`^${catchAllRule?.source}$`);
    expect(catchAllRegex.test('/docs')).toBe(true);
    expect(catchAllRegex.test('/_vercel-other')).toBe(true);
    expect(catchAllRegex.test('/api/v1/reports')).toBe(false);
    expect(catchAllRegex.test('/_vercel/insights/script.js')).toBe(false);
    expect(catchAllRegex.test('/_vercel/insights/view')).toBe(false);

    const firstReportId = getCatalog()[0]?.id ?? 'square';
    if (existsSync(join(libraryDir, 'api', '_generated', 'definitions.json'))) {
      const pdfRes = await gateway.GET(
        new Request(
          `https://library.cs-object.com/api/v1/reports/${firstReportId}/runs/00000000-0000-4000-8000-000000000001/report.pdf`,
          { headers: { 'x-forwarded-for': '198.51.100.14' } },
        ),
      );
      expect(pdfRes.status).toBe(410);
      expect(pdfRes.headers.get('api-version')).toBe('1');
      expect(pdfRes.headers.get('ratelimit-policy')).toContain('"public-api"');
      const pdfBody = (await pdfRes.json()) as Record<string, unknown>;
      expect(pdfBody.code).toBe('pdf_not_hosted');
      expect(String(pdfBody.resolution)).toContain('/docs#local-pdf');
    }

    const pdfProblem = buildProblemDetails(
      new HttpError(410, 'Hosted PDF generation is disabled'),
    );
    expect(pdfProblem.status).toBe(410);
    expect(pdfProblem.body.code).toBe('pdf_not_hosted');
    expect(pdfProblem.body.resolution).toContain('@cs-object/react');
  });

  test('deterministicDefaultRunId is stable RFC 4122 UUID and hosted batch caps reject >100 rows and >256 KiB', async () => {
    const id1 = deterministicDefaultRunId('square', 'abc123');
    const id2 = deterministicDefaultRunId('square', 'abc123');
    const id3 = deterministicDefaultRunId('circle', 'abc123');
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    const firstReportId = getCatalog()[0]?.id ?? 'square';
    if (existsSync(join(libraryDir, 'api', '_generated', 'definitions.json'))) {
      const overBody = ' '.repeat(HOSTED_BATCH_MAX_BODY_BYTES + 16);
      const tooLargeRes = await gateway.POST(
        new Request(
          `https://library.cs-object.com/api/v1/reports/${firstReportId}/calculate/batch`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-forwarded-for': '198.51.100.18',
            },
            body: overBody,
          },
        ),
      );
      expect(tooLargeRes.status).toBe(413);
      expect(tooLargeRes.headers.get('ratelimit-policy')).toContain(
        '"public-api"',
      );
      const tooLargeBody = (await tooLargeRes.json()) as Record<
        string,
        unknown
      >;
      expect(tooLargeBody.code).toBe('payload_too_large');

      const overRows = Array.from(
        { length: HOSTED_BATCH_MAX_ROWS + 1 },
        () => ({}),
      );
      const tooManyRowsRes = await gateway.POST(
        new Request(
          `https://library.cs-object.com/api/v1/reports/${firstReportId}/calculate/batch`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-forwarded-for': '198.51.100.19',
            },
            body: JSON.stringify({ rows: overRows }),
          },
        ),
      );
      expect(tooManyRowsRes.status).toBe(400);
      const tooManyRowsBody = (await tooManyRowsRes.json()) as Record<
        string,
        unknown
      >;
      expect(String(tooManyRowsBody.error)).toContain(
        String(HOSTED_BATCH_MAX_ROWS),
      );
    }
  });

  test('consumeRateLimit enforces per-IP fixed windows and resets cleanly', () => {
    const reqA = new Request('https://library.cs-object.com/api/v1/reports', {
      headers: { 'x-forwarded-for': '198.51.100.20, 10.0.0.1' },
    });
    const reqB = new Request('https://library.cs-object.com/api/v1/reports', {
      headers: { 'x-real-ip': '198.51.100.21' },
    });

    const first = consumeRateLimit(reqA, {
      max: 2,
      windowSeconds: 30,
      nowMs: 1_000,
    });
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(first.headers['RateLimit-Policy']).toBe('"public-api";q=2;w=30');
    expect(first.headers.RateLimit).toBe('"public-api";r=1;t=30');
    expect(first.headers['Retry-After']).toBeUndefined();

    const second = consumeRateLimit(reqA, {
      max: 2,
      windowSeconds: 30,
      nowMs: 5_000,
    });
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);

    const third = consumeRateLimit(reqA, {
      max: 2,
      windowSeconds: 30,
      nowMs: 6_000,
    });
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.resetSeconds).toBe(25);
    expect(third.headers['Retry-After']).toBe('25');

    // Different client IP is unaffected
    const otherIp = consumeRateLimit(reqB, {
      max: 2,
      windowSeconds: 30,
      nowMs: 6_000,
    });
    expect(otherIp.allowed).toBe(true);
    expect(otherIp.remaining).toBe(1);

    // After window expiry, client A is allowed again
    const afterReset = consumeRateLimit(reqA, {
      max: 2,
      windowSeconds: 30,
      nowMs: 31_001,
    });
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.remaining).toBe(1);
  });

  test('REST gateway and POST /mcp enforce shared flat 60/min 429 with Retry-After while OPTIONS stays exempt', async () => {
    const restIp = '203.0.113.42';
    for (let i = 0; i < DEFAULT_RATE_LIMIT_MAX; i += 1) {
      const ok = await gateway.GET(
        new Request('https://library.cs-object.com/api/v1', {
          headers: { 'x-forwarded-for': restIp },
        }),
      );
      expect(ok.status).toBe(200);
    }

    const blockedRest = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1', {
        headers: { 'x-forwarded-for': restIp },
      }),
    );
    expect(blockedRest.status).toBe(429);
    expect(blockedRest.headers.get('content-type')).toBe(
      'application/problem+json; charset=utf-8',
    );
    expect(Number(blockedRest.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(blockedRest.headers.get('ratelimit-remaining')).toBe('0');
    const restProblem = (await blockedRest.json()) as Record<string, unknown>;
    expect(restProblem.code).toBe('rate_limit_exceeded');
    expect(restProblem.status).toBe(429);

    // CORS preflight remains exempt even for rate-limited IP
    const preflight = await gateway.OPTIONS(
      new Request('https://library.cs-object.com/api/v1', {
        method: 'OPTIONS',
        headers: { 'x-forwarded-for': restIp },
      }),
    );
    expect(preflight.status).toBe(204);

    // POST /mcp shares the same flat per-IP quota and returns HTTP 429 + Retry-After
    const blockedMcp = await mcp.POST(
      new Request('https://library.cs-object.com/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': restIp,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
    );
    expect(blockedMcp.status).toBe(429);
    expect(Number(blockedMcp.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(blockedMcp.headers.get('ratelimit-remaining')).toBe('0');
    const mcpProblem = (await blockedMcp.json()) as {
      error: { code: number; data: { code: string } };
    };
    expect(mcpProblem.error.code).toBe(-32029);
    expect(mcpProblem.error.data.code).toBe('rate_limit_exceeded');
  });

  test('/changes, canonical calc/changes routes, 308 legacy /calc redirects, and buildLibraryHistory git patches', async () => {
    const routeIndex = getRouteIndex();
    const firstId = getCatalog()[0]?.id ?? 'en1993-elastic-constants';
    const firstCanonicalPath = routeIndex.pathById.get(firstId);
    expect(firstCanonicalPath).toBeTruthy();

    const changesHtml = await site.GET(
      new Request('https://library.cs-object.com/changes', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(changesHtml.status).toBe(200);
    expect(changesHtml.headers.get('content-type')).toContain('text/html');
    expect(await changesHtml.text()).toContain(
      '<link rel="canonical" href="https://library.cs-object.com/changes" />',
    );

    const changesMd = await site.GET(
      new Request('https://library.cs-object.com/changes', {
        headers: { Accept: 'text/markdown' },
      }),
    );
    expect(changesMd.status).toBe(200);
    expect(changesMd.headers.get('content-type')).toContain('text/markdown');
    expect(await changesMd.text()).toContain(`${firstCanonicalPath}/changes`);

    const canonicalChangesHtml = await site.GET(
      new Request(
        `https://library.cs-object.com${firstCanonicalPath}/changes?ignored=1`,
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(canonicalChangesHtml.status).toBe(200);
    const canonicalChangesBody = await canonicalChangesHtml.text();
    expect(canonicalChangesBody).toContain(
      `<link rel="canonical" href="https://library.cs-object.com${firstCanonicalPath}/changes" />`,
    );

    const canonicalChangesMd = await site.GET(
      new Request(
        `https://library.cs-object.com${firstCanonicalPath}/changes`,
        {
          headers: { Accept: 'text/markdown' },
        },
      ),
    );
    expect(canonicalChangesMd.status).toBe(200);
    expect(await canonicalChangesMd.text()).toContain(
      `/history/${firstId}.json`,
    );

    const canonicalDirectHtml = await site.GET(
      new Request(`https://library.cs-object.com${firstCanonicalPath}`, {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(canonicalDirectHtml.status).toBe(200);

    // Legacy /calc/<id> and /calc/<id>/changes return HTTP 308 permanent redirects
    // preserving user query params and stripping Vercel's synthetic __path param.
    const legacyCalcRedirect = await site.GET(
      new Request(
        `https://library.cs-object.com/api/site?__path=/calc/${firstId}&foo=42`,
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(legacyCalcRedirect.status).toBe(308);
    expect(legacyCalcRedirect.headers.get('location')).toBe(
      `${firstCanonicalPath}?foo=42`,
    );

    const legacyCalcChangesRedirect = await site.GET(
      new Request(
        `https://library.cs-object.com/api/site?__path=/calc/${firstId}/changes&tab=diff`,
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(legacyCalcChangesRedirect.status).toBe(308);
    expect(legacyCalcChangesRedirect.headers.get('location')).toBe(
      `${firstCanonicalPath}/changes?tab=diff`,
    );

    const unknownCalc = await site.GET(
      new Request('https://library.cs-object.com/calc/does-not-exist/changes', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(unknownCalc.status).toBe(404);

    const unknownCalcDirect = await site.GET(
      new Request('https://library.cs-object.com/calc/does-not-exist', {
        headers: { Accept: 'text/html' },
      }),
    );
    expect(unknownCalcDirect.status).toBe(404);

    const postCalcChanges = await site.POST(
      new Request(
        `https://library.cs-object.com${firstCanonicalPath}/changes`,
        {
          method: 'POST',
        },
      ),
    );
    expect(postCalcChanges.status).toBe(405);

    const { buildLibraryHistory } = await import(
      '../../library/scripts/build-history.mjs'
    );
    const built = buildLibraryHistory(libraryDir, { maxCommits: 40 }) as {
      readonly index: {
        readonly shallow: boolean;
        readonly reports: readonly {
          readonly id: string;
          readonly revisionCount: number;
        }[];
      };
      readonly byId: ReadonlyMap<
        string,
        {
          readonly id: string;
          readonly commits: readonly {
            readonly sha: string;
            readonly categoryCounts: Record<string, number>;
            readonly stepPreviews: readonly {
              readonly stepNumber?: number;
              readonly glyph: string;
              readonly category: string;
            }[];
            readonly changes: readonly {
              readonly status: string;
              readonly key: string;
              readonly category: string;
              readonly changedAspects: readonly string[];
              readonly after?: {
                readonly kind: string;
                readonly stepNumber?: number;
                readonly description: string;
                readonly comment: string;
                readonly expr?: { readonly kind: string };
              };
              readonly before?: {
                readonly kind: string;
                readonly stepNumber?: number;
                readonly description: string;
                readonly comment: string;
                readonly expr?: { readonly kind: string };
              };
            }[];
          }[];
        }
      >;
    };
    expect(built.index.reports.length).toBeGreaterThanOrEqual(100);
    expect(built.byId.has('en1993-perry-robertson-buckling')).toBe(true);
    expect(built.byId.has('en1993-chs-capacity-compression')).toBe(true);

    if (!built.index.shallow) {
      const perry = built.byId.get('en1993-perry-robertson-buckling');
      expect(perry?.commits.length).toBeGreaterThan(0);
      const revision = perry?.commits[0];
      expect(revision?.changes.length).toBeGreaterThan(0);
      expect(revision?.changes[0]?.after?.expr?.kind).toBeTruthy();
      expect(revision?.changes[0]?.after?.stepNumber).toBeGreaterThan(0);
      expect(revision?.stepPreviews.length).toBeGreaterThan(0);

      const chsComp = built.byId.get('en1993-chs-capacity-compression');
      expect(chsComp?.commits.length).toBeGreaterThan(0);
      const chsMathRevision = chsComp?.commits.find(
        (rev) =>
          rev.categoryCounts.math > 0 && rev.categoryCounts.editorial > 0,
      );
      expect(chsMathRevision).toBeDefined();
      const chsAspects = chsMathRevision?.changes.flatMap(
        (c) => c.changedAspects,
      );
      expect(chsAspects).toContain('description');
      expect(chsAspects).toContain('comment');
      expect(chsAspects).toContain('formula');
      expect(chsMathRevision?.categoryCounts.math).toBeGreaterThan(0);
      expect(chsMathRevision?.categoryCounts.editorial).toBeGreaterThan(0);
    }

    // Deterministic 2-commit synthetic repo check (runs identically in shallow CI clones)
    const scratchRepo = mkdtempSync(join(tmpdir(), 'cso-history-test-'));
    try {
      const scratchLib = join(scratchRepo, 'library');
      const calcDir = join(scratchLib, 'calculations', 'demo');
      mkdirSync(calcDir, { recursive: true });
      writeFileSync(
        join(scratchLib, 'reports.json'),
        JSON.stringify([
          {
            id: 'demo-beam',
            title: 'Demo beam check',
            group: 'Demo',
            source: 'calculations/demo/beam.cso.py',
            function: 'calculate',
          },
        ]),
      );
      const calcFile = join(calcDir, 'beam.cso.py');
      const runGitInTmp = (args: string[]) =>
        execFileSync('git', args, {
          cwd: scratchRepo,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Test',
            GIT_AUTHOR_EMAIL: 'test@example.com',
            GIT_COMMITTER_NAME: 'Test',
            GIT_COMMITTER_EMAIL: 'test@example.com',
          },
          stdio: 'pipe',
        });
      runGitInTmp(['init', '-b', 'main']);
      writeFileSync(
        calcFile,
        [
          'from typing import Annotated',
          'from cso_python import CalculationResults, calculation, symbol',
          '',
          '@calculation(id="demo-beam", title="Demo beam check", metadata={"keyOutputs": ["moment"]})',
          'def calculate(',
          '    load: Annotated[float, symbol(glyph="w", description="Line load", unit="kN/m")] = 10.0,',
          '    span: Annotated[float, symbol(glyph="L", description="Beam span", unit="m")] = 6.0,',
          ') -> CalculationResults:',
          '    moment: Annotated[float, symbol(glyph="M", description="Bending moment", unit="kNm", comment="Old note")] = load * span**2 / 8.0',
          '    return {"moment": moment}',
          '',
        ].join('\n'),
      );
      runGitInTmp(['add', '.']);
      runGitInTmp(['commit', '-m', 'feat(library): add demo beam']);

      writeFileSync(
        calcFile,
        [
          'from typing import Annotated',
          'from cso_python import CalculationResults, calculation, symbol',
          '',
          '@calculation(id="demo-beam", title="Demo beam check", metadata={"keyOutputs": ["moment"]})',
          'def calculate(',
          '    load: Annotated[float, symbol(glyph="w", description="Line load", unit="kN/m")] = 10.0,',
          '    span: Annotated[float, symbol(glyph="L", description="Beam span", unit="m")] = 6.0,',
          ') -> CalculationResults:',
          '    moment: Annotated[float, symbol(glyph="M", description="Design bending moment", unit="kNm", comment="Updated clause")] = 1.35 * load * span**2 / 8.0',
          '    return {"moment": moment}',
          '',
        ].join('\n'),
      );
      runGitInTmp(['add', '.']);
      runGitInTmp([
        'commit',
        '-m',
        'fix(library): apply load factor to moment',
      ]);

      const synthetic = buildLibraryHistory(scratchLib, { maxCommits: 10 }) as {
        readonly byId: ReadonlyMap<
          string,
          {
            readonly commits: readonly {
              readonly categoryCounts: Record<string, number>;
              readonly stepPreviews: readonly {
                readonly stepNumber?: number;
                readonly isKeyOutput?: boolean;
              }[];
              readonly changes: readonly {
                readonly changedAspects: readonly string[];
                readonly after?: { readonly stepNumber?: number };
              }[];
            }[];
          }
        >;
      };
      const demo = synthetic.byId.get('demo-beam');
      // Only the post-initial revision is emitted (initial commit omitted)
      expect(demo?.commits).toHaveLength(1);
      const rev = demo?.commits[0];
      expect(rev?.categoryCounts.math).toBe(1);
      expect(rev?.stepPreviews[0]?.stepNumber).toBe(3);
      expect(rev?.stepPreviews[0]?.isKeyOutput).toBe(true);
      expect(rev?.changes[0]?.after?.stepNumber).toBe(3);
      expect(rev?.changes[0]?.changedAspects).toEqual(
        expect.arrayContaining(['formula', 'description', 'comment']),
      );

      // Verify git mv preserves prior formula revisions across directory moves
      const movedDir = join(
        scratchLib,
        'calculations',
        'standards',
        'en1993',
        'gen1',
        'cen',
        'assemblies',
        'demo',
      );
      mkdirSync(movedDir, { recursive: true });
      runGitInTmp([
        'mv',
        'library/calculations/demo/beam.cso.py',
        'library/calculations/standards/en1993/gen1/cen/assemblies/demo/beam.cso.py',
      ]);
      writeFileSync(
        join(scratchLib, 'reports.json'),
        JSON.stringify([
          {
            id: 'demo-beam',
            title: 'Demo beam check',
            group: 'Demo',
            source:
              'calculations/standards/en1993/gen1/cen/assemblies/demo/beam.cso.py',
            function: 'calculate',
          },
        ]),
      );
      runGitInTmp(['add', '.']);
      runGitInTmp(['commit', '-m', 'refactor(library): move demo beam']);
      const afterMove = buildLibraryHistory(scratchLib, { maxCommits: 10 }) as {
        readonly byId: ReadonlyMap<
          string,
          {
            readonly commits: readonly {
              readonly categoryCounts: Record<string, number>;
              readonly changes: readonly {
                readonly changedAspects: readonly string[];
              }[];
            }[];
          }
        >;
      };
      const movedDemo = afterMove.byId.get('demo-beam');
      expect(movedDemo?.commits).toHaveLength(1);
      expect(movedDemo?.commits[0]?.categoryCounts.math).toBe(1);
      expect(movedDemo?.commits[0]?.changes[0]?.changedAspects).toEqual(
        expect.arrayContaining(['formula', 'description', 'comment']),
      );
    } finally {
      rmSync(scratchRepo, { recursive: true, force: true });
    }

    const { exprEquals } = await import('../../library/src/history/types.ts');
    expect(
      exprEquals({ kind: 'num', value: 1.0 }, { kind: 'num', value: 1 }),
    ).toBe(true);
    expect(
      exprEquals({ kind: 'num', value: 1.0 }, { kind: 'num', value: 1.25 }),
    ).toBe(false);
  }, 120_000);

  test('Option 2 canonical calculation routes, Class 1 302 fallbacks, /tables/en/{series}/{mode}, and query-stripped SSR canonicals', async () => {
    // 1. Canonical calculation paths across assemblies, clauses, and core geometry
    const sampleRoutes = [
      {
        path: '/standards/en1993/gen1/cen/hot-rolled-i/beam-check',
        reportId: 'en1993-hot-formed-i-beam-check',
        query: '?section_depth=460&applied_moment_y=250',
      },
      {
        path: '/standards/en1993/gen1/uk/hot-rolled-i/beam-check',
        reportId: 'uk-en1993-hot-rolled-i-beam-check',
        query: '?section_depth=460',
      },
      {
        path: '/standards/en1993/gen1/de/clauses/national-annex',
        reportId: 'de-en1993-national-annex',
        query: '?gamma_m0=1.0',
      },
      {
        path: '/standards/en1993/gen1/cen/clauses/elastic-constants',
        reportId: 'en1993-elastic-constants',
        query: '',
      },
      {
        path: '/geometry/sections/i-beam',
        reportId: 'i-beam-section-properties',
        query: '?h=300',
      },
      {
        path: '/geometry/primitives/fillet-pna',
        reportId: 'geometry-fillet-zone-pna',
        query: '?r=15',
      },
    ] as const;

    for (const sample of sampleRoutes) {
      const htmlRes = site.GET(
        new Request(
          `https://library.cs-object.com/api/site?__path=${encodeURIComponent(sample.path)}${sample.query ? `&${sample.query.slice(1)}` : ''}`,
          { headers: { Accept: 'text/html' } },
        ),
      );
      expect(htmlRes.status, sample.path).toBe(200);
      expect(htmlRes.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(htmlRes.headers.get('vary')).toBe('Accept');
      const html = await htmlRes.text();
      expect(html).toContain(
        `<link rel="canonical" href="https://library.cs-object.com${sample.path}" />`,
      );
      expect(html).toContain(
        `<meta property="og:url" content="https://library.cs-object.com${sample.path}" />`,
      );
      expect(html).not.toContain('section_depth=460');
      expect(html).not.toContain('__path=');
      expect(html).toContain(`<code>${sample.reportId}</code>`);

      const mdRes = site.GET(
        new Request(`https://library.cs-object.com${sample.path}`, {
          headers: { Accept: 'text/markdown' },
        }),
      );
      expect(mdRes.status, sample.path).toBe(200);
      expect(mdRes.headers.get('content-type')).toBe(
        'text/markdown; charset=utf-8',
      );
      expect(mdRes.headers.get('vary')).toBe('Accept');
      const md = await mdRes.text();
      expect(md).toContain(`https://library.cs-object.com${sample.path}`);
      expect(md).toContain(`/api/v1/reports/${sample.reportId}`);
    }

    // 2. Class 1 jurisdiction 302 fallback for supported non-CEN bases (de, uk),
    //    stripping __path and normalizing basis without duplicates.
    const deFallback = site.GET(
      new Request(
        'https://library.cs-object.com/api/site?__path=/standards/en1993/gen1/de/hot-rolled-i/beam-check&section_depth=460&basis=uk',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(deFallback.status).toBe(302);
    expect(deFallback.headers.get('location')).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check?section_depth=460&basis=de',
    );

    const ukClass1Fallback = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/uk/hot-rolled-i/compression?section_depth=300',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(ukClass1Fallback.status).toBe(302);
    expect(ukClass1Fallback.headers.get('location')).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/compression?section_depth=300&basis=uk',
    );

    const ukPropertiesFallback = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/uk/hot-rolled-i/properties',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(ukPropertiesFallback.status).toBe(302);
    expect(ukPropertiesFallback.headers.get('location')).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/properties?basis=uk',
    );

    const deBeamCheckFallback = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/de/hot-rolled-i/beam-check',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(deBeamCheckFallback.status).toBe(302);
    expect(deBeamCheckFallback.headers.get('location')).toBe(
      '/standards/en1993/gen1/cen/hot-rolled-i/beam-check?basis=de',
    );

    // Mixed-case or percent-encoded Class 3 UK overlay URLs MUST 404 (never silently fall back to CEN!)
    for (const nonCanonicalOverlayPath of [
      '/standards/en1993/gen1/UK/hot-rolled-i/beam-check',
      '/standards/EN1993/gen1/uk/hot-rolled-i/beam-check',
      '/standards/en1993/gen1/uk/hot-rolled-i/beam%2Dcheck',
    ]) {
      const res = site.GET(
        new Request(`https://library.cs-object.com${nonCanonicalOverlayPath}`, {
          headers: { Accept: 'text/html' },
        }),
      );
      expect(res.status, nonCanonicalOverlayPath).toBe(404);
    }

    // Multi-slash root pathnames must agree between GET (200) and POST (405)
    expect(
      site.GET(
        new Request('https://library.cs-object.com///', {
          headers: { Accept: 'text/html' },
        }),
      ).status,
    ).toBe(200);
    expect(
      site.POST(
        new Request('https://library.cs-object.com///', {
          method: 'POST',
        }),
      ).status,
    ).toBe(405);
    expect(
      site.GET(
        new Request('https://library.cs-object.com/api/site?__path=///', {
          headers: { Accept: 'text/html' },
        }),
      ).status,
    ).toBe(200);
    expect(
      site.POST(
        new Request('https://library.cs-object.com/api/site?__path=///', {
          method: 'POST',
        }),
      ).status,
    ).toBe(405);

    // Arbitrary unsupported jurisdiction segments MUST 404 (never fallback-redirect)
    const invalidJurisdiction = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/zz/hot-rolled-i/beam-check',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(invalidJurisdiction.status).toBe(404);

    // Non-existent clause under supported jurisdiction MUST 404
    const missingClause = site.GET(
      new Request(
        'https://library.cs-object.com/standards/en1993/gen1/de/clauses/does-not-exist',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(missingClause.status).toBe(404);

    // 3. Canonical /tables/en/{series}/{mode} SSR HTML (query-stripped canonical) & Markdown
    const tableHtmlRes = site.GET(
      new Request(
        'https://library.cs-object.com/tables/en/ub/beam-check?basis=uk&applied_moment_y=250',
        { headers: { Accept: 'text/html' } },
      ),
    );
    expect(tableHtmlRes.status).toBe(200);
    expect(tableHtmlRes.headers.get('vary')).toBe('Accept');
    const tableHtml = await tableHtmlRes.text();
    expect(tableHtml).toContain(
      '<link rel="canonical" href="https://library.cs-object.com/tables/en/ub/beam-check" />',
    );
    expect(tableHtml).toContain(
      '<meta property="og:url" content="https://library.cs-object.com/tables/en/ub/beam-check" />',
    );
    expect(tableHtml).not.toContain('applied_moment_y=250');
    expect(tableHtml).toContain('Universal Beams (UB)');
    expect(tableHtml).toContain(
      'EN 1993: Hot-rolled I-section ULS beam design check',
    );
    expect(tableHtml).toContain(
      'UK NA to BS EN 1993: Hot-rolled I-section ULS beam design check',
    );

    const tableMdRes = site.GET(
      new Request(
        'https://library.cs-object.com/tables/en/ub/beam-check?basis=uk',
        { headers: { Accept: 'text/markdown' } },
      ),
    );
    expect(tableMdRes.status).toBe(200);
    expect(tableMdRes.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    const tableMd = await tableMdRes.text();
    expect(tableMd).toContain('Universal Beams (UB)');
    expect(tableMd).toContain(
      'https://library.cs-object.com/tables/en/ub/beam-check',
    );
    expect(tableMd).toContain(
      '[EN 1993: Hot-rolled I-section ULS beam design check](https://library.cs-object.com/standards/en1993/gen1/cen/hot-rolled-i/beam-check)',
    );
    expect(tableMd).toContain(
      '[UK NA to BS EN 1993: Hot-rolled I-section ULS beam design check](https://library.cs-object.com/standards/en1993/gen1/uk/hot-rolled-i/beam-check)',
    );

    // Shape-accurate table titles on CHS (no false LTB or web transverse force)
    const chsBendingHtml = await site
      .GET(
        new Request(
          'https://library.cs-object.com/tables/en/chs-hf/bending-ltb',
          { headers: { Accept: 'text/html' } },
        ),
      )
      .text();
    expect(chsBendingHtml).toContain('Bending Resistance');
    expect(chsBendingHtml).not.toContain('Bending &amp; LTB');
    expect(chsBendingHtml).toContain(
      'EN 1993: Circular hollow section bending resistance',
    );

    // REST /api/v1/reports & series table payload propagate shortTitle and reportTitle
    const reportsList = (await (
      await gateway.GET(
        new Request('https://library.cs-object.com/api/v1/reports'),
      )
    ).json()) as Array<{
      id: string;
      title: string;
      shortTitle?: string;
    }>;
    const beamSummary = reportsList.find(
      (item) => item.id === 'en1993-hot-formed-i-beam-check',
    );
    expect(beamSummary?.shortTitle).toBe('ULS beam check');
    expect(reportsList.every((item) => Boolean(item.shortTitle))).toBe(true);

    if (existsSync(join(libraryDir, 'api', '_generated', 'definitions.json'))) {
      const ipeTableRes = await gateway.GET(
        new Request(
          'https://library.cs-object.com/api/v1/sections/en/ipe/tables/properties',
        ),
      );
      expect(ipeTableRes.status).toBe(200);
      const ipeTablePayload = (await ipeTableRes.json()) as {
        reportId: string;
        reportTitle?: string;
      };
      expect(ipeTablePayload.reportId).toBe('en1993-hot-formed-i-section');
      expect(ipeTablePayload.reportTitle).toBe(
        'EN 1993: Hot-rolled I-section properties',
      );
    }

    // Incompatible (series, mode) or unknown series/catalog MUST 404
    expect(
      site.GET(
        new Request(
          'https://library.cs-object.com/tables/en/ehs-hf/beam-check',
          {
            headers: { Accept: 'text/html' },
          },
        ),
      ).status,
    ).toBe(404);
    expect(
      site.GET(
        new Request(
          'https://library.cs-object.com/tables/en/unknown-series/properties',
          { headers: { Accept: 'text/html' } },
        ),
      ).status,
    ).toBe(404);
    expect(
      site.GET(
        new Request('https://library.cs-object.com/tables/us/ipe/properties', {
          headers: { Accept: 'text/html' },
        }),
      ).status,
    ).toBe(404);
  });
});
