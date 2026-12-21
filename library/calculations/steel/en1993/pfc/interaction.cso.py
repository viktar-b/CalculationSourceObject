"""Combined axial compression and biaxial bending interaction for parallel flange channels (PFC)."""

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

from _cso_bindings.shared.en1993.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.steel.en1993.pfc.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
)
from shared.en1993.material.grades import En10025Part, SteelGrade
from shared.en1993.resistance.interaction_types import (
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorLT,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    TorsionalSusceptibility,
)

from .inputs import (
    BucklingLengthY,
    BucklingLengthZ,
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-interaction",
    title="EN 1993: Parallel flange channel axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.1(7), Cl. 6.2.9, Cl. 6.3.3 & Annex B / UK NA.2.17",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
            "k_yy",
            "k_yz",
            "k_zy",
            "k_zz",
            "member_interaction_ratio",
            "governing_utilization",
        ],
    },
)
@section(
    id="pfc-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 300.0,
    section_width: SectionWidth = 90.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 15.5,
    root_radius: RootRadius = 12.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 200.0,
    applied_moment_y: DesignMomentY = 45.0,
    applied_moment_z: DesignMomentZ = 8.0,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 2,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Loads act through shear centre S (no primary torsion); cross-section interaction uses conservative linear Cl. 6.2.1(7) for monosymmetric channels.\n"
            "- Classifies under pure compression (Table 5.2), rejects Class 4 (e_{N} deferred), and uses curve c (α_{c} = 0.49) for flexure and curve d (α_{LT} = 0.76) for LTB.\n"
            "- Uses Annex B Method 2 with open-section k_{zz} (Table B.2 unrestrained; Table B.1 with χ_{LT} = 1.0 when laterally restrained); excludes torsional-flexural compression buckling."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=constants["density"],
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="classification-and-resistances",
        title="Cross-section classification and design resistances",
    ):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_gov",
                glyph="f_{y,gov}",
                description="Governing nominal yield strength across web and flange",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

        web_epsilon: Annotated[
            float,
            symbol(
                id="eps_w",
                glyph="ε_{w}",
                description="Web steel grade factor sqrt(235 / f_y,w)",
                unit="",
            ),
        ] = math.sqrt(235.0 / web_material["yield_strength"])

        flange_epsilon: Annotated[
            float,
            symbol(
                id="eps_f",
                glyph="ε_{f}",
                description="Flange steel grade factor sqrt(235 / f_y,fl)",
                unit="",
            ),
        ] = math.sqrt(235.0 / flange_material["yield_strength"])

        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Internal web class under pure compression (Table 5.2 sheet 1)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * web_epsilon
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * web_epsilon
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * web_epsilon
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_f",
                glyph="C_{f}",
                description="Outstand flange class under pure compression (Table 5.2 sheet 2)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if profile["flange_slenderness_ratio"] <= 9.0 * flange_epsilon
            else 2
            if profile["flange_slenderness_ratio"] <= 10.0 * flange_epsilon
            else 3
            if profile["flange_slenderness_ratio"] <= 14.0 * flange_epsilon
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="Governing pure-compression cross-section class (Class 4 rejected by Cl. 6.2.9/6.3.3 guard)",
                unit="",
            ),
        ] = max(web_class, flange_class)

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing major-axis section modulus (W_pl,y Class 1–2; W_el,y Class 3)",
                unit="mm^3",
                conditional="table",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
        )

        governing_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_gov",
                glyph="W_{z,gov}",
                description="Governing minor-axis section modulus (W_pl,z Class 1–2; W_el,z Class 3)",
                unit="mm^3",
                conditional="table",
            ),
        ] = (
            profile["plastic_modulus_z"]
            if section_class <= 2
            else profile["elastic_modulus_z"]
        )

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design cross-section axial resistance (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = profile["area"] * governing_yield_strength / (annex["gamma_m0"] * 1000.0)

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design major-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_y * governing_yield_strength / (annex["gamma_m0"] * 1.0e6)

        bending_resistance_z: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_z * governing_yield_strength / (annex["gamma_m0"] * 1.0e6)

        moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Major-axis member moment resistance without LTB reduction (M_y,Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_y * governing_yield_strength / (annex["gamma_m1"] * 1.0e6)

        moment_resistance_z_m1: Annotated[
            float,
            symbol(
                id="M_z_M1_Rd",
                glyph='M_{"z,M1,Rd"}',
                description="Minor-axis member moment resistance (M_z,Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_z * governing_yield_strength / (annex["gamma_m1"] * 1.0e6)

    with document_section(
        id="buckling-curves",
        title="Flexural and LTB curve parameters",
    ):
        imperfection_factor_flexural: Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Flexural buckling imperfection factor for channels (curve c, Table 6.2)",
                unit="",
            ),
        ] = 0.49

        effective_ltb_method: Annotated[
            int,
            symbol(
                id="m_LT_eff",
                glyph="m_{LT,eff}",
                description="Active LTB method (1 = Cl. 6.3.2.3 under UK NA.2.17; 2 = Cl. 6.3.2.2 general case)",
                unit="",
                conditional="table",
            ),
        ] = 1 if (ltb_method == 1 and national_annex == 1) else 2

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled channels (curve d: Table 6.4 / UK NA.2.17)",
                unit="",
            ),
        ] = 0.76

    buckling_y = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_flexural,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_flexural,
        gamma_m1=annex["gamma_m1"],
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=profile["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        moment_factor_c1=moment_factor_c1,
    )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=governing_modulus_y,
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=effective_ltb_method,
        lambda_lt_0=annex["lambda_lt_0"],
        beta_lt=annex["beta_lt"],
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=moment_modification_kc,
    )

    with document_section(
        id="active-ltb-resistance",
        title="Active major-axis buckling moment resistance",
    ):
        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="Active LTB reduction factor (1.0 when laterally restrained / Table B.1)",
                unit="",
                conditional="table",
            ),
        ] = (
            1.0
            if torsional_susceptibility == 1
            else ltb["modified_ltb_reduction_factor"]
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance for Cl. 6.3.3",
                unit="kNm",
                conditional="table",
            ),
        ] = (
            moment_resistance_y_m1
            if torsional_susceptibility == 1
            else ltb["buckling_moment_resistance"]
        )

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=4,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
    )

    member = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=1,
        torsional_susceptibility=torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=buckling_y["buckling_resistance"],
        buckling_resistance_z=buckling_z["buckling_resistance"],
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=moment_resistance_z_m1,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=c_mlt,
    )

    with document_section(
        id="governing-interaction",
        title="Governing interaction utilization",
    ):
        governing_utilization: Annotated[
            float,
            symbol(
                id="U_gov",
                glyph='U_{"gov"}',
                description="Governing utilization across Cl. 6.2.1(7) cross-section and Cl. 6.3.3 member checks (<= 1.0 required)",
                unit="",
            ),
        ] = max(cs["cross_section_utilization"], member["governing_interaction_ratio"])

    return {
        "section_class": section_class,
        "governing_yield_strength": governing_yield_strength,
        "compression_resistance": compression_resistance,
        "bending_resistance_y": bending_resistance_y,
        "bending_resistance_z": bending_resistance_z,
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance_y": buckling_moment_resistance_y,
        "reduced_moment_resistance_y": cs["reduced_moment_resistance_y"],
        "reduced_moment_resistance_z": cs["reduced_moment_resistance_z"],
        "cross_section_utilization": cs["cross_section_utilization"],
        "k_yy": member["k_yy"],
        "k_yz": member["k_yz"],
        "k_zy": member["k_zy"],
        "k_zz": member["k_zz"],
        "interaction_ratio_6_61": member["interaction_ratio_6_61"],
        "interaction_ratio_6_62": member["interaction_ratio_6_62"],
        "member_interaction_ratio": member["governing_interaction_ratio"],
        "governing_utilization": governing_utilization,
    }
