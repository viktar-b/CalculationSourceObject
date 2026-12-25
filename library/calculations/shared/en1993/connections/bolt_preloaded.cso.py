"""Preloaded HSFG bolt preload, slip resistance (Categories B & C), and ULS tension, shear, bearing, and punching checks (Category E) per BS EN 1993-1-8 Cl. 3.6 & 3.9."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    bounds,
    calculation,
    check,
    document_section,
    section,
    symbol,
    text,
)

from .types import (
    BoltEdgePosition,
    BoltHeadType,
    BoltLoadPosition,
    HoleBearingType,
    HoleType,
    PreloadedBoltClass,
    ShearPlaneLocation,
    SlipCategory,
)


@calculation(
    id="en1993-bolt-preloaded",
    title="EN 1993-1-8 preloaded HSFG bolt resistance (Categories B, C & E)",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 3.6 & 3.9 Tables 3.1, 3.2, 3.4, 3.6 & 3.7",
        "keyOutputs": [
            "preload_force",
            "tension_reduced_slip_resistance",
            "category_e_tension_utilization",
            "bearing_resistance",
        ],
    },
)
@section(id="bolt-preloaded", title="Preloaded HSFG bolt slip resistance", root=True)
def calculate(
    bolt_class: PreloadedBoltClass = 88,
    slip_category: SlipCategory = 2,
    hole_type: HoleType = 1,
    tensile_stress_area: Annotated[
        float,
        symbol(glyph="A_{s}", description="Tensile stress area of bolt", unit="mm^2"),
        bounds(gt=0.0),
    ] = 245.0,
    friction_surfaces: Annotated[
        int,
        symbol(glyph="n_{f}", description="Number of friction interfaces", unit=""),
        bounds(ge=1),
    ] = 1,
    slip_factor: Annotated[
        float,
        symbol(
            glyph="μ_{f}",
            description="Slip factor of friction surfaces (Table 3.7: Class A 0.5, B 0.4, C 0.3, D 0.2)",
            unit="",
        ),
        bounds(gt=0.0, le=1.0),
    ] = 0.5,
    gamma_m3: Annotated[
        float,
        symbol(
            glyph='γ_{"M3"}',
            description="Partial factor for slip resistance at ULS (Category C)",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
    gamma_m3_ser: Annotated[
        float,
        symbol(
            glyph='γ_{"M3,ser"}',
            description="Partial factor for slip resistance at SLS (Category B)",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.1,
    applied_tension: Annotated[
        float,
        symbol(
            glyph="F_{t,Ed,sl}",
            description="Co-existing tensile force on bolt for slip check (F_{t,Ed,ser} for Cat B; F_{t,Ed} for Cat C)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 20.0,
    bolt_head_type: BoltHeadType = 1,
    shear_plane_location: ShearPlaneLocation = 1,
    bolt_load_position: BoltLoadPosition = 1,
    bolt_edge_position: BoltEdgePosition = 1,
    bolt_diameter: Annotated[
        float,
        symbol(glyph="d_{b}", description="Nominal bolt diameter", unit="mm"),
        bounds(gt=0.0),
    ] = 20.0,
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
    gamma_m2: Annotated[
        float,
        symbol(
            glyph='γ_{"M2"}',
            description="Partial factor for ULS resistance of bolts and plates in bearing",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
    applied_shear_sls: Annotated[
        float,
        symbol(
            glyph="F_{v,Ed,ser}",
            description="Design shear force acting on bolt at SLS (Category B)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 25.0,
    applied_shear_uls: Annotated[
        float,
        symbol(
            glyph="F_{v,Ed}",
            description="Design shear force acting on bolt at ULS (Categories B and C)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 35.0,
    applied_tension_uls: Annotated[
        float,
        symbol(
            glyph="F_{t,Ed}",
            description="Design tensile force acting on bolt at ULS (Category E and ULS interaction; 0 uses F_{t,Ed,sl})",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 0.0,
    hole_bearing_type: HoleBearingType = 1,
    countersunk_depth: Annotated[
        float,
        symbol(
            glyph="c_{cs}",
            description="Depth of countersinking in connected plate (Table 3.4 note 2; 0 when not countersunk)",
            unit="mm",
        ),
        bounds(ge=0.0),
    ] = 0.0,
) -> CalculationResults:
    assert (
        hole_diameter > bolt_diameter
    ), "Hole diameter d_0 must exceed nominal bolt diameter d_b"
    assert (
        mean_head_diameter > bolt_diameter
    ), "Mean bolt head or nut diameter d_m must exceed nominal bolt diameter d_b"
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
    assert (
        bolt_head_type != 2 or countersunk_depth <= plate_thickness
    ), "Countersunk depth c_cs must not exceed plate thickness t_p for countersunk bolts"

    text(
        id="scope",
        content=(
            "- Applies to preloaded high-strength bolt assemblies conforming to EN 14399 with controlled tightening (Categories B, C, and E per Table 3.2).\n"
            "- Net-section resistance N_{net,Rd} (Cl. 6.2.2.2) and block tearing (Cl. 3.10.2) of connected plates are verified separately.\n"
            "- For Table 3.6 choice 2 (oversized or short slotted perpendicular), select t_{hb} = 3 for short slotted perpendicular bearing (Cl. 3.6.1(4))."
        ),
    )

    with document_section(
        id="preloading-force",
        title="Design preloading force",
    ):
        bolt_ultimate_strength: Annotated[
            float,
            symbol(
                id="f_ub",
                glyph="f_{ub}",
                description="Nominal ultimate tensile strength of bolt (Table 3.1)",
                unit="N/mm^2",
            ),
        ] = 800.0 if bolt_class == 88 else 1000.0

        preload_force: Annotated[
            float,
            symbol(
                id="F_p_C",
                glyph="F_{p,C}",
                description="Design preloading force (Cl. 3.9.1(2), eq. 3.7)",
                unit="kN",
            ),
        ] = 0.7 * bolt_ultimate_strength * tensile_stress_area / 1000.0

    with document_section(
        id="pure-shear-slip-resistance",
        title="Pure-shear slip resistance (SLS Category B and ULS Category C)",
    ):
        hole_factor: Annotated[
            float,
            symbol(
                id="k_s",
                glyph="k_{s}",
                description="Hole type reduction factor (Table 3.6)",
                unit="",
                conditional="table",
            ),
        ] = (
            1.0
            if hole_type == 1
            else 0.85
            if hole_type == 2
            else 0.7
            if hole_type == 3
            else 0.76
            if hole_type == 4
            else 0.63
        )

        slip_resistance_sls: Annotated[
            float,
            symbol(
                id="F_s_Rd_ser",
                glyph="F_{s,Rd,ser}",
                description="Design slip resistance at SLS without co-existing tension (Category B, eq. 3.6)",
                unit="kN",
            ),
        ] = hole_factor * friction_surfaces * slip_factor * preload_force / gamma_m3_ser

        slip_resistance_uls: Annotated[
            float,
            symbol(
                id="F_s_Rd",
                glyph="F_{s,Rd}",
                description="Design slip resistance at ULS without co-existing tension (Category C, eq. 3.6)",
                unit="kN",
            ),
        ] = hole_factor * friction_surfaces * slip_factor * preload_force / gamma_m3

    with document_section(
        id="combined-tension-and-shear",
        title="Tension-reduced slip resistance (Cl. 3.9.2)",
    ):
        governing_tension_uls: Annotated[
            float,
            symbol(
                id="F_t_Ed_uls",
                glyph="F_{t,Ed,uls}",
                description="Governing ULS tensile force on bolt",
                unit="kN",
            ),
        ] = max(applied_tension_uls, applied_tension)

        active_slip_tension: Annotated[
            float,
            symbol(
                id="F_t_Ed_act",
                glyph="F_{t,Ed,act}",
                description="Active co-existing tensile force for selected slip category (Cl. 3.9.2)",
                unit="kN",
            ),
        ] = applied_tension if slip_category == 1 else governing_tension_uls

        active_gamma_m3: Annotated[
            float,
            symbol(
                id="gamma_M3_act",
                glyph='γ_{"M3,act"}',
                description="Active slip partial factor for the selected connection category",
                unit="",
            ),
        ] = gamma_m3_ser if slip_category == 1 else gamma_m3

        clamping_force_reduced: Annotated[
            float,
            symbol(
                id="F_p_C_red",
                glyph="F_{p,C,red}",
                description="Net clamping force remaining under co-existing tension (clamped at 0 when 0.8 F_{t,Ed,act} >= F_{p,C})",
                unit="kN",
            ),
        ] = max(0.0, preload_force - 0.8 * active_slip_tension)

        tension_reduced_slip_resistance: Annotated[
            float,
            symbol(
                id="F_s_Rd_t",
                glyph="F_{s,Rd,t}",
                description="Tension-reduced design slip resistance for selected category (eqs. 3.8a–3.8b)",
                unit="kN",
            ),
        ] = (
            hole_factor
            * friction_surfaces
            * slip_factor
            * clamping_force_reduced
            / active_gamma_m3
        )

    with document_section(
        id="uls-bolt-and-bearing-resistances",
        title="Companion ULS shear, tension, punching shear, and bearing resistances (Cl. 3.6 Table 3.4)",
    ):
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
            ),
        ] = tensile_stress_area if shear_plane_location == 1 else gross_shank_area

        shear_factor: Annotated[
            float,
            symbol(
                id="alpha_v",
                glyph="α_{v}",
                description="Shear resistance coefficient (Table 3.4)",
                unit="",
            ),
        ] = 0.5 if shear_plane_location == 1 and bolt_class == 109 else 0.6

        shear_resistance: Annotated[
            float,
            symbol(
                id="F_v_Rd",
                glyph="F_{v,Rd}",
                description="ULS design bolt shear resistance across friction interfaces (Table 3.4)",
                unit="kN",
            ),
        ] = (
            friction_surfaces
            * shear_factor
            * bolt_ultimate_strength
            * shear_area
            / (gamma_m2 * 1000.0)
        )

        tension_head_factor: Annotated[
            float,
            symbol(
                id="k_2",
                glyph="k_{2}",
                description="Bolt head factor for tension resistance (Table 3.4)",
                unit="",
            ),
        ] = 0.9 if bolt_head_type == 1 else 0.63

        tension_resistance: Annotated[
            float,
            symbol(
                id="F_t_Rd",
                glyph="F_{t,Rd}",
                description="ULS design tension resistance of preloaded bolt (Category E, Table 3.4)",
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
                description="ULS design punching shear resistance of plate under bolt head or nut (Category E, Table 3.4)",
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

        bearing_hole_factor: Annotated[
            float,
            symbol(
                id="k_hb",
                glyph="k_{hb}",
                description="Hole type reduction factor for plate bearing (Cl. 3.6.1(4))",
                unit="",
            ),
        ] = (
            0.6
            if hole_type == 3 or hole_bearing_type == 3
            else 0.8
            if hole_type == 2 or hole_bearing_type == 2
            else 1.0
        )

        effective_bearing_thickness: Annotated[
            float,
            symbol(
                id="t_eff",
                glyph="t_{eff}",
                description="Effective bearing plate thickness accounting for countersinking (Table 3.4 note 2)",
                unit="mm",
            ),
        ] = (
            plate_thickness - 0.5 * countersunk_depth
            if bolt_head_type == 2
            else plate_thickness
        )

        bearing_alpha_d: Annotated[
            float,
            symbol(
                id="alpha_d",
                glyph="α_{d}",
                description="Geometric bearing factor parallel to load direction (Table 3.4)",
                unit="",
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
                description="ULS design bearing resistance of connected plate (Table 3.4 & Cl. 3.6.1(4))",
                unit="kN",
            ),
        ] = (
            bearing_hole_factor
            * bearing_k1
            * bearing_alpha_b
            * plate_ultimate_strength
            * bolt_diameter
            * effective_bearing_thickness
            / (gamma_m2 * 1000.0)
        )

    with document_section(
        id="category-b-c-e-checks",
        title="Category B, Category C, and Category E utilization checks (Table 3.2)",
    ):
        slip_utilization_sls: Annotated[
            float,
            symbol(
                id="eta_s_ser",
                glyph="η_{s,ser}",
                description="Category B pure-shear SLS slip utilization ratio F_{v,Ed,ser} / F_{s,Rd,ser}",
                unit="",
            ),
        ] = applied_shear_sls / slip_resistance_sls
        applicable(
            id="category-b-sls-slip-applicable",
            targets=("slip_utilization_sls",),
            explanation="Category B (slip-resistant at SLS) is selected (EN 1993-1-8 Table 3.2)",
            predicate=slip_category == 1,
        )

        slip_utilization_uls: Annotated[
            float,
            symbol(
                id="eta_s_uls",
                glyph="η_{s,uls}",
                description="Category C pure-shear ULS slip utilization ratio F_{v,Ed} / F_{s,Rd}",
                unit="",
            ),
        ] = applied_shear_uls / slip_resistance_uls
        applicable(
            id="category-c-uls-slip-applicable",
            targets=("slip_utilization_uls",),
            explanation="Category C (slip-resistant at ULS) is selected (EN 1993-1-8 Table 3.2)",
            predicate=slip_category == 2,
        )

        governing_slip_utilization: Annotated[
            float,
            symbol(
                id="eta_s_gov",
                glyph="η_{s,gov}",
                description="Pure-shear slip utilization ratio for the selected slip category (Table 3.2)",
                unit="",
            ),
        ] = slip_utilization_sls if slip_category == 1 else slip_utilization_uls
        check(
            id="governing-slip-utilization",
            targets=("governing_slip_utilization",),
            explanation="Pure-shear slip utilization for selected category does not exceed 1.0 (EN 1993-1-8 Table 3.2)",
            predicate=governing_slip_utilization <= 1.0,
        )

        active_applied_shear: Annotated[
            float,
            symbol(
                id="F_v_Ed_act",
                glyph="F_{v,Ed,act}",
                description="Active design shear force for selected slip category",
                unit="kN",
            ),
        ] = applied_shear_sls if slip_category == 1 else applied_shear_uls

        active_pure_slip_resistance: Annotated[
            float,
            symbol(
                id="F_s_Rd_act",
                glyph="F_{s,Rd,act}",
                description="Pure-shear slip resistance for selected slip category",
                unit="kN",
            ),
        ] = slip_resistance_sls if slip_category == 1 else slip_resistance_uls

        tension_reduced_slip_utilization: Annotated[
            float,
            symbol(
                id="eta_s_t",
                glyph="η_{s,t}",
                description="Tension-reduced slip utilization for selected category (Cl. 3.9.2)",
                unit="",
            ),
        ] = (
            active_applied_shear / tension_reduced_slip_resistance
            if tension_reduced_slip_resistance > 0.0
            else active_applied_shear / active_pure_slip_resistance
            + 0.8 * active_slip_tension / preload_force
        )
        check(
            id="tension-reduced-slip-utilization",
            targets=("tension_reduced_slip_utilization",),
            explanation="Tension-reduced slip utilization does not exceed 1.0 (EN 1993-1-8 Cl. 3.9.2)",
            predicate=tension_reduced_slip_utilization <= 1.0,
        )

        category_e_tension_utilization: Annotated[
            float,
            symbol(
                id="eta_t_E",
                glyph="η_{t,E}",
                description="Category E governing ULS tension and punching shear utilization ratio (Table 3.2)",
                unit="",
            ),
        ] = max(
            governing_tension_uls / tension_resistance,
            governing_tension_uls / punching_shear_resistance,
        )
        check(
            id="category-e-tension-utilization",
            targets=("category_e_tension_utilization",),
            explanation="Category E ULS tension and punching shear utilization does not exceed 1.0 (EN 1993-1-8 Table 3.2)",
            predicate=category_e_tension_utilization <= 1.0,
        )

        shear_utilization: Annotated[
            float,
            symbol(
                id="eta_v_b",
                glyph="η_{v,b}",
                description="Companion ULS bolt shear utilization ratio (Category B, Table 3.2)",
                unit="",
            ),
        ] = applied_shear_uls / shear_resistance
        check(
            id="uls-bolt-shear-utilization",
            targets=("shear_utilization",),
            explanation="Companion ULS bolt shear utilization does not exceed 1.0 (EN 1993-1-8 Table 3.2)",
            predicate=shear_utilization <= 1.0,
        )

        bearing_utilization: Annotated[
            float,
            symbol(
                id="eta_b_b",
                glyph="η_{b,b}",
                description="Companion ULS plate bearing utilization ratio (Categories B and C, Table 3.2)",
                unit="",
            ),
        ] = applied_shear_uls / bearing_resistance
        check(
            id="uls-plate-bearing-utilization",
            targets=("bearing_utilization",),
            explanation="Companion ULS plate bearing utilization does not exceed 1.0 (EN 1993-1-8 Table 3.2)",
            predicate=bearing_utilization <= 1.0,
        )

        combined_shear_tension_ratio: Annotated[
            float,
            symbol(
                id="eta_vt_b",
                glyph="η_{vt,b}",
                description="ULS combined shear and tension interaction ratio (Table 3.2 & Table 3.4)",
                unit="",
            ),
        ] = applied_shear_uls / shear_resistance + governing_tension_uls / (
            1.4 * tension_resistance
        )
        check(
            id="combined-shear-tension-uls",
            targets=("combined_shear_tension_ratio",),
            explanation="ULS combined shear and tension interaction does not exceed 1.0 (EN 1993-1-8 Table 3.2 & Table 3.4)",
            predicate=combined_shear_tension_ratio <= 1.0,
        )

    return {
        "bolt_ultimate_strength": bolt_ultimate_strength,
        "preload_force": preload_force,
        "hole_factor": hole_factor,
        "bearing_hole_factor": bearing_hole_factor,
        "effective_bearing_thickness": effective_bearing_thickness,
        "governing_tension_uls": governing_tension_uls,
        "active_slip_tension": active_slip_tension,
        "slip_resistance_sls": slip_resistance_sls,
        "slip_resistance_uls": slip_resistance_uls,
        "tension_reduced_slip_resistance": tension_reduced_slip_resistance,
        "shear_resistance": shear_resistance,
        "tension_resistance": tension_resistance,
        "punching_shear_resistance": punching_shear_resistance,
        "bearing_resistance": bearing_resistance,
        "slip_utilization_sls": slip_utilization_sls,
        "slip_utilization_uls": slip_utilization_uls,
        "governing_slip_utilization": governing_slip_utilization,
        "tension_reduced_slip_utilization": tension_reduced_slip_utilization,
        "category_e_tension_utilization": category_e_tension_utilization,
        "shear_utilization": shear_utilization,
        "bearing_utilization": bearing_utilization,
        "combined_shear_tension_ratio": combined_shear_tension_ratio,
    }
