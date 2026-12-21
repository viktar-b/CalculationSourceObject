"""EN 1993-1-1 plastic shear resistance, shear-buckling slenderness check, and Cl. 6.2.8 high-shear reduction."""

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

from .types import DesignShearForce, ShearBucklingEta


@calculation(
    id="en1993-shear-resistance",
    title="EN 1993-1-1 plastic shear resistance and high-shear reduction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / BS EN 1993-1-5 Cl. 5.1(2)",
        "keyOutputs": [
            "plastic_shear_resistance",
            "shear_utilization",
            "web_slenderness_ratio",
            "shear_buckling_slenderness_limit",
            "shear_buckling_slenderness_utilization",
            "high_shear_reduction_factor",
        ],
    },
)
@section(id="shear-resistance", title="Plastic shear resistance and high-shear reduction", root=True)
def calculate(
    shear_area: Annotated[
        float,
        symbol(glyph="A_{v}", description="Cross-section shear area", unit="mm^2"),
        bounds(gt=0.0),
    ] = 2500.0,
    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y}",
            description="Nominal yield strength of sheared web or wall",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    web_depth: Annotated[
        float,
        symbol(
            glyph="h_{w}",
            description="Clear web depth between flanges (0 omits flat-web slenderness check)",
            unit="mm",
        ),
        bounds(ge=0.0),
    ] = 300.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Web or wall thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 10.0,
    applied_shear: DesignShearForce = 200.0,
    eta: ShearBucklingEta = 1.0,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Assumes absence of torsion (Cl. 6.2.6(1)) and unstiffened flat webs for the "
            "h_w / t_w <= 72 ε_{v} / η_{v} shear-buckling exemption (Cl. 6.2.6(6) / EN 1993-1-5 Cl. 5.1(2)).\n"
            "- Setting h_w = 0 (circular hollow sections) leaves the flat-web slenderness ratio inactive "
            "(cylindrical shell shear buckling follows EN 1993-1-6).\n"
            "- High-shear reduction factor ρ_{V} (Cl. 6.2.8) applies for V_{Ed} <= V_{pl,Rd} "
            "(u_{V} <= 1.0); above V_{pl,Rd}, ρ_{V} is capped at 1.0."
        ),
    )

    with document_section(id="plastic-shear", title="Plastic shear resistance"):
        plastic_shear_resistance: Annotated[
            float,
            symbol(
                id="V_pl_Rd",
                glyph="V_{pl,Rd}",
                description="Design plastic shear resistance (Cl. 6.2.6 Eq. (6.18))",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = shear_area * (yield_strength / math.sqrt(3.0)) / (gamma_m0 * 1000.0)

        shear_utilization: Annotated[
            float,
            symbol(
                id="u_V",
                glyph="u_{V}",
                description="Plastic shear utilization ratio V_Ed / V_{pl,Rd}",
                unit="",
                comment="Must not exceed 1.0 (Cl. 6.2.6 Eq. (6.17))",
            ),
        ] = applied_shear / plastic_shear_resistance

    with document_section(
        id="shear-buckling-slenderness",
        title="Unstiffened web shear-buckling slenderness",
    ):
        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_v",
                glyph="ε_{v}",
                description="Steel strength factor sqrt(235 / f_y)",
                unit="",
                comment="Reference constant 235 is in N/mm²",
            ),
        ] = math.sqrt(235.0 / yield_strength)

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
                id="lambda_v_lim",
                glyph="λ_{v,lim}",
                description="Unstiffened web shear-buckling exemption limit 72 ε_v / η_v",
                unit="",
                comment="EN 1993-1-1 Cl. 6.2.6(6) / EN 1993-1-5 Cl. 5.1(2)",
            ),
        ] = 72.0 * epsilon / eta

        shear_buckling_slenderness_utilization: Annotated[
            float,
            symbol(
                id="u_vb",
                glyph="u_{vb}",
                description="Web shear-buckling slenderness ratio (h_w / t_w) / (72 ε_v / η_v)",
                unit="",
                comment="<= 1.0 exempts unstiffened flat web from shear buckling (Cl. 6.2.6(6))",
            ),
        ] = web_slenderness_ratio / shear_buckling_slenderness_limit

    with document_section(
        id="high-shear-reduction",
        title="High-shear bending reduction factor",
    ):
        high_shear_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_V",
                glyph="ρ_{V}",
                description="High-shear reduction factor for bending-shear interaction (Cl. 6.2.8 Eq. (6.29))",
                unit="",
                conditional="table",
            ),
        ] = (
            0.0
            if applied_shear <= 0.5 * plastic_shear_resistance
            else 1.0
            if applied_shear >= plastic_shear_resistance
            else (2.0 * applied_shear / plastic_shear_resistance - 1.0) ** 2
        )

    return {
        "plastic_shear_resistance": plastic_shear_resistance,
        "shear_utilization": shear_utilization,
        "epsilon": epsilon,
        "web_slenderness_ratio": web_slenderness_ratio,
        "shear_buckling_slenderness_limit": shear_buckling_slenderness_limit,
        "shear_buckling_slenderness_utilization": shear_buckling_slenderness_utilization,
        "high_shear_reduction_factor": high_shear_reduction_factor,
    }
