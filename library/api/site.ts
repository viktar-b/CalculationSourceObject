import { HttpError } from '@cs-object/cli/server';
import { resolveLibraryRoute } from '../src/lib/routes.ts';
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
  getHomeHtmlTemplate,
  getRouteIndex,
  getRouteMetaEntry,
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
  resolveSiteOrigin,
  SITE_DESCRIPTION,
  SITE_NAME,
  TEXT_CONTENT_TYPE,
  XML_CONTENT_TYPE,
} from './_lib/site-config.ts';
import {
  getTableDetailMetadata,
  getTablesIndexMetadata,
  renderAboutHtml,
  renderAboutMarkdown,
  renderCalcChangesFallbackMarkup,
  renderCalcChangesMarkdown,
  renderChangesIndexFallbackMarkup,
  renderChangesIndexMarkdown,
  renderContactHtml,
  renderContactMarkdown,
  renderDevelopersHtml,
  renderDevelopersMarkdown,
  renderDocsHtml,
  renderDocsMarkdown,
  renderHomeFallbackMarkup,
  renderHomeMarkdown,
  renderLlmsTxt,
  renderNotFoundHtml,
  renderNotFoundMarkdown,
  renderPrivacyHtml,
  renderPrivacyMarkdown,
  renderReportFallbackMarkup,
  renderReportMarkdown,
  renderRobotsTxt,
  renderSitemapXml,
  renderSpaRouteHtml,
  renderTableDetailFallbackMarkup,
  renderTableDetailMarkdown,
  renderTablesFallbackMarkup,
  renderTablesMarkdown,
} from './_lib/site-content.ts';

const STATIC_SITE_PATHS = new Set([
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

function resolveSitePath(request: Request): string | undefined {
  const url = new URL(request.url);
  const rewritten = url.searchParams.get('__path');
  if (rewritten === null && url.pathname === '/api/site') {
    return undefined;
  }
  const raw = rewritten !== null ? rewritten : url.pathname;
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/u, '') : '/';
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

function spaNegotiatedResponse(
  accept: string | null,
  markdown: string,
  html: string,
  catalogLink: string,
): Response {
  if (prefersMarkdown(accept)) {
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

function handleSiteGet(request: Request): Response {
  const origin = resolveSiteOrigin(request);
  const pathname = resolveSitePath(request);
  if (pathname === undefined) {
    return buildNotFoundResponse(request, '/api/site', origin);
  }

  const requestUrl = new URL(request.url);
  const catalog = getCatalog();
  const routeIndex = getRouteIndex();
  const accept = request.headers.get('accept');
  const catalogLink = apiCatalogLinkHeader(origin);

  const resolvedRoute = resolveLibraryRoute(
    pathname,
    requestUrl.searchParams,
    routeIndex,
  );

  if (resolvedRoute.kind === 'redirect') {
    return new Response(null, {
      status: resolvedRoute.status,
      headers: {
        Location: resolvedRoute.location,
        'Cache-Control':
          resolvedRoute.status === 308
            ? 'public, max-age=300, s-maxage=86400'
            : 'public, max-age=300, s-maxage=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (resolvedRoute.kind === 'home') {
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      {
        title: `${SITE_NAME} — Verifiable Eurocode 3 & Section Properties API`,
        description: SITE_DESCRIPTION,
        canonicalPath: '/',
        twitterDescription:
          'Public REST API and interactive workspace for verified Eurocode 3 and 2D section-property calculations.',
      },
      renderHomeFallbackMarkup(catalog, origin, routeIndex),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderHomeMarkdown(catalog, origin, routeIndex),
      html,
      catalogLink,
    );
  }

  if (resolvedRoute.kind === 'changes-index') {
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      {
        title: `Calculation Changes — ${SITE_NAME}`,
        description: `Per-calculation revision history for all ${catalog.length} maintained structural engineering calculations on ${SITE_NAME}.`,
        canonicalPath: '/changes',
      },
      renderChangesIndexFallbackMarkup(catalog, routeIndex, origin),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderChangesIndexMarkdown(catalog, routeIndex, origin),
      html,
      catalogLink,
    );
  }

  if (resolvedRoute.kind === 'tables-index') {
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      getTablesIndexMetadata(catalog),
      renderTablesFallbackMarkup(catalog, origin),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderTablesMarkdown(catalog, origin),
      html,
      catalogLink,
    );
  }

  if (resolvedRoute.kind === 'tables') {
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      getTableDetailMetadata(resolvedRoute.series, resolvedRoute.mode, catalog),
      renderTableDetailFallbackMarkup(
        resolvedRoute.series,
        resolvedRoute.mode,
        catalog,
        routeIndex,
        origin,
      ),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderTableDetailMarkdown(
        resolvedRoute.series,
        resolvedRoute.mode,
        catalog,
        routeIndex,
        origin,
      ),
      html,
      catalogLink,
    );
  }

  if (resolvedRoute.kind === 'calc') {
    const meta = getRouteMetaEntry(resolvedRoute.reportId);
    if (!meta) {
      return buildNotFoundResponse(request, pathname, origin);
    }
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      {
        title: `${meta.title} — ${SITE_NAME}`,
        description:
          meta.description ??
          `Verified calculation ${meta.id} on ${SITE_NAME}.`,
        canonicalPath: resolvedRoute.canonicalPath,
      },
      renderReportFallbackMarkup(meta, origin),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderReportMarkdown(meta, origin),
      html,
      catalogLink,
    );
  }

  if (resolvedRoute.kind === 'calc-changes') {
    const meta = getRouteMetaEntry(resolvedRoute.reportId);
    if (!meta) {
      return buildNotFoundResponse(request, pathname, origin);
    }
    const html = renderSpaRouteHtml(
      getHomeHtmlTemplate(),
      {
        title: `${meta.title} — Changes | ${SITE_NAME}`,
        description: `Step-by-step formula, input, constant, note, and check revision history for ${meta.title} (${meta.id}).`,
        canonicalPath: resolvedRoute.changesPath,
      },
      renderCalcChangesFallbackMarkup(meta, origin),
      origin,
    );
    return spaNegotiatedResponse(
      accept,
      renderCalcChangesMarkdown(meta, origin),
      html,
      catalogLink,
    );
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
    return new Response(renderLlmsTxt(catalog, origin, routeIndex), {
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
    return new Response(renderSitemapXml(origin, catalog, routeIndex), {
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
  if (!pathname) {
    return buildNotFoundResponse(request, '/api/site', origin);
  }
  const routeIndex = getRouteIndex();
  const resolved = resolveLibraryRoute(
    pathname,
    new URL(request.url).searchParams,
    routeIndex,
  );
  if (!STATIC_SITE_PATHS.has(pathname) && resolved.kind === 'not-found') {
    return buildNotFoundResponse(request, pathname, origin);
  }
  return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
}

export const POST = rejectMethod;
export const PUT = rejectMethod;
export const PATCH = rejectMethod;
export const DELETE = rejectMethod;
