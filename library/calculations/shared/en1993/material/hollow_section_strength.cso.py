"""Nominal yield and ultimate strengths for hot-finished (BS EN 10210-1) and cold-formed (BS EN 10219-1) structural hollow sections."""

from typing import Annotated, Final

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from .grades import HollowSteelDelivery, ManufacturingProcess, SteelGrade


@calculation(
    id="en1993-hollow-section-strength",
    title="EN 10210-1 / EN 10219-1 hollow section material strength",
    metadata={
        "standard": "BS EN 10210-1:2006 Tables A.3, B.3 / BS EN 10219-1:2006 Tables A.3, B.4, B.5 / BS EN 1993-1-1",
        "keyOutputs": ["yield_strength", "ultimate_strength"],
    },
)
@section(
    id="hollow-section-strength",
    title="Hollow section nominal yield and ultimate strength",
    root=True,
)
def calculate(
    thickness: Annotated[
        float,
        symbol(glyph="t_{el}", description="Nominal wall thickness", unit="mm"),
        bounds(gt=0, le=65.0, reason="BS EN 10210-1:2006 (<= 65 mm)"),
    ] = 10.0,
    steel_grade: SteelGrade = 355,
    manufacturing_process: ManufacturingProcess = 1,
    delivery_condition: HollowSteelDelivery = 1,
) -> CalculationResults:
    assert (
        manufacturing_process != 2 or thickness <= 40.0
    ), "Cold-formed hollow sections (BS EN 10219-1:2006) cover nominal wall thickness t <= 40 mm"
    assert (
        manufacturing_process != 1 or delivery_condition != 3
    ), "Hot-finished hollow sections (BS EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    assert (
        delivery_condition != 1 or steel_grade <= 355
    ), "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    assert (
        delivery_condition == 1 or steel_grade != 235
    ), "S235 is only covered as non-alloy steel (S235JRH)"
    assert (
        manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420
    ), "BS EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"

    text(
        id="scope",
        content=(
            "- Returns basic material yield strength f_yb for cold-formed hollow sections "
            "(excludes cold-forming average yield enhancement f_ya per EN 1993-1-3 Cl. 3.2.2).\n"
            "- Excludes open rolled plates and sections (use yield_strength for EN 10025-2/-3/-4)."
        ),
    )

    fy_235: Annotated[
        float,
        symbol(
            id="f_y235",
            glyph="f_{y,235}",
            description="Yield strength for S235JRH (EN 10210-1 / EN 10219-1 Table A.3)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 215.0 if thickness > 40.0 else 225.0 if thickness > 16.0 else 235.0

    fy_275: Annotated[
        float,
        symbol(
            id="f_y275",
            glyph="f_{y,275}",
            description="Yield strength for S275 hollow sections (EN 10210-1 / EN 10219-1)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 255.0 if thickness > 40.0 else 265.0 if thickness > 16.0 else 275.0

    fy_355: Annotated[
        float,
        symbol(
            id="f_y355",
            glyph="f_{y,355}",
            description="Yield strength for S355 hollow sections (EN 10210-1 / EN 10219-1)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 335.0 if thickness > 40.0 else 345.0 if thickness > 16.0 else 355.0

    fy_420: Annotated[
        float,
        symbol(
            id="f_y420",
            glyph="f_{y,420}",
            description="Yield strength for S420NH/NLH (EN 10210-1) or S420MH/MLH (EN 10219-1)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 390.0 if thickness > 40.0 else 400.0 if thickness > 16.0 else 420.0

    fy_460: Annotated[
        float,
        symbol(
            id="f_y460",
            glyph="f_{y,460}",
            description="Yield strength for S460NH/NLH (EN 10210-1 / EN 10219-1) or S460MH/MLH (EN 10219-1)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 430.0 if thickness > 40.0 else 440.0 if thickness > 16.0 else 460.0

    yield_strength: Annotated[
        float,
        symbol(
            id="f_y",
            glyph="f_{y}",
            description="Selected nominal yield strength",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        fy_235
        if steel_grade == 235
        else fy_275
        if steel_grade == 275
        else fy_355
        if steel_grade == 355
        else fy_420
        if steel_grade == 420
        else fy_460
    )

    fu_235: Final[Annotated[
        float,
        symbol(
            id="f_u235",
            glyph="f_{u,235}",
            description="Ultimate tensile strength for S235JRH (EN 10210-1 / EN 10219-1 Table A.3)",
            unit="N/mm^2",
        ),
    ]] = 360.0

    fu_275: Annotated[
        float,
        symbol(
            id="f_u275",
            glyph="f_{u,275}",
            description="Ultimate tensile strength for S275 hollow sections",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        410.0
        if delivery_condition == 1 and thickness >= 3.0
        else 430.0
        if delivery_condition == 1
        else 370.0
        if delivery_condition == 2
        else 360.0
    )

    fu_355: Annotated[
        float,
        symbol(
            id="f_u355",
            glyph="f_{u,355}",
            description="Ultimate tensile strength for S355 hollow sections",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        510.0
        if delivery_condition == 1 and thickness < 3.0
        else 450.0
        if delivery_condition == 3
        else 470.0
    )

    fu_420: Annotated[
        float,
        symbol(
            id="f_u420",
            glyph="f_{u,420}",
            description="Ultimate tensile strength for S420NH/NLH (EN 10210-1) or S420MH/MLH (EN 10219-1)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 520.0 if delivery_condition == 2 else 500.0

    fu_460: Annotated[
        float,
        symbol(
            id="f_u460",
            glyph="f_{u,460}",
            description="Ultimate tensile strength for S460NH/NLH or S460MH/MLH",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 540.0 if delivery_condition == 2 else 530.0

    ultimate_strength: Annotated[
        float,
        symbol(
            id="f_u",
            glyph="f_{u}",
            description="Selected nominal ultimate tensile strength",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        fu_235
        if steel_grade == 235
        else fu_275
        if steel_grade == 275
        else fu_355
        if steel_grade == 355
        else fu_420
        if steel_grade == 420
        else fu_460
    )

    return {
        "yield_strength": yield_strength,
        "ultimate_strength": ultimate_strength,
    }
