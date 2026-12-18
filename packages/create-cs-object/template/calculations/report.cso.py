from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol


@calculation(id="rectangle-area", title="Rectangle area")
@section(title="Rectangle", root=True)
def calculate(
    width: Annotated[
        float,
        symbol(glyph="w_{rect}", description="Rectangle width", unit="m"),
        bounds(ge=0),
    ] = 2.0,
    height: Annotated[
        float,
        symbol(glyph="h_{rect}", description="Rectangle height", unit="m"),
        bounds(ge=0),
    ] = 3.0,
) -> CalculationResults:
    area: Annotated[
        float,
        symbol(glyph="A_{rect}", description="Rectangle area", unit="m^2"),
    ] = width * height
    return {"area": area}
