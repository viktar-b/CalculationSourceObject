"""Preloaded HSFG bolt preload and slip resistance (Categories B and C) per BS EN 1993-1-8 Cl. 3.9."""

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

from .types import HoleType, PreloadedBoltClass, SlipCategory


@calculation(
    id="en1993-bolt-preloaded",
    title="EN 1993-1-8 preloaded HSFG bolt slip resistance",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 3.9 Tables 3.1, 3.6 & 3.7",
        "keyOutputs": [
            "preload_force",
            "slip_resistance_sls",
            "slip_resistance_uls",
            "tension_reduced_slip_resistance",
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
            glyph="F_{t,Ed}",
            description="Co-existing tensile force on bolt for selected slip category (F_{t,Ed,ser} for Cat B; F_{t,Ed} for Cat C)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 20.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Applies to preloaded high-strength bolt assemblies conforming to EN 14399 with controlled tightening.\n"
            "- Excludes companion ULS bolt shear, bearing, tension, and net-section checks required by Table 3.2 for Categories B and C."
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
                conditional="table",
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
        active_gamma_m3: Annotated[
            float,
            symbol(
                id="gamma_M3_act",
                glyph='γ_{"M3,act"}',
                description="Active slip partial factor for the selected connection category",
                unit="",
                conditional="table",
            ),
        ] = gamma_m3_ser if slip_category == 1 else gamma_m3

        clamping_force_reduced: Annotated[
            float,
            symbol(
                id="F_p_C_red",
                glyph="F_{p,C,red}",
                description="Net clamping force remaining under co-existing tension (clamped at 0 when 0.8 F_{t,Ed} >= F_{p,C})",
                unit="kN",
            ),
        ] = max(0.0, preload_force - 0.8 * applied_tension)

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

    return {
        "bolt_ultimate_strength": bolt_ultimate_strength,
        "preload_force": preload_force,
        "hole_factor": hole_factor,
        "slip_resistance_sls": slip_resistance_sls,
        "slip_resistance_uls": slip_resistance_uls,
        "tension_reduced_slip_resistance": tension_reduced_slip_resistance,
    }
