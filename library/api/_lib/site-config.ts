export const SITE_ORIGIN = 'https://library.cs-object.com';
export const MAIN_SITE_URL = 'https://www.cs-object.com';
export const REPOSITORY_URL =
  'https://github.com/viktar-b/CalculationSourceObject';
export const LICENSE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;
export const LEGAL_URL = `${REPOSITORY_URL}/blob/main/library/LEGAL.md`;

export const SITE_NAME = 'CSO Calculation Library';
export const SITE_DESCRIPTION =
  'Hosted CalculationSourceObject structural engineering calculation library and verified REST API for Eurocode 3 (EN 1993) steel design and 2D cross-section properties.';

export const API_CATALOG_URL = `${SITE_ORIGIN}/.well-known/api-catalog`;
export const OPENAPI_URL = `${SITE_ORIGIN}/openapi.json`;
export const DOCS_URL = `${SITE_ORIGIN}/docs`;
export const DOCS_MD_URL = `${SITE_ORIGIN}/docs.md`;
export const LLMS_TXT_URL = `${SITE_ORIGIN}/llms.txt`;
export const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;
export const API_ROOT_URL = `${SITE_ORIGIN}/api`;
export const OG_IMAGE_URL = `${SITE_ORIGIN}/og-image.png`;

export const OPENAPI_CONTENT_TYPE =
  'application/vnd.oai.openapi+json;version=3.1; charset=utf-8';
export const API_CATALOG_CONTENT_TYPE =
  'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"; charset=utf-8';
export const PROBLEM_JSON_CONTENT_TYPE =
  'application/problem+json; charset=utf-8';
export const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';
export const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
export const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
export const XML_CONTENT_TYPE = 'application/xml; charset=utf-8';

export const API_CATALOG_LINK_HEADER = `<${API_CATALOG_URL}>; rel="api-catalog"`;

export function apiCatalogLinkHeader(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  return `<${base}/.well-known/api-catalog>; rel="api-catalog"`;
}

export function resolveSiteOrigin(request?: Request): string {
  const configured = process.env.CSO_SITE_ORIGIN?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (request) {
    try {
      const url = new URL(request.url);
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
        return url.origin;
      }
    } catch {
      // Fall back to canonical production origin.
    }
  }
  return SITE_ORIGIN;
}
