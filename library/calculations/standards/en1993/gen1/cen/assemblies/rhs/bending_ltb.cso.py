"""Major-axis bending and lateral-torsional buckling resistance for rectangular hollow sections (RHS)."""

import math
from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)

from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_bending import (
    calculate as effective_bending,
)
from standards.en1993.gen1.cen.clauses.buckling.ltb_types import (
    LtbBucklingLength,
    MomentFactorC1,
    ShearReductionFactor,
)
from standards.en1993.gen1.cen.clauses.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.ndp_types import GammaM0, GammaM1

from .inputs import SectionDepth, SectionWidth, WallThickness


@calculation(
    id="en1993-rhs-bending-ltb",
    title="EN 1993: Rectangular hollow section bending and LTB resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2.2",
        "keyOutputs": [
            "section_class",
            "bending_resistance",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Major-axis bending and lateral-torsional buckling resistance",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    rho_v: ShearReductionFactor = 0.0,
    gamma_m0: GammaM0 = 1.0,
    gamma_m1: GammaM1 = 1.0,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Rectangular hollow section (RHS) with depth h_t, width b_t, "
            "wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 "
            "principal axes y-y (major) and z-z (minor)."
        ),
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Major-axis (y-y) bending with warping neglected (I_{w} = 0); square or minor-axis sections (h_{t} <= b_{t}) are not susceptible to LTB (Cl. 6.3.2.1(2)).\n"
            "- LTB is inactive when L_{cr,LT} <= L_{c,LT}; CEN EN 1993-1-1 Table 6.4 classifies hollow sections under 'Other cross-sections' (Cl. 6.3.2.2 general case, curve d, plateau 0.2).\n"
            "- Cl. 6.2.8 high-shear reduction uses conservative full-section (1 - ρ_{V}); excludes biaxial bending and axial interaction."
        ),
    )

    effective = effective_bending(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
    )

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=effective["yield_strength"],
        gamma_m0=gamma_m0,
        rho_v=rho_v,
        web_section_modulus=0.0,
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    with document_section(
        id="ltb-parameters",
        title="Hollow-section LTB curve and limiting length",
    ):
        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for hollow sections (EN 1993-1-1 Table 6.4 curve d, Cl. 6.3.2.2)",
                unit="",
            ),
        ]] = 0.76

        general_lambda_lt_0: Final[Annotated[
            float,
            symbol(
                id="lambda_LT_0_gen",
                glyph='bar(lambda)_{"LT,0,gen"}',
                description="Cl. 6.3.2.2 general-case LTB plateau slenderness governing limiting length L_c,LT",
                unit="",
            ),
        ]] = 0.2

        shear_modulus: Annotated[
            float,
            symbol(
                id="G_st",
                glyph="G_{st}",
                description="Elastic shear modulus",
                unit="N/mm^2",
                comment="EN 1993-1-1 Cl. 3.2.6(1)",
            ),
        ] = STEEL_YOUNG_MODULUS / (2.0 * (1.0 + STEEL_POISSON_RATIO))

        ltb_limiting_length: Annotated[
            float,
            symbol(
                id="L_c_LT",
                glyph="L_{c,LT}",
                description="Limiting unrestrained length where λ̄_LT = 0.2 (LTB inactive for L_cr,LT <= L_c,LT)",
                unit="mm",
            ),
        ] = (
            general_lambda_lt_0**2
            * moment_factor_c1
            * math.pi
            * math.sqrt(
                STEEL_YOUNG_MODULUS
                * effective["second_moment_z"]
                * shear_modulus
                * effective["torsional_constant"]
            )
            / (bending["governing_section_modulus"] * effective["yield_strength"])
        )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=bending["governing_section_modulus"],
        yield_strength=effective["yield_strength"],
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=0.2,
        beta_lt=1.0,
        gamma_m1=gamma_m1,
        moment_modification_kc=1.0,
    )

    with document_section(
        id="governing-resistance",
        title="Governing major-axis bending resistance",
    ):
        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="Governing unmodified LTB reduction factor (1.0 when h_t <= b_t per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ] = 1.0 if section_depth <= section_width else ltb["ltb_reduction_factor"]

        modified_ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_mod_gov",
                glyph='χ_{"LT,mod,gov"}',
                description="Governing modified LTB reduction factor (1.0 when h_t <= b_t per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ] = (
            1.0
            if section_depth <= section_width
            else ltb["modified_ltb_reduction_factor"]
        )

        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd_gov",
                glyph='M_{"b,Rd,gov"}',
                description="Design buckling resistance moment (equals M_c,Rd when h_t <= b_t)",
                unit="kNm",
            ),
        ] = (
            bending["bending_resistance"]
            if section_depth <= section_width
            else ltb["buckling_moment_resistance"]
        )

        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing design major-axis bending resistance",
                unit="kNm",
                comment="Minimum of cross-section resistance M_c,Rd and LTB resistance M_b,Rd",
            ),
        ] = min(bending["bending_resistance"], buckling_moment_resistance)

    return {
        "section_class": effective["section_class"],
        "yield_strength": effective["yield_strength"],
        "ultimate_strength": effective["ultimate_strength"],
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
        "elastic_critical_moment": critical_moment["elastic_critical_moment"],
        "imperfection_factor_lt": imperfection_factor_lt,
        "ltb_limiting_length": ltb_limiting_length,
        "ltb_slenderness": ltb["ltb_slenderness"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "moment_modification_factor": ltb["moment_modification_factor"],
        "modified_ltb_reduction_factor": modified_ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
    }
