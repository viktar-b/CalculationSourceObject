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
from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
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
        "standard": "BS EN 1993-1-1 Cl. 6.2.4–6.2.10 & Cl. 6.3.1–6.3.3 Annex B / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "governing_buckling_resistance",
            "active_bending_resistance",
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
            "- Evaluates Class 1–4 ULS SHS beam-column checks (closed square section, LTB not governing, Annex B Table B.1); Class 4 uses EN 1993-1-5 effective A_{eff}, W_{eff} with ΔM_{Ed} = 0.\n"
            "- High shear V_{Ed} > 0.5 V_{pl,Rd} reduces yield strength on both vertical webs to (1 - ρ_{V}) f_{y} across axial, bending, and interaction checks.\n"
            "- Plastic shear requires h_{w,c}/t_{t} <= 72 ε/η_{v}; excludes primary torsion."
        ),
    )
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )
    wall_comp = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )

    with document_section(
        id="classification-and-effective-compression",
        title="Cross-section classification and Class 4 effective properties",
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

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="SHS internal-wall pure-compression class (Table 5.2 sheet 1, 1 to 4)",
                unit="",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * wall_comp["epsilon"]
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * wall_comp["epsilon"]
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * wall_comp["epsilon"]
            else 4
        )

        flat_wall_width: Annotated[
            float,
            symbol(
                id="c_w_flat",
                glyph="c_{w}",
                description="Flat wall width h_t - 3 t_t per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_depth - 3.0 * wall_thickness

        wall_comp_loss_per_face: Annotated[
            float,
            symbol(
                id="A_loss_wc",
                glyph='A_{"loss,wc"}',
                description="Ineffective area per wall under pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            flat_wall_width * wall_thickness * (1.0 - wall_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in compression (A_t for Class 1–3)",
                unit="mm^2",
            ),
        ] = profile["area"] - 4.0 * wall_comp_loss_per_face

        bend_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective width of compression flange in pure bending",
                unit="mm",
            ),
        ] = (
            flat_wall_width * (1.0 - wall_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Ineffective area of compression flange in pure bending",
                unit="mm^2",
            ),
        ] = wall_thickness * bend_flange_lost_width

        bend_flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Lever arm from gross centroid to compression flange mid-plane",
                unit="mm",
            ),
        ] = section_depth / 2.0 - wall_thickness / 2.0

        bend_flange_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral-axis shift after compression flange reduction (Cl. 4.3(4))",
                unit="mm",
            ),
        ] = bend_flange_lost_area * bend_flange_lever_arm / (
            profile["area"] - bend_flange_lost_area
        )

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="ψ_{w}",
                description="Web edge stress ratio after compression flange reduction (Cl. 4.3(4))",
                unit="",
            ),
        ] = -(flat_wall_width / 2.0 - bend_flange_shift) / (
            flat_wall_width / 2.0 + bend_flange_shift
        )

    web_bend = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio,
    )

    with document_section(
        id="classification-and-resistances",
        title="Effective bending modulus, member resistances, and buckling curve",
    ):
        web_comp_zone: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed flat depth of each web in pure bending",
                unit="mm",
            ),
        ] = (
            flat_wall_width
            if web_stress_ratio >= 0.0
            else flat_wall_width / (1.0 - web_stress_ratio)
        )

        web_eff_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective compressed width per web in pure bending",
                unit="mm",
            ),
        ] = (
            web_bend["reduction_factor"] * web_comp_zone
            if section_class == 4
            else web_comp_zone
        )

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective width per web in pure bending",
                unit="mm",
            ),
        ] = web_comp_zone - web_eff_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area per web in pure bending",
                unit="mm^2",
            ),
        ] = wall_thickness * web_lost_width

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Lever arm from gross centroid to lost web strip centroid",
                unit="mm",
            ),
        ] = (
            flat_wall_width / 2.0
            - web_bend["edge_one_fraction"] * web_eff_width
            - web_lost_width / 2.0
        )

        bend_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_b",
                glyph="A_{eff,b}",
                description="Effective section area in pure bending",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_flange_lost_area - 2.0 * web_lost_area

        bend_na_shift: Annotated[
            float,
            symbol(
                id="e_N_b",
                glyph="e_{N,b}",
                description="Neutral-axis shift toward tension flange in pure bending",
                unit="mm",
            ),
        ] = (
            bend_flange_lost_area * bend_flange_lever_arm
            + 2.0 * web_lost_area * web_lever_arm
        ) / bend_eff_area

        flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of lost flange strip about gross axis",
                unit="mm^4",
            ),
        ] = (
            bend_flange_lost_width * wall_thickness**3 / 12.0
            + bend_flange_lost_area * bend_flange_lever_arm**2
        )

        web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Second moment of area of one lost web strip about gross axis",
                unit="mm^4",
            ),
        ] = (
            wall_thickness * web_lost_width**3 / 12.0
            + web_lost_area * web_lever_arm**2
        )

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about y-y and z-z",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - flange_lost_inertia
            - 2.0 * web_lost_inertia
            - bend_eff_area * bend_na_shift**2
        )

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Effective elastic section modulus about y-y and z-z (Class 4)",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 + bend_na_shift)

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing section modulus (W_pl Class 1–2; W_el Class 3; W_eff Class 4)",
                unit="mm^3",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
            if section_class == 3
            else effective_modulus_y
        )

        moment_resistance_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Unreduced member moment resistance with χ_LT = 1.0 (M_Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6)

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
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_t = torsional_buckling(
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        radius_of_gyration_1=profile["radius_of_gyration_y"],
        radius_of_gyration_2=profile["radius_of_gyration_z"],
        shear_centre_offset=0.0,
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    with document_section(
        id="shear-reduced-resistances",
        title="High-shear reduced resistances (Cl. 6.2.8 / 6.2.10)",
    ):
        sheared_web_area: Annotated[
            float,
            symbol(
                id="A_w_sh",
                glyph="A_{w,sh}",
                description="Effective area of both vertical webs subject to (1 - ρ_V) f_y",
                unit="mm^2",
            ),
        ] = 2.0 * clear_web_depth * wall_thickness - 2.0 * wall_comp_loss_per_face

        shear_reduced_area: Annotated[
            float,
            symbol(
                id="A_eff_V",
                glyph='A_{"eff,V"}',
                description="Shear-reduced effective axial area A_eff - ρ_V A_w,sh",
                unit="mm^2",
            ),
        ] = effective_area - shear_cap["high_shear_reduction_factor"] * sheared_web_area

        compression_resistance_v: Annotated[
            float,
            symbol(
                id="N_c_V_Rd",
                glyph='N_{"c,V,Rd"}',
                description="Shear-reduced cross-section axial resistance (Cl. 6.2.4 / 6.2.10)",
                unit="kN",
            ),
        ] = shear_reduced_area * material["yield_strength"] / (annex["gamma_m0"] * 1000.0)

        web_shear_modulus_y: Annotated[
            float,
            symbol(
                id="W_wy_sh",
                glyph="W_{wy,sh}",
                description="Two-web contribution to major-axis modulus reduced under high shear (Cl. 6.2.8)",
                unit="mm^3",
            ),
        ] = (
            clear_web_depth**2 * wall_thickness / 2.0
            if section_class <= 2
            else 2.0
            * (wall_thickness * clear_web_depth**3 / 12.0 - web_lost_inertia)
            / (section_depth / 2.0 + bend_na_shift)
        )

        shear_reduced_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_V",
                glyph="W_{y,V}",
                description="Shear-reduced major-axis section modulus W_y,gov - ρ_V W_wy,sh",
                unit="mm^3",
            ),
        ] = (
            governing_modulus_y
            - shear_cap["high_shear_reduction_factor"] * web_shear_modulus_y
        )

        bending_resistance_y_v: Annotated[
            float,
            symbol(
                id="M_c_y_V_Rd",
                glyph='M_{"c,y,V,Rd"}',
                description="Shear-reduced major-axis cross-section bending resistance (Cl. 6.2.8)",
                unit="kNm",
            ),
        ] = (
            shear_reduced_modulus_y
            * material["yield_strength"]
            / (annex["gamma_m0"] * 1.0e6)
        )

        flange_only_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_fl",
                glyph="W_{z,fl}",
                description="Minor-axis modulus of two horizontal flanges alone at full web shear (ρ_V = 1)",
                unit="mm^3",
            ),
        ] = (
            min(
                governing_modulus_y,
                0.5 * wall_thickness * (section_depth - 2.0 * wall_thickness) ** 2,
            )
            if section_class <= 2
            else min(
                governing_modulus_y,
                wall_thickness * (section_depth - 2.0 * wall_thickness) ** 2 / 3.0,
            )
        )

        shear_reduced_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_V",
                glyph="W_{z,V}",
                description="Shear-reduced minor-axis section modulus (Cl. 6.2.8)",
                unit="mm^3",
            ),
        ] = (
            governing_modulus_y
            - shear_cap["high_shear_reduction_factor"]
            * (governing_modulus_y - flange_only_modulus_z)
        )

        bending_resistance_z_v: Annotated[
            float,
            symbol(
                id="M_c_z_V_Rd",
                glyph='M_{"c,z,V,Rd"}',
                description="Shear-reduced minor-axis cross-section bending resistance (Cl. 6.2.8)",
                unit="kNm",
            ),
        ] = (
            shear_reduced_modulus_z
            * material["yield_strength"]
            / (annex["gamma_m0"] * 1.0e6)
        )

        web_area_ratio_v: Annotated[
            float,
            symbol(
                id="r_aw_V",
                glyph="r_{aw,V}",
                description="Active web area ratio after Cl. 6.2.8 shear reduction",
                unit="",
            ),
        ] = max(
            (shear_reduced_area - 2.0 * section_depth * wall_thickness)
            / shear_reduced_area,
            0.0,
        )

        flange_area_ratio_v: Annotated[
            float,
            symbol(
                id="r_af_V",
                glyph="r_{af,V}",
                description="Active flange area ratio after Cl. 6.2.8 shear reduction",
                unit="",
            ),
        ] = max(
            (
                shear_reduced_area
                - 2.0
                * section_depth
                * wall_thickness
                * (1.0 - shear_cap["high_shear_reduction_factor"])
            )
            / shear_reduced_area,
            0.0,
        )

        buckling_resistance_y_v: Annotated[
            float,
            symbol(
                id="N_b_y_V_Rd",
                glyph='N_{"b,y,V,Rd"}',
                description="Major-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(buckling_y["buckling_resistance"], compression_resistance_v)

        buckling_resistance_z_v: Annotated[
            float,
            symbol(
                id="N_b_z_V_Rd",
                glyph='N_{"b,z,V,Rd"}',
                description="Minor-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(buckling_z["buckling_resistance"], compression_resistance_v)

        buckling_moment_resistance_y_v: Annotated[
            float,
            symbol(
                id="M_b_y_V_Rd",
                glyph='M_{"b,y,V,Rd"}',
                description="Active major-axis member moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(moment_resistance_m1, bending_resistance_y_v)

        moment_resistance_z_m1_v: Annotated[
            float,
            symbol(
                id="M_z_M1_V_Rd",
                glyph='M_{"z,M1,V,Rd"}',
                description="Active minor-axis member moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(moment_resistance_m1, bending_resistance_z_v)

    cs_cap = interaction_cross_section(
        section_class=section_class,
        profile_family=3,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance_v,
        moment_resistance_y=bending_resistance_y_v,
        moment_resistance_z=bending_resistance_z_v,
        web_area_ratio=web_area_ratio_v,
        flange_area_ratio=flange_area_ratio_v,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member_cap = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=buckling_resistance_y_v,
        buckling_resistance_z=buckling_resistance_z_v,
        buckling_moment_resistance_y=buckling_moment_resistance_y_v,
        moment_resistance_z_m1=moment_resistance_z_m1_v,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=1.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
                description="Governing design compression resistance min(N_c,V,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(
            compression_resistance_v,
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,V,Rd, M_b,y,V,Rd)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y_v, buckling_moment_resistance_y_v)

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
                description="Bending utilization M_y,Ed / M_Rd,act with LTB not governing (Cl. 6.2.5 / 6.2.8)",
                unit="",
            ),
        ] = applied_moment_y / active_bending_resistance
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        cross_section_interaction_utilization: Annotated[
            float,
            symbol(
                id="u_cs_int",
                glyph='u_{"cs,int"}',
                description="Cross-section axial and biaxial bending interaction utilization (Cl. 6.2.9 / 6.2.10)",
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

        check(
            id="cross-section-interaction-utilization",
            targets=("cross_section_interaction_utilization",),
            explanation="Cross-section axial-bending interaction utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.9 / 6.2.10)",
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
