# Work on this calculation

Read [brief.md](brief.md), relevant files in [references](references/README.md), and the wheel-exported [authoring contract](authoring-contract.md#core-invariants) before changing formulas. If `authoring-contract.md` or `.agents/skills/` is missing after `--skip-install`, run `npm run setup` first. Ask about missing assumptions that change the result, units, load case, or acceptance criteria, and record the agreed scope in `brief.md`.

## Routes

`npm run cso -- ...` runs the installed CLI with the project's `.venv` Python automatically. Wheel-exported agent skills live under `.agents/skills/` and stay synced with `cs-object`.

| Route | Command | Guide |
| :--- | :--- | :--- |
| **Author a calculation** | `npm run cso -- calc list calculations --json`, `npm run cso -- calc new calculations/<name>.cso.py` | [author-calc](.agents/skills/author-calc/SKILL.md) · [authoring-contract.md](authoring-contract.md) |
| **Check and lint** | `npm run cso -- calc check calculations/<name>.cso.py --bindings --layout --lint` | [authoring.md](authoring.md#check-the-result) |
| **Review rendered output** | `npm run cso -- render-pages output/<name>.pdf --out-dir output/pages` | [review-calc](.agents/skills/review-calc/SKILL.md) |
| **Verify exported authoring guidance** | `npm run cso -- authoring --out-dir . --check` | [authoring-contract.md](authoring-contract.md#optional-reference-topics) |

## Project boundaries

- All `.cso.py` language, notation, constraint, and verification rules live in [authoring-contract.md](authoring-contract.md) and its [optional reference topics](authoring-contract.md#optional-reference-topics). Refresh the exported authoring guidance and `.agents/skills/` with `npm run setup` or `npm run cso -- authoring --out-dir .` after upgrading `cs-object`.
- Register each runnable report in [reports.json](reports.json) with a unique ID, title, source path, and entry function, then restart `npm run dev`.
- Edit page layout in `src/App.tsx`, theme tokens in `src/index.css`, and shared UI components in `src/components/ui/`. Keep numeric input names and validation derived from the Python definition.
- This project runs on localhost; deployment is outside its calculation workflow.
