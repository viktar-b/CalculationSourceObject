import {
  DEFAULT_MAX_BODY_BYTES,
  HttpError,
  jsonBytes,
} from '@cs-object/cli/server';

export function assertJsonContentType(request: Request): void {
  const header = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;.*)?$/i.test(header)) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
}

export async function readUtf8Body(
  request: Request,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<string> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
    }
  }
  const arrayBuffer = await request.arrayBuffer();
  if (arrayBuffer.byteLength > maxBytes) {
    throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(arrayBuffer);
  } catch {
    throw new HttpError(400, 'Request must be UTF-8 JSON');
  }
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const data = jsonBytes(body);
  return new Response(new Uint8Array(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  error: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  const failure =
    error instanceof HttpError
      ? error
      : new HttpError(
          500,
          error instanceof Error ? error.message : 'Request failed',
        );
  return jsonResponse(
    { error: failure.message, diagnostics: failure.diagnostics },
    failure.status,
    extraHeaders,
  );
}
