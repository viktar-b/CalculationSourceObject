# Calculation Library Architecture & CEN-First Standard Contract

This document defines the directory taxonomy, dependency DAG, Nationally
Determined Parameter (NDP) contract, canonical EN 1993 module interface,
verification policy, and automated guardrails for `@cs-object/library`
(`library/`).

- For `.cso.py` language rules, annotations, bindings, and layout requirements,
  follow [authoring.md](../packages/cso-python/src/cso_python/authoring.md) (do
  not duplicate language rules here).
- For licensing, engineering responsibility, non-affiliation, and clean-room
  provenance rules, follow [LEGAL.md](LEGAL.md).
- For package/workspace isolation boundaries, see
  [ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md).
- For the decision record and rejected alternatives behind this layout, see
  [ADR-0019](../docs/adr/0019-eurocode-cen-first-architecture.md).

## CEN-first normative principle

`@cs-object/library` scales as composable, verifiable `.cso.py` engineering
modules — not a static table-lookup clone.

- **Country-free CEN base:** All base Eurocode modules live under
  `standards/<standard>/<edition>/cen/` and express only the pan-European CEN
  normative text (`EN 1990`–`EN 1999`) and European product standards
  (`EN 10025`, `EN 10210`, `EN 10219`, `EN 10365`, `EN 10056-1`, `EN 10034`,
  `EN 10279`). National prefixes (`BS EN`, `DIN EN`, `NF EN`, `NEN EN`),
  national product standards (`BS 4-1`), national annex citations (`UK NA`,
  `DIN NA`, `NF NA`, `NA.2.`), non-CEN national advisory notes (`AD 351`,
  `DASt`, `CNC2M`), and country-switching enums (`national_annex` /
  `NationalAnnex`) are forbidden under `core/` and `standards/**/cen/` with
  zero allowlist.
- **Explicit national overlays:** Country-specific NDP presets, curve/table
  rewrites, and national supplementary rules live in sibling jurisdiction
  directories (`uk/`, `de/`, `fr/`, `is_na/`, etc.) alongside `cen/`.
- **Out of scope:** Legacy **BS 5950** methods, axes, and notation are
  prohibited across the entire library.

## Layout A folder taxonomy

All calculations live under `library/calculations/` (the binding generation
root). Every top-level entry is either `core/` (code-agnostic primitives and
shapes) or `standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`.

```text
library/calculations/
├── core/                               # Code-agnostic mathematics & geometry
│   └── geometry/
│       ├── primitives/                 # Reusable 2D geometric leaf helpers (fillet_pna, angle_toe_strip)
│       └── sections/                   # Pure 2D cross-section shapes (zero material/code assumptions)
└── standards/
    └── <standard>/                     # Registered in STANDARDS (e.g. en1993, en1992, en1994, aisc360)
        └── <edition>/                  # Code generation/edition (e.g. gen1, gen2, ed2022)
            └── <jurisdiction>/         # Base code (cen, us) or national overlay (uk, de, fr, is_na)
                ├── clauses/            # Reusable code clauses, material rules, constants, NDPs (layer rank 0)
                └── assemblies/         # Design-element / profile-first assemblies (layer rank 1)
```

Concrete current (`en1993/gen1/cen`) and planned multi-discipline / Gen 2 /
non-Eurocode layout:

```text
library/calculations/
├── core/
│   └── geometry/
│       ├── primitives/
│       └── sections/
└── standards/
    ├── en1993/
    │   ├── gen1/
    │   │   ├── cen/
    │   │   │   ├── clauses/            # Profile-agnostic EN 1993 clauses, NDP TypeAliases & constants
    │   │   │   │   ├── ndp_types.py    # Bounded CEN NDP TypeAliases only (zero Final constants)
    │   │   │   │   ├── material/       # constants.py, elastic_constants, yield_strength, hollow_section_strength, weld_correlation, grades.py
    │   │   │   │   ├── plates/         # EN 1993-1-5 internal/outstand plate reduction
    │   │   │   │   ├── buckling/       # EN 1993-1-1 Perry-Robertson, flexural, TFB, M_cr & LTB curves
    │   │   │   │   ├── resistance/     # EN 1993-1-1 Cl. 6.2/6.3 resistance, web force & interaction
    │   │   │   │   ├── connections/    # EN 1993-1-8 bolts and fillet welds
    │   │   │   │   ├── fire/           # EN 1993-1-2 section factor, reduction, critical temperature
    │   │   │   │   ├── tolerances/     # EN 10034, EN 10279, EN 10056, EN 10210, EN 10219
    │   │   │   │   └── ncci/           # (Class 5) Pan-European NCCI helpers (e.g. SN003a)
    │   │   │   └── assemblies/
    │   │   │       └── <profile>/      # Profile-first CEN steel assemblies
    │   │   │           ├── diagram.svg # One co-located passive SVG shared across profile modules
    │   │   │           ├── inputs.py   # Shared Annotated/TypeAlias input declarations (literals only)
    │   │   │           ├── properties.cso.py
    │   │   │           ├── effective_compression.cso.py
    │   │   │           ├── effective_bending.cso.py
    │   │   │           ├── compression.cso.py
    │   │   │           ├── bending_ltb.cso.py
    │   │   │           ├── shear_web.cso.py
    │   │   │           ├── tension.cso.py
    │   │   │           ├── interaction.cso.py
    │   │   │           ├── beam_check.cso.py
    │   │   │           ├── beam_column_check.cso.py
    │   │   │           └── detailing_fire.cso.py
    │   │   ├── uk/                     # UK National Annex NDPs, NA.2.17 curves, flat sibling UK assemblies
    │   │   │   ├── clauses/            # ndp.py (UK_* Final constants), national_annex.cso.py, ltb_curves.cso.py
    │   │   │   └── assemblies/         # hot_rolled_i, welded_i, pfc, rhs (flat siblings reusing CEN inputs.py & diagram.svg)
    │   │   └── de/                     # DIN EN 1993/NA NDPs (Class 1 scalar overlay — zero duplicated assemblies)
    │   │       └── clauses/            # national_annex.cso.py (body-scoped DE_* Final constants, γ_M1 = 1.1)
    │   └── gen2/                       # Future Second-Generation Eurocode 3 (strictly isolated from gen1)
    │       └── cen/
    ├── en1992/                         # Future Eurocode 2 (concrete)
    │   └── gen1/cen/{clauses,assemblies}/
    ├── en1994/                         # Future Eurocode 4 (composite; may depend on en1992 + en1993)
    │   └── gen1/cen/{clauses,assemblies}/
    └── aisc360/                        # Future US steel standard (isolated ecosystem)
        └── ed2022/us/{clauses,assemblies}/
```

### Python-identifier and keyword-safe paths

Every folder name and `.py` / `.cso.py` module stem under
`library/calculations/` must be a valid Python identifier **and must not be a
Python reserved keyword** (`keyword.kwlist`), because `cso bindings` mirrors
the folder hierarchy as importable Python packages (`_cso_bindings.<path>`).
ISO 3166-1 alpha-2 country codes that collide with Python keywords must append
`_na` — for example:

- Iceland (`is` -> **`is_na`**)
- India (`in` -> **`in_na`**)
- American Samoa (`as` -> **`as_na`**)

### Manifest registration and `projectRoot`

- Report `id` values in [reports.json](reports.json) are stable public
  identifiers (REST URLs, MCP tool IDs, deep links) and remain independent of
  filesystem refactoring.
- Every `.cso.py` module under `standards/en1993/<edition>/cen/clauses/` must
  be registered in [reports.json](reports.json) with `"kind": "shared"` and
  `"group": "Shared · EN 1993"`.
- Every `.cso.py` module under a national overlay
  `standards/en1993/<edition>/<jurisdiction>/{clauses,assemblies}/` must be
  registered in [reports.json](reports.json) with an `id` prefixed by
  `<jurisdiction>-` (stripping `_na` when present, e.g. `uk-`, `de-`, `is-`),
  `"projectRoot": "calculations"`, and `"kind": "shared"` for `<cc>/clauses/`.
- Any calculation importing `_cso_bindings.*`, `core.*`, or `standards.*` must
  set `"projectRoot": "calculations"` in [reports.json](reports.json).

## Four-rank acyclic dependency DAG

[architecture-contract.mjs](scripts/architecture-contract.mjs) declares a
central `STANDARDS` registry and validates every Python import across
`library/calculations/**/*.py` against five strict rules that guarantee a
cycle-free dependency graph:

1. **Core isolation:** `core/**` imports only `core/**` (never `standards/**`).
   Within `core/geometry/`, `sections/` may import `primitives/`, never the
   reverse. `standards/**` may import `core/**`.
2. **Ecosystem isolation:** `stdA.ecosystem === stdB.ecosystem`. Eurocode
   modules (`eurocode`) never import US code modules (`us`) and vice versa.
3. **Edition isolation:** Within Eurocodes (and within any single standard),
   `edA === edB`. `gen1` never imports `gen2`, and `gen2` never imports `gen1`.
4. **Jurisdiction monotonicity:** The ecosystem base jurisdiction (`cen` for
   Eurocodes, `us` for US codes) never imports a national overlay (`<cc>`). A
   national overlay `<cc1>` may import only the base jurisdiction (`cen`) or
   itself (`<cc1>`), never another country overlay (`<cc2>`).
5. **Standard tier & layer rank:** Cross-standard imports are permitted only
   when `stdB` is in `stdA.allowedStandardDeps`, and layer imports must be
   non-increasing (`clauses` = 0, `assemblies` = 1; `clauses/` never imports
   `assemblies/`).

### `STANDARDS` registry

| Standard | Ecosystem | Base jurisdiction | Tier | Allowed upstream standards (`allowedStandardDeps`) |
| --- | --- | --- | --- | --- |
| `en1990` | `eurocode` | `cen` | 0 | *(none)* |
| `en1991` | `eurocode` | `cen` | 1 | `en1990` |
| `en1992`, `en1993`, `en1995`, `en1996`, `en1997`, `en1999` | `eurocode` | `cen` | 2 | `en1990`, `en1991` |
| `en1994` | `eurocode` | `cen` | 3 | `en1990`, `en1991`, `en1992`, `en1993` |
| `en1998` | `eurocode` | `cen` | 3 | `en1990`, `en1991`, `en1992`, `en1993`, `en1994`, `en1995`, `en1996`, `en1997`, `en1999` |
| `asce7` | `us` | `us` | 1 | *(none)* |
| `aisc360`, `aci318` | `us` | `us` | 2 | `asce7` |

## Constants and Option 2A NDP contract

CSO distinguishes fixed physical constants from Nationally Determined
Parameters:

- **Universal physics constants (`typing.Final`):** Fixed material physics
  constants (`E_{st}`, `ν_{st}`, `ρ_{st}`, `α_{th}`) live as
  `typing.Final[Annotated[...]]` declarations in
  `standards/en1993/<edition>/cen/clauses/material/constants.py`. Both clause
  leaf helpers and profile assemblies (including `properties.cso.py`) import
  only the constants they use directly from
  `standards.en1993.<edition>.cen.clauses.material.constants` (setting
  `"projectRoot": "calculations"` in [reports.json](reports.json)). Referenced
  constants materialize lazily once at the lowest common ancestor invocation in
  the `Constants` sub-band and are never exposed as mutable API inputs.
  `cen/clauses/material/elastic_constants.cso.py` remains registered as the
  standalone reference sheet deriving `G_{st} = E_{st} / (2(1 + ν_{st}))`.
- **CEN Nationally Determined Parameters (Option 2A):**
  NDPs (`gamma_m0`, `gamma_m1`, `gamma_m2`, `eta`, `lambda_lt_0`, `beta_lt`,
  `gamma_m1_shell`, `gamma_m2_connections`, `gamma_m3`, `gamma_m3_ser`) are
  **plain numeric parameters with CEN recommended defaults** on CEN
  `calculate()` signatures, typed via pure-CEN bounded `TypeAlias`es in
  `standards/en1993/<edition>/cen/clauses/ndp_types.py` (which contains zero
  `Final` constants). NDPs must **never** be declared as module-level `Final`
  constants in `cen/` because `cso lint`'s `CONSTANT_EXPOSED_AS_INPUT` rule
  (and the compiler's `Final` shadowing rules) forbid exposing or duplicating a
  module-level `Final` constant as a mutable input parameter.
- **National Annex NDP modules (`<jurisdiction>/clauses/national_annex.cso.py`):**
  Each country overlay publishes its official NDP values in
  `standards/<std>/<ed>/<jurisdiction>/clauses/national_annex.cso.py` (using
  body-scoped `Final` declarations or basis-qualified module-level `Final`
  symbols such as `UK_GAMMA_M2` with glyph `γ_{"M2,UK"}` in `uk/clauses/ndp.py`
  so they never collide with CEN parameter names or glyphs). Country flat
  sibling assemblies and client callers pass those numeric NDPs into the CEN
  clauses and assemblies.
- **Leaf-helper purity:** Clause leaf helpers under `cen/clauses/` and profile
  `properties.cso.py` must never call constant-provider modules
  (`elastic_constants`) directly; they accept any required NDP as a plain
  numeric parameter.

## Five Eurocode divergence classes

National Annexes and pan-European guidance diverge from base CEN clauses in
five distinct structural patterns. Each class maps to one placement rule:

| Class | Divergence pattern | Example | Placement & authoring rule |
| --- | --- | --- | --- |
| **Class 1** | Scalar NDP values only (same CEN equations) | `γ_{M0}`, `γ_{M1}`, `γ_{M2}`, `η`, `λ̄_{LT,0}`, `β_{LT}` | Plain numeric inputs with CEN recommended defaults on CEN `calculate()`; country values published in `<cc>/clauses/national_annex.cso.py` (no duplicated assemblies). |
| **Class 2A** | CEN-defined discrete choice with a shared input schema | General vs. rolled/equivalent LTB case (`Cl. 6.3.2.2` vs. `6.3.2.3`), `k_c` method | `typing.Literal[...]` input parameter inside the CEN module. |
| **Class 2B** | CEN-defined alternative methods with disjoint input schemas | Interaction factors `EN 1993-1-1 Annex A` vs. `Annex B` | Peer modules under `cen/clauses/` (for example `interaction_member_annex_a.cso.py` alongside `interaction_member_annex_b.cso.py`). |
| **Class 3** | National rewrite of curves, tables, or equations | UK `NA.2.17` rolled/welded LTB buckling-curve reassignment and `h/b > 3.1` cut-off | National clause under `<cc>/clauses/` plus a flat sibling assembly under `<cc>/assemblies/<profile>/` that composes CEN `clauses/` and reuses the CEN profile's `inputs.py` and `diagram.svg`. |
| **Class 4** | Non-CEN national regulations or advisory notes | UK `AD 351` / German `DASt-Ri 022` | Standalone national modules under `<cc>/assemblies/` (and supporting helpers under `<cc>/clauses/`). |
| **Class 5** | Pan-European Non-Contradictory Complementary Information (NCCI) | Access Steel `SN003a` elastic critical moment `M_{cr}` | Shared module under `cen/clauses/ncci/` with scope/provenance cited in metadata and `text()`. |

## Canonical EN 1993 module interface contract

Every EN 1993 module follows one uniform interface contract across all
profiles:

### Units

| Quantity category | Canonical unit |
| --- | --- |
| Cross-section dimensions, radii, effective lengths | `mm` |
| Area, shear area, effective area | `mm^2` |
| Section moduli (`W_el`, `W_pl`, `W_eff`) | `mm^3` |
| Second moments of area (`I_y`, `I_z`, `I_u`, `I_v`), torsional constant (`I_T`) | `mm^4` |
| Warping constant (`I_w`) | `mm^6` |
| Yield/ultimate strength (`f_y`, `f_u`), elastic moduli (`E`, `G`) | `N/mm^2` |
| Internal elastic critical forces (`N_cr`, etc.) | `N` |
| Design force resistances (`N_c,Rd`, `N_b,Rd`, `V_pl,Rd`, `N_t,Rd`) | `kN` |
| Design moment resistances (`M_c,Rd`, `M_b,Rd`, `M_cr` output when reported) | `kNm` |
| Mass per unit length | `kg/m` |
| Surface area per unit length (`A_m`) | `m^2/m` |
| Fire section factor (`A_m/V`) | `m^-1` |

### Axes and glyphs

- Use strictly **EN 1993-1-1** axes: `y-y` major axis and `z-z` minor axis
  (`u-u` / `v-v` principal axes for angles and asymmetric sections).
- Use EN 1993-1-1 symbols: `I_y`, `I_z`, `i_y`, `i_z`, `W_{el,y}`, `W_{el,z}`,
  `W_{pl,y}`, `W_{pl,z}`, `I_T`, `I_w`, `A_{v,z}` (qualified per
  [authoring.md](../packages/cso-python/src/cso_python/authoring.md#names-notation-and-prose)
  where required).
- Legacy `K`, `S`, `Z` section-property glyphs and `x-x` / `y-y` member axes
  are prohibited.

### Return keys and public surface

Use one uniform short return-key vocabulary across all profiles:

| Return key | Meaning | Unit |
| --- | --- | --- |
| `area` | Gross cross-sectional area | `mm^2` |
| `mass_per_metre` | Mass per unit length | `kg/m` |
| `second_moment_y`, `second_moment_z` | Second moments of area (`_u`, `_v` for principal axes) | `mm^4` |
| `radius_of_gyration_y`, `radius_of_gyration_z` | Radii of gyration (`_u`, `_v` for principal axes) | `mm` |
| `elastic_modulus_y`, `elastic_modulus_z` | Elastic section moduli (`W_{el,y}`, `W_{el,z}`) | `mm^3` |
| `plastic_modulus_y`, `plastic_modulus_z` | Plastic section moduli (`W_{pl,y}`, `W_{pl,z}`) | `mm^3` |
| `torsional_constant` | St Venant torsional constant (`I_T`) | `mm^4` |
| `warping_constant` | Warping constant (`I_w`) | `mm^6` |
| `shear_area_z` | Shear area parallel to web (`A_{v,z}`; `shear_area_y` if applicable) | `mm^2` |
| `web_slenderness_ratio`, `flange_slenderness_ratio` | Flat plate width-to-thickness ratios (`c/t`) | `""` |
| `section_class` | Governing EN 1993-1-1 cross-section class (`int` in `1..4`) | `""` |

- **No redundant class flags:** Expose `section_class` (`1..4`) only; never
  expose `is_class_one..four` `0`/`1` outputs.
- **Clean public return surface:** Return reusable engineering quantities only.
  Keep internal scratch intermediates documented in the calculation body
  without leaking them into the return dictionary.
- **Pure geometry inputs:** Pure geometric modules (`core/geometry/` and
  profile `properties.cso.py`) must not accept fixed material parameters
  (`young_modulus`, `poisson_ratio`, `density`) as mutable inputs. Profile
  `properties.cso.py` imports `STEEL_DENSITY` from
  `standards.en1993.gen1.cen.clauses.material.constants` when computing
  `mass_per_metre`.

## Engineering modeling conventions

- **Rolled I-section warping constant:** Use the exact Vlasov flange warping
  constant `I_w = t_f b^3 (h - t_f)^2 / 24` for rolled I- and H-sections rather
  than the full-`I_z` approximation.
- **Class 4 pure bending:** Follow the explicit EN 1993-1-5 Cl. 4.3(4)
  single-pass procedure for Class 4 pure bending (determining the web stress
  ratio from the effective compression flange and gross web), documented
  concisely in the module's scope `text()`.
- **Lateral-torsional buckling (`M_cr`):** Compute `M_cr` directly per
  EN 1993-1-1 Cl. 6.3.2 elastic critical moment formulations in bending/LTB
  modules. Do not carry legacy UK `U` / `X` shorthand (`buckling_parameter`,
  `torsional_index`) in core `properties.cso.py`.

## Verification and testing policy

Verification is **compile-first and non-duplicative**: confirm that every
authored formula compiles cleanly, passes independent AST verification across
every branch, and renders cleanly without duplicating the calculation's math
flow in tests.

### 1. Primary automated gate (mandatory for every module)

1. **Fresh bindings:** `cso bindings library/calculations --check` passes.
2. **Authoring lint:** `cso lint` passes cleanly on every touched `.cso.py`
   module.
3. **Multi-branch `cso verify`:** Run `cso verify` across a representative
   branch-coverage input matrix exercising every `if`/`else` branch (for
   example Class 1/2/3/4, hot-finished vs. cold-formed, NDP parameter presets,
   pass/fail/not-applicable paths) plus invalid-input cases confirming `bounds`
   and `assert` guards reject cleanly. Core's independent AST verifier checks
   formula consistency and finite numeric results.
4. **Layout & library verifier:** `cso html --check-layout` and
   `node library/scripts/verify-library.mjs` pass cleanly (plus visual PNG
   inspection whenever layout or SVG diagrams change).

### 2. Optional non-duplicative physics invariants

Additional tests are optional and permitted **only** for high-value structural
invariants that do not re-implement calculation formulas or hardcode expected
numerical results:

- **Monotonicity:** `N_{b,Rd}(L_long) <= N_{b,Rd}(L_short)`,
  `M_{b,Rd}(L_long) <= M_{b,Rd}(L_short)`,
  `M_{b,Rd}(C1_high) >= M_{b,Rd}(C1_low)`, `k_{y,theta}` non-increasing in
  temperature, `f_y` non-increasing in thickness.
- **Physical bounds:** `A_eff <= A`, `N_{b,Rd} <= N_{c,Rd}`,
  `M_{b,Rd} <= M_{c,Rd}`, `0 < chi <= 1`, `W_pl >= W_el`, `0 <= rho_V <= 1`.
- **Symmetry / degenerate limits:** `RHS(h = b) == SHS(h)`,
  `EHS(a = b) == CHS`, `unequal_angle(h = b) == equal_leg_angle(h)`.

Do **not** write tests that duplicate the authored math flow or assert
hardcoded numerical outputs computed from the same formulas.

### 3. Formal CLI `reference.json` (strictly optional)

Bind a `reference.json` file only when citing a genuine external published
worked benchmark (never self-retyped math) in compliance with
[LEGAL.md](LEGAL.md).

## Automated contract guardrails

[verify-library.mjs](scripts/verify-library.mjs) (via
[architecture-contract.mjs](scripts/architecture-contract.mjs)) enforces the
architecture contract automatically alongside manifest validation and branding
hygiene:

- **Path & taxonomy rules:** Enforces valid Python identifiers, rejects all
  Python 3 keywords (`is`, `in`, `as`, `for`, `def`, etc.) in every folder and
  module stem, restricts top-level `calculations/` directories to `core/` and
  `standards/`, requires registered `STANDARDS` folders, and enforces
  `clauses/` / `assemblies/` layer folders.
- **4-rank acyclic DAG:** Parses every `.py` and `.cso.py` import under
  `calculations/` and enforces core isolation (`sections -> primitives` only),
  ecosystem isolation, edition isolation (`gen1` vs. `gen2`), jurisdiction
  monotonicity (`cen` never imports `<cc>`; `<cc1>` never imports `<cc2>`),
  and standard tier + layer rank (`clauses/` never imports `assemblies/`).
- **CEN citation hygiene (zero allowlist):** Rejects national standard prefixes,
  national annex citations, and country-specific identifiers (`BS EN`, `DIN EN`,
  `NF EN`, `NEN EN`, `BS 4-1`, `BS 5950`, `UK NA`, `DIN NA`, `NF NA`, `NA.2.`,
  `NationalAnnex`, `national_annex`, `AD 351`, `DASt`, `CNC2M`) across all
  `core/` and `standards/**/cen/` source files and matching
  [reports.json](reports.json) entries (`id`, `title`, `description`, `group`,
  `standards`, `tags`).
- **EN 1993 national overlays (`standards/en1993/<edition>/<jurisdiction>/{clauses,assemblies}/`):**
  Requires [reports.json](reports.json) registration with `<jurisdiction>-` ID
  prefix, `"projectRoot": "calculations"`, and `"kind": "shared"` on
  `<jurisdiction>/clauses/`, while allowing `<jurisdiction>/assemblies/` to
  reuse CEN `inputs.py` and `diagram.svg` cleanly.
- **EN 1993 CEN clauses (`standards/en1993/<edition>/cen/clauses/`):** Requires
  `reports.json` registration with `"kind": "shared"` and
  `"group": "Shared · EN 1993"` (plus `"projectRoot": "calculations"` when
  importing `_cso_bindings` / `core` / `standards`), blocks leaf helpers from
  calling constant-provider modules directly, and rejects `is_class_one..four`
  flags.
- **EN 1993 CEN assemblies (`standards/en1993/<edition>/cen/assemblies/<profile>/`):**
  Requires co-located `diagram.svg` and `inputs.py`, `reports.json`
  registration, zero legacy `K`/`S`/`Z`/`x-x` glyphs or `is_class_one..four`
  flags, pure geometric `properties.cso.py` inputs (no `young_modulus`,
  `poisson_ratio`, or `density`, and no constant-provider imports), and
  canonical `properties.cso.py` return keys (`area`, `mass_per_metre`, and no
  legacy property keys).
- **Prose subscript hygiene:** Rejects unbraced non-ASCII/non-Greek subscripts
  inside `text()` across all `.cso.py` files.
