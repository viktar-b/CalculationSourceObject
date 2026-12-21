"""Profile-agnostic torsional and monosymmetric torsional-flexural buckling resistance per BS EN 1993-1-1 Cl. 6.3.1.4."""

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

from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)


@calculation(
    id="en1993-torsional-flexural-buckling",
    title="EN 1993-1-1 torsional and torsional-flexural buckling resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.1.4",
        "keyOutputs": [
            "polar_radius_of_gyration_squared",
            "elastic_critical_torsional_force",
            "torsional_buckling_resistance",
            "elastic_critical_torsional_flexural_force",
            "torsional_flexural_buckling_resistance",
        ],
    },
)
@section(
    id="torsional-flexural-buckling",
    title="Torsional and torsional-flexural buckling resistance",
    root=True,
)
def calculate(
    effective_area: Annotated[
        float,
        symbol(
            glyph="A_{eff}",
            description="Cross-sectional area (gross A for Class 1–3; effective A_eff for Class 4)",
            unit="mm^2",
        ),
        bounds(gt=0),
    ] = 6910.0,
    yield_strength: Annotated[
        float,
        symbol(glyph="f_{y}", description="Nominal yield strength", unit="N/mm^2"),
        bounds(gt=0),
    ] = 275.0,
    radius_of_gyration_1: Annotated[
        float,
        symbol(
            glyph="i_{1}",
            description="Gross radius of gyration about first principal axis",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 165.0,
    radius_of_gyration_2: Annotated[
        float,
        symbol(
            glyph="i_{2}",
            description="Gross radius of gyration about second principal axis",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 28.5,
    shear_centre_offset: Annotated[
        float,
        symbol(
            glyph="e_{sc}",
            description="Distance between centroid and shear centre along the axis of symmetry (0 for doubly symmetric)",
            unit="mm",
        ),
        bounds(ge=0),
    ] = 56.0,
    torsional_constant: Annotated[
        float,
        symbol(
            glyph="I_{T}",
            description="St Venant torsional constant",
            unit="mm^4",
        ),
        bounds(gt=0),
    ] = 630000.0,
    warping_constant: Annotated[
        float,
        symbol(
            glyph="I_{w}",
            description="Warping constant (0 for closed hollow sections and angles)",
            unit="mm^6",
        ),
        bounds(ge=0),
    ] = 2.19e11,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,T}",
            description="Torsional buckling length",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 4000.0,
    elastic_critical_flexural_force: Annotated[
        float,
        symbol(
            glyph="N_{cr,f}",
            description="Elastic critical flexural buckling force about the symmetry axis coupling with torsion",
            unit="N",
        ),
        bounds(gt=0),
    ] = 2.45e7,
    imperfection_factor: Annotated[
        float,
        symbol(
            glyph="α_{tf}",
            description="Imperfection factor for torsional and torsional-flexural buckling (Cl. 6.3.1.4(3), Tables 6.1–6.2)",
            unit="",
        ),
        bounds(gt=0),
    ] = 0.49,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='γ_{"M1"}',
            description="Partial factor for resistance of members to instability",
            unit="",
        ),
        bounds(gt=0),
    ] = 1.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Assumes Vlasov thin-walled theory with pinned, fork-supported ends and matching flexural and torsional buckling lengths.\n"
            "- Excludes asymmetric sections without an axis of symmetry (cubic characteristic equation)."
        ),
    )

    with document_section(
        id="pure-torsional-buckling",
        title="Pure torsional buckling",
    ):
        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about the shear centre",
                unit="mm^2",
            ),
        ] = radius_of_gyration_1**2 + radius_of_gyration_2**2 + shear_centre_offset**2

        polar_radius_of_gyration: Annotated[
            float,
            symbol(
                id="i_0",
                glyph="i_{0}",
                description="Polar radius of gyration about the shear centre",
                unit="mm",
            ),
        ] = math.sqrt(polar_radius_of_gyration_squared)

        shear_modulus: Annotated[
            float,
            symbol(
                id="G_st",
                glyph="G_{st}",
                description="Elastic shear modulus",
                unit="N/mm^2",
                comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
            ),
        ] = STEEL_YOUNG_MODULUS / (2.0 * (1.0 + STEEL_POISSON_RATIO))

        elastic_critical_torsional_force: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical pure torsional buckling force about the shear centre",
                unit="N",
            ),
        ] = (
            math.pi**2 * STEEL_YOUNG_MODULUS * warping_constant / buckling_length_t**2
            + shear_modulus * torsional_constant
        ) / polar_radius_of_gyration_squared

        torsional_slenderness: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph="bar(lambda)_{T}",
                description="Non-dimensional slenderness for pure torsional buckling (Cl. 6.3.1.4(2), eqs. 6.52–6.53)",
                unit="",
            ),
        ] = math.sqrt(
            effective_area * yield_strength / elastic_critical_torsional_force
        )

    torsional_buckling = perry_robertson(
        slenderness=torsional_slenderness,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="coupled-torsional-flexural",
        title="Coupled monosymmetric torsional-flexural buckling",
    ):
        monosymmetry_coupling_factor: Annotated[
            float,
            symbol(
                id="beta_TF",
                glyph="β_{TF}",
                description="Monosymmetric torsional-flexural coupling parameter (1 - e_sc^2 / i_0^2)",
                unit="",
            ),
        ] = 1.0 - shear_centre_offset**2 / polar_radius_of_gyration_squared

        tf_discriminant: Annotated[
            float,
            symbol(
                id="D_TF",
                glyph="D_{TF}",
                description="Square-root discriminant of the coupled torsional-flexural quadratic",
                unit="N",
            ),
        ] = math.sqrt(
            (elastic_critical_flexural_force - elastic_critical_torsional_force) ** 2
            + 4.0
            * (1.0 - monosymmetry_coupling_factor)
            * elastic_critical_flexural_force
            * elastic_critical_torsional_force
        )

        elastic_critical_torsional_flexural_force: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph="N_{cr,TF}",
                description="Elastic critical coupled torsional-flexural buckling force",
                unit="N",
            ),
        ] = (
            elastic_critical_flexural_force
            + elastic_critical_torsional_force
            - tf_discriminant
        ) / (2.0 * monosymmetry_coupling_factor)

        torsional_flexural_slenderness: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="bar(lambda)_{TF}",
                description="Non-dimensional slenderness for torsional-flexural buckling (Cl. 6.3.1.4(2), eqs. 6.52–6.53)",
                unit="",
            ),
        ] = math.sqrt(
            effective_area * yield_strength / elastic_critical_torsional_flexural_force
        )

    coupled_buckling = perry_robertson(
        slenderness=torsional_flexural_slenderness,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-resistances",
        title="Design buckling resistances",
    ):
        torsional_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph="N_{b,T,Rd}",
                description="Design pure torsional buckling resistance (Cl. 6.3.1.1 and 6.3.1.4)",
                unit="kN",
            ),
        ] = (
            torsional_buckling["reduction_factor"]
            * effective_area
            * yield_strength
            / (gamma_m1 * 1000.0)
        )

        torsional_flexural_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph="N_{b,TF,Rd}",
                description="Design coupled torsional-flexural buckling resistance (Cl. 6.3.1.1 and 6.3.1.4)",
                unit="kN",
            ),
        ] = (
            coupled_buckling["reduction_factor"]
            * effective_area
            * yield_strength
            / (gamma_m1 * 1000.0)
        )

    return {
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "elastic_critical_torsional_force": elastic_critical_torsional_force,
        "torsional_slenderness": torsional_slenderness,
        "torsional_reduction_factor": torsional_buckling["reduction_factor"],
        "torsional_buckling_resistance": torsional_buckling_resistance,
        "monosymmetry_coupling_factor": monosymmetry_coupling_factor,
        "elastic_critical_torsional_flexural_force": elastic_critical_torsional_flexural_force,
        "torsional_flexural_slenderness": torsional_flexural_slenderness,
        "torsional_flexural_reduction_factor": coupled_buckling["reduction_factor"],
        "torsional_flexural_buckling_resistance": torsional_flexural_buckling_resistance,
    }
