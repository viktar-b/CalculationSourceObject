---
name: verify-repo
description: Rebuild the cso-python wheel and run workspace checks in strict sequential phases that avoid dist/ rebuild races.
disable-model-invocation: true
---

# Verify the repository

Use this skill when a change spans Python capture, core evaluation, document preparation, CLI, templates, or docs. [docs/development.md](../../../docs/development.md) owns setup; [.github/workflows/ci.yml](../../../.github/workflows/ci.yml) owns required hosted checks.

## Rule against concurrent `dist/` builds

`npm run typecheck`, `npm run test:projects` (`pretest`), `npm run test:library-archives` (`prepack`), and `npm run test:packages` all invoke `npm run build`, `tsdown`, or `tsup`, which cleans `dist/`. Never run them concurrently with `test:integration`, `verify-library.mjs`, `cso html`, or `cso pdf`.

You can run the full sequenced pass with `npm run repo -- check` (or `npm run repo -- check --quick` to skip Phase C), or run the phases below manually when iterating.

## Sequential phases

### Phase A (build and unit tests)

1. Rebuild and force-reinstall the Python wheel whenever `packages/cso-python/` changed:
   - `npm run repo -- rebuild-wheel`
   - Do not pass `--no-build-isolation` to `pip wheel` because `setuptools.build_meta` is not installed in `.venv`.
   - Confirm the printed path resolves inside `.venv`, not the source checkout.
   - In a git worktree, use a worktree-local `.venv` (default `rebuild-wheel` refuses interpreters outside the active checkout unless `--allow-external-python` is passed).
2. Run Python 3.11 AST check on changed `.py` files if needed, then `PYTHON="$PWD/.venv/bin/python" npm run test:python`.
3. Run workspace builds and unit suites in sequence (this can run in parallel with step 2):
   - `PYTHON="$PWD/.venv/bin/python" bash -c 'npm run typecheck && npm run lint && npm run test:projects && npm run build:cli && npm run build --workspace create-cs-object && npm run build:demo'`
   - Always invoke package tests via `npm run test --workspace <pkg>` so relative Vitest globs select the right suite.
   - Keep Playwright/Chromium tests in `tests/integration/` (never under `packages/*/tests/`, because `test:isolation` runs package tests without Chromium).

### Phase B (read-only consumers, safe to parallelize after Phase A)

- `npm run test:ci && npm run test:pr-title`
- `PYTHON="$PWD/.venv/bin/python" npm run test:integration`
- `npm run lib -- verify --all` (runs `verify-library.mjs --skip-layout`; add `--layout` when React/layout/PDF changed)
- Targeted exemplar or calculation checks (for example `npm run cso -- calc check --all --project-root packages/cso-python/src/cso_python/authoring/examples --layout --lint --strict --json`).

### Phase C (packaging and isolation, strictly sequential)

1. `npm run test:library-archives`
2. `PYTHON="$PWD/.venv/bin/python" npm run test:isolation`
3. `PYTHON="$PWD/.venv/bin/python" npm run test:packages`
4. When `create-cs-object` changed, pack a fresh tarball into a temp directory and run `tests/integration/installed/artifact-installer.mjs <tarball>` (and `npm run test:initializer` when full install acceptance is required).

## Reporting

- Save long command output to a task-local log when needed and inspect the failure excerpt first.
- A later passing command does not hide an earlier failure.
- Report passed, failed, and unrun checks separately with exact commands and exit statuses.
