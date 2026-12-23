# Section Catalog Data Provenance

This directory (`library/catalog/`) contains a clean-room nominal geometric
designation catalog for standard European and UK structural steel sections and
metric structural bolts, distributed under the repository's root
[Apache License 2.0](../../LICENSE).

## Scope and licensing

- **Clean-room authoring:** Every dataset file in `library/catalog/data/` is
  authored cleanly from publicly published standard nominal designation
  geometries under Apache-2.0.
- **No third-party derived tables:** This catalog stores **only** nominal
  cross-section geometric designation inputs (such as overall depth, width, web
  thickness, flange thickness, root radius, toe radius, outside diameter, wall
  thickness, manufacturing process code, and ISO metric bolt nominal geometry)
  mapped directly to `@cs-object/library` `.cso.py` input parameter names.
- **No pre-calculated properties or resistances:** Cross-section areas, second
  moments of area, section moduli, torsional/warping constants, section
  classifications, and Eurocode 3 design resistances are **never** stored in
  this catalog. All properties and resistances are computed live and verified by
  the `.cso.py` calculation modules in `library/calculations/`.
- **No commercial metadata:** This catalog contains zero commercial stock
  availability flags, mill or supplier codes, pricing, or proprietary extras.

## Governing product standards (nominal geometries)

Standard identifiers below name the public geometric product standards for the
listed nominal designations only and do not reproduce copyrighted standards
text or imply affiliation with any standards body (see
[`library/LEGAL.md`](../LEGAL.md)):

| Series          | Description                                                        | Governing product standard(s)               | Layer C profile    |
| --------------- | ------------------------------------------------------------------ | ------------------------------------------- | ------------------ |
| `ub`            | Universal Beams (UB)                                               | BS EN 10365 / BS 4-1                        | `hot_rolled_i`     |
| `uc`            | Universal Columns (UC)                                             | BS EN 10365 / BS 4-1                        | `hot_rolled_i`     |
| `ubp`           | Universal Bearing Piles (UBP)                                      | BS EN 10365 / BS 4-1                        | `hot_rolled_i`     |
| `ipe`           | European I-beams (IPE)                                             | BS EN 10365                                 | `hot_rolled_i`     |
| `hea`           | European wide-flange H-sections (HEA)                              | BS EN 10365                                 | `hot_rolled_i`     |
| `heb`           | European wide-flange H-sections (HEB)                              | BS EN 10365                                 | `hot_rolled_i`     |
| `pfc`           | Parallel Flange Channels (PFC)                                     | BS EN 10365 / BS 4-1                        | `pfc`              |
| `equal_angle`   | Equal Leg Angles                                                   | BS EN 10056-1                               | `equal_leg_angle`  |
| `unequal_angle` | Unequal Leg Angles                                                 | BS EN 10056-1                               | `unequal_angle`    |
| `tee_ub`        | Structural Tees split from UB (derived from `ub`, `h_tee = h / 2`) | BS 4-1                                      | `tee_split_from_i` |
| `tee_uc`        | Structural Tees split from UC (derived from `uc`, `h_tee = h / 2`) | BS 4-1                                      | `tee_split_from_i` |
| `chs_hf`        | Hot-finished Circular Hollow Sections (CHS)                        | BS EN 10210-2                               | `chs`              |
| `chs_cf`        | Cold-formed Circular Hollow Sections (CHS)                         | BS EN 10219-2                               | `chs`              |
| `shs_hf`        | Hot-finished Square Hollow Sections (SHS)                          | BS EN 10210-2                               | `shs`              |
| `shs_cf`        | Cold-formed Square Hollow Sections (SHS)                           | BS EN 10219-2                               | `shs`              |
| `rhs_hf`        | Hot-finished Rectangular Hollow Sections (RHS)                     | BS EN 10210-2                               | `rhs`              |
| `rhs_cf`        | Cold-formed Rectangular Hollow Sections (RHS)                      | BS EN 10219-2                               | `rhs`              |
| `ehs_hf`        | Hot-finished Elliptical Hollow Sections (EHS)                      | BS EN 10210-2                               | `ehs`              |
| `iso_bolts`     | ISO metric structural bolt geometry presets (M12–M36)              | ISO 4014 / ISO 4017 / ISO 898-1 / EN 1090-2 | `bolts`            |

## Engineering responsibility

Nominal dimensions in this catalog are provided "AS IS" under Apache-2.0
without warranty. Engineers must verify actual rolled tolerances, current
product standard editions, and applicable National Annex rules before design,
fabrication, or construction use.
