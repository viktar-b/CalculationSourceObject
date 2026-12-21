"""Nominal steel yield and ultimate strengths stepped by thickness across BS EN 10025-2:2019, -3:2019, and -4:2019."""

from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from .grades import En10025Part, SteelGrade


@calculation(
    id="en1993-yield-strength",
    title="EN 10025-2/-3/-4 nominal yield and ultimate strength",
    metadata={
        "standard": "BS EN 10025-2:2019 / -3:2019 / -4:2019 / BS EN 1993-1-1",
        "keyOutputs": ["yield_strength", "ultimate_strength"],
    },
)
@section(id="yield-strength", title="Nominal yield and ultimate strength", root=True)
def calculate(
    thickness: Annotated[
        float,
        symbol(glyph="t_{el}", description="Nominal element thickness", unit="mm"),
        bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
    ] = 16.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert (
        en10025_part != 2 or steel_grade != 460 or thickness >= 3.0
    ), "S460 under EN 10025-2 applies only to long products with 3 <= t <= 150 mm"

    text(
        id="scope",
        content=(
            "Nominal minimum yield strength R_eH (f_y) and tensile strength R_m (f_u) "
            "per BS EN 10025-2:2019 (Table 6), -3:2019 (Table 4), and -4:2019 (Table 4) "
            "for UK NA.2.4 to BS EN 1993-1-1.\n\n"
            "- Part 2 S460 covers long products only.\n"
            "- Superseded EN 10025-4:2004 capped flat products at 120 mm.\n"
            "- Excludes structural hollow sections (use hollow_section_strength for EN 10210-1 and EN 10219-1)."
        ),
    )

    fy_235: Annotated[
        float,
        symbol(
            id="f_y235",
            glyph="f_{y,235}",
            description="Yield strength for S235 (BS EN 10025-2:2019)",
            unit="N/mm^2",
            conditional="table",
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
    fy_275: Annotated[
        float,
        symbol(
            id="f_y275",
            glyph="f_{y,275}",
            description="Yield strength for S275 (selected EN 10025 part)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        240.0
        if thickness > 100.0 and en10025_part == 4
        else 225.0
        if thickness > 100.0
        else 245.0
        if thickness > 80.0 and en10025_part == 4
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
        symbol(
            id="f_y355",
            glyph="f_{y,355}",
            description="Yield strength for S355 (selected EN 10025 part)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        320.0
        if thickness > 100.0 and en10025_part == 4
        else 295.0
        if thickness > 100.0
        else 325.0
        if thickness > 80.0 and en10025_part == 4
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
            glyph='f_{y,420"N"}',
            description="Yield strength for S420N/NL (BS EN 10025-3:2019)",
            unit="N/mm^2",
            conditional="table",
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
            conditional="table",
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
            conditional="table",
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
    fy_460_fg: Annotated[
        float,
        symbol(
            id="f_y460fg",
            glyph="f_{y,460,fg}",
            description="Yield strength for S460N/NL or S460M/ML (BS EN 10025-3/-4:2019)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        385.0
        if thickness > 100.0 and en10025_part == 4
        else 380.0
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
        else fy_420_m
        if steel_grade == 420 and en10025_part == 4
        else fy_420_n
        if steel_grade == 420
        else fy_460_p2
        if en10025_part == 2
        else fy_460_fg
    )

    fu_235: Annotated[
        float,
        symbol(
            id="f_u235",
            glyph="f_{u,235}",
            description="Ultimate tensile strength for S235 (BS EN 10025-2:2019)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = 350.0 if thickness > 100.0 else 360.0
    fu_275: Annotated[
        float,
        symbol(
            id="f_u275",
            glyph="f_{u,275}",
            description="Ultimate tensile strength for S275 (selected EN 10025 part)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        400.0
        if en10025_part == 2 and thickness > 100.0
        else 410.0
        if en10025_part == 2 and thickness >= 3.0
        else 430.0
        if en10025_part == 2
        else 350.0
        if en10025_part == 3 and thickness > 100.0
        else 370.0
        if en10025_part == 3
        else 350.0
        if thickness > 63.0
        else 360.0
        if thickness > 40.0
        else 370.0
    )
    fu_355: Annotated[
        float,
        symbol(
            id="f_u355",
            glyph="f_{u,355}",
            description="Ultimate tensile strength for S355 (selected EN 10025 part)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        450.0
        if en10025_part == 2 and thickness > 100.0
        else 470.0
        if en10025_part == 2 and thickness >= 3.0
        else 510.0
        if en10025_part == 2
        else 450.0
        if en10025_part == 3 and thickness > 100.0
        else 470.0
        if en10025_part == 3
        else 430.0
        if thickness > 100.0
        else 440.0
        if thickness > 63.0
        else 450.0
        if thickness > 40.0
        else 470.0
    )
    fu_420: Annotated[
        float,
        symbol(
            id="f_u420",
            glyph="f_{u,420}",
            description="Ultimate tensile strength for S420N/NL or S420M/ML (BS EN 10025-3/-4:2019)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        500.0
        if en10025_part == 3 and thickness > 100.0
        else 520.0
        if en10025_part == 3
        else 460.0
        if thickness > 100.0
        else 470.0
        if thickness > 80.0
        else 480.0
        if thickness > 63.0
        else 500.0
        if thickness > 40.0
        else 520.0
    )
    fu_460: Annotated[
        float,
        symbol(
            id="f_u460",
            glyph="f_{u,460}",
            description="Ultimate tensile strength for S460 (selected EN 10025 part)",
            unit="N/mm^2",
            conditional="table",
        ),
    ] = (
        530.0
        if en10025_part == 2 and thickness > 100.0
        else 550.0
        if en10025_part == 2
        else 530.0
        if en10025_part == 3 and thickness > 100.0
        else 540.0
        if en10025_part == 3
        else 490.0
        if thickness > 100.0
        else 500.0
        if thickness > 80.0
        else 510.0
        if thickness > 63.0
        else 530.0
        if thickness > 40.0
        else 540.0
    )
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
