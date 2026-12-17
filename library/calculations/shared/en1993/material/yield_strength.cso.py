"""Nominal steel yield strength stepped by thickness across BS EN 10025-2:2019, -3:2019, and -4:2019."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text

from .grades import En10025Part, SteelGrade


@calculation(
    id="en1993-yield-strength",
    title="EN 10025-2/-3/-4 nominal yield strength",
    metadata={
        "standard": "BS EN 10025-2:2019 / -3:2019 / -4:2019 / BS EN 1993-1-1",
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
        steel_grade == 235
        or steel_grade == 275
        or steel_grade == 355
        or steel_grade == 420
        or steel_grade == 460
    ), "Steel grade must be 235, 275, 355, 420, or 460"
    assert (
        en10025_part == 2 or en10025_part == 3 or en10025_part == 4
    ), "EN 10025 part must be 2, 3, or 4"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"

    text(
        id="scope",
        content=(
            "Thickness-stepped nominal minimum yield strength R_eH per "
            "BS EN 10025-2:2019 (S235, S275, S355, S460), BS EN 10025-3:2019 "
            "(S275N/NL, S355N/NL, S420N/NL, S460N/NL), and BS EN 10025-4:2019 "
            "(Table 4: S275M/ML, S355M/ML, S420M/ML, S460M/ML), supporting the "
            "UK National Annex (NA.2.4) to BS EN 1993-1-1. Covers nominal "
            "thicknesses up to 150 mm for all listed grades. Product-form "
            "notes: BS EN 10025-2:2019 S460JR/J0/J2/K2 covers long products "
            "with 3 <= t <= 150 mm only; BS EN 10025-4:2019 Table 4 covers "
            "S275M/ML through S460M/ML up to 150 mm (superseded EN 10025-4:2004 "
            "capped flat products at 120 mm and long products at 150 mm — "
            "verify product form and project-specified edition). Verify against "
            "published BS EN product standards and BS EN 10210-1 / BS EN 10219-1 "
            "for hollow sections before project use."
        ),
    )

    fy_235: Annotated[
        float,
        symbol(
            id="f_y235",
            glyph="f_{y,235}",
            description="Yield strength for S235 (BS EN 10025-2:2019)",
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
    fy_275_100: Annotated[
        float,
        symbol(
            id="f_y275_100",
            glyph="f_{y,275,100}",
            description="Yield strength for S275 at 80 < t <= 100 mm",
            unit="N/mm^2",
        ),
    ] = 245.0 if en10025_part == 4 else 235.0
    fy_275_hi: Annotated[
        float,
        symbol(
            id="f_y275_hi",
            glyph="f_{y,275,hi}",
            description="Yield strength for S275 at 100 < t <= 150 mm",
            unit="N/mm^2",
        ),
    ] = 240.0 if en10025_part == 4 else 225.0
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
        else fy_275_100
        if thickness > 80.0
        else 245.0
        if thickness > 63.0
        else 255.0
        if thickness > 40.0
        else 265.0
        if thickness > 16.0
        else 275.0
    )
    fy_355_100: Annotated[
        float,
        symbol(
            id="f_y355_100",
            glyph="f_{y,355,100}",
            description="Yield strength for S355 at 80 < t <= 100 mm",
            unit="N/mm^2",
        ),
    ] = 325.0 if en10025_part == 4 else 315.0
    fy_355_hi: Annotated[
        float,
        symbol(
            id="f_y355_hi",
            glyph="f_{y,355,hi}",
            description="Yield strength for S355 at 100 < t <= 150 mm",
            unit="N/mm^2",
        ),
    ] = 320.0 if en10025_part == 4 else 295.0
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
        else fy_355_100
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
            glyph='f_{y,420"N"}',
            description="Yield strength for S420N/NL (BS EN 10025-3:2019)",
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
            glyph='f_{y,420"M"}',
            description="Yield strength for S420M/ML (BS EN 10025-4:2019)",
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
            description="Yield strength for S460 (BS EN 10025-2:2019)",
            unit="N/mm^2",
            comment="Long products, 3 <= t <= 150 mm only",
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
    fy_460_fg_hi: Annotated[
        float,
        symbol(
            id="f_y460_hi",
            glyph="f_{y,460,hi}",
            description="Yield strength for S460 fine-grain at 100 < t <= 150 mm",
            unit="N/mm^2",
        ),
    ] = 385.0 if en10025_part == 4 else 380.0
    fy_460_fg: Annotated[
        float,
        symbol(
            id="f_y460fg",
            glyph="f_{y,460,fg}",
            description="Yield strength for S460N/NL or S460M/ML (BS EN 10025-3/-4:2019)",
            unit="N/mm^2",
        ),
    ] = (
        fy_460_fg_hi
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
