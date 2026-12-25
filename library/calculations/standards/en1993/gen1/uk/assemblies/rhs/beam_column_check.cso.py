"""UK NA to BS EN 1993 composed ULS beam-column design check for rectangular hollow sections (RHS)."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    calculation,
    check,
    document_section,
    figure,
    section,
    symbol,
    text,
)

from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.properties import (
    calculate as section_properties,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.torsional_flexural import (
    calculate as torsional_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.standards.en1993.gen1.uk.clauses.ltb_curves import (
    calculate as uk_ltb_curves,
)
from standards.en1993.gen1.cen.assemblies.rhs.inputs import (
    BucklingLengthTorsion,
    BucklingLengthY,
    BucklingLengthZ,
    SectionDepth,
    SectionWidth,
    WallThickness,
)
from standards.en1993.gen1.cen.clauses.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
)
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.resistance.interaction_types import (
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorLT,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    TorsionalSusceptibility,
)
from standards.en1993.gen1.cen.clauses.resistance.types import DesignShearForce
from standards.en1993.gen1.uk.clauses.ndp import UK_ETA_SHEAR, UK_GAMMA_M0, UK_GAMMA_M1


@calculation(
    id="uk-en1993-rhs-beam-column-check",
    title="UK NA to BS EN 1993: Rectangular hollow section ULS beam-column design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4–6.2.9 & Cl. 6.3.1–6.3.3 Annex B / BS EN 1993-1-5 Cl. 5.1 / UK NA.2.15 & NA.2.17",
        "keyOutputs": [
            "section_class",
            "governing_buckling_resistance",
            "active_bending_resistance",
            "governing_utilization",
        ],
    },
)
@section(
    id="uk-rhs-beam-column-check",
    title="Rectangular hollow section ULS beam-column design check (UK NA)",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 1,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    applied_axial_force: DesignAxialForce = 350.0,
    applied_moment_y: DesignMomentY = 45.0,
    applied_moment_z: DesignMomentZ = 12.0,
    applied_shear: DesignShearForce = 120.0,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (EN 10219-1/-2) cover nominal wall thickness t_t <= 40 mm"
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
    assert manufacturing_process != 1 or delivery_condition != 3, (
        "Hot-finished hollow sections (EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    )
    assert delivery_condition != 1 or steel_grade <= 355, (
        "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    )
    assert delivery_condition == 1 or steel_grade != 235, (
        "S235 is only covered as non-alloy steel (S235JRH)"
    )
    assert manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420, (
        "EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"
    )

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
            "- Evaluates Class 1–3 ULS RHS beam-column checks per NA to BS EN 1993-1-1 under N_{Ed}, M_{y,Ed}, M_{z,Ed}, and V_{Ed} (Class 4 rejected by Cl. 6.2.9/6.3.3 guard).\n"
            "- Unreduced bending and Cl. 6.2.9 / Cl. 6.3.3 Annex B interaction require V_{Ed} <= 0.5 V_{pl,Rd}; plastic shear requires h_{w,c}/t_{t} <= 72 ε/η_{v,UK}.\n"
            "- When Table B.2 is active with h_{t} > b_{t}, LTB uses UK NA.2.17 hot-finished (b/c/d) or cold-formed (c/d) curves; when h_{t} <= b_{t}, Table B.1 governs."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(
        id="classification-and-resistances",
        title="Cross-section classification, resistances, and buckling curves",
    ):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web height between flange walls (h_t - 2 t_t)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * wall_thickness

        epsilon_sec: Annotated[
            float,
            symbol(
                id="eps_sec",
                glyph="ε_{sec}",
                description="Steel grade factor sqrt(235 / f_y)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        governing_slenderness: Annotated[
            float,
            symbol(
                id="c_t_max",
                glyph="(c/t)_{max}",
                description="Maximum internal wall slenderness max(c_w/t_t, c_f/t_t)",
                unit="",
            ),
        ] = max(profile["web_slenderness_ratio"], profile["flange_slenderness_ratio"])

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="RHS pure-compression cross-section class (Table 5.2 sheet 1; Class 4 rejected by guard)",
                unit="",
            ),
        ] = (
            1
            if governing_slenderness <= 33.0 * epsilon_sec
            else 2
            if governing_slenderness <= 38.0 * epsilon_sec
            else 3
            if governing_slenderness <= 42.0 * epsilon_sec
            else 4
        )

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing major-axis section modulus (W_pl,y Class 1–2; W_el,y Class 3)",
                unit="mm^3",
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
        ] = profile["area"] * material["yield_strength"] / (UK_GAMMA_M0 * 1000.0)

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design major-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (UK_GAMMA_M0 * 1.0e6)

        bending_resistance_z: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis cross-section bending resistance (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_z * material["yield_strength"] / (UK_GAMMA_M0 * 1.0e6)

        moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Major-axis member moment resistance without LTB reduction (M_y,Rk / γ_{M1,UK})",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (UK_GAMMA_M1 * 1.0e6)

        moment_resistance_z_m1: Annotated[
            float,
            symbol(
                id="M_z_M1_Rd",
                glyph='M_{"z,M1,Rd"}',
                description="Minor-axis member moment resistance (M_z,Rk / γ_{M1,UK})",
                unit="kNm",
            ),
        ] = governing_modulus_z * material["yield_strength"] / (UK_GAMMA_M1 * 1.0e6)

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

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_fb",
                glyph="α_{fb}",
                description="Flexural buckling imperfection factor (Table 6.2: a0/a hot-finished, c cold-formed)",
                unit="",
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
        )

        effective_torsional_susceptibility: Annotated[
            int,
            symbol(
                id="m_tor_eff",
                glyph='m_{"tor,eff"}',
                description="Active torsional susceptibility (1 = Table B.1 forced when h_t <= b_t; 2 = Table B.2)",
                unit="",
            ),
        ] = 1 if section_depth <= section_width else torsional_susceptibility

    shear_cap = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        eta=UK_ETA_SHEAR,
        gamma_m0=UK_GAMMA_M0,
    )

    buckling_y = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor,
        gamma_m1=UK_GAMMA_M1,
    )

    buckling_z = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor,
        gamma_m1=UK_GAMMA_M1,
    )

    buckling_t = torsional_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        radius_of_gyration_1=profile["radius_of_gyration_y"],
        radius_of_gyration_2=profile["radius_of_gyration_z"],
        shear_centre_offset=0.0,
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        imperfection_factor=imperfection_factor,
        gamma_m1=UK_GAMMA_M1,
    )

    critical_cap = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    uk_ltb = uk_ltb_curves(
        uk_ltb_profile=uk_ltb_profile,
        depth_to_width_ratio=depth_to_width_ratio,
        ltb_method=ltb_method,
    )

    ltb_cap = lateral_torsional_buckling(
        elastic_critical_moment=critical_cap["elastic_critical_moment"],
        section_modulus_y=governing_modulus_y,
        yield_strength=material["yield_strength"],
        imperfection_factor_lt=uk_ltb["imperfection_factor_lt"],
        ltb_method=uk_ltb["active_ltb_method"],
        lambda_lt_0=uk_ltb["lambda_lt_0"],
        beta_lt=uk_ltb["beta_lt"],
        gamma_m1=UK_GAMMA_M1,
        moment_modification_kc=moment_modification_kc,
    )

    with document_section(
        id="governing-member-resistances",
        title="Governing axial and major-axis bending resistances",
    ):
        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design compression resistance min(N_c,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(
            compression_resistance,
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance for Cl. 6.3.3",
                unit="kNm",
            ),
        ] = (
            moment_resistance_y_m1
            if effective_torsional_susceptibility == 1
            else ltb_cap["buckling_moment_resistance"]
        )

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,Rd, M_b,y,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y, buckling_moment_resistance_y)

    cs_cap = interaction_cross_section(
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

    member_cap = interaction_member_annex_b(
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
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        compression_utilization: Annotated[
            float,
            symbol(
                id="u_N",
                glyph="u_{N}",
                description="Member axial compression buckling utilization N_Ed / N_b,Rd (Cl. 6.3.1)",
                unit="",
            ),
        ] = applied_axial_force / governing_buckling_resistance
        check(
            id="compression-utilization",
            targets=("compression_utilization",),
            explanation="Member axial compression utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.3.1)",
            predicate=compression_utilization <= 1.0,
        )

        shear_utilization: Annotated[
            float,
            symbol(
                id="u_V_chk",
                glyph="u_{V,chk}",
                description="Design plastic shear utilization ratio V_Ed / V_pl,Rd (Cl. 6.2.6)",
                unit="",
            ),
        ] = applied_shear / shear_cap["plastic_shear_resistance"]
        applicable(
            id="shear-buckling-exemption",
            targets=("shear_utilization",),
            explanation=(
                "Unstiffened web slenderness h_w / t_t does not exceed 72 ε / η "
                "(BS EN 1993-1-1 Cl. 6.2.6(6) / NA to BS EN 1993-1-5 Cl. NA.2.4)"
            ),
            predicate=(
                shear_cap["web_slenderness_ratio"]
                <= shear_cap["shear_buckling_slenderness_limit"]
            ),
        )
        check(
            id="shear-utilization",
            targets=("shear_utilization",),
            explanation="Plastic shear utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.2.6)",
            predicate=shear_utilization <= 1.0,
        )

        bending_utilization: Annotated[
            float,
            symbol(
                id="u_My",
                glyph="u_{My}",
                description="Major-axis bending utilization M_y,Ed / M_Rd,act (Cl. 6.2.5 / 6.3.2 / UK NA.2.17)",
                unit="",
            ),
        ] = applied_moment_y / active_bending_resistance
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Major-axis bending utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.2.5 / 6.3.2)",
            predicate=bending_utilization <= 1.0,
        )

        cross_section_interaction_utilization: Annotated[
            float,
            symbol(
                id="u_cs_int",
                glyph='u_{"cs,int"}',
                description="Cross-section axial and biaxial bending interaction utilization (Cl. 6.2.9)",
                unit="",
            ),
        ] = cs_cap["cross_section_utilization"]

        member_interaction_utilization_6_61: Annotated[
            float,
            symbol(
                id="u_661_chk",
                glyph='u_{"6.61,chk"}',
                description="Member buckling interaction utilization Eq. (6.61) (Cl. 6.3.3 Annex B)",
                unit="",
            ),
        ] = member_cap["interaction_ratio_6_61"]

        member_interaction_utilization_6_62: Annotated[
            float,
            symbol(
                id="u_662_chk",
                glyph='u_{"6.62,chk"}',
                description="Member buckling interaction utilization Eq. (6.62) (Cl. 6.3.3 Annex B)",
                unit="",
            ),
        ] = member_cap["interaction_ratio_6_62"]

        applicable(
            id="low-shear-interaction",
            targets=(
                "bending_utilization",
                "cross_section_interaction_utilization",
                "member_interaction_utilization_6_61",
                "member_interaction_utilization_6_62",
            ),
            explanation=(
                "Applied shear V_Ed does not exceed 0.5 V_pl,Rd (BS EN 1993-1-1 Cl. 6.2.8); "
                "unreduced bending, Cl. 6.2.9, and Cl. 6.3.3 Annex B interaction checks apply"
            ),
            predicate=applied_shear <= 0.5 * shear_cap["plastic_shear_resistance"],
        )
        check(
            id="cross-section-interaction-utilization",
            targets=("cross_section_interaction_utilization",),
            explanation="Cross-section axial-bending interaction utilization does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.2.9)",
            predicate=cross_section_interaction_utilization <= 1.0,
        )
        check(
            id="member-interaction-6-61",
            targets=("member_interaction_utilization_6_61",),
            explanation="Member buckling interaction Eq. (6.61) does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.3.3)",
            predicate=member_interaction_utilization_6_61 <= 1.0,
        )
        check(
            id="member-interaction-6-62",
            targets=("member_interaction_utilization_6_62",),
            explanation="Member buckling interaction Eq. (6.62) does not exceed 1.0 (BS EN 1993-1-1 Cl. 6.3.3)",
            predicate=member_interaction_utilization_6_62 <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam-column utilization across compression, shear, bending, and combined interaction",
                unit="",
            ),
        ] = max(
            compression_utilization,
            shear_utilization,
            bending_utilization,
            cross_section_interaction_utilization,
            member_interaction_utilization_6_61,
            member_interaction_utilization_6_62,
        )
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam-column utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": section_class,
        "governing_buckling_resistance": governing_buckling_resistance,
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "active_bending_resistance": active_bending_resistance,
        "compression_utilization": compression_utilization,
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "cross_section_interaction_utilization": cross_section_interaction_utilization,
        "member_interaction_utilization_6_61": member_interaction_utilization_6_61,
        "member_interaction_utilization_6_62": member_interaction_utilization_6_62,
        "governing_utilization": governing_utilization,
    }
