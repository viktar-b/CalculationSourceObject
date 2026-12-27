"""Nominal steel yield and ultimate strengths per EN 10025-2/-3/-4:2019 and EN 1993-1-1:2005+AC:2009 Table 3.1."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .grades import En10025Part, SteelGrade, StrengthBasis


@calculation(
    id="en1993-yield-strength",
    title="EN 10025-2/-3/-4 & EN 1993-1-1 Table 3.1 yield and ultimate strength",
    metadata={
        "standard": "EN 1993-1-1:2005+AC:2009 Cl. 3.2.1 & Table 3.1 / EN 10025-2/-3/-4:2019",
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
    strength_source: StrengthBasis = 1,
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
    assert (
        strength_source != 2 or thickness <= 80.0
    ), "EN 1993-1-1:2005+AC:2009 Table 3.1 simplified values cover nominal thickness t <= 80 mm only"
    assert (
        strength_source != 2 or not (en10025_part == 2 and steel_grade == 460)
    ), "EN 1993-1-1:2005+AC:2009 Table 3.1 lists S460 only under EN 10025-3 (N/NL) and EN 10025-4 (M/ML)"

    text(
        id="scope",
        content=(
            "Nominal minimum yield strength f_y (R_eH) and tensile strength f_u (R_m) "
            "per EN 1993-1-1 Cl. 3.2.1(1)(a) (EN 10025-2/-3/-4:2019 product standards) "
            "or Cl. 3.2.1(1)(b) (EN 1993-1-1:2005+AC:2009 Table 3.1 simplified values).\n\n"
            "- Part 2 S460 covers long products only.\n"
            "- Superseded EN 10025-4:2004 capped flat products at 120 mm.\n"
            "- Excludes structural hollow sections (use hollow_section_strength for EN 10210-1 and EN 10219-1)."
        ),
    )

    with document_section(
        id="product-standard",
        title="EN 10025-2/-3/-4:2019 product standard values (Cl. 3.2.1(1)(a))",
    ):
        fy_235: Annotated[
            float,
            symbol(
                id="f_y235",
                glyph="f_{y,235}",
                description="Yield strength for S235 (EN 10025-2:2019)",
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
                description="Yield strength for S420N/NL (EN 10025-3:2019)",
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
                description="Yield strength for S420M/ML (EN 10025-4:2019)",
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
                description="Yield strength for S460 (EN 10025-2:2019)",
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
                description="Yield strength for S460N/NL or S460M/ML (EN 10025-3/-4:2019)",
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
        yield_strength_product: Annotated[
            float,
            symbol(
                id="f_y_prod",
                glyph='f_{y,"prod"}',
                description="Product-standard nominal yield strength (EN 10025-2/-3/-4:2019)",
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
                description="Ultimate tensile strength for S235 (EN 10025-2:2019)",
                unit="N/mm^2",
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
                description="Ultimate tensile strength for S420N/NL or S420M/ML (EN 10025-3/-4:2019)",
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
        ultimate_strength_product: Annotated[
            float,
            symbol(
                id="f_u_prod",
                glyph='f_{u,"prod"}',
                description="Product-standard nominal ultimate tensile strength (EN 10025-2/-3/-4:2019)",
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

        applicable(
            id="product-standard-basis",
            targets=("yield_strength_product", "ultimate_strength_product"),
            explanation=(
                "EN 10025-2/-3/-4:2019 product-standard strength lookup applies only when "
                "strength basis s_mat = 1 (Cl. 3.2.1(1)(a))"
            ),
            predicate=strength_source == 1,
        )

    with document_section(
        id="table-3-1",
        title="EN 1993-1-1:2005+AC:2009 Table 3.1 simplified values (Cl. 3.2.1(1)(b))",
    ):
        yield_strength_table31: Annotated[
            float,
            symbol(
                id="f_y_t31",
                glyph="f_{y,T3.1}",
                description="Nominal yield strength per EN 1993-1-1:2005+AC:2009 Table 3.1 (t <= 40 mm / 40 < t <= 80 mm)",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            235.0
            if steel_grade == 235 and thickness <= 40.0
            else 215.0
            if steel_grade == 235
            else 275.0
            if steel_grade == 275 and thickness <= 40.0
            else 255.0
            if steel_grade == 275
            else 355.0
            if steel_grade == 355 and thickness <= 40.0
            else 335.0
            if steel_grade == 355
            else 420.0
            if steel_grade == 420 and thickness <= 40.0
            else 390.0
            if steel_grade == 420
            else 460.0
            if thickness <= 40.0
            else 430.0
        )

        fu_table31_p2: Annotated[
            float,
            symbol(
                id="f_u_t31_p2",
                glyph="f_{u,T3.1,2}",
                description="EN 1993-1-1:2005+AC:2009 Table 3.1 ultimate strength for EN 10025-2 grades",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            360.0
            if steel_grade == 235
            else 430.0
            if steel_grade == 275 and thickness <= 40.0
            else 410.0
            if steel_grade == 275
            else 490.0
            if thickness <= 40.0
            else 470.0
        )
        applicable(
            id="table-3-1-part2",
            targets=("fu_table31_p2",),
            explanation=(
                "EN 1993-1-1:2005+AC:2009 Table 3.1 EN 10025-2 lookup applies only when "
                "s_mat = 2 and p_std = 2"
            ),
            predicate=strength_source == 2 and en10025_part == 2,
        )

        fu_table31_p3: Annotated[
            float,
            symbol(
                id="f_u_t31_p3",
                glyph="f_{u,T3.1,3}",
                description="EN 1993-1-1:2005+AC:2009 Table 3.1 ultimate strength for EN 10025-3 (N/NL) grades",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            390.0
            if steel_grade == 275 and thickness <= 40.0
            else 370.0
            if steel_grade == 275
            else 490.0
            if steel_grade == 355 and thickness <= 40.0
            else 470.0
            if steel_grade == 355
            else 520.0
            if steel_grade == 420
            else 540.0
        )
        applicable(
            id="table-3-1-part3",
            targets=("fu_table31_p3",),
            explanation=(
                "EN 1993-1-1:2005+AC:2009 Table 3.1 EN 10025-3 (N/NL) lookup applies only when "
                "s_mat = 2 and p_std = 3"
            ),
            predicate=strength_source == 2 and en10025_part == 3,
        )

        fu_table31_p4: Annotated[
            float,
            symbol(
                id="f_u_t31_p4",
                glyph="f_{u,T3.1,4}",
                description="EN 1993-1-1:2005+AC:2009 Table 3.1 ultimate strength for EN 10025-4 (M/ML) grades",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            370.0
            if steel_grade == 275 and thickness <= 40.0
            else 360.0
            if steel_grade == 275
            else 470.0
            if steel_grade == 355 and thickness <= 40.0
            else 450.0
            if steel_grade == 355
            else 520.0
            if steel_grade == 420 and thickness <= 40.0
            else 500.0
            if steel_grade == 420
            else 540.0
            if thickness <= 40.0
            else 530.0
        )
        applicable(
            id="table-3-1-part4",
            targets=("fu_table31_p4",),
            explanation=(
                "EN 1993-1-1:2005+AC:2009 Table 3.1 EN 10025-4 (M/ML) lookup applies only when "
                "s_mat = 2 and p_std = 4"
            ),
            predicate=strength_source == 2 and en10025_part == 4,
        )

        ultimate_strength_table31: Annotated[
            float,
            symbol(
                id="f_u_t31",
                glyph="f_{u,T3.1}",
                description="Nominal ultimate tensile strength per EN 1993-1-1:2005+AC:2009 Table 3.1",
                unit="N/mm^2",
            ),
        ] = (
            fu_table31_p2
            if en10025_part == 2
            else fu_table31_p3
            if en10025_part == 3
            else fu_table31_p4
        )

        applicable(
            id="table-3-1-basis",
            targets=("yield_strength_table31", "ultimate_strength_table31"),
            explanation=(
                "EN 1993-1-1:2005+AC:2009 Table 3.1 simplified lookup applies only when "
                "strength basis s_mat = 2 (Cl. 3.2.1(1)(b))"
            ),
            predicate=strength_source == 2,
        )

    with document_section(
        id="selected-strength",
        title="Selected nominal yield and ultimate strength",
    ):
        yield_strength: Annotated[
            float,
            symbol(
                id="f_y",
                glyph="f_{y}",
                description="Selected nominal yield strength",
                unit="N/mm^2",
            ),
        ] = (
            yield_strength_product
            if strength_source == 1
            else yield_strength_table31
        )

        ultimate_strength: Annotated[
            float,
            symbol(
                id="f_u",
                glyph="f_{u}",
                description="Selected nominal ultimate tensile strength",
                unit="N/mm^2",
            ),
        ] = (
            ultimate_strength_product
            if strength_source == 1
            else ultimate_strength_table31
        )

    return {
        "yield_strength": yield_strength,
        "ultimate_strength": ultimate_strength,
    }
