"""Standard LTB moment gradient factors C_1, C_2, C_3 and EN 1993-1-1 Table 6.6 k_c."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .ltb_types import EndMomentRatioPsi, LtbLoadingCase


@calculation(
    id="en1993-ltb-moment-factors",
    title="EN 1993-1-1 LTB moment factors C_1, C_2, C_3 and k_c",
    metadata={
        "standard": "BS EN 1993-1-1 Table 6.6 / NCCI SN003a / ENV 1993-1-1 Annex F",
        "keyOutputs": [
            "moment_factor_c1",
            "moment_factor_c2",
            "moment_factor_c3",
            "moment_modification_kc",
        ],
    },
)
@section(
    id="ltb-moment-factors",
    title="LTB moment gradient and correction factors",
    root=True,
)
def calculate(
    loading_case: LtbLoadingCase = 2,
    end_moment_ratio_psi: EndMomentRatioPsi = 1.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Assumes fork lateral/warping supports (k_{lt} = k_{w} = 1.0); ψ_{bm} is unused for transverse cases 2–5.\n"
            "- Fixed-end UDL (case 5) has governing hogging peak moments at the ends (M_{end} = -q L^2 / 12) and sagging at midspan; under moment reversal (case 5 or ψ_{bm} < 0), monosymmetric sections compress opposite flanges along the span and require direct eigenvalue LTB analysis.\n"
            "- Correction factor k_{c} applies only to Cl. 6.3.2.3 f_{LT} modification (disabled in Cl. 6.3.2.2); case 4 uses Cl. 6.3.2.3(2) k_{c} = 1 / sqrt(C_{1})."
        ),
    )

    with document_section(
        id="linear-end-moments",
        title="Linear end-moment factors",
    ):
        linear_moment_factor_c1: Annotated[
            float,
            symbol(
                id="C_1_lin",
                glyph="C_{1,lin}",
                description="Moment gradient factor for linear end moments (NCCI SN003a Table 1 piecewise-linear interpolation)",
                unit="",
                comment="I_w = 0 lower-bound envelope across ψ_bm in [-1.0, +1.0]",
            ),
        ] = (
            1.00 + (1.14 - 1.00) * (1.00 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= 0.75
            else 1.14 + (1.31 - 1.14) * (0.75 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= 0.50
            else 1.31 + (1.52 - 1.31) * (0.50 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= 0.25
            else 1.52 + (1.77 - 1.52) * (0.25 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= 0.0
            else 1.77 + (2.05 - 1.77) * (-end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= -0.25
            else 2.05 + (2.33 - 2.05) * (-0.25 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= -0.50
            else 2.33 + (2.57 - 2.33) * (-0.50 - end_moment_ratio_psi) / 0.25
            if end_moment_ratio_psi >= -0.75
            else 2.55 + (2.57 - 2.55) * (end_moment_ratio_psi + 1.00) / 0.25
        )

        linear_moment_factor_c3: Annotated[
            float,
            symbol(
                id="C_3_lin",
                glyph="C_{3,lin}",
                description="Monosymmetry factor for linear end moments (ENV 1993-1-1 Table F.1.1; 0 under moment reversal)",
                unit="",
                comment="1.000 for single curvature (ψ_bm >= 0, k = 1.0)",
            ),
        ] = 1.0 if end_moment_ratio_psi >= 0.0 else 0.0

        linear_modification_kc: Annotated[
            float,
            symbol(
                id="k_c_lin",
                glyph="k_{c,lin}",
                description="Table 6.6 moment correction factor for linear end moments",
                unit="",
                comment="BS EN 1993-1-1 Table 6.6",
            ),
        ] = 1.0 / (1.33 - 0.33 * end_moment_ratio_psi)

    with document_section(
        id="governing-factors",
        title="Governing LTB moment distribution factors",
    ):
        moment_factor_c1: Annotated[
            float,
            symbol(
                id="C_1",
                glyph="C_{1}",
                description="Equivalent uniform moment factor for M_cr",
                unit="",
                conditional="table",
            ),
        ] = (
            linear_moment_factor_c1
            if loading_case == 1
            else 1.127
            if loading_case == 2
            else 1.348
            if loading_case == 3
            else 1.04
            if loading_case == 4
            else 2.578
        )

        moment_factor_c2: Annotated[
            float,
            symbol(
                id="C_2",
                glyph="C_{2}",
                description="Transverse load-height factor for M_cr",
                unit="",
                conditional="table",
            ),
        ] = (
            0.0
            if loading_case == 1
            else 0.454
            if loading_case == 2
            else 0.630
            if loading_case == 3
            else 0.42
            if loading_case == 4
            else 1.554
        )

        moment_factor_c3: Annotated[
            float,
            symbol(
                id="C_3",
                glyph="C_{3}",
                description="Monosymmetry factor for M_cr (single-curvature bending without moment reversal)",
                unit="",
                conditional="table",
            ),
        ] = (
            linear_moment_factor_c3
            if loading_case == 1
            else 0.525
            if loading_case == 2
            else 0.411
            if loading_case == 3
            else 0.50
            if loading_case == 4
            else 0.0
        )
        applicable(
            id="monosymmetric-single-curvature",
            targets=("moment_factor_c3",),
            explanation=(
                "Single-curvature bending without moment reversal "
                "(excludes linear end moments with ψ_bm < 0 and fixed-end UDL); "
                "use direct eigenvalue LTB analysis for monosymmetric sections under moment reversal"
            ),
            predicate=(
                loading_case != 5
                and (loading_case != 1 or end_moment_ratio_psi >= 0.0)
            ),
        )

        moment_modification_kc: Annotated[
            float,
            symbol(
                id="k_c",
                glyph="k_{c}",
                description="Moment distribution correction factor (BS EN 1993-1-1 Table 6.6 / Cl. 6.3.2.3(2))",
                unit="",
                conditional="table",
            ),
        ] = (
            linear_modification_kc
            if loading_case == 1
            else 0.94
            if loading_case == 2
            else 0.86
            if loading_case == 3
            else 1.0 / math.sqrt(1.04)
            if loading_case == 4
            else 0.90
        )

    return {
        "moment_factor_c1": moment_factor_c1,
        "moment_factor_c2": moment_factor_c2,
        "moment_factor_c3": moment_factor_c3,
        "moment_modification_kc": moment_modification_kc,
    }
