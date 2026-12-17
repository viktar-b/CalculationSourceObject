"""EN 1993-1-5 outstand compression element plate-buckling reduction."""

import math
from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text

from .modes import OutstandStressMode


@calculation(
    id="en1993-outstand-plate-reduction",
    title="EN 1993-1-5 outstand compression element reduction",
    metadata={
        "standard": "BS EN 1993-1-5 Cl. 4.4 / Table 4.2",
    },
)
@section(
    id="outstand-plate-reduction",
    title="Outstand compression element reduction",
    root=True,
)
def calculate(
    slenderness_ratio: Annotated[
        float,
        symbol(
            glyph="λ_{ct}",
            description="Outstand width-to-thickness ratio c / t",
            unit="",
        ),
    ] = 15.0,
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
    stress_mode: OutstandStressMode = 1,
) -> CalculationResults:
    assert slenderness_ratio > 0, "Width-to-thickness ratio must be positive"
    assert yield_strength > 0, "Yield strength must be positive"
    assert stress_ratio <= 1.0, "Stress ratio must not exceed 1.0"
    assert (
        stress_ratio >= -3.0
    ), "Stress ratio must not be less than -3.0 per EN 1993-1-5 Table 4.2"
    assert (
        stress_mode == 1 or stress_mode == 2
    ), "Stress mode must be 1 (tip compressed) or 2 (root compressed)"
    assert (
        stress_mode != 2 or stress_ratio >= -1.0
    ), "Root-compressed outstand table covers -1.0 <= psi <= 1.0 per EN 1993-1-5 Table 4.2"

    text(
        id="scope",
        content=(
            "Effective-width reduction factor rho and buckling factor k_sigma for "
            "unstiffened outstand compression elements per BS EN 1993-1-5 Cl. 4.4(2) "
            "and Table 4.2. The ratio psi = sigma_2 / sigma_1 takes compression "
            "positive with sigma_1 as the maximum compressive edge stress. Mode 1 "
            "(maximum compression at the free tip) covers -3 <= psi <= 1; mode 2 "
            "(maximum compression at the supported root) covers -1 <= psi <= 1. "
            "Candidate branch factors are shown and the active factor is selected "
            "by m_sigma; k_sigma,root clamps to 23.8 for psi <= -1 when mode 1 is "
            "run with psi < -1 (candidate branches outside their stated psi domain "
            "are inactive). Downstream callers compute b_eff = rho * b_bar for "
            "psi >= 0 and b_eff = rho * b_c with b_c = b_bar / (1 - psi) for "
            "psi < 0, where b_bar = c for outstand flanges and b_bar = h for "
            "angles. Per Table 4.2, b_eff lies adjacent to the supported edge for "
            "psi >= 0 and for root-compressed elements with psi < 0, and adjacent "
            "to the free tip for tip-compressed elements with psi < 0."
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

    tip_compression_buckling_factor: Annotated[
        float,
        symbol(
            id="k_sigma_tip",
            glyph="k_{σ,tip}",
            description="Buckling factor with maximum compression at free tip (1 >= psi >= -3)",
            unit="",
            comment="Candidate branch; active when m_σ = 1",
        ),
    ] = (
        0.43
        if stress_ratio == 1.0
        else 0.57 - 0.21 * stress_ratio + 0.07 * stress_ratio**2
    )

    root_buckling_factor_compression: Annotated[
        float,
        symbol(
            id="k_sigma_r1",
            glyph='k_{σ,"r1"}',
            description="Table 4.2 root-compressed buckling factor branch for 0 <= psi <= 1",
            unit="",
            comment="Candidate branch; inactive outside 0 <= ψ <= 1 or when m_σ = 1",
        ),
    ] = (
        0.43
        if stress_ratio == 1.0
        else 0.578 / (stress_ratio + 0.34)
        if stress_ratio > 0.0
        else 1.7
    )

    root_buckling_factor_bending: Annotated[
        float,
        symbol(
            id="k_sigma_r2",
            glyph='k_{σ,"r2"}',
            description="Table 4.2 root-compressed buckling factor branch for -1 < psi < 0",
            unit="",
            comment="Candidate branch; inactive outside -1 < ψ < 0 or when m_σ = 1",
        ),
    ] = 1.7 - 5.0 * stress_ratio + 17.1 * stress_ratio**2

    root_compression_buckling_factor: Annotated[
        float,
        symbol(
            id="k_sigma_root",
            glyph="k_{σ,root}",
            description="Buckling factor with maximum compression at supported root (1 >= psi >= -1)",
            unit="",
            comment="Clamps to 23.8 for ψ <= -1; active when m_σ = 2",
        ),
    ] = (
        root_buckling_factor_compression
        if stress_ratio >= 0.0
        else root_buckling_factor_bending
        if stress_ratio > -1.0
        else 23.8
    )

    buckling_factor: Annotated[
        float,
        symbol(
            id="k_sigma",
            glyph="k_{σ}",
            description="Selected plate buckling factor per EN 1993-1-5 Table 4.2",
            unit="",
        ),
    ] = (
        tip_compression_buckling_factor
        if stress_mode == 1
        else root_compression_buckling_factor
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
    ] = 0.748

    unclamped_reduction_factor: Annotated[
        float,
        symbol(
            id="rho_0",
            glyph="ρ_{0}",
            description="Unclamped Winter plate-buckling reduction factor",
            unit="",
            comment="Candidate branch; applies only when λ̄_p > λ̄_p,lim",
        ),
    ] = (plate_slenderness - 0.188) / plate_slenderness**2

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

    return {
        "epsilon": epsilon,
        "buckling_factor": buckling_factor,
        "plate_slenderness": plate_slenderness,
        "slenderness_limit": slenderness_limit,
        "reduction_factor": reduction_factor,
    }
