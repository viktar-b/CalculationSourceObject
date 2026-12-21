# Working in CalculationSourceObject

Generate documented formulas and numerical results from the same constrained Python source. Keep inputs, units, assumptions, steps, and results inspectable. Source-to-document consistency is separate from independent numerical agreement and human engineering approval.

## Route by task

| Route | Deterministic CLI | Skill / Guide | Primary verification |
| --- | --- | --- | --- |
| Author or edit a calculation | `npm run lib -- list/new/lint/verify` or `npm run cso -- calc ...` | [author-calc](.agents/skills/author-calc/SKILL.md), [authoring contract](packages/cso-python/src/cso_python/authoring.md) | `npm run lib -- verify --affected origin/main --layout` |
| Audit a rendered calculation | `npm run lib -- render <id> --out-dir .scratch/renders` | [audit-calc](.agents/skills/audit-calc/SKILL.md), [inspection](docs/rendering.md#printing-and-inspection) | Inspect rendered PNGs before Python, then independent check |
| Change authoring API or metadata | `npm run repo -- rebuild-wheel` | [update-authoring-api](.agents/skills/update-authoring-api/SKILL.md), [contracts](docs/contracts.md) | `npm run repo -- check` and `artifact-installer.mjs` |
| Add a math function or operator | `npm run repo -- rebuild-wheel` | [add-function](.agents/skills/add-function/SKILL.md), [rendering](docs/rendering.md#notation) | `test:python`, `function-support.test.ts`, React regressions |
| Cross-package verification or release | `npm run repo -- check [--quick]` | [verify-repo](.agents/skills/verify-repo/SKILL.md), [development](docs/development.md) | Sequential Phase A, B, and C (no concurrent `dist/` builds) |
| Review feedback or PR updates | `gh pr view` / `pull_request_*` tools | [review-feedback](.agents/workflows/review-feedback.md), [CONTRIBUTING.md](CONTRIBUTING.md) | Targeted tests for each finding plus `test:pr-title` |

## Single source of authoring rules

- Read [packages/cso-python/src/cso_python/authoring.md](packages/cso-python/src/cso_python/authoring.md#core-invariants) before authoring, editing, or auditing any `.cso.py` file. The Python package owns all calculation invariants, language rules, disclosed references (`authoring/references/`), examples (`authoring/examples/`), and exported downstream agent skills (`authoring/skills/`).
- Keep [docs/authoring.md](docs/authoring.md) as bookmark redirects only. Keep repo and template `AGENTS.md` and `SKILL.md` files focused on local commands, boundaries, and pointers, and keep language and authoring rules exclusively in `authoring.md`.

## Read when relevant

- Package ownership and execution flow: [docs/code-map.md](docs/code-map.md), [CONTEXT.md](CONTEXT.md), and [docs/adr/](docs/adr/).
- Document content, notation, layout, or print checks: [docs/rendering.md](docs/rendering.md#choose-verification-by-change).
- CLI behavior and flags: [packages/cso-cli/README.md](packages/cso-cli/README.md) (or `npm run cso -- <cmd> --help`).
- Execution evidence and proofs: [.agents/workflows/execution-evidence.md](.agents/workflows/execution-evidence.md).
- Full skill and workflow index: [.agents/README.md](.agents/README.md).

## Package and test boundaries

Packages and apps build and test with their own files and declared dependencies. Apps may depend on packages. Keep root `examples/`, `library/`, and shared fixtures out of package/app implementation, configuration, and tests. Generic user-supplied data paths remain supported.

Keep engineering examples in one canonical location. Cross-project checks and Playwright/Chromium browser tests belong in `tests/integration/` (never under `packages/*/tests/`, which CI runs without Chromium in `isolation`). Copy canonical inputs into temporary consumers when mutation is needed. Package fixtures are small synthetic behavior cases; generate their bindings in temporary directories.

## Calculation review

Use the maintained examples and synthetic fixtures to check document structure, notation, detail, and context. Account for every input, unit, formula, explanation, figure, and result when changing document generation. Report failed or uncompleted checks separately from successful checks.

## Keep guidance small

Keep rules in one owning guide and point to code and tests for implementation facts. Record lasting decisions in their owning guide or an ADR.

### Issue tracker

Track local tickets and specs under `.scratch/`. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Use the five default triage labels. See [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use single-context documentation ([CONTEXT.md](CONTEXT.md) and [docs/adr/](docs/adr/)). See [domain.md](docs/agents/domain.md).
