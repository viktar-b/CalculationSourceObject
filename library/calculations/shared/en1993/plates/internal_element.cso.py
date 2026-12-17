"""EN 1993-1-5 internal compression element plate-buckling reduction."""

import math
from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text


@calculation(
    id="en1993-internal-plate-reduction",
    title="EN 1993-1-5 internal compression element reduction",
    metadata={
        "standard": "BS EN 1993-1-5:2006+A2:2019 Cl. 4.4 / Table 4.1",
    },
)
@section(
    id="internal-plate-reduction",
    title="Internal compression element reduction",
    root=True,
)
def calculate(
    slenderness_ratio: Annotated[
        float,
        symbol(
            glyph="λ_{ct}",
            description="Flat width-to-thickness ratio c / t",
            unit="",
        ),
    ] = 45.0,
    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y}",
            description="Nominal yield strength of the element",
            unit="N/mm^2",
        ),
    ] = 355.0,
    stress_ratio: Annotated[
        float,
        symbol(
            glyph="ψ",
            description="Edge stress ratio sigma_2 / sigma_1",
            unit="",
        ),
    ] = 1.0,
) -> CalculationResults:
    assert slenderness_ratio > 0, "Width-to-thickness ratio must be positive"
    assert yield_strength > 0, "Yield strength must be positive"
    assert (
        stress_ratio >= -3.0
    ), "Stress ratio must not be less than -3.0 per BS EN 1993-1-5:2006+A2:2019 Table 4.1"
    assert stress_ratio <= 1.0, "Stress ratio must not exceed 1.0"

    text(
        id="scope",
        content=(
            "Effective-width reduction factor rho, buckling factor k_sigma, and "
            "effective-width split fractions for unstiffened internal compression "
            "elements per BS EN 1993-1-5:2006+A2:2019 Cl. 4.4(2) and Table 4.1 "
            "over -3 <= psi <= 1. The ratio psi = sigma_2 / sigma_1 takes "
            "compression positive with sigma_1 as the maximum compressive edge "
            "stress. Downstream callers compute b_eff = rho * c for psi >= 0 and "
            "b_eff = rho * b_c with b_c = c / (1 - psi) for psi < 0."
        ),
    )

    epsilon: Annotated[
        float,
        symbol(
            id="epsilon",
            glyph="ε",
            description="Material factor dependent on yield strength",
            unit="",
            comment="Reference constant 235 is in N/mm²",
        ),
    ] = math.sqrt(235.0 / yield_strength)

    buckling_factor_compression: Annotated[
        float,
        symbol(
            id="k_sigma_1",
            glyph="k_{σ,1}",
            description="Table 4.1 buckling factor branch for 0 <= psi <= 1",
            unit="",
            comment="Candidate branch; inactive outside 0 <= ψ <= 1",
        ),
    ] = (
        4.0
        if stress_ratio == 1.0
        else 8.2 / (1.05 + stress_ratio)
        if stress_ratio > 0.0
        else 7.81
    )

    buckling_factor_bending: Annotated[
        float,
        symbol(
            id="k_sigma_2",
            glyph="k_{σ,2}",
            description="Table 4.1 buckling factor branch for -1 < psi < 0",
            unit="",
            comment="Candidate branch; inactive outside -1 < ψ < 0",
        ),
    ] = 7.81 - 6.29 * stress_ratio + 9.78 * stress_ratio**2

    buckling_factor_tension: Annotated[
        float,
        symbol(
            id="k_sigma_3",
            glyph="k_{σ,3}",
            description="Table 4.1 buckling factor branch for -3 <= psi < -1",
            unit="",
            comment="Candidate branch; inactive outside -3 <= ψ < -1",
        ),
    ] = 5.98 * (1.0 - stress_ratio) ** 2

    buckling_factor: Annotated[
        float,
        symbol(
            id="k_sigma",
            glyph="k_{σ}",
            description="Plate buckling factor per EN 1993-1-5 Table 4.1",
            unit="",
        ),
    ] = (
        buckling_factor_compression
        if stress_ratio >= 0.0
        else buckling_factor_bending
        if stress_ratio > -1.0
        else 23.9
        if stress_ratio == -1.0
        else buckling_factor_tension
    )

    plate_slenderness: Annotated[
        float,
        symbol(
            id="lambda_p",
            glyph="bar(lambda)_{p}",
            description="Non-dimensional plate slenderness per EN 1993-1-5 Cl. 4.4(2)",
            unit="",
        ),
    ] = slenderness_ratio / (28.4 * epsilon * math.sqrt(buckling_factor))

    slenderness_limit: Annotated[
        float,
        symbol(
            id="lambda_p_lim",
            glyph='bar(lambda)_{p,"lim"}',
            description="Limiting plate slenderness for full effectiveness",
            unit="",
            comment="BS EN 1993-1-5 Cl. 4.4(2)",
        ),
    ] = 0.5 + math.sqrt(0.085 - 0.055 * stress_ratio)

    unclamped_reduction_factor: Annotated[
        float,
        symbol(
            id="rho_0",
            glyph="ρ_{0}",
            description="Unclamped Winter plate-buckling reduction factor",
            unit="",
            comment="Candidate branch; applies only when λ̄_p > λ̄_p,lim",
        ),
    ] = (plate_slenderness - 0.055 * (3.0 + stress_ratio)) / plate_slenderness**2

    reduction_factor: Annotated[
        float,
        symbol(
            id="rho",
            glyph="ρ",
            description="Reduction factor for plate buckling per EN 1993-1-5 Cl. 4.4(2)",
            unit="",
        ),
    ] = (
        1.0
        if plate_slenderness <= slenderness_limit
        else min(1.0, unclamped_reduction_factor)
    )

    edge_one_fraction: Annotated[
        float,
        symbol(
            id="alpha_e1",
            glyph="α_{e,1}",
            description="Fraction of b_eff adjacent to maximum-compression edge (b_e1 / b_eff)",
            unit="",
        ),
    ] = 2.0 / (5.0 - stress_ratio) if stress_ratio >= 0.0 else 0.4

    edge_two_fraction: Annotated[
        float,
        symbol(
            id="alpha_e2",
            glyph="α_{e,2}",
            description="Fraction of b_eff adjacent to lower-stress edge or neutral axis (b_e2 / b_eff)",
            unit="",
        ),
    ] = 1.0 - edge_one_fraction

    return {
        "epsilon": epsilon,
        "buckling_factor": buckling_factor,
        "plate_slenderness": plate_slenderness,
        "slenderness_limit": slenderness_limit,
        "reduction_factor": reduction_factor,
        "edge_one_fraction": edge_one_fraction,
        "edge_two_fraction": edge_two_fraction,
    }
