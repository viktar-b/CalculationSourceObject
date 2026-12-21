import {
  type BatchOnError,
  type BatchRowInput,
  HttpError,
} from './request-parsing.ts';
import { stringifyInputJson } from './strict-json.ts';

function resolvePythonExecutorUrl(): string {
  const explicit = process.env.CSO_PYTHON_INTERNAL_URL?.trim();
  if (explicit) {
    const parsed = new URL(explicit);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new HttpError(503, 'Invalid internal Python executor URL');
    }
    return parsed.toString();
  }
  const host =
    process.env.VERCEL_ENV === 'production' &&
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  if (!host) {
    throw new HttpError(
      503,
      'Internal Python executor origin is not configured',
    );
  }
  const cleanHost = host.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return `https://${cleanHost}/api/py/execute`;
}

function buildInternalHeaders(): Record<string, string> {
  const secret = process.env.CSO_INTERNAL_SECRET?.trim();
  if (!secret) {
    throw new HttpError(503, 'Internal runtime secret is not configured');
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'x-cso-internal-secret': secret,
  };
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass) {
    headers['x-vercel-protection-bypass'] = bypass;
  }
  return headers;
}

export async function invokePythonExecute(
  reportId: string,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
): Promise<Buffer> {
  const url = resolvePythonExecutorUrl();
  const payload = `{"mode":"execute","reportId":${JSON.stringify(reportId)},"inputs":${stringifyInputJson(inputs, inputTokens)},"inputTokens":${JSON.stringify(inputTokens)}}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildInternalHeaders(),
    body: payload,
    signal: AbortSignal.timeout(25_000),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!response.ok) {
    throw new HttpError(
      502,
      `Python calculation runtime failed (${response.status})`,
    );
  }
  return bytes;
}

export async function invokePythonBatch(
  reportId: string,
  rows: readonly BatchRowInput[],
  onError: BatchOnError,
): Promise<string> {
  const url = resolvePythonExecutorUrl();
  const serializedRows = rows.map(
    (item) =>
      `{"row":${item.row},"inputs":${stringifyInputJson(item.inputs, item.inputTokens)},"inputTokens":${JSON.stringify(item.inputTokens)}}`,
  );
  const payload = `{"mode":"batch","reportId":${JSON.stringify(reportId)},"rows":[${serializedRows.join(',')}],"onError":${JSON.stringify(onError)}}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildInternalHeaders(),
    body: payload,
    signal: AbortSignal.timeout(28_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new HttpError(
      502,
      `Python batch runtime failed (${response.status})`,
    );
  }
  return text;
}
