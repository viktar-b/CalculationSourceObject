"""EN 1993-1-5 Cl. 6 resistance of unstiffened open webs to concentrated transverse forces."""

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

from .types import (
    EndClearDistance,
    StiffBearingLength,
    StiffenerSpacing,
    WebLoadType,
)


@calculation(
    id="en1993-web-transverse-force",
    title="EN 1993-1-5 unstiffened open-web resistance to transverse forces",
    metadata={
        "standard": "BS EN 1993-1-5:2006+A2:2019 Cl. 6.1–6.5",
        "keyOutputs": [
            "buckling_coefficient",
            "elastic_critical_force",
            "effective_loaded_length",
            "slenderness",
            "reduction_factor",
            "effective_length",
            "transverse_force_resistance",
        ],
    },
)
@section(
    id="web-transverse-force",
    title="Open-web resistance to transverse forces",
    root=True,
)
def calculate(
    web_depth: Annotated[
        float,
        symbol(
            glyph="h_{w}",
            description="Clear web depth between flanges (h - 2 t_f)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 431.6,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Web thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 8.5,
    flange_width: Annotated[
        float,
        symbol(
            glyph="b_{f}",
            description="Width of loaded flange",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 191.0,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{f}", description="Thickness of loaded flange", unit="mm"),
        bounds(gt=0.0),
    ] = 12.7,
    web_yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{yw}",
            description="Nominal yield strength of web",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    flange_yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{yf}",
            description="Nominal yield strength of loaded flange",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{st}", description="Modulus of elasticity", unit="N/mm^2"),
        bounds(gt=0.0),
    ] = 210000.0,
    stiff_bearing_length: StiffBearingLength = 100.0,
    stiffener_spacing: StiffenerSpacing = 2000.0,
    end_distance: EndClearDistance = 50.0,
    load_type: WebLoadType = 1,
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
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st"
    )

    text(
        id="scope",
        content=(
            "- Applies to unstiffened open webs (I-, H-, and channel sections) without longitudinal stiffeners; "
            "excludes closed hollow-section bearing.\n"
            "- Assumes the loaded flange is restrained against lateral movement at the point of load application (Cl. 6.1(1)).\n"
            "- Evaluates m_2 via the standard two-pass Cl. 6.5(1) check (active when λ̄_{F} > 0.5, zero otherwise) "
            "and uses c_{end} only for Type (c) end loading.\n"
            "- Excludes combined transverse-force and bending/axial interaction (Cl. 6.6)."
        ),
    )

    with document_section(
        id="bearing-length",
        title="Effective stiff bearing length",
    ):
        effective_stiff_bearing_length: Annotated[
            float,
            symbol(
                id="s_s_eff",
                glyph='s_{s,"eff"}',
                description="Effective stiff bearing length capped at clear web depth (Cl. 6.3(1))",
                unit="mm",
            ),
        ] = min(stiff_bearing_length, web_depth)

    with document_section(
        id="elastic-critical",
        title="Buckling coefficient and elastic critical force",
    ):
        buckling_coefficient_type_a: Annotated[
            float,
            symbol(
                id="k_F_a",
                glyph="k_{F,a}",
                description="Buckling coefficient for Type (a) one-flange loading (Fig. 6.1)",
                unit="",
            ),
        ] = 6.0 + 2.0 * (web_depth / stiffener_spacing) ** 2

        buckling_coefficient_type_b: Annotated[
            float,
            symbol(
                id="k_F_b",
                glyph="k_{F,b}",
                description="Buckling coefficient for Type (b) opposing-flange loading (Fig. 6.1)",
                unit="",
            ),
        ] = 3.5 + 2.0 * (web_depth / stiffener_spacing) ** 2

        buckling_coefficient_type_c: Annotated[
            float,
            symbol(
                id="k_F_c",
                glyph="k_{F,c}",
                description="Buckling coefficient for Type (c) end patch loading (Fig. 6.1)",
                unit="",
            ),
        ] = min(
            2.0 + 6.0 * (effective_stiff_bearing_length + end_distance) / web_depth,
            6.0,
        )

        buckling_coefficient: Annotated[
            float,
            symbol(
                id="k_F",
                glyph="k_{F}",
                description="Selected buckling coefficient for transverse loading (Fig. 6.1)",
                unit="",
                conditional="table",
            ),
        ] = (
            buckling_coefficient_type_a
            if load_type == 1
            else buckling_coefficient_type_b
            if load_type == 2
            else buckling_coefficient_type_c
        )

        elastic_critical_force: Annotated[
            float,
            symbol(
                id="F_cr",
                glyph="F_{cr}",
                description="Elastic critical buckling force of web under transverse load (Cl. 6.4 Eq. (6.5))",
                unit="N",
            ),
        ] = 0.9 * buckling_coefficient * young_modulus * web_thickness**3 / web_depth

    with document_section(
        id="effective-loaded-length",
        title="Flange parameters and effective loaded length",
    ):
        flange_parameter_m1: Annotated[
            float,
            symbol(
                id="m_1",
                glyph="m_{1}",
                description="Dimensionless flange-to-web strength and geometry parameter (Cl. 6.5 Eq. (6.8))",
                unit="",
            ),
        ] = (flange_yield_strength * flange_width) / (
            web_yield_strength * web_thickness
        )

        web_parameter_m2_trial: Annotated[
            float,
            symbol(
                id="m_2_tr",
                glyph="m_{2,tr}",
                description="Trial web slenderness parameter for λ̄_{F} > 0.5 (Cl. 6.5 Eq. (6.9))",
                unit="",
            ),
        ] = 0.02 * (web_depth / flange_thickness) ** 2

        end_length_le: Annotated[
            float,
            symbol(
                id="l_e",
                glyph="l_{e}",
                description="Characteristic dispersion length for Type (c) end loading (Cl. 6.5 Eq. (6.13))",
                unit="mm",
            ),
        ] = min(
            buckling_coefficient_type_c
            * young_modulus
            * web_thickness**2
            / (2.0 * web_yield_strength * web_depth),
            effective_stiff_bearing_length + end_distance,
        )

        trial_loaded_length_ab: Annotated[
            float,
            symbol(
                id="l_y_ab_tr",
                glyph="l_{y,ab,tr}",
                description="Trial effective loaded length for Types (a) and (b) (Cl. 6.5 Eq. (6.10))",
                unit="mm",
            ),
        ] = min(
            effective_stiff_bearing_length
            + 2.0
            * flange_thickness
            * (1.0 + math.sqrt(flange_parameter_m1 + web_parameter_m2_trial)),
            stiffener_spacing,
        )

        trial_loaded_length_c: Annotated[
            float,
            symbol(
                id="l_y_c_tr",
                glyph="l_{y,c,tr}",
                description="Trial effective loaded length for Type (c) (Cl. 6.5 Eqs. (6.10)–(6.12))",
                unit="mm",
            ),
        ] = min(
            trial_loaded_length_ab,
            end_length_le
            + flange_thickness
            * math.sqrt(
                flange_parameter_m1 / 2.0
                + (end_length_le / flange_thickness) ** 2
                + web_parameter_m2_trial
            ),
            end_length_le
            + flange_thickness
            * math.sqrt(flange_parameter_m1 + web_parameter_m2_trial),
        )

        trial_loaded_length: Annotated[
            float,
            symbol(
                id="l_y_tr",
                glyph="l_{y,tr}",
                description="Selected trial effective loaded length",
                unit="mm",
                conditional="table",
            ),
        ] = trial_loaded_length_c if load_type == 3 else trial_loaded_length_ab

        trial_slenderness: Annotated[
            float,
            symbol(
                id="lambda_F_tr",
                glyph='bar(lambda)_{"F,tr"}',
                description="Trial relative slenderness for m_2 activation check (Cl. 6.4 Eq. (6.4))",
                unit="",
            ),
        ] = math.sqrt(
            trial_loaded_length
            * web_thickness
            * web_yield_strength
            / elastic_critical_force
        )

        web_parameter_m2: Annotated[
            float,
            symbol(
                id="m_2",
                glyph="m_{2}",
                description="Web slenderness parameter (Cl. 6.5 Eq. (6.9))",
                unit="",
                conditional="table",
            ),
        ] = web_parameter_m2_trial if trial_slenderness > 0.5 else 0.0

        loaded_length_ab: Annotated[
            float,
            symbol(
                id="l_y_ab",
                glyph="l_{y,ab}",
                description="Effective loaded length for Types (a) and (b) (Cl. 6.5 Eq. (6.10))",
                unit="mm",
            ),
        ] = min(
            effective_stiff_bearing_length
            + 2.0
            * flange_thickness
            * (1.0 + math.sqrt(flange_parameter_m1 + web_parameter_m2)),
            stiffener_spacing,
        )

        loaded_length_c: Annotated[
            float,
            symbol(
                id="l_y_c",
                glyph="l_{y,c}",
                description="Effective loaded length for Type (c) (Cl. 6.5 Eqs. (6.10)–(6.12))",
                unit="mm",
            ),
        ] = min(
            loaded_length_ab,
            end_length_le
            + flange_thickness
            * math.sqrt(
                flange_parameter_m1 / 2.0
                + (end_length_le / flange_thickness) ** 2
                + web_parameter_m2
            ),
            end_length_le
            + flange_thickness
            * math.sqrt(flange_parameter_m1 + web_parameter_m2),
        )

        effective_loaded_length: Annotated[
            float,
            symbol(
                id="l_y",
                glyph="l_{y}",
                description="Governing effective loaded length",
                unit="mm",
                conditional="table",
            ),
        ] = loaded_length_c if load_type == 3 else loaded_length_ab

    with document_section(
        id="transverse-resistance",
        title="Slenderness, reduction factor, and design resistance",
    ):
        slenderness: Annotated[
            float,
            symbol(
                id="lambda_F",
                glyph='bar(lambda)_{"F"}',
                description="Non-dimensional slenderness for transverse loading (Cl. 6.4 Eq. (6.4))",
                unit="",
            ),
        ] = math.sqrt(
            effective_loaded_length
            * web_thickness
            * web_yield_strength
            / elastic_critical_force
        )

        reduction_factor: Annotated[
            float,
            symbol(
                id="chi_F",
                glyph="χ_{F}",
                description="Resistance reduction factor for local web buckling (Cl. 6.4 Eq. (6.3))",
                unit="",
            ),
        ] = min(0.5 / slenderness, 1.0)

        effective_length: Annotated[
            float,
            symbol(
                id="L_eff",
                glyph="L_{eff}",
                description="Effective length for resistance to transverse forces (Cl. 6.2 Eq. (6.2))",
                unit="mm",
            ),
        ] = reduction_factor * effective_loaded_length

        transverse_force_resistance: Annotated[
            float,
            symbol(
                id="F_Rd",
                glyph="F_{Rd}",
                description="Design resistance of unstiffened web to transverse forces (Cl. 6.2 Eq. (6.1))",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            web_yield_strength
            * effective_length
            * web_thickness
            / (gamma_m1 * 1000.0)
        )

    return {
        "buckling_coefficient": buckling_coefficient,
        "elastic_critical_force": elastic_critical_force,
        "flange_parameter_m1": flange_parameter_m1,
        "web_parameter_m2": web_parameter_m2,
        "effective_loaded_length": effective_loaded_length,
        "slenderness": slenderness,
        "reduction_factor": reduction_factor,
        "effective_length": effective_length,
        "transverse_force_resistance": transverse_force_resistance,
    }
