# ADR-0007: Give generated projects an editable browser UI

**Status**: Accepted
**Date**: 2026-09-28
**Authors**: viktar-b, Codex
**Amended**: 2026-12-19

## Context

ADR-0006 established a local calculation server in the CLI. Its built-in page
edits declared inputs, but generated projects need a page that users can change
without editing CLI package code. The requested starter uses the shadcn Vite
preset with Base UI and npm.

## Decision

Generate a React and TypeScript Vite page with project-owned shadcn components.
`npm run dev` starts Vite and `cso dev` on loopback. Vite proxies `/api` to the
CLI. The Python definition remains the source for input fields; the CLI retains
request validation, execution verification, run state and report/PDF routes.
The standalone `cso dev` page remains available to direct CLI users.

The generated project records runnable reports in `reports.json`. Its page
lists those entries and selects a report-specific API route. The launcher starts
one CLI process per report. This extends ADR-0006's initial one-report project
limit without changing the CLI's single-target runtime.

## Consequences

### Positive

- Users edit page layout, theme tokens and components in their own project.
- The generated page and terminal requests use the same verified API.

### Negative / Trade-offs

- Local development starts Vite and at least one CLI process and adds frontend dependencies.
- Each additional runnable report starts another CLI process.
- `npm run build` produces browser assets only. A built page still needs the
  calculation API to run; deployment is a separate decision.

## Amendment (2026-12-19): Thin editable shell backed by package core

Copying the full calculation app into each generated project made multi-report
upgrades noisy, and launching one `cso dev` process per `reports.json` entry
did not scale to multi-dozen-report libraries. Generated projects now shift to
a **thin editable project shell backed by versioned package core**:

- **`@cs-object/react/workspace` and `@cs-object/react/workspace-theme.css`**:
  The React package exports the adaptive `CalculationApp` workspace (grouped
  searchable sidebar for multi-report projects, compact report dropdown for
  small starters, in-page keyword and MathML glyph search on the verification
  bar, URL hash routing, SSE live reload, and Inputs/API/PDF/evidence flows)
  alongside layered Tailwind v4 theme tokens (`:where(:root)` and `:where(.dark)`).
- **Single multiplexed CLI server**: `@cs-object/cli` owns
  `cso dev --manifest <reports.json>` (see [ADR-0006](0006-local-calculation-projects.md)).
  The project launcher starts Vite alongside that single CLI process,
  eliminating per-report child processes and Vite proxy link-rewriting.
- **Thin, customizable project shell**: Generated projects—and the in-repo
  `library/` workspace, which dogfoods the exact `create-cs-object` template
  while staying isolated from `packages/` per
  [ADR-0001](0001-package-ownership-and-cso-handoff.md)—remain small and
  editable through `src/App.tsx` slots and props, `src/index.css` theme
  overrides, and project-owned shadcn components, while upgrading cleanly
  through package updates.

### Revised trade-offs

- Local development runs Vite plus one multiplexed `cso dev --manifest`
  process regardless of report count, instead of one CLI process per report.
- Projects still own their entry shell, styles and shadcn components; deep
  structural changes beyond `CalculationApp` props and slots can compose or
  replace lower-level workspace primitives directly.

## Alternatives Considered

### Keep the CLI page as the generated project's only UI

That would require editing the installed CLI or adding a separate customization
interface to change the generated app's layout and components.

## Related

- [ADR-0001: Package ownership and the CSO handoff](0001-package-ownership-and-cso-handoff.md)
- [ADR-0006: Run generated calculation projects on localhost](0006-local-calculation-projects.md)
- [Initializer guide](../../packages/create-cs-object/README.md)
