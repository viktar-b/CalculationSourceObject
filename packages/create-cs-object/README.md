# Create a local calculation project

Use Node.js 24 or newer and Python 3.11 or newer. Create and start a project with:

```sh
npm create cs-object my-report
cd my-report
npm run dev
```

See the [changelog](../../CHANGELOG.md) for release status and scope.

### Create an Artifact

```sh
npx create-cs-object@latest my-calculation --artifact
```

The Artifact starter includes its builder and generates `artifact.html`.
Edit the calculations and `reports.json`, then run `npm run build` inside the
project to update the file. Open the HTML in a browser or present it in Claude
as an interactive Artifact. See the [generated guide](artifact-template/README.md).
The Artifact option is available from version 1.1.0.

### Create a local server project on Windows

In PowerShell 5.1 or 7, select Python 3.11+ and run the setup steps explicitly:

```powershell
$env:PYTHON = Get-Command python -CommandType Application | Select-Object -First 1 -ExpandProperty Source
& $env:PYTHON --version
```

<!-- docs:project-create:start -->
```powershell
npm.cmd create cs-object my-report -- --skip-install
if ($LASTEXITCODE -ne 0) { throw 'Project creation failed.' }
Set-Location my-report
```
<!-- docs:project-create:end -->

<!-- docs:project-setup:start -->
```powershell
npm.cmd run setup
if ($LASTEXITCODE -ne 0) { throw 'Project setup failed.' }
```
<!-- docs:project-setup:end -->

<!-- docs:project-dev:start -->
```powershell
npm.cmd run dev -- --port 4173
if ($LASTEXITCODE -ne 0) { throw 'The development server failed.' }
```
<!-- docs:project-dev:end -->

Use an absolute Python executable path for `PYTHON` if the interpreter is not
on PATH. A launcher-only installation can supply that path with
`$env:PYTHON = py -3.11 -c 'import json, sys; print(json.dumps(sys.executable))' | ConvertFrom-Json`.
The JSON capture preserves Unicode executable paths under legacy console encodings.
`PYTHON` is an executable path, not a command such as `py -3.11`.
The project uses its own `.venv`; activation and execution-policy changes are
unnecessary. See the generated project's `README.md` for browser and API usage.

The initializer creates a thin, upgradeable project template, installs its exact
`@cs-object/cli`, `@cs-object/core`, and `@cs-object/react` dependencies,
prepares `.venv`, exports its installed Python authoring contract, references,
examples, and `.agents/skills/` from `cs-object`, and installs Chromium. It
preserves generated files after setup failure; run `npm run setup` in the
project to retry. Existing destinations are never overwritten.

Use `--skip-install` to create files without installing dependencies.
The generated project contains a synthetic rectangle calculation, an editable
brief, reference storage, and agent-neutral authoring guidance. Its thin,
editable React and TypeScript shell (`src/App.tsx`, `src/index.css`) renders
`CalculationApp` from `@cs-object/react/workspace` with default theme tokens
from `@cs-object/react/workspace-theme.css`, using Vite, Tailwind, and the
selected shadcn preset. `npm run dev` starts Vite and a single multiplexed
`cso dev --manifest reports.json` calculation and report API server on
localhost, proxying `/api` (including `/api/reports`, `/api/events`, and
`/api/reports/<id>/*`) to it. Convenience scripts (`npm run calc`,
`npm run verify`, `npm run lint:calcs`, and `npm run cso`) invoke the installed
CLI with the project's `.venv` Python.
The initializer contains no calculation server implementation.
The template owns its shadcn Tailwind utilities in `src/shadcn.css`, with the
upstream MIT attribution. Adding components still uses `npx shadcn@latest`; the
shadcn CLI is not installed as a project dependency.

Package tests execute a real npm archive in a temporary consumer. Full runtime
acceptance belongs to the repository's installed integration checks.
Before a registry release, use the repository's
[local archive workflow](../../docs/development.md#local-package-consumers).
An initializer archive alone still installs the dependency versions named by
its template; it does not select sibling archives automatically.


Shared language rules and downstream agent skills belong to the Python package.
The template's `AGENTS.md` and `authoring.md` own only the brief, local commands,
report registration, and UI pointers. Setup exports the installed wheel's
authoring contract, references, examples, and `.agents/skills/`. Re-exporting
prunes stale wheel-generated files and leaves custom project skills untouched,
so no shared rule or skill copy ships with the initializer. `--skip-install`
leaves that export pending until setup.
Before releasing either package, follow the Python package's
[release checks](../cso-python/README.md#release-checks), including the external
installed-consumer recipe and local link checks. Keep the exact Python pin in
`template/requirements.txt` synchronized with the intended Python release.
