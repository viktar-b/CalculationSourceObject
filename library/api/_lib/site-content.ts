import type { CatalogReportSummary } from '@cs-object/core';
import {
  LEGAL_URL,
  LICENSE_URL,
  MAIN_SITE_URL,
  OG_IMAGE_URL,
  REPOSITORY_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ORIGIN,
} from './site-config.ts';

export const PRERENDER_START_MARKER = '<!--cso-prerender-start-->';
export const PRERENDER_END_MARKER = '<!--cso-prerender-end-->';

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

export function buildHomeJsonLd(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
) {
  const base = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${base}/#website`,
        name: SITE_NAME,
        url: `${base}/`,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${base}/#app`,
        name: SITE_NAME,
        applicationCategory: 'EngineeringApplication',
        operatingSystem: 'Web, HTTP REST API',
        url: `${base}/`,
        description: `${SITE_DESCRIPTION} Serves ${catalog.length} independently verified engineering calculations with static input/output schemas, batch evaluation, and verifiable HTML/PDF/JSON reports.`,
        isAccessibleForFree: true,
        license: LICENSE_URL,
        softwareHelp: `${base}/docs`,
        sameAs: [MAIN_SITE_URL, REPOSITORY_URL],
        keywords: [
          'Eurocode 3',
          'EN 1993',
          'structural steel calculations',
          'section properties',
          'CalculationSourceObject',
          'engineering calculation API',
        ],
      },
      {
        '@type': 'WebAPI',
        '@id': `${base}/#api`,
        name: `${SITE_NAME} REST API`,
        url: `${base}/api`,
        documentation: `${base}/docs`,
        termsOfService: LEGAL_URL,
      },
    ],
  };
}

export function renderHomeFallbackMarkup(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const groups = summarizeGroups(catalog);
  const reportCount = catalog.length;
  const groupItems = groups
    .map((group) => {
      const examples = group.examples
        .map(
          (example) =>
            `<a href="/#${encodeURIComponent(example.id)}"><code>${escapeHtml(example.id)}</code></a>`,
        )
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
    `    <p>${escapeHtml(SITE_DESCRIPTION)} Browse ${reportCount} maintained calculations interactively in this workspace or call them programmatically through the public REST API with zero authentication.</p>`,
    '    <nav aria-label="Library documentation and machine-readable indexes">',
    '      <ul>',
    '        <li><a href="/docs">API Documentation and Quickstart</a></li>',
    '        <li><a href="/api">JSON API Directory (<code>GET /api</code>)</a></li>',
    '        <li><a href="/api/reports">Full Calculation Catalog (<code>GET /api/reports</code>)</a></li>',
    '        <li><a href="/openapi.json">OpenAPI 3.1 Specification (<code>/openapi.json</code>)</a></li>',
    '        <li><a href="/.well-known/api-catalog">RFC 9727 API Catalog (<code>/.well-known/api-catalog</code>)</a></li>',
    '        <li><a href="/llms.txt">Agent Guide (<code>/llms.txt</code>)</a></li>',
    '        <li><a href="/sitemap.xml">XML Sitemap (<code>/sitemap.xml</code>)</a></li>',
    '      </ul>',
    '    </nav>',
    '  </header>',
    '  <main>',
    '    <section>',
    '      <h2>API and agent workflow</h2>',
    '      <p>Every calculation is authored in constrained Python (<code>.cso.py</code>) and independently verified by <code>@cs-object/core</code> before outputs, step traces, HTML reports, or PDFs are returned. Agents and scripts can discover and execute calculations in three calls:</p>',
    '      <ol>',
    '        <li>List calculations at <code>GET /api/reports</code> to choose a report ID.</li>',
    '        <li>Inspect static inputs, units, defaults, choices, bounds, and outputs at <code>GET /api/reports/{id}/definition</code>.</li>',
    '        <li>Execute single runs via <code>POST /api/reports/{id}/calculate</code>, evaluate up to 10,000 rows via <code>POST /api/reports/{id}/calculate/batch</code>, or create a verified report run via <code>POST /api/reports/{id}/runs</code> (which returns signed links for <code>steps.json</code>, <code>evidence.json</code>, <code>report.html</code>, and <code>report.pdf</code>).</li>',
    '      </ol>',
    `      <pre><code>curl -sS ${escapeHtml(base)}/api/reports/en1993-hot-formed-i-beam-check/calculate \\\n  -H 'Content-Type: application/json' \\\n  -d '{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}'</code></pre>`,
    '    </section>',
    '    <section>',
    `      <h2>Calculation categories (${reportCount} calculations)</h2>`,
    '      <p>The library covers reusable 2D section geometry and Eurocode 3 (BS EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, and EN 1993-1-2) with UK National Annex (default) and CEN recommended parameters.</p>',
    '      <ul>',
    groupItems,
    '      </ul>',
    '    </section>',
    '    <section>',
    '      <h2>Verification and engineering responsibility</h2>',
    '      <p>CalculationSourceObject separates source-to-document consistency, independent numerical reference agreement, and human engineering approval. Automated verification confirms that generated reports match executed Python formulas; qualified structural engineer review and sign-off remain required before any result is used in design, fabrication, or construction.</p>',
    '      <p>Provided under the <a href="' +
      escapeHtml(LICENSE_URL) +
      '">Apache License 2.0</a> ("AS IS", without warranty). See <a href="' +
      escapeHtml(LEGAL_URL) +
      '">LEGAL.md</a> and <a href="' +
      escapeHtml(MAIN_SITE_URL) +
      '">cs-object.com</a> for full project details.</p>',
    '    </section>',
    '  </main>',
    '</div>',
  ].join('\n');
}

export function injectPrerenderIntoHtml(
  templateHtml: string,
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const markup = renderHomeFallbackMarkup(catalog, origin);
  const startIdx = templateHtml.indexOf(PRERENDER_START_MARKER);
  const endIdx = templateHtml.indexOf(PRERENDER_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      templateHtml.slice(0, startIdx + PRERENDER_START_MARKER.length) +
      '\n' +
      markup +
      '\n      ' +
      templateHtml.slice(endIdx)
    );
  }
  return templateHtml.replace(
    '<div id="root"></div>',
    `<div id="root">${PRERENDER_START_MARKER}\n${markup}\n${PRERENDER_END_MARKER}</div>`,
  );
}

export function renderHomeMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const groups = summarizeGroups(catalog);
  const groupLines = groups.map((group) => {
    const examples = group.examples.map((item) => `\`${item.id}\``).join(', ');
    const stds =
      group.standards.length > 0 ? ` (${group.standards.join(', ')})` : '';
    return `- **${group.group}** — ${group.count} calculations${stds}. Examples: ${examples}`;
  });

  return [
    `# ${SITE_NAME}`,
    '',
    `${SITE_DESCRIPTION} Currently serves **${catalog.length} verified calculations** over a public, unauthenticated REST API.`,
    '',
    '## Key links',
    '',
    `- API Documentation (HTML / Markdown): ${base}/docs`,
    `- API Documentation (Markdown): ${base}/docs.md`,
    `- Agent Guide: ${base}/llms.txt`,
    `- OpenAPI 3.1 Specification: ${base}/openapi.json`,
    `- RFC 9727 API Catalog: ${base}/.well-known/api-catalog`,
    `- API Directory: ${base}/api`,
    `- Full Calculation Catalog: ${base}/api/reports`,
    `- XML Sitemap: ${base}/sitemap.xml`,
    `- Project Home: ${MAIN_SITE_URL}`,
    `- Source Repository: ${REPOSITORY_URL}`,
    '',
    '## Quickstart for agents',
    '',
    `1. List available calculations: \`GET ${base}/api/reports\``,
    `2. Inspect static inputs, units, defaults, choices, bounds, and outputs: \`GET ${base}/api/reports/{id}/definition\``,
    `3. Calculate verified outputs: \`POST ${base}/api/reports/{id}/calculate\` with \`{"inputs":{...}}\``,
    `4. For engineering pass/fail \`check()\` outcomes, \`applicable()\` qualifications, units, and full formula steps, create a run with \`POST ${base}/api/reports/{id}/runs\` and follow the returned \`steps\` URL (\`steps.json?t=...\`).`,
    `5. For parametric sweeps (up to 10,000 rows), call \`POST ${base}/api/reports/{id}/calculate/batch\`.`,
    '',
    '```sh',
    `curl -sS --fail-with-body ${base}/api/reports/en1993-hot-formed-i-beam-check/calculate \\`,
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
    `Public REST API serving **${catalog.length}** independently verified Eurocode 3 (EN 1993) and 2D cross-section calculations. No authentication or API key is required.`,
    '',
    '## Discovery and machine-readable specs',
    '',
    `- **OpenAPI 3.1.0**: ${base}/openapi.json`,
    `- **RFC 9727 API Catalog**: ${base}/.well-known/api-catalog`,
    `- **Agent Guide**: ${base}/llms.txt`,
    `- **JSON Route Directory**: ${base}/api`,
    '- **Markdown Content Negotiation**: Send `Accept: text/markdown` to `/`, `/docs`, or any unknown path (returns `Vary: Accept`).',
    '',
    '## Endpoints',
    '',
    '| Method | Path | Purpose |',
    '| --- | --- | --- |',
    '| `GET` | `/api` | Manifest mode, API version, and route templates |',
    '| `GET` | `/api/reports` | Full catalog of calculations (`id`, `title`, `group`, `description`, `standards`, `tags`, `kind`) |',
    '| `GET` | `/api/reports/{id}` | Single report metadata plus concrete action `links` |',
    '| `GET` | `/api/reports/{id}/definition` | Static inputs (`numericType`, `unit`, `default`, `choices`, `bounds`), outputs, and source hashes |',
    '| `POST` | `/api/reports/{id}/calculate` | Stateless single execution returning verified `{ outputName: number }` |',
    '| `POST` | `/api/reports/{id}/calculate/batch` | Stateless verified batch evaluation (up to 10,000 rows, 4 MiB body limit) |',
    '| `POST` | `/api/reports/{id}/runs` | Create a verified run returning outputs, verification checks, and signed `?t=` URLs for HTML, PDF, evidence, and steps |',
    '| `GET` | `/api/reports/{id}/runs/{runId}` | Retrieve run summary (append `?t=...` from `POST /runs` for cold-start durability) |',
    '| `GET` | `/api/reports/{id}/runs/{runId}/steps.json?t=...` | Lightweight JSON trace with symbolic formulas, substitutions, scope notes, engineering checks, applicability qualifications, and units |',
    '| `GET` | `/api/reports/{id}/runs/{runId}/evidence.json?t=...` | Full verification evidence bundle with SHA-256 hashes |',
    '| `GET` | `/api/reports/{id}/runs/{runId}/report.html?t=...` | Standalone HTML FormulaSheet report with embedded CSS and SVG diagrams |',
    '| `GET` | `/api/reports/{id}/runs/{runId}/report.pdf?t=...` | Verified PDF rendered via headless Chromium after layout checks (`X-CSO-PDF-SHA256` header) |',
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
    '`POST /api/reports/{id}/calculate` and `POST /api/reports/{id}/calculate/batch` return numeric outputs only. Member design checks (such as `en1993-hot-formed-i-beam-check`) also evaluate Eurocode engineering `check()` predicates and `applicable()` gates (for example web shear-buckling exemption limits). To inspect whether every check passed and whether any output is qualified as `not-applicable`, create a run with `POST /api/reports/{id}/runs` and fetch the returned `steps` URL (`GET .../steps.json?t=...`).',
    '',
    '## Batch evaluation (`POST /api/reports/{id}/calculate/batch`)',
    '',
    'Supply either columnar arrays (`columns` + array `rows`) or object rows (`rows` without `columns`), with optional `fixed` shared parameters, `outputs` column selection, and `onError` (`"collect"` default or `"fail-fast"`):',
    '',
    '```sh',
    `curl -sS --fail-with-body ${base}/api/reports/en1993-hot-formed-i-beam-check/calculate/batch \\`,
    "  -H 'Content-Type: application/json' \\",
    '  -d \'{"fixed":{"steel_grade":355},"columns":["section_depth","applied_moment_y"],"rows":[[450,200],[450,350]],"outputs":["governing_utilization","bending_resistance"]}\'',
    '```',
    '',
    '## Signed run tokens (`?t=`)',
    '',
    'Hosted artifact URLs returned by `POST /api/reports/{id}/runs` embed an HMAC-signed `?t=` query token encoding the verified inputs and source closure hash. Always follow those exact returned URLs so `steps.json`, `evidence.json`, `report.html`, and `report.pdf` work reliably across stateless serverless invocations.',
    '',
    '## Error responses {#errors}',
    '',
    'All API errors return RFC 9457 `application/problem+json` with stable machine-readable fields: `type`, `title`, `status`, `code`, `error`, `detail`, `resolution`, `documentation_url`, and `diagnostics`.',
    '',
    '| HTTP Status | `code` | Meaning and resolution |',
    '| --- | --- | --- |',
    '| `400` | `invalid_inputs`, `input_precondition_failed`, `invalid_request` | Malformed JSON, unknown/invalid input, violated bounds/choices, or failed cross-parameter precondition (`diagnostics[].message` gives the exact rule). |',
    '| `404` | `report_not_found`, `run_not_found`, `not_found` | Unknown route, unknown report ID (check `GET /api/reports`), or missing/expired run token (re-run `POST /runs`). |',
    '| `405` | `method_not_allowed` | Unsupported HTTP method for the route; check the `Allow` response header. |',
    '| `409` | `source_conflict` | Calculation source hash changed since the run token was issued; re-fetch `/definition` and re-run. |',
    '| `413` | `payload_too_large` | Body exceeds 64 KiB (single/run) or 4 MiB (batch). |',
    '| `415` | `unsupported_media_type` | Set `Content-Type: application/json`. |',
    '| `422` | `verification_failed`, `layout_failed` | Independent formula verification or PDF layout inspection failed; inspect `diagnostics[]`. |',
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
  const exampleCalc = `curl -sS --fail-with-body ${base}/api/reports/en1993-hot-formed-i-beam-check/calculate \\\n  -H 'Content-Type: application/json' \\\n  -d '{"inputs":{"section_depth":450,"section_width":190,"steel_grade":355,"applied_moment_y":250}}'`;
  const exampleBatch = `curl -sS --fail-with-body ${base}/api/reports/en1993-hot-formed-i-beam-check/calculate/batch \\\n  -H 'Content-Type: application/json' \\\n  -d '{"fixed":{"steel_grade":355},"columns":["section_depth","applied_moment_y"],"rows":[[450,200],[450,350]],"outputs":["governing_utilization","bending_resistance"]}'`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>API Documentation — ${escapeHtml(SITE_NAME)}</title>
    <meta name="description" content="Complete REST API documentation, OpenAPI 3.1 specification, strict JSON rules, batch evaluation, and error reference for the hosted CSO Calculation Library." />
    <meta name="is-agentic-site-type" content="content" />
    <link rel="canonical" href="${escapeHtml(base)}/docs" />
    <link rel="api-catalog" href="${escapeHtml(base)}/.well-known/api-catalog" />
    <link rel="describedby" href="${escapeHtml(base)}/openapi.json" type="application/vnd.oai.openapi+json" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="API Documentation — ${escapeHtml(SITE_NAME)}" />
    <meta property="og:description" content="Public REST API for ${catalog.length} verified Eurocode 3 and cross-section structural engineering calculations." />
    <meta property="og:url" content="${escapeHtml(base)}/docs" />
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
    </style>
  </head>
  <body>
    <main>
      <header>
        <nav aria-label="Primary navigation">
          <a href="/">Interactive Library</a>
          <a href="/docs">API Docs</a>
          <a href="/docs.md">Docs (Markdown)</a>
          <a href="/openapi.json">OpenAPI 3.1</a>
          <a href="/.well-known/api-catalog">API Catalog</a>
          <a href="/llms.txt">llms.txt</a>
          <a href="/api">API Directory</a>
        </nav>
        <h1>${escapeHtml(SITE_NAME)} API Documentation</h1>
        <p>Public, unauthenticated REST API serving <strong>${catalog.length}</strong> independently verified Eurocode 3 (EN 1993) and 2D cross-section engineering calculations. Every response is checked by <code>@cs-object/core</code> against the constrained Python calculation source.</p>
      </header>

      <section id="discovery">
        <h2>Machine-readable discovery</h2>
        <ul>
          <li><a href="/openapi.json">OpenAPI 3.1.0 specification (<code>/openapi.json</code>)</a> — complete operation IDs, request/response schemas, and examples.</li>
          <li><a href="/.well-known/api-catalog">RFC 9727 API catalog (<code>/.well-known/api-catalog</code>)</a> — links the API root to its OpenAPI description and documentation.</li>
          <li><a href="/llms.txt">Agent guide (<code>/llms.txt</code>)</a> — concise instructions on when and how agents should call the library.</li>
          <li><a href="/api">API route directory (<code>GET /api</code>)</a> — live route templates for manifest mode.</li>
          <li><strong>Markdown negotiation</strong> — send <code>Accept: text/markdown</code> to <code>/</code>, <code>/docs</code>, or any unknown path (returns <code>Content-Type: text/markdown; charset=utf-8</code> and <code>Vary: Accept</code>).</li>
        </ul>
      </section>

      <section id="endpoints">
        <h2>Endpoints</h2>
        <table>
          <thead>
            <tr><th>Method</th><th>Path</th><th>Description</th></tr>
          </thead>
          <tbody>
            <tr><td><code>GET</code></td><td><code>/api</code></td><td>Server mode (<code>manifest</code>), API version, and route templates.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports</code></td><td>Catalog of all ${catalog.length} calculations with IDs, titles, groups, descriptions, standards, and tags.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}</code></td><td>Single report metadata with concrete <code>links</code>.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/definition</code></td><td>Static input schema (<code>numericType</code>, <code>unit</code>, <code>default</code>, <code>choices</code>, <code>bounds</code>) and declared outputs.</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/reports/{id}/calculate</code></td><td>Stateless verified execution returning <code>{ outputName: number }</code>.</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/reports/{id}/calculate/batch</code></td><td>Stateless verified batch execution (up to 10,000 rows, 4 MiB body limit).</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/reports/{id}/runs</code></td><td>Create a verified run returning outputs, verification checks, and signed <code>?t=</code> artifact links.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/runs/{runId}</code></td><td>Run summary and artifact links (include <code>?t=...</code> for cold-start durability).</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/runs/{runId}/steps.json?t=...</code></td><td>Structured JSON calculation trace with formulas, substitutions, scope text, engineering checks, applicability notes, and units.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/runs/{runId}/evidence.json?t=...</code></td><td>Complete verification evidence JSON with artifact SHA-256 digests.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/runs/{runId}/report.html?t=...</code></td><td>Self-contained HTML FormulaSheet report.</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/reports/{id}/runs/{runId}/report.pdf?t=...</code></td><td>Verified PDF report with <code>X-CSO-PDF-SHA256</code> header (requires signed <code>?t=</code> token).</td></tr>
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
          <li>Member design checks also evaluate engineering <code>check()</code> and <code>applicable()</code> gates that are omitted from the flat numeric map of <code>POST /calculate</code>. Call <code>POST /runs</code> and fetch the returned <code>steps.json?t=...</code> link to verify pass/fail and applicability.</li>
          <li>Follow the exact artifact URLs (including <code>?t=...</code>) returned by <code>POST /runs</code> so requests succeed across serverless cold starts and the separate PDF renderer.</li>
        </ul>
      </section>

      <section id="errors">
        <h2>Structured JSON error responses</h2>
        <p>Every error from <code>/api/*</code> returns RFC 9457 <code>application/problem+json</code> containing <code>type</code>, <code>title</code>, <code>status</code>, <code>code</code>, <code>error</code>, <code>detail</code>, <code>resolution</code>, <code>documentation_url</code>, and <code>diagnostics</code>.</p>
        <table>
          <thead>
            <tr><th>Status</th><th>Code</th><th>Resolution</th></tr>
          </thead>
          <tbody>
            <tr><td><code>400</code></td><td><code>invalid_inputs</code>, <code>input_precondition_failed</code>, <code>invalid_request</code></td><td>Fix JSON syntax, numeric tokens, bounds/choices, or cross-parameter preconditions listed in <code>diagnostics</code>.</td></tr>
            <tr><td><code>404</code></td><td><code>report_not_found</code>, <code>run_not_found</code>, <code>not_found</code></td><td>Verify the report ID against <code>GET /api/reports</code> or create a fresh run via <code>POST /runs</code>.</td></tr>
            <tr><td><code>405</code></td><td><code>method_not_allowed</code></td><td>Use one of the HTTP methods listed in the <code>Allow</code> response header.</td></tr>
            <tr><td><code>409</code></td><td><code>source_conflict</code></td><td>Re-fetch <code>/definition</code> and re-run after deployment updates.</td></tr>
            <tr><td><code>413</code></td><td><code>payload_too_large</code></td><td>Keep bodies within 64 KiB (single/run) or 4 MiB (batch).</td></tr>
            <tr><td><code>415</code></td><td><code>unsupported_media_type</code></td><td>Set <code>Content-Type: application/json</code>.</td></tr>
            <tr><td><code>422</code></td><td><code>verification_failed</code>, <code>layout_failed</code></td><td>Inspect <code>diagnostics</code> for verification or PDF layout findings.</td></tr>
            <tr><td><code>502</code> / <code>503</code></td><td><code>runtime_failed</code>, <code>service_unavailable</code></td><td>Retry later or report an issue at the repository.</td></tr>
          </tbody>
        </table>
      </section>

      <section id="responsibility">
        <h2>License and engineering responsibility</h2>
        <p>Distributed under the <a href="${escapeHtml(LICENSE_URL)}">Apache License 2.0</a> ("AS IS", without warranty). Automated source-to-document consistency checks do not constitute design certification; qualified structural engineer review and sign-off are always required. See <a href="${escapeHtml(LEGAL_URL)}">LEGAL.md</a>.</p>
      </section>
    </main>
  </body>
</html>
`;
}

export function renderLlmsTxt(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const groups = summarizeGroups(catalog);
  const groupLines = groups.map(
    (group) =>
      `- ${group.group} (${group.count}): ${group.examples.map((item) => item.id).join(', ')}`,
  );

  return [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION} Serves ${catalog.length} verified calculations with zero authentication required.`,
    '',
    '## When to use CSO Calculation Library',
    '',
    'Use this API when you need deterministic, auditable Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, EN 1993-1-2) structural steel calculations or exact 2D cross-section properties, including traceable symbolic formulas, substituted numerical steps, and verified HTML/PDF engineering reports. Supports UK National Annex (default) and CEN recommended parameters.',
    '',
    'Do not use automated outputs as final design sign-off without qualified structural engineer review. Legacy BS 5950 methods are out of scope.',
    '',
    '## Primary endpoints and docs',
    '',
    `- [Interactive Library Home](${base}/) — supports \`Accept: text/markdown\` content negotiation`,
    `- [API Documentation (HTML)](${base}/docs) — endpoints, strict JSON rules, batch format, and error codes`,
    `- [API Documentation (Markdown)](${base}/docs.md) — plain Markdown reference`,
    `- [OpenAPI 3.1 Specification](${base}/openapi.json) — full operation schemas and examples`,
    `- [RFC 9727 API Catalog](${base}/.well-known/api-catalog) — machine-readable service-desc and service-doc linkset`,
    `- [JSON API Directory](${base}/api) — live manifest routes`,
    `- [Calculation Catalog](${base}/api/reports) — JSON list of all ${catalog.length} report IDs`,
    `- [XML Sitemap](${base}/sitemap.xml)`,
    `- [Project Home](${MAIN_SITE_URL})`,
    `- [Source Repository](${REPOSITORY_URL})`,
    '',
    '## Recommended agent workflow',
    '',
    `1. Call \`GET ${base}/api/reports\` to find the matching report \`id\`.`,
    `2. Call \`GET ${base}/api/reports/{id}/definition\` to read exact input names, \`numericType\` (\`int\` vs \`float\`), units, defaults, \`choices\`, \`bounds\`, and declared outputs.`,
    `3. Call \`POST ${base}/api/reports/{id}/calculate\` with \`Content-Type: application/json\` and body \`{"inputs":{...}}\` for fast numeric outputs (all ${catalog.length} reports have defaults for every input; send integer tokens without decimals for \`int\` inputs).`,
    `4. For member design checks or auditable reports, call \`POST ${base}/api/reports/{id}/runs\` and fetch the returned \`steps\` URL (\`steps.json?t=...\`) to inspect engineering pass/fail \`check()\` outcomes, \`applicable()\` qualifications, scope notes, and units.`,
    `5. For parametric studies (up to 10,000 rows), call \`POST ${base}/api/reports/{id}/calculate/batch\`.`,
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
    `- API documentation: ${base}/docs`,
    `- API documentation (Markdown): ${base}/docs.md`,
    `- Agent guide (llms.txt): ${base}/llms.txt`,
    `- OpenAPI 3.1 specification: ${base}/openapi.json`,
    `- RFC 9727 API catalog: ${base}/.well-known/api-catalog`,
    `- JSON API directory: ${base}/api`,
    `- Calculation catalog: ${base}/api/reports`,
    `- XML sitemap: ${base}/sitemap.xml`,
    '',
    'Individual calculations in the interactive browser workspace are addressed by URL fragment (for example `/#en1993-hot-formed-i-beam-check`) and programmatically under `/api/reports/{id}`.',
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
        <li><a href="${escapeHtml(base)}/docs">API documentation</a></li>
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

export function renderSitemapXml(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  const urls = [
    { loc: `${base}/`, priority: '1.0' },
    { loc: `${base}/docs`, priority: '0.9' },
    { loc: `${base}/llms.txt`, priority: '0.8' },
    { loc: `${base}/openapi.json`, priority: '0.8' },
  ];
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
