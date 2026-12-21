# ADR-0015: Retain the TypeScript formula evaluator for scientific verification

**Status**: Accepted
**Date**: 2026-12-16
**Authors**: viktar-b, Antigravity

## Context

Issue [#126](https://github.com/viktar-b/CalculationSourceObject/issues/126) tracks both the scale-blind numerical comparison policy in `@cs-object/core` and a question about replacing the TypeScript formula evaluator before expanding the scientific-calculator roadmap. That question must stay separate from two other tracks. The TypeScript compiler builds and typechecks package code and is tracked in issue [#21](https://github.com/viktar-b/CalculationSourceObject/issues/21). Compiled Python execution for fast server calls is tracked in issue [#28](https://github.com/viktar-b/CalculationSourceObject/issues/28).

Changing the evaluator language or math library does not fix a scale-blind comparison threshold. Higher precision also requires an explicit numeric representation rather than a backend swap. The comparison policy fix therefore proceeds independently in a separate change.

At baseline commit `0b461ab` on 2026-12-16, any evaluator choice must satisfy four repository constraints:

- **Ownership and independence.** [ADR-0001](0001-package-ownership-and-cso-handoff.md) and [ADR-0005](0005-python-numeric-kind-evidence.md) keep independent `Value tree` evaluation in `@cs-object/core` without Python, React, browser, or filesystem access. Reusing the producing Python algorithm establishes reproducibility, not independent numerical verification.
- **Synchronous public contract and small footprint.** `verifyExecution` and `evaluateArtifactPlan` are synchronous functions. `@cs-object/core` declares two runtime dependencies (`zod` `^4.6.7` and `@noble/hashes` `2.5.0`) and declares devDependency `tsup` `^9.0.0`, which resolved to `9.0.0` and built to `441.03 KB` ESM (`451,612` bytes) and `457.71 KB` CJS (`468,697` bytes), verified via `npm run build --workspace @cs-object/core`. The Python package `cs-object` requires Python `>=3.11` with `dependencies = []`.
- **Strict offline artifact Content Security Policy.** `buildArtifactHtml` in [artifact.ts](../../packages/cso-cli/src/artifact.ts) emits `default-src 'none'; script-src 'sha256-<hash>'; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'`. The policy omits `'wasm-unsafe-eval'`, `worker-src`, `connect-src`, and `'unsafe-eval'`.
- **Explicit license bundling.** [tsup.artifact.config.ts](../../packages/create-cs-object/tsup.artifact.config.ts) reads `NOTICE` for `@cs-object/core`, `LICENSE` files for direct and transitive shipped dependencies (such as `scheduler`), and `@cs-object/react`'s `THIRD_PARTY_NOTICES.txt`, merging the deduplicated text into one combined inline banner. Every new direct or transitive shipped dependency must be added to that file, and dependencies bundled into `@cs-object/core` via `deps.alwaysBundle` in [tsdown.config.ts](../../packages/cso-core/tsdown.config.ts) also belong in [THIRD_PARTY_NOTICES.txt](../../packages/cso-core/THIRD_PARTY_NOTICES.txt).

The current evaluator in [evaluate.ts](../../packages/cso-core/src/verification/evaluate.ts) validates every node in every graph eagerly, evaluates `fg.cnd`, `fg.and`, and `fg.or` lazily, and dispatches through the `operations` `Map` in [numeric.ts](../../packages/cso-core/src/semantics/numeric.ts). At `0b461ab`, `operations` contains `40` entries and [function_calls.py](../../packages/cso-python/src/cso_python/function_calls.py) exposes `22` `FUNCTION_CALLS`.

### Bounded evidence collected on 2026-12-16

To check current cross-runtime divergence, a deterministic benchmark compared CPython `3.14.3` against Node `v24.19.0` on macOS across `5,224` finite inputs spanning `23` scalar math functions from `5e-324` to `1e300`:

- Seven functions (`fabs`, `sqrt`, `log2`, `log1p`, `pow`, `degrees`, and `radians`) produced `0` differing bit patterns across the sampled inputs.
- Thirteen functions (`sin`, `cos`, `tan`, `exp`, `sinh`, `cosh`, `tanh`, `atan`, `log`, `expm1`, `asin`, `acos`, and `atan2`) differed by at most `1` ULP.
- Three functions (`log10`, `hypot`, and two-argument `log`) differed by up to `2` ULPs, with peak relative error `2.91e-16`.
- Zero sampled pairs crossed between `+0` and `-0`.

ECMAScript leaves `Math.*` implementation-approximated without a universal ULP bound, so Linux `glibc` and Windows `UCRT` can diverge by additional ULPs beyond the macOS sample.

We queried candidate package metadata via `npm view <pkg> version license dist.unpackedSize dependencies --json` on 2026-12-16:

| Candidate | Version and license | Unpacked size and direct dependencies | Sync and CSP fit | Assessment against roadmap criteria |
| --- | --- | --- | --- | --- |
| Retain `numeric.ts` with `Math.*` additions | No added dependency | `0` added bytes (`@cs-object/core` ESM is `441.03 KB`) | Synchronous, fits artifact CSP | Preserves `BigInt` safe-integer arithmetic, half-to-even `round`, signed zero, lazy branches, and exact `Numeric evidence` propagation. Covers most Tier 1 scalar functions directly. |
| Individual `@stdlib/math-base-special-*` packages | `erf` `0.2.6`, `gamma` `0.3.1`, Apache-2.0 | `106,426` bytes and `7` direct deps for `erf`, `100,240` bytes and `14` direct deps for `gamma` | Synchronous in pure JavaScript, fits artifact CSP | Good match for isolated missing scalar functions such as `erf` and `gamma` without pulling the full `@stdlib/math` `0.4.1` package (`21,502,889` bytes unpacked). Requires adding direct and transitive license entries to [tsup.artifact.config.ts](../../packages/create-cs-object/tsup.artifact.config.ts). |
| `complex.js` or `decimal.js` | `complex.js` `2.4.3`, `decimal.js` `10.6.0`, MIT | `143,858` bytes and `284,347` bytes unpacked, `0` direct deps each | Synchronous, fits artifact CSP | Focused candidate types when Tier 3 complex values or an explicit decimal representation enter the contract. Neither covers special functions or linear algebra. |
| `mathjs` | `15.3.0`, Apache-2.0 | `9,549,843` bytes unpacked, `9` direct deps (including `complex.js`, `decimal.js`, `fraction.js`) | Synchronous, increases bundle size | Covers complex, matrix, and statistics operations, but does not preserve Python integer kinds, half-to-even `round`, signed zero, or CSO domain diagnostics by default. Would still sit behind `operations` rather than replacing `evaluate.ts`. |
| Python external adapters | Already shipped | `0` added core dependencies | Not available inside the offline HTML artifact | Handles Tiers 4 and 5 through captured `External result` records under [ADR-0011](0011-external-result-verification.md). External algorithms remain excluded from independent formula verification. |
| WASM, Pyodide, or out-of-process verifier | Varies | Multi-megabyte payload for WASM or Pyodide, subprocess runtime for out-of-process | Fails current artifact CSP without `'wasm-unsafe-eval'`, or breaks synchronous `verifyExecution` | Unsuitable for the current offline single-file HTML artifact and synchronous core contract. |

## Decision

Retain the existing graph validator in [evaluate.ts](../../packages/cso-core/src/verification/evaluate.ts) and the `operations` registry in [numeric.ts](../../packages/cso-core/src/semantics/numeric.ts) as the evaluation backend in `@cs-object/core`. Do not replace the evaluator as part of issue [#126](https://github.com/viktar-b/CalculationSourceObject/issues/126).

Extend evaluation incrementally by roadmap tier:

1. **Tier 1 real scalar functions in [#128](https://github.com/viktar-b/CalculationSourceObject/issues/128).** Add standard `Math.*` calls such as `expm1`, `log1p`, `log2`, `log10`, `cbrt`, and inverse hyperbolic functions directly inside `operations` in `numeric.ts`, preserving explicit `Numeric evidence` kinds, signed-zero rules, and domain error codes.
2. **Tier 2 datasets, statistics, interpolation, and probability in [#129](https://github.com/viktar-b/CalculationSourceObject/issues/129).** Add focused pure-JavaScript helpers or single-purpose libraries behind `operations` once the Tier 2 value contract arrives, rather than adopting a monolithic math suite up front.
3. **Unsupported scalar functions and Tier 3 value types in [#130](https://github.com/viktar-b/CalculationSourceObject/issues/130).** Adopt small, single-purpose, permissively licensed JavaScript libraries only when standard JavaScript lacks a needed function or value type (for example, `erf` or `gamma` in Tier 1, or a dedicated complex type in Tier 3). Keep each library behind the validated `Value tree` boundary in `operations`, register its license and any transitive shipped dependency licenses in [tsup.artifact.config.ts](../../packages/create-cs-object/tsup.artifact.config.ts), and add any dependency bundled into `@cs-object/core` via `noExternal` to [THIRD_PARTY_NOTICES.txt](../../packages/cso-core/THIRD_PARTY_NOTICES.txt).
4. **Tiers 4 and 5 numerical workloads in [#131](https://github.com/viktar-b/CalculationSourceObject/issues/131) and [#132](https://github.com/viktar-b/CalculationSourceObject/issues/132).** Keep equation solving, numerical calculus, ODE integration, FFT, optimization, eigenproblems, and specialist functions on the external Python adapter boundary defined in [ADR-0011](0011-external-result-verification.md), paired with scoped `Independent numerical reference case` records.

Any future change that replaces the core evaluator, moves verification ownership out of `@cs-object/core`, relaxes the artifact Content Security Policy to allow WebAssembly, or introduces a non-binary64 numeric representation requires a separate reviewed ADR before implementation.

## Consequences

### Positive

- `@cs-object/core` keeps its synchronous API, zero Node or DOM dependency footprint, and current two-dependency bundle.
- Existing `BigInt` safe-integer arithmetic, exact half-to-even rounding, lazy branch handling, eager structural validation, and `Numeric evidence` propagation remain intact with a single authoritative owner.
- Issue [#126](https://github.com/viktar-b/CalculationSourceObject/issues/126) stays focused on the numerical comparison policy and its report and reference contracts instead of coupling them to a backend rewrite.
- The offline HTML artifact keeps its strict `Content-Security-Policy` without `'wasm-unsafe-eval'`.
- Python remains usable alone with zero third-party runtime dependencies.

### Negative / Trade-offs

- Transcendental functions rely on host `Math.*` implementations, which can differ from CPython `libm` by one or more ULPs across platforms. The comparison policy and cross-platform tests must account for that divergence explicitly, and exact equality near a cancellation point can still diverge across runtimes.
- Every newly added function requires explicit Python-parity checking and domain error mapping. Every new direct or transitive third-party dependency requires license notice registration in [tsup.artifact.config.ts](../../packages/create-cs-object/tsup.artifact.config.ts), plus an entry in [THIRD_PARTY_NOTICES.txt](../../packages/cso-core/THIRD_PARTY_NOTICES.txt) if bundled into `@cs-object/core` via `noExternal`.
- Large variadic `fg.hypot` calls and exact integer intermediates outside `±(2**53 - 1)` remain bounded by the current `@cs-object/core` rules unless expanded separately.
- Algorithms executed through external Python adapters remain excluded from independent formula verification. `Source-to-document consistency` does not establish solver accuracy, measurement confidence, or human engineering approval.

## Alternatives Considered

### Adopt `mathjs` as the default core backend

`mathjs` `15.3.0` adds `9.55 MB` unpacked and nine direct dependencies while still requiring wrappers to enforce Python `int` versus `float` kinds, safe-integer overflow rejection, half-to-even rounding, signed-zero preservation, and CSO diagnostic codes. Adopting it upfront pays a large bundle and adapter cost before Tiers 2 and 3 demand matrix or complex support.

### Move independent verification into Python

Running the verifier in Python would eliminate CPython-versus-JS `libm` differences, but executing the same producing algorithm in the same runtime provides reproducibility evidence rather than independent verification. It would also break `@cs-object/core`'s standalone synchronous JavaScript verification contract and revisit [ADR-0001](0001-package-ownership-and-cso-handoff.md) and [ADR-0005](0005-python-numeric-kind-evidence.md).

### Ship a WASM or Pyodide evaluation kernel

A WASM or Pyodide kernel would provide deterministic compiled math routines and broader scientific libraries, but requires `'wasm-unsafe-eval'` in the artifact Content Security Policy, asynchronous module initialization, and a multi-megabyte payload in every standalone HTML file. Scalar verification does not justify those costs.

### Replace the evaluator only to resolve scale-blind tolerance failures

We rejected this option because the failure in issue [#126](https://github.com/viktar-b/CalculationSourceObject/issues/126) comes from the fixed `1e-9` absolute tolerance and `1e-12` relative tolerance applied without numeric kind or scale context, not from evaluator inaccuracies. Replacing the evaluator would leave the tolerance defect unresolved.

## Related

- [ADR-0001: Package ownership and the CSO handoff](0001-package-ownership-and-cso-handoff.md)
- [ADR-0005: Preserve Python numeric kinds for independent evaluation](0005-python-numeric-kind-evidence.md)
- [ADR-0011: Verify external-call boundaries with explicit formula coverage](0011-external-result-verification.md)
- [Code map](../code-map.md)
- [Domain glossary](../../CONTEXT.md)
- [Issue #126](https://github.com/viktar-b/CalculationSourceObject/issues/126)
- [Issue #128](https://github.com/viktar-b/CalculationSourceObject/issues/128)
- [Issue #129](https://github.com/viktar-b/CalculationSourceObject/issues/129)
- [Issue #130](https://github.com/viktar-b/CalculationSourceObject/issues/130)
- [Issue #131](https://github.com/viktar-b/CalculationSourceObject/issues/131)
- [Issue #132](https://github.com/viktar-b/CalculationSourceObject/issues/132)
- [Issue #21](https://github.com/viktar-b/CalculationSourceObject/issues/21)
- [Issue #28](https://github.com/viktar-b/CalculationSourceObject/issues/28)
