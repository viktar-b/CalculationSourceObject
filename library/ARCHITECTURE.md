# Calculation Library Architecture & EN 1993 Module Contract

This document defines the scaling architecture, canonical EN 1993 module
interface contract, verification policy, and automated guardrails for
`@cs-object/library` (`library/`).

- For `.cso.py` language rules, annotations, bindings, and layout requirements,
  follow [authoring.md](../packages/cso-python/src/cso_python/authoring.md) (do
  not duplicate language rules here).
- For licensing, engineering responsibility, non-affiliation, and clean-room
  provenance rules, follow [LEGAL.md](LEGAL.md).
- For package/workspace isolation boundaries, see
  [ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md).

## Authoritative target specification

`@cs-object/library` scales as composable, verifiable `.cso.py` engineering
modules — not a static table-lookup clone.

- **Design standards:** Eurocode 3 (`EN 1993-1-1`, `EN 1993-1-5`,
  `EN 1993-1-6`, `EN 1993-1-8`, `EN 1993-1-2`) with configurable National Annex
  parameters (**UK NA default**, **CEN recommended** supported).
- **Product standards:** European structural steel product standards
  (`EN 10025`, `EN 10210`, `EN 10219`, `EN 10365`, `EN 10056-1`).
- **Out of scope:** Legacy **BS 5950** methods, axes, and notation are
  explicitly out of scope.

## Three-layer decomposition

All calculations live under `library/calculations/` (the binding generation
root). Every folder and `.cso.py` module stem must be a valid Python identifier.
Dependencies flow strictly downward (`Layer C -> Layer B -> Layer A`).

```text
library/calculations/
├── shared/
│   ├── geometry/
│   │   └── sections/             # Layer A: pure 2D shapes (zero material/code assumptions)
│   └── en1993/                   # Layer B: profile-agnostic EN 1993 clauses & constants
│       ├── national_annex.cso.py # UK NA default, CEN recommended (with sibling annexes.py)
│       ├── material/             # yield_strength, hollow_section_strength, elastic_constants, grades.py
│       ├── plates/               # EN 1993-1-5 internal/outstand plate reduction
│       ├── classification/       # EN 1993-1-1 Table 5.2 element classifiers
│       ├── buckling/             # EN 1993-1-1 Perry-Robertson & LTB curves
│       ├── resistance/           # EN 1993-1-1 Cl. 6.2/6.3 resistance & interaction helpers
│       ├── connections/          # EN 1993-1-8 bolts, welds, bearing
│       └── fire/                 # EN 1993-1-2 elevated-temperature reduction & section factor
└── steel/
    └── en1993/
        └── <profile>/            # Layer C: profile-first steel assemblies
            ├── diagram.svg       # One co-located passive SVG shared across profile modules
            ├── inputs.py         # Shared Annotated/TypeAlias input declarations (literals only)
            ├── properties.cso.py
            ├── effective_compression.cso.py
            ├── effective_bending.cso.py
            ├── compression.cso.py
            ├── bending_ltb.cso.py
            └── member_check.cso.py
```

- **Layer A (`shared/geometry/sections/`):** Pure generic 2D cross-section
  shapes with zero material or design-code assumptions and zero imports from
  `shared/en1993/` or `steel/`.
- **Layer B (`shared/en1993/`):** Profile-agnostic Eurocode 3 clauses,
  reductions, and constant providers. May import only sibling `shared/` modules
  (never `steel/`). Every `.cso.py` module under `shared/en1993/` must be
  registered in [reports.json](reports.json) with `"kind": "shared"` and
  `"group": "Shared · EN 1993"`.
- **Layer C (`steel/en1993/<profile>/`):** Profile-first steel assemblies (for
  example `rolled_i`, `pfc`, `equal_leg_angle`, `back_to_back_equal_angles`,
  `tee_split_from_i`, `chs`, `shs`, `rhs`, `ehs`, `welded_i`). Each profile
  folder owns one co-located passive `diagram.svg` (following
  [metadata-and-layout.md](../packages/cso-python/src/cso_python/authoring/references/metadata-and-layout.md#diagrams-passive-svg)),
  one shared `inputs.py` containing literal `TypeAlias` definitions with no
  runtime side effects, and thin composable `.cso.py` modules. Any module
  importing `_cso_bindings.*` or `shared.*` sets `"projectRoot": "calculations"`
  in [reports.json](reports.json).

> **Migration note:** Existing pre-migration category folders under
> `steel/en1993/` (`sections/`, `summaries/`, `effective_compression/`,
> `effective_bending/`, `capacity_compression/`) are being migrated
> incrementally into profile-first `steel/en1993/<profile>/` folders.

## Canonical EN 1993 module interface contract

Every migrated or newly authored EN 1993 module follows one uniform interface
contract across all profiles:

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

- **No redundant class flags:** Drop `is_class_one`, `is_class_two`,
  `is_class_three`, and `is_class_four` `0`/`1` outputs. Expose `section_class`
  (`1..4`) only.
- **Clean public return surface:** Return reusable engineering quantities only.
  Keep internal scratch intermediates (fillet sub-areas, partial inertia
  terms, candidate piecewise branches) documented in the calculation body
  without leaking them into the return dictionary.
- **Pure geometry inputs:** Pure geometric modules (Layer A and profile
  `properties.cso.py`) must not accept fixed material parameters such as
  `young_modulus`, `poisson_ratio`, or `density` as mutable inputs. Layer C
  `properties.cso.py` imports `STEEL_DENSITY` from
  `shared.en1993.material.constants` when computing `mass_per_metre`.

## Constants and National Annex discipline

- **Fixed code constants (`typing.Final`):** Define fixed Eurocode 3 / EN
  1991-1-1 structural steel constants (`E_{st}`, `ν_{st}`, `ρ_{st}`, `α_{th}`)
  as `typing.Final[Annotated[...]]` declarations in
  `shared/en1993/material/constants.py`. Both Layer B leaf helpers and Layer C
  modules (including `properties.cso.py`) import only the constants they use
  directly from `shared.en1993.material.constants` (setting
  `"projectRoot": "calculations"` in [reports.json](reports.json)). Referenced
  constants materialize lazily once at the lowest common ancestor invocation in
  the `Constants` sub-band and are never exposed as mutable API inputs.
  `shared/en1993/material/elastic_constants.cso.py` imports `.constants` and
  remains registered as the standalone reference report deriving
  `G_{st} = E_{st} / (2(1 + ν_{st}))`.
- **Parameterized National Annex factors:** Nationally Determined Parameters
  live in `shared/en1993/national_annex.cso.py` (with sibling
  `shared/en1993/annexes.py`; `gamma_M0`, `gamma_M1`, `gamma_M2`, LTB factors,
  etc.; UK NA default, CEN recommended supported). Top-level or owning Layer C
  calculations call `national_annex` once and pass the resulting numeric values
  down as plain parameters to leaf helpers. Leaf helpers under `shared/en1993/`
  and Layer C `properties.cso.py` must not call `_cso_bindings` constant
  providers (`elastic_constants` or `national_annex`) directly.
- Register every `shared/en1993/` `.cso.py` module in
  [reports.json](reports.json) with `"kind": "shared"` and
  `"group": "Shared · EN 1993"`.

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
   example Class 1/2/3/4, hot-finished vs. cold-formed, UK NA vs. CEN NA,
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

- **Layer boundaries:** Blocks upward imports from `shared/` into `steel/` and
  from `shared/geometry/` into `shared/en1993/`, and enforces valid Python
  identifier paths under `calculations/`.
- **Layer B (`shared/en1993/`):** Requires every `.cso.py` module to be
  registered in [reports.json](reports.json) as `"kind": "shared"`,
  `"group": "Shared · EN 1993"` (with `"projectRoot": "calculations"` when
  importing `_cso_bindings.*`), blocks leaf helpers from directly importing
  constant-provider modules, and prohibits legacy BS 5950 references or
  `is_class_one..four` flags.
- **Layer C profile-first (`steel/en1993/<profile>/`):** Activates
  automatically for every profile folder outside the legacy pre-migration
  category directories, enforcing co-located `diagram.svg` and `inputs.py`,
  `reports.json` registration (with `"projectRoot": "calculations"` when
  importing `_cso_bindings.*`), zero legacy BS 5950 glyphs or
  `is_class_one..four` flags, pure geometric `properties.cso.py` inputs (no
  `young_modulus`/`poisson_ratio` and no constant-provider imports), and
  canonical `properties.cso.py` return keys.
