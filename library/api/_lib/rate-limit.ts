export type RateLimitTier = 'single' | 'runs' | 'batch';

export interface RateLimitPolicySpec {
  readonly name: string;
  readonly max: number;
  readonly windowSeconds: number;
}

export const RATE_LIMIT_TIERS: Readonly<
  Record<RateLimitTier, RateLimitPolicySpec>
> = {
  single: { name: 'public-single', max: 60, windowSeconds: 60 },
  runs: { name: 'public-runs', max: 20, windowSeconds: 60 },
  batch: { name: 'public-batch', max: 10, windowSeconds: 60 },
};

export const RATE_LIMIT_POLICY_NAME = RATE_LIMIT_TIERS.single.name;
export const DEFAULT_RATE_LIMIT_MAX = RATE_LIMIT_TIERS.single.max;
export const DEFAULT_RATE_LIMIT_WINDOW_SECONDS =
  RATE_LIMIT_TIERS.single.windowSeconds;

const MAX_TRACKED_CLIENTS = 2048;

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

export interface RateLimitOptions {
  readonly tier?: RateLimitTier;
  readonly max?: number;
  readonly windowSeconds?: number;
  readonly nowMs?: number;
  readonly scope?: string;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetSeconds: number;
  readonly policyName: string;
  readonly headers: Record<string, string>;
}

const buckets = new Map<string, RateLimitBucket>();

export function rateLimitPolicyHeader(tier: RateLimitTier = 'single'): string {
  const spec = RATE_LIMIT_TIERS[tier];
  return `"${spec.name}";q=${spec.max};w=${spec.windowSeconds}`;
}

function extractClientIp(request: Request): string {
  const vercelForwarded = request.headers.get('x-vercel-forwarded-for');
  if (vercelForwarded) {
    const first = vercelForwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'anonymous';
}

function pruneBuckets(nowMs: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAtMs <= nowMs) {
      buckets.delete(key);
    }
  }
  while (buckets.size >= MAX_TRACKED_CLIENTS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

export function consumeRateLimit(
  request: Request,
  options?: RateLimitOptions,
): RateLimitResult {
  const spec = RATE_LIMIT_TIERS[options?.tier ?? 'single'];
  const limit = options?.max ?? spec.max;
  const windowSeconds = options?.windowSeconds ?? spec.windowSeconds;
  const nowMs = options?.nowMs ?? Date.now();
  const policyName = options?.scope ?? spec.name;
  const key = `${policyName}:${extractClientIp(request)}`;

  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAtMs <= nowMs) {
    if (buckets.size >= MAX_TRACKED_CLIENTS) {
      pruneBuckets(nowMs);
    }
    bucket = {
      count: 0,
      resetAtMs: nowMs + windowSeconds * 1000,
    };
    buckets.set(key, bucket);
  }

  const allowed = bucket.count < limit;
  if (allowed) {
    bucket.count += 1;
  }
  const remaining = Math.max(0, limit - bucket.count);
  const resetSeconds = Math.max(
    1,
    Math.ceil((bucket.resetAtMs - nowMs) / 1000),
  );

  const headers: Record<string, string> = {
    'RateLimit-Policy': `"${policyName}";q=${limit};w=${windowSeconds}`,
    RateLimit: `"${policyName}";r=${remaining};t=${resetSeconds}`,
    'RateLimit-Limit': String(limit),
    'RateLimit-Remaining': String(remaining),
    'RateLimit-Reset': String(resetSeconds),
  };
  if (!allowed) {
    headers['Retry-After'] = String(resetSeconds);
  }

  return {
    allowed,
    limit,
    remaining,
    resetSeconds,
    policyName,
    headers,
  };
}

export function resetRateLimiter(): void {
  buckets.clear();
}
