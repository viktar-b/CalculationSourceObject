# Calculation Library

Maintained, inspectable `.cso.py` calculations and an in-repo
`create-cs-object` workspace (`@cs-object/library`) living
alongside (and outside) `packages/`. Nothing in `packages/` or `apps/demo` may
import directly from `library/` (see
[ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md)).

> **Architecture & module contract:** Read [ARCHITECTURE.md](ARCHITECTURE.md)
> (and [ADR-0019](../docs/adr/0019-eurocode-cen-first-architecture.md)) for the
> CEN-first Layout A taxonomy (`core/` +
> `standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`),
> 4-rank acyclic DAG, Option 2A NDP contract, canonical EN 1993
> units/glyphs/return keys, and compile-first verification policy.
>
> **Legal, non-affiliation, and provenance:** Read [LEGAL.md](LEGAL.md) before
> using or contributing to `@cs-object/library`. All calculations are provided
> under [Apache-2.0](../LICENSE) ("AS IS", no warranty), require qualified
> structural engineer sign-off, and must be authored clean-room without copying
> third-party publications or scraping third-party databases.

## Organization: core vs. standards

The library scales as composable, CEN-first engineering calculation modules
without duplicating formulas across profiles or National Annexes:

```text
library/
├── README.md                          # This guide
├── ARCHITECTURE.md                    # CEN-first Layout A, 4-rank DAG, Option 2A NDP contract & testing policy
├── LEGAL.md                           # License, engineering responsibility, non-affiliation & clean-room provenance
├── reports.json                       # Single-source ReportManifestSchema manifest (runtime + catalog metadata)
├── scripts/
│   ├── architecture-contract.mjs      # Layout A taxonomy, 4-rank DAG, Python-keyword & CEN citation guardrails
│   ├── extract-formula-history.py     # Rename-aware static AST formula diff extractor for git history
│   ├── lib-runner-utils.mjs           # Shared CLI/concurrency/file-walking helpers for library scripts
│   ├── test-library.mjs               # Multi-branch compile/verify, guard-rejection & physics-invariant runner
│   └── verify-library.mjs             # Parallel local verifier (reports.json, branding, contract, bindings, layout)
├── tests/                             # Declarative *.cases.json branch/rejection/invariant suites (zero duplicated math)
└── calculations/                      # Binding generation root: `cso bindings library/calculations`
    ├── core/                          # Code-agnostic primitives and 2D cross-section geometry
    │   └── geometry/
    │       ├── primitives/            # Reusable 2D leaf helpers (fillet_pna, angle_toe_strip)
    │       └── sections/              # Pure 2D profiles independent of any design code
    └── standards/
        └── en1993/
            └── gen1/
                ├── cen/               # Base CEN Eurocode 3 (EN 1993) — plain CEN citations & Option 2A NDP defaults
                │   ├── clauses/       # Reusable profile-agnostic EN 1993 clauses, material rules & tolerances
                │   │   ├── ndp_types.py   # Option 2A bounded NDP TypeAlias definitions (no Final constants)
                │   │   ├── material/      # constants.py, grades.py, elastic_constants, yield_strength, hollow_section_strength, weld_correlation
                │   │   ├── plates/        # EN 1993-1-5 internal/outstand plate reduction
                │   │   ├── buckling/      # EN 1993-1-1 Perry-Robertson, flexural, TFB, M_cr & LTB
                │   │   ├── resistance/    # EN 1993-1-1 Cl. 6.2/6.3 resistance, web force & interaction
                │   │   ├── connections/   # EN 1993-1-8 bolts & fillet welds
                │   │   ├── fire/          # EN 1993-1-2 section factor, reduction & critical temperature
                │   │   └── tolerances/    # EN 10034, EN 10279, EN 10056, EN 10210, EN 10219
                │   └── assemblies/    # Profile-first EN 1993 assemblies (12 steel profiles)
                │       └── <profile>/ # Co-located diagram.svg, inputs.py, properties, compression, bending_ltb, shear_web, tension, interaction, ULS checks & detailing_fire
                ├── uk/                # UK National Annex overlay (BS EN 1993 NA)
                │   ├── clauses/       # ndp.py, national_annex.cso.py (NA.2.15), ltb_curves.cso.py (NA.2.17)
                │   └── assemblies/    # UK Class 2 LTB assemblies (hot_rolled_i, welded_i, pfc, rhs)
                └── de/                # German National Annex overlay (DIN EN 1993/NA)
                    └── clauses/       # national_annex.cso.py (DIN Class 1 NDPs; composes directly with CEN assemblies)
```

### Placement rules (CSO 1.2.0)

1. **Core vs. standard clauses vs. assemblies:** Put code-agnostic 2D geometry
   under `core/geometry/`, reusable standard clauses under
   `standards/<standard>/<edition>/<jurisdiction>/clauses/`, and
   profile/element-specific sheets under
   `standards/<standard>/<edition>/<jurisdiction>/assemblies/<profile>/`.
2. **Python-identifier & non-keyword paths:** Keep every folder and `.py` /
   `.cso.py` stem under `library/calculations/` a valid Python identifier and
   not a Python keyword (use `is_na` for Iceland, `in_na` for India) per
   [ARCHITECTURE.md](ARCHITECTURE.md#python-identifier-and-keyword-safe-paths)
   and the
   [binding path rule](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).
3. **Composed entrypoints use `--project-root calculations`:** Pass
   `--project-root library/calculations` (or set `"projectRoot": "calculations"`
   in `reports.json`) whenever a module imports `_cso_bindings.*`, `core.*`, or
   `standards.*`. Leaf modules with no cross-module imports run standalone.
4. **Co-located passive SVGs:** Store each profile diagram as `diagram.svg`
   inside `assemblies/<profile>/` (or beside `calculate.cso.py` under
   `core/geometry/sections/<shape>/`), following the passive SVG and palette
   rules in
   [metadata-and-layout.md](../packages/cso-python/src/cso_python/authoring/references/metadata-and-layout.md#diagrams-passive-svg).
5. **Eurocode 3 classification:** EN 1993 modules expose a single
   `section_class` (`int` in `1..4`) without redundant `is_class_one..four`
   flags, per [ARCHITECTURE.md](ARCHITECTURE.md).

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
   enforcing Layout A taxonomy, Python-keyword rejection, the 4-rank acyclic
   DAG, global BS 5950 bans, strict CEN citation hygiene, Option 2A
   `ndp_types.py` purity (no `Final` constants), `cen/clauses/` registration and
   constant discipline, profile-first `cen/assemblies/<profile>/` contracts, and
   national overlay (`uk/`, `de/`, etc.) manifest prefix/`kind`/`projectRoot`
   rules.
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
