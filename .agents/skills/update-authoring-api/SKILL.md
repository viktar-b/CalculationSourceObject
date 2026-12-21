---
name: update-authoring-api
description: Propagate a change to the Python authoring API, metadata keys, or constraint primitives across packages, docs, lint rules, and starter templates.
disable-model-invocation: true
---

# Update the authoring API

Use this checklist whenever you add, rename, or change a primitive in `packages/cso-python/src/cso_python/authoring.py` (for example `bounds`, `symbol`, `section`, `table`, `method`, `figure`, `text`, `metadata`, or `external_function`).

## Checklist

1. **Python source and wheel**
   - Update `packages/cso-python/src/cso_python/authoring.py`, `__init__.py` exports, planning/capture modules, and `artifact_plan.py` if browser Artifact support changes.
   - Keep `packages/cso-python/pyproject.toml` `package-data` aligned if new packaged files are added.
2. **Core contracts and compatibility**
   - Update schemas and fingerprint rules in `packages/cso-core/src/contracts/` and `packages/cso-core/src/calculation-source/`.
   - Confirm whether the change is additive and optional or requires a version bump (`protocolVersion`, `schemaVersion`, `documentVersion`). Keep public exports backward-compatible per [CONTRIBUTING.md](../../../CONTRIBUTING.md#compatibility-and-versioning) (and update `tests/integration/public-api-surface.json` + `CHANGELOG.md` for intentional API changes). Record accepted decisions in an ADR under `docs/adr/`.
3. **Preparation, React, and CLI**
   - Update document preparation in `packages/cso-core/src/preparation/`, and rendering or CSS in `packages/cso-react/src/` and `packages/cso-react/src/styles.css` if display changes.
   - Update `packages/cso-cli/src/` if CLI arguments, scaffolding (`calc new`), or reports change.
4. **Single-source guidance and lint**
   - Update the owning file under `packages/cso-python/src/cso_python/authoring.md`, `authoring/references/`, or `authoring/skills/`. Keep language and authoring rules exclusively in `packages/cso-python/`.
   - Keep the 4 fenced blocks under `## Author a composed report` in `authoring.md` runnable and aligned with `tests/integration/installed/_initializer-guidance.ts`.
   - Update or add a minimal exemplar under `packages/cso-python/src/cso_python/authoring/examples/`.
   - Update static checks in `packages/cso-python/src/cso_python/linting.py` and `packages/cso-python/src/cso_python/catalog.py` when new metadata or lintable misuse exists.
   - Update wire-protocol internals in `docs/contracts.md`, keeping `docs/authoring.md` as a redirect stub with intact bookmark anchors.
5. **Starter templates**
   - Check `packages/create-cs-object/template/` (`calculations/report.cso.py`, `authoring.md`, `AGENTS.md`, `brief.md`) and `packages/create-cs-object/artifact-template/` (`AGENTS.md`, `README.md`) for workflow or starter-code impacts only. Shared rules and downstream `.agents/skills/` stay in `packages/cso-python/`.
   - Preserve the `<!-- docs:project-bindings:start/end -->` and `<!-- docs:project-report:start/end -->` blocks in `template/authoring.md` and the first Python/JSON block structure expected by `tests/integration/installed/artifact-installer.mjs`.
6. **Verify**
   - Follow [verify-repo](../verify-repo/SKILL.md), rebuilding the Python wheel with `npm run repo -- rebuild-wheel` before running `test:python`, `test:projects`, `test:ci`, `test:integration`, `test:isolation`, `test:packages`, `artifact-installer.mjs`, and `test:initializer` when templates changed.
