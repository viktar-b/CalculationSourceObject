# ADR-0020: Input-addressed execution caching across sheets and series tables

**Status**: Accepted
**Date**: 2026-12-26
**Authors**: viktar-b

## Context

Both calculation sheets (`CalculationApp`) and Series Tables (`SeriesTablesPage`) repeatedly evaluate the same `.cso.py` calculations for identical inputs:

- Switching between sheets, toggling section presets, or drilling down from a Series Table into a sheet and back previously re-fetched `/definition`, re-posted `POST /runs`, and re-fetched `report.html`.
- Non-default `POST /runs` requests minted random UUIDs, preventing Vercel Edge CDN reuse of signed artifact URLs (`report.html?t=...`, `evidence.json?t=...`, `steps.json?t=...`) across users evaluating identical inputs.
- Series Tables previously sent 1–2 uncached `POST /calculate/batch` requests per series (including a redundant `mass_per_metre` batch on non-properties modes), and server-side `executeBatchVerified` performed no row-level or table-level caching.
- `library/` runs on zero-ops Vercel serverless hosting without external databases or KV add-ons, serves a CEN-first 2-axis Design Basis (`cen`, `uk`, `de`) with UK National Annex overlays (`uk-en1993-*`) and 20 standard European (EN) steel series (975 nominal sections, `ADR-0019`), must never commit static numerical design tables to Git (`library/LEGAL.md`), must preserve strict package boundaries (`ADR-0001`), must cache only `@cs-object/core`-verified outputs (`ADR-0004`), and must preserve Python numeric-kind (`int` vs `float`) evidence (`ADR-0005`).

## Decision

Adopt a zero-external-infrastructure, multi-tier, input-addressed caching architecture keyed strictly on `(scopeId, sourceClosureHash, runtimeVersion, canonicalResolvedInputs)`:

1. **Canonical resolved-input key (`@cs-object/cli/server`):**
   - Resolve omitted defaulted parameters against `CalculationDefinition.inputs` and normalize numeric token spellings (`100.00` -> `100.0`, `-0` -> `0` for `int` / `-0.0` for `float`) while preserving ADR-0005 numeric kind (`int` vs `float`, e.g., `1` vs `1.0`).
   - Strictly reject `NaN`, `Infinity`, float syntax on `int`, unsafe integers without float syntax, unknown/duplicate query parameters, invalid choices, and out-of-bounds values.
   - Any `.cso.py` or shared-module edit changes `sourceClosureHash`, and any `cso_python` or `@cs-object/core` package change bumps `runtimeVersion`, automatically invalidating all tiers.

2. **Verified-only shared server row and run deduplication (`@cs-object/cli/server` & `library/api/_lib/runtime.ts`):**
   - `executeDevBatch` supports an optional bounded TTL `VerifiedRowCache` that deduplicates repeated rows within one batch, serves already-verified rows without invoking Python, dispatches only unique uncached miss rows, caches all declared root outputs per verified row (so different `outputs` projections hit), and commits entries only after the entire batch passes `doneUnchanged === true` (`ADR-0004`).
   - Full single-sheet executions populate the verified-output row cache for batches and `POST /calculate`, while batch rows warm `POST /calculate` and subsequent batches without fabricating full `report.html`/`evidence.json` documents (which require full execution capture).
   - Both `cso dev` (`dev-runtime.ts`, including SSE live-reload invalidation on file change) and hosted `library/` (`runtime.ts`) share this deduplication layer.

3. **Deterministic `runId`, canonical URL parity, and Edge-CDN-cacheable `GET` routes:**
   - Generate deterministic RFC 4122 UUIDv5 `runId` values from the canonical resolved-input key on `GET /default-run`, `GET /runs/resolve`, and `POST /runs`, so identical inputs always produce identical signed artifact URLs (`report.html?t=...`, `evidence.json?t=...`, `steps.json?t=...`) shareable at Vercel Edge CDN across users.
   - Add `GET /api/v1/reports/{id}/runs/resolve?<sorted-non-default-inputs>` (mirrored at `/api/reports/{id}/runs/resolve` and supported in `cso dev`) with `Cache-Control: public, max-age=300, s-maxage=86400, stale-while-revalidate=86400`.
   - Align `WorkspaceRouter` canonical query-parameter serialization (`diffInputValuesFromDefaults` in `@cs-object/react/workspace`) and `buildWorkspaceResolveRunUrl` around a single shared ADR-0005 canonicalization helper so browser URLs and `/runs/resolve` emit identical token spellings, default-diff omission, and lexicographical parameter ordering.
   - Add Option A 2-axis cached series tables at `GET /api/v1/sections/{catalog}/{series}/tables/{mode}?basis=cen|uk|de&<sorted-design-params>` (mirrored at `/api/sections/{catalog}/{series}/tables/{mode}` in `gateway.ts` and `vite.config.ts`) across all 20 EN steel series (975 nominal sections, including `hem` and `upe`) and 7 kebab-case modes (`properties`, `compression`, `bending-ltb`, `shear-web`, `tension`, `beam-check`, `beam-column-check`), returning verified row outputs and `massBySectionId` in a single CDN-cacheable `GET` response.
   - Isolate 2-axis Design Basis (`cen`, `uk`, `de`) and UK overlays (`uk-en1993-*`) strictly in both server `seriesTableCache` and client table caches by keying on `(catalog, series, mode, basis, reportId, sourceClosureHash, runtimeVersion, canonicalFixedTokens)` and applying `resolveEffectiveFixedInputs` (preserving UK NA.2.18 `k_c = 1/sqrt(C_1)` coupling and DE `gamma_m1 = 1.1` defaults with zero cross-basis cache bleed).
   - Keep Lambda compute misses rate-limited (stripping per-IP `RateLimit` headers from `200` public cacheable responses, matching `default-run`), and emit RFC 9211 `Cache-Status` (`cso; hit`, `cso; hit; detail="precomputed"`, `cso; fwd=miss; detail="partial"`, `cso; fwd=miss`).

4. **Deploy-time verified `properties` pre-generation (`library/scripts/build-vercel.mjs`):**
   - During Vercel deployment builds, execute and `@cs-object/core`-verify all 20 EN steel series `properties` tables (975 sections, including `hem` and `upe`) into gitignored `library/api/_generated/series-properties.json` (never committed to Git).
   - Cold Lambdas verify both `sourceClosureHash` and `runtimeVersion` before serving `properties` tables with `Cache-Status: cso; hit; detail="precomputed"`, reusing verified `massBySectionId` lookups on non-properties modes, or hydrating `verifiedRowCache` from this artifact.

5. **Domain-agnostic browser in-memory LRU (`@cs-object/react/workspace`):**
   - `CalculationApp` and `ReportPreview` maintain bounded in-memory LRU caches for definitions (64), runs keyed by `(baseUrl, reportId, sourceClosureHash, canonicalInputs)` (64), and parsed preview HTML + extracted outlines (32), automatically cleared on SSE `reload` in `cso dev`.
   - `CalculationApp` prefers `GET /default-run` (when all inputs equal defaults) and `GET /runs/resolve` (when URL length <= 2000 chars), falling back transparently to `POST /runs` on 404/405 or oversized URLs.
   - `SeriesTablesPage` uses single-hop `GET /api/v1/sections/en/{series}/tables/{mode}?basis=...` with a bounded client LRU cache keyed by `(catalog, series, basis, reportId, params, outputs)` and transparent fallback to `POST /calculate/batch`.

## Consequences

### Positive

- Repeat sheet switches, preset toggles, and table-to-sheet round-trips incur zero network requests in-session.
- Identical non-default sheet presets and Series Table views (across `cen`, `uk`, and `de` design bases) across different users hit Vercel Edge CDN with zero Python compute and zero Lambda rate-limit usage.
- Cold-start `Properties` tables and `mass_per_metre` enrichment on all other table modes execute zero Python calls across all 20 EN series (975 sections).
- Browser canonical URLs (`WorkspaceRouter`) and `/runs/resolve` share identical ADR-0005 query-parameter canonicalization.
- Ad-hoc `POST /calculate/batch` and `cso dev` workloads reuse verified rows across partial overlaps and deduplicate repeated rows within a batch.
- Zero external infrastructure, credentials, or recurring billing required.

### Negative / Trade-offs

- Arbitrary `POST` calls from cold Lambdas outside the precomputed `properties` set still pay one Python invocation per unique row on first execution (unlike a global external Redis/KV store).
- Browser in-memory caches reset on full page reload, relying on HTTP cache and Vercel Edge CDN across reloads rather than managing `IndexedDB`/`localStorage` quotas.
- `build-vercel.mjs` adds ~1–2 seconds of build time and ~360 KB to gitignored `api/_generated/` for the 20 verified `properties` tables.

## Alternatives Considered

### External persistent KV / Redis / Blob store

A cross-region store (such as Upstash Redis, Vercel KV, or Vercel Blob) would also deduplicate cold-Lambda `POST` requests globally without relying on `GET` URLs. Rejected for now because it adds provisioning, secrets, eviction/billing operations, and network round-trip latency on every call, whereas deterministic `GET` routes + Vercel Edge CDN + deploy-time `properties` + warm-Lambda LRUs eliminate nearly all redundant compute at zero operational cost.

### Pre-generating all default `(series, mode, basis)` tables and all report default runs at build time

Rejected in favor of pre-generating only the 20 parameter-free EN steel `properties` series tables (which also eliminate the secondary `mass_per_metre` batch on every other mode), keeping build duration and serverless bundle size small while warming parameterized and basis-specific tables and sheets lazily through Edge CDN.

## Related

- [ADR-0001: Package ownership and the CSO handoff](0001-package-ownership-and-cso-handoff.md)
- [ADR-0004: Verify hosted results and label on-demand PDF review](0004-hosted-verification-and-pdf-review.md)
- [ADR-0005: Python numeric kind evidence](0005-python-numeric-kind-evidence.md)
- [ADR-0019: Adopt CEN-First Standard/Edition/Jurisdiction Layout and Option 2A NDP Contract](0019-eurocode-cen-first-architecture.md)
- [library/LEGAL.md](../../library/LEGAL.md)
