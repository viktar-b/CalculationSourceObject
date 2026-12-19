# Run your calculation

Use Node.js 24 or newer and Python 3.11 or newer. The initializer installs the
Node dependencies, creates a private `.venv`, and installs Chromium for PDF output.

```sh
npm run dev
```

In PowerShell 5.1 or 7, use `npm.cmd run dev`. Commands that invoke the installed
CLI directly use `.\node_modules\.bin\cso.cmd`; see
[Check the result](authoring.md#check-the-result).

Open the localhost address printed in the terminal. Edit numeric inputs in the
browser, calculate, and review the report. Download its PDF when needed. Change
formulas in `calculations/report.cso.py`, then calculate again. If you change the declared
inputs, reload the browser page to rebuild its form. Existing report downloads
remain tied to their captured run until that run expires or the server stops.

Customize the thin workspace shell in `src/App.tsx` and its theme in
`src/index.css`. `src/App.tsx` renders `CalculationApp` from
`@cs-object/react/workspace` (customizable with `brand`, `headerActions`,
`navigation`, or lower-level workspace components), and `src/index.css` imports
the default theme tokens from `@cs-object/react/workspace-theme.css` so you can
override `:root` and `.dark` tokens locally while keeping workspace upgrades in
`@cs-object/react`. The components in `src/components/ui/` are owned by this
project. To add another shadcn component, run `npx shadcn@latest add <component>`
and edit the page to use it. `components.json` records the chosen Vite, Base UI
and Lyra preset.
The input fields still come from the Python definition; page edits do not change
the calculation or API validation. `npm run build` checks and builds the Vite
frontend, but the local API and PDF routes still require `npm run dev`.

`npm run dev` runs Vite and a single multiplexed `cso dev --manifest reports.json`
server on localhost, proxying `/api` (including `/api/reports`, `/api/events`,
and `/api/reports/<id>/`). The workspace report selector lists runnable reports
from [reports.json](reports.json). To add one, put its `.cso.py` source under
`calculations/` and add an entry with a unique URL-safe `id`, a display `title`,
the relative `source` path and its entry `function`. Add `reference` when the
report has an independent numerical reference file, and optional metadata such
as `group`, `description`, `standards`, `tags`, or `kind`. Each entry is served
at `/api/reports/<id>/`; the workspace switches between them without changing
the input or report UI code.

Project scripts run the installed CLI with the project's `.venv` Python:

- `npm run calc -- list calculations` or `npm run calc -- new calculations/<name>.cso.py`
- `npm run verify` to check the reports registered in `reports.json` and their bindings
- `npm run lint:calcs` to lint all calculations
- `npm run cso -- <command>` to run any `cso` CLI command directly

For the starter, send inputs to the frontend's `/api/reports/rectangle-area/calculate`
route. Replace the origin with the address printed by `npm run dev`:

```sh
curl --fail-with-body http://127.0.0.1:5173/api/reports/rectangle-area/calculate \
  -H 'Content-Type: application/json' \
  -d '{"inputs":{"width":2,"height":3}}'
```

The result is `{"area":6}`. Use the report ID from `reports.json` in place of
`rectangle-area` after replacing the starter. `POST /api/reports/<id>/runs`
accepts the same body and returns a captured run with report and download links.
Wait for the initial report to load before testing input edits in the browser.

In PowerShell 5.1 or 7, the equivalent request avoids native-shell JSON quoting:

```powershell
$request = @{ inputs = @{ width = 2; height = 3 } } | ConvertTo-Json
Invoke-RestMethod -Uri 'http://127.0.0.1:5173/api/reports/rectangle-area/calculate' -Method Post -ContentType 'application/json; charset=utf-8' -Body $request
```

Use the port printed by your development server, such as `4173` when you select
that port explicitly. The response's `area` property is `6`.

To choose a port, run `npm run dev -- --port 4173`. Use port `0` to select an
available port. Stop the server with Ctrl+C and use the same command to restart.

If setup failed or you used `--skip-install`, run `npm run setup`.
Set `PYTHON` to a Python executable if automatic detection cannot find Python
3.11 or newer. Setup can be run again without replacing calculation files.

In PowerShell, retry with `npm.cmd run setup`. `PYTHON` accepts one absolute
executable path, including a path with spaces. Use
`& $env:PYTHON --version` to inspect it. Setup creates `.venv\Scripts\python.exe`.
You do not need to activate the environment or change an execution policy.

Build the frontend from PowerShell with:

<!-- docs:project-build:start -->
```powershell
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'The frontend build failed.' }
```
<!-- docs:project-build:end -->

Before replacing the starter, update [the brief](brief.md), collect
[references](references/README.md), and read [the authoring notes](authoring.md).
Source-to-document consistency checks that the documented formulas agree with
the captured calculation. Independent reference checks and engineering approval
remain separate review steps. No deployment is needed.
