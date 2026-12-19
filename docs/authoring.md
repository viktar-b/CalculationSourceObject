# Calculation authoring

The Python package owns the single-source [authoring contract](../packages/cso-python/src/cso_python/authoring.md), its disclosed [references](../packages/cso-python/src/cso_python/authoring/references/), its runnable [examples](../packages/cso-python/src/cso_python/authoring/examples/), and exported downstream agent [skills](../packages/cso-python/src/cso_python/authoring/skills/).
Installed users can read, export, or verify the matching bundle with `cso authoring --out-dir . [--check]` or `python -m cso_python authoring --out authoring-contract.md`. Edit the package-owned files when changing shared rules or downstream skills.

For contributor setup see [development](development.md). For wire-protocol versions and capture internals see [contracts](contracts.md). For library conventions and placement rules see [library/README.md](../library/README.md). For repository layout checks and PDF delivery see [rendering](rendering.md#choose-verification-by-change) and [inspection](rendering.md#printing-and-inspection).

The section links below preserve existing contributor bookmarks.

## Names and notation

[Read this section](../packages/cso-python/src/cso_python/authoring.md#names-notation-and-prose).

## Inputs and reusable calculations

[Read this section](../packages/cso-python/src/cso_python/authoring.md#parameters-constraints-and-outputs).

### Report components and prose

[Read the self-explanatory prose rule](../packages/cso-python/src/cso_python/authoring.md#self-explanatory-by-default) and [metadata and layout reference](../packages/cso-python/src/cso_python/authoring/references/metadata-and-layout.md).

### Reuse a calculation

[Read this section](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).

### Explain one method and compare its cases

[Read the tables and checks reference](../packages/cso-python/src/cso_python/authoring/references/tables-and-checks.md#explain-one-method-and-compare-its-cases).

### Boolean values and table outcomes

[Read the Boolean table rows reference](../packages/cso-python/src/cso_python/authoring/references/tables-and-checks.md#boolean-table-rows).

### Parameters and public outputs

[Read this section](../packages/cso-python/src/cso_python/authoring.md#parameters-constraints-and-outputs).

### Binding generation and project layout

[Read this section](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).

## Supported source and document content

[Read this section](../packages/cso-python/src/cso_python/authoring.md#formulas-and-document-items).

### External functions

[Read the external functions reference](../packages/cso-python/src/cso_python/authoring/references/external-functions.md).

### Formulas and document content

[Read this section](../packages/cso-python/src/cso_python/authoring.md#formulas-and-document-items).

## Repeated symbols

[Read this section](../packages/cso-python/src/cso_python/authoring.md#bindings-composition-and-repeated-symbols).

## Verification and source changes

[Read this section](../packages/cso-python/src/cso_python/authoring.md#verification-and-completion).
