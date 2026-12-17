"""Composed Blue Book starter: hot-formed I-section with web and flange yield strengths."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text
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
        "standard": "BS EN 1993-1-1 / BS EN 10025-2",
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
    text(
        id="scope",
        content=(
            "Composed Blue Book entry report proving shared-plus-themed reuse: "
            "it combines gross hot-formed I-section properties with thickness-stepped "
            "web and flange yield strengths from shared/en1993/material/yield_strength. "
            "Uses the governing (minimum) element yield strength and computes "
            "gross plastic axial resistance N_pl,Rd as an illustrative handoff; "
            "cross-section classification and buckling belong in dedicated EC3 checks."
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

    governing_yield_strength: Annotated[
        float,
        symbol(
            id="f_ysec",
            glyph="f_{y,sec}",
            description="Governing nominal yield strength of section",
            unit="N/mm^2",
        ),
    ] = min(web_material["yield_strength"], flange_material["yield_strength"])

    plastic_axial_resistance: Annotated[
        float,
        symbol(
            id="N_plRd",
            glyph="N_{pl,Rd}",
            description="Gross plastic axial resistance (gamma_M0 = 1.0)",
            unit="kN",
        ),
    ] = profile["cross_section_area"] * governing_yield_strength / 1000.0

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
