from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol


@calculation(id="beam-moment", title="Simply supported beam peak moment")
@section(id="beam-moment", title="Peak bending moment", root=True)
def calculate(
    load_udl: Annotated[
        float,
        symbol(glyph="w_{udl}", description="Uniformly distributed load", unit="kN/m"),
        bounds(ge=0),
    ] = 12.0,
    span_len: Annotated[
        float,
        symbol(glyph="L_{span}", description="Clear span length", unit="m"),
        bounds(gt=0),
    ] = 6.0,
) -> CalculationResults:
    moment_max: Annotated[
        float,
        symbol(glyph="M_{max}", description="Maximum mid-span bending moment", unit="kN*m"),
    ] = load_udl * span_len**2 / 8.0
    return {"moment_max": moment_max}
