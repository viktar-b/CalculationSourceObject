# Repository skills and workflows

Read the matching skill or workflow when the task reaches that part of the calculation pipeline. These files route to the owning guides and executable checks rather than duplicating them.

## Skills

| Skill | When to use |
| --- | --- |
| [author-calc](skills/author-calc/SKILL.md) | Author or edit a `.cso.py` calculation using `npm run lib` or `npm run cso` |
| [audit-calc](skills/audit-calc/SKILL.md) | Inspect rendered HTML/PDF/PNG pages before reading Python source |
| [update-authoring-api](skills/update-authoring-api/SKILL.md) | Change a Python authoring primitive, metadata key, or constraint across packages |
| [add-function](skills/add-function/SKILL.md) | Add a math function or operator, or change numerical semantics |
| [verify-repo](skills/verify-repo/SKILL.md) | Rebuild the wheel and run sequenced, `dist/`-safe workspace checks |

Repo-only [audit-calc](skills/audit-calc/SKILL.md) uses workspace `npm run lib` commands; downstream projects receive the wheel-exported [review-calc](../packages/cso-python/src/cso_python/authoring/skills/review-calc/SKILL.md) skill using installed `cso` CLI commands.

## Workflows

| Task | Workflow |
| --- | --- |
| Build a capture, export, or document proof | [Execution evidence](workflows/execution-evidence.md) |
| Assess or address automated and human review findings | [Review feedback](workflows/review-feedback.md) |

Start architecture exploration with [docs/code-map.md](../docs/code-map.md). Keep implementation facts in code and tests, accepted decisions in [docs/adr/](../docs/adr/), and session-specific notes under `.scratch/`.
