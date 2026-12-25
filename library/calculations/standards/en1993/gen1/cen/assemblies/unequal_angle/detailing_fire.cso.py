"""Detailing clearances and EN 1993-1-2 fire section factors for hot-rolled unequal leg angles."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.section_factor import (
    calculate as fire_section_factor,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10056_angles import (
    calculate as en10056_tolerances,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import (
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle-detailing-fire",
    title="EN 1993: Unequal leg angle detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1 / EN 10056-2:1993",
        "keyOutputs": [
            "flat_short_leg_width",
            "section_factor",
            "shadow_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing clearances and fire properties", root=True)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Unequal leg angle with long leg h_t, short leg b_t, thickness t_t, "
            "inner root fillet r_root = r_1, and toe rounding r_toe = r_2."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with vertical long leg h_t, "
            "horizontal short leg b_t, thickness t_t, root fillet r_root, rounded "
            "toes r_toe, centroid C, and geometric/principal axes."
        ),
    )

    text(
        id="scope",
        content=(
            "- Flat bolting widths c_{flat,h} and c_{flat,b} deduct thickness, root fillet, and toe rounding; 3-sided exposure shields the outer short leg b_{t}.\n"
            "- Reduces identically to equal-leg angle detailing and fire properties when h_{t} = b_{t}."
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
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
    )

    tolerances = en10056_tolerances(
        leg_depth=long_leg,
        leg_width=short_leg,
        leg_thickness=thickness,
        member_length=reference_member_length,
        nominal_mass_per_metre=profile["mass_per_metre"],
    )

    with document_section(id="detailing", title="Bolting and fabrication detailing dimensions"):
        flat_long_leg_width: Annotated[
            float,
            symbol(
                id="c_flat_h",
                glyph="c_{flat,h}",
                description="Flat inner long-leg width clear of root fillet and toe rounding",
                unit="mm",
            ),
        ] = long_leg - thickness - root_radius - toe_radius

        flat_short_leg_width: Annotated[
            float,
            symbol(
                id="c_flat_b",
                glyph="c_{flat,b}",
                description="Flat inner short-leg width clear of root fillet and toe rounding",
                unit="mm",
            ),
        ] = short_leg - thickness - root_radius - toe_radius

        minimum_backmark_clearance: Annotated[
            int,
            symbol(
                id="g_min",
                glyph="g_{min}",
                description="Minimum heel clearance to clear leg thickness and root fillet (t_t + r_root + 2 mm, rounded up)",
                unit="mm",
            ),
        ] = math.ceil(thickness + root_radius + 2.0)

        minimum_flat_short_leg_after_tolerance: Annotated[
            float,
            symbol(
                id="c_flat_min",
                glyph="c_{flat,min}",
                description="Minimum flat inner short-leg width under EN 10056-2 lower leg and upper thickness tolerances",
                unit="mm",
            ),
        ] = max(
            0.0,
            flat_short_leg_width
            - tolerances["leg_length_tolerance_minus"]
            - tolerances["thickness_tolerance"],
        )

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer cross-section perimeter",
                unit="mm",
            ),
        ] = 1000.0 * profile["surface_area_per_metre"]

    fire_factor = fire_section_factor(
        area=profile["area"],
        full_perimeter=full_perimeter,
        width=short_leg,
        depth=long_leg,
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
                description="3-sided unprotected / contour-encased section factor (outer short leg b_t shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (full_perimeter - short_leg) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided box-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * 2.0 * (short_leg + long_leg) / profile["area"]

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided box-encased section factor (short side b_t shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (2.0 * long_leg + short_leg) / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "flat_long_leg_width": flat_long_leg_width,
        "flat_short_leg_width": flat_short_leg_width,
        "minimum_backmark_clearance": minimum_backmark_clearance,
        "minimum_flat_short_leg_after_tolerance": minimum_flat_short_leg_after_tolerance,
        "leg_length_tolerance_plus": tolerances["leg_length_tolerance_plus"],
        "thickness_tolerance": tolerances["thickness_tolerance"],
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
