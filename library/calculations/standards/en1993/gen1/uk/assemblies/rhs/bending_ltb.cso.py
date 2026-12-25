"""UK NA to BS EN 1993 major-axis bending and LTB resistance for rectangular hollow sections (RHS)."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)

from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_bending import (
    calculate as effective_bending,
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
from _cso_bindings.standards.en1993.gen1.uk.clauses.ltb_curves import (
    calculate as uk_ltb_curves,
)
from standards.en1993.gen1.cen.assemblies.rhs.inputs import (
    SectionDepth,
    SectionWidth,
    WallThickness,
)
from standards.en1993.gen1.cen.clauses.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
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
from standards.en1993.gen1.uk.clauses.ndp import UK_GAMMA_M0, UK_GAMMA_M1


@calculation(
    id="uk-en1993-rhs-bending-ltb",
    title="UK NA to BS EN 1993: Rectangular hollow section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2 / UK NA.2.15 & NA.2.17",
        "keyOutputs": [
            "section_class",
            "bending_resistance",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="uk-rhs-bending-ltb",
    title="Major-axis bending and lateral-torsional buckling resistance (UK NA)",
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
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    rho_v: ShearReductionFactor = 0.0,
) -> CalculationResults:
    figure(
        id="diagram",
        path="../../../cen/assemblies/rhs/diagram.svg",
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
            "- Major-axis (y-y) bending per NA to BS EN 1993-1-1 with warping neglected (I_{w} = 0); sections with h_{t} <= b_{t} are not susceptible to LTB (Cl. 6.3.2.1(2)).\n"
            "- LTB is inactive when L_{cr,LT} <= L_{c,LT}; UK NA.2.17 Cl. 6.3.2.3 uses h_{t}/b_{t} curves b/c/d for hot-finished and c/d for cold-formed hollow sections, while Cl. 6.3.2.2 general case uses curve d.\n"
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
        gamma_m0=UK_GAMMA_M0,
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
        id="ltb-geometry",
        title="Hollow-section aspect ratio and UK NA.2.17 profile family",
    ):
        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t",
                unit="",
            ),
        ] = section_depth / section_width

        uk_ltb_profile: Annotated[
            int,
            symbol(
                id="p_LT_rhs",
                glyph='p_{"LT,RHS"}',
                description="UK NA.2.17 hollow-section LTB profile code (4 = hot-finished RHS, 5 = cold-formed RHS)",
                unit="",
            ),
        ] = 4 if manufacturing_process == 1 else 5

    uk_ltb = uk_ltb_curves(
        uk_ltb_profile=uk_ltb_profile,
        depth_to_width_ratio=depth_to_width_ratio,
        ltb_method=ltb_method,
    )

    with document_section(
        id="ltb-limiting-length",
        title="Hollow-section limiting unrestrained length",
    ):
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

        ltb_limiting_length: Annotated[
            float,
            symbol(
                id="L_c_LT",
                glyph="L_{c,LT}",
                description="Limiting unrestrained length where λ̄_LT = λ̄_LT,0 (LTB inactive for L_cr,LT <= L_c,LT)",
                unit="mm",
            ),
        ] = (
            uk_ltb["lambda_lt_0"] ** 2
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
        imperfection_factor_lt=uk_ltb["imperfection_factor_lt"],
        ltb_method=uk_ltb["active_ltb_method"],
        lambda_lt_0=uk_ltb["lambda_lt_0"],
        beta_lt=uk_ltb["beta_lt"],
        gamma_m1=UK_GAMMA_M1,
        moment_modification_kc=moment_modification_kc,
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
        "imperfection_factor_lt": uk_ltb["imperfection_factor_lt"],
        "ltb_limiting_length": ltb_limiting_length,
        "ltb_slenderness": ltb["ltb_slenderness"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "moment_modification_factor": ltb["moment_modification_factor"],
        "modified_ltb_reduction_factor": modified_ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
    }
