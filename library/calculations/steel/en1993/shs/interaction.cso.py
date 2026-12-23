"""Combined axial compression and biaxial bending interaction for square hollow sections (SHS)."""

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

from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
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

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs-interaction",
    title="EN 1993: Square hollow section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B / BS EN 1993-1-5 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
            "member_interaction_ratio",
            "governing_utilization",
        ],
    },
)
@section(
    id="shs-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 600.0,
    applied_moment_y: DesignMomentY = 60.0,
    applied_moment_z: DesignMomentZ = 30.0,
    buckling_length_y: InteractionBucklingLengthY = 4000.0,
    buckling_length_z: InteractionBucklingLengthZ = 4000.0,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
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
    ), "Section side h_t must leave positive flat walls clear of inner and outer corner radii"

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
            "- Closed square hollow sections (I_{y} = I_{z}) are not susceptible to LTB or torsional deformations (Cl. 6.3.2.1(2)), so χ_{LT} = 1.0 and Annex B Table B.1 governs.\n"
            "- Covers Class 1–4 sections under pure-compression plate limits; Class 4 applies EN 1993-1-5 effective A_{eff} and W_{eff} with ΔM_{Ed} = 0 by double symmetry.\n"
            "- Uses basic yield f_{yb} for cold-formed tubes, Table 6.2 curves a0/a or c, and excludes high-shear reduction and torsion."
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
        title="Effective bending modulus, resistances, and buckling curve",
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

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design cross-section axial resistance (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = effective_area * material["yield_strength"] / (annex["gamma_m0"] * 1000.0)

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

        ltb_reduction_factor: Final[Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="LTB reduction factor (1.0 for closed SHS per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ]] = 1.0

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
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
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

    cs = interaction_cross_section(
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
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member = interaction_member_annex_b(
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
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
        "bending_resistance_z": bending_resistance_y,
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
