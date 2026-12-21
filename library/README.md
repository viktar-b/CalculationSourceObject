# Calculation Library

Maintained, inspectable `.cso.py` calculations, frozen regression baselines,
and an in-repo `create-cs-object` workspace (`@cs-object/library`) living
alongside (and outside) `packages/`. Nothing in `packages/` or `apps/demo` may
import directly from `library/` (see
[ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md)).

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
├── LEGAL.md                   # License, engineering responsibility, non-affiliation, and clean-room provenance
├── reports.json               # Single-source ReportManifestSchema manifest (runtime + catalog metadata)
├── fixtures/og-cso/           # 52 frozen, 100% schema-valid OG CSO JSON baselines + frozen-hashes.json
├── scripts/
│   ├── freeze-og-cso.mjs      # Reproducible processor: raw OG assets -> fixtures/og-cso/
│   └── verify-library.mjs     # Local verifier (hashes, schema, replay, branding guardrail, bindings, cso verify/html)
└── calculations/              # Binding generation root: `cso bindings library/calculations`
    ├── shared/                # Reusable, cross-theme leaf building blocks (zero upward imports)
    │   ├── geometry/
    │   │   └── sections/      # Pure 2D profiles independent of any design code (20 shapes + primitives)
    │   └── en1993/            # Shared Eurocode 3 primitives reused across steel themes
    │       ├── material/      # EN 10025-2/-3/-4 yield strength f_y(t, grade, part) + shared choice aliases
    │       ├── plates/        # epsilon, k_sigma, lambda_p, rho, b_e1/b_e2 (EN 1993-1-5)
    │       └── buckling/      # Perry-Robertson Phi/chi + curve alias (EN 1993-1-1)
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
5. **Eurocode 3 classification flags:** The 24 EC3 templates contain 108 boolean
   results (`isClassOne..Four`). Until CSO adds standalone `bool` symbol
   annotations, encode classification as `int` (`0`/`1` flags or `section_class`
   in `1..4`) rather than table-scoped `boolean()`.

## Eurocode 3 (EN 1993) steelwork roadmap

- **Wave 0 (scaffold — done):** 52 frozen OG CSO fixtures, `reports.json`,
  `square`, `circle`, shared `en1993/material/yield_strength`,
  `hot_formed_i_section`, and composed `steel/en1993/summaries/hot_formed_i_summary.cso.py`.
- **Wave 1 (25 `basic-section-properties` — done):** 18 standalone shapes
  under `shared/geometry/sections/` + 7 remaining gross profiles under
  `steel/en1993/sections/`, each with a fresh passive SVG and independent
  geometric check (all 28/28 section-property templates implemented).
- **Wave 2 (shared EC3 primitives — done):** `en1993/plates` (`internal_element`,
  `outstand_element`, `modes.py`) and `en1993/buckling` (`perry_robertson`,
  `curves.py`).
- **Wave 3 (24 EC3 templates — done):** 8 compression-effective (`#29–#36`),
  8 compression-capacity (`#37–#44`), and 8 bending-effective (`#45–#52`)
  reports composed against Wave 1 + Wave 2 (all 52/52 frozen baseline templates
  implemented; 57 runnable reports total in `reports.json`).
- **Wave 4 (beyond the initial 52):** Shear, bending (`M_c,Rd`), LTB (`M_b,Rd`),
  tension, combined `N + M_y + M_z`, web bearing/buckling, and provenance-tracked
  steel section dimension catalogs (UB, UC, UBP, PFC, RHS, SHS, CHS, EHS, L, 2L, T)
  in a dedicated data layer compliant with [LEGAL.md](LEGAL.md).

## Local verification (no GitHub Actions required)

```sh
PYTHON="$PWD/.venv/bin/python" node library/scripts/verify-library.mjs
```

Add `--skip-layout` to skip Chromium `cso html --check-layout` checks during fast
inner-loop edits, or `--json` for structured machine-readable output. The verifier checks:

1. All 52 frozen JSON hashes in `fixtures/og-cso/frozen-hashes.json`.
2. `CalculationSourceObjectSchema`, `createSheetFromCalculationSourceObject`
   (0 unresolved refs, 0 unsupported functions), `parseNotation`, and AST replay
   on all 2,616 reachable symbols via `@cs-object/core`'s `compareNumbers`.
3. `reports.json` against `ReportManifestSchema`, report source/root path
   existence, and 52/52 `frozen-hashes.json` `reportId` linkage.
4. Branding and IP-provenance guardrail across `reports.json`, `README.md`, and
   `calculations/**/*.cso.py` (excluding immutable `fixtures/og-cso/`).
5. `cso bindings` generation into a temporary copy, `cso verify`, and (unless
   `--skip-layout`) `cso html --check-layout` on every report in `reports.json`.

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
