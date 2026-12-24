"""Bending and lateral-torsional buckling resistance for elliptical hollow sections (EHS)."""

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

from _cso_bindings.shared.en1993.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.steel.en1993.ehs.bending import calculate as cross_section_ehs_bending
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LoadHeightZg,
    LtbBucklingLength,
    MomentFactorC1,
    MomentFactorC2,
    ShearReductionFactor,
)
from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import (
    BendingAxis,
    BoundaryConditionFactor,
    FabricationQuality,
    MajorOuterDiameter,
    MinorOuterDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-ehs-bending-ltb",
    title="EN 1993: Elliptical hollow section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2.2 / BS EN 1993-1-6:2007 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "bending_resistance",
            "elastic_critical_moment",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Elliptical hollow section bending and LTB resistance",
    root=True,
)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    bending_axis: BendingAxis = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    rho_v: ShearReductionFactor = 0.0,
) -> CalculationResults:
    assert major_outer_diameter >= minor_outer_diameter, (
        "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    )
    assert minor_outer_diameter > 2.0 * wall_thickness, (
        "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Elliptical hollow section (EHS) with outer diameters h_t and b_t, "
            "wall thickness t_t, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Composes EHS cross-section bending M_{c,Rd} (Classes 1–4) with EN 1993-1-1 Cl. 6.3.2.2 general-case LTB (curve d, α_{LT} = 0.76 per Table 6.4).\n"
            "- Closed elliptical hollow tube neglects warping (I_{w} = 0, z_{j} = 0); circular sections (h_{t} = b_{t}) and minor-axis (z-z) bending are not susceptible to LTB (M_{b,Rd} = M_{c,Rd}, Cl. 6.3.2.1(2)).\n"
            "- For Class 4 major-axis beams, M_{Rd} = min(M_{c,Rd}, M_{b,Rd}) enforces both local shell buckling (γ_{M1,sh}) and global LTB (γ_{M1}); excludes biaxial bending and axial force."
        ),
    )

    ehs_bending = cross_section_ehs_bending(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        national_annex=national_annex,
        bending_axis=bending_axis,
        shell_length=shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        rho_v=rho_v,
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=ehs_bending["second_moment_z"],
        torsional_constant=ehs_bending["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        moment_factor_c3=0.0,
        monosymmetry_parameter_zj=0.0,
    )

    with document_section(
        id="ltb-parameters",
        title="Closed hollow-section LTB curve and limiting length",
    ):
        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for closed elliptical hollow sections (Cl. 6.3.2.2 general case, curve d, Table 6.4)",
                unit="",
            ),
        ]] = 0.76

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
                description="Shear-centre limiting unrestrained length where λ̄_LT = 0.2 (major axis, z_g = 0)",
                unit="mm",
            ),
        ] = (
            0.2**2
            * moment_factor_c1
            * math.pi
            * math.sqrt(
                STEEL_YOUNG_MODULUS
                * ehs_bending["second_moment_z"]
                * shear_modulus
                * ehs_bending["torsional_constant"]
            )
            / (ehs_bending["governing_section_modulus"] * ehs_bending["yield_strength"])
        )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=ehs_bending["governing_section_modulus"],
        yield_strength=ehs_bending["yield_strength"],
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=ehs_bending["lambda_lt_0"],
        beta_lt=ehs_bending["beta_lt"],
        gamma_m1=ehs_bending["gamma_m1"],
        moment_modification_kc=1.0,
    )

    with document_section(
        id="governing-resistance",
        title="Governing bending and LTB resistance",
    ):
        ltb_slenderness: Annotated[
            float,
            symbol(
                id="lambda_LT_gov",
                glyph='bar(lambda)_{"LT,gov"}',
                description="Governing non-dimensional LTB slenderness (0.0 when h_t = b_t or minor-axis bending per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ] = (
            0.0
            if (bending_axis == 2 or major_outer_diameter <= minor_outer_diameter)
            else ltb["ltb_slenderness"]
        )

        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="Governing LTB reduction factor (1.0 when h_t = b_t or minor-axis bending per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ] = (
            1.0
            if (bending_axis == 2 or major_outer_diameter <= minor_outer_diameter)
            else ltb["ltb_reduction_factor"]
        )

        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd_gov",
                glyph='M_{"b,Rd,gov"}',
                description="Design buckling resistance moment (equals M_c,Rd when h_t = b_t or minor-axis bending)",
                unit="kNm",
            ),
        ] = (
            ehs_bending["bending_resistance"]
            if (bending_axis == 2 or major_outer_diameter <= minor_outer_diameter)
            else ltb["buckling_moment_resistance"]
        )

        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing design bending resistance",
                unit="kNm",
                comment="Minimum of cross-section resistance M_c,Rd and LTB resistance M_b,Rd",
            ),
        ] = min(ehs_bending["bending_resistance"], buckling_moment_resistance)

    return {
        "area": ehs_bending["area"],
        "gamma_m1": ehs_bending["gamma_m1"],
        "equivalent_diameter": ehs_bending["equivalent_diameter"],
        "section_class": ehs_bending["section_class"],
        "yield_strength": ehs_bending["yield_strength"],
        "ultimate_strength": ehs_bending["ultimate_strength"],
        "cross_section_partial_factor": ehs_bending["cross_section_partial_factor"],
        "effective_modulus": ehs_bending["effective_modulus"],
        "governing_section_modulus": ehs_bending["governing_section_modulus"],
        "unreduced_bending_resistance": ehs_bending["unreduced_bending_resistance"],
        "bending_resistance": ehs_bending["bending_resistance"],
        "elastic_critical_moment": critical_moment["elastic_critical_moment"],
        "imperfection_factor_lt": imperfection_factor_lt,
        "ltb_limiting_length": ltb_limiting_length,
        "ltb_slenderness": ltb_slenderness,
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
    }
