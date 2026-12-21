"""Composed ULS beam-column design check assembly for square hollow sections (SHS)."""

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

from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_buckling,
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
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.shs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from shared.en1993.resistance.interaction_types import (
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    InteractionBucklingLengthY,
    InteractionBucklingLengthZ,
)
from shared.en1993.resistance.types import DesignShearForce, ShearBucklingEta

from .inputs import BucklingLengthTorsion, SectionDepth, WallThickness


@calculation(
    id="en1993-shs-beam-column-check",
    title="EN 1993: Square hollow section ULS beam-column design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4–6.2.9 & Cl. 6.3.1–6.3.3 Annex B / BS EN 1993-1-5 Cl. 5.1",
        "keyOutputs": [
            "section_class",
            "compression_utilization",
            "shear_utilization",
            "bending_utilization",
            "cross_section_interaction_utilization",
            "member_interaction_utilization_6_61",
            "member_interaction_utilization_6_62",
            "governing_utilization",
        ],
    },
)
@section(
    id="shs-beam-column-check",
    title="Square hollow section ULS beam-column design check",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    buckling_length_y: InteractionBucklingLengthY = 4000.0,
    buckling_length_z: InteractionBucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    eta: ShearBucklingEta = 1.0,
    applied_axial_force: DesignAxialForce = 500.0,
    applied_moment_y: DesignMomentY = 50.0,
    applied_moment_z: DesignMomentZ = 25.0,
    applied_shear: DesignShearForce = 150.0,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-1/-2) cover nominal wall thickness t_t <= 40 mm"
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
    ), "Section side h_t must leave positive flat walls clear of inner and outer corner radii"
    assert manufacturing_process != 1 or delivery_condition != 3, (
        "Hot-finished hollow sections (BS EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    )
    assert delivery_condition != 1 or steel_grade <= 355, (
        "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    )
    assert delivery_condition == 1 or steel_grade != 235, (
        "S235 is only covered as non-alloy steel (S235JRH)"
    )
    assert manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420, (
        "BS EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Square hollow section (SHS) with side h_t, wall thickness t_t, "
            "corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Evaluates Class 1–3 ULS SHS beam-column checks under non-negative N_{Ed}, M_{y,Ed}, M_{z,Ed}, and V_{Ed}; Class 4 sections are rejected by the Cl. 6.2.9 / 6.3.3 scope guard.\n"
            "- Closed square sections are not susceptible to LTB (M_{b,Rd} = M_{c,Rd}, Cl. 6.3.2.1(2)), so Annex B Table B.1 governs.\n"
            "- Unreduced bending and Cl. 6.2.9 / Cl. 6.3.3 Annex B interaction apply only when V_{Ed} <= 0.5 V_{pl,Rd} (Cl. 6.2.8); plastic shear requires h_{w,c}/t_{t} <= 72 ε/η_{v}."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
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
        title="Cross-section classification, resistances, and buckling curve",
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

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="SHS internal-wall pure-compression class (Table 5.2 sheet 1; Class 4 rejected by guard)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * epsilon_sec
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * epsilon_sec
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * epsilon_sec
            else 4
        )

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing section modulus (W_pl Class 1–2; W_el Class 3)",
                unit="mm^3",
                conditional="table",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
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
                description="Design cross-section bending resistance about y-y and z-z (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m0"] * 1.0e6)

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Member moment resistance with χ_LT = 1.0 (M_Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6)

        wall_area_ratio: Annotated[
            float,
            symbol(
                id="r_aw",
                glyph="r_{aw}",
                description="Symmetric wall area ratio (A_t - 2 h_t t_t) / A_t (Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = max(
            (profile["area"] - 2.0 * section_depth * wall_thickness) / profile["area"],
            0.0,
        )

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

    shear_cap = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=annex["gamma_m0"],
    )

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
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    cs_cap = interaction_cross_section(
        section_class=section_class,
        profile_family=3,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_y,
        web_area_ratio=wall_area_ratio,
        flange_area_ratio=wall_area_ratio,
    )

    member_cap = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=buckling_y["buckling_resistance"],
        buckling_resistance_z=buckling_z["buckling_resistance"],
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=buckling_moment_resistance_y,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=1.0,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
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

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,Rd, M_b,y,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y, buckling_moment_resistance_y)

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
            explanation="Member axial compression utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.1)",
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
                "(EN 1993-1-1 Cl. 6.2.6(6) / EN 1993-1-5 Cl. 5.1(2))"
            ),
            predicate=(
                shear_cap["web_slenderness_ratio"]
                <= shear_cap["shear_buckling_slenderness_limit"]
            ),
        )
        check(
            id="shear-utilization",
            targets=("shear_utilization",),
            explanation="Plastic shear utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.6)",
            predicate=shear_utilization <= 1.0,
        )

        bending_utilization: Annotated[
            float,
            symbol(
                id="u_My",
                glyph="u_{My}",
                description="Bending utilization M_y,Ed / M_Rd,act with LTB not governing (Cl. 6.2.5 / 6.3.2.1(2))",
                unit="",
            ),
        ] = applied_moment_y / active_bending_resistance
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5)",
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
                "Applied shear V_Ed does not exceed 0.5 V_pl,Rd (EN 1993-1-1 Cl. 6.2.8); "
                "unreduced bending, Cl. 6.2.9, and Cl. 6.3.3 Annex B interaction checks apply"
            ),
            predicate=applied_shear <= 0.5 * shear_cap["plastic_shear_resistance"],
        )
        check(
            id="cross-section-interaction-utilization",
            targets=("cross_section_interaction_utilization",),
            explanation="Cross-section axial-bending interaction utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.9)",
            predicate=cross_section_interaction_utilization <= 1.0,
        )
        check(
            id="member-interaction-6-61",
            targets=("member_interaction_utilization_6_61",),
            explanation="Member buckling interaction Eq. (6.61) does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.3)",
            predicate=member_interaction_utilization_6_61 <= 1.0,
        )
        check(
            id="member-interaction-6-62",
            targets=("member_interaction_utilization_6_62",),
            explanation="Member buckling interaction Eq. (6.62) does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.3)",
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
