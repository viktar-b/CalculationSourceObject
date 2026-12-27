import type { CatalogReportSummary } from '@cs-object/core';
import {
  getSectionSeriesSummary,
  listSectionSeries,
} from '../../catalog/index.ts';
import type { SectionSeriesId } from '../../src/catalog/api.ts';
import {
  buildCanonicalTablePath,
  buildLibraryRouteIndex,
  deriveCanonicalCalcPath,
  type LibraryRouteIndex,
  listAllValidTablePaths,
} from '../../src/lib/routes.ts';
import {
  getReportIdForShapeMode,
  getSupportedModesForShape,
  resolveTableModeMeta,
  type TableModeId,
} from '../../src/tables/table-config.ts';
import type { RouteMetaEntry } from './manifest.ts';
import {
  DISCUSSIONS_URL,
  GITHUB_PROFILE_URL,
  ISSUES_URL,
  LEGAL_URL,
  LICENSE_URL,
  MAIN_SITE_URL,
  NPM_CLI_URL,
  NPM_CORE_URL,
  NPM_CREATE_URL,
  NPM_REACT_URL,
  OG_IMAGE_URL,
  PYPI_PACKAGE_URL,
  REPOSITORY_URL,
  SECURITY_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ORIGIN,
} from './site-config.ts';

export const HEAD_START_MARKER = '<!--cso-head-start-->';
export const HEAD_END_MARKER = '<!--cso-head-end-->';
export const PRERENDER_START_MARKER = '<!--cso-prerender-start-->';
export const PRERENDER_END_MARKER = '<!--cso-prerender-end-->';

export interface SpaRouteDocumentMetadata {
  readonly title: string;
  readonly description: string;
  readonly canonicalPath: string;
  readonly twitterDescription?: string;
}

interface GroupSummary {
  readonly group: string;
  readonly count: number;
  readonly examples: readonly { readonly id: string; readonly title: string }[];
  readonly standards: readonly string[];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function summarizeGroups(
  catalog: readonly CatalogReportSummary[],
): readonly GroupSummary[] {
  const byGroup = new Map<
    string,
    {
      count: number;
      examples: { id: string; title: string }[];
      standards: Set<string>;
    }
  >();
  for (const item of catalog) {
    const group = item.group?.trim() || 'Calculations';
    let entry = byGroup.get(group);
    if (!entry) {
      entry = { count: 0, examples: [], standards: new Set<string>() };
      byGroup.set(group, entry);
    }
    entry.count += 1;
    if (entry.examples.length < 3) {
      entry.examples.push({ id: item.id, title: item.title });
    }
    for (const std of item.standards ?? []) {
      entry.standards.add(std);
    }
  }
  return Array.from(byGroup.entries()).map(([group, entry]) => ({
    group,
    count: entry.count,
    examples: entry.examples,
    standards: Array.from(entry.standards).slice(0, 4),
  }));
}

function renderStandardPageShell(options: {
  readonly title: string;
  readonly description: string;
  readonly canonicalUrl: string;
  readonly siteType: 'content' | 'app';
  readonly bodyHtml: string;
}): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(options.title)}</title>
    <meta name="description" content="${escapeHtml(options.description)}" />
    <meta name="is-agentic-site-type" content="${options.siteType}" />
    <link rel="canonical" href="${escapeHtml(options.canonicalUrl)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="api-catalog" href="${escapeHtml(new URL('/.well-known/api-catalog', options.canonicalUrl).toString())}" />
    <link rel="describedby" href="${escapeHtml(new URL('/openapi.json', options.canonicalUrl).toString())}" type="application/vnd.oai.openapi+json" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${escapeHtml(options.title)}" />
    <meta property="og:description" content="${escapeHtml(options.description)}" />
    <meta property="og:url" content="${escapeHtml(options.canonicalUrl)}" />
    <meta property="og:image" content="${escapeHtml(OG_IMAGE_URL)}" />
    <style>
      body{margin:0;background:#f6f5f1;color:#111827;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}
      main{max-width:56rem;margin:0 auto;padding:2rem 1.25rem 4rem}
      header{border-bottom:1px solid #d1d5db;padding-bottom:1.25rem;margin-bottom:2rem}
      nav a{margin-right:1rem;color:#111827}
      h1{font-size:2rem;line-height:1.2;margin:.5rem 0}
      h2{font-size:1.35rem;margin:2rem 0 .75rem;border-bottom:1px solid #e5e7eb;padding-bottom:.25rem}
      h3{font-size:1.05rem;margin:1.25rem 0 .5rem}
      code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;background:#e5e7eb;padding:.1rem .3rem;border-radius:3px}
      pre{background:#111827;color:#f9fafb;padding:1rem;overflow-x:auto;border-radius:6px}
      pre code{background:transparent;padding:0;color:inherit}
      table{width:100%;border-collapse:collapse;background:#fff;margin:1rem 0}
      th,td{border:1px solid #d1d5db;padding:.55rem .7rem;text-align:left;vertical-align:top}
      th{background:#f3f4f6}
      footer{margin-top:3rem;padding-top:1rem;border-top:1px solid #d1d5db;font-size:.9rem;color:#374151}
      footer a{margin-right:1rem;color:#111827}
    </style>
  </head>
  <body>
    <main>
${options.bodyHtml}
      <footer>
        <a href="/">Library</a>
        <a href="/tables">Series Tables</a>
        <a href="/developers">Developers</a>
        <a href="/docs">API Docs</a>
        <a href="/mcp">MCP Server</a>
        <a href="/about">About</a>
        <a href="/contact">Contact</a>
        <a href="/privacy">Privacy</a>
        <a href="${escapeHtml(REPOSITORY_URL)}">GitHub</a>
      </footer>
    </main>
  </body>
</html>
`;
}

export function buildHomeJsonLd(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
) {
  const base = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${base}/#organization`,
        name: 'CalculationSourceObject',
        url: MAIN_SITE_URL,
        sameAs: [
          GITHUB_PROFILE_URL,
          REPOSITORY_URL,
          NPM_CLI_URL,
          NPM_CREATE_URL,
          PYPI_PACKAGE_URL,
        ],
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'technical support and issue tracker',
          url: ISSUES_URL,
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${base}/#website`,
        name: SITE_NAME,
        url: `${base}/`,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
        publisher: { '@id': `${base}/#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${base}/#app`,
        name: SITE_NAME,
        applicationCategory: 'EngineeringApplication',
        operatingSystem: 'Web, HTTP REST API, MCP',
        url: `${base}/`,
        description: `${SITE_DESCRIPTION} Serves ${catalog.length} independently verified engineering calculations with static input/output schemas, batch evaluation, Streamable HTTP MCP tools, and verifiable HTML/PDF/JSON reports.`,
        isAccessibleForFree: true,
        license: LICENSE_URL,
        softwareHelp: `${base}/docs`,
        author: { '@id': `${base}/#organization` },
        sameAs: [MAIN_SITE_URL, REPOSITORY_URL, NPM_CLI_URL, PYPI_PACKAGE_URL],
        keywords: [
          'Eurocode 3',
          'EN 1993',
          'structural steel calculations',
          'section properties',
          'CalculationSourceObject',
          'engineering calculation API',
          'MCP server',
        ],
      },
      {
        '@type': 'WebAPI',
        '@id': `${base}/#api`,
        name: `${SITE_NAME} REST API`,
        url: `${base}/api/v1`,
        documentation: `${base}/docs`,
        termsOfService: LEGAL_URL,
        provider: { '@id': `${base}/#organization` },
      },
    ],
  };
}

function resolveReportCanonicalPath(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
  routeIndex?: LibraryRouteIndex,
): string {
  return (
    routeIndex?.pathById.get(report.id) ??
    (report.source ? deriveCanonicalCalcPath(report.source) : undefined) ??
    `/calc/${encodeURIComponent(report.id)}`
  );
}

function stripQueryAndHash(pathname: string): string {
  const withoutHash = pathname.split('#', 1)[0] ?? '/';
  const withoutQuery = withoutHash.split('?', 1)[0] ?? '/';
  const withSlash = withoutQuery.startsWith('/')
    ? withoutQuery
    : `/${withoutQuery}`;
  return withSlash.replace(/\/+$/u, '') || '/';
}

export function renderSpaHeadTags(
  metadata: SpaRouteDocumentMetadata,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const cleanPath = stripQueryAndHash(metadata.canonicalPath);
  const canonicalUrl = cleanPath === '/' ? `${base}/` : `${base}${cleanPath}`;
  const twitterDescription =
    metadata.twitterDescription ?? metadata.description;
  return [
    `    <title>${escapeHtml(metadata.title)}</title>`,
    `    <meta name="description" content="${escapeHtml(metadata.description)}" />`,
    `    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `    <meta property="og:title" content="${escapeHtml(metadata.title)}" />`,
    `    <meta property="og:description" content="${escapeHtml(metadata.description)}" />`,
    `    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `    <meta name="twitter:title" content="${escapeHtml(metadata.title)}" />`,
    `    <meta name="twitter:description" content="${escapeHtml(twitterDescription)}" />`,
  ].join('\n');
}

export function renderSpaRouteHtml(
  templateHtml: string,
  metadata: SpaRouteDocumentMetadata,
  fallbackMarkup: string,
  origin = SITE_ORIGIN,
): string {
  let html = templateHtml;
  const headStart = html.indexOf(HEAD_START_MARKER);
  const headEnd = html.indexOf(HEAD_END_MARKER);
  if (headStart !== -1 && headEnd !== -1 && headEnd > headStart) {
    html =
      html.slice(0, headStart + HEAD_START_MARKER.length) +
      '\n' +
      renderSpaHeadTags(metadata, origin) +
      '\n    ' +
      html.slice(headEnd);
  }

  const bodyStart = html.indexOf(PRERENDER_START_MARKER);
  const bodyEnd = html.indexOf(PRERENDER_END_MARKER);
  if (bodyStart !== -1 && bodyEnd !== -1 && bodyEnd > bodyStart) {
    return (
      html.slice(0, bodyStart + PRERENDER_START_MARKER.length) +
      '\n' +
      fallbackMarkup +
      '\n      ' +
      html.slice(bodyEnd)
    );
  }
  const rootMarker = '<div id="root"></div>';
  const rootIdx = html.indexOf(rootMarker);
  if (rootIdx !== -1) {
    return (
      html.slice(0, rootIdx) +
      `<div id="root">${PRERENDER_START_MARKER}\n${fallbackMarkup}\n${PRERENDER_END_MARKER}</div>` +
      html.slice(rootIdx + rootMarker.length)
    );
  }
  return html;
}

export function renderHomeFallbackMarkup(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
  routeIndex?: LibraryRouteIndex,
): string {
  const base = origin.replace(/\/+$/, '');
  const index = routeIndex ?? buildLibraryRouteIndex(catalog);
  const groups = summarizeGroups(catalog);
  const reportCount = catalog.length;
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const groupItems = groups
    .map((group) => {
      const examples = group.examples
        .map((example) => {
          const summary = catalogById.get(example.id) ?? example;
          const href = resolveReportCanonicalPath(summary, index);
          return `<a href="${escapeHtml(href)}"><code>${escapeHtml(example.id)}</code></a>`;
        })
        .join(', ');
      const standards =
        group.standards.length > 0
          ? ` — Standards: ${escapeHtml(group.standards.join(', '))}`
          : '';
      return `          <li><strong>${escapeHtml(group.group)}</strong> (${group.count} calculations${standards}). Examples: ${examples}.</li>`;
    })
    .join('\n');

  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    '    <h1>CSO Calculation Library</h1>',
    `    <p>${escapeHtml(SITE_DESCRIPTION)} Browse ${reportCount} maintained calculations interactively in this workspace or call them programmatically through the public REST API and Streamable HTTP MCP server with zero authentication.</p>`,
    '    <nav aria-label="Library documentation and machine-readable indexes">',
    '      <ul>',
    '        <li><a href="/tables">Interactive Series Resistance &amp; Member Sizing Tables (<code>/tables</code>)</a></li>',
    '        <li><a href="/changes">Calculation Revision History (<code>/changes</code>)</a></li>',
    '        <li><a href="/developers">Developer Portal (REST API, MCP, CLI)</a></li>',
    '        <li><a href="/docs">API Documentation and Quickstart</a></li>',
    '        <li><a href="/mcp">Streamable HTTP MCP Server (<code>/mcp</code>)</a></li>',
    '        <li><a href="/api/v1">JSON API Directory (<code>GET /api/v1</code>)</a></li>',
    '        <li><a href="/api/v1/reports">Full Calculation Catalog (<code>GET /api/v1/reports</code>)</a></li>',
    '        <li><a href="/api/v1/sections">Standard Steel Section Catalog (<code>GET /api/v1/sections</code>)</a></li>',
    '        <li><a href="/openapi.json">OpenAPI 3.1 Specification (<code>/openapi.json</code>)</a></li>',
    '        <li><a href="/.well-known/api-catalog">RFC 9727 API Catalog (<code>/.well-known/api-catalog</code>)</a></li>',
    '        <li><a href="/.well-known/agent-skills/index.json">Agent Skill Discovery (<code>/.well-known/agent-skills/index.json</code>)</a></li>',
    '        <li><a href="/llms.txt">Agent Guide (<code>/llms.txt</code>)</a></li>',
    '        <li><a href="/sitemap.xml">XML Sitemap (<code>/sitemap.xml</code>)</a></li>',
    '      </ul>',
    '    </nav>',
    '  </header>',
    '  <main>',
    '    <section>',
    '      <h2>API, MCP, and CLI quickstart</h2>',
    '      <p>Every calculation is authored in constrained Python (<code>.cso.py</code>) and independently verified by <code>@cs-object/core</code> before outputs, step traces, evidence bundles, or HTML reports are returned. Agents and scripts can discover and execute calculations via REST, MCP (<code>POST /mcp</code>), or the official <a href="' +
      escapeHtml(NPM_CLI_URL) +
      '">@cs-object/cli</a> and <a href="' +
      escapeHtml(PYPI_PACKAGE_URL) +
      '">cs-object</a> packages:</p>',
    '      <ol>',
    '        <li>List calculations at <code>GET /api/v1/reports</code> (or call MCP tool <code>cso_search_calculations</code>; unversioned <code>/api/*</code> aliases also remain supported).</li>',
    '        <li>Inspect static inputs, units, defaults, choices, bounds, and outputs at <code>GET /api/v1/reports/{id}/definition</code>.</li>',
    '        <li>Execute single runs via <code>POST /api/v1/reports/{id}/calculate</code>, evaluate up to 100 rows via <code>POST /api/v1/reports/{id}/calculate/batch</code>, or create a verified report run via <code>POST /api/v1/reports/{id}/runs</code> (which returns signed links for <code>steps.json</code>, <code>evidence.json</code>, and <code>report.html</code> — render PDF locally with <code>@cs-object/react</code> or <code>@cs-object/cli</code>).</li>',
    '      </ol>',
    `      <pre><code>curl -sS ${escapeHtml(base)}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate \\\n  -H 'Content-Type: application/json' \\\n  -d '{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}'</code></pre>`,
    '    </section>',
    '    <section>',
    `      <h2>Calculation categories (${reportCount} calculations)</h2>`,
    '      <p>The library covers reusable 2D section geometry and Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, and EN 1993-1-2) defaulting to CEN recommended parameters with explicit numeric Nationally Determined Parameter (NDP) inputs on base CEN modules, alongside explicit UK (<code>uk-en1993-*</code>) and German DIN (<code>de-en1993-national-annex</code>) National Annex overlays.</p>',
    '      <ul>',
    groupItems,
    '      </ul>',
    '    </section>',
    '    <section>',
    '      <h2>Verification and engineering responsibility</h2>',
    '      <p>CalculationSourceObject separates source-to-document consistency, independent numerical reference agreement, and human engineering approval. Automated verification confirms that generated reports match executed Python formulas; qualified structural engineer review and sign-off remain required before any result is used in design, fabrication, or construction.</p>',
    `      <p>Provided under the <a href="${escapeHtml(LICENSE_URL)}">Apache License 2.0</a> ("AS IS", without warranty). Read <a href="/about">About</a>, <a href="/contact">Contact</a>, <a href="/privacy">Privacy</a>, <a href="${escapeHtml(LEGAL_URL)}">LEGAL.md</a>, <a href="${escapeHtml(MAIN_SITE_URL)}">cs-object.com</a>, or the <a href="${escapeHtml(REPOSITORY_URL)}">GitHub repository</a>.</p>`,
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function injectPrerenderIntoHtml(
  templateHtml: string,
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
  routeIndex?: LibraryRouteIndex,
): string {
  const markup = renderHomeFallbackMarkup(catalog, origin, routeIndex);
  return renderSpaRouteHtml(
    templateHtml,
    {
      title: `${SITE_NAME} — Verifiable Eurocode 3 & Section Properties API`,
      description: SITE_DESCRIPTION,
      canonicalPath: '/',
      twitterDescription:
        'Public REST API and interactive workspace for verified Eurocode 3 and 2D section-property calculations.',
    },
    markup,
    origin,
  );
}

export function renderTablesFallbackMarkup(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const series = listSectionSeries(catalog);
  const totalSections = series.reduce((sum, item) => sum + item.count, 0);
  const seriesItems = series
    .map(
      (item) =>
        `          <li><a href="/tables/en/${escapeHtml(item.id)}/properties"><strong>${escapeHtml(item.name)}</strong></a> (<code>${escapeHtml(item.catalog)}/${escapeHtml(item.id)}</code>, ${item.count} sections, ${escapeHtml(item.standard)}) — ${item.compatibleReportIds.length} compatible calculations.</li>`,
    )
    .join('\n');

  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    '    <nav aria-label="Workspace navigation"><a href="/">Calculations Workspace</a> · <a href="/tables">Series Tables</a> · <a href="/docs">API Docs</a></nav>',
    '    <h1>Eurocode 3 Series Resistance &amp; Member Sizing Tables</h1>',
    `    <p>Compute verified EN 1993 section properties, compression buckling, bending and LTB, shear and web bearing, axial tension, and ULS member sizing tables live across ${series.length} standard European (EN) steel series (${totalSections} nominal sections) with CEN recommended, UK National Annex, and German DIN National Annex design bases via <code>POST ${escapeHtml(base)}/api/v1/reports/{id}/calculate/batch</code>. Click any row to open the full verified FormulaSheet or export CSV and Excel workbooks.</p>`,
    '  </header>',
    '  <main>',
    '    <section>',
    `      <h2>Available steel section series (${series.length} series, ${totalSections} sections)</h2>`,
    '      <ul>',
    seriesItems,
    '      </ul>',
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function getTablesIndexMetadata(
  catalog: readonly CatalogReportSummary[],
): SpaRouteDocumentMetadata {
  const series = listSectionSeries(catalog);
  const totalSections = series.reduce((sum, item) => sum + item.count, 0);
  return {
    title: `Series Resistance & Sizing Tables — ${SITE_NAME}`,
    description: `Interactive Eurocode 3 (EN 1993) series property tables, member resistance tables, and ULS member sizer across ${series.length} standard EN steel series (${totalSections} sections) supporting CEN, UK National Annex, and German DIN National Annex design bases.`,
    canonicalPath: '/tables',
  };
}

export function getTableDetailMetadata(
  seriesId: SectionSeriesId,
  mode: TableModeId,
  catalog: readonly CatalogReportSummary[],
): SpaRouteDocumentMetadata {
  const series = getSectionSeriesSummary('en', seriesId, catalog);
  const modeMeta = resolveTableModeMeta(mode, series?.shape);
  const seriesLabel = series?.name ?? seriesId.toUpperCase();
  const countText = series ? `${series.count} nominal sections` : 'EN sections';
  const standardText = series?.standard ?? 'EN 10365';
  return {
    title: `${seriesLabel} — ${modeMeta.label} | ${SITE_NAME}`,
    description: `${modeMeta.label} table for ${seriesLabel} (${countText}, ${standardText}) under EN 1993 (CEN, UK National Annex, and German DIN National Annex design bases).`,
    canonicalPath: buildCanonicalTablePath(seriesId, mode),
  };
}

export function renderTableDetailFallbackMarkup(
  seriesId: SectionSeriesId,
  mode: TableModeId,
  catalog: readonly CatalogReportSummary[],
  routeIndex?: LibraryRouteIndex,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const index = routeIndex ?? buildLibraryRouteIndex(catalog);
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const series = getSectionSeriesSummary('en', seriesId, catalog);
  const modeMeta = resolveTableModeMeta(mode, series?.shape);
  const seriesName = series?.name ?? seriesId.toUpperCase();
  const supportedModes = series ? getSupportedModesForShape(series.shape) : [];
  const cenReportId = series
    ? getReportIdForShapeMode(series.shape, mode, 'cen')
    : undefined;
  const ukReportId = series
    ? getReportIdForShapeMode(series.shape, mode, 'uk')
    : undefined;
  const cenReportTitle = cenReportId
    ? (catalogById.get(cenReportId)?.title ?? cenReportId)
    : undefined;
  const ukReportTitle = ukReportId
    ? (catalogById.get(ukReportId)?.title ?? ukReportId)
    : undefined;
  const cenPath = cenReportId ? index.pathById.get(cenReportId) : undefined;
  const ukPath =
    ukReportId && ukReportId !== cenReportId
      ? index.pathById.get(ukReportId)
      : undefined;

  const modeLinks = supportedModes
    .map(
      (item) =>
        `          <li><a href="${escapeHtml(buildCanonicalTablePath(seriesId, item.id))}">${escapeHtml(item.label)}</a></li>`,
    )
    .join('\n');

  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    '    <nav aria-label="Workspace navigation"><a href="/">Calculations Workspace</a> · <a href="/tables">All Series Tables</a> · <a href="/docs">API Docs</a></nav>',
    `    <h1>${escapeHtml(seriesName)} — ${escapeHtml(modeMeta.label)}</h1>`,
    `    <p>${escapeHtml(modeMeta.description)}${series ? ` Evaluates all ${series.count} nominal designations from ${escapeHtml(series.standard)} live via <code>POST ${escapeHtml(base)}/api/v1/reports/{id}/calculate/batch</code>.` : ''}</p>`,
    '  </header>',
    '  <main>',
    '    <section>',
    '      <h2>Underlying verified calculations</h2>',
    '      <ul>',
    ...(cenReportId && cenPath
      ? [
          `        <li>CEN (Recommended): <a href="${escapeHtml(cenPath)}">${escapeHtml(cenReportTitle ?? cenReportId)}</a> (<code>${escapeHtml(cenReportId)}</code>)</li>`,
        ]
      : []),
    ...(ukReportId && ukPath
      ? [
          `        <li>UK National Annex overlay: <a href="${escapeHtml(ukPath)}">${escapeHtml(ukReportTitle ?? ukReportId)}</a> (<code>${escapeHtml(ukReportId)}</code>)</li>`,
        ]
      : []),
    `        <li>Section catalog API: <code>GET ${escapeHtml(base)}/api/v1/sections/en/${escapeHtml(seriesId)}</code></li>`,
    '      </ul>',
    '    </section>',
    ...(modeLinks
      ? [
          '    <section>',
          `      <h2>Other table modes for ${escapeHtml(seriesName)}</h2>`,
          '      <ul>',
          modeLinks,
          '      </ul>',
          '    </section>',
        ]
      : []),
    '  </main>',
    '</div>',
  ].join('\n');
}

export function renderTableDetailMarkdown(
  seriesId: SectionSeriesId,
  mode: TableModeId,
  catalog: readonly CatalogReportSummary[],
  routeIndex?: LibraryRouteIndex,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const index = routeIndex ?? buildLibraryRouteIndex(catalog);
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const series = getSectionSeriesSummary('en', seriesId, catalog);
  const modeMeta = resolveTableModeMeta(mode, series?.shape);
  const seriesName = series?.name ?? seriesId.toUpperCase();
  const canonicalPath = buildCanonicalTablePath(seriesId, mode);
  const supportedModes = series ? getSupportedModesForShape(series.shape) : [];
  const cenReportId = series
    ? getReportIdForShapeMode(series.shape, mode, 'cen')
    : undefined;
  const ukReportId = series
    ? getReportIdForShapeMode(series.shape, mode, 'uk')
    : undefined;
  const cenReportTitle = cenReportId
    ? (catalogById.get(cenReportId)?.title ?? cenReportId)
    : undefined;
  const ukReportTitle = ukReportId
    ? (catalogById.get(ukReportId)?.title ?? ukReportId)
    : undefined;
  const cenPath = cenReportId ? index.pathById.get(cenReportId) : undefined;
  const ukPath =
    ukReportId && ukReportId !== cenReportId
      ? index.pathById.get(ukReportId)
      : undefined;

  return [
    `# ${seriesName} — ${modeMeta.label}`,
    '',
    modeMeta.description,
    '',
    `- **Canonical URL**: ${base}${canonicalPath}`,
    ...(series
      ? [
          `- **Standard**: ${series.standard} (${series.count} nominal sections)`,
        ]
      : []),
    `- **Section Catalog API**: \`GET ${base}/api/v1/sections/en/${seriesId}\``,
    ...(cenReportId && cenPath
      ? [
          `- **CEN Calculation**: [${cenReportTitle ?? cenReportId}](${base}${cenPath}) (\`${cenReportId}\`) — \`POST ${base}/api/v1/reports/${encodeURIComponent(cenReportId)}/calculate/batch\``,
        ]
      : []),
    ...(ukReportId && ukPath
      ? [
          `- **UK NA Overlay**: [${ukReportTitle ?? ukReportId}](${base}${ukPath}) (\`${ukReportId}\`) — \`POST ${base}/api/v1/reports/${encodeURIComponent(ukReportId)}/calculate/batch\``,
        ]
      : []),
    '- **Design Bases**: `?basis=cen` (CEN recommended, default), `?basis=uk` (UK National Annex), `?basis=de` (German DIN National Annex)',
    '',
    ...(supportedModes.length > 0
      ? [
          '## Supported modes',
          '',
          ...supportedModes.map(
            (item) =>
              `- [${item.label}](${base}${buildCanonicalTablePath(seriesId, item.id)})`,
          ),
          '',
        ]
      : []),
  ].join('\n');
}

export function renderTablesMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const series = listSectionSeries(catalog);
  const totalSections = series.reduce((sum, item) => sum + item.count, 0);
  const seriesLines = series.map(
    (item) =>
      `- **${item.name}** (\`${item.catalog}/${item.id}\`, ${item.count} sections, ${item.standard}) — ${base}/tables/en/${item.id}/properties · \`GET ${base}/api/v1/sections/${item.catalog}/${item.id}\``,
  );

  return [
    `# Series Resistance & Member Sizing Tables — ${SITE_NAME}`,
    '',
    `Interactive Eurocode 3 (EN 1993) series property tables, member resistance tables, and ULS member sizer across **${series.length} standard EN steel series (${totalSections} nominal sections)** supporting CEN recommended, UK National Annex, and German DIN National Annex design bases, evaluated live via \`POST ${base}/api/v1/reports/{id}/calculate/batch\`.`,
    '',
    '## Capabilities',
    '',
    '- Gross section properties, axial compression buckling, bending and lateral-torsional buckling, shear and web transverse force, axial tension, ULS beam sizing, and ULS beam-column sizing.',
    '- Switchable Design Basis: CEN recommended parameters (`cen`, default), UK National Annex overlays & scalar NDPs (`uk`), and German DIN National Annex scalar NDPs (`de`).',
    '- Automatic lightest-passing-section selection based on verified mass per metre (`kg/m`) and governing utilization (`<= 1.0`).',
    '- One-click drilldown from any table row into the verified symbolic FormulaSheet with pre-populated section geometry and active design parameters.',
    '- CSV and Excel (`.xlsx`) export with Design Basis, calculation title, parameter metadata, and engineering units.',
    '',
    `## Standard steel series (${series.length} series, ${totalSections} sections)`,
    '',
    ...seriesLines,
    '',
    `Browse calculations at ${base}/ or inspect the REST API at ${base}/docs.`,
    '',
  ].join('\n');
}

export function renderReportFallbackMarkup(
  meta: RouteMetaEntry,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(meta.id);
  const changesPath = `${meta.canonicalPath}/changes`;
  const standardsHtml =
    meta.standards && meta.standards.length > 0
      ? `<p><strong>Standards:</strong> ${escapeHtml(meta.standards.join(', '))}</p>`
      : '';
  const inputsHtml =
    meta.inputs.length > 0
      ? [
          '    <section>',
          `      <h2>Declared inputs (${meta.inputs.length})</h2>`,
          '      <table>',
          '        <thead><tr><th>Parameter</th><th>Description</th><th>Unit</th><th>Type</th><th>Default</th></tr></thead>',
          '        <tbody>',
          ...meta.inputs.map(
            (inp) =>
              `          <tr><td><code>${escapeHtml(inp.name)}</code></td><td>${escapeHtml(inp.description)}</td><td>${escapeHtml(inp.unit || '—')}</td><td><code>${escapeHtml(inp.numericType)}</code></td><td>${inp.default !== undefined ? escapeHtml(String(inp.default)) : '—'}</td></tr>`,
          ),
          '        </tbody>',
          '      </table>',
          '    </section>',
        ].join('\n')
      : '';

  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    `    <nav aria-label="Workspace navigation"><a href="/">Calculations Workspace</a> · <a href="/tables">Series Tables</a> · <a href="${escapeHtml(changesPath)}">Revision History</a> · <a href="/docs">API Docs</a></nav>`,
    `    <h1>${escapeHtml(meta.title)}</h1>`,
    `    <p>${escapeHtml(meta.description ?? `Verified calculation ${meta.id} on ${SITE_NAME}.`)}</p>`,
    ...(standardsHtml ? [`    ${standardsHtml}`] : []),
    '  </header>',
    '  <main>',
    ...(inputsHtml ? [inputsHtml] : []),
    '    <section>',
    '      <h2>Programmatic REST API &amp; revision history</h2>',
    '      <ul>',
    `        <li>Report ID: <code>${escapeHtml(meta.id)}</code></li>`,
    `        <li>Static Definition: <code>GET ${escapeHtml(base)}/api/v1/reports/${escapeHtml(encodedId)}/definition</code></li>`,
    `        <li>Calculate: <code>POST ${escapeHtml(base)}/api/v1/reports/${escapeHtml(encodedId)}/calculate</code></li>`,
    `        <li>Batch: <code>POST ${escapeHtml(base)}/api/v1/reports/${escapeHtml(encodedId)}/calculate/batch</code></li>`,
    `        <li>Change history: <a href="${escapeHtml(changesPath)}">${escapeHtml(changesPath)}</a></li>`,
    '      </ul>',
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function renderReportMarkdown(
  report: RouteMetaEntry | CatalogReportSummary,
  origin = SITE_ORIGIN,
  explicitCanonicalPath?: string,
): string {
  const base = origin.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(report.id);
  const canonicalPath =
    explicitCanonicalPath ??
    ('canonicalPath' in report
      ? report.canonicalPath
      : resolveReportCanonicalPath(report));
  const changesPath = `${canonicalPath}/changes`;
  const standards =
    report.standards && report.standards.length > 0
      ? `\n- **Standards**: ${report.standards.join(', ')}`
      : '';
  const inputs = 'inputs' in report ? report.inputs : [];
  const inputLines =
    inputs.length > 0
      ? [
          '',
          `## Declared inputs (${inputs.length})`,
          '',
          '| Parameter | Description | Unit | Type | Default |',
          '| --- | --- | --- | --- | --- |',
          ...inputs.map(
            (inp) =>
              `| \`${inp.name}\` | ${inp.description.replaceAll('|', '\\|')} | ${inp.unit || '—'} | \`${inp.numericType}\` | ${inp.default !== undefined ? String(inp.default) : '—'} |`,
          ),
        ]
      : [];

  return [
    `# ${report.title}`,
    '',
    report.description ??
      `Verified calculation \`${report.id}\` on ${SITE_NAME}.`,
    '',
    `- **Report ID**: \`${report.id}\`${standards}`,
    `- **Interactive FormulaSheet**: ${base}${canonicalPath}`,
    `- **Revision History**: ${base}${changesPath}`,
    `- **Static Definition**: \`GET ${base}/api/v1/reports/${encodedId}/definition\``,
    `- **Calculate**: \`POST ${base}/api/v1/reports/${encodedId}/calculate\``,
    `- **Batch**: \`POST ${base}/api/v1/reports/${encodedId}/calculate/batch\``,
    ...inputLines,
    '',
  ].join('\n');
}

export function renderChangesIndexFallbackMarkup(
  catalog: readonly CatalogReportSummary[],
  routeIndex: LibraryRouteIndex,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const items = catalog
    .slice(0, 40)
    .map((item) => {
      const changesPath =
        routeIndex.changesPathById.get(item.id) ??
        `${resolveReportCanonicalPath(item, routeIndex)}/changes`;
      return `          <li><a href="${escapeHtml(changesPath)}">${escapeHtml(item.title)}</a> (<code>${escapeHtml(item.id)}</code>)</li>`;
    })
    .join('\n');

  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    '    <nav aria-label="Workspace navigation"><a href="/">Calculations Workspace</a> · <a href="/tables">Series Tables</a> · <a href="/changes">Changes</a> · <a href="/docs">API Docs</a></nav>',
    '    <h1>Calculation Changes</h1>',
    `    <p>Per-calculation formula, input, constant, note, and check revision history for all ${catalog.length} maintained calculations on ${escapeHtml(SITE_NAME)}. Machine-readable index: <code>${escapeHtml(base)}/history/index.json</code>.</p>`,
    '  </header>',
    '  <main>',
    '    <section>',
    `      <h2>Maintained calculations (${catalog.length})</h2>`,
    '      <ul>',
    items,
    '      </ul>',
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function renderChangesIndexMarkdown(
  catalog: readonly CatalogReportSummary[],
  routeIndex: LibraryRouteIndex,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# ${SITE_NAME} — Changes`,
    '',
    `Per-calculation revision history for all ${catalog.length} maintained calculations.`,
    '',
    `- Static JSON index: \`${base}/history/index.json\``,
    `- Repository history: ${REPOSITORY_URL}/commits/main/library/calculations`,
    '',
    '## Calculations',
    '',
    ...catalog.map((item) => {
      const changesPath =
        routeIndex.changesPathById.get(item.id) ??
        `${resolveReportCanonicalPath(item, routeIndex)}/changes`;
      return `- **${item.title}** (\`${item.id}\`): [Changes](${base}${changesPath}) · [History JSON](${base}/history/${encodeURIComponent(item.id)}.json)`;
    }),
    '',
  ].join('\n');
}

export function renderCalcChangesFallbackMarkup(
  meta: RouteMetaEntry,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(meta.id);
  return [
    '<div style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">',
    '  <header>',
    `    <nav aria-label="Workspace navigation"><a href="/">Calculations Workspace</a> · <a href="/changes">All Changes</a> · <a href="${escapeHtml(meta.canonicalPath)}">Open Calculator</a></nav>`,
    `    <h1>${escapeHtml(meta.title)} — Changes</h1>`,
    `    <p>Step-by-step formula, input, constant, note, and check revision history for <code>${escapeHtml(meta.id)}</code>.</p>`,
    '  </header>',
    '  <main>',
    '    <section>',
    '      <h2>Links</h2>',
    '      <ul>',
    `        <li>Interactive calculator: <a href="${escapeHtml(meta.canonicalPath)}">${escapeHtml(base)}${escapeHtml(meta.canonicalPath)}</a></li>`,
    `        <li>History JSON: <code>${escapeHtml(base)}/history/${escapeHtml(encodedId)}.json</code></li>`,
    `        <li>REST API endpoint: <code>${escapeHtml(base)}/api/v1/reports/${escapeHtml(encodedId)}</code></li>`,
    '      </ul>',
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function renderCalcChangesMarkdown(
  meta: RouteMetaEntry,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(meta.id);
  const changesPath = `${meta.canonicalPath}/changes`;
  return [
    `# ${meta.title} — Git Changes`,
    '',
    `- Calculation ID: \`${meta.id}\``,
    ...(meta.group ? [`- Group: ${meta.group}`] : []),
    `- Interactive calculator: ${base}${meta.canonicalPath}`,
    `- Git changes page: ${base}${changesPath}`,
    `- Git history JSON: ${base}/history/${encodedId}.json`,
    `- REST API endpoint: ${base}/api/v1/reports/${encodedId}`,
    '',
  ].join('\n');
}

export function renderHomeMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
  routeIndex?: LibraryRouteIndex,
): string {
  const base = origin.replace(/\/+$/, '');
  const index = routeIndex ?? buildLibraryRouteIndex(catalog);
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const groups = summarizeGroups(catalog);
  const groupLines = groups.map((group) => {
    const examples = group.examples
      .map((item) => {
        const summary = catalogById.get(item.id) ?? item;
        const path = resolveReportCanonicalPath(summary, index);
        return `[\`${item.id}\`](${base}${path})`;
      })
      .join(', ');
    const stds =
      group.standards.length > 0 ? ` (${group.standards.join(', ')})` : '';
    return `- **${group.group}** — ${group.count} calculations${stds}. Examples: ${examples}`;
  });

  return [
    `# ${SITE_NAME}`,
    '',
    `${SITE_DESCRIPTION} Currently serves **${catalog.length} verified calculations** over a public, unauthenticated REST API and Streamable HTTP MCP server.`,
    '',
    '## Key links',
    '',
    `- Series Resistance & Sizing Tables: ${base}/tables`,
    `- Developer Portal (API, MCP, CLI): ${base}/developers`,
    `- API Documentation (HTML / Markdown): ${base}/docs`,
    `- API Documentation (Markdown): ${base}/docs.md`,
    `- Streamable HTTP MCP Server: ${base}/mcp`,
    `- MCP Server Card: ${base}/mcp/server-card`,
    `- MCP Registry Manifest: ${base}/server.json`,
    `- AI Catalog: ${base}/.well-known/ai-catalog.json`,
    `- Agent Skill Discovery: ${base}/.well-known/agent-skills/index.json`,
    `- Agent Guide: ${base}/llms.txt`,
    `- OpenAPI 3.1 Specification: ${base}/openapi.json`,
    `- RFC 9727 API Catalog: ${base}/.well-known/api-catalog`,
    `- API Directory (v1): ${base}/api/v1 (unversioned compatibility alias: ${base}/api)`,
    `- Full Calculation Catalog: ${base}/api/v1/reports`,
    `- Standard Steel Section Catalog: ${base}/api/v1/sections`,
    `- Versioning & Rate Limit Policy: ${base}/docs#versioning-and-deprecation · ${base}/docs#rate-limits`,
    `- About / Contact / Privacy: ${base}/about · ${base}/contact · ${base}/privacy`,
    `- XML Sitemap: ${base}/sitemap.xml`,
    `- Official CLI & Packages: ${NPM_CLI_URL} · ${NPM_CREATE_URL} · ${PYPI_PACKAGE_URL}`,
    `- Project Home & Source: ${MAIN_SITE_URL} · ${REPOSITORY_URL}`,
    '',
    '## Quickstart for agents',
    '',
    `1. List available calculations: \`GET ${base}/api/v1/reports\` (or connect MCP to \`${base}/mcp\` and call \`cso_search_calculations\`).`,
    `2. Inspect static inputs, units, defaults, choices, and outputs: \`GET ${base}/api/v1/reports/{id}/definition\`.`,
    `3. Calculate verified outputs: \`POST ${base}/api/v1/reports/{id}/calculate\` with \`{"inputs":{...}}\`.`,
    `4. For engineering pass/fail \`check()\` outcomes, \`applicable()\` qualifications, units, and full formula steps, call MCP tool \`cso_calculate\` or create a run with \`POST ${base}/api/v1/reports/{id}/runs\` and follow the returned \`steps\` URL (\`steps.json?t=...\`).`,
    `5. For parametric sweeps (up to 100 rows per hosted request; install \`@cs-object/cli\` locally for up to 10,000 rows), call \`POST ${base}/api/v1/reports/{id}/calculate/batch\`.`,
    '',
    '```sh',
    `curl -sS --fail-with-body ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate \\`,
    "  -H 'Content-Type: application/json' \\",
    '  -d \'{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}\'',
    '```',
    '',
    `## Calculation categories (${catalog.length} calculations)`,
    '',
    ...groupLines,
    '',
    '## Engineering responsibility',
    '',
    'Every response is checked for source-to-document formula consistency by `@cs-object/core`, which is distinct from independent reference agreement and human engineering approval. All calculations are distributed under Apache-2.0 ("AS IS", no warranty) and require qualified structural engineer sign-off before design use.',
    '',
  ].join('\n');
}

export function renderDocsMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# ${SITE_NAME} API Documentation`,
    '',
    `Public REST API and Streamable HTTP MCP server serving **${catalog.length}** independently verified Eurocode 3 (EN 1993) and 2D cross-section calculations. No authentication or API key is required.`,
    '',
    '## Discovery and machine-readable specs',
    '',
    `- **OpenAPI 3.1.0**: ${base}/openapi.json`,
    `- **RFC 9727 API Catalog**: ${base}/.well-known/api-catalog`,
    `- **Streamable HTTP MCP Server**: ${base}/mcp (Server Card: ${base}/mcp/server-card, AI Catalog: ${base}/.well-known/ai-catalog.json)`,
    `- **Agent Skill Discovery**: ${base}/.well-known/agent-skills/index.json`,
    `- **Agent Guide**: ${base}/llms.txt`,
    `- **Developer Portal**: ${base}/developers`,
    `- **JSON Route Directory**: ${base}/api/v1 (unversioned compatibility alias: ${base}/api)`,
    `- **Versioning & Deprecation Policy**: ${base}/docs#versioning-and-deprecation`,
    `- **Rate Limits**: ${base}/docs#rate-limits`,
    '- **Markdown Content Negotiation**: Send `Accept: text/markdown` to `/`, `/tables`, `/tables/en/{series}/{mode}`, `/changes`, any canonical calculation path (`/standards/...`, `/geometry/...`, `<canonicalPath>/changes`), `/docs`, `/developers`, `/mcp`, `/about`, `/contact`, `/privacy`, or any unknown path (returns `Vary: Accept`).',
    '',
    '## Official CLI and packages',
    '',
    `- **CLI (npm)**: \`@cs-object/cli\` (${NPM_CLI_URL}) — run local verification, HTML/PDF generation, and local dev API servers (\`cso verify\`, \`cso html\`, \`cso pdf\`, \`cso dev\`).`,
    `- **Project scaffold (npm)**: \`npx create-cs-object@latest my-calculation\` (${NPM_CREATE_URL}).`,
    `- **Python runtime (PyPI)**: \`pip install cs-object\` (${PYPI_PACKAGE_URL}).`,
    `- **Core verifier & React sheet**: \`@cs-object/core\` (${NPM_CORE_URL}) and \`@cs-object/react\` (${NPM_REACT_URL}).`,
    '',
    '## Endpoints',
    '',
    'Canonical versioned endpoints live under `/api/v1/*` (`API-Version: 1`). Every endpoint below is also available at the unversioned `/api/*` compatibility alias with no scheduled sunset.',
    '',
    '| Method | Path | Purpose |',
    '| --- | --- | --- |',
    '| `GET` | `/api/v1` | Manifest mode, API version, and route templates |',
    '| `GET` | `/api/v1/reports` | Full catalog of calculations (`id`, `title`, `group`, `description`, `standards`, `tags`, `kind`) |',
    '| `GET` | `/api/v1/sections` | List standard European (EN) structural steel section catalogs and series with counts, EN product standards, assembly shapes, regions, and compatible report IDs (optional `?catalog=`, `?region=`, `?shape=`; edge-cached 24h) |',
    '| `GET` | `/api/v1/sections/{catalog}` | List structural steel section series within one product catalog such as `en` (optional `?region=`, `?shape=`; edge-cached 24h) |',
    '| `GET` | `/api/v1/sections/{catalog}/{series}` | List compact nominal geometric entries in one section series (optional `?q=` filter, `?limit=`, and `?report_id=` dynamic input projection; edge-cached 24h) |',
    '| `GET` | `/api/v1/sections/{catalog}/{series}/{id}` | Single section designation with `.cso.py` `inputs` (optional `?report_id=` dynamic projection) and per-report projected `inputs` on `links.reports[]` (edge-cached 24h) |',
    '| `GET` | `/api/v1/reports/{id}` | Single report metadata plus concrete action `links` |',
    '| `GET` | `/api/v1/reports/{id}/definition` | Static inputs (`numericType`, `unit`, `default`, `choices`, `bounds`), outputs, and source hashes (edge-cached 24h) |',
    '| `GET` | `/api/v1/reports/{id}/default-run` | Edge-cached (24h) verified run using declared default inputs, with deterministic signed links |',
    '| `POST` | `/api/v1/reports/{id}/calculate` | Stateless single execution returning verified `{ outputName: number }` |',
    '| `POST` | `/api/v1/reports/{id}/calculate/batch` | Stateless verified batch evaluation (up to 100 rows, 256 KiB body limit on hosted API) |',
    '| `POST` | `/api/v1/reports/{id}/runs` | Create a verified run returning outputs, verification checks, and signed `?t=` URLs for HTML, evidence, and steps |',
    '| `GET` | `/api/v1/reports/{id}/runs/{runId}` | Retrieve run summary (append `?t=...` from `POST /runs` for cold-start durability) |',
    '| `GET` | `/api/v1/reports/{id}/runs/{runId}/steps.json?t=...` | Lightweight JSON trace with symbolic formulas, substitutions, scope notes, engineering checks, applicability qualifications, and units |',
    '| `GET` | `/api/v1/reports/{id}/runs/{runId}/evidence.json?t=...` | Full verification evidence bundle (including `document` for local `@cs-object/react` rendering) and SHA-256 hashes |',
    '| `GET` | `/api/v1/reports/{id}/runs/{runId}/report.html?t=...` | Standalone HTML FormulaSheet report with embedded CSS and SVG diagrams (ready to print locally to PDF) |',
    '| `POST` | `/mcp` | Streamable HTTP MCP JSON-RPC 2.0 endpoint (`cso_search_calculations`, `cso_get_definition`, `cso_calculate`, `cso_calculate_batch`, `cso_list_section_series`, `cso_search_sections`) |',
    '',
    '## Request rules and strict JSON',
    '',
    '- Every `POST` request requires `Content-Type: application/json` (otherwise `415 Unsupported Media Type`).',
    '- `POST /calculate` and `POST /runs` accept **only** `{"inputs": {...}}` (64 KiB body limit). Every calculation in the library declares defaults for all inputs, so `{"inputs": {}}` runs with defaults.',
    '- Duplicate JSON keys, booleans, strings, `NaN`, and `Infinity` are rejected before execution.',
    '- **Integer inputs (`numericType: "int"`)** require bare integer JSON tokens without decimals or exponents (use `355`, not `355.0`).',
    '- **Float inputs (`numericType: "float"`)** accept finite JSON numbers; floats outside the safe integer range require a decimal point or exponent.',
    '',
    '## Checking engineering pass/fail and applicability',
    '',
    '`POST /api/reports/{id}/calculate` and `POST /api/reports/{id}/calculate/batch` return numeric outputs only. Member design checks (such as `en1993-hot-formed-i-beam-check`) also evaluate Eurocode engineering `check()` predicates and `applicable()` gates (for example web shear-buckling exemption limits). To inspect whether every check passed and whether any output is qualified as `not-applicable`, either use the `cso_calculate` MCP tool or create a run with `POST /api/reports/{id}/runs` and fetch the returned `steps` URL (`GET .../steps.json?t=...`).',
    '',
    '## Batch evaluation (`POST /api/v1/reports/{id}/calculate/batch`)',
    '',
    'Supply either columnar arrays (`columns` + array `rows`) or object rows (`rows` without `columns`), with optional `fixed` shared parameters, `outputs` column selection, and `onError` (`"collect"` default or `"fail-fast"`):',
    '',
    '```sh',
    `curl -sS --fail-with-body ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate/batch \\`,
    "  -H 'Content-Type: application/json' \\",
    '  -d \'{"fixed":{"steel_grade":355},"columns":["section_depth","applied_moment_y"],"rows":[[450,200],[450,350]],"outputs":["governing_utilization","bending_resistance"]}\'',
    '```',
    '',
    '## Signed run tokens (`?t=`)',
    '',
    'Hosted artifact URLs returned by `POST /api/v1/reports/{id}/runs` embed an HMAC-signed `?t=` query token encoding the verified inputs and source closure hash. Always follow those exact returned URLs so `steps.json`, `evidence.json`, and `report.html` work reliably across stateless serverless invocations and benefit from edge caching.',
    '',
    '## Local PDF generation {#local-pdf}',
    '',
    'To keep this public API free and no-login, server-side headless Chromium PDF rendering is disabled (`GET .../report.pdf` returns HTTP `410 Gone`). Two local paths produce print-ready A4 FormulaSheet PDFs:',
    '',
    '### Path A: Convert hosted API output locally with `@cs-object/react` (FormulaSheet JSX) or `report.html`',
    '',
    '1. Call `POST /api/v1/reports/{id}/runs` and fetch either `evidence.json?t=...` (contains `evidence.document`) or `report.html?t=...` (already contains full print CSS and MathML).',
    '2. Render `evidence.document` in your own React/Node app with `@cs-object/react`:',
    '',
    '```tsx',
    '// npm install @cs-object/react react react-dom',
    "import '@cs-object/react/style.css';",
    "import { PreparedFormulaSheet, printFormulaSheet } from '@cs-object/react';",
    '',
    'export function LocalCalculationSheet({ evidence }: { evidence: { document: any } }) {',
    '  return (',
    '    <>',
    '      <button type="button" onClick={() => printFormulaSheet()}>Save PDF</button>',
    '      <PreparedFormulaSheet document={evidence.document} />',
    '    </>',
    '  );',
    '}',
    '```',
    '',
    'Or print the downloaded `report.html` directly to PDF with browser Print / headless Chromium / Playwright.',
    '',
    '### Path B: Run full offline verification, >100-row batches, and PDFs with `@cs-object/cli`',
    '',
    '```sh',
    'npm install -g @cs-object/cli   # or npx @cs-object/cli',
    'pip install cs-object',
    'cso pdf path/to/calculation.cso.py --function calculate --out calculation.pdf',
    '```',
    '',
    '## Versioning and deprecation policy {#versioning-and-deprecation}',
    '',
    '- **Canonical path prefix**: All stable REST endpoints are versioned under `/api/v1/*` and return `API-Version: 1` together with `Link` relations for `service-desc`, `api-catalog`, `service-doc`, and `deprecation`.',
    '- **Unversioned compatibility alias**: `/api/*` mirrors `/api/v1/*` for existing clients and `@cs-object/react` workspaces, emits `Link: <.../api/v1...>; rel="successor-version"`, and has no scheduled sunset.',
    '- **Non-breaking vs. breaking changes**: Adding new calculations, optional request parameters, or additive response fields happens within `v1`. Removing fields, changing response shapes, or tightening validation rules requires a new major path prefix (`/api/v2/*`).',
    '- **RFC 9745 & RFC 8594 deprecation lifecycle**: Before retiring any deprecated major version or endpoint, responses will advertise `Deprecation` (RFC 9745), `Sunset` (RFC 8594), and `Link` (`rel="deprecation"`, `rel="successor-version"`) headers with at least **90 days** advance notice.',
    '',
    '## Rate limits {#rate-limits}',
    '',
    '- **Public quota**: **60 requests per 60-second fixed window per client IP**, enforced per warm serverless instance across `/api/v1/*`, `/api/*`, and `POST /mcp` (`OPTIONS` preflights are exempt).',
    '- **Edge-cached read-only discovery**: `GET /api/v1/reports`, `/reports/{id}`, `/definition`, `/default-run`, and `/sections*` are cached at the edge for 24 hours and include `RateLimit-Policy`.',
    '- **Standard headers**: Uncached API responses include IETF `RateLimit-Policy` (`"public-api";q=60;w=60`), `RateLimit` (`"public-api";r=<remaining>;t=<resetSeconds>`), `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset`.',
    '- **Batch payload limits**: Hosted batches accept up to **100 rows** and **256 KiB** per request. For larger sweeps (up to 10,000 rows / 4 MiB) with no hosted rate limits, run `cso dev` locally via `@cs-object/cli` + `cs-object`.',
    '- **Exceeded limit (`429`)**: Requests beyond the quota receive HTTP `429 Too Many Requests` (`code: "rate_limit_exceeded"` on REST; JSON-RPC error `-32029` on `POST /mcp`) with a `Retry-After` header in seconds.',
    '',
    '## Error responses {#errors}',
    '',
    'All API errors return RFC 9457 `application/problem+json` with stable machine-readable fields: `type`, `title`, `status`, `code`, `error`, `detail`, `resolution`, `documentation_url`, and `diagnostics`.',
    '',
    '| HTTP Status | `code` | Meaning and resolution |',
    '| --- | --- | --- |',
    '| `400` | `invalid_inputs`, `input_precondition_failed`, `invalid_request` | Malformed JSON, unknown/invalid input, violated bounds/choices, batch > 100 rows, or failed precondition (`diagnostics[].message` gives the exact rule). |',
    '| `404` | `report_not_found`, `section_catalog_not_found`, `section_series_not_found`, `section_not_found`, `run_not_found`, `not_found` | Unknown route, unknown report ID (check `GET /api/v1/reports`), unknown section catalog/series/designation (check `GET /api/v1/sections`), or missing/expired run token (re-run `POST /runs`). |',
    '| `405` | `method_not_allowed` | Unsupported HTTP method for the route; check the `Allow` response header. |',
    '| `409` | `source_conflict` | Calculation source hash changed since the run token was issued; re-fetch `/definition` and re-run. |',
    '| `410` | `pdf_not_hosted` | Server-side PDF rendering is disabled on the free tier; render locally from `evidence.json` or `report.html` (see `#local-pdf`). |',
    '| `413` | `payload_too_large` | Body exceeds 64 KiB (single/run) or 256 KiB (hosted batch). |',
    '| `415` | `unsupported_media_type` | Set `Content-Type: application/json`. |',
    '| `422` | `verification_failed` | Independent formula verification or document preparation failed; inspect `diagnostics[]`. |',
    '| `429` | `rate_limit_exceeded` | Per-IP rate limit exceeded; wait for `Retry-After` seconds or run locally via `@cs-object/cli`. |',
    '| `502` / `503` | `runtime_failed`, `service_unavailable` | Upstream Python runtime error or unconfigured environment. |',
    '',
    '## License and engineering responsibility',
    '',
    `Licensed under Apache-2.0 (${LICENSE_URL}). Provided "AS IS" without warranty. Qualified structural engineer sign-off is required before using any calculation output in design, fabrication, or construction. See ${LEGAL_URL}.`,
    '',
  ].join('\n');
}

export function renderDocsHtml(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const exampleCalc = `curl -sS --fail-with-body ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate \\\n  -H 'Content-Type: application/json' \\\n  -d '{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}'`;
  const exampleBatch = `curl -sS --fail-with-body ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate/batch \\\n  -H 'Content-Type: application/json' \\\n  -d '{"fixed":{"steel_grade":355},"columns":["section_depth","applied_moment_y"],"rows":[[450,200],[450,350]],"outputs":["governing_utilization","bending_resistance"]}'`;

  return renderStandardPageShell({
    title: `API Documentation — ${SITE_NAME}`,
    description: `Complete REST API documentation, OpenAPI 3.1 specification, Streamable HTTP MCP server, strict JSON rules, batch evaluation, and error reference for ${SITE_NAME}.`,
    canonicalUrl: `${base}/docs`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/docs.md">Docs (Markdown)</a>
          <a href="/mcp">MCP Server</a>
          <a href="/openapi.json">OpenAPI 3.1</a>
          <a href="/llms.txt">llms.txt</a>
        </nav>
        <h1>${escapeHtml(SITE_NAME)} API Documentation</h1>
        <p>Public, unauthenticated REST API and MCP server serving <strong>${catalog.length}</strong> independently verified Eurocode 3 (EN 1993) and 2D cross-section engineering calculations. Every response is checked by <code>@cs-object/core</code> against the constrained Python calculation source.</p>
      </header>

      <section id="discovery">
        <h2>Machine-readable discovery</h2>
        <ul>
          <li><a href="/openapi.json">OpenAPI 3.1.0 specification (<code>/openapi.json</code>)</a> — complete operation IDs, request/response schemas, and examples.</li>
          <li><a href="/.well-known/api-catalog">RFC 9727 API catalog (<code>/.well-known/api-catalog</code>)</a> — links the API root to its OpenAPI description and documentation.</li>
          <li><a href="/mcp">Streamable HTTP MCP server (<code>/mcp</code>)</a> — tool-based access with <a href="/mcp/server-card">server card</a>, <a href="/server.json">registry manifest</a>, and <a href="/.well-known/ai-catalog.json">AI catalog</a>.</li>
          <li><a href="/.well-known/agent-skills/index.json">Agent Skills discovery index (<code>/.well-known/agent-skills/index.json</code>)</a> — signed SHA-256 pointer to <code>SKILL.md</code>.</li>
          <li><a href="/llms.txt">Agent guide (<code>/llms.txt</code>)</a> — concise instructions on when and how agents should call the library.</li>
          <li><a href="/api/v1">API route directory (<code>GET /api/v1</code>)</a> — live route templates for manifest mode (unversioned <code>/api</code> alias also supported).</li>
          <li><strong>Markdown negotiation</strong> — send <code>Accept: text/markdown</code> to <code>/</code>, <code>/tables</code>, <code>/tables/en/{series}/{mode}</code>, <code>/changes</code>, any canonical calculation path (<code>/standards/...</code>, <code>/geometry/...</code>), <code>/docs</code>, <code>/developers</code>, <code>/mcp</code>, <code>/about</code>, <code>/contact</code>, <code>/privacy</code>, or any unknown path (returns <code>Content-Type: text/markdown; charset=utf-8</code> and <code>Vary: Accept</code>).</li>
        </ul>
      </section>

      <section id="cli">
        <h2>Official CLI and packages</h2>
        <ul>
          <li><a href="${escapeHtml(NPM_CLI_URL)}"><code>@cs-object/cli</code> (npm)</a> — local verification, HTML/PDF report generation, and local HTTP API server (<code>cso dev</code>, <code>cso verify</code>, <code>cso html</code>, <code>cso pdf</code>).</li>
          <li><a href="${escapeHtml(NPM_CREATE_URL)}"><code>create-cs-object</code> (npm)</a> — scaffold a local calculation workspace with <code>npx create-cs-object@latest my-calculation</code>.</li>
          <li><a href="${escapeHtml(PYPI_PACKAGE_URL)}"><code>cs-object</code> (PyPI)</a> — Python authoring and capture runtime (<code>pip install cs-object</code>).</li>
        </ul>
      </section>

      <section id="endpoints">
        <h2>Endpoints</h2>
        <p>Canonical versioned routes live under <code>/api/v1/*</code> (<code>API-Version: 1</code>). Unversioned <code>/api/*</code> routes remain available as a backward-compatible alias with no scheduled sunset.</p>
        <table>
          <thead>
            <tr><th>Method</th><th>Path</th><th>Description</th></tr>
          </thead>
          <tbody>
            <tr><td><code>GET</code></td><td><code>/api/v1</code></td><td>Server mode (<code>manifest</code>), API version, and route templates.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports</code></td><td>Catalog of all ${catalog.length} calculations with IDs, titles, groups, descriptions, standards, and tags.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/sections</code></td><td>Clean-room standard European (EN) structural steel section catalogs and series directory with optional <code>?catalog=</code>, <code>?region=</code>, and <code>?shape=</code> filters (edge-cached 24h).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/sections/{catalog}</code></td><td>Series directory for one structural steel section catalog (for example <code>en</code>) with optional <code>?region=</code> and <code>?shape=</code> filters (edge-cached 24h).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/sections/{catalog}/{series}</code></td><td>Compact nominal geometric section entries in one series with optional <code>?q=</code>, <code>?limit=</code>, and <code>?report_id=</code> dynamic input projection (edge-cached 24h).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/sections/{catalog}/{series}/{id}</code></td><td>Single section designation with <code>inputs</code> (optional <code>?report_id=</code> projection) and per-report dynamically projected <code>inputs</code> on <code>links.reports[]</code> (edge-cached 24h).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}</code></td><td>Single report metadata with concrete <code>links</code>.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/definition</code></td><td>Static input schema (<code>numericType</code>, <code>unit</code>, <code>default</code>, <code>choices</code>, <code>bounds</code>) and declared outputs (edge-cached 24h).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/default-run</code></td><td>Edge-cached (24h) verified run for declared default inputs with deterministic signed artifact links.</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/v1/reports/{id}/calculate</code></td><td>Stateless verified execution returning <code>{ outputName: number }</code>.</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/v1/reports/{id}/calculate/batch</code></td><td>Stateless verified batch execution (up to 100 rows, 256 KiB body limit on hosted API).</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/v1/reports/{id}/runs</code></td><td>Create a verified run returning outputs, verification checks, and signed <code>?t=</code> artifact links (<code>html</code>, <code>evidence</code>, <code>steps</code>).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/runs/{runId}</code></td><td>Run summary and artifact links (include <code>?t=...</code> for cold-start durability).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/runs/{runId}/steps.json?t=...</code></td><td>Structured JSON calculation trace with formulas, substitutions, scope text, engineering checks, applicability notes, and units.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/runs/{runId}/evidence.json?t=...</code></td><td>Complete verification evidence JSON (includes <code>document</code> for local <code>@cs-object/react</code> rendering) with artifact SHA-256 digests.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/v1/reports/{id}/runs/{runId}/report.html?t=...</code></td><td>Self-contained HTML FormulaSheet report ready to print locally to PDF.</td></tr>
            <tr><td><code>POST</code></td><td><code>/mcp</code></td><td>Streamable HTTP MCP JSON-RPC 2.0 server for agent tool calling.</td></tr>
          </tbody>
        </table>
      </section>

      <section id="examples">
        <h2>Examples</h2>
        <h3>Single calculation</h3>
        <pre><code>${escapeHtml(exampleCalc)}</code></pre>
        <h3>Batch evaluation</h3>
        <pre><code>${escapeHtml(exampleBatch)}</code></pre>
      </section>

      <section id="rules">
        <h2>Strict JSON rules, applicability, and signed run tokens</h2>
        <ul>
          <li>All <code>POST</code> requests must send <code>Content-Type: application/json</code>.</li>
          <li><code>POST /calculate</code> and <code>POST /runs</code> require strictly <code>{"inputs":{...}}</code> (64 KiB max). All ${catalog.length} calculations declare defaults for every parameter, so <code>{"inputs":{}}</code> succeeds with defaults.</li>
          <li>Integer inputs (<code>numericType: "int"</code>) require integer JSON tokens without decimals or exponents (e.g. <code>355</code>, not <code>355.0</code>). Duplicate keys and non-finite values are rejected.</li>
          <li>Member design checks also evaluate engineering <code>check()</code> and <code>applicable()</code> gates that are omitted from the flat numeric map of <code>POST /calculate</code>. Call MCP <code>cso_calculate</code> or <code>POST /runs</code> + <code>steps.json?t=...</code> to verify pass/fail and applicability.</li>
          <li>Follow the exact artifact URLs (including <code>?t=...</code>) returned by <code>POST /runs</code> so requests succeed across serverless cold starts and hit edge cache.</li>
        </ul>
      </section>

      <section id="local-pdf">
        <h2>Local PDF generation</h2>
        <p>Server-side Chromium PDF rendering is disabled on the public free tier (<code>GET .../report.pdf</code> returns HTTP <code>410 Gone</code>). Generate verified A4 FormulaSheet PDFs locally via either path:</p>
        <h3>Path A: Render API output with <code>@cs-object/react</code> or print <code>report.html</code></h3>
        <p>Fetch <code>evidence.json?t=...</code> from <code>POST /api/v1/reports/{id}/runs</code> and pass <code>evidence.document</code> to <code>&lt;PreparedFormulaSheet /&gt;</code> with <code>@cs-object/react/style.css</code> and <code>printFormulaSheet()</code>, or download <code>report.html?t=...</code> and print locally via browser Print or headless Playwright.</p>
        <pre><code>npm install @cs-object/react react react-dom
// import '@cs-object/react/style.css';
// import { PreparedFormulaSheet, printFormulaSheet } from '@cs-object/react';
// &lt;PreparedFormulaSheet document={evidence.document} /&gt;</code></pre>
        <h3>Path B: Run offline with <code>@cs-object/cli</code> (also for &gt;100-row batches)</h3>
        <pre><code>npm install -g @cs-object/cli
pip install cs-object
cso pdf path/to/calculation.cso.py --function calculate --out calculation.pdf</code></pre>
      </section>

      <section id="versioning-and-deprecation">
        <h2>Versioning and deprecation policy</h2>
        <ul>
          <li><strong>Path-based major versioning:</strong> Stable REST routes are versioned under <code>/api/v1/*</code> and advertise <code>API-Version: 1</code> plus <code>Link</code> relations (<code>service-desc</code>, <code>api-catalog</code>, <code>service-doc</code>, and <code>deprecation</code>).</li>
          <li><strong>Unversioned alias:</strong> <code>/api/*</code> mirrors <code>/api/v1/*</code> for backward compatibility, advertises <code>Link: &lt;.../api/v1...&gt;; rel="successor-version"</code>, and has no scheduled sunset.</li>
          <li><strong>Compatibility guarantees:</strong> Additive changes (new calculations, optional inputs, or new response fields) ship inside <code>v1</code>. Breaking contract changes require a new major prefix (<code>/api/v2/*</code>).</li>
          <li><strong>RFC 9745 &amp; RFC 8594 deprecation notices:</strong> Any future deprecation will emit <code>Deprecation</code> (RFC 9745), <code>Sunset</code> (RFC 8594), and <code>Link</code> (<code>rel="deprecation"</code>, <code>rel="successor-version"</code>) headers with at least <strong>90 days</strong> advance notice before removal.</li>
        </ul>
      </section>

      <section id="rate-limits">
        <h2>Rate limits</h2>
        <ul>
          <li><strong>Public quota:</strong> <strong>60 requests per 60-second fixed window per client IP</strong>, enforced per warm serverless instance across <code>/api/v1/*</code>, <code>/api/*</code>, and <code>POST /mcp</code> (<code>OPTIONS</code> preflights are exempt).</li>
          <li><strong>IETF RateLimit headers:</strong> Uncached API responses include <code>RateLimit-Policy</code> (<code>"public-api";q=60;w=60</code>), <code>RateLimit</code> (<code>"public-api";r=&lt;remaining&gt;;t=&lt;resetSeconds&gt;</code>), <code>RateLimit-Limit</code>, <code>RateLimit-Remaining</code>, and <code>RateLimit-Reset</code>. Edge-cached read-only discovery endpoints (<code>/reports</code>, <code>/definition</code>, <code>/default-run</code>, <code>/sections*</code>) emit <code>RateLimit-Policy</code>.</li>
          <li><strong>Batch caps &amp; handling 429:</strong> Hosted batches accept up to <strong>100 rows</strong> and <strong>256 KiB</strong>. Exceeded requests return HTTP <code>429 Too Many Requests</code> with <code>Retry-After</code> (seconds) and <code>code: "rate_limit_exceeded"</code>. For larger sweeps (up to 10,000 rows), run <code>cso dev</code> locally with <code>@cs-object/cli</code>.</li>
        </ul>
      </section>

      <section id="errors">
        <h2>Structured JSON error responses</h2>
        <p>Every error from <code>/api/v1/*</code> and <code>/api/*</code> returns RFC 9457 <code>application/problem+json</code> containing <code>type</code>, <code>title</code>, <code>status</code>, <code>code</code>, <code>error</code>, <code>detail</code>, <code>resolution</code>, <code>documentation_url</code>, and <code>diagnostics</code>.</p>
        <table>
          <thead>
            <tr><th>Status</th><th>Code</th><th>Resolution</th></tr>
          </thead>
          <tbody>
            <tr><td><code>400</code></td><td><code>invalid_inputs</code>, <code>input_precondition_failed</code>, <code>invalid_request</code></td><td>Fix JSON syntax, numeric tokens, bounds/choices, batch row count (&le; 100), or cross-parameter preconditions listed in <code>diagnostics</code>.</td></tr>
            <tr><td><code>404</code></td><td><code>report_not_found</code>, <code>section_catalog_not_found</code>, <code>section_series_not_found</code>, <code>section_not_found</code>, <code>run_not_found</code>, <code>not_found</code></td><td>Verify the report ID against <code>GET /api/v1/reports</code>, verify the section catalog/series/designation against <code>GET /api/v1/sections</code>, or create a fresh run via <code>POST /runs</code>.</td></tr>
            <tr><td><code>405</code></td><td><code>method_not_allowed</code></td><td>Use one of the HTTP methods listed in the <code>Allow</code> response header.</td></tr>
            <tr><td><code>409</code></td><td><code>source_conflict</code></td><td>Re-fetch <code>/definition</code> and re-run after deployment updates.</td></tr>
            <tr><td><code>410</code></td><td><code>pdf_not_hosted</code></td><td>Hosted PDF rendering is disabled; render locally from <code>evidence.json</code> or <code>report.html</code> (see <a href="#local-pdf">Local PDF generation</a>).</td></tr>
            <tr><td><code>413</code></td><td><code>payload_too_large</code></td><td>Keep bodies within 64 KiB (single/run) or 256 KiB (hosted batch).</td></tr>
            <tr><td><code>415</code></td><td><code>unsupported_media_type</code></td><td>Set <code>Content-Type: application/json</code>.</td></tr>
            <tr><td><code>422</code></td><td><code>verification_failed</code></td><td>Inspect <code>diagnostics</code> for verification or document preparation findings.</td></tr>
            <tr><td><code>429</code></td><td><code>rate_limit_exceeded</code></td><td>Wait for <code>Retry-After</code> seconds before retrying, or run locally via <code>@cs-object/cli</code>.</td></tr>
            <tr><td><code>502</code> / <code>503</code></td><td><code>runtime_failed</code>, <code>service_unavailable</code></td><td>Retry later or open an issue on <a href="${escapeHtml(ISSUES_URL)}">GitHub</a>.</td></tr>
          </tbody>
        </table>
      </section>

      <section id="responsibility">
        <h2>License and engineering responsibility</h2>
        <p>Distributed under the <a href="${escapeHtml(LICENSE_URL)}">Apache License 2.0</a> ("AS IS", without warranty). Automated source-to-document consistency checks do not constitute design certification; qualified structural engineer review and sign-off are always required. See <a href="${escapeHtml(LEGAL_URL)}">LEGAL.md</a>.</p>
      </section>`,
  });
}

export function renderDevelopersMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# ${SITE_NAME} Developer Portal`,
    '',
    `Build structural engineering workflows, AI agent integrations, and parametric design scripts on top of **${catalog.length}** independently verified Eurocode 3 (EN 1993) and 2D cross-section calculations. Every hosted endpoint is public, free, and requires no API key.`,
    '',
    '## Integration surfaces',
    '',
    `1. **REST API** — Start at ${base}/api/v1 (unversioned ${base}/api also supported), inspect schemas in ${base}/openapi.json (OpenAPI 3.1.0), and read the full guide, versioning policy, and rate limits at ${base}/docs.`,
    `2. **Streamable HTTP MCP Server** — Connect MCP clients directly to ${base}/mcp (Server Card at ${base}/mcp/server-card, AI Catalog at ${base}/.well-known/ai-catalog.json, Registry manifest at ${base}/server.json).`,
    `3. **Agent Skill** — Discover machine-readable agent instructions via ${base}/.well-known/agent-skills/index.json or ${base}/llms.txt.`,
    `4. **Official CLI & Local Packages** — Run locally or author custom \`.cso.py\` calculations using \`@cs-object/cli\` (${NPM_CLI_URL}), \`create-cs-object\` (${NPM_CREATE_URL}), and \`cs-object\` on PyPI (${PYPI_PACKAGE_URL}).`,
    '',
    '## Quickstart: REST API',
    '',
    '```sh',
    `curl -sS ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/definition`,
    `curl -sS --fail-with-body ${base}/api/v1/reports/en1993-hot-formed-i-beam-check/calculate \\`,
    "  -H 'Content-Type: application/json' \\",
    '  -d \'{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}\'',
    '```',
    '',
    '## Quickstart: Official CLI (local projects)',
    '',
    '```sh',
    'npx create-cs-object@latest my-calculation',
    'pip install cs-object',
    'npx @cs-object/cli verify calculations/report.cso.py --function calculate --format json',
    '```',
    '',
    '## Support and source code',
    '',
    `- GitHub repository: ${REPOSITORY_URL}`,
    `- Issues and bug reports: ${ISSUES_URL}`,
    `- Contact page: ${base}/contact`,
    '',
  ].join('\n');
}

export function renderDevelopersHtml(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return renderStandardPageShell({
    title: `Developer Portal — ${SITE_NAME}`,
    description: `Developer portal for ${SITE_NAME}: REST API, OpenAPI 3.1, Streamable HTTP MCP server, Agent Skill discovery, and official npm/PyPI CLI tools.`,
    canonicalUrl: `${base}/developers`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/openapi.json">OpenAPI 3.1</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
        </nav>
        <h1>${escapeHtml(SITE_NAME)} Developer Portal</h1>
        <p>Integrate <strong>${catalog.length}</strong> independently verified Eurocode 3 (EN 1993) steel design and 2D cross-section calculations into scripts, services, and AI agents. All hosted endpoints are public, stateless, and require no API key.</p>
      </header>

      <section>
        <h2>REST API and OpenAPI specification</h2>
        <p>Use the REST API for single verified calculations, up to 100-row hosted batch sweeps, and signed HTML/JSON calculation reports (render PDFs locally with <code>@cs-object/react</code> or <code>@cs-object/cli</code>).</p>
        <ul>
          <li><a href="/docs">API Documentation</a> (<a href="/docs.md">Markdown</a>)</li>
          <li><a href="/openapi.json">OpenAPI 3.1.0 Specification</a></li>
          <li><a href="/.well-known/api-catalog">RFC 9727 API Catalog</a></li>
          <li><a href="/api/v1">Live API Directory (<code>GET /api/v1</code>)</a> and <a href="/api/v1/reports">Report Catalog</a></li>
          <li><a href="/docs#versioning-and-deprecation">Versioning &amp; Deprecation Policy</a> · <a href="/docs#rate-limits">Rate Limits</a></li>
        </ul>
      </section>

      <section>
        <h2>Streamable HTTP MCP server and agent discovery</h2>
        <p>Connect MCP-compatible agents directly to <code>${escapeHtml(base)}/mcp</code> for filtered search, static definitions, and safety-annotated calculation execution (including engineering checks and applicability qualifications).</p>
        <ul>
          <li><a href="/mcp">MCP Server Guide (<code>/mcp</code>)</a></li>
          <li><a href="/mcp/server-card">MCP Server Card</a> · <a href="/server.json">MCP Registry Manifest</a> · <a href="/.well-known/ai-catalog.json">AI Catalog</a></li>
          <li><a href="/.well-known/agent-skills/index.json">Agent Skills Discovery Index</a> · <a href="/llms.txt">llms.txt</a></li>
        </ul>
      </section>

      <section>
        <h2>Official CLI and local packages</h2>
        <p>Author, verify, and publish your own CalculationSourceObject reports locally with the published npm and PyPI packages:</p>
        <pre><code>npx create-cs-object@latest my-calculation
pip install cs-object
npx @cs-object/cli verify calculations/report.cso.py --function calculate --format json</code></pre>
        <ul>
          <li><a href="${escapeHtml(NPM_CLI_URL)}">@cs-object/cli on npm</a></li>
          <li><a href="${escapeHtml(NPM_CREATE_URL)}">create-cs-object on npm</a></li>
          <li><a href="${escapeHtml(NPM_CORE_URL)}">@cs-object/core on npm</a> · <a href="${escapeHtml(NPM_REACT_URL)}">@cs-object/react on npm</a></li>
          <li><a href="${escapeHtml(PYPI_PACKAGE_URL)}">cs-object on PyPI</a></li>
        </ul>
      </section>`,
  });
}

export function renderAboutMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# About ${SITE_NAME}`,
    '',
    `${SITE_NAME} is the hosted open-source structural engineering calculation library built on **CalculationSourceObject** (${MAIN_SITE_URL}). It currently provides **${catalog.length}** inspectable \`.cso.py\` calculations covering pure 2D section geometry and Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, and EN 1993-1-2), defaulting to CEN recommended parameters with explicit numeric Nationally Determined Parameter (NDP) inputs on base CEN modules alongside explicit UK (\`uk-en1993-*\`) and German DIN (\`de-en1993-national-annex\`) National Annex overlays.`,
    '',
    '## Three separate engineering verification judgments',
    '',
    'CalculationSourceObject deliberately separates three distinct judgments that must never be conflated:',
    '',
    '1. **Source-to-document consistency**: `@cs-object/core` independently parses and evaluates the documented symbolic formulas from the constrained Python source and confirms numerical agreement with Python execution observations before any response, HTML sheet, or PDF is returned.',
    '2. **Independent numerical reference agreement**: Optional reference cases compare outputs against independently established expected values.',
    '3. **Human engineering approval**: Always required before any result is used in design, fabrication, or construction. Automated checks do not constitute design certification.',
    '',
    '## Open-source provenance and non-affiliation',
    '',
    `All calculations and supporting code are authored clean-room and published under the Apache License 2.0 (${LICENSE_URL}) on GitHub (${REPOSITORY_URL}), provided "AS IS" without warranty. ${SITE_NAME} is an independent open-source project and is not affiliated with, endorsed by, or sponsored by SCI, Steel for Life, BCSA, BSI, or CEN. See ${LEGAL_URL} for full legal and provenance terms.`,
    '',
    `For developer integration details visit ${base}/developers or ${base}/docs. For support and issues visit ${base}/contact.`,
    '',
  ].join('\n');
}

export function renderAboutHtml(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return renderStandardPageShell({
    title: `About — ${SITE_NAME}`,
    description: `About ${SITE_NAME}: open-source Eurocode 3 and cross-section calculation library built on CalculationSourceObject under Apache-2.0.`,
    canonicalUrl: `${base}/about`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
        </nav>
        <h1>About ${escapeHtml(SITE_NAME)}</h1>
        <p>${escapeHtml(SITE_NAME)} is the hosted open-source structural engineering calculation library built on <a href="${escapeHtml(MAIN_SITE_URL)}">CalculationSourceObject</a>. It serves <strong>${catalog.length}</strong> inspectable constrained-Python (<code>.cso.py</code>) calculations spanning 2D cross-section geometry and Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, and EN 1993-1-2), defaulting to CEN recommended parameters with explicit numeric Nationally Determined Parameter (NDP) inputs on base CEN modules alongside explicit UK (<code>uk-en1993-*</code>) and German DIN (<code>de-en1993-national-annex</code>) National Annex overlays.</p>
      </header>

      <section>
        <h2>Three separate verification judgments</h2>
        <p>Every calculation run separates verification into three explicit judgments that must never be conflated:</p>
        <ol>
          <li><strong>Source-to-document consistency:</strong> <code>@cs-object/core</code> independently evaluates the documented formulas and checks numerical agreement with Python observations before returning outputs or generating HTML/PDF reports.</li>
          <li><strong>Independent numerical reference agreement:</strong> Optional reference suites compare outputs against independently derived benchmarks.</li>
          <li><strong>Human engineering approval:</strong> Always required from a qualified structural engineer before relying on any output in design, fabrication, or construction.</li>
        </ol>
      </section>

      <section>
        <h2>Open-source provenance and non-affiliation</h2>
        <p>All calculations, diagrams, and services are authored clean-room and released under the <a href="${escapeHtml(LICENSE_URL)}">Apache License 2.0</a> ("AS IS", without warranty) in the <a href="${escapeHtml(REPOSITORY_URL)}">CalculationSourceObject GitHub repository</a>. This library is an independent open-source implementation and is not affiliated with, endorsed by, or sponsored by SCI, Steel for Life, BCSA, BSI, or CEN. Read <a href="${escapeHtml(LEGAL_URL)}">LEGAL.md</a> for complete provenance and licensing terms.</p>
      </section>`,
  });
}

export function renderContactMarkdown(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# Contact — ${SITE_NAME}`,
    '',
    `${SITE_NAME} is an open-source project maintained on GitHub. All bug reports, calculation corrections, API questions, and security disclosures are handled through GitHub:`,
    '',
    `- **Maintainer GitHub profile**: ${GITHUB_PROFILE_URL}`,
    `- **Source repository**: ${REPOSITORY_URL}`,
    `- **Bug reports & calculation issues**: ${ISSUES_URL}`,
    `- **Questions & design discussions**: ${DISCUSSIONS_URL}`,
    `- **Security vulnerability reporting**: ${SECURITY_URL}`,
    '',
    '## Reporting a calculation or API issue',
    '',
    'When reporting a calculation or API problem on GitHub Issues, please include:',
    '',
    '1. The report ID (for example `en1993-hot-formed-i-beam-check`) and the endpoint or MCP tool called.',
    '2. The exact input JSON payload or curl command that reproduced the issue.',
    '3. The observed response (`diagnostics[]`, HTTP status, or `steps.json` excerpt) and the governing Eurocode clause or independent hand check supporting the expected behavior.',
    '',
    `For API integration instructions see ${base}/docs and ${base}/developers.`,
    '',
  ].join('\n');
}

export function renderContactHtml(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return renderStandardPageShell({
    title: `Contact — ${SITE_NAME}`,
    description: `Contact the ${SITE_NAME} maintainer on GitHub for bug reports, calculation feedback, API questions, and security disclosures.`,
    canonicalUrl: `${base}/contact`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
        </nav>
        <h1>Contact ${escapeHtml(SITE_NAME)}</h1>
        <p>${escapeHtml(SITE_NAME)} is an open-source engineering calculation project maintained on GitHub. Please use the GitHub channels below for support, bug reports, calculation review feedback, and security disclosures.</p>
      </header>

      <section>
        <h2>Official contact channels (GitHub)</h2>
        <ul>
          <li><strong>Maintainer GitHub profile:</strong> <a href="${escapeHtml(GITHUB_PROFILE_URL)}">${escapeHtml(GITHUB_PROFILE_URL)}</a></li>
          <li><strong>Repository:</strong> <a href="${escapeHtml(REPOSITORY_URL)}">${escapeHtml(REPOSITORY_URL)}</a></li>
          <li><strong>Issue tracker (bugs &amp; calculation corrections):</strong> <a href="${escapeHtml(ISSUES_URL)}">${escapeHtml(ISSUES_URL)}</a></li>
          <li><strong>Discussions (questions &amp; proposals):</strong> <a href="${escapeHtml(DISCUSSIONS_URL)}">${escapeHtml(DISCUSSIONS_URL)}</a></li>
          <li><strong>Security policy:</strong> <a href="${escapeHtml(SECURITY_URL)}">${escapeHtml(SECURITY_URL)}</a></li>
        </ul>
      </section>

      <section>
        <h2>What to include in an issue</h2>
        <p>To help reproduce and verify engineering or API reports quickly, include the calculation report ID (from <code>GET /api/reports</code>), the exact JSON input payload or curl request, the response body or <code>diagnostics</code>, and the relevant Eurocode clause or independent numerical check.</p>
      </section>`,
  });
}

export function renderPrivacyMarkdown(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# Privacy Policy — ${SITE_NAME}`,
    '',
    `${SITE_NAME} (${base}/) is a public, unauthenticated structural engineering calculation library and API. We collect the minimum technical data needed to serve HTTP requests and do not sell or profile user data.`,
    '',
    '## No accounts or tracking cookies',
    '',
    '- No user registration, sign-in, API key, or personal profile is required to use the interactive workspace, REST API, or MCP server.',
    '- We do not set advertising, cross-site tracking, or behavioral analytics cookies.',
    '- The interactive browser workspace uses cookieless Vercel Web Analytics for aggregate page-view counts without storing cookies or personal profiles.',
    '',
    '## Calculation inputs and stateless processing',
    '',
    '- Numeric inputs sent to `/api/v1/reports/{id}/calculate`, `/calculate/batch`, `/runs`, or `/mcp` are evaluated statelessly in serverless functions and are not stored in a user database.',
    '- Deterministic results and run artifacts may be held transiently in ephemeral serverless memory (up to 15 minutes) and edge-cached when fetched via HMAC-signed `?t=` artifact URLs.',
    '- Do not submit confidential personal data or secrets to public calculation endpoints.',
    '',
    '## Zero cookies and infrastructure logs',
    '',
    '- This hosted service sets **no cookies** (neither tracking cookies nor technical session cookies).',
    '- The service is hosted on Vercel, which processes standard HTTP request metadata (such as IP address, timestamp, request path, and status code) for network delivery, abuse prevention, and operational reliability.',
    '',
    `For privacy questions or removal inquiries, contact the maintainer on GitHub at ${GITHUB_PROFILE_URL} or open an issue at ${ISSUES_URL}.`,
    '',
  ].join('\n');
}

export function renderPrivacyHtml(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return renderStandardPageShell({
    title: `Privacy Policy — ${SITE_NAME}`,
    description: `Privacy policy for ${SITE_NAME}: no accounts, no tracking cookies, stateless calculation processing, and minimal technical logging.`,
    canonicalUrl: `${base}/privacy`,
    siteType: 'content',
    bodyHtml: `      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
        </nav>
        <h1>Privacy Policy — ${escapeHtml(SITE_NAME)}</h1>
        <p>${escapeHtml(SITE_NAME)} is a public, unauthenticated structural engineering calculation workspace, REST API, and MCP server. We do not require accounts, do not run advertising trackers, and do not store submitted calculation inputs in a user database.</p>
      </header>

      <section>
        <h2>Calculation inputs and stateless execution</h2>
        <p>Numeric parameters submitted to <code>/api/v1/reports/{id}/calculate</code>, <code>/calculate/batch</code>, <code>/runs</code>, or <code>/mcp</code> are processed transiently to compute and verify results. Deterministic outputs and run artifacts may be cached briefly in ephemeral serverless memory (up to 15 minutes) and at the edge for signed <code>?t=</code> artifact URLs. Do not submit personal data or secrets in calculation requests.</p>
      </section>

      <section>
        <h2>Zero cookies and hosting logs</h2>
        <ul>
          <li><strong>No cookies:</strong> This hosted service sets no cookies (neither tracking nor technical session cookies).</li>
          <li><strong>Cookieless Web Analytics:</strong> The interactive browser workspace uses Vercel Web Analytics to measure aggregate page views without cookies, cross-site tracking, or personal profiles.</li>
          <li><strong>Hosting infrastructure:</strong> Requests are served through Vercel, which processes standard HTTP access metadata (IP address, request path, status code, user agent) for routing, reliability, and abuse mitigation.</li>
        </ul>
      </section>

      <section>
        <h2>Contact</h2>
        <p>Questions about privacy can be raised with the maintainer on GitHub at <a href="${escapeHtml(GITHUB_PROFILE_URL)}">${escapeHtml(GITHUB_PROFILE_URL)}</a> or via <a href="${escapeHtml(ISSUES_URL)}">${escapeHtml(ISSUES_URL)}</a>.</p>
      </section>`,
  });
}

export function renderLlmsTxt(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
  routeIndex?: LibraryRouteIndex,
): string {
  const base = origin.replace(/\/+$/, '');
  const index = routeIndex ?? buildLibraryRouteIndex(catalog);
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const groups = summarizeGroups(catalog);
  const groupLines = groups.map((group) => {
    const examples = group.examples
      .map((item) => {
        const summary = catalogById.get(item.id) ?? item;
        const path = resolveReportCanonicalPath(summary, index);
        return `${item.id} (${base}${path})`;
      })
      .join(', ');
    return `- ${group.group} (${group.count}): ${examples}`;
  });

  return [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION} Serves ${catalog.length} verified calculations over REST API and Streamable HTTP MCP with zero authentication required.`,
    '',
    '## When to use CSO Calculation Library',
    '',
    'Use this service when you need deterministic, auditable Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, EN 1993-1-2) structural steel calculations or exact 2D cross-section properties, including traceable symbolic formulas, substituted numerical steps, engineering check outcomes, applicability qualifications, and verified HTML/JSON FormulaSheet artifacts (convertible locally to PDF via `@cs-object/react` or `@cs-object/cli`). Defaults to CEN recommended parameters with explicit numeric Nationally Determined Parameter (NDP) inputs on base CEN modules, alongside explicit UK (`uk-en1993-*`) and German DIN (`de-en1993-national-annex`) National Annex overlays.',
    '',
    'Do not use automated outputs as final design sign-off without qualified structural engineer review. Legacy BS 5950 methods are out of scope.',
    '',
    '## Primary endpoints and docs',
    '',
    `- [Interactive Library Home](${base}/) — supports \`Accept: text/markdown\` content negotiation`,
    `- [Series Resistance & Member Sizing Tables](${base}/tables) — canonical table routes at \`${base}/tables/en/{series}/{mode}\` (e.g. ${base}/tables/en/ipe/properties, ${base}/tables/en/ub/beam-check)`,
    `- [Canonical Calculation Pages](${base}/standards/en1993/gen1/cen/hot-rolled-i/beam-check) — deterministic URLs at \`/standards/{std}/{edition}/{jurisdiction}/{profile}/{calc}\`, \`/standards/{std}/{edition}/{jurisdiction}/clauses/{clause}\`, \`/geometry/sections/{slug}\`, and \`/geometry/primitives/{slug}\` (all support \`Accept: text/markdown\`)`,
    `- [Calculation Revision History](${base}/changes) — per-calculation revision logs at \`<canonicalPath>/changes\``,
    `- [Developer Portal](${base}/developers) — REST API, MCP server, Agent Skill, and official CLI`,
    `- [API Documentation (HTML)](${base}/docs) — endpoints, strict JSON rules, batch format, and error codes`,
    `- [API Documentation (Markdown)](${base}/docs.md) — plain Markdown reference`,
    `- [Streamable HTTP MCP Server](${base}/mcp) — direct MCP JSON-RPC 2.0 endpoint (\`cso_search_calculations\`, \`cso_get_definition\`, \`cso_calculate\`, \`cso_calculate_batch\`, \`cso_list_section_series\`, \`cso_search_sections\`)`,
    `- [MCP Server Card](${base}/mcp/server-card) and [Well-known Server Card](${base}/.well-known/mcp/server-card.json)`,
    `- [MCP Registry Manifest](${base}/server.json) and [AI Catalog](${base}/.well-known/ai-catalog.json)`,
    `- [Agent Skills Discovery Index](${base}/.well-known/agent-skills/index.json) — SHA-256 indexed \`SKILL.md\``,
    `- [OpenAPI 3.1 Specification](${base}/openapi.json) — full operation schemas and examples`,
    `- [RFC 9727 API Catalog](${base}/.well-known/api-catalog) — machine-readable service-desc and service-doc linkset`,
    `- [JSON API Directory (v1)](${base}/api/v1) — live manifest routes (unversioned \`${base}/api\` remains supported)`,
    `- [Calculation Catalog](${base}/api/v1/reports) — JSON list of all ${catalog.length} report IDs`,
    `- [Standard Steel Section Catalog](${base}/api/v1/sections) — clean-room European (EN) nominal geometric designations (IPE, HEA, HEB, HEM, UPE, UB, UC, UBP, PFC, split tees, CHS, SHS, RHS, EHS, equal/unequal angles) under \`/api/v1/sections/{catalog}/{series}\`; pass \`?report_id=<id>\` on \`/sections/{catalog}/{series}\` or \`/sections/{catalog}/{series}/{id}\` (or read \`links.reports[].inputs\`) for exact report-projected inputs`,
    `- [Versioning & Deprecation Policy](${base}/docs#versioning-and-deprecation) — path versioning (\`/api/v1\`), RFC 9745 \`Deprecation\` / RFC 8594 \`Sunset\` policy, and 90-day notice window`,
    `- [Rate Limits](${base}/docs#rate-limits) — 60 req/60s per IP (100 rows / 256 KiB max per hosted batch) with IETF \`RateLimit-Policy\` / \`RateLimit\` headers and \`429\` \`Retry-After\``,
    `- [Local PDF Generation](${base}/docs#local-pdf) — render hosted \`evidence.json\` locally with \`@cs-object/react\` (\`<PreparedFormulaSheet />\`) or run \`@cs-object/cli\` (\`cso pdf\`)`,
    `- [Official CLI on npm (@cs-object/cli)](${NPM_CLI_URL}) and [Python package on PyPI (cs-object)](${PYPI_PACKAGE_URL})`,
    `- [About](${base}/about) · [Contact (GitHub)](${base}/contact) · [Privacy](${base}/privacy)`,
    `- [XML Sitemap](${base}/sitemap.xml)`,
    `- [Project Home](${MAIN_SITE_URL}) · [Source Repository](${REPOSITORY_URL})`,
    '',
    '## Recommended agent workflow',
    '',
    `1. **Via MCP**: Connect to \`${base}/mcp\`, call \`cso_search_calculations\` to find a report ID, \`cso_get_definition\` for exact input bounds/choices/units, and \`cso_calculate\` to run the verified calculation with engineering checks and applicability notes included.`,
    `2. **Via REST API**: Call \`GET ${base}/api/v1/reports\` to find the matching report \`id\`, \`GET ${base}/api/v1/reports/{id}/definition\` for exact input \`numericType\` (\`int\` vs \`float\`), units, defaults, \`choices\`, and \`bounds\`, and \`POST ${base}/api/v1/reports/{id}/calculate\` with \`Content-Type: application/json\` and \`{"inputs":{...}}\`.`,
    `3. For member design checks over REST, call \`POST ${base}/api/v1/reports/{id}/runs\` and fetch the returned \`steps\` URL (\`steps.json?t=...\`) to inspect engineering pass/fail \`check()\` outcomes, \`applicable()\` qualifications, scope notes, and units.`,
    `4. For parametric studies (up to 100 rows per hosted request; use local \`@cs-object/cli\` for up to 10,000 rows), call \`POST ${base}/api/v1/reports/{id}/calculate/batch\` or MCP tool \`cso_calculate_batch\`.`,
    `5. To produce a local A4 PDF, install \`@cs-object/react\` and pass \`evidence.document\` from \`evidence.json?t=...\` to \`<PreparedFormulaSheet />\`, print \`report.html?t=...\` locally, or run \`cso pdf\` via \`@cs-object/cli\` (${base}/docs#local-pdf).`,
    '',
    `## Calculation categories (${catalog.length} reports)`,
    '',
    ...groupLines,
    '',
  ].join('\n');
}

export function renderNotFoundMarkdown(
  pathname: string,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    '# 404 — Page not found',
    '',
    `The requested path \`${pathname}\` does not exist on ${SITE_NAME}.`,
    '',
    'Use one of these public resources to continue:',
    '',
    `- Interactive library homepage: ${base}/`,
    `- Developer portal: ${base}/developers`,
    `- API documentation: ${base}/docs`,
    `- API documentation (Markdown): ${base}/docs.md`,
    `- Streamable HTTP MCP server: ${base}/mcp`,
    `- Agent guide (llms.txt): ${base}/llms.txt`,
    `- OpenAPI 3.1 specification: ${base}/openapi.json`,
    `- RFC 9727 API catalog: ${base}/.well-known/api-catalog`,
    `- JSON API directory: ${base}/api`,
    `- Calculation catalog: ${base}/api/reports`,
    `- About / Contact / Privacy: ${base}/about · ${base}/contact · ${base}/privacy`,
    `- XML sitemap: ${base}/sitemap.xml`,
    '',
    'Individual calculations in the interactive browser workspace have canonical paths (for example `/standards/en1993/gen1/cen/hot-rolled-i/beam-check` and `/geometry/sections/i-beam`) and programmatic endpoints under `/api/v1/reports/{id}`.',
    '',
  ].join('\n');
}

export function renderNotFoundHtml(
  pathname: string,
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>404 — Page not found | ${escapeHtml(SITE_NAME)}</title>
    <meta name="robots" content="noindex" />
    <style>
      body{margin:0;background:#f6f5f1;color:#111827;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}
      main{max-width:44rem;margin:3rem auto;padding:0 1.25rem}
      code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#e5e7eb;padding:.1rem .3rem;border-radius:3px}
    </style>
  </head>
  <body>
    <main>
      <h1>404 — Page not found</h1>
      <p>The requested path <code>${escapeHtml(pathname)}</code> does not exist on ${escapeHtml(SITE_NAME)}.</p>
      <p>Use one of these public entry points instead:</p>
      <ul>
        <li><a href="${escapeHtml(base)}/">Interactive library homepage</a></li>
        <li><a href="${escapeHtml(base)}/developers">Developer portal</a></li>
        <li><a href="${escapeHtml(base)}/docs">API documentation</a></li>
        <li><a href="${escapeHtml(base)}/mcp">MCP server</a></li>
        <li><a href="${escapeHtml(base)}/llms.txt">Agent guide (<code>/llms.txt</code>)</a></li>
        <li><a href="${escapeHtml(base)}/openapi.json">OpenAPI 3.1 specification</a></li>
        <li><a href="${escapeHtml(base)}/sitemap.xml">XML sitemap</a></li>
        <li><a href="${escapeHtml(base)}/api">JSON API directory</a></li>
      </ul>
    </main>
  </body>
</html>
`;
}

export function renderSitemapXml(
  origin = SITE_ORIGIN,
  catalog?: readonly CatalogReportSummary[],
  routeIndex?: LibraryRouteIndex,
): string {
  const base = origin.replace(/\/+$/, '');
  const index =
    routeIndex ?? (catalog ? buildLibraryRouteIndex(catalog) : undefined);
  const urls: { readonly loc: string; readonly priority: string }[] = [
    { loc: `${base}/`, priority: '1.0' },
    { loc: `${base}/tables`, priority: '0.95' },
    { loc: `${base}/changes`, priority: '0.8' },
    { loc: `${base}/developers`, priority: '0.9' },
    { loc: `${base}/docs`, priority: '0.9' },
    { loc: `${base}/mcp`, priority: '0.9' },
    { loc: `${base}/llms.txt`, priority: '0.8' },
    { loc: `${base}/openapi.json`, priority: '0.8' },
    { loc: `${base}/about`, priority: '0.7' },
    { loc: `${base}/contact`, priority: '0.7' },
    { loc: `${base}/privacy`, priority: '0.6' },
  ];

  if (index) {
    for (const entry of index.entries) {
      urls.push({ loc: `${base}${entry.canonicalPath}`, priority: '0.85' });
    }
  }

  for (const table of listAllValidTablePaths()) {
    urls.push({ loc: `${base}${table.path}`, priority: '0.8' });
  }

  const entries = urls
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeHtml(entry.loc)}</loc>\n    <priority>${entry.priority}</priority>\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

export function renderRobotsTxt(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/py/',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}
