# ADR-0019: Adopt CEN-First Standard/Edition/Jurisdiction Layout and Option 2A NDP Contract

**Status**: Accepted
**Date**: 2026-12-25
**Authors**: viktar-b, Antigravity

## Context

`@cs-object/library` (`library/calculations/`) grew organically around
First-Generation Eurocode 3 (`EN 1993`) using a three-folder layout:

- `shared/geometry/` for code-agnostic 2D shapes and primitives,
- `shared/en1993/` for reusable EN 1993 clauses and a monolithic
  `national_annex.cso.py` switching between UK NA (default) and CEN
  recommended parameters via an integer `national_annex` selector, and
- `steel/en1993/<profile>/` for profile-first steel assemblies, citing `BS EN`
  and `BS 4-1` directly in shared CEN modules.

As the library expands across the full Eurocode suite (`EN 1990`–`EN 1999`),
multiple National Annexes (`uk`, `de`, `fr`, etc.), Second-Generation Eurocodes
(`gen2`), and non-Eurocode ecosystems (`asce7`, `aisc360`, `aci318`), that
initial structure hits four concrete scaling walls:

1. **No edition boundary:** First- and Second-Generation Eurocodes (`gen1` vs.
   `gen2`) share standard numbers (`en1993`) but change equations, partial
   factors, and buckling formulations. Mixing editions without a hard path and
   import boundary invites silent cross-generation drift.
2. **National coupling inside base Eurocodes:** Embedding a UK-default
   `national_annex` enum and `BS EN` citations inside base EN 1993 clauses
   forces every non-UK user to opt out of UK defaults, scales poorly across 30+
   CEN member states, and mixes scalar NDP differences with structural national
   divergences (such as UK `NA.2.17` buckling-curve reassignments or German
   `DASt-Ri` rules).
3. **Material-first top-level folders conflict with multi-material codes:**
   Grouping by `steel/`, `concrete/`, etc. breaks down for cross-material
   standards (`EN 1990`, `EN 1991`, `EN 1994` composite, `EN 1998` seismic) and
   leaves no clear dependency order between standards.
4. **Compiler and binding constraints in `cso_python`:**
   - `cso bindings` mirrors directory segments as Python package names, so any
     segment that is a Python reserved keyword (notably ISO country codes `is`
     for Iceland or `in` for India) fails binding generation with
     `INVALID_BINDING_NAME`.
   - `cso lint` enforces `CONSTANT_EXPOSED_AS_INPUT` and the compiler forbids
     shadowing module-level `Final` constants with mutable function parameters,
     so Nationally Determined Parameters that callers must be able to override
     cannot be declared as module-level `Final` constants inside CEN modules.

## Decision

We adopt **Layout A** for `library/calculations/` together with the **Option 2A
NDP & Constants contract**, enforced automatically by
`library/scripts/architecture-contract.mjs` and delivered in two clean PRs:

### 1. Layout A directory taxonomy

Organize `library/calculations/` into code-agnostic `core/` and
standard-first `standards/`:

```text
library/calculations/
├── core/
│   └── geometry/{primitives,sections}/
└── standards/
    └── <standard>/<edition>/<jurisdiction>/{clauses,assemblies}/
```

- Every Eurocode base module lives under `cen/` (`gen1/cen/clauses/` and
  `gen1/cen/assemblies/<profile>/`), uses strictly plain CEN citations
  (`EN ...`), and is prohibited from referencing national prefixes (`BS EN`,
  `DIN EN`, `NF EN`, `NEN EN`), national product standards (`BS 4-1`), or
  legacy `BS 5950`.
- Country overlays live as peer jurisdiction folders (`uk/`, `de/`, `fr/`,
  `is_na/`, etc.). Any country code that collides with a Python keyword uses
  the `<cc>_na` suffix (`is_na`, `in_na`, `as_na`).
- Public report IDs in `library/reports.json` stay unchanged across filesystem
  moves so REST URLs, MCP IDs, and browser deep links never break.

### 2. Declarative `STANDARDS` registry and 4-rank acyclic DAG

`library/scripts/architecture-contract.mjs` registers every supported standard
(`en1990`–`en1999` in ecosystem `eurocode` with `baseJurisdiction: 'cen'`;
`asce7`, `aisc360`, `aci318` in ecosystem `us` with `baseJurisdiction: 'us'`)
and validates every `.py` / `.cso.py` import against five rules:

1. `core/**` imports only `core/**` (`sections/` -> `primitives/`, never
   reverse); `standards/**` may import `core/**`.
2. Ecosystem isolation (`stdA.ecosystem === stdB.ecosystem`).
3. Edition isolation (Eurocodes and same-standard imports require
   `edA === edB`; `gen1` never imports `gen2`).
4. Jurisdiction monotonicity (`cen` never imports `<cc>`; `<cc1>` imports only
   `cen` or `<cc1>`, never `<cc2>`).
5. Standard tier & layer rank (`stdB` in `stdA.allowedStandardDeps`, and
   `layerRank(B) <= layerRank(A)` where `clauses = 0`, `assemblies = 1`).

Python keywords in any folder or module stem under `library/calculations/` are
rejected before binding generation.

### 3. Option 2A NDP & Constants contract and five divergence classes

- **Universal physics constants (`Final`):** Fixed material constants
  (`E_{st}`, `ν_{st}`, `ρ_{st}`, `α_{th}`) remain `typing.Final` in
  `cen/clauses/material/constants.py`.
- **Scalar NDPs (Class 1):** Nationally Determined Parameters (`gamma_m0`,
  `gamma_m1`, `gamma_m2`, `eta`, `lambda_lt_0`, `beta_lt`, etc.) become plain
  numeric input parameters with CEN recommended defaults on CEN `calculate()`
  functions — never module-level `Final` constants in `cen/`. National presets
  live in `<jurisdiction>/clauses/national_annex.cso.py` using body-scoped
  `Final` or basis-qualified module `Final` names (e.g. `UK_GAMMA_M2` /
  `γ_{"M2,UK"}`).
- **Structural divergences (Classes 2A, 2B, 3, 4, 5):**
  - Class 2A (shared-schema CEN choices) -> CEN `Literal` parameter.
  - Class 2B (disjoint-schema CEN methods, e.g. Annex A vs. Annex B) -> peer
    CEN modules under `cen/clauses/`.
  - Class 3 (national curve/table rewrites, e.g. UK `NA.2.17`) -> national
    clause in `<cc>/clauses/` plus flat sibling assembly in `<cc>/assemblies/`
    reusing CEN `clauses/`, `inputs.py`, and `diagram.svg`.
  - Class 4 (non-CEN national rules, e.g. UK `AD 351`, DE `DASt-Ri`) ->
    `<cc>/assemblies/`.
  - Class 5 (pan-European NCCI, e.g. `SN003a`) -> `cen/clauses/ncci/`.

### 4. Two-PR migration strategy

- **PR 1 (structural, zero math change):** Move all files with `git mv` into
  Layout A, rewrite imports and `library/reports.json` paths (keeping 100% of
  report IDs), strip `BS EN` / `BS 4-1` from CEN citations, upgrade
  `architecture-contract.mjs`, `eurocode-catalog.tsx`,
  `extract-formula-history.py`, and `scripts/repo-cli.ts`, and prove 100%
  bit-identical numerical outputs across every report in `library/reports.json`.
- **PR 2 (semantic NDP refactor):** Remove `national_annex.cso.py` and the
  `national_annex` enum from `cen/`, switch CEN functions to Option 2A numeric
  NDP inputs with CEN recommended defaults, and extract `uk/` and `de/`
  national annex modules.

## Consequences

### Positive

- Base CEN calculations are country-neutral, self-contained, and reusable
  across all CEN member states without modifying or branching base Eurocode
  clauses for each new country.
- First- and Second-Generation Eurocodes (`gen1` / `gen2`) and non-Eurocode
  ecosystems (`aisc360`, `aci318`, `asce7`) coexist under one uniform path
  scheme with machine-checked isolation.
- Cross-standard composition (e.g. `en1994` composite depending on `en1992` and
  `en1993`, or `en1998` seismic depending on material codes) is explicitly
  governed by an acyclic DAG rather than ad-hoc conventions.
- Splitting structural migration (PR 1) from default/NDP behavior changes
  (PR 2) gives reviewers a bit-identical numerical proof for the rename diff
  before any formula or default value changes.

### Negative / Trade-offs

- Import paths under `_cso_bindings.standards.<std>.<ed>.<jur>.<layer>.*` are
  longer than the previous `_cso_bindings.shared.en1993.*` paths.
- Country codes that match Python keywords (`is`, `in`, `as`) cannot use bare
  two-letter directory names because of `cso_python` binding identifier rules
  and must use the `<cc>_na` convention; UI badges normalize `_na` away.
- All cross-subtree imports still require `"projectRoot": "calculations"` in
  `library/reports.json` and `--project-root library/calculations` on CLI
  invocations.
- During the brief window between PR 1 and PR 2, `national_annex.cso.py` and
  legacy `UK NA` branches temporarily remain under `cen/clauses/` so PR 1
  preserves bit-identical numerical outputs.

## Alternatives Considered

### Monolithic `national_annex` enum inside CEN modules

Rejected. Extending a single integer `Literal[1, 2, 3, ...]` across 30+ CEN
National Annexes couples every country's rule changes into every CEN module,
bloats rendered piecewise expressions with unrelated countries' branches, and
cannot cleanly express Class 3 national curve/table rewrites or Class 4
national supplementary regulations.

### Discipline-first `steel/` beside a separate `regional/` tree

Rejected. Separating `steel/en1993/` from `regional/uk/en1993/` splits one
standard across unrelated top-level trees, obscures where multi-material
standards (`en1990`, `en1991`, `en1994`, `en1998`) belong, and makes edition
(`gen1` vs. `gen2`) and jurisdiction-monotonicity checks harder to express
uniformly.

### Per-country full report mirroring

Rejected. Duplicating all 100+ EN 1993 profile assemblies for every National
Annex (`uk/`, `de/`, `fr/`, ...) multiplies maintenance cost by the number of
countries even when 95%+ of calculations differ only by Class 1 scalar NDPs.
Option 2A eliminates mirroring for Class 1 differences and scopes national
assemblies strictly to Class 3 and Class 4 divergences.

### Nested country wrappers over top-level CEN sheets

Rejected. Wrapping every full CEN assembly inside a thin country wrapper
sheet duplicates rendered report sections and confuses provenance when only
scalar NDPs changed. Passing country NDPs directly into CEN assemblies (for
Class 1) and composing CEN `clauses/` directly inside flat sibling `<cc>/assemblies/`
(for Class 3) keeps every rendered sheet concise and transparent.

## Related

- [Library architecture & CEN-first contract](../../library/ARCHITECTURE.md)
- [ADR-0001: Package ownership and CSO handoff](0001-package-ownership-and-cso-handoff.md)
- [Calculation authoring contract](../../packages/cso-python/src/cso_python/authoring.md)
