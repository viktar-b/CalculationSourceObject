from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text


@calculation(id="pad-bearing", title="Pad footing uniform bearing pressure")
@section(id="pad-bearing", title="Bearing pressure", root=True)
def calculate(
    axial_load: Annotated[
        float,
        symbol(glyph="N_{ed}", description="Design vertical axial load", unit="kN"),
        bounds(ge=0),
    ] = 450.0,
    pad_length: Annotated[
        float,
        symbol(glyph="L_{pad}", description="Footing plan length", unit="m"),
        bounds(gt=0),
    ] = 1.5,
    pad_width: Annotated[
        float,
        symbol(glyph="B_{pad}", description="Footing plan width", unit="m"),
        bounds(gt=0),
    ] = 1.5,
) -> CalculationResults:
    text(
        id="assumptions",
        content=(
            "- Concentric loading only; excludes applied overturning moments and horizontal shear.\n"
            "- Assumes a rigid footing with uniform soil contact pressure (excludes uplift).\n"
            "- Design load already includes footing self-weight from the upstream load takedown."
        ),
    )

    plan_area: Annotated[
        float,
        symbol(glyph="A_{pad}", description="Footing plan area", unit="m^2"),
    ] = pad_length * pad_width

    bearing_pressure: Annotated[
        float,
        symbol(glyph="q_{ed}", description="Design uniform bearing pressure", unit="kN/m^2"),
    ] = axial_load / plan_area

    return {"plan_area": plan_area, "bearing_pressure": bearing_pressure}
