# Legal, Non-Affiliation, and IP Provenance

This document defines the licensing, engineering responsibility, non-affiliation,
and clean-room data-provenance rules governing `@cs-object/library` (`library/`).

## License and warranty

`@cs-object/library` is distributed under the repository's root
[Apache License 2.0](../LICENSE).

In accordance with **Sections 7 and 8** of the Apache License 2.0, all
calculations, scripts, fixtures, diagrams, and documentation are provided on an
**"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND**, either express
or implied (including, without limitation, warranties of title,
non-infringement, merchantability, or fitness for a particular purpose). In no
event shall the licensor or any contributor be liable for any direct, indirect,
special, incidental, or consequential damages arising from the use of, or
inability to use, this library.

## Engineering responsibility

CalculationSourceObject separates verification into **three distinct judgments**
that must never be conflated:

1. **Source-to-document consistency (`cso verify`, `--check-layout`):**
   Confirms only that the generated report faithfully reflects the executed
   Python formulas and renders without layout defects.
2. **Independent numerical agreement (`reference.json`):**
   Compares outputs against expected values established independently of the
   calculation execution under test.
3. **Human engineering approval:**
   Always required before any result is used in design, fabrication, or
   construction. Automated verification and reference agreement do **not**
   constitute design certification or engineering sign-off.

A qualified structural engineer remains solely responsible for validating
inputs, structural idealizations, load combinations, boundary conditions,
applicable National Annex parameters, and final outputs before relying on any
calculation in engineering practice.

## Non-affiliation and trademarks

`@cs-object/library` is an independent open-source implementation of publicly
published structural mechanics and design standards. It is **not affiliated
with, endorsed by, sponsored by, or produced by** any of the following
organizations:

- The Steel Construction Institute (SCI)
- Steel for Life
- British Constructional Steelwork Association (BCSA)
- British Standards Institution (BSI)
- European Committee for Standardization (CEN)

All third-party organizational names, publication titles, and trademarks remain
the property of their respective owners. Any mention of third-party names or
publications in this file is strictly nominative to state non-affiliation and
contributor prohibitions.

## Clean-room authoring and data-provenance rules

All contributions to `library/` must adhere to the following clean-room and
provenance rules:

1. **Original clean-room authoring:**
   Author all `.cso.py` formulas, symbol descriptions, scope notes, and passive
   SVG diagrams originally from first principles and publicly established
   engineering methods. Never copy-paste explanatory prose, worked-example
   wording, source code, or illustrations from copyrighted publications (such
   as SCI P363 or SCI P202) or BSI/CEN standard PDFs.
2. **Zero scraping and UK/EU database-right compliance:**
   Never scrape, extract, convert, or redistribute third-party tabulated
   databases (including `steelforlifebluebook.co.uk` XML, HTML, or Excel
   exports) or curated commercial market metadata (such as stock availability
   flags, mill/supplier designations, or proprietary extras lists) for section
   catalogs or `reference.json` fixtures. Contributions must respect statutory
   database rights, including the UK Copyright and Rights in Databases
   Regulations 1997 and EU Directive 96/9/EC.
3. **Section catalogs and external datasets:**
   Keep any future section-dimension catalogs in a dedicated data layer
   separate from `.cso.py` formula modules. Every catalog dataset must carry
   explicit provenance documentation and originate from an Apache-2.0-compatible
   source and license.
4. **Independent verification fixtures (`reference.json`):**
   Expected numerical values in `reference.json` must come from independent
   analytical or symbolic derivations, first-principles numerical checks, or
   open worked derivations — never copied from third-party commercial design
   tables or proprietary calculation software.
5. **Immutable regression baselines (`library/fixtures/og-cso/`):**
   The 52 numbered JSON files under [`fixtures/og-cso/`](fixtures/og-cso/README.md)
   are frozen internal schema and AST regression snapshots normalized from the
   author's prior workspace (`EnjcWorkspace` -> `CalculationSourceObject`
   `1.0.0`). They exist solely to test schema parsing, notation validation,
   Python export, and AST replay; they are **not** published engineering tables,
   commercial datasets, or user-facing reports.

## Standards citations

Standard identifiers referenced in calculation metadata, descriptions, and
comments (for example `BS EN 1993-1-1`, `BS EN 1993-1-5`,
`BS EN 1993-1-6:2007`, `BS EN 10365`, `BS EN 10210-2`, `BS EN 10219-2:2006`,
`BS EN 10056-1`, `BS 4-1`, and `BS EN 10025-2/-3/-4`) identify the governing
engineering method only.

Citing a standard does not reproduce its text or grant any rights to copyrighted
BSI, CEN, or national standards documents. Engineers must hold and consult the
authoritative current editions of the relevant standards and applicable
National Annexes.
