"""Elastic critical moment for lateral-torsional buckling of doubly and monosymmetric beams."""

import math
from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)

from .ltb_types import (
    LoadHeightZg,
    LtbBucklingLength,
    MomentFactorC1,
    MomentFactorC2,
    MomentFactorC3,
    MonosymmetryParameterZj,
)


@calculation(
    id="en1993-elastic-critical-moment",
    title="EN 1993-1-1 elastic critical moment M_cr",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.2 / NCCI SN003a",
        "keyOutputs": [
            "elastic_critical_minor_force",
            "elastic_critical_moment",
        ],
    },
)
@section(
    id="elastic-critical-moment",
    title="Elastic critical moment for lateral-torsional buckling",
    root=True,
)
def calculate(
    second_moment_z: Annotated[
        float,
        symbol(
            glyph="I_{z}",
            description="Gross second moment of area about the minor axis (z-z)",
            unit="mm^4",
        ),
        bounds(gt=0),
    ] = 14500000.0,
    torsional_constant: Annotated[
        float,
        symbol(
            glyph="I_{T}",
            description="St Venant torsional constant",
            unit="mm^4",
        ),
        bounds(gt=0),
    ] = 370000.0,
    warping_constant: Annotated[
        float,
        symbol(
            glyph="I_{w}",
            description="Warping constant (0 for closed hollow sections)",
            unit="mm^6",
        ),
        bounds(ge=0.0),
    ] = 7.05e11,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    effective_length_factor_k: Annotated[
        float,
        symbol(
            glyph="k_{lt}",
            description="Effective length factor for lateral bending end restraint",
            unit="",
            comment="1.0 for fork supports; 0.5 for full lateral fixity",
        ),
        bounds(gt=0),
    ] = 1.0,
    warping_length_factor_kw: Annotated[
        float,
        symbol(
            glyph="k_{w}",
            description="Effective length factor for warping end restraint",
            unit="",
            comment="1.0 for free warping; 0.5 for full warping fixity",
        ),
        bounds(gt=0),
    ] = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    moment_factor_c3: MomentFactorC3 = 0.0,
    monosymmetry_parameter_zj: MonosymmetryParameterZj = 0.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Uniform doubly symmetric or monosymmetric cross-section bent in the plane of symmetry (NCCI SN003a 3-factor formulation).\n"
            "- Sign convention: z_{g} > 0 toward compression flange is destabilizing (reduces M_{cr}); z_{j} > 0 with larger flange in compression increases M_{cr} and z_{j} < 0 with stem toe / smaller flange in compression decreases M_{cr}.\n"
            "- Reduces identically to the doubly symmetric shear-centre formula when z_{g} = 0 and z_{j} = 0; excludes cantilevers and tapered members."
        ),
    )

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

    effective_buckling_length: Annotated[
        float,
        symbol(
            id="L_eff_lt",
            glyph="L_{eff,LT}",
            description="Effective lateral buckling length between lateral restraints",
            unit="mm",
        ),
    ] = effective_length_factor_k * buckling_length_lt

    elastic_critical_minor_force: Annotated[
        float,
        symbol(
            id="N_cr_z",
            glyph="N_{cr,z}",
            description="Elastic critical minor-axis flexural buckling force",
            unit="N",
        ),
    ] = math.pi**2 * STEEL_YOUNG_MODULUS * second_moment_z / effective_buckling_length**2

    warping_stiffness_term: Annotated[
        float,
        symbol(
            id="r_w_sq",
            glyph="r_{w}^{2}",
            description="Warping stiffness contribution to elastic critical moment",
            unit="mm^2",
        ),
    ] = (
        (effective_length_factor_k / warping_length_factor_kw) ** 2
        * warping_constant
        / second_moment_z
    )

    torsional_stiffness_term: Annotated[
        float,
        symbol(
            id="r_t_sq",
            glyph="r_{t}^{2}",
            description="St Venant torsional stiffness contribution to elastic critical moment",
            unit="mm^2",
        ),
    ] = shear_modulus * torsional_constant / elastic_critical_minor_force

    effective_asymmetry_offset: Annotated[
        float,
        symbol(
            id="z_asym",
            glyph="z_{asym}",
            description="Combined load-height and monosymmetry offset (C_2 z_g - C_3 z_j)",
            unit="mm",
        ),
    ] = (
        moment_factor_c2 * load_height_zg
        - moment_factor_c3 * monosymmetry_parameter_zj
    )

    elastic_critical_moment_nmm: Annotated[
        float,
        symbol(
            id="M_cr_Nmm",
            glyph="M_{cr,Nmm}",
            description="Elastic critical moment for lateral-torsional buckling",
            unit="Nmm",
        ),
    ] = (
        moment_factor_c1
        * elastic_critical_minor_force
        * (
            math.sqrt(
                warping_stiffness_term
                + torsional_stiffness_term
                + effective_asymmetry_offset**2
            )
            - effective_asymmetry_offset
        )
    )

    elastic_critical_moment: Annotated[
        float,
        symbol(
            id="M_cr",
            glyph="M_{cr}",
            description="Elastic critical moment for lateral-torsional buckling",
            unit="kNm",
            comment="Factor 10^6 converts Nmm to kNm",
        ),
    ] = elastic_critical_moment_nmm / 1.0e6

    return {
        "elastic_critical_minor_force": elastic_critical_minor_force,
        "elastic_critical_moment": elastic_critical_moment,
    }
