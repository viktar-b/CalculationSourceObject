"""Detailing clearances and EN 1993-1-2 fire section factors for back-to-back equal leg angles."""

import math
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
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10056_angles import (
    calculate as en10056_tolerances,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import (
    AngleSpacing,
    LegThickness,
    RootRadius,
    SideLength,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-equal-angles-detailing-fire",
    title="EN 1993: Back-to-back equal angles detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1 / EN 10056-2:1993",
        "keyOutputs": [
            "flat_leg_width",
            "section_factor",
            "shadow_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing clearances and fire properties", root=True)
def calculate(
    side_length: SideLength = 100.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    angle_spacing: AngleSpacing = 10.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length (t_t < h_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face (r_root + r_toe <= h_t - t_t)."
    assert (
        angle_spacing <= 3.0 * thickness
    ), "Packing thickness must not exceed 3 * t_t for closely spaced back-to-back detailing."

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Back-to-back equal leg angles with leg length h_t, thickness t_t, "
            "spacing s_t, overall breadth b_total, root radius r_root, and toe radius r_toe."
        ),
        alt=(
            "Schematic pair of equal leg angles arranged back-to-back in a T shape "
            "separated by gap s_t, showing overall breadth b_total, leg length h_t, "
            "thickness t_t, root radius r_root, toe radius r_toe, centroid C, and axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Exposed perimeter P_{sec} deducts the touching vertical backs (2 h_{t}) when s_{t} = 0 and includes all faces of both angles when s_{t} > 0; 3-sided unprotected exposure shields only the horizontal steel legs 2 h_{t} (excluding gap s_{t}), while 3-sided box encasement uses 2 h_{t} + b_{total}.\n"
            "- EN 10056-2 tolerances are evaluated per single angle; maximum stem envelope t_{stem,max} adds both leg thickness tolerances 2 Δ_{t}."
        ),
    )

    reference_member_length: Final[
        Annotated[
            float,
            symbol(
                id="L_ref",
                glyph="L_{ref}",
                description="Reference bar length for EN 10056-2 tolerance evaluation",
                unit="mm",
            ),
        ]
    ] = 6000.0

    profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
    )

    with document_section(id="single-angle-basis", title="Single-angle tolerance basis"):
        single_angle_mass: Annotated[
            float,
            symbol(
                id="m_1",
                glyph="m_{1}",
                description="Nominal mass per unit length of one angle",
                unit="kg/m",
            ),
        ] = profile["mass_per_metre"] / 2.0

    tolerances = en10056_tolerances(
        leg_depth=side_length,
        leg_width=side_length,
        leg_thickness=thickness,
        member_length=reference_member_length,
        nominal_mass_per_metre=single_angle_mass,
    )

    with document_section(id="detailing", title="Bolting and fabrication detailing dimensions"):
        flat_leg_width: Annotated[
            float,
            symbol(
                id="c_flat",
                glyph="c_{flat}",
                description="Flat inner leg width clear of root fillet and toe rounding",
                unit="mm",
            ),
        ] = side_length - thickness - root_radius - toe_radius

        stem_thickness_overall: Annotated[
            float,
            symbol(
                id="t_stem",
                glyph="t_{stem}",
                description="Nominal combined back-to-back stem width (2 t_t + s_t)",
                unit="mm",
            ),
        ] = 2.0 * thickness + angle_spacing

        maximum_stem_envelope: Annotated[
            float,
            symbol(
                id="t_stem_max",
                glyph="t_{stem,max}",
                description="Upper-bound stem envelope including both EN 10056-2 leg thickness tolerances",
                unit="mm",
            ),
        ] = stem_thickness_overall + 2.0 * tolerances["thickness_tolerance"]

        minimum_backmark_clearance: Annotated[
            int,
            symbol(
                id="g_min",
                glyph="g_{min}",
                description="Minimum heel clearance to clear leg thickness and root fillet (t_t + r_root + 2 mm, rounded up)",
                unit="mm",
            ),
        ] = math.ceil(thickness + root_radius + 2.0)

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Exposed outer perimeter of the angle pair",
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
                description="3-sided unprotected / contour-encased section factor (top steel legs 2 h_t shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (full_perimeter - 2.0 * side_length) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided box-encased section factor",
                unit="m^-1",
            ),
        ] = (
            1000.0
            * 2.0
            * (profile["overall_breadth"] + side_length)
            / profile["area"]
        )

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided box-encased section factor (top breadth b_total shielded)",
                unit="m^-1",
            ),
        ] = (
            1000.0
            * (2.0 * side_length + profile["overall_breadth"])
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
        "overall_breadth": profile["overall_breadth"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "flat_leg_width": flat_leg_width,
        "stem_thickness_overall": stem_thickness_overall,
        "maximum_stem_envelope": maximum_stem_envelope,
        "minimum_backmark_clearance": minimum_backmark_clearance,
        "leg_length_tolerance_plus": tolerances["leg_length_tolerance_plus"],
        "thickness_tolerance": tolerances["thickness_tolerance"],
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
