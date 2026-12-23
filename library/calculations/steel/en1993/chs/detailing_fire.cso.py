"""Detailing geometry and EN 1993-1-2 fire section factors for circular hollow sections (CHS)."""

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
from _cso_bindings.shared.en1993.fire.critical_temperature import (
    calculate as fire_critical_temperature,
)
from _cso_bindings.shared.en1993.fire.section_factor import (
    calculate as fire_section_factor,
)
from _cso_bindings.steel.en1993.chs.properties import (
    calculate as section_properties,
)
from shared.en1993.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import OutsideDiameter, WallThickness


@calculation(
    id="en1993-chs-detailing-fire",
    title="EN 1993: Circular hollow section detailing and fire properties",
    metadata={
        "standard": "BS EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1",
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
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert (
        wall_thickness < outside_diameter / 2.0
    ), "Wall thickness must be less than half the outside diameter (t_t < d_out / 2)"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Circular hollow section (CHS) with outside diameter d_out and wall thickness t_t.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Circular hollow sections are convex with no re-entrant shadow cavities, so EN 1993-1-2 Cl. 4.2.5.1 yields k_{sh} = 1.0.\n"
            "- Square box encasement around a circular tube has perimeter 4 d_{out} > π d_{out}, giving a larger box section factor than the unprotected tube perimeter."
        ),
    )

    profile = section_properties(
        outside_diameter=outside_diameter,
        wall_thickness=wall_thickness,
    )

    with document_section(id="detailing", title="Connection detailing geometry"):
        inside_diameter: Annotated[
            float,
            symbol(
                id="d_in",
                glyph='d_{"in"}',
                description="Nominal internal bore diameter",
                unit="mm",
            ),
        ] = outside_diameter - 2.0 * wall_thickness

        flat_face_width: Final[
            Annotated[
                float,
                symbol(
                    id="b_flat",
                    glyph="b_{flat}",
                    description="Flat external face width (zero for circular tube; profiled saddle or end-plate detailing required)",
                    unit="mm",
                ),
            ]
        ] = 0.0

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer circumference",
                unit="mm",
            ),
        ] = 1000.0 * profile["surface_area_per_metre"]

    fire_factor = fire_section_factor(
        area=profile["area"],
        full_perimeter=full_perimeter,
        width=outside_diameter,
        depth=outside_diameter,
        exposure_sides=exposure_sides,
        protection_type=protection_type,
    )

    fire_critical = fire_critical_temperature(
        utilization_degree=utilization_degree,
        profile_section_factor=fire_factor["profile_section_factor"],
        box_section_factor=fire_factor["box_section_factor"],
        shadow_section_type=2,
    )

    with document_section(
        id="fire-section-factors",
        title="Canonical fire section factors (EN 1993-1-2 Tables 4.2 & 4.3)",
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
                description="3-sided unprotected / contour-encased section factor (top width d_out shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (full_perimeter - outside_diameter) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided square box-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * 4.0 * outside_diameter / profile["area"]

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided square box-encased section factor (top side shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * 3.0 * outside_diameter / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "inside_diameter": inside_diameter,
        "flat_face_width": flat_face_width,
        "full_perimeter": full_perimeter,
        "section_factor_4_profile": section_factor_4_profile,
        "section_factor_3_profile": section_factor_3_profile,
        "section_factor_4_box": section_factor_4_box,
        "section_factor_3_box": section_factor_3_box,
        "profile_section_factor": fire_factor["profile_section_factor"],
        "box_section_factor": fire_factor["box_section_factor"],
        "section_factor": fire_factor["section_factor"],
        "shadow_factor": fire_critical["shadow_factor"],
        "effective_section_factor": fire_critical["effective_section_factor"],
        "critical_temperature": fire_critical["critical_temperature"],
        "yield_reduction_at_critical": fire_critical["yield_reduction_at_critical"],
    }
