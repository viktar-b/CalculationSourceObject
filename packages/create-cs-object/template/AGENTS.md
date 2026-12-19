# Work on this calculation

Read [brief.md](brief.md) and relevant files in [references](references/README.md) before changing formulas. Ask about missing assumptions that change the result, units, load case, or acceptance criteria. Record the agreed scope in `brief.md`.

## Routes

`npm run cso -- ...` runs the installed CLI with the project's `.venv` Python automatically.

| Route | Command | Skill / Guide |
| :--- | :--- | :--- |
| **Author a calculation** | `npm run cso -- calc list calculations --json`, `npm run cso -- calc new calculations/<name>.cso.py` | [`$author-calc`](.agents/skills/author-calc/SKILL.md) · [authoring-contract.md](authoring-contract.md) |
| **Check and lint** | `npm run cso -- calc check calculations/<name>.cso.py --bindings --layout --lint` | [authoring.md](authoring.md#check-the-result) |
| **Review rendered output** | `npm run cso -- render-pages output/<name>.pdf --out-dir output/pages` | [`$review-calc`](.agents/skills/review-calc/SKILL.md) |
| **Read contract topic** | `npm run cso -- authoring --list` | [authoring-contract.md](authoring-contract.md) |

## Authoring rules

- Treat each `.cso.py` file as a general parameterized function serving all branches and allowable cases for future calculations and prints. Any default literal inside the declared bounds or choices is fine—focus on domain constraints and branch accuracy across inputs instead of tuning defaults or adding "illustrative default" caveats.
- Keep calculations self-explanatory and strictly scoped to [brief.md](brief.md). Express ranges with `bounds(...)`, discrete options with `Literal[...]` and `symbol(labels=...)`, and multi-parameter rules with leading `assert`. Omit `text()` unless an assumption made outside this calculation affects the result.
- Bare one-letter variable glyphs are banned in new calculations; use qualified glyphs such as `w_{rect}` and `t_{el}`.
- Read [authoring-contract.md](authoring-contract.md) before editing `.cso.py` sources (exported by `npm run setup`, along with `authoring/references/` for tables, external functions, browser artifacts, and metadata).
- Register each runnable report in [reports.json](reports.json) with a unique ID, title, source path, and entry function, then restart `npm run dev`.
- Edit page layout in `src/App.tsx`, theme tokens in `src/index.css`, and shared UI components in `src/components/ui/`. Keep numeric input names and validation derived from the Python definition.

## Reporting

Report source-to-document consistency, independent numerical agreement, and human engineering approval separately. Establish expected reference values independently of the execution under test. When delivering a PDF, inspect every page at normal size. This project runs on localhost; deployment is outside its calculation workflow.
