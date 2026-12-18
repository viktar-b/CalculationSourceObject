# External functions

Read this topic when wrapping an opaque Python adapter (such as a solver or third-party numerical library) with `external_function(...)`.

## Declaration and call

Declare the adapter in a local metadata module using shared numeric metadata aliases (no `Literal`, `bounds`, or `conditional` on external quantities):

```python
from cso_python import external_function
from quantities import Area, Length

square = external_function(
    path="adapters/square.py",
    function="run",
    description="Compute area from side length",
    inputs={"length": Length},
    outputs={"area": Area},
    defaults={"length": 2.0},
)
```

Generate bindings (`cso bindings calculations`), then import and call the handle inside a `.cso.py` calculation:

```python
from _cso_bindings._external.methods import square

first = square(length=length)
doubled: DoubledArea = 2.0 * first["area"]
```

## Adapter rules

- Adapter paths resolve relative to the declaration module and stay inside the project root.
- `description` must be nonempty. `defaults` are optional finite numeric literals.
- Keep the adapter in one file. Project-local imports inside an adapter are unsupported; install shared dependencies as packages.
- Return a native Python `int` or `float` for one declared output, or a plain dictionary containing **exact** keys for every declared output. Booleans, library scalar objects (such as NumPy scalars), containers, non-finite values, and unsafe integers fail.
- Raise an exception on numerical failure or nonconvergence.
- Regenerate bindings after declaration changes. Adapter-only edits require a fresh execution capture.

## Execution, scope, and evidence

- Static `describe` and `bindings` do not import adapters or require their dependencies.
- Each authored call executes once per run (selecting multiple outputs shares that call; equal-input calls remain separate). Adapter state stays within one run and starts fresh next run.
- External handles require an active top-level CSO execution; calling a generated external handle alone raises a context error. Ordinary Python can call a generated calculation that wraps external calls.
- The report retains the complete input, description, and output block, including unused outputs. External-result consistency and formula checks have separate counts; the adapter's internal algorithm is outside formula verification.
- Standalone CSO and math-only exports reject external calculations rather than dropping evidence. Preserve full execution evidence or prepared HTML/PDF.
- An annotated wrapper containing external calls may be used by `method` and `table` (including empty tables, without importing the adapter). Every supplied quantity contributes applicability dependencies to every external output.
- Use scoped independent reference cases to verify selected external outputs. Their identity covers source, declarations, adapters, resolved inputs, and environment (without run IDs or returned answers).
