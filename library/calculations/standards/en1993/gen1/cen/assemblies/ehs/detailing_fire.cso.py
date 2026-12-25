"""Detailing geometry and EN 1993-1-2 fire section factors for elliptical hollow sections (EHS)."""

from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.critical_temperature import (
    calculate as fire_critical_temperature,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import MajorOuterDiameter, MinorOuterDiameter, WallThickness


@calculation(
    id="en1993-ehs-detailing-fire",
    title="EN 1993: Elliptical hollow section detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1",
        "keyOutputs": [
            "surface_area_per_tonne",
            "section_factor",
            "shadow_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing geometry and fire properties", root=True)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Elliptical hollow section (EHS) with major outer diameter h_t, "
            "minor outer diameter b_t, and wall thickness t_t."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Elliptical hollow sections make only line contact with a flat soffit slab, so EN 1993-1-2 Table 4.2 unprotected/contour exposure retains the full outer ellipse perimeter ([A_{m}/V]_{3,p} = [A_{m}/V]_{4,p}), whereas 3-sided box encasement uses 2 h_{t} + b_{t} per Table 4.3.\n"
            "- Under 4-sided fire exposure the convex elliptical perimeter yields k_{sh} = 1.0 per EN 1993-1-2 Cl. 4.2.5.1; reduces continuously to CHS when h_{t} = b_{t}."
        ),
    )

    profile = section_properties(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
    )

    with document_section(id="detailing", title="Connection detailing geometry"):
        major_inside_diameter: Annotated[
            float,
            symbol(
                id="h_in",
                glyph='h_{"in"}',
                description="Nominal internal major bore diameter",
                unit="mm",
            ),
        ] = major_outer_diameter - 2.0 * wall_thickness

        minor_inside_diameter: Annotated[
            float,
            symbol(
                id="b_in",
                glyph='b_{"in"}',
                description="Nominal internal minor bore diameter",
                unit="mm",
            ),
        ] = minor_outer_diameter - 2.0 * wall_thickness

        flat_face_width: Final[
            Annotated[
                float,
                symbol(
                    id="b_flat",
                    glyph="b_{flat}",
                    description="Flat external face width (zero for elliptical tube; profiled saddle or end-plate detailing required)",
                    unit="mm",
                ),
            ]
        ] = 0.0

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer ellipse perimeter",
                unit="mm",
            ),
        ] = 1000.0 * profile["surface_area_per_metre"]

    with document_section(
        id="fire-section-factors",
        title="Fire section factors (EN 1993-1-2 Tables 4.2 & 4.3)",
    ):
        section_factor_4_profile: Annotated[
            float,
            symbol(
                id="A_m_V_4p",
                glyph="[A_{m}/V]_{4,p}",
                description="4-sided unprotected / contour-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * full_perimeter / profile["area"]

        section_factor_3_profile: Annotated[
            float,
            symbol(
                id="A_m_V_3p",
                glyph="[A_{m}/V]_{3,p}",
                description="3-sided unprotected / contour-encased section factor (full perimeter; line contact only)",
                unit="m^-1",
                comment="Flat slab line contact leaves full outer ellipse perimeter exposed",
            ),
        ] = section_factor_4_profile

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided rectangular box-encased section factor",
                unit="m^-1",
            ),
        ] = (
            1000.0
            * 2.0
            * (minor_outer_diameter + major_outer_diameter)
            / profile["area"]
        )

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided rectangular box-encased section factor (top side b_t shielded)",
                unit="m^-1",
            ),
        ] = (
            1000.0
            * (2.0 * major_outer_diameter + minor_outer_diameter)
            / profile["area"]
        )

        profile_section_factor: Annotated[
            float,
            symbol(
                id="A_m_V_p",
                glyph='[A_{m}/V]_{"prof"}',
                description="Unprotected profile section factor for selected exposure",
                unit="m^-1",
            ),
        ] = (
            section_factor_4_profile
            if exposure_sides == 4
            else section_factor_3_profile
        )

        box_section_factor: Annotated[
            float,
            symbol(
                id="A_m_V_b",
                glyph="[A_{m}/V]_{b}",
                description="Box-encased section factor for selected exposure",
                unit="m^-1",
            ),
        ] = (
            section_factor_4_box
            if exposure_sides == 4
            else section_factor_3_box
        )

        section_factor: Annotated[
            float,
            symbol(
                id="A_m_V",
                glyph="A_{m}/V",
                description="Selected fire section factor (A_m/V or A_p/V)",
                unit="m^-1",
            ),
        ] = (
            profile_section_factor
            if protection_type == 1
            else box_section_factor
        )

    fire_critical = fire_critical_temperature(
        utilization_degree=utilization_degree,
        profile_section_factor=profile_section_factor,
        box_section_factor=box_section_factor,
        shadow_section_type=2,
    )

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "major_inside_diameter": major_inside_diameter,
        "minor_inside_diameter": minor_inside_diameter,
        "flat_face_width": flat_face_width,
        "full_perimeter": full_perimeter,
        "section_factor_4_profile": section_factor_4_profile,
        "section_factor_3_profile": section_factor_3_profile,
        "section_factor_4_box": section_factor_4_box,
        "section_factor_3_box": section_factor_3_box,
        "profile_section_factor": profile_section_factor,
        "box_section_factor": box_section_factor,
        "section_factor": section_factor,
        "shadow_factor": fire_critical["shadow_factor"],
        "effective_section_factor": fire_critical["effective_section_factor"],
        "critical_temperature": fire_critical["critical_temperature"],
        "yield_reduction_at_critical": fire_critical["yield_reduction_at_critical"],
    }
