# Work on this browser Artifact

Read [brief.md](brief.md), [README.md](README.md), and the bundled single-source contract before editing `calculations/*.cso.py`:

- Core authoring invariants: [authoring.md](.cso/python/cso_python/authoring.md#core-invariants)
- Supported and rejected Artifact subset: [browser-artifacts.md](.cso/python/cso_python/authoring/references/browser-artifacts.md)

## Workflow

1. Edit or add `.cso.py` files under `calculations/` and register each entry in [reports.json](reports.json).
2. Run `npm run build` to compile `artifact.html`.
3. Open `artifact.html` and test representative and boundary inputs across the declared domain. If a required condition or math function is outside the Artifact subset, tell the user or switch to a full `create-cs-object` project rather than dropping the requirement.
