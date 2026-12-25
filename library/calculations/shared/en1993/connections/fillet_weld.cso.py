"""Fillet weld resistance using simplified, directional, and long-joint methods per BS EN 1993-1-8 Cl. 4.5.3 & 4.11."""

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


@calculation(
    id="en1993-fillet-weld",
    title="EN 1993-1-8 fillet weld resistance",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 4.5.3 & 4.11",
        "keyOutputs": [
            "resistance_per_unit_length",
            "reduced_total_resistance",
            "simplified_utilization",
            "directional_utilization",
        ],
    },
)
@section(id="fillet-weld", title="Fillet weld design resistance", root=True)
def calculate(
    throat_thickness: Annotated[
        float,
        symbol(glyph="a_{w}", description="Effective weld throat thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 6.0,
    effective_length: Annotated[
        float,
        symbol(
            glyph="l_{eff}",
            description="Effective length of fillet weld",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 100.0,
    ultimate_strength: Annotated[
        float,
        symbol(
            glyph="f_{u}",
            description="Nominal ultimate tensile strength of weaker part joined",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 470.0,
    correlation_factor: Annotated[
        float,
        symbol(
            glyph="β_{w}",
            description="Fillet weld correlation factor (EN 1993-1-8 Table 4.1)",
            unit="",
        ),
        bounds(gt=0.0, le=1.0),
    ] = 0.9,
    gamma_m2: Annotated[
        float,
        symbol(
            glyph='γ_{"M2"}',
            description="Partial factor for resistance of welds",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
    applied_weld_force: Annotated[
        float,
        symbol(
            glyph="F_{w,Ed,tot}",
            description="Total design resultant force transmitted by weld (simplified method)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 80.0,
    normal_stress_perp: Annotated[
        float,
        symbol(
            glyph='σ_{"⊥"}',
            description="Normal stress perpendicular to weld throat (positive in tension; directional method)",
            unit="N/mm^2",
        ),
    ] = 80.0,
    shear_stress_perp: Annotated[
        float,
        symbol(
            glyph='τ_{"⊥"}',
            description="Shear stress in throat plane perpendicular to weld axis (directional method)",
            unit="N/mm^2",
        ),
    ] = 60.0,
    shear_stress_parallel: Annotated[
        float,
        symbol(
            glyph='τ_{"∥"}',
            description="Shear stress in throat plane parallel to weld axis (directional method)",
            unit="N/mm^2",
        ),
    ] = 50.0,
    weld_length_for_long_joint: Annotated[
        float,
        symbol(
            glyph="L_{w}",
            description="Overall lap-joint fillet weld length in load direction (0 disables Cl. 4.11 reduction)",
            unit="mm",
        ),
        bounds(ge=0.0),
    ] = 0.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Cl. 4.5.2(2) requires effective throat thickness a_{w} >= 3 mm for structural fillet welds.\n"
            "- Long-weld reduction β_{Lw,1} (Cl. 4.11 Eq. 4.9) applies to lap joints longer than 150 a_{w}; "
            "web-to-flange stiffener welds and single-sided weld eccentricity limits (Cl. 4.12) are assessed separately.\n"
            "- Normal stress σ_{⊥} > 0 denotes tension across the throat; compressive σ_{⊥} < 0 does not govern the 0.9 f_{u} / γ_{M2} tensile cap."
        ),
    )

    with document_section(
        id="simplified-method",
        title="Simplified method and long-joint reduction (Cl. 4.5.3.3 & 4.11)",
    ):
        leg_length: Annotated[
            float,
            symbol(
                id="s_w",
                glyph="s_{w}",
                description="Equivalent 45-degree equal-leg fillet weld size",
                unit="mm",
            ),
        ] = throat_thickness * math.sqrt(2.0)

        design_shear_strength: Annotated[
            float,
            symbol(
                id="f_vw_d",
                glyph="f_{vw,d}",
                description="Design shear strength of weld (eq. 4.4)",
                unit="N/mm^2",
            ),
        ] = (ultimate_strength / math.sqrt(3.0)) / (correlation_factor * gamma_m2)

        resistance_per_unit_length: Annotated[
            float,
            symbol(
                id="F_w_Rd",
                glyph="F_{w,Rd}",
                description="Design weld resistance per unit length (eq. 4.3)",
                unit="kN/mm",
            ),
        ] = design_shear_strength * throat_thickness / 1000.0

        total_resistance: Annotated[
            float,
            symbol(
                id="F_w_Rd_tot",
                glyph="F_{w,Rd,tot}",
                description="Unreduced total design weld resistance over effective length",
                unit="kN",
            ),
        ] = resistance_per_unit_length * effective_length

        long_weld_factor: Annotated[
            float,
            symbol(
                id="beta_Lw_1",
                glyph="β_{Lw,1}",
                description="Long-joint fillet weld reduction factor (Cl. 4.11 Eq. 4.9)",
                unit="",
            ),
        ] = (
            1.0
            if weld_length_for_long_joint <= 150.0 * throat_thickness
            else max(
                0.6,
                1.2 - 0.2 * weld_length_for_long_joint / (150.0 * throat_thickness),
            )
        )

        reduced_total_resistance: Annotated[
            float,
            symbol(
                id="F_w_Rd_red",
                glyph="F_{w,Rd,red}",
                description="Long-joint reduced total design weld resistance (Cl. 4.11)",
                unit="kN",
            ),
        ] = long_weld_factor * total_resistance

        applied_force_per_unit_length: Annotated[
            float,
            symbol(
                id="F_w_Ed",
                glyph="F_{w,Ed}",
                description="Design weld force per unit length",
                unit="kN/mm",
            ),
        ] = applied_weld_force / effective_length

        simplified_utilization: Annotated[
            float,
            symbol(
                id="eta_w_simp",
                glyph="η_{w,simp}",
                description="Simplified method utilization ratio including long-joint factor (Eq. 4.2 & Cl. 4.11)",
                unit="",
            ),
        ] = applied_weld_force / reduced_total_resistance
        check(
            id="fillet-weld-simplified-utilization",
            targets=("simplified_utilization",),
            explanation="Simplified fillet weld utilization does not exceed 1.0 (EN 1993-1-8 Cl. 4.5.3.3 & 4.11)",
            predicate=simplified_utilization <= 1.0,
        )

    with document_section(
        id="directional-method",
        title="Directional method (Cl. 4.5.3.2 & 4.11)",
    ):
        equivalent_stress: Annotated[
            float,
            symbol(
                id="sigma_w_eq",
                glyph="σ_{w,eq}",
                description="Equivalent throat stress (eq. 4.1)",
                unit="N/mm^2",
            ),
        ] = math.sqrt(
            normal_stress_perp**2
            + 3.0 * (shear_stress_perp**2 + shear_stress_parallel**2)
        )

        directional_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_w_lim",
                glyph="σ_{w,lim}",
                description="Design equivalent stress limit including long-joint factor (eq. 4.1 & Cl. 4.11)",
                unit="N/mm^2",
            ),
        ] = long_weld_factor * ultimate_strength / (correlation_factor * gamma_m2)

        normal_stress_limit: Annotated[
            float,
            symbol(
                id="sigma_perp_lim",
                glyph='σ_{"⊥",lim}',
                description="Design tensile normal stress limit across throat including long-joint factor (eq. 4.1 & Cl. 4.11)",
                unit="N/mm^2",
            ),
        ] = long_weld_factor * 0.9 * ultimate_strength / gamma_m2

        directional_von_mises_utilization: Annotated[
            float,
            symbol(
                id="eta_w_vm",
                glyph="η_{w,vm}",
                description="Directional equivalent (von Mises) utilization ratio",
                unit="",
            ),
        ] = equivalent_stress / directional_stress_limit
        check(
            id="fillet-weld-directional-vm",
            targets=("directional_von_mises_utilization",),
            explanation="Directional equivalent throat stress does not exceed β_{Lw,1} f_u / (β_w γ_{M2}) (Cl. 4.5.3.2 Eq. 4.1 & Cl. 4.11)",
            predicate=directional_von_mises_utilization <= 1.0,
        )

        directional_normal_utilization: Annotated[
            float,
            symbol(
                id="eta_w_n",
                glyph="η_{w,n}",
                description="Directional tensile normal stress utilization ratio",
                unit="",
            ),
        ] = max(0.0, normal_stress_perp) / normal_stress_limit
        check(
            id="fillet-weld-directional-normal",
            targets=("directional_normal_utilization",),
            explanation="Directional tensile normal throat stress does not exceed β_{Lw,1} 0.9 f_u / γ_{M2} (Cl. 4.5.3.2 Eq. 4.1 & Cl. 4.11)",
            predicate=directional_normal_utilization <= 1.0,
        )

        directional_utilization: Annotated[
            float,
            symbol(
                id="eta_w_dir",
                glyph="η_{w,dir}",
                description="Governing directional method utilization ratio",
                unit="",
            ),
        ] = max(directional_von_mises_utilization, directional_normal_utilization)
        check(
            id="fillet-weld-directional-governing",
            targets=("directional_utilization",),
            explanation="Governing directional fillet weld utilization does not exceed 1.0 (Cl. 4.5.3.2 & 4.11)",
            predicate=directional_utilization <= 1.0,
        )

    return {
        "leg_length": leg_length,
        "design_shear_strength": design_shear_strength,
        "resistance_per_unit_length": resistance_per_unit_length,
        "total_resistance": total_resistance,
        "long_weld_factor": long_weld_factor,
        "reduced_total_resistance": reduced_total_resistance,
        "applied_force_per_unit_length": applied_force_per_unit_length,
        "simplified_utilization": simplified_utilization,
        "equivalent_stress": equivalent_stress,
        "directional_stress_limit": directional_stress_limit,
        "normal_stress_limit": normal_stress_limit,
        "directional_von_mises_utilization": directional_von_mises_utilization,
        "directional_normal_utilization": directional_normal_utilization,
        "directional_utilization": directional_utilization,
    }
