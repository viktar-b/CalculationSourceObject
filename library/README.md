# Calculation Library

Maintained, inspectable `.cso.py` calculations and frozen regression baselines
living alongside (and outside) the installable `packages/` workspace. Nothing in
`packages/` or `apps/demo` may import directly from `library/`.

## Organization: shared vs. themed components

The library is structured to scale from the initial 52 section-property and
Eurocode 3 templates to a full replacement for the **Steel for Life Blue Book
(SCI P363)** without duplicating formulas across profiles.

```text
library/
├── README.md                  # This guide
├── catalog.json               # Full 52-template catalog + shared component index
├── reports.json               # create-cs-object compatible runnable report registry
├── fixtures/og-cso/           # 52 frozen, 100% schema-valid OG CSO JSON baselines
├── scripts/
│   ├── freeze-og-cso.mjs      # Reproducible processor: raw OG assets -> fixtures/og-cso/
│   └── verify-library.mjs     # Local verifier (hashes, schema, replay, bindings, cso verify/html)
└── calculations/              # Binding generation root: `cso bindings library/calculations`
    ├── shared/                # Reusable, cross-theme leaf building blocks (zero upward imports)
    │   ├── geometry/
    │   │   └── sections/      # Pure 2D profiles independent of any design code (20 shapes + primitives)
    │   └── en1993/            # Shared Eurocode 3 primitives reused across steel themes
    │       ├── material/      # EN 10025-2/-3/-4 yield strength f_y(t, grade, part) + shared choice aliases
    │       ├── plates/        # Planned: epsilon, psi, k_sigma, lambda_p, rho (EN 1993-1-5)
    │       └── buckling/      # Planned: Perry-Robertson Phi/chi, LTB chi_LT (EN 1993-1-1)
    └── steel/
        └── blue_book/         # Themed Steel for Life Blue Book (SCI P363) modules
            ├── sections/      # 8 gross hot-formed profiles (I, CHS, SHS, RHS, PFC, L, 2L, T)
            ├── summaries/     # Composed cross-cutting summaries (run with --project-root calculations)
            ├── effective_compression/  # Planned: Class 4 axial effective properties (8 profiles)
            ├── effective_bending/      # Planned: Class 4 bending effective properties (8 profiles)
            ├── capacity_compression/   # Planned: N_c,Rd + N_b,y/z/t/tf,Rd (8 profiles)
            ├── capacity_bending/       # Planned: M_c,Rd, M_b,Rd, V_pl,Rd, combined checks
            └── capacity_tension/       # Planned: N_pl,Rd, N_u,Rd
```

### Placement rules (CSO 1.2.0)

1. **Shared vs. themed:** Put a module under `shared/` if two or more design
   themes or profiles reuse it without knowing the caller's code family (e.g.
   2D section geometry under `shared/geometry/sections/`, `yield_strength` under
   `shared/en1993/material/`). Put code-and-profile-specific sheets under a theme
   folder (`steel/blue_book/`).
2. **Python-identifier paths:** Every folder and `.cso.py` filename under
   `library/calculations/` must be a valid Python identifier (`blue_book`, not
   `blue-book`) so `cso bindings library/calculations` generates clean imports.
3. **Composed entrypoints use `--project-root calculations`:** Pass
   `--project-root library/calculations` (or set `"projectRoot": "calculations"`
   in `reports.json`) whenever a nested calculation imports `_cso_bindings.*`
   siblings across `shared/` and `steel/` or shares assets within
   `library/calculations/`. Leaf modules (no `_cso_bindings` imports) continue to
   run standalone without `--project-root`.
4. **Co-located, from-scratch passive SVGs:** Store each diagram as `diagram.svg`
   next to its `calculate.cso.py` so both standalone and composed runs satisfy
   asset containment. Draw fresh, passive SVG 1.1 markup (no `<!DOCTYPE>`,
   `<!ENTITY>`, `<script>`, `<foreignObject>`, inline event handlers, or external
   URLs) using the exact glyphs declared in Python (`<tspan baseline-shift="sub">`)
   on a white background (`#dbeaf4` fill, `#1e3a5f` stroke, `#667085` dimension
   lines, `#101828` labels).
5. **Blue Book boolean flags:** The 24 EC3 templates contain 108 boolean results
   (`isClassOne..Four`). Until CSO adds standalone `bool` symbol annotations,
   encode classification as `int` (`0`/`1` flags or `section_class` in `1..4`)
   rather than table-scoped `boolean()`.

## Steel for Life Blue Book (SCI P363) roadmap

- **Wave 0 (this scaffold):** 52 frozen OG CSO fixtures, `catalog.json`,
  `reports.json`, `square`, `circle`, shared `en1993/material/yield_strength`,
  `hot_formed_i_section`, and composed `steel/blue_book/summaries/hot_formed_i_summary.cso.py`.
- **Wave 1 (25 remaining `basic-section-properties`):** 18 standalone shapes
  under `shared/geometry/sections/` + 7 remaining gross hot-formed profiles under
  `steel/blue_book/sections/`, each with a fresh SVG and independent geometric
  check (polygon integrals for straight-edged sections, closed-form for curved).
- **Wave 2 (shared EC3 primitives):** `en1993/plates` (`epsilon`, `psi`,
  `k_sigma`, `lambda_p`, `rho`) and `en1993/buckling` (`Phi`, `chi`, `chi_LT`).
- **Wave 3 (24 EC3 templates):** 8 compression-effective, 8 bending-effective
  (reviewing `#45` title typo and `#52` WIP flag), and 8 compression-capacity
  reports composed against Wave 1 + Wave 2.
- **Wave 4 (beyond the initial 52):** Shear, bending (`M_c,Rd`), LTB (`M_b,Rd`),
  tension, combined `N + M_y + M_z`, web bearing/buckling, and UK steel section
  catalogues (UB, UC, UBP, PFC, RHS, SHS, CHS, EHS, L, 2L, T).

## Local verification (no GitHub Actions required)

```sh
PYTHON="$PWD/.venv/bin/python" node library/scripts/verify-library.mjs
```

Add `--skip-layout` to skip Chromium `cso html --check-layout` checks during fast
inner-loop edits. The verifier checks:

1. All 52 frozen JSON hashes in `fixtures/og-cso/frozen-hashes.json`.
2. `CalculationSourceObjectSchema`, `createSheetFromCalculationSourceObject`
   (0 unresolved refs, 0 unsupported functions), `parseNotation`, and
   `1e-12` AST replay on all 2,616 reachable symbols.
3. `reports.json` against `ArtifactManifestSchema` and `catalog.json` linkage.
4. `cso bindings` generation into a temporary copy, `cso verify`, and (unless
   `--skip-layout`) `cso html --check-layout` on every report in `reports.json`.

## Hosting with `create-cs-object`

`reports.json` matches the `create-cs-object` schema, so this library can be
mounted directly into a generated project once two current template limits are
addressed: (1) `create-cs-object`'s dev launcher spawns one `cso dev` process per
entry on `127.0.0.1` (replace with a single multiplexed server for production),
and (2) browser `artifact-plan` currently restricts formulas to six arithmetic
operators (expand to `evaluateOperation`'s 22 functions + `fg.cnd` + `and`/`or`
+ split per-template plans to host all 52 statically).
