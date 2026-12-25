# Calculation library

`@cs-object/library` is the maintained CalculationSourceObject workspace (`library/`) containing 132 runnable `.cso.py` calculations, a browser workbench, a public REST API, a Streamable HTTP MCP server, and clean-room EN 1993 Explanatory Notes. Nothing in `packages/` or `apps/demo` may import directly from `library/` (see [ADR-0001](../docs/adr/0001-package-ownership-and-cso-handoff.md)).

- **Architecture and module contract:** Read [ARCHITECTURE.md](ARCHITECTURE.md) for the three-layer layout (`shared/geometry/`, `shared/en1993/`, `steel/en1993/<profile>/`), canonical EN 1993 units, glyphs, return keys, constant discipline, and compile-first verification policy.
- **Legal, non-affiliation, and provenance:** Read [LEGAL.md](LEGAL.md) before using or contributing to `@cs-object/library`. Calculations are provided under [Apache-2.0](../LICENSE) ("AS IS", no warranty), require qualified structural engineer sign-off, and must be authored clean-room.
- **Analytical reference benchmarks:** Read [references/README.md](references/README.md) for the closed-form first-principles derivations behind the bound `reference.json` fixtures.

## Three-layer workspace structure

Dependencies flow strictly downward (`Layer C -> Layer B -> Layer A`). Every folder and `.cso.py` stem under `library/calculations/` is a valid Python identifier.

```text
library/
├── README.md                      # This overview
├── ARCHITECTURE.md                # Three-layer architecture, canonical EN 1993 contract, and testing policy
├── LEGAL.md                       # License, engineering responsibility, non-affiliation, and clean-room provenance
├── reports.json                   # Single-source ReportManifestSchema manifest (132 runnable reports)
├── references/                    # Clean-room analytical reference.json fixtures and closed-form derivations
├── api/                           # Hosted REST API (/api/v1/*), MCP server (/mcp), and Explanatory Notes (/notes)
│   ├── gateway.ts                 # Versioned REST API gateway
│   ├── mcp.ts                     # Streamable HTTP MCP server (tools + cso://catalog, cso://docs, cso://notes)
│   ├── site.ts                    # HTML and Accept: text/markdown pages (/, /notes, /notes.md, /docs, /llms.txt)
│   └── _lib/                      # Explanatory Notes, OpenAPI 3.1, agent discovery, manifest, and runtime helpers
├── scripts/
│   ├── architecture-contract.mjs  # Three-layer and profile-first EN 1993 contract guardrails
│   ├── build-vercel.mjs           # Hosted bundle builder (bindings, definitions, prerendered HTML)
│   ├── lib-runner-utils.mjs       # Shared CLI, concurrency, and file-walking helpers
│   ├── test-library.mjs           # Multi-branch compile/verify, guard-rejection, and physics-invariant runner
│   └── verify-library.mjs         # Parallel verifier (manifest, branding, contract, bindings, references, layout)
├── tests/                         # Declarative *.cases.json branch, rejection, and invariant suites
└── calculations/                  # Binding generation root: `cso bindings library/calculations`
    ├── shared/                    # Layer A and Layer B reusable building blocks (44 shared reports)
    │   ├── geometry/              # Layer A: pure 2D shapes (zero material or design-code assumptions)
    │   │   ├── primitives/        # fillet_pna, angle_toe_strip (2 modules)
    │   │   └── sections/          # Pure 2D profiles independent of any design code (19 shapes)
    │   └── en1993/                # Layer B: profile-agnostic Eurocode 3 clauses and constants (23 modules)
    │       ├── national_annex.cso.py  # UK NA (default) and CEN recommended factors
    │       ├── material/          # elastic_constants, yield_strength, hollow_section_strength, weld_correlation
    │       ├── plates/            # EN 1993-1-5 internal and outstand compression element reductions
    │       ├── buckling/          # Perry-Robertson, flexural, torsional-flexural, M_cr, and LTB curves
    │       ├── resistance/        # Bending, shear, transverse web force, tension, cross-section & member interaction
    │       ├── connections/       # EN 1993-1-8 non-preloaded bolts, preloaded HSFG bolts, and fillet welds
    │       └── fire/              # EN 1993-1-2 section factors (A_m/V) and elevated-temperature reductions
    └── steel/
        └── en1993/                # Layer C: 12 profile-first Eurocode 3 folders (88 profile reports)
            ├── hot_rolled_i/      # Properties, Class 4 eff., compression, bending/LTB, shear, tension, interaction, checks
            ├── welded_i/          # Doubly symmetric welded I-sections (full suite)
            ├── pfc/               # Parallel flange channels (including web-connected compression)
            ├── chs/               # Circular hollow sections (including EN 1993-1-6 Annex D shells)
            ├── shs/               # Square hollow sections (EN 10210-2 and EN 10219-2 corners)
            ├── rhs/               # Rectangular hollow sections (EN 10210-2 and EN 10219-2 corners)
            ├── ehs/               # Elliptical hollow sections (Chan & Gardner equivalent diameter)
            ├── equal_leg_angle/   # Equal leg angles (including Annex BB.1.2 struts & Cl. 3.10.3 tension)
            ├── unequal_angle/     # Unequal leg angles (including Annex BB.1.2 struts & Cl. 3.10.3 tension)
            ├── back_to_back_equal_angles/    # Closely spaced back-to-back equal angles
            ├── back_to_back_unequal_angles/  # Closely spaced back-to-back unequal angles
            └── tee_split_from_i/  # Structural tees split from rolled I-sections
```

### Catalog inventory

`library/reports.json` registers **132** runnable calculations (`44` shared primitives and `88` profile-first EN 1993 reports):

| Catalog group | Reports | Kind |
| --- | --- | --- |
| `Shared · EN 1993` | 23 | `shared` |
| `Shared · Geometry` | 21 | `shared` |
| `EN 1993 · Sections` | 12 | `report` |
| `EN 1993 · Effective Compression` | 12 | `report` |
| `EN 1993 · Compression Capacity` | 15 | `report` |
| `EN 1993 · Effective Bending` | 9 | `report` |
| `EN 1993 · Bending & LTB` | 7 | `report` |
| `EN 1993 · Summaries` | 1 | `report` |
| `EN 1993 · Shear & Web Force` | 6 | `report` |
| `EN 1993 · Tension Capacity` | 8 | `report` |
| `EN 1993 · Combined Interaction` | 6 | `report` |
| `EN 1993 · Member Design Checks` | 12 | `report` |

Regenerate the live report count and group breakdown from `library/reports.json`:

```sh
node -e '
const reports = JSON.parse(require("node:fs").readFileSync("library/reports.json", "utf8"));
const groups = Object.entries(reports.reduce((acc, r) => ((acc[r.group] = (acc[r.group] || 0) + 1), acc), {}));
console.log("Total:", reports.length, Object.fromEntries(groups));
'
```

### Placement rules

1. Place a module under `shared/` when two or more profiles or themes reuse it without profile-specific assumptions (`shared/geometry/` for pure 2D shapes, `shared/en1993/` for Eurocode 3 clauses).
2. Keep every folder and `.cso.py` filename under `library/calculations/` a valid Python identifier per [authoring.md](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).
3. Set `"projectRoot": "calculations"` in `reports.json` whenever a module imports `_cso_bindings.*` or `shared.*`.
4. Store one co-located passive `diagram.svg` and one `inputs.py` in each `steel/en1993/<profile>/` folder following [metadata-and-layout.md](../packages/cso-python/src/cso_python/authoring/references/metadata-and-layout.md#diagrams-passive-svg).
5. Expose a single integer `section_class` (`1` to `4`) on every EN 1993 classification module.

## Completed Eurocode 3 coverage

- **Foundation and geometry:** Pure 2D section shapes (`19` profiles + `2` fillet/toe primitives) and all `12` profile-first EN 1993 gross section calculators.
- **Shared EN 1993 clauses:** Fixed elastic constants, UK National Annex (default) and CEN recommended parameters, thickness-stepped EN 10025 / EN 10210 / EN 10219 material strengths, EN 1993-1-5 plate reductions, Perry-Robertson / flexural / torsional-flexural buckling, elastic critical moment `M_cr`, LTB curves, shear and transverse web force resistance, axial tension, cross-section and Annex B member interaction, EN 1993-1-8 bolts and fillet welds, and EN 1993-1-2 fire parameters.
- **Profile-first resistance and member design checks:** Effective compression and bending, concentric and eccentric compression buckling (Annex BB.1.2 angles, web-connected PFCs, closely spaced back-to-back angles), bending and LTB, shear and web bearing, axial tension (including single-leg bolted angles), combined `N + M_y + M_z` interaction, and integrated beam and beam-column design checks across `hot_rolled_i`, `welded_i`, `pfc`, `chs`, `shs`, `rhs`, `ehs`, angles, and split tees.
- **Explanatory Notes and analytical benchmarks:** Clean-room EN 1993 Explanatory Notes and Design Basis hub (`/notes`, `/notes.md`, MCP `cso://notes`) and five independently derived analytical `reference.json` fixtures under [`references/`](references/README.md).

## Hosted API, MCP server, and Explanatory Notes

The `@cs-object/library` Vercel deployment exposes the interactive workspace alongside machine-readable engineering endpoints with no authentication required:

- **Interactive workspace:** `/` (supports `Accept: text/markdown` content negotiation).
- **EN 1993 Explanatory Notes and Design Basis:** `/notes` (HTML by default, Markdown with `Accept: text/markdown`), `/notes.md`, and MCP resource `cso://notes`.
- **REST API and specs:** `/api/v1` (with unversioned `/api` alias), `/docs`, `/docs.md`, `/developers`, `/openapi.json`, `/.well-known/api-catalog`, and `/llms.txt`.
- **Streamable HTTP MCP server:** `POST /mcp` exposing `cso_search_calculations`, `cso_get_definition`, `cso_calculate`, and `cso_calculate_batch`, plus resources `mcp://server-card.json`, `cso://catalog`, `cso://docs`, and `cso://notes`.

## Local verification and development

Run the full local verification suite from the repository root:

```sh
node library/scripts/verify-library.mjs
npm run lib -- test
npm run typecheck --workspace @cs-object/library
npm run build:vercel --workspace @cs-object/library
```

Pass `--skip-layout` to `verify-library.mjs` during fast inner-loop edits, `--concurrency <n>` (or `CSO_VERIFY_CONCURRENCY`) to tune parallelism, or `--json` for structured output. `verify-library.mjs` checks:

1. `reports.json` against `ReportManifestSchema`, unique report IDs, and source, `projectRoot`, and `reference` path existence.
2. Clean-room branding and IP-provenance guardrails across `reports.json`, `README.md`, `ARCHITECTURE.md`, `api/_lib/explanatory-notes.ts`, `references/`, `calculations/`, and `tests/`.
3. Architecture contract rules in [ARCHITECTURE.md](ARCHITECTURE.md) enforcing layer boundaries, `shared/en1993/` registration and constant discipline, and profile-first `steel/en1993/<profile>/` contracts.
4. Temporary binding generation, parallel `cso calc check` verification (including bound `reference.json` benchmark checks), and shared-Chromium layout checks across every report in `reports.json`.

`npm run lib -- test` executes declarative suites under `library/tests/*.cases.json` to exercise code branches through `cso_python execute` and `@cs-object/core`'s `verifyExecution`, confirm `bounds`, `choice`, and `assert` guard rejections, and check structural physics invariants.

Start the local multi-report browser workbench from the repository root:

```sh
npm run dev:library
```

Vite proxies `/api` to one `cso dev --manifest reports.json` loopback process ([ADR-0006](../docs/adr/0006-local-calculation-projects.md)) that initializes runtimes lazily, refreshes bindings on source edits, and pushes live reload events to `@cs-object/react/workspace` ([ADR-0007](../docs/adr/0007-editable-generated-browser-ui.md)).
