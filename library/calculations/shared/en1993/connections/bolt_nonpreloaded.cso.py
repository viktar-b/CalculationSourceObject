"""Non-preloaded bolt shear, tension, bearing, punching shear, and interaction resistance per BS EN 1993-1-8 Cl. 3.6."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .types import (
    BoltClass,
    BoltEdgePosition,
    BoltHeadType,
    BoltLoadPosition,
    ShearPlaneLocation,
)


@calculation(
    id="en1993-bolt-nonpreloaded",
    title="EN 1993-1-8 non-preloaded bolt resistance",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 3.6 Tables 3.1, 3.3 & 3.4",
        "keyOutputs": [
            "shear_resistance",
            "tension_resistance",
            "bearing_resistance",
            "punching_shear_resistance",
            "combined_shear_tension_ratio",
        ],
    },
)
@section(id="bolt-nonpreloaded", title="Non-preloaded bolt resistance", root=True)
def calculate(
    bolt_class: BoltClass = 88,
    bolt_head_type: BoltHeadType = 1,
    shear_plane_location: ShearPlaneLocation = 1,
    bolt_load_position: BoltLoadPosition = 1,
    bolt_edge_position: BoltEdgePosition = 1,
    bolt_diameter: Annotated[
        float,
        symbol(glyph="d_{b}", description="Nominal bolt diameter", unit="mm"),
        bounds(gt=0.0),
    ] = 20.0,
    tensile_stress_area: Annotated[
        float,
        symbol(glyph="A_{s}", description="Tensile stress area of bolt", unit="mm^2"),
        bounds(gt=0.0),
    ] = 245.0,
    hole_diameter: Annotated[
        float,
        symbol(glyph="d_{0}", description="Nominal bolt hole diameter", unit="mm"),
        bounds(gt=0.0),
    ] = 22.0,
    mean_head_diameter: Annotated[
        float,
        symbol(
            glyph="d_{m}",
            description="Mean of across-points and across-flats dimensions of bolt head or nut (smaller)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 31.5,
    plate_thickness: Annotated[
        float,
        symbol(
            glyph="t_{p}",
            description="Thickness of connected plate under bearing and bolt head/nut",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 12.0,
    plate_ultimate_strength: Annotated[
        float,
        symbol(
            glyph="f_{u}",
            description="Nominal ultimate tensile strength of connected plate",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 470.0,
    end_distance: Annotated[
        float,
        symbol(
            glyph="e_{1}",
            description="End distance in direction of load transfer",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 35.0,
    edge_distance: Annotated[
        float,
        symbol(
            glyph="e_{2}",
            description="Edge distance perpendicular to direction of load transfer",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 35.0,
    spacing_parallel: Annotated[
        float,
        symbol(
            glyph="p_{1}",
            description="Centre-to-centre bolt spacing in direction of load transfer",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 70.0,
    spacing_perpendicular: Annotated[
        float,
        symbol(
            glyph="p_{2}",
            description="Centre-to-centre bolt spacing perpendicular to load transfer",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 70.0,
    number_of_shear_planes: Annotated[
        int,
        symbol(
            glyph="n_{v}",
            description="Number of active shear planes per bolt",
            unit="",
        ),
        bounds(ge=1),
    ] = 1,
    applied_shear: Annotated[
        float,
        symbol(
            glyph="F_{v,Ed}",
            description="Total design shear force acting on the bolt",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 40.0,
    applied_tension: Annotated[
        float,
        symbol(
            glyph="F_{t,Ed}",
            description="Design tensile force acting on the bolt (including prying)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 30.0,
    gamma_m2: Annotated[
        float,
        symbol(
            glyph='γ_{"M2"}',
            description="Partial factor for resistance of bolts and plates in bearing",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
) -> CalculationResults:
    assert (
        hole_diameter > bolt_diameter
    ), "Hole diameter d_0 must exceed nominal bolt diameter d_b"
    assert (
        mean_head_diameter > bolt_diameter
    ), "Mean bolt head or nut diameter d_m must exceed nominal bolt diameter d_b"
    assert (
        tensile_stress_area <= 0.785 * bolt_diameter**2
    ), "Tensile stress area A_s must be smaller than gross bolt shank area π d_b^2 / 4"
    assert (
        end_distance >= 1.2 * hole_diameter
    ), "End distance e_1 must satisfy EN 1993-1-8 Table 3.3 minimum e_1 >= 1.2 d_0"
    assert (
        edge_distance >= 1.2 * hole_diameter
    ), "Edge distance e_2 must satisfy EN 1993-1-8 Table 3.3 minimum e_2 >= 1.2 d_0"
    assert (
        spacing_parallel >= 2.2 * hole_diameter
    ), "Spacing p_1 must satisfy EN 1993-1-8 Table 3.3 minimum p_1 >= 2.2 d_0"
    assert (
        spacing_perpendicular >= 2.4 * hole_diameter
    ), "Spacing p_2 must satisfy EN 1993-1-8 Table 3.3 minimum p_2 >= 2.4 d_0"

    text(
        id="scope",
        content=(
            "- Applies to individual fasteners in standard round holes; excludes long-joint (β_Lf), "
            "packing-plate (β_p), oversized/slotted-hole bearing reductions, and countersunk bearing depth adjustments.\n"
            "- For a single line of bolts (no transverse pitch p_2), supply p_2 >= 3.0 d_0 so e_2 governs k_1."
        ),
    )

    with document_section(
        id="bolt-material-and-shear",
        title="Bolt properties and shear resistance",
    ):
        bolt_yield_strength: Annotated[
            float,
            symbol(
                id="f_yb",
                glyph="f_{yb}",
                description="Nominal yield strength of bolt (Table 3.1)",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            240.0
            if bolt_class == 46
            else 300.0
            if bolt_class == 56
            else 640.0
            if bolt_class == 88
            else 900.0
        )

        bolt_ultimate_strength: Annotated[
            float,
            symbol(
                id="f_ub",
                glyph="f_{ub}",
                description="Nominal ultimate tensile strength of bolt (Table 3.1)",
                unit="N/mm^2",
                conditional="table",
            ),
        ] = (
            400.0
            if bolt_class == 46
            else 500.0
            if bolt_class == 56
            else 800.0
            if bolt_class == 88
            else 1000.0
        )

        gross_shank_area: Annotated[
            float,
            symbol(
                id="A_b",
                glyph="A_{b}",
                description="Gross cross-sectional area of unthreaded bolt shank",
                unit="mm^2",
            ),
        ] = math.pi * bolt_diameter**2 / 4.0

        shear_area: Annotated[
            float,
            symbol(
                id="A_v",
                glyph="A_{v}",
                description="Bolt cross-sectional area in the shear plane",
                unit="mm^2",
                conditional="table",
            ),
        ] = tensile_stress_area if shear_plane_location == 1 else gross_shank_area

        shear_factor: Annotated[
            float,
            symbol(
                id="alpha_v",
                glyph="α_{v}",
                description="Shear resistance coefficient (Table 3.4)",
                unit="",
                conditional="table",
            ),
        ] = 0.5 if shear_plane_location == 1 and bolt_class == 109 else 0.6

        shear_resistance_per_plane: Annotated[
            float,
            symbol(
                id="F_v_Rd_1",
                glyph="F_{v,Rd,1}",
                description="Design shear resistance per shear plane (Table 3.4)",
                unit="kN",
            ),
        ] = shear_factor * bolt_ultimate_strength * shear_area / (gamma_m2 * 1000.0)

        shear_resistance: Annotated[
            float,
            symbol(
                id="F_v_Rd",
                glyph="F_{v,Rd}",
                description="Total design shear resistance across active shear planes",
                unit="kN",
            ),
        ] = number_of_shear_planes * shear_resistance_per_plane

    with document_section(
        id="tension-and-punching-shear",
        title="Tension and punching shear resistance",
    ):
        tension_head_factor: Annotated[
            float,
            symbol(
                id="k_2",
                glyph="k_{2}",
                description="Bolt head factor for tension resistance (Table 3.4)",
                unit="",
                conditional="table",
            ),
        ] = 0.9 if bolt_head_type == 1 else 0.63

        tension_resistance: Annotated[
            float,
            symbol(
                id="F_t_Rd",
                glyph="F_{t,Rd}",
                description="Design tension resistance of bolt (Table 3.4)",
                unit="kN",
            ),
        ] = (
            tension_head_factor
            * bolt_ultimate_strength
            * tensile_stress_area
            / (gamma_m2 * 1000.0)
        )

        punching_shear_resistance: Annotated[
            float,
            symbol(
                id="B_p_Rd",
                glyph="B_{p,Rd}",
                description="Design punching shear resistance of plate under bolt head or nut (Table 3.4)",
                unit="kN",
            ),
        ] = (
            0.6
            * math.pi
            * mean_head_diameter
            * plate_thickness
            * plate_ultimate_strength
            / (gamma_m2 * 1000.0)
        )

    with document_section(
        id="bearing-resistance",
        title="Bearing resistance",
    ):
        bearing_alpha_d: Annotated[
            float,
            symbol(
                id="alpha_d",
                glyph="α_{d}",
                description="Geometric bearing factor parallel to load direction (Table 3.4)",
                unit="",
                conditional="table",
            ),
        ] = (
            end_distance / (3.0 * hole_diameter)
            if bolt_load_position == 1
            else spacing_parallel / (3.0 * hole_diameter) - 0.25
        )

        bearing_alpha_b: Annotated[
            float,
            symbol(
                id="alpha_b",
                glyph="α_{b}",
                description="Bearing reduction factor parallel to load direction (Table 3.4)",
                unit="",
            ),
        ] = min(
            bearing_alpha_d,
            bolt_ultimate_strength / plate_ultimate_strength,
            1.0,
        )

        bearing_k1: Annotated[
            float,
            symbol(
                id="k_1",
                glyph="k_{1}",
                description="Bearing reduction factor perpendicular to load direction (Table 3.4)",
                unit="",
                conditional="table",
            ),
        ] = (
            min(
                2.8 * edge_distance / hole_diameter - 1.7,
                1.4 * spacing_perpendicular / hole_diameter - 1.7,
                2.5,
            )
            if bolt_edge_position == 1
            else min(1.4 * spacing_perpendicular / hole_diameter - 1.7, 2.5)
        )

        bearing_resistance: Annotated[
            float,
            symbol(
                id="F_b_Rd",
                glyph="F_{b,Rd}",
                description="Design bearing resistance of connected plate (Table 3.4)",
                unit="kN",
            ),
        ] = (
            bearing_k1
            * bearing_alpha_b
            * plate_ultimate_strength
            * bolt_diameter
            * plate_thickness
            / (gamma_m2 * 1000.0)
        )

    with document_section(
        id="utilization-checks",
        title="Individual and combined shear-tension checks",
    ):
        shear_utilization: Annotated[
            float,
            symbol(
                id="eta_v_b",
                glyph="η_{v,b}",
                description="Bolt shear utilization ratio",
                unit="",
                comment="Must not exceed 1.0 (Table 3.4)",
            ),
        ] = applied_shear / shear_resistance

        bearing_utilization: Annotated[
            float,
            symbol(
                id="eta_b_b",
                glyph="η_{b,b}",
                description="Plate bearing utilization ratio",
                unit="",
                comment="Must not exceed 1.0 (Table 3.4)",
            ),
        ] = applied_shear / bearing_resistance

        tension_utilization: Annotated[
            float,
            symbol(
                id="eta_t_b",
                glyph="η_{t,b}",
                description="Bolt tension utilization ratio",
                unit="",
                comment="Must not exceed 1.0 (Table 3.4)",
            ),
        ] = applied_tension / tension_resistance

        punching_shear_utilization: Annotated[
            float,
            symbol(
                id="eta_p_b",
                glyph="η_{p,b}",
                description="Plate punching shear utilization ratio",
                unit="",
                comment="Must not exceed 1.0 (Table 3.4)",
            ),
        ] = applied_tension / punching_shear_resistance

        combined_shear_tension_ratio: Annotated[
            float,
            symbol(
                id="eta_vt_b",
                glyph="η_{vt,b}",
                description="Combined shear and tension interaction ratio (Table 3.4)",
                unit="",
                comment="Must not exceed 1.0 (Table 3.4)",
            ),
        ] = applied_shear / shear_resistance + applied_tension / (
            1.4 * tension_resistance
        )

    return {
        "bolt_yield_strength": bolt_yield_strength,
        "bolt_ultimate_strength": bolt_ultimate_strength,
        "shear_factor": shear_factor,
        "tension_head_factor": tension_head_factor,
        "bearing_alpha_b": bearing_alpha_b,
        "bearing_k1": bearing_k1,
        "shear_resistance_per_plane": shear_resistance_per_plane,
        "shear_resistance": shear_resistance,
        "tension_resistance": tension_resistance,
        "bearing_resistance": bearing_resistance,
        "punching_shear_resistance": punching_shear_resistance,
        "shear_utilization": shear_utilization,
        "bearing_utilization": bearing_utilization,
        "tension_utilization": tension_utilization,
        "punching_shear_utilization": punching_shear_utilization,
        "combined_shear_tension_ratio": combined_shear_tension_ratio,
    }
