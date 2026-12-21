import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '@cs-object/cli/server';

export interface SignedRunPayload {
  readonly v: 1;
  readonly r: string;
  readonly h: string;
  readonly u: string;
  readonly i: Readonly<Record<string, string>>;
}

export interface SignedPdfStatus {
  readonly r: string;
  readonly u: string;
  readonly s: 'passed' | 'failed';
  readonly p?: string;
}

const PDF_STATUS_COOKIE_NAME = 'cso_pdf_status';

function getSigningSecret(): string {
  const secret = process.env.CSO_INTERNAL_SECRET?.trim();
  if (!secret) {
    throw new HttpError(503, 'Hosted calculation signing secret is not set');
  }
  return secret;
}

function hmacSign(payloadB64: string, purpose: string): string {
  return createHmac('sha256', getSigningSecret())
    .update(`${purpose}:${payloadB64}`)
    .digest('base64url');
}

function constantTimeMatch(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function signRunToken(payload: SignedRunPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const sig = hmacSign(encoded, 'run-token');
  return `${encoded}.${sig}`;
}

export function verifyRunToken(
  token: string,
  expectedReportId: string,
  expectedRunId: string,
  expectedClosurePrefix: string,
): SignedRunPayload {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) {
    throw new HttpError(404, 'Run expired or does not exist; calculate again');
  }
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = hmacSign(encoded, 'run-token');
  if (!constantTimeMatch(sig, expectedSig)) {
    throw new HttpError(404, 'Run expired or does not exist; calculate again');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(404, 'Run expired or does not exist; calculate again');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    (parsed as SignedRunPayload).v !== 1 ||
    (parsed as SignedRunPayload).r !== expectedReportId ||
    (parsed as SignedRunPayload).u !== expectedRunId
  ) {
    throw new HttpError(404, 'Run expired or does not exist; calculate again');
  }
  const typed = parsed as SignedRunPayload;
  if (typed.h !== expectedClosurePrefix) {
    throw new HttpError(
      409,
      'Calculation source changed during the request; calculate again',
    );
  }
  return typed;
}

export function buildPdfStatusCookieHeader(
  status: SignedPdfStatus,
  secure: boolean,
): string {
  const encoded = Buffer.from(JSON.stringify(status), 'utf8').toString(
    'base64url',
  );
  const sig = hmacSign(encoded, 'pdf-status');
  const value = `${encoded}.${sig}`;
  return [
    `${PDF_STATUS_COOKIE_NAME}=${value}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=1800',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function readPdfStatusCookie(
  request: Request,
  expectedReportId: string,
  expectedRunId: string,
): SignedPdfStatus | undefined {
  const header = request.headers.get('cookie');
  if (!header) return undefined;
  const pairs = header.split(';');
  let raw: string | undefined;
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    if (name === PDF_STATUS_COOKIE_NAME) {
      raw = pair.slice(idx + 1).trim();
      break;
    }
  }
  if (!raw) return undefined;
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot !== raw.lastIndexOf('.')) return undefined;
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!constantTimeMatch(sig, hmacSign(encoded, 'pdf-status'))) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedPdfStatus;
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.r === expectedReportId &&
      parsed.u === expectedRunId &&
      (parsed.s === 'passed' || parsed.s === 'failed')
    ) {
      return parsed;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
