from typing import Annotated, Literal

from cso_python import CalculationResults, bounds, calculation, section, symbol


@calculation(
    id="plate-yield",
    title="Stepped plate yield strength",
    metadata={
        "standard": "BS EN 10025-2:2019",
        "keyOutputs": ["yield_strength"],
    },
)
@section(id="plate-yield", title="Yield strength selection", root=True)
def calculate(
    steel_grade: Annotated[
        Literal[235, 275, 355],
        symbol(
            glyph="g_{st}",
            description="Steel grade",
            unit="",
            labels={235: "S235", 275: "S275", 355: "S355"},
        ),
    ] = 355,
    thickness: Annotated[
        float,
        symbol(glyph="t_{pl}", description="Nominal plate thickness", unit="mm"),
        bounds(gt=0, le=100.0, reason="Table 7 scope"),
    ] = 20.0,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{fl}", description="Controlling flange thickness", unit="mm"),
        bounds(gt=0, le=100.0),
    ] = 16.0,
) -> CalculationResults:
    assert flange_thickness <= thickness, "Flange thickness must not exceed nominal plate thickness"

    fy_thin: Annotated[
        float,
        symbol(
            glyph="f_{y,16}",
            description="Yield strength for thickness up to 16 mm",
            unit="N/mm^2",
        ),
    ] = 235.0 if steel_grade == 235 else 275.0 if steel_grade == 275 else 355.0

    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y,nom}",
            description="Nominal yield strength",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        fy_thin
        if thickness <= 16.0
        else fy_thin - 10.0
        if thickness <= 40.0
        else fy_thin - 20.0
        if thickness <= 63.0
        else fy_thin - 30.0
        if thickness <= 80.0
        else fy_thin - 40.0
    )

    return {"fy_thin": fy_thin, "yield_strength": yield_strength}
