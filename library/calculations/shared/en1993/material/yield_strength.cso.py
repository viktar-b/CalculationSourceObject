"""Nominal steel yield strength stepped by thickness (reusable EC3 helper)."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text


@calculation(
    id="en1993-yield-strength",
    title="EN 10025-2 / EN 1993-1-1 nominal yield strength",
    metadata={
        "standard": "BS EN 10025-2 / BS EN 1993-1-1",
    },
)
@section(id="yield-strength", title="Nominal yield strength", root=True)
def calculate(
    thickness: Annotated[
        float,
        symbol(glyph="t_{el}", description="Nominal element thickness", unit="mm"),
    ] = 16.0,
    steel_grade: Annotated[
        int,
        symbol(glyph="g_{st}", description="Steel grade designation (275, 355, 420, or 460)", unit=""),
    ] = 355,
) -> CalculationResults:
    assert thickness > 0, "Element thickness must be positive"
    assert (
        steel_grade == 275
        or steel_grade == 355
        or steel_grade == 420
        or steel_grade == 460
    ), "Steel grade must be 275, 355, 420, or 460"

    text(
        id="scope",
        content=(
            "Shared thickness-stepped yield strength replacing the 33 duplicated "
            "Yield Strength blocks across the 24 frozen EC3 templates. Retains the "
            "thickness steps from those exports (S275, S355, S460) and the flat 420 N/mm^2 "
            "S420 row for baseline parity; adds explicit N/mm^2 unit on f_y and rejects "
            "unsupported grades instead of returning -1. Confirm product-standard tables "
            "(BS EN 10025-2/3/4, BS EN 10210-1) for project design."
        ),
    )

    fy_275: Annotated[
        float,
        symbol(id="f_y275", glyph="f_{y,275}", description="Yield strength for S275", unit="N/mm^2"),
    ] = (
        225.0
        if thickness > 100.0
        else 235.0
        if thickness > 80.0
        else 245.0
        if thickness > 63.0
        else 255.0
        if thickness > 40.0
        else 265.0
        if thickness > 16.0
        else 275.0
    )
    fy_355: Annotated[
        float,
        symbol(id="f_y355", glyph="f_{y,355}", description="Yield strength for S355", unit="N/mm^2"),
    ] = (
        295.0
        if thickness > 100.0
        else 315.0
        if thickness > 80.0
        else 325.0
        if thickness > 63.0
        else 335.0
        if thickness > 40.0
        else 345.0
        if thickness > 16.0
        else 355.0
    )
    fy_420: Annotated[
        float,
        symbol(id="f_y420", glyph="f_{y,420}", description="Yield strength for S420 (flat parity row)", unit="N/mm^2"),
    ] = 420.0
    fy_460: Annotated[
        float,
        symbol(id="f_y460", glyph="f_{y,460}", description="Yield strength for S460", unit="N/mm^2"),
    ] = (
        390.0
        if thickness > 80.0
        else 400.0
        if thickness > 63.0
        else 420.0
        if thickness > 40.0
        else 440.0
        if thickness > 16.0
        else 460.0
    )
    yield_strength: Annotated[
        float,
        symbol(id="f_y", glyph="f_{y}", description="Selected nominal yield strength", unit="N/mm^2"),
    ] = (
        fy_275
        if steel_grade == 275
        else fy_355
        if steel_grade == 355
        else fy_420
        if steel_grade == 420
        else fy_460
    )

    return {
        "fy_275": fy_275,
        "fy_355": fy_355,
        "fy_420": fy_420,
        "fy_460": fy_460,
        "yield_strength": yield_strength,
    }
