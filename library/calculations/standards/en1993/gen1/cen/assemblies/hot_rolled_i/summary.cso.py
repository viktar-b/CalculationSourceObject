"""Composed hot-rolled I-section summary: gross properties, yield strengths, and plastic axial resistance."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.ndp_types import GammaM0
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-hot-formed-i-summary",
    title="EN 1993: Hot-rolled I-section gross properties, stepped yield strength, and gross plastic axial resistance",
    metadata={
        "standard": "EN 1993-1-1 / EN 10025-2/-3/-4:2019",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "governing_yield_strength",
            "plastic_axial_resistance",
        ],
    },
)
@section(id="summary", title="Section and material summary", root=True)
def calculate(
    section_depth: SectionDepth = 1056.0,
    section_width: SectionWidth = 314.0,
    web_thickness: WebThickness = 36.0,
    flange_thickness: FlangeThickness = 64.0,
    root_radius: RootRadius = 30.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    gamma_m0: GammaM0 = 1.0,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Hot-rolled I-section with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor)."
        ),
        alt=(
            "Schematic hot-rolled I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Steps web and flange yield strengths separately at t_w and t_f per EN 10025-2/-3/-4.\n"
            "- Evaluates unclassified gross plastic axial resistance N_pl,Rd = A_sec * f_y,sec / γ_M0 "
            "(Cl. 6.2.3 Eq. (6.6) tension yielding; Cl. 6.2.4 Eq. (6.10) compression for Class 1–3 only).\n"
            "- Excludes cross-section classification, Class 4 effective areas, net-section fracture, and member buckling."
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

        plastic_axial_resistance: Annotated[
            float,
            symbol(
                id="N_plRd",
                glyph="N_{pl,Rd}",
                description="Unclassified gross plastic axial resistance (Cl. 6.2.3 Eq. (6.6); Class 1–3 Cl. 6.2.4 Eq. (6.10))",
                unit="kN",
            ),
        ] = (
            profile["area"]
            * governing_yield_strength
            / (1000.0 * gamma_m0)
        )

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "governing_yield_strength": governing_yield_strength,
        "plastic_axial_resistance": plastic_axial_resistance,
    }
