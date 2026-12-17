# Frozen OG CalculationSourceObject fixtures

These 52 JSON files are immutable regression baselines normalized from the
original `EnjcWorkspace` -> `CalculationSourceObject` (`schemaVersion: "1.0.0"`)
exports recorded at commit `92230c1dd03b03d789c2e3e15fcaa9b1d4162de3`
(`owner: Viktar Beliakou`).

Do not edit any numbered JSON file by hand. When regenerating, rerun
`../../scripts/freeze-og-cso.mjs` against the immutable upstream assets directory
and verify with `node library/scripts/verify-library.mjs`.

## Deterministic transforms applied

Every file passes `CalculationSourceObjectSchema.parse`,
`createSheetFromCalculationSourceObject` (zero unresolved references, zero
unsupported functions), `createPythonFromSheetDocument`, and exact AST replay
against every stored `valueTree.result` at `1e-12` relative tolerance.

1. `prune-detached-items`: Empties `detachedItems` after verifying zero reachable
   formulas reference any detached symbol (removes 558 archived symbols and 135
   non-symbol items across the 52 files).
2. `prune-unreachable-sections`: Keeps only sections reachable from
   `rootSectionIds` (removes 45 unreachable sections).
3. `prune-unreachable-value-tree-nodes`: Keeps only AST nodes reachable from each
   symbol's `valueTree.rootKey` (removes 1 dead empty-literal node `key: "40"` in
   `#12`).
4. `tag-unsafe-integer-float`: Adds `numericKind: "float"` to integer-valued
   numbers outside JavaScript's exact safe integer range (`|value| > 2^53 - 1`)
   that predate CSO 1.2.0 numeric-kind evidence (35 nodes across 8 files).
5. `scope-duplicate-glyphs`: Adds `notationScope: "x-axis"` (`wsy5080e7861a`) and
   `notationScope: "y-axis"` (`wsy1205120995`) on the two `Z_web` symbols in `#12`
   to match `examples/section-properties/unequal_tapered_i_beam/calculate.cso.py`.

Each file is serialized as compact single-line UTF-8 JSON with a trailing newline
(5.25 MiB total vs. 20.08 MiB raw) and records `source.metadata.frozenProvenance`
linking back to its original SHA-256 and `template-workspaces` SHA-256.
`frozen-hashes.json` locks every original and frozen byte hash.

## Preserved upstream quirks

Titles, descriptions, and formulas are kept verbatim inside the frozen
snapshots so they stay faithful differential baselines. Fix these in authored
`.cso.py` calculations, not here:

- `#05` (`circle`): `C_y` description reads `"Distance to centroid (x-axis)"`.
- `#12` (`unequal-tapered-i-beam`): retains the four geometric formula errors
  documented in `examples/section-properties/README.md`.
- `#45` (`pure-bending-effective-section-properties` / hot-formed I-sections):
  primary root section is titled `"Effective Section Properties - Compression"`.
- `#52` (`pure-bending-effective-section-properties` / tees split from
  I-section): section title includes `"(WIP)"`.
