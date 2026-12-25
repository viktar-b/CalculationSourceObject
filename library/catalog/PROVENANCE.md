# Section Catalog Data Provenance

This directory (`library/catalog/`) contains a clean-room nominal geometric
designation catalog for European (EN) structural steel cross-sections (catalog
`en`, 20 series, 975 designations), distributed under the repository's root
[Apache License 2.0](../../LICENSE).

## Scope and licensing

- **Clean-room authoring:** Every dataset file in `library/catalog/data/en/` is
  authored cleanly from publicly published European (EN) product standard
  nominal designation geometries under Apache-2.0.
- **No third-party derived tables:** This catalog stores **only** nominal
  cross-section geometric designation inputs (overall depth, width, web
  thickness, flange thickness, root radius, toe radius, outside diameter, wall
  thickness, and manufacturing process code) mapped directly to
  `@cs-object/library` `.cso.py` input parameter names.
- **No pre-calculated properties or resistances:** Cross-section areas, second
  moments of area, section moduli, torsional/warping constants, section
  classifications, and Eurocode 3 design resistances are **never** stored in
  this catalog. All properties and resistances are computed live and verified by
  the `.cso.py` calculation modules in `library/calculations/`.
- **No commercial metadata:** This catalog contains zero commercial stock
  availability flags, mill or supplier codes, pricing, or proprietary extras.

## Governing product standards (nominal geometries)

Standard identifiers below name the public European geometric product standards
for the listed nominal designations only and do not reproduce copyrighted
standards text or imply affiliation with any standards body (see
[`library/LEGAL.md`](../LEGAL.md)):

| Catalog | Series          | Description                                                        | Governing product standard | Regions    | Assembly shape     |
| ------- | --------------- | ------------------------------------------------------------------ | -------------------------- | ---------- | ------------------ |
| `en`    | `ipe`           | European I-beams (IPE 80–600)                                      | EN 10365                   | `eu`       | `hot_rolled_i`     |
| `en`    | `hea`           | European light wide-flange H-sections (HEA 100–600)                | EN 10365                   | `eu`       | `hot_rolled_i`     |
| `en`    | `heb`           | European medium wide-flange H-sections (HEB 100–600)               | EN 10365                   | `eu`       | `hot_rolled_i`     |
| `en`    | `hem`           | European heavy wide-flange H-sections (HEM 100–600)                | EN 10365                   | `eu`       | `hot_rolled_i`     |
| `en`    | `upe`           | European Parallel Flange Channels (UPE 80–400)                     | EN 10365                   | `eu`       | `pfc`              |
| `en`    | `ub`            | Universal Beams (UB, 127x76–1016x305)                              | EN 10365                   | `uk`, `eu` | `hot_rolled_i`     |
| `en`    | `uc`            | Universal Columns (UC, 152x152–356x406)                            | EN 10365                   | `uk`, `eu` | `hot_rolled_i`     |
| `en`    | `ubp`           | Universal Bearing Piles (UBP, 203x203–356x368)                     | EN 10365                   | `uk`, `eu` | `hot_rolled_i`     |
| `en`    | `pfc`           | Parallel Flange Channels (PFC, 100x50–430x100)                     | EN 10365                   | `uk`, `eu` | `pfc`              |
| `en`    | `tee_ub`        | Structural Tees split from UB (derived from `ub`, `h_tee = h / 2`) | EN 10365 (split from UB)   | `uk`, `eu` | `tee_split_from_i` |
| `en`    | `tee_uc`        | Structural Tees split from UC (derived from `uc`, `h_tee = h / 2`) | EN 10365 (split from UC)   | `uk`, `eu` | `tee_split_from_i` |
| `en`    | `chs_hf`        | Hot-finished Circular Hollow Sections (CHS)                        | EN 10210-2                 | `eu`, `uk` | `chs`              |
| `en`    | `chs_cf`        | Cold-formed Circular Hollow Sections (CHS)                         | EN 10219-2                 | `eu`, `uk` | `chs`              |
| `en`    | `shs_hf`        | Hot-finished Square Hollow Sections (SHS)                          | EN 10210-2                 | `eu`, `uk` | `shs`              |
| `en`    | `shs_cf`        | Cold-formed Square Hollow Sections (SHS)                           | EN 10219-2                 | `eu`, `uk` | `shs`              |
| `en`    | `rhs_hf`        | Hot-finished Rectangular Hollow Sections (RHS)                     | EN 10210-2                 | `eu`, `uk` | `rhs`              |
| `en`    | `rhs_cf`        | Cold-formed Rectangular Hollow Sections (RHS)                      | EN 10219-2                 | `eu`, `uk` | `rhs`              |
| `en`    | `ehs_hf`        | Hot-finished Elliptical Hollow Sections (EHS)                      | EN 10210-2                 | `eu`, `uk` | `ehs`              |
| `en`    | `equal_angle`   | Equal Leg Angles (20x20–200x200)                                   | EN 10056-1                 | `eu`, `uk` | `equal_leg_angle`  |
| `en`    | `unequal_angle` | Unequal Leg Angles (60x30–200x150)                                 | EN 10056-1                 | `eu`, `uk` | `unequal_angle`    |

## Engineering responsibility

Nominal dimensions in this catalog are provided "AS IS" under Apache-2.0
without warranty. Engineers must verify actual rolled tolerances, current
product standard editions, and applicable National Annex rules before design,
fabrication, or construction use.
