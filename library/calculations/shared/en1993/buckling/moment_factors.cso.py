"""Standard LTB moment gradient factors C_1, C_2, C_3 and EN 1993-1-1 Table 6.6 k_c."""

from typing import Annotated

from cso_python import (
    CalculationResults,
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
        "standard": "BS EN 1993-1-1 Table 6.6 / NCCI SN003a",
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
            "- Applies to laterally unrestrained spans with fork lateral/warping supports (k_{lt} = k_{w} = 1.0); ψ_{bm} is unused for transverse load cases 2–5.\n"
            "- Linear end moments use the continuous capped quadratic fit C_{1,lin} <= 2.70 to NCCI SN003a Table 1 and Wagner-weighted C_{3,lin} = 0.5 (1 + ψ_{bm}) C_{1,lin}.\n"
            "- Correction factor k_{c} applies only to Cl. 6.3.2.3 f_{LT} modification (disabled under Cl. 6.3.2.2 general case)."
        ),
    )

    with document_section(
        id="linear-end-moments",
        title="Linear end-moment continuous expressions",
    ):
        linear_moment_factor_c1: Annotated[
            float,
            symbol(
                id="C_1_lin",
                glyph="C_{1,lin}",
                description="Moment gradient factor for linear end moments (capped at 2.70)",
                unit="",
                comment="Continuous quadratic fit to NCCI SN003a Table 1",
            ),
        ] = min(
            2.70,
            1.88
            - 1.40 * end_moment_ratio_psi
            + 0.52 * end_moment_ratio_psi**2,
        )

        linear_moment_factor_c3: Annotated[
            float,
            symbol(
                id="C_3_lin",
                glyph="C_{3,lin}",
                description="Monosymmetry factor for linear end moments",
                unit="",
                comment="Average-moment Wagner weighting 0.5 (1 + ψ_bm) C_1,lin",
            ),
        ] = 0.5 * (1.0 + end_moment_ratio_psi) * linear_moment_factor_c1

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
                description="Monosymmetry factor for M_cr",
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
            else 0.753
        )

        moment_modification_kc: Annotated[
            float,
            symbol(
                id="k_c",
                glyph="k_{c}",
                description="Moment distribution correction factor (BS EN 1993-1-1 Table 6.6)",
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
            else 0.94
            if loading_case == 4
            else 0.90
        )

    return {
        "moment_factor_c1": moment_factor_c1,
        "moment_factor_c2": moment_factor_c2,
        "moment_factor_c3": moment_factor_c3,
        "moment_modification_kc": moment_modification_kc,
    }
