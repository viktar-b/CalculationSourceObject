import { HttpError } from '@cs-object/cli/server';
import {
  buildAgentSkillsIndex,
  buildAiCatalog,
  buildMcpRegistryServer,
  buildMcpServerCard,
  renderAgentSkillMarkdown,
} from './_lib/agent-discovery.ts';
import {
  buildProblemDetails,
  corsHeaders,
  methodNotAllowedResponse,
  optionsResponse,
  toHeadResponse,
} from './_lib/http.ts';
import {
  getCatalog,
  getCatalogEntry,
  getHomeHtmlTemplate,
} from './_lib/manifest.ts';
import { negotiateContentType, prefersMarkdown } from './_lib/negotiate.ts';
import { buildApiCatalog, buildOpenApiSpec } from './_lib/openapi.ts';
import {
  API_CATALOG_CONTENT_TYPE,
  apiCatalogLinkHeader,
  HTML_CONTENT_TYPE,
  MARKDOWN_CONTENT_TYPE,
  MCP_SERVER_CARD_CONTENT_TYPE,
  OPENAPI_CONTENT_TYPE,
  PROBLEM_JSON_CONTENT_TYPE,
  REPOSITORY_URL,
  resolveSiteOrigin,
  TEXT_CONTENT_TYPE,
  XML_CONTENT_TYPE,
} from './_lib/site-config.ts';
import {
  injectPrerenderIntoHtml,
  injectTablesPrerenderIntoHtml,
  renderAboutHtml,
  renderAboutMarkdown,
  renderContactHtml,
  renderContactMarkdown,
  renderDevelopersHtml,
  renderDevelopersMarkdown,
  renderDocsHtml,
  renderDocsMarkdown,
  renderHomeMarkdown,
  renderLlmsTxt,
  renderNotFoundHtml,
  renderNotFoundMarkdown,
  renderPrivacyHtml,
  renderPrivacyMarkdown,
  renderReportMarkdown,
  renderRobotsTxt,
  renderSitemapXml,
  renderTablesMarkdown,
} from './_lib/site-content.ts';

const KNOWN_SITE_PATHS = new Set([
  '/',
  '/changes',
  '/tables',
  '/docs',
  '/docs.md',
  '/developers',
  '/about',
  '/contact',
  '/privacy',
  '/llms.txt',
  '/openapi.json',
  '/.well-known/api-catalog',
  '/mcp/server-card',
  '/.well-known/mcp/server-card.json',
  '/server.json',
  '/.well-known/ai-catalog.json',
  '/.well-known/agent-skills/index.json',
  '/.well-known/agent-skills/cso-library/SKILL.md',
  '/sitemap.xml',
  '/robots.txt',
]);

type CalcSiteRoute =
  | { readonly kind: 'calc'; readonly id: string }
  | { readonly kind: 'calc-changes'; readonly id: string };

function matchCalcSiteRoute(pathname: string): CalcSiteRoute | undefined {
  const changesMatch = /^\/calc\/([^/]+)\/changes$/.exec(pathname);
  if (changesMatch?.[1]) {
    try {
      const id = decodeURIComponent(changesMatch[1]);
      if (getCatalogEntry(id)) return { kind: 'calc-changes', id };
    } catch {
      return undefined;
    }
    return undefined;
  }
  const calcMatch = /^\/calc\/([^/]+)$/.exec(pathname);
  if (calcMatch?.[1]) {
    try {
      const id = decodeURIComponent(calcMatch[1]);
      if (getCatalogEntry(id)) return { kind: 'calc', id };
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function renderChangesIndexMarkdown(
  catalog: ReturnType<typeof getCatalog>,
  origin: string,
): string {
  const base = origin.replace(/\/+$/, '');
  const lines = [
    '# CSO Calculation Library — Changes',
    '',
    `Per-calculation revision history for all ${catalog.length} maintained calculations.`,
    '',
    `- Static JSON index: \`${base}/history/index.json\``,
    `- Repository history: ${REPOSITORY_URL}/commits/main/library/calculations`,
    '',
    '## Calculations',
    '',
    ...catalog.map(
      (item) =>
        `- **${item.title}** (\`${item.id}\`): [Changes](${base}/calc/${encodeURIComponent(item.id)}/changes) · [History JSON](${base}/history/${encodeURIComponent(item.id)}.json)`,
    ),
    '',
  ];
  return lines.join('\n');
}

function renderCalcRouteMarkdown(
  id: string,
  origin: string,
  isChanges: boolean,
): string {
  const entry = getCatalogEntry(id);
  const base = origin.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(id);
  const title = entry?.title ?? id;
  const lines = [
    `# ${title}${isChanges ? ' — Git Changes' : ''}`,
    '',
    `- Calculation ID: \`${id}\``,
    ...(entry?.group ? [`- Group: ${entry.group}`] : []),
    `- Interactive calculator: ${base}/#${encodedId}`,
    `- Git changes page: ${base}/calc/${encodedId}/changes`,
    `- Git history JSON: ${base}/history/${encodedId}.json`,
    `- REST API endpoint: ${base}/api/v1/reports/${encodedId}`,
    '',
  ];
  return lines.join('\n');
}

function resolveSitePath(request: Request): string | undefined {
  const url = new URL(request.url);
  const rewritten = url.searchParams.get('__path');
  if (rewritten === null && url.pathname === '/api/site') {
    return undefined;
  }
  const raw = rewritten !== null ? rewritten : url.pathname;
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/';
}

function buildNotFoundResponse(
  request: Request,
  pathname: string,
  origin: string,
): Response {
  const accept = request.headers.get('accept');
  const chosen = negotiateContentType(accept, [
    'text/html',
    'text/markdown',
    'application/problem+json',
    'application/json',
  ]);
  const commonHeaders: Record<string, string> = {
    'Cache-Control': 'no-store',
    Vary: 'Accept',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  };

  if (chosen === 'text/markdown') {
    return new Response(renderNotFoundMarkdown(pathname, origin), {
      status: 404,
      headers: {
        'Content-Type': MARKDOWN_CONTENT_TYPE,
        ...commonHeaders,
      },
    });
  }

  if (chosen === 'application/problem+json' || chosen === 'application/json') {
    const { body } = buildProblemDetails(
      new HttpError(404, `Page not found: ${pathname}`),
      origin,
    );
    return new Response(JSON.stringify(body), {
      status: 404,
      headers: {
        'Content-Type': PROBLEM_JSON_CONTENT_TYPE,
        ...corsHeaders('GET, HEAD, OPTIONS'),
        ...commonHeaders,
      },
    });
  }

  return new Response(renderNotFoundHtml(pathname, origin), {
    status: 404,
    headers: {
      'Content-Type': HTML_CONTENT_TYPE,
      ...commonHeaders,
    },
  });
}

function negotiatedPageResponse(
  accept: string | null,
  markdown: string,
  html: string,
  catalogLink: string,
  cacheControl = 'public, max-age=300, s-maxage=3600',
): Response {
  const isMarkdown = prefersMarkdown(accept);
  return new Response(isMarkdown ? markdown : html, {
    status: 200,
    headers: {
      'Content-Type': isMarkdown ? MARKDOWN_CONTENT_TYPE : HTML_CONTENT_TYPE,
      'Cache-Control': cacheControl,
      Vary: 'Accept',
      Link: catalogLink,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function handleSiteGet(request: Request): Response {
  const origin = resolveSiteOrigin(request);
  const pathname = resolveSitePath(request);
  if (pathname === undefined) {
    return buildNotFoundResponse(request, '/api/site', origin);
  }

  const catalog = getCatalog();
  const accept = request.headers.get('accept');
  const catalogLink = apiCatalogLinkHeader(origin);

  if (pathname === '/') {
    if (prefersMarkdown(accept)) {
      return new Response(renderHomeMarkdown(catalog, origin), {
        status: 200,
        headers: {
          'Content-Type': MARKDOWN_CONTENT_TYPE,
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
          Vary: 'Accept',
          Link: catalogLink,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const html = injectPrerenderIntoHtml(
      getHomeHtmlTemplate(),
      catalog,
      origin,
    );
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': HTML_CONTENT_TYPE,
        'Cache-Control':
          'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/changes') {
    if (prefersMarkdown(accept)) {
      return new Response(renderChangesIndexMarkdown(catalog, origin), {
        status: 200,
        headers: {
          'Content-Type': MARKDOWN_CONTENT_TYPE,
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
          Vary: 'Accept',
          Link: catalogLink,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const html = injectPrerenderIntoHtml(
      getHomeHtmlTemplate(),
      catalog,
      origin,
    );
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': HTML_CONTENT_TYPE,
        'Cache-Control':
          'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/tables') {
    if (prefersMarkdown(accept)) {
      return new Response(renderTablesMarkdown(catalog, origin), {
        status: 200,
        headers: {
          'Content-Type': MARKDOWN_CONTENT_TYPE,
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
          Vary: 'Accept',
          Link: catalogLink,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const html = injectTablesPrerenderIntoHtml(
      getHomeHtmlTemplate(),
      catalog,
      origin,
    );
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': HTML_CONTENT_TYPE,
        'Cache-Control':
          'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const calcRoute = matchCalcSiteRoute(pathname);
  if (calcRoute) {
    if (prefersMarkdown(accept)) {
      const report =
        calcRoute.kind === 'calc' ? getCatalogEntry(calcRoute.id) : undefined;
      const markdown =
        calcRoute.kind === 'calc-changes'
          ? renderCalcRouteMarkdown(calcRoute.id, origin, true)
          : report
            ? renderReportMarkdown(report, origin)
            : renderCalcRouteMarkdown(calcRoute.id, origin, false);
      return new Response(markdown, {
        status: 200,
        headers: {
          'Content-Type': MARKDOWN_CONTENT_TYPE,
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
          Vary: 'Accept',
          Link: catalogLink,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const html = injectPrerenderIntoHtml(
      getHomeHtmlTemplate(),
      catalog,
      origin,
    );
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': HTML_CONTENT_TYPE,
        'Cache-Control':
          'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (pathname === '/docs') {
    return negotiatedPageResponse(
      accept,
      renderDocsMarkdown(catalog, origin),
      renderDocsHtml(catalog, origin),
      catalogLink,
    );
  }

  if (pathname === '/docs.md') {
    return new Response(renderDocsMarkdown(catalog, origin), {
      status: 200,
      headers: {
        'Content-Type': MARKDOWN_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Vary: 'Accept',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/developers') {
    return negotiatedPageResponse(
      accept,
      renderDevelopersMarkdown(catalog, origin),
      renderDevelopersHtml(catalog, origin),
      catalogLink,
    );
  }

  if (pathname === '/about') {
    return negotiatedPageResponse(
      accept,
      renderAboutMarkdown(catalog, origin),
      renderAboutHtml(catalog, origin),
      catalogLink,
    );
  }

  if (pathname === '/contact') {
    return negotiatedPageResponse(
      accept,
      renderContactMarkdown(origin),
      renderContactHtml(origin),
      catalogLink,
    );
  }

  if (pathname === '/privacy') {
    return negotiatedPageResponse(
      accept,
      renderPrivacyMarkdown(origin),
      renderPrivacyHtml(origin),
      catalogLink,
    );
  }

  if (pathname === '/llms.txt') {
    return new Response(renderLlmsTxt(catalog, origin), {
      status: 200,
      headers: {
        'Content-Type': TEXT_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Link: catalogLink,
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/openapi.json') {
    const spec = buildOpenApiSpec(catalog, origin);
    return new Response(`${JSON.stringify(spec, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': OPENAPI_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Link: catalogLink,
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/.well-known/api-catalog') {
    const apiCatalog = buildApiCatalog(origin);
    const base = origin.replace(/\/+$/, '');
    return new Response(`${JSON.stringify(apiCatalog, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': API_CATALOG_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Vary: 'Accept',
        Link: [
          `<${base}/.well-known/api-catalog>; rel="api-catalog"`,
          `<${base}/api/v1>; rel="item"`,
          `<${base}/openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"`,
          `<${base}/docs#versioning-and-deprecation>; rel="deprecation"; type="text/html"`,
        ].join(', '),
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (
    pathname === '/mcp/server-card' ||
    pathname === '/.well-known/mcp/server-card.json'
  ) {
    const card = buildMcpServerCard(origin);
    return new Response(`${JSON.stringify(card, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': MCP_SERVER_CARD_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/server.json') {
    const manifest = buildMcpRegistryServer(origin);
    return new Response(`${JSON.stringify(manifest, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/.well-known/ai-catalog.json') {
    const aiCatalog = buildAiCatalog(origin);
    return new Response(`${JSON.stringify(aiCatalog, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/.well-known/agent-skills/index.json') {
    const index = buildAgentSkillsIndex(catalog, origin);
    return new Response(`${JSON.stringify(index, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/.well-known/agent-skills/cso-library/SKILL.md') {
    return new Response(renderAgentSkillMarkdown(catalog, origin), {
      status: 200,
      headers: {
        'Content-Type': MARKDOWN_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/sitemap.xml') {
    return new Response(renderSitemapXml(origin), {
      status: 200,
      headers: {
        'Content-Type': XML_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/robots.txt') {
    return new Response(renderRobotsTxt(origin), {
      status: 200,
      headers: {
        'Content-Type': TEXT_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return buildNotFoundResponse(request, pathname, origin);
}

export function GET(request: Request): Response {
  return handleSiteGet(request);
}

export function HEAD(request: Request): Response {
  return toHeadResponse(handleSiteGet(request));
}

export function OPTIONS(): Response {
  return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
}

function rejectMethod(request: Request): Response {
  const origin = resolveSiteOrigin(request);
  const pathname = resolveSitePath(request);
  if (
    !pathname ||
    (!KNOWN_SITE_PATHS.has(pathname) && !matchCalcSiteRoute(pathname))
  ) {
    return buildNotFoundResponse(request, pathname ?? '/api/site', origin);
  }
  return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
}

export const POST = rejectMethod;
export const PUT = rejectMethod;
export const PATCH = rejectMethod;
export const DELETE = rejectMethod;
