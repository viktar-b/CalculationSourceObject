import { createHash } from 'node:crypto';
import type { CatalogReportSummary } from '@cs-object/core';
import {
  GITHUB_PROFILE_URL,
  LEGAL_URL,
  LICENSE_URL,
  MCP_PROTOCOL_VERSIONS,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  NPM_CLI_URL,
  OG_IMAGE_URL,
  PYPI_PACKAGE_URL,
  REPOSITORY_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ORIGIN,
} from './site-config.ts';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function buildMcpServerCard(origin = SITE_ORIGIN) {
  const base = origin.replace(/\/+$/, '');
  return {
    $schema:
      'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: MCP_SERVER_NAME,
    title: SITE_NAME,
    description:
      'Search, inspect, and execute independently verified Eurocode 3 (EN 1993) steel design and 2D cross-section engineering calculations with engineering check outcomes and applicability qualifications.',
    version: MCP_SERVER_VERSION,
    websiteUrl: `${base}/`,
    repository: {
      source: 'github',
      url: REPOSITORY_URL,
    },
    remotes: [
      {
        type: 'streamable-http',
        url: `${base}/mcp`,
        supportedProtocolVersions: [...MCP_PROTOCOL_VERSIONS],
      },
    ],
  };
}

export function buildMcpRegistryServer(origin = SITE_ORIGIN) {
  const base = origin.replace(/\/+$/, '');
  return {
    $schema:
      'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    name: MCP_SERVER_NAME,
    title: SITE_NAME,
    description:
      'Search, inspect, and execute independently verified Eurocode 3 (EN 1993) steel design and 2D cross-section engineering calculations.',
    version: MCP_SERVER_VERSION,
    websiteUrl: `${base}/`,
    remotes: [
      {
        type: 'streamable-http',
        url: `${base}/mcp`,
      },
    ],
  };
}

export function buildAiCatalog(origin = SITE_ORIGIN) {
  const base = origin.replace(/\/+$/, '');
  return {
    specVersion: '1.0',
    entries: [
      {
        identifier: 'urn:air:library.cs-object.com:mcp:cso-library',
        type: 'application/mcp-server-card+json',
        url: `${base}/mcp/server-card`,
      },
    ],
  };
}

export function renderAgentSkillMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    '---',
    'name: cso-library',
    `description: Search, inspect, and execute ${catalog.length} verified Eurocode 3 (EN 1993) steelwork and 2D cross-section engineering calculations on ${SITE_NAME} via REST API or Streamable HTTP MCP.`,
    '---',
    '',
    `# ${SITE_NAME} Agent Skill`,
    '',
    `${SITE_DESCRIPTION} Serves **${catalog.length}** maintained calculations with zero authentication required.`,
    '',
    '## When to use',
    '',
    '- You need deterministic Eurocode 3 (EN 1993-1-1, EN 1993-1-5, EN 1993-1-6, EN 1993-1-8, EN 1993-1-2) steel section, plate, buckling, connection, fire, or member design checks defaulting to CEN recommended parameters with explicit numeric Nationally Determined Parameter (NDP) inputs on base CEN modules, or explicit UK (`uk-en1993-*`) and German DIN (`de-en1993-national-annex`) National Annex overlays.',
    '- You need pure 2D geometric section properties (area, second moments of area, section moduli, torsional/warping constants).',
    '- You need traceable formulas, substituted steps, engineering check outcomes, applicability qualifications, or verified HTML/JSON FormulaSheet artifacts (convertible locally to PDF via `@cs-object/react` or `@cs-object/cli`).',
    '- Do **not** treat automated verification as human structural engineer sign-off. Legacy BS 5950 methods are out of scope.',
    '',
    '## Option A: Streamable HTTP MCP (recommended)',
    '',
    `Connect an MCP client to \`${base}/mcp\` (no OAuth or API key required):`,
    '',
    '1. `cso_search_calculations` — filter calculations by `query`, `group`, `standard`, `tag`, or `kind`.',
    '2. `cso_get_definition` — read exact input names, `numericType` (`int` vs `float`), units, defaults, `choices`, `bounds`, and declared outputs.',
    '3. `cso_calculate` — run one verified calculation and receive outputs with units, `engineering_checks`, `applicability_notes`, `scope_notes`, and verification status.',
    '4. `cso_calculate_batch` — run up to 100 verified rows in one hosted columnar batch (use `@cs-object/cli` locally for up to 10,000 rows).',
    '5. `cso_list_section_series` — list standard European (EN) structural steel section catalogs and series with assembly shapes and compatible report IDs.',
    '6. `cso_search_sections` — look up nominal section geometry `inputs` by catalog, series, region, shape, designation, or dimension bounds ready for `cso_calculate` or `cso_calculate_batch`.',
    '',
    '## Option B: Direct REST API',
    '',
    `- OpenAPI 3.1 spec: ${base}/openapi.json`,
    `- API docs: ${base}/docs (supports \`Accept: text/markdown\`)`,
    `- API catalog (RFC 9727): ${base}/.well-known/api-catalog`,
    `- Canonical web URLs: \`${base}/standards/{std}/{edition}/{jurisdiction}/{profile}/{calc}\`, \`${base}/geometry/sections/{slug}\`, and \`${base}/tables/en/{series}/{mode}\` (all support \`Accept: text/markdown\`)`,
    '',
    'Workflow:',
    `1. \`GET ${base}/api/v1/reports\` to discover report IDs and \`GET ${base}/api/v1/sections/{catalog}/{series}\` (for example \`/api/v1/sections/en/ipe\`) to look up standard European (EN) steel section dimensions (unversioned \`/api/*\` aliases remain supported).`,
    `2. \`GET ${base}/api/v1/reports/{id}/definition\` to inspect inputs, units, defaults, choices, and bounds.`,
    `3. \`POST ${base}/api/v1/reports/{id}/calculate\` with \`Content-Type: application/json\` and body \`{"inputs":{...}}\` (send bare integer tokens for \`int\` inputs; all ${catalog.length} reports declare defaults).`,
    `4. For member checks that declare \`check()\` or \`applicable()\` gates, call \`POST ${base}/api/v1/reports/{id}/runs\` and follow the returned \`steps\` URL (\`steps.json?t=...\`) so you never miss a \`not-applicable\` qualification or failed check.`,
    '',
    '## Local PDF and offline CLI',
    '',
    `- Server-side PDF rendering is disabled on the free hosted tier. To produce a local A4 PDF from API results, fetch \`evidence.json?t=...\` from \`POST ${base}/api/v1/reports/{id}/runs\` and render \`evidence.document\` with \`@cs-object/react\` (\`<PreparedFormulaSheet />\`) + \`@cs-object/react/style.css\`, or print \`report.html?t=...\` locally (see ${base}/docs#local-pdf).`,
    `- npm CLI: \`npx @cs-object/cli --help\` (${NPM_CLI_URL}) — local \`cso pdf\` and \`cso dev\` (up to 10,000 rows/batch)`,
    `- Python package: \`pip install cs-object\` (${PYPI_PACKAGE_URL})`,
    `- Maintainer & issues: ${REPOSITORY_URL} (${GITHUB_PROFILE_URL})`,
    '',
    '## Engineering responsibility',
    '',
    `Apache-2.0 (${LICENSE_URL}), provided "AS IS" without warranty. Qualified structural engineer sign-off is required before design use (${LEGAL_URL}).`,
    '',
  ].join('\n');
}

export function buildAgentSkillsIndex(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
) {
  const base = origin.replace(/\/+$/, '');
  const skillBody = renderAgentSkillMarkdown(catalog, base);
  const digest = createHash('sha256').update(skillBody, 'utf8').digest('hex');

  return {
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [
      {
        name: 'cso-library',
        type: 'skill-md',
        description: `Search, inspect, and execute ${catalog.length} independently verified Eurocode 3 (EN 1993) and 2D cross-section engineering calculations on ${SITE_NAME} via MCP or REST API.`,
        url: `${base}/.well-known/agent-skills/cso-library/SKILL.md`,
        digest: `sha256:${digest}`,
      },
    ],
  };
}

export function renderMcpGuideMarkdown(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  return [
    `# ${SITE_NAME} MCP Server`,
    '',
    `Connect any Streamable HTTP Model Context Protocol (MCP) client to \`${base}/mcp\` to search, inspect, and execute **${catalog.length}** independently verified Eurocode 3 (EN 1993) and 2D cross-section calculations. No authentication or API key is required.`,
    '',
    '## Discovery metadata',
    '',
    `- **MCP endpoint (Streamable HTTP)**: \`${base}/mcp\``,
    `- **Server Card**: ${base}/mcp/server-card`,
    `- **Well-known Server Card**: ${base}/.well-known/mcp/server-card.json`,
    `- **MCP Registry Manifest**: ${base}/server.json`,
    `- **AI Catalog**: ${base}/.well-known/ai-catalog.json`,
    `- **Agent Skill Index**: ${base}/.well-known/agent-skills/index.json`,
    `- **Supported Protocol Versions**: ${MCP_PROTOCOL_VERSIONS.join(', ')}`,
    '- **Transport**: Stateless Streamable HTTP (`POST /mcp` only; `GET /mcp` with `Accept: text/event-stream` returns `405 Method Not Allowed` with `Allow: POST, OPTIONS`)',
    `- **Rate Limits**: 60 requests / 60s per IP (100 rows max per hosted batch) with IETF \`RateLimit-Policy\` / \`RateLimit\` headers (${base}/docs#rate-limits)`,
    '',
    '## Available MCP tools',
    '',
    '| Tool | Purpose |',
    '| --- | --- |',
    '| `cso_search_calculations` | Filter the calculation catalog by keyword `query`, `group`, `standard`, `tag`, or `kind`. |',
    '| `cso_get_definition` | Return static inputs (`numericType`, `unit`, `default`, `choices`, `bounds`), outputs, and provenance for one `report_id`. |',
    '| `cso_calculate` | Run one independently verified calculation and return outputs with units, `engineering_checks`, `applicability_notes`, `scope_notes`, and verification status. |',
    '| `cso_calculate_batch` | Evaluate up to 100 verified input rows in one hosted columnar batch request (install `@cs-object/cli` locally for up to 10,000 rows). |',
    '| `cso_list_section_series` | List clean-room European (EN) structural steel section catalogs and series with counts, EN product standards, regional tags, assembly shapes, and compatible report IDs. |',
    '| `cso_search_sections` | Search standard structural steel sections by catalog, series, region, shape, query, report_id, or nominal dimension bounds and return ready-to-use `.cso.py` `inputs`. |',
    '',
    '## Available MCP resources',
    '',
    '- `mcp://server-card.json` — canonical MCP server card',
    '- `cso://catalog` — full JSON calculation catalog',
    '- `cso://sections` — JSON index of European (EN) structural steel section catalogs and series (`/api/v1/sections/{catalog}/{series}`)',
    '- `cso://docs` — Markdown API and agent documentation',
    '',
    '## Quick test with curl',
    '',
    '```sh',
    `curl -sS -X POST ${base}/mcp \\`,
    "  -H 'Content-Type: application/json' \\",
    "  -H 'Accept: application/json, text/event-stream' \\",
    '  -d \'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\'',
    '```',
    '',
  ].join('\n');
}

export function renderMcpGuideHtml(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, '');
  const exampleCurl = `curl -sS -X POST ${base}/mcp \\\n  -H 'Content-Type: application/json' \\\n  -H 'Accept: application/json, text/event-stream' \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MCP Server — ${escapeHtml(SITE_NAME)}</title>
    <meta name="description" content="Public Streamable HTTP MCP server at ${escapeHtml(base)}/mcp for searching, inspecting, and running ${catalog.length} verified Eurocode 3 and section-property calculations." />
    <meta name="is-agentic-site-type" content="content" />
    <link rel="canonical" href="${escapeHtml(base)}/mcp" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="MCP Server — ${escapeHtml(SITE_NAME)}" />
    <meta property="og:description" content="Public Streamable HTTP Model Context Protocol server for verified Eurocode 3 and 2D cross-section calculations." />
    <meta property="og:url" content="${escapeHtml(base)}/mcp" />
    <meta property="og:image" content="${escapeHtml(OG_IMAGE_URL)}" />
    <style>
      body{margin:0;background:#f6f5f1;color:#111827;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}
      main{max-width:56rem;margin:0 auto;padding:2rem 1.25rem 4rem}
      header{border-bottom:1px solid #d1d5db;padding-bottom:1.25rem;margin-bottom:2rem}
      nav a{margin-right:1rem;color:#111827}
      h1{font-size:2rem;line-height:1.2;margin:.5rem 0}
      h2{font-size:1.35rem;margin:2rem 0 .75rem;border-bottom:1px solid #e5e7eb;padding-bottom:.25rem}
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
          <a href="/">Library</a>
          <a href="/developers">Developers</a>
          <a href="/docs">API Docs</a>
          <a href="/mcp">MCP Server</a>
          <a href="/openapi.json">OpenAPI 3.1</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
        </nav>
        <h1>${escapeHtml(SITE_NAME)} MCP Server</h1>
        <p>Connect a Streamable HTTP Model Context Protocol (MCP) client to <code>${escapeHtml(base)}/mcp</code> to search, inspect, and execute <strong>${catalog.length}</strong> verified Eurocode 3 (EN 1993) and 2D cross-section calculations without authentication.</p>
      </header>
      <section>
        <h2>Discovery endpoints</h2>
        <ul>
          <li><strong>Streamable HTTP endpoint:</strong> <code>POST ${escapeHtml(base)}/mcp</code> (stateless; <code>GET /mcp</code> with <code>Accept: text/event-stream</code> returns <code>405</code> with <code>Allow: POST, OPTIONS</code>)</li>
          <li><a href="/mcp/server-card">MCP Server Card (<code>/mcp/server-card</code>)</a> and <a href="/.well-known/mcp/server-card.json"><code>/.well-known/mcp/server-card.json</code></a></li>
          <li><a href="/server.json">MCP Registry Manifest (<code>/server.json</code>)</a></li>
          <li><a href="/.well-known/ai-catalog.json">AI Catalog (<code>/.well-known/ai-catalog.json</code>)</a></li>
          <li><a href="/.well-known/agent-skills/index.json">Agent Skills Discovery Index (<code>/.well-known/agent-skills/index.json</code>)</a></li>
        </ul>
      </section>
      <section>
        <h2>Exposed MCP tools</h2>
        <table>
          <thead><tr><th>Tool</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>cso_search_calculations</code></td><td>Filter calculations by keyword query, group, governing standard, tag, or kind.</td></tr>
            <tr><td><code>cso_get_definition</code></td><td>Retrieve full static input schema (types, units, defaults, choices, bounds) and outputs for one calculation ID.</td></tr>
            <tr><td><code>cso_calculate</code></td><td>Execute one verified calculation and return outputs with units, engineering checks, applicability qualifications, and scope notes.</td></tr>
            <tr><td><code>cso_calculate_batch</code></td><td>Evaluate up to 100 verified input rows in a single hosted columnar request (install <code>@cs-object/cli</code> locally for up to 10,000 rows).</td></tr>
            <tr><td><code>cso_list_section_series</code></td><td>List clean-room European (EN) structural steel section catalogs and series with counts, EN standards, regional tags, assembly shapes, and compatible report IDs.</td></tr>
            <tr><td><code>cso_search_sections</code></td><td>Search standard structural steel sections by catalog, series, region, shape, designation, or nominal dimension bounds and return ready-to-use <code>inputs</code>.</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Quick verification with curl</h2>
        <pre><code>${escapeHtml(exampleCurl)}</code></pre>
      </section>
    </main>
  </body>
</html>
`;
}
