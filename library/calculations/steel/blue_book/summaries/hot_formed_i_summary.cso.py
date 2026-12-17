"""Composed hot-formed I-section summary: gross properties, yield strengths, and plastic axial resistance."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    section,
    symbol,
    text,
)
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.steel.blue_book.sections.hot_formed_i_section.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-hot-formed-i-summary",
    title="Blue Book: Hot-formed I-section and yield strength summary",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 10025-2/-3/-4:2019 / SCI P363",
    },
)
@section(id="summary", title="Section and material summary", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 1056.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 314.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 36.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 64.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 30.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_width > 0, "Section width must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert section_depth > 2 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )

    text(
        id="scope",
        content=(
            "Summary of gross section properties, thickness-stepped nominal "
            "yield strengths, and gross plastic axial resistance for a doubly "
            "symmetric hot-rolled I- or H-section. Default parameters represent "
            "UKB 1016×305×584 in S355 (BS EN 10025-2). Call qualifiers in the "
            "yield-strength sections denote wm (web material, evaluated at t_w) "
            "and fm (flange material, evaluated at t_f). The governing yield "
            "strength f_y,sec is the minimum of the web and flange values, and "
            "N_pl,Rd is computed on the gross area A_t; cross-section "
            "classification and buckling belong in dedicated BS EN 1993-1-1 "
            "checks."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="governing-resistance",
        title="Governing yield strength and plastic axial resistance",
    ):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of section",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

        partial_factor_m0: Annotated[
            float,
            symbol(
                id="gamma_M0",
                glyph="γ_{M0}",
                description="Partial factor for resistance of cross-sections",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.1(1) / UK NA.2.15",
            ),
        ] = 1.0

        plastic_axial_resistance: Annotated[
            float,
            symbol(
                id="N_plRd",
                glyph="N_{pl,Rd}",
                description="Gross plastic axial resistance",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10); factor 1000 converts N to kN",
            ),
        ] = (
            profile["cross_section_area"]
            * governing_yield_strength
            / (1000.0 * partial_factor_m0)
        )

    return {
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "second_moment_of_area_about_major_axis": profile["second_moment_of_area_about_major_axis"],
        "second_moment_of_area_about_minor_axis": profile["second_moment_of_area_about_minor_axis"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "governing_yield_strength": governing_yield_strength,
        "plastic_axial_resistance": plastic_axial_resistance,
    }
