"""EN 1993-1-5 Cl. 5.2-5.5 shear buckling resistance for stiffened or unstiffened flat webs."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .types import (
    DesignPanelMoment,
    DesignShearForce,
    EndPostType,
    FlangeOverhangSides,
    ShearBucklingEta,
    StiffenerSpacing,
)


@calculation(
    id="en1993-shear-buckling",
    title="EN 1993-1-5 slender-web shear buckling resistance",
    metadata={
        "standard": "BS EN 1993-1-5:2006+A2:2019 Cl. 5.1–5.5 & Annex A.3",
        "keyOutputs": [
            "web_shear_buckling_resistance",
            "flange_shear_buckling_resistance",
            "shear_buckling_resistance",
            "shear_buckling_utilization",
        ],
    },
)
@section(
    id="shear-buckling",
    title="Flat-web shear buckling resistance",
    root=True,
)
def calculate(
    web_depth: Annotated[
        float,
        symbol(
            glyph="h_{w}",
            description="Clear web depth between flanges",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 1000.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Web thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 10.0,
    stiffener_spacing: StiffenerSpacing = 1500.0,
    web_yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{yw}",
            description="Nominal yield strength of web",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    flange_width: Annotated[
        float,
        symbol(
            glyph="b_{f}",
            description="Width of flange providing the least axial resistance",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 300.0,
    flange_thickness: Annotated[
        float,
        symbol(
            glyph="t_{f}",
            description="Thickness of flange providing the least axial resistance",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 20.0,
    flange_yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{yf}",
            description="Nominal yield strength of flange",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    end_post_type: EndPostType = 1,
    eta: ShearBucklingEta = 1.0,
    applied_moment: DesignPanelMoment = 500.0,
    applied_shear: DesignShearForce = 800.0,
    flange_overhang_sides: FlangeOverhangSides = 2,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for cross-section flange moment resistance M_f,Rd (Cl. 5.4(1) / Cl. 7.1(1))",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='γ_{"M1"}',
            description="Partial factor for resistance of members to instability",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
) -> CalculationResults:
    assert flange_width >= web_thickness, (
        "Flange width b_f must be at least web thickness t_w"
    )

    text(
        id="scope",
        content=(
            "- Applies to flat webs without longitudinal stiffeners under pure or moment-accompanied shear.\n"
            "- Evaluates M_{f,Rd} for equal flanges with lever arm (h_{w} + t_{f}) using γ_{M0} (Cl. 5.4(1) / Cl. 7.1(1)), "
            "capping flange projection at 15 ε_{f} t_{f} per overhanging side (one-sided channel or symmetric I-section).\n"
            "- Treats unstiffened webs (p_{end} = 3, stiffeners at supports only) conservatively with the non-rigid Table 5.1 curve and V_{bf,Rd} = 0; "
            "sets V_{bf,Rd} = 0 when M_{Ed,v} >= M_{f,Rd}.\n"
            "- Excludes Cl. 7.1 bending-shear interaction and stiffener design (Cl. 9.3)."
        ),
    )

    with document_section(
        id="web-buckling-parameters",
        title="Shear buckling coefficient and web slenderness",
    ):
        web_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_w",
                glyph="ε_{w}",
                description="Web steel strength factor sqrt(235 / f_yw)",
                unit="",
                comment="Reference constant 235 is in N/mm²",
            ),
        ] = math.sqrt(235.0 / web_yield_strength)

        panel_aspect_ratio: Annotated[
            float,
            symbol(
                id="alpha_w",
                glyph="α_{w}",
                description="Web panel aspect ratio a_st / h_w",
                unit="",
            ),
        ] = stiffener_spacing / web_depth

        shear_buckling_coefficient: Annotated[
            float,
            symbol(
                id="k_tau",
                glyph="k_{τ}",
                description="Elastic shear buckling coefficient (Annex A.3)",
                unit="",
            ),
        ] = (
            5.34
            if end_post_type == 3
            else 5.34 + 4.0 / panel_aspect_ratio**2
            if panel_aspect_ratio >= 1.0
            else 4.0 + 5.34 / panel_aspect_ratio**2
        )

        web_slenderness_ratio: Annotated[
            float,
            symbol(
                id="lambda_hw",
                glyph="λ_{hw}",
                description="Clear web depth-to-thickness ratio h_w / t_w",
                unit="",
            ),
        ] = web_depth / web_thickness

        shear_buckling_slenderness_limit: Annotated[
            float,
            symbol(
                id="lambda_vb_lim",
                glyph="λ_{vb,lim}",
                description="Shear-buckling exemption limit for active stiffening condition (Cl. 5.1(2))",
                unit="",
            ),
        ] = (
            72.0 * web_epsilon / eta
            if end_post_type == 3
            else 31.0 * web_epsilon * math.sqrt(shear_buckling_coefficient) / eta
        )

        web_shear_slenderness: Annotated[
            float,
            symbol(
                id="lambda_w",
                glyph="bar(lambda)_{w}",
                description="Modified web slenderness for shear buckling (Cl. 5.3 Eqs. (5.5)–(5.6))",
                unit="",
            ),
        ] = (
            web_depth / (86.4 * web_thickness * web_epsilon)
            if end_post_type == 3
            else web_depth
            / (
                37.4
                * web_thickness
                * web_epsilon
                * math.sqrt(shear_buckling_coefficient)
            )
        )

        web_shear_buckling_factor: Annotated[
            float,
            symbol(
                id="chi_w",
                glyph="χ_{w}",
                description="Web shear buckling contribution factor (Cl. 5.3 Table 5.1)",
                unit="",
            ),
        ] = (
            eta
            if web_shear_slenderness < 0.83 / eta
            else 1.37 / (0.7 + web_shear_slenderness)
            if end_post_type == 1 and web_shear_slenderness >= 1.08
            else 0.83 / web_shear_slenderness
        )

        web_shear_buckling_resistance: Annotated[
            float,
            symbol(
                id="V_bw_Rd",
                glyph="V_{bw,Rd}",
                description="Contribution from the web to shear buckling resistance (Cl. 5.2 Eq. (5.2))",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            web_shear_buckling_factor
            * web_yield_strength
            * web_depth
            * web_thickness
            / (math.sqrt(3.0) * gamma_m1 * 1000.0)
        )

    with document_section(
        id="flange-contribution",
        title="Flange contribution to shear resistance",
    ):
        flange_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_f",
                glyph="ε_{f}",
                description="Flange steel strength factor sqrt(235 / f_yf)",
                unit="",
                comment="Reference constant 235 is in N/mm²",
            ),
        ] = math.sqrt(235.0 / flange_yield_strength)

        effective_flange_width: Annotated[
            float,
            symbol(
                id="b_f_eff",
                glyph="b_{f,eff}",
                description="Effective flange width limited to 15 ε_f t_f per overhanging side of web (Cl. 5.4(1))",
                unit="mm",
            ),
        ] = (
            min(flange_width, web_thickness + 15.0 * flange_epsilon * flange_thickness)
            if flange_overhang_sides == 1
            else min(
                flange_width, web_thickness + 30.0 * flange_epsilon * flange_thickness
            )
        )

        flange_moment_resistance: Annotated[
            float,
            symbol(
                id="M_f_Rd",
                glyph="M_{f,Rd}",
                description="Design moment resistance of effective flanges alone (Cl. 5.4(1) / Cl. 7.1(1))",
                unit="kNm",
                comment="Factor 10^6 converts N·mm to kNm",
            ),
        ] = (
            effective_flange_width
            * flange_thickness
            * flange_yield_strength
            * (web_depth + flange_thickness)
            / (gamma_m0 * 1.0e6)
        )

        flange_hinge_distance: Annotated[
            float,
            symbol(
                id="c_fl",
                glyph="c_{fl}",
                description="Distance between flange plastic hinges (Cl. 5.4 Eq. (5.9))",
                unit="mm",
            ),
        ] = stiffener_spacing * (
            0.25
            + 1.6
            * effective_flange_width
            * flange_thickness**2
            * flange_yield_strength
            / (web_thickness * web_depth**2 * web_yield_strength)
        )

        flange_shear_buckling_resistance: Annotated[
            float,
            symbol(
                id="V_bf_Rd",
                glyph="V_{bf,Rd}",
                description="Contribution from the flanges to shear buckling resistance (Cl. 5.4 Eq. (5.8))",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            0.0
            if end_post_type == 3 or applied_moment >= flange_moment_resistance
            else (
                effective_flange_width
                * flange_thickness**2
                * flange_yield_strength
                / (flange_hinge_distance * gamma_m1 * 1000.0)
            )
            * (1.0 - (applied_moment / flange_moment_resistance) ** 2)
        )

    with document_section(
        id="total-shear-buckling",
        title="Total shear buckling resistance and utilization",
    ):
        max_shear_buckling_resistance: Annotated[
            float,
            symbol(
                id="V_b_Rd_max",
                glyph="V_{b,Rd,max}",
                description="Upper limit on shear buckling resistance (Cl. 5.2 Eq. (5.1))",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            eta
            * web_yield_strength
            * web_depth
            * web_thickness
            / (math.sqrt(3.0) * gamma_m1 * 1000.0)
        )

        shear_buckling_resistance: Annotated[
            float,
            symbol(
                id="V_b_Rd",
                glyph="V_{b,Rd}",
                description="Total design shear buckling resistance (Cl. 5.2 Eq. (5.1))",
                unit="kN",
            ),
        ] = min(
            web_shear_buckling_resistance + flange_shear_buckling_resistance,
            max_shear_buckling_resistance,
        )

        shear_buckling_utilization: Annotated[
            float,
            symbol(
                id="u_Vb",
                glyph="u_{Vb}",
                description="Shear buckling utilization ratio V_Ed / V_{b,Rd} (Cl. 5.5 Eq. (5.10))",
                unit="",
            ),
        ] = applied_shear / shear_buckling_resistance

        applicable(
            id="shear-buckling-required",
            targets=("shear_buckling_utilization",),
            explanation=(
                "Web slenderness h_w / t_w exceeds EN 1993-1-5 Cl. 5.1(2) "
                "shear-buckling exemption limit"
            ),
            predicate=web_slenderness_ratio > shear_buckling_slenderness_limit,
        )

    return {
        "panel_aspect_ratio": panel_aspect_ratio,
        "shear_buckling_coefficient": shear_buckling_coefficient,
        "shear_buckling_slenderness_limit": shear_buckling_slenderness_limit,
        "web_shear_slenderness": web_shear_slenderness,
        "web_shear_buckling_factor": web_shear_buckling_factor,
        "web_shear_buckling_resistance": web_shear_buckling_resistance,
        "effective_flange_width": effective_flange_width,
        "flange_moment_resistance": flange_moment_resistance,
        "flange_shear_buckling_resistance": flange_shear_buckling_resistance,
        "shear_buckling_resistance": shear_buckling_resistance,
        "shear_buckling_utilization": shear_buckling_utilization,
    }
