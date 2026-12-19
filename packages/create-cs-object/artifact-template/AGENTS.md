# Work on this browser Artifact

Read [brief.md](brief.md), [README.md](README.md), and the bundled authoring contract before editing `calculations/*.cso.py`:

- Core invariants and notation rules: [authoring.md](.cso/python/cso_python/authoring.md#core-invariants)
- Browser Artifact subset and rejected features: [browser-artifacts.md](.cso/python/cso_python/authoring/references/browser-artifacts.md)

## Workflow

1. Edit or add `.cso.py` files under `calculations/` and register each entry in [reports.json](reports.json).
2. Run `npm run build` to compile `artifact.html`.
3. Open `artifact.html` and test representative and boundary inputs across the declared domain, following the subset escalation policy in [browser-artifacts.md](.cso/python/cso_python/authoring/references/browser-artifacts.md#rejected-by-artifact-plan).
