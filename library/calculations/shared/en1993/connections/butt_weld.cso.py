"""Full penetration, partial penetration, and T-butt weld resistance per BS EN 1993-1-8 Cl. 4.7."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    check,
    document_section,
    section,
    symbol,
    text,
)

from .types import ButtWeldType


@calculation(
    id="en1993-butt-weld",
    title="EN 1993-1-8 butt weld and T-butt joint resistance",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 4.7.1, 4.7.2 & 4.7.3",
        "keyOutputs": [
            "design_axial_resistance",
            "design_shear_resistance",
            "simplified_utilization",
            "directional_utilization",
        ],
    },
)
@section(id="butt-weld", title="Butt weld and T-butt joint design resistance", root=True)
def calculate(
    butt_weld_type: ButtWeldType = 1,
    connected_thickness: Annotated[
        float,
        symbol(
            glyph="t_{min}",
            description="Thickness of weaker connected part (or stem plate thickness for T-butt joint)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 12.0,
    effective_throat: Annotated[
        float,
        symbol(
            glyph="a_{eff}",
            description="Effective weld throat thickness (partial penetration throat or combined T-butt throats exclusive of root gap)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 8.0,
    unwelded_root_gap: Annotated[
        float,
        symbol(
            glyph="c_{nom}",
            description="Nominal width of unfused central root gap in T-butt joint (Cl. 4.7.3)",
            unit="mm",
        ),
        bounds(ge=0.0),
    ] = 2.0,
    effective_length: Annotated[
        float,
        symbol(
            glyph="l_{eff}",
            description="Effective length of butt weld",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 150.0,
    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y}",
            description="Nominal yield strength of weaker connected part",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    ultimate_strength: Annotated[
        float,
        symbol(
            glyph="f_{u}",
            description="Nominal ultimate tensile strength of weaker connected part",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 470.0,
    correlation_factor: Annotated[
        float,
        symbol(
            glyph="β_{w}",
            description="Weld correlation factor of weaker connected part (EN 1993-1-8 Table 4.1)",
            unit="",
        ),
        bounds(gt=0.0, le=1.0),
    ] = 0.9,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for resistance of connected cross-sections",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
    gamma_m2: Annotated[
        float,
        symbol(
            glyph='γ_{"M2"}',
            description="Partial factor for resistance of welds",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
    applied_normal_force: Annotated[
        float,
        symbol(
            glyph="N_{bw,Ed}",
            description="Design normal force acting across butt weld",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 250.0,
    applied_shear_force: Annotated[
        float,
        symbol(
            glyph="V_{bw,Ed}",
            description="Design shear force acting along butt weld",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 120.0,
    normal_stress_perp: Annotated[
        float,
        symbol(
            glyph='σ_{"⊥"}',
            description="Normal stress perpendicular to effective throat plane (positive in tension; directional method)",
            unit="N/mm^2",
        ),
    ] = 120.0,
    shear_stress_perp: Annotated[
        float,
        symbol(
            glyph='τ_{"⊥"}',
            description="Shear stress in throat plane perpendicular to weld axis (directional method)",
            unit="N/mm^2",
        ),
    ] = 50.0,
    shear_stress_parallel: Annotated[
        float,
        symbol(
            glyph='τ_{"∥"}',
            description="Shear stress in throat plane parallel to weld axis (directional method)",
            unit="N/mm^2",
        ),
    ] = 40.0,
) -> CalculationResults:
    assert (
        ultimate_strength >= yield_strength
    ), "Ultimate tensile strength f_u must be at least yield strength f_y"

    text(
        id="scope",
        content=(
            "- Cl. 4.7.1 assumes matching or overmatching weld consumables whose all-weld yield and tensile strengths "
            "are not less than those of the parent steel.\n"
            "- Cl. 4.7.2 evaluates partial penetration butt welds as deep-penetration fillet welds on the verified effective throat a_{eff}; "
            "for unverified single-V/bevel penetration, deduct the standard root allowance upstream.\n"
            "- Cl. 4.7.3 T-butt joints qualify as full penetration when combined nominal throat a_{eff} >= t_{min} "
            "and unfused root gap c_{nom} <= min(t_{min} / 5, 3 mm); otherwise Cl. 4.7.2 governs."
        ),
    )

    with document_section(
        id="joint-classification",
        title="Design basis and T-butt qualification (Cl. 4.7.3)",
    ):
        t_butt_root_gap_limit: Annotated[
            float,
            symbol(
                id="c_lim",
                glyph="c_{lim}",
                description="Maximum unfused root gap for full-penetration T-butt qualification (Cl. 4.7.3(1))",
                unit="mm",
            ),
        ] = min(connected_thickness / 5.0, 3.0)

        qualifies_as_full_penetration: Annotated[
            int,
            symbol(
                id="q_fp",
                glyph="q_{fp}",
                description="Full-penetration design basis flag (1 = Cl. 4.7.1 parent-metal basis, 0 = Cl. 4.7.2 fillet-weld basis)",
                unit="",
            ),
        ] = (
            1
            if butt_weld_type == 1
            or (
                butt_weld_type == 3
                and effective_throat >= connected_thickness
                and unwelded_root_gap <= t_butt_root_gap_limit
            )
            else 0
        )

        governing_thickness: Annotated[
            float,
            symbol(
                id="t_bw_eff",
                glyph="t_{bw,eff}",
                description="Governing design thickness for resistance verification",
                unit="mm",
            ),
        ] = (
            connected_thickness
            if qualifies_as_full_penetration == 1
            else effective_throat
        )

    with document_section(
        id="full-and-partial-resistances",
        title="Full penetration (Cl. 4.7.1) and partial penetration (Cl. 4.7.2) resistances",
    ):
        full_pen_axial_resistance: Annotated[
            float,
            symbol(
                id="N_bw_Rd",
                glyph="N_{bw,Rd}",
                description="Full-penetration axial design resistance of weaker connected part (Cl. 4.7.1)",
                unit="kN",
            ),
        ] = yield_strength * connected_thickness * effective_length / (gamma_m0 * 1000.0)

        full_pen_shear_resistance: Annotated[
            float,
            symbol(
                id="V_bw_Rd",
                glyph="V_{bw,Rd}",
                description="Full-penetration shear design resistance of weaker connected part (Cl. 4.7.1)",
                unit="kN",
            ),
        ] = (
            (yield_strength / math.sqrt(3.0))
            * connected_thickness
            * effective_length
            / (gamma_m0 * 1000.0)
        )

        full_pen_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_bw_lim",
                glyph="σ_{bw,lim}",
                description="Parent-metal design yield stress limit f_y / γ_{M0}",
                unit="N/mm^2",
            ),
        ] = yield_strength / gamma_m0

        weld_design_shear_strength: Annotated[
            float,
            symbol(
                id="f_vw_d",
                glyph="f_{vw,d}",
                description="Partial-penetration weld design shear strength (Cl. 4.7.2 & Cl. 4.5.3.3)",
                unit="N/mm^2",
            ),
        ] = (ultimate_strength / math.sqrt(3.0)) / (correlation_factor * gamma_m2)

        partial_pen_resistance_per_length: Annotated[
            float,
            symbol(
                id="F_w_Rd_pp",
                glyph="F_{w,Rd,pp}",
                description="Partial-penetration weld design resistance per unit length",
                unit="kN/mm",
            ),
        ] = weld_design_shear_strength * effective_throat / 1000.0

        partial_pen_total_resistance: Annotated[
            float,
            symbol(
                id="F_w_Rd_pp_tot",
                glyph="F_{w,Rd,pp,tot}",
                description="Partial-penetration total design weld resistance over effective length",
                unit="kN",
            ),
        ] = partial_pen_resistance_per_length * effective_length

        directional_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_w_lim",
                glyph="σ_{w,lim}",
                description="Partial-penetration weld equivalent stress limit f_u / (β_w γ_{M2})",
                unit="N/mm^2",
            ),
        ] = ultimate_strength / (correlation_factor * gamma_m2)

        normal_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_perp_lim",
                glyph='σ_{"⊥",lim}',
                description="Partial-penetration weld tensile normal stress limit 0.9 f_u / γ_{M2}",
                unit="N/mm^2",
            ),
        ] = 0.9 * ultimate_strength / gamma_m2

    with document_section(
        id="governing-checks",
        title="Governing resistances, simplified check, and directional stress check",
    ):
        design_axial_resistance: Annotated[
            float,
            symbol(
                id="F_n_Rd",
                glyph="F_{n,Rd}",
                description="Governing design normal resistance of butt weld",
                unit="kN",
            ),
        ] = (
            full_pen_axial_resistance
            if qualifies_as_full_penetration == 1
            else partial_pen_total_resistance
        )

        design_shear_resistance: Annotated[
            float,
            symbol(
                id="F_v_Rd",
                glyph="F_{v,Rd}",
                description="Governing design shear resistance of butt weld",
                unit="kN",
            ),
        ] = (
            full_pen_shear_resistance
            if qualifies_as_full_penetration == 1
            else partial_pen_total_resistance
        )

        simplified_resultant_force: Annotated[
            float,
            symbol(
                id="F_bw_Ed",
                glyph="F_{bw,Ed}",
                description="Resultant design force acting across weld",
                unit="kN",
            ),
        ] = math.hypot(applied_normal_force, applied_shear_force)

        simplified_utilization: Annotated[
            float,
            symbol(
                id="eta_bw_simp",
                glyph="η_{bw,simp}",
                description="Simplified resultant force utilization ratio",
                unit="",
            ),
        ] = (
            math.hypot(
                applied_normal_force / full_pen_axial_resistance,
                applied_shear_force / full_pen_shear_resistance,
            )
            if qualifies_as_full_penetration == 1
            else simplified_resultant_force / partial_pen_total_resistance
        )
        check(
            id="simplified-utilization",
            targets=("simplified_utilization",),
            explanation="Simplified butt weld utilization does not exceed 1.0 (EN 1993-1-8 Cl. 4.7)",
            predicate=simplified_utilization <= 1.0,
        )

        equivalent_stress: Annotated[
            float,
            symbol(
                id="sigma_w_eq",
                glyph="σ_{w,eq}",
                description="Equivalent throat stress (von Mises)",
                unit="N/mm^2",
            ),
        ] = math.sqrt(
            normal_stress_perp**2
            + 3.0 * (shear_stress_perp**2 + shear_stress_parallel**2)
        )

        governing_eq_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_eq_lim",
                glyph="σ_{eq,lim}",
                description="Governing equivalent stress limit",
                unit="N/mm^2",
            ),
        ] = (
            full_pen_stress_limit
            if qualifies_as_full_penetration == 1
            else directional_stress_limit
        )

        governing_normal_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_n_lim",
                glyph="σ_{n,lim}",
                description="Governing normal stress limit perpendicular to throat",
                unit="N/mm^2",
            ),
        ] = (
            full_pen_stress_limit
            if qualifies_as_full_penetration == 1
            else normal_stress_limit
        )

        directional_von_mises_utilization: Annotated[
            float,
            symbol(
                id="eta_bw_vm",
                glyph="η_{bw,vm}",
                description="Directional equivalent (von Mises) stress utilization ratio",
                unit="",
            ),
        ] = equivalent_stress / governing_eq_stress_limit
        check(
            id="directional-von-mises",
            targets=("directional_von_mises_utilization",),
            explanation="Directional equivalent stress utilization does not exceed 1.0 (EN 1993-1-8 Cl. 4.7 / 4.5.3.2)",
            predicate=directional_von_mises_utilization <= 1.0,
        )

        directional_normal_utilization: Annotated[
            float,
            symbol(
                id="eta_bw_n",
                glyph="η_{bw,n}",
                description="Directional normal stress utilization ratio perpendicular to throat",
                unit="",
            ),
        ] = (
            abs(normal_stress_perp) / full_pen_stress_limit
            if qualifies_as_full_penetration == 1
            else max(0.0, normal_stress_perp) / normal_stress_limit
        )
        check(
            id="directional-normal",
            targets=("directional_normal_utilization",),
            explanation="Directional normal stress utilization does not exceed 1.0 (EN 1993-1-8 Cl. 4.7 / 4.5.3.2)",
            predicate=directional_normal_utilization <= 1.0,
        )

        directional_utilization: Annotated[
            float,
            symbol(
                id="eta_bw_dir",
                glyph="η_{bw,dir}",
                description="Governing directional method utilization ratio",
                unit="",
            ),
        ] = max(directional_von_mises_utilization, directional_normal_utilization)
        check(
            id="directional-utilization",
            targets=("directional_utilization",),
            explanation="Governing directional butt weld utilization does not exceed 1.0",
            predicate=directional_utilization <= 1.0,
        )

    return {
        "t_butt_root_gap_limit": t_butt_root_gap_limit,
        "qualifies_as_full_penetration": qualifies_as_full_penetration,
        "governing_thickness": governing_thickness,
        "full_pen_axial_resistance": full_pen_axial_resistance,
        "full_pen_shear_resistance": full_pen_shear_resistance,
        "weld_design_shear_strength": weld_design_shear_strength,
        "partial_pen_resistance_per_length": partial_pen_resistance_per_length,
        "partial_pen_total_resistance": partial_pen_total_resistance,
        "design_axial_resistance": design_axial_resistance,
        "design_shear_resistance": design_shear_resistance,
        "simplified_resultant_force": simplified_resultant_force,
        "simplified_utilization": simplified_utilization,
        "equivalent_stress": equivalent_stress,
        "governing_eq_stress_limit": governing_eq_stress_limit,
        "governing_normal_stress_limit": governing_normal_stress_limit,
        "directional_von_mises_utilization": directional_von_mises_utilization,
        "directional_normal_utilization": directional_normal_utilization,
        "directional_utilization": directional_utilization,
    }
