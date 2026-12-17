"""Nominal steel yield strength stepped by thickness across EN 10025-2, -3, and -4."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text

from .grades import En10025Part, SteelGrade


@calculation(
    id="en1993-yield-strength",
    title="EN 10025-2/-3/-4 nominal yield strength",
    metadata={
        "standard": "BS EN 10025-2/-3/-4 / BS EN 1993-1-1",
    },
)
@section(id="yield-strength", title="Nominal yield strength", root=True)
def calculate(
    thickness: Annotated[
        float,
        symbol(glyph="t_{el}", description="Nominal element thickness", unit="mm"),
    ] = 16.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert thickness > 0, "Element thickness must be positive"
    assert thickness <= 150.0, "Element thickness must not exceed 150 mm"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and thickness > 120.0
    ), "EN 10025-4 S420M/S460M table values here cover thicknesses up to 120 mm"

    text(
        id="scope",
        content=(
            "Thickness-stepped nominal minimum yield strength R_eH per "
            "EN 10025-2:2019 (S235, S275, S355, S460), EN 10025-3 (S275N/NL, "
            "S355N/NL, S420N/NL, S460N/NL), and EN 10025-4 (S275M/ML, S355M/ML, "
            "S420M/ML, S460M/ML), supporting the UK National Annex (NA.2.4) to "
            "BS EN 1993-1-1. Covers up to 150 mm (120 mm for S420M/S460M); verify "
            "against published BS EN product standards and EN 10210-1/10219-1 for "
            "hollow sections before project use."
        ),
    )

    fy_235: Annotated[
        float,
        symbol(
            id="f_y235",
            glyph="f_{y,235}",
            description="Yield strength for S235 (EN 10025-2)",
            unit="N/mm^2",
        ),
    ] = (
        195.0
        if thickness > 100.0
        else 215.0
        if thickness > 40.0
        else 225.0
        if thickness > 16.0
        else 235.0
    )
    fy_275_120: Annotated[
        float,
        symbol(
            id="f_y275_120",
            glyph="f_{y,275,120}",
            description="Yield strength for S275 at 100 < t <= 120 mm",
            unit="N/mm^2",
        ),
    ] = 235.0 if en10025_part == 4 else 225.0
    fy_275_hi: Annotated[
        float,
        symbol(
            id="f_y275_hi",
            glyph="f_{y,275,hi}",
            description="Yield strength for S275 at t > 100 mm",
            unit="N/mm^2",
        ),
    ] = 225.0 if thickness > 120.0 else fy_275_120
    fy_275: Annotated[
        float,
        symbol(
            id="f_y275",
            glyph="f_{y,275}",
            description="Yield strength for S275 (selected EN 10025 part)",
            unit="N/mm^2",
        ),
    ] = (
        fy_275_hi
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
    fy_355_120: Annotated[
        float,
        symbol(
            id="f_y355_120",
            glyph="f_{y,355,120}",
            description="Yield strength for S355 at 100 < t <= 120 mm",
            unit="N/mm^2",
        ),
    ] = 300.0 if en10025_part == 4 else 295.0
    fy_355_150: Annotated[
        float,
        symbol(
            id="f_y355_150",
            glyph="f_{y,355,150}",
            description="Yield strength for S355 at 120 < t <= 150 mm",
            unit="N/mm^2",
        ),
    ] = 290.0 if en10025_part == 4 else 295.0
    fy_355_hi: Annotated[
        float,
        symbol(
            id="f_y355_hi",
            glyph="f_{y,355,hi}",
            description="Yield strength for S355 at t > 100 mm",
            unit="N/mm^2",
        ),
    ] = fy_355_150 if thickness > 120.0 else fy_355_120
    fy_355: Annotated[
        float,
        symbol(
            id="f_y355",
            glyph="f_{y,355}",
            description="Yield strength for S355 (selected EN 10025 part)",
            unit="N/mm^2",
        ),
    ] = (
        fy_355_hi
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
    fy_420_n: Annotated[
        float,
        symbol(
            id="f_y420n",
            glyph="f_{y,420N}",
            description="Yield strength for S420N/NL (EN 10025-3)",
            unit="N/mm^2",
        ),
    ] = (
        340.0
        if thickness > 100.0
        else 360.0
        if thickness > 80.0
        else 370.0
        if thickness > 63.0
        else 390.0
        if thickness > 40.0
        else 400.0
        if thickness > 16.0
        else 420.0
    )
    fy_420_m: Annotated[
        float,
        symbol(
            id="f_y420m",
            glyph="f_{y,420M}",
            description="Yield strength for S420M/ML (EN 10025-4, t <= 120 mm)",
            unit="N/mm^2",
        ),
    ] = (
        365.0
        if thickness > 100.0
        else 370.0
        if thickness > 80.0
        else 380.0
        if thickness > 63.0
        else 390.0
        if thickness > 40.0
        else 400.0
        if thickness > 16.0
        else 420.0
    )
    fy_460_p2: Annotated[
        float,
        symbol(
            id="f_y460p2",
            glyph="f_{y,460,2}",
            description="Yield strength for S460 (EN 10025-2:2019)",
            unit="N/mm^2",
        ),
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
    fy_460_fg_120: Annotated[
        float,
        symbol(
            id="f_y460_hi",
            glyph="f_{y,460,hi}",
            description="Yield strength for S460 fine-grain at t > 100 mm",
            unit="N/mm^2",
        ),
    ] = 385.0 if en10025_part == 4 else 380.0
    fy_460_fg: Annotated[
        float,
        symbol(
            id="f_y460fg",
            glyph="f_{y,460,fg}",
            description="Yield strength for S460N/NL or S460M/ML (EN 10025-3/-4)",
            unit="N/mm^2",
        ),
    ] = (
        fy_460_fg_120
        if thickness > 100.0
        else 400.0
        if thickness > 80.0
        else 410.0
        if thickness > 63.0
        else 430.0
        if thickness > 40.0
        else 440.0
        if thickness > 16.0
        else 460.0
    )
    fy_420: Annotated[
        float,
        symbol(
            id="f_y420",
            glyph="f_{y,420}",
            description="Yield strength for S420 (selected fine-grain part)",
            unit="N/mm^2",
        ),
    ] = fy_420_m if en10025_part == 4 else fy_420_n
    fy_460: Annotated[
        float,
        symbol(
            id="f_y460",
            glyph="f_{y,460}",
            description="Yield strength for S460 (selected EN 10025 part)",
            unit="N/mm^2",
        ),
    ] = fy_460_p2 if en10025_part == 2 else fy_460_fg
    yield_strength: Annotated[
        float,
        symbol(
            id="f_y",
            glyph="f_{y}",
            description="Selected nominal yield strength",
            unit="N/mm^2",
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

    return {
        "fy_235": fy_235,
        "fy_275": fy_275,
        "fy_355": fy_355,
        "fy_420": fy_420,
        "fy_460": fy_460,
        "yield_strength": yield_strength,
    }
