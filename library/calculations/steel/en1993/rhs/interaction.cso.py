"""Combined axial compression and biaxial bending interaction for rectangular hollow sections (RHS)."""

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
from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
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
from _cso_bindings.steel.en1993.rhs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
)
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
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
    SectionDepth,
    SectionWidth,
    WallThickness,
)


@calculation(
    id="en1993-rhs-interaction",
    title="EN 1993: Rectangular hollow section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B / UK NA.2.17 / BS EN 10210 / BS EN 10219",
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
    id="rhs-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 400.0,
    applied_moment_y: DesignMomentY = 50.0,
    applied_moment_z: DesignMomentZ = 15.0,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 2,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 1,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
    )
    assert (
        manufacturing_process == 1 and section_depth > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_depth > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_depth > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_depth > 6.0 * wall_thickness)
        )
    ), "Section depth h_t must leave positive flat webs clear of inner and outer corner radii"
    assert (
        manufacturing_process == 1 and section_width > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_width > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_width > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_width > 6.0 * wall_thickness)
        )
    ), "Section width b_t must leave positive flat flanges clear of inner and outer corner radii"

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
            "- Closed rectangular hollow sections default to Annex B Table B.1 (not susceptible to torsional deformations, χ_{LT} = 1.0); select Table B.2 for deep slender unrestrained RHS (h_{t} > b_{t}) to activate Cl. 6.3.2 LTB (I_{w} = 0). Sections with h_{t} <= b_{t} always use Table B.1 and χ_{LT} = 1.0.\n"
            "- Classifies conservatively under pure compression (max(c_{w}, c_{f})/t_{t} <= 42 ε); Class 4 eccentric-shift (e_{N}) interaction is deferred.\n"
            "- Uses basic yield f_{yb} for cold-formed tubes, Table 6.2 curves a0/a (hot-finished) or c (cold-formed), and excludes high-shear reduction and torsion."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        density=constants["density"],
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(
        id="classification-and-resistances",
        title="Cross-section classification, resistances, and area ratios",
    ):
        epsilon_sec: Annotated[
            float,
            symbol(
                id="eps_sec",
                glyph="ε_{sec}",
                description="Steel grade factor sqrt(235 / f_y)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        governing_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_gov_div_t",
                glyph='c_{"gov"}/t_{t}',
                description="Governing internal compression flat width-to-thickness ratio",
                unit="",
            ),
        ] = max(
            profile["web_slenderness_ratio"],
            profile["flange_slenderness_ratio"],
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="Governing pure-compression cross-section class (Table 5.2 sheet 1; Class 4 rejected by guard)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if governing_slenderness_ratio <= 33.0 * epsilon_sec
            else 2
            if governing_slenderness_ratio <= 38.0 * epsilon_sec
            else 3
            if governing_slenderness_ratio <= 42.0 * epsilon_sec
            else 4
        )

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
        ] = profile["area"] * material["yield_strength"] / (annex["gamma_m0"] * 1000.0)

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design major-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m0"] * 1.0e6)

        bending_resistance_z: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_z * material["yield_strength"] / (annex["gamma_m0"] * 1.0e6)

        moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Major-axis member moment resistance without LTB reduction (M_y,Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6)

        moment_resistance_z_m1: Annotated[
            float,
            symbol(
                id="M_z_M1_Rd",
                glyph='M_{"z,M1,Rd"}',
                description="Minor-axis member moment resistance (M_z,Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_z * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6)

        web_area_ratio: Annotated[
            float,
            symbol(
                id="r_aw",
                glyph="r_{aw}",
                description="Geometric web area ratio (A_t - 2 b_t t_t) / A_t (Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = max(
            (profile["area"] - 2.0 * section_width * wall_thickness) / profile["area"],
            0.0,
        )

        flange_area_ratio: Annotated[
            float,
            symbol(
                id="r_af",
                glyph="r_{af}",
                description="Geometric flange area ratio (A_t - 2 h_t t_t) / A_t (Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = max(
            (profile["area"] - 2.0 * section_depth * wall_thickness) / profile["area"],
            0.0,
        )

    with document_section(
        id="buckling-curves",
        title="Flexural and LTB curve selection",
    ):
        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_fb",
                glyph="α_{fb}",
                description="Flexural buckling imperfection factor (Table 6.2: a0/a hot-finished, c cold-formed)",
                unit="",
                conditional="table",
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
        )

        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t",
                unit="",
            ),
        ] = section_depth / section_width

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

        hot_finished_uk_imperfection_lt: Annotated[
            float,
            symbol(
                id="alpha_LT_hf",
                glyph="α_{LT,HF,UK}",
                description="UK NA.2.17 hot-finished hollow-section LTB imperfection factor (b/c/d)",
                unit="",
                conditional="table",
            ),
        ] = (
            0.34
            if depth_to_width_ratio <= 2.0
            else 0.49
            if depth_to_width_ratio <= 3.1
            else 0.76
        )

        cold_formed_uk_imperfection_lt: Annotated[
            float,
            symbol(
                id="alpha_LT_cf",
                glyph="α_{LT,CF,UK}",
                description="UK NA.2.17 cold-formed hollow-section LTB imperfection factor (c/d)",
                unit="",
                conditional="table",
            ),
        ] = 0.49 if depth_to_width_ratio <= 2.0 else 0.76

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="Governing LTB imperfection factor (UK NA.2.17 Cl. 6.3.2.3 or Cl. 6.3.2.2 curve d)",
                unit="",
                conditional="table",
            ),
        ] = (
            0.76
            if effective_ltb_method == 2
            else hot_finished_uk_imperfection_lt
            if manufacturing_process == 1
            else cold_formed_uk_imperfection_lt
        )

        effective_torsional_susceptibility: Annotated[
            int,
            symbol(
                id="m_tor_eff",
                glyph='m_{"tor,eff"}',
                description="Active torsional susceptibility (1 = Table B.1 forced when h_t <= b_t; 2 = Table B.2)",
                unit="",
                conditional="table",
            ),
        ] = 1 if section_depth <= section_width else torsional_susceptibility

    buckling_y = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        moment_factor_c1=moment_factor_c1,
    )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=governing_modulus_y,
        yield_strength=material["yield_strength"],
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
                description="Active LTB reduction factor (1.0 under Table B.1 or when h_t <= b_t)",
                unit="",
                conditional="table",
            ),
        ] = (
            1.0
            if effective_torsional_susceptibility == 1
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
            if effective_torsional_susceptibility == 1
            else ltb["buckling_moment_resistance"]
        )

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=3,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=web_area_ratio,
        flange_area_ratio=flange_area_ratio,
    )

    member = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=effective_torsional_susceptibility,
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
                description="Governing utilization across Cl. 6.2.9 cross-section and Cl. 6.3.3 member checks (<= 1.0 required)",
                unit="",
            ),
        ] = max(cs["cross_section_utilization"], member["governing_interaction_ratio"])

    return {
        "section_class": section_class,
        "yield_strength": material["yield_strength"],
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
