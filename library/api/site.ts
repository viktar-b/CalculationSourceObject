import { HttpError } from '@cs-object/cli/server';
import {
  buildProblemDetails,
  corsHeaders,
  methodNotAllowedResponse,
  optionsResponse,
  toHeadResponse,
} from './_lib/http.ts';
import { getCatalog, getHomeHtmlTemplate } from './_lib/manifest.ts';
import { negotiateContentType, prefersMarkdown } from './_lib/negotiate.ts';
import { buildApiCatalog, buildOpenApiSpec } from './_lib/openapi.ts';
import {
  API_CATALOG_CONTENT_TYPE,
  apiCatalogLinkHeader,
  HTML_CONTENT_TYPE,
  MARKDOWN_CONTENT_TYPE,
  OPENAPI_CONTENT_TYPE,
  PROBLEM_JSON_CONTENT_TYPE,
  resolveSiteOrigin,
  TEXT_CONTENT_TYPE,
  XML_CONTENT_TYPE,
} from './_lib/site-config.ts';
import {
  injectPrerenderIntoHtml,
  renderDocsHtml,
  renderDocsMarkdown,
  renderHomeMarkdown,
  renderLlmsTxt,
  renderNotFoundHtml,
  renderNotFoundMarkdown,
  renderRobotsTxt,
  renderSitemapXml,
} from './_lib/site-content.ts';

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
        'Cache-Control': 'public, max-age=0, must-revalidate',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/docs') {
    if (prefersMarkdown(accept)) {
      return new Response(renderDocsMarkdown(catalog, origin), {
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
    return new Response(renderDocsHtml(catalog, origin), {
      status: 200,
      headers: {
        'Content-Type': HTML_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Vary: 'Accept',
        Link: catalogLink,
        'X-Content-Type-Options': 'nosniff',
      },
    });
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
          `<${base}/api>; rel="item"`,
          `<${base}/openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"`,
        ].join(', '),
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
    pathname !== '/' &&
    pathname !== '/docs' &&
    pathname !== '/docs.md' &&
    pathname !== '/llms.txt' &&
    pathname !== '/openapi.json' &&
    pathname !== '/.well-known/api-catalog' &&
    pathname !== '/sitemap.xml' &&
    pathname !== '/robots.txt'
  ) {
    return buildNotFoundResponse(request, pathname ?? '/api/site', origin);
  }
  return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
}

export const POST = rejectMethod;
export const PUT = rejectMethod;
export const PATCH = rejectMethod;
export const DELETE = rejectMethod;
