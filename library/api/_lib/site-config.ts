export const SITE_ORIGIN = 'https://library.cs-object.com';
export const MAIN_SITE_URL = 'https://www.cs-object.com';
export const GITHUB_PROFILE_URL = 'https://github.com/viktar-b';
export const REPOSITORY_URL =
  'https://github.com/viktar-b/CalculationSourceObject';
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;
export const DISCUSSIONS_URL = `${REPOSITORY_URL}/discussions`;
export const SECURITY_URL = `${REPOSITORY_URL}/blob/main/SECURITY.md`;
export const LICENSE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;
export const LEGAL_URL = `${REPOSITORY_URL}/blob/main/library/LEGAL.md`;

export const NPM_CLI_URL = 'https://www.npmjs.com/package/@cs-object/cli';
export const NPM_CREATE_URL = 'https://www.npmjs.com/package/create-cs-object';
export const NPM_CORE_URL = 'https://www.npmjs.com/package/@cs-object/core';
export const NPM_REACT_URL = 'https://www.npmjs.com/package/@cs-object/react';
export const PYPI_PACKAGE_URL = 'https://pypi.org/project/cs-object/';

export const SITE_NAME = 'CSO Calculation Library';
export const SITE_DESCRIPTION =
  'Hosted CalculationSourceObject structural engineering calculation library and verified REST API for Eurocode 3 (EN 1993) steel design and 2D cross-section properties.';

export const API_CATALOG_URL = `${SITE_ORIGIN}/.well-known/api-catalog`;
export const OPENAPI_URL = `${SITE_ORIGIN}/openapi.json`;
export const DOCS_URL = `${SITE_ORIGIN}/docs`;
export const DOCS_MD_URL = `${SITE_ORIGIN}/docs.md`;
export const NOTES_URL = `${SITE_ORIGIN}/notes`;
export const NOTES_MD_URL = `${SITE_ORIGIN}/notes.md`;
export const DEVELOPERS_URL = `${SITE_ORIGIN}/developers`;
export const ABOUT_URL = `${SITE_ORIGIN}/about`;
export const CONTACT_URL = `${SITE_ORIGIN}/contact`;
export const PRIVACY_URL = `${SITE_ORIGIN}/privacy`;
export const LLMS_TXT_URL = `${SITE_ORIGIN}/llms.txt`;
export const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;
export const API_VERSION = '1';
export const API_ROOT_URL = `${SITE_ORIGIN}/api`;
export const API_V1_ROOT_URL = `${SITE_ORIGIN}/api/v1`;
export const VERSIONING_DOCS_URL = `${DOCS_URL}#versioning-and-deprecation`;
export const RATE_LIMITS_DOCS_URL = `${DOCS_URL}#rate-limits`;
export const MCP_URL = `${SITE_ORIGIN}/mcp`;
export const MCP_SERVER_CARD_URL = `${SITE_ORIGIN}/mcp/server-card`;
export const MCP_WELL_KNOWN_SERVER_CARD_URL = `${SITE_ORIGIN}/.well-known/mcp/server-card.json`;
export const MCP_SERVER_JSON_URL = `${SITE_ORIGIN}/server.json`;
export const AI_CATALOG_URL = `${SITE_ORIGIN}/.well-known/ai-catalog.json`;
export const AGENT_SKILLS_INDEX_URL = `${SITE_ORIGIN}/.well-known/agent-skills/index.json`;
export const AGENT_SKILL_URL = `${SITE_ORIGIN}/.well-known/agent-skills/cso-library/SKILL.md`;
export const OG_IMAGE_URL = `${SITE_ORIGIN}/og-image.png`;

export const MCP_SERVER_NAME = 'io.github.viktar-b/cso-library';
export const MCP_SERVER_VERSION = '1.0.0';
export const MCP_PROTOCOL_VERSIONS = [
  '2026-07-28',
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
] as const;

export const OPENAPI_CONTENT_TYPE =
  'application/vnd.oai.openapi+json;version=3.1; charset=utf-8';
export const API_CATALOG_CONTENT_TYPE =
  'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"; charset=utf-8';
export const MCP_SERVER_CARD_CONTENT_TYPE =
  'application/mcp-server-card+json; charset=utf-8';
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

export function apiDiscoveryLinkHeader(
  origin = SITE_ORIGIN,
  options?: { readonly successorVersionPath?: string },
): string {
  const base = origin.replace(/\/+$/, '');
  const links = [
    `<${base}/openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"`,
    `<${base}/.well-known/api-catalog>; rel="api-catalog"`,
    `<${base}/docs>; rel="service-doc"; type="text/html"`,
    `<${base}/docs#versioning-and-deprecation>; rel="deprecation"; type="text/html"`,
  ];
  if (options?.successorVersionPath) {
    const normalized = options.successorVersionPath.startsWith('/')
      ? options.successorVersionPath
      : `/${options.successorVersionPath}`;
    links.push(`<${base}${normalized}>; rel="successor-version"`);
  }
  return links.join(', ');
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
