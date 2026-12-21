"""Profile-agnostic lateral-torsional buckling resistance per BS EN 1993-1-1 Cl. 6.3.2."""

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

from .ltb_types import LtbMethod, MomentModificationKc


@calculation(
    id="en1993-lateral-torsional-buckling",
    title="EN 1993-1-1 lateral-torsional buckling resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.2.1–6.3.2.3 / UK NA.2.17",
        "keyOutputs": [
            "ltb_slenderness",
            "ltb_reduction_factor",
            "moment_modification_factor",
            "modified_ltb_reduction_factor",
            "buckling_moment_resistance",
        ],
    },
)
@section(
    id="lateral-torsional-buckling",
    title="Lateral-torsional buckling resistance",
    root=True,
)
def calculate(
    elastic_critical_moment: Annotated[
        float,
        symbol(
            glyph="M_{cr}",
            description="Elastic critical moment for lateral-torsional buckling",
            unit="kNm",
        ),
        bounds(gt=0),
    ] = 350.0,
    section_modulus_y: Annotated[
        float,
        symbol(
            glyph="W_{y}",
            description="Major-axis section modulus (W_pl,y Class 1–2; W_el,y Class 3; W_eff,y Class 4)",
            unit="mm^3",
        ),
        bounds(gt=0),
    ] = 1500000.0,
    yield_strength: Annotated[
        float,
        symbol(glyph="f_{y}", description="Nominal yield strength", unit="N/mm^2"),
        bounds(gt=0),
    ] = 355.0,
    imperfection_factor_lt: Annotated[
        float,
        symbol(
            glyph="α_{LT}",
            description="Lateral-torsional buckling imperfection factor (Table 6.3)",
            unit="",
        ),
        bounds(gt=0),
    ] = 0.49,
    ltb_method: LtbMethod = 1,
    lambda_lt_0: Annotated[
        float,
        symbol(
            glyph='bar(lambda)_{"LT,0"}',
            description="Plateau slenderness for rolled/equivalent welded LTB curve (Cl. 6.3.2.3)",
            unit="",
        ),
        bounds(ge=0.0, le=0.4, reason="EN 1993-1-1 Cl. 6.3.2.3(1) max 0.4"),
    ] = 0.4,
    beta_lt: Annotated[
        float,
        symbol(
            glyph='β_{"LT"}',
            description="Correction factor for rolled/equivalent welded LTB curve (Cl. 6.3.2.3)",
            unit="",
        ),
        bounds(gt=0.0, le=1.0, reason="EN 1993-1-1 Cl. 6.3.2.3(1)"),
    ] = 0.75,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='γ_{"M1"}',
            description="Partial factor for resistance of members to instability",
            unit="",
        ),
        bounds(gt=0),
    ] = 1.0,
    moment_modification_kc: MomentModificationKc = 1.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- General case (Cl. 6.3.2.2) uses plateau 0.2, β_{LT,eff} = 1.0, and disables f_{LT} modification.\n"
            "- Excludes shear interaction, biaxial bending, and axial-bending interaction."
        ),
    )

    with document_section(
        id="ltb-slenderness", title="Non-dimensional LTB slenderness and curve parameters"
    ):
        characteristic_moment_resistance: Annotated[
            float,
            symbol(
                id="M_Rk",
                glyph="M_{Rk}",
                description="Characteristic major-axis cross-section moment resistance",
                unit="kNm",
                comment="Factor 10^6 converts Nmm to kNm",
            ),
        ] = section_modulus_y * yield_strength / 1.0e6

        ltb_slenderness: Annotated[
            float,
            symbol(
                id="lambda_LT",
                glyph='bar(lambda)_{"LT"}',
                description="Non-dimensional slenderness for lateral-torsional buckling (Cl. 6.3.2.2, eq. 6.56)",
                unit="",
            ),
        ] = math.sqrt(characteristic_moment_resistance / elastic_critical_moment)

        effective_lambda_lt_0: Annotated[
            float,
            symbol(
                id="lambda_LT_0_eff",
                glyph='bar(lambda)_{"LT,0,eff"}',
                description="Active LTB plateau slenderness",
                unit="",
                conditional="table",
            ),
        ] = lambda_lt_0 if ltb_method == 1 else 0.2

        effective_beta_lt: Annotated[
            float,
            symbol(
                id="beta_LT_eff",
                glyph='β_{"LT,eff"}',
                description="Active LTB curve correction factor",
                unit="",
                conditional="table",
            ),
        ] = beta_lt if ltb_method == 1 else 1.0

    with document_section(
        id="ltb-reduction", title="LTB reduction factor and buckling moment resistance"
    ):
        ltb_auxiliary_factor: Annotated[
            float,
            symbol(
                id="Phi_LT",
                glyph='Φ_{"LT"}',
                description="Auxiliary LTB parameter (Cl. 6.3.2.2 / 6.3.2.3)",
                unit="",
            ),
        ] = 0.5 * (
            1.0
            + imperfection_factor_lt * (ltb_slenderness - effective_lambda_lt_0)
            + effective_beta_lt * ltb_slenderness**2
        )

        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT",
                glyph='χ_{"LT"}',
                description="Unmodified LTB reduction factor (eqs. 6.56–6.57)",
                unit="",
            ),
        ] = (
            1.0
            if ltb_slenderness <= effective_lambda_lt_0
            else min(
                1.0,
                1.0
                / (
                    ltb_auxiliary_factor
                    + math.sqrt(
                        ltb_auxiliary_factor**2
                        - effective_beta_lt * ltb_slenderness**2
                    )
                ),
                1.0 / ltb_slenderness**2,
            )
        )

        moment_modification_factor: Annotated[
            float,
            symbol(
                id="f_LT",
                glyph="f_{LT}",
                description="Moment-distribution modification factor (Cl. 6.3.2.3(2); 1.0 for general case)",
                unit="",
            ),
        ] = (
            min(
                1.0,
                1.0
                - 0.5
                * (1.0 - moment_modification_kc)
                * (1.0 - 2.0 * (ltb_slenderness - 0.8) ** 2),
            )
            if ltb_method == 1
            else 1.0
        )

        modified_ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_mod",
                glyph='χ_{"LT,mod"}',
                description="Modified LTB reduction factor (Cl. 6.3.2.3(2), eq. 6.58)",
                unit="",
            ),
        ] = (
            1.0
            if ltb_slenderness <= effective_lambda_lt_0
            else min(
                ltb_reduction_factor / moment_modification_factor,
                1.0,
                1.0 / ltb_slenderness**2,
            )
        )

        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd",
                glyph='M_{"b,Rd"}',
                description="Design buckling resistance moment (Cl. 6.3.2.1(3), eq. 6.55)",
                unit="kNm",
            ),
        ] = modified_ltb_reduction_factor * characteristic_moment_resistance / gamma_m1

    return {
        "ltb_slenderness": ltb_slenderness,
        "ltb_reduction_factor": ltb_reduction_factor,
        "moment_modification_factor": moment_modification_factor,
        "modified_ltb_reduction_factor": modified_ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
    }
