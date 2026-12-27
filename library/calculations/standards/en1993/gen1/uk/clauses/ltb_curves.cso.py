"""UK NA.2.17 lateral-torsional buckling curve selection and plateau parameters."""

from typing import Annotated, Final, Literal

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from standards.en1993.gen1.cen.clauses.buckling.ltb_types import LtbMethod

from .ndp import (
    UK_BETA_LT_ROLLED,
    UK_BETA_LT_WELDED,
    UK_LAMBDA_LT_0_ROLLED,
    UK_LAMBDA_LT_0_WELDED,
)


@calculation(
    id="uk-en1993-ltb-curves",
    title="UK NA to BS EN 1993: Lateral-torsional buckling curve parameters (NA.2.17)",
    metadata={
        "standard": "NA to BS EN 1993-1-1 Cl. NA.2.17 / EN 1993-1-1 Tables 6.3–6.4",
        "keyOutputs": [
            "active_ltb_method",
            "imperfection_factor_lt",
            "lambda_lt_0",
            "beta_lt",
        ],
    },
)
@section(id="uk-ltb-curves", title="UK NA.2.17 LTB curve selection", root=True)
def calculate(
    uk_ltb_profile: Annotated[
        Literal[1, 2, 3, 4, 5],
        symbol(
            glyph='p_{"LT,UK"}',
            description="Cross-section profile family under UK NA.2.17",
            unit="",
            labels={
                1: "Rolled I- or H-section (b/c/d at h/b = 2.0, 3.1)",
                2: "Welded I-section (c/d at h/b = 2.0; Cl. 6.3.2.2 for h/b > 3.1)",
                3: "Rolled parallel flange channel PFC (curve d)",
                4: "Hot-finished RHS (b/c/d at h/b = 2.0, 3.1)",
                5: "Cold-formed RHS (c/d at h/b = 2.0)",
            },
        ),
    ] = 1,
    depth_to_width_ratio: Annotated[
        float,
        symbol(
            glyph="r_{hb}",
            description="Section depth-to-width ratio h_t / b_t",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 2.0,
    ltb_method: LtbMethod = 1,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Encodes NA to BS EN 1993-1-1 Cl. NA.2.17 buckling-curve reassignments for Cl. 6.3.2.3 "
            "and falls back to EN 1993-1-1 Table 6.4 for Cl. 6.3.2.2 general case.\n"
            "- Welded I-sections with h_{t}/b_{t} > 3.1 fall back automatically from Cl. 6.3.2.3 to Cl. 6.3.2.2 per NA.2.17(b)."
        ),
    )

    active_ltb_method: Annotated[
        int,
        symbol(
            id="m_LT_act",
            glyph='m_{"LT,act"}',
            description="Active LTB method (1 = Cl. 6.3.2.3; 2 = Cl. 6.3.2.2 general case)",
            unit="",
        ),
    ] = (
        2
        if (ltb_method == 2 or (uk_ltb_profile == 2 and depth_to_width_ratio > 3.1))
        else 1
    )

    rolled_ih_or_hf_rhs_alpha: Annotated[
        float,
        symbol(
            id="alpha_LT_r_uk",
            glyph='α_{"LT,r,UK"}',
            description="UK NA.2.17 rolled I/H and hot-finished RHS imperfection factor (b <= 2.0, c <= 3.1, d > 3.1)",
            unit="",
        ),
    ] = (
        0.34
        if depth_to_width_ratio <= 2.0
        else 0.49
        if depth_to_width_ratio <= 3.1
        else 0.76
    )

    welded_or_cf_rhs_alpha: Annotated[
        float,
        symbol(
            id="alpha_LT_w_uk",
            glyph='α_{"LT,w,UK"}',
            description="UK NA.2.17 welded I and cold-formed RHS imperfection factor (c <= 2.0, d > 2.0)",
            unit="",
        ),
    ] = 0.49 if depth_to_width_ratio <= 2.0 else 0.76

    general_case_alpha: Annotated[
        float,
        symbol(
            id="alpha_LT_gen",
            glyph='α_{"LT,gen"}',
            description="EN 1993-1-1 Table 6.4 general-case imperfection factor (Cl. 6.3.2.2)",
            unit="",
        ),
    ] = (
        (0.21 if depth_to_width_ratio <= 2.0 else 0.34)
        if uk_ltb_profile == 1
        else welded_or_cf_rhs_alpha
        if uk_ltb_profile == 2
        else 0.76
    )

    imperfection_factor_lt: Annotated[
        float,
        symbol(
            id="alpha_LT",
            glyph="α_{LT}",
            description="Governing LTB imperfection factor (UK NA.2.17 / Table 6.4)",
            unit="",
        ),
    ] = (
        general_case_alpha
        if active_ltb_method == 2
        else rolled_ih_or_hf_rhs_alpha
        if uk_ltb_profile == 1 or uk_ltb_profile == 4
        else welded_or_cf_rhs_alpha
        if uk_ltb_profile == 2 or uk_ltb_profile == 5
        else 0.76
    )

    GENERAL_LAMBDA_LT_0: Final[
        Annotated[
            float,
            symbol(
                glyph='bar(lambda)_{"LT,0,gen"}',
                description="EN 1993-1-1 Cl. 6.3.2.2 general-case LTB plateau slenderness",
                unit="",
                comment="EN 1993-1-1 Cl. 6.3.2.2(1)",
            ),
        ]
    ] = 0.2

    GENERAL_BETA_LT: Final[
        Annotated[
            float,
            symbol(
                glyph='β_{"LT,gen"}',
                description="EN 1993-1-1 Cl. 6.3.2.2 general-case LTB curve factor",
                unit="",
                comment="EN 1993-1-1 Cl. 6.3.2.2(1)",
            ),
        ]
    ] = 1.0

    lambda_lt_0: Annotated[
        float,
        symbol(
            id="lambda_LT_0_uk_act",
            glyph='bar(lambda)_{"LT,0,act"}',
            description="Active LTB plateau slenderness (UK NA.2.17 / Cl. 6.3.2.2)",
            unit="",
        ),
    ] = (
        GENERAL_LAMBDA_LT_0
        if active_ltb_method == 2
        else UK_LAMBDA_LT_0_WELDED
        if uk_ltb_profile == 2
        else UK_LAMBDA_LT_0_ROLLED
    )

    beta_lt: Annotated[
        float,
        symbol(
            id="beta_LT_uk_act",
            glyph='β_{"LT,act"}',
            description="Active LTB curve correction factor (UK NA.2.17 / Cl. 6.3.2.2)",
            unit="",
        ),
    ] = (
        GENERAL_BETA_LT
        if active_ltb_method == 2
        else UK_BETA_LT_WELDED
        if uk_ltb_profile == 2
        else UK_BETA_LT_ROLLED
    )

    return {
        "active_ltb_method": active_ltb_method,
        "imperfection_factor_lt": imperfection_factor_lt,
        "lambda_lt_0": lambda_lt_0,
        "beta_lt": beta_lt,
    }
