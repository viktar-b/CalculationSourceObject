# Calculation Library

Maintained, inspectable `.cso.py` calculations and an in-repo
`create-cs-object` workspace (`@cs-object/library`) living
alongside (and outside) `packages/`. Nothing in `packages/` or `apps/demo` may
import directly from `library/` (see
[ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md)).

> **Architecture & module contract:** Read [ARCHITECTURE.md](ARCHITECTURE.md)
> for the three-layer layout (`shared/geometry/`, `shared/en1993/`,
> `steel/en1993/<profile>/`), canonical EN 1993 units/glyphs/return keys,
> constant-provider discipline, and compile-first verification policy.
>
> **Legal, non-affiliation, and provenance:** Read [LEGAL.md](LEGAL.md) before
> using or contributing to `@cs-object/library`. All calculations are provided
> under [Apache-2.0](../LICENSE) ("AS IS", no warranty), require qualified
> structural engineer sign-off, and must be authored clean-room without copying
> third-party publications or scraping third-party databases.

## Organization: shared vs. themed components

The library is structured to scale from the initial 52 section-property and
Eurocode 3 (EN 1993) templates into a modular open-source Eurocode 3 steelwork
calculation suite without duplicating formulas across profiles.

```text
library/
├── README.md                  # This guide
├── ARCHITECTURE.md            # Three-layer architecture, canonical EN 1993 contract, and testing policy
├── LEGAL.md                   # License, engineering responsibility, non-affiliation, and clean-room provenance
├── reports.json               # Single-source ReportManifestSchema manifest (runtime + catalog metadata)
├── scripts/
│   ├── architecture-contract.mjs  # Three-layer and profile-first EN 1993 contract checks
│   ├── lib-runner-utils.mjs       # Shared CLI/concurrency/file-walking helpers for library scripts
│   ├── test-library.mjs           # Multi-branch compile/verify, guard-rejection, and physics-invariant runner
│   └── verify-library.mjs         # Parallel local verifier (reports.json, branding & contract guardrails, bindings, shared Chromium layout)
├── tests/                         # Declarative *.cases.json branch/rejection/invariant suites (zero duplicated math)
└── calculations/              # Binding generation root: `cso bindings library/calculations`
    ├── shared/                # Reusable, cross-theme leaf building blocks (zero upward imports)
    │   ├── geometry/
    │   │   └── sections/      # Pure 2D profiles independent of any design code (20 shapes + primitives)
    │   └── en1993/            # Shared Eurocode 3 primitives reused across steel themes
    │       ├── national_annex.cso.py  # UK NA (default) and CEN recommended factors
    │       ├── material/      # EN 1993-1-1 elastic constants + EN 10025/10210/10219 f_y & f_u
    │       ├── plates/        # epsilon, k_sigma, lambda_p, rho, b_e1/b_e2 (EN 1993-1-5)
    │       └── buckling/      # Perry-Robertson, flexural, and torsional-flexural buckling (EN 1993-1-1)
    └── steel/
        └── en1993/            # Eurocode 3 (EN 1993) structural steelwork calculation modules
            ├── sections/      # 8 gross profiles (I, CHS, SHS, RHS, PFC, L, 2L, T) + torsional stability helpers
            ├── summaries/     # Composed cross-cutting summaries (run with --project-root calculations)
            ├── effective_compression/  # Class 4 axial effective properties (8 profiles)
            ├── effective_bending/      # Class 4 bending effective properties (8 profiles)
            ├── capacity_compression/   # N_c,Rd + N_b,y/z/T/TF,Rd (8 profiles)
            ├── capacity_bending/       # Planned: M_c,Rd, M_b,Rd, V_pl,Rd, combined checks
            └── capacity_tension/       # Planned: N_pl,Rd, N_u,Rd
```

### Placement rules (CSO 1.2.0)

1. **Shared vs. themed:** Put a module under `shared/` if two or more design
   themes or profiles reuse it without knowing the caller's code family (e.g.
   2D section geometry under `shared/geometry/sections/`, `yield_strength` under
   `shared/en1993/material/`). Put code-and-profile-specific sheets under a theme
   folder (`steel/en1993/`).
2. **Python-identifier paths:** Keep every folder and `.cso.py` filename under
   `library/calculations/` a valid Python identifier (`effective_compression`,
   not `effective-compression`) per the
   [binding path rule](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).
3. **Composed entrypoints use `--project-root calculations`:** Pass
   `--project-root library/calculations` (or set `"projectRoot": "calculations"`
   in `reports.json`) whenever a nested calculation imports `_cso_bindings.*`
   siblings across `shared/` and `steel/` or shares assets within
   `library/calculations/`. Leaf modules (no `_cso_bindings` imports) continue to
   run standalone without `--project-root`.
4. **Co-located passive SVGs:** Store each diagram as `diagram.svg` next to its
   `calculate.cso.py` so both standalone and composed runs satisfy asset
   containment, following the passive SVG and palette rules in
   [metadata-and-layout.md](../packages/cso-python/src/cso_python/authoring/references/metadata-and-layout.md#diagrams-passive-svg).
5. **Eurocode 3 classification:** New and migrated EN 1993 modules expose a
   single `section_class` (`int` in `1..4`) without redundant
   `is_class_one..four` flags, per [ARCHITECTURE.md](ARCHITECTURE.md). Legacy
   pre-migration templates are being transitioned incrementally.

## Eurocode 3 (EN 1993) steelwork roadmap

- **Wave 0 (scaffold — done):** `reports.json`, `square`, `circle`, shared
  `en1993/material/yield_strength`, `hot_formed_i_section`, and composed
  `steel/en1993/summaries/hot_formed_i_summary.cso.py`.
- **Wave 1 (25 `basic-section-properties` — done):** 18 standalone shapes
  under `shared/geometry/sections/` + 7 remaining gross profiles under
  `steel/en1993/sections/`, each with a fresh passive SVG and independent
  geometric check (all 28/28 section-property templates implemented).
- **Wave 2 (shared EC3 primitives — done):** `en1993/national_annex`,
  `en1993/material` (`elastic_constants`, `yield_strength`,
  `hollow_section_strength`, `grades.py`), `en1993/plates` (`internal_element`,
  `outstand_element`, `modes.py`), and `en1993/buckling` (`perry_robertson`,
  `flexural_member`, `torsional_flexural`).
- **Wave 3 (24 EC3 templates — done):** 8 compression-effective (`#29–#36`),
  8 compression-capacity (`#37–#44`), and 8 bending-effective (`#45–#52`)
  reports composed against Wave 1 + Wave 2 (all 52/52 initial templates
  implemented; 57 runnable reports total in `reports.json`).
- **Wave 4 (beyond the initial 52):** Shear, bending (`M_c,Rd`), LTB (`M_b,Rd`),
  tension, combined `N + M_y + M_z`, web bearing/buckling, and provenance-tracked
  steel section dimension catalogs (UB, UC, UBP, PFC, RHS, SHS, CHS, EHS, L, 2L, T)
  in a dedicated data layer compliant with [LEGAL.md](LEGAL.md).

## Local verification (no GitHub Actions required)

```sh
PYTHON="$PWD/.venv/bin/python" node library/scripts/verify-library.mjs
npm run lib -- test
```

Add `--skip-layout` to skip Chromium layout checks during fast inner-loop edits,
`--concurrency <n>` (or `CSO_VERIFY_CONCURRENCY`) to tune worker parallelism,
or `--json` for structured machine-readable output. The verifier checks:

1. `reports.json` against `ReportManifestSchema`, unique report IDs, and report
   source/projectRoot/reference path existence.
2. Branding and IP-provenance guardrail across `reports.json`, `README.md`,
   `ARCHITECTURE.md`, `calculations/**/*.cso.py`, and `tests/**/*.cases.json`.
3. Architecture contract guardrail (see [ARCHITECTURE.md](ARCHITECTURE.md))
   enforcing layer boundaries, `shared/en1993/` registration and constant
   discipline, and profile-first `steel/en1993/<profile>/` contracts.
4. `cso bindings` generation into a temporary copy, parallel `cso calc check`
   verification, and (unless `--skip-layout`) shared-Chromium layout checks
   (fresh browser context per report) across every report in `reports.json`.

`npm run lib -- test` runs declarative suites under `library/tests/*.cases.json`
to exercise `if`/`else` code branches through `cso_python execute` and
`@cs-object/core`'s `verifyExecution`, confirm `bounds`/`choice`/`assert` guard
rejections, and check non-duplicative physics invariants (monotonicity,
bounding inequalities, and symmetry identities) without duplicating authored
formulas or hardcoding expected numerical results.

## Interactive workspace (`create-cs-object`)

`library/` dogfoods the `create-cs-object` thin editable browser shell directly
in-repo as the `@cs-object/library` npm workspace while staying isolated from
`packages/` and `apps/demo` per
[ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md) (nothing in
`packages/` or `apps/demo` may import from `library/`).

Start the local multi-report workbench from the repository root:

```sh
npm run dev:library
# or directly via the workspace:
npm run dev --workspace @cs-object/library
```

- **Enriched `reports.json`**: Validated against `ReportManifestSchema`, each
  entry combines its runnable entrypoint (`id`, `title`, `source`, `function`,
  optional `projectRoot` and `reference`) with catalog metadata (`group`,
  `description`, `standards`, `tags`, `kind`) used directly by the browser
  sidebar filter (with in-page keyword and glyph search on the verification bar).
- **Single multiplexed server & live reload**: Vite proxies `/api` to one
  `cso dev --manifest reports.json` loopback process
  ([ADR-0006](../docs/adr/0006-local-calculation-projects.md)) that initializes
  per-report runtimes lazily, refreshes generated bindings on source edits, and
  pushes SSE reload events to `@cs-object/react/workspace`
  ([ADR-0007](../docs/adr/0007-editable-generated-browser-ui.md)).
- **`cso calc` workflows**: Discovery, scaffolding, linting, and verification
  use the same `cso calc list|callers|new|check` workflows as downstream
  `create-cs-object` projects, alongside the root `npm run lib -- ...` wrappers.
- **Separate `--artifact` path**: Interactive `library/` runs execute full
  Python-backed CSO verification through `cso dev --manifest`. Static browser
  `--artifact` builds remain a separate path limited to the six-operator
  arithmetic `artifact-plan` subset.
