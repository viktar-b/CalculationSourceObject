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
        "standard": "BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B / BS EN 1993-1-5 / UK NA.2.17",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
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
            "- Closed RHS defaults to Annex B Table B.1 (χ_{LT} = 1.0); Table B.2 activates LTB (I_{w} = 0) when h_{t} > b_{t}, and h_{t} <= b_{t} always uses Table B.1 (matching SHS at h_{t} = b_{t}).\n"
            "- Covers Class 1–4 under pure-compression limits; Class 4 applies EN 1993-1-5 effective A_{eff}, W_{eff,y}, W_{eff,z} with ΔM_{Ed} = 0 by double symmetry.\n"
            "- Uses f_{yb} for cold-formed tubes, Table 6.2 curves a0/a or c, and excludes high-shear reduction."
        ),
    )
    annex = national_annex_factors(national_annex=national_annex)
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
    web_comp = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )
    flange_comp = internal_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )

    with document_section(
        id="classification-and-effective-compression",
        title="Cross-section classification and Class 4 effective properties",
    ):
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
                description="Governing pure-compression cross-section class (Table 5.2 sheet 1, 1 to 4)",
                unit="",
            ),
        ] = (
            1
            if governing_slenderness_ratio <= 33.0 * web_comp["epsilon"]
            else 2
            if governing_slenderness_ratio <= 38.0 * web_comp["epsilon"]
            else 3
            if governing_slenderness_ratio <= 42.0 * web_comp["epsilon"]
            else 4
        )

        web_flat_width: Annotated[
            float,
            symbol(
                id="c_w_flat",
                glyph="c_{w}",
                description="Flat web width h_t - 3 t_t per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_depth - 3.0 * wall_thickness

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f_flat",
                glyph="c_{f}",
                description="Flat flange width b_t - 3 t_t per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_width - 3.0 * wall_thickness

        web_comp_loss_per_face: Annotated[
            float,
            symbol(
                id="A_loss_wc",
                glyph='A_{"loss,wc"}',
                description="Ineffective area per web under pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            web_flat_width * wall_thickness * (1.0 - web_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_comp_loss_per_face: Annotated[
            float,
            symbol(
                id="A_loss_fc",
                glyph='A_{"loss,fc"}',
                description="Ineffective area per flange under pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            flange_flat_width * wall_thickness * (1.0 - flange_comp["reduction_factor"])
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
        ] = (
            profile["area"]
            - 2.0 * web_comp_loss_per_face
            - 2.0 * flange_comp_loss_per_face
        )

        bend_y_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fy",
                glyph='b_{"lost,fy"}',
                description="Ineffective width of compression flange in y-y bending",
                unit="mm",
            ),
        ] = (
            flange_flat_width * (1.0 - flange_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_y_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fy",
                glyph='A_{"lost,fy"}',
                description="Ineffective area of compression flange in y-y bending",
                unit="mm^2",
            ),
        ] = wall_thickness * bend_y_flange_lost_width

        bend_y_flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_fy",
                glyph="d_{f,y}",
                description="Lever arm from gross y-y axis to compression flange mid-plane",
                unit="mm",
            ),
        ] = section_depth / 2.0 - wall_thickness / 2.0

        bend_y_flange_shift: Annotated[
            float,
            symbol(
                id="e_N_fy",
                glyph='e_{"N,fy"}',
                description="Intermediate neutral-axis shift in y-y bending after flange reduction (Cl. 4.3(4))",
                unit="mm",
            ),
        ] = bend_y_flange_lost_area * bend_y_flange_lever_arm / (
            profile["area"] - bend_y_flange_lost_area
        )

        web_stress_ratio_y: Annotated[
            float,
            symbol(
                id="psi_wy",
                glyph="ψ_{w,y}",
                description="Web edge stress ratio in y-y bending after flange reduction",
                unit="",
            ),
        ] = -(web_flat_width / 2.0 - bend_y_flange_shift) / (
            web_flat_width / 2.0 + bend_y_flange_shift
        )

        bend_z_web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_wz",
                glyph='b_{"lost,wz"}',
                description="Ineffective width of compressed vertical wall in z-z bending",
                unit="mm",
            ),
        ] = (
            web_flat_width * (1.0 - web_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_z_web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_wz",
                glyph='A_{"lost,wz"}',
                description="Ineffective area of compressed vertical wall in z-z bending",
                unit="mm^2",
            ),
        ] = wall_thickness * bend_z_web_lost_width

        bend_z_web_lever_arm: Annotated[
            float,
            symbol(
                id="d_wz",
                glyph="d_{w,z}",
                description="Lever arm from gross z-z axis to compressed vertical wall mid-plane",
                unit="mm",
            ),
        ] = section_width / 2.0 - wall_thickness / 2.0

        bend_z_web_shift: Annotated[
            float,
            symbol(
                id="e_N_wz",
                glyph='e_{"N,wz"}',
                description="Intermediate neutral-axis shift in z-z bending after vertical wall reduction (Cl. 4.3(4))",
                unit="mm",
            ),
        ] = bend_z_web_lost_area * bend_z_web_lever_arm / (
            profile["area"] - bend_z_web_lost_area
        )

        flange_stress_ratio_z: Annotated[
            float,
            symbol(
                id="psi_fz",
                glyph="ψ_{f,z}",
                description="Horizontal flange edge stress ratio in z-z bending after vertical wall reduction",
                unit="",
            ),
        ] = -(flange_flat_width / 2.0 - bend_z_web_shift) / (
            flange_flat_width / 2.0 + bend_z_web_shift
        )

    web_bend_y = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio_y,
    )
    flange_bend_z = internal_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=flange_stress_ratio_z,
    )

    with document_section(
        id="classification-and-resistances",
        title="Effective bending moduli, resistances, and area ratios",
    ):
        bend_y_web_comp_zone: Annotated[
            float,
            symbol(
                id="b_c_wy",
                glyph='b_{"c,wy"}',
                description="Compressed flat depth of each web in y-y bending",
                unit="mm",
            ),
        ] = (
            web_flat_width
            if web_stress_ratio_y >= 0.0
            else web_flat_width / (1.0 - web_stress_ratio_y)
        )

        bend_y_web_eff_width: Annotated[
            float,
            symbol(
                id="b_eff_wy",
                glyph='b_{"eff,wy"}',
                description="Effective compressed width per web in y-y bending",
                unit="mm",
            ),
        ] = (
            web_bend_y["reduction_factor"] * bend_y_web_comp_zone
            if section_class == 4
            else bend_y_web_comp_zone
        )

        bend_y_web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_wy",
                glyph='b_{"lost,wy"}',
                description="Ineffective width per web in y-y bending",
                unit="mm",
            ),
        ] = bend_y_web_comp_zone - bend_y_web_eff_width

        bend_y_web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_wy",
                glyph='A_{"lost,wy"}',
                description="Ineffective area per web in y-y bending",
                unit="mm^2",
            ),
        ] = wall_thickness * bend_y_web_lost_width

        bend_y_web_lever_arm: Annotated[
            float,
            symbol(
                id="d_wy",
                glyph="d_{w,y}",
                description="Lever arm from gross y-y axis to lost web strip centroid",
                unit="mm",
            ),
        ] = (
            web_flat_width / 2.0
            - web_bend_y["edge_one_fraction"] * bend_y_web_eff_width
            - bend_y_web_lost_width / 2.0
        )

        bend_y_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_by",
                glyph='A_{"eff,by"}',
                description="Effective section area in pure y-y bending",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_y_flange_lost_area - 2.0 * bend_y_web_lost_area

        bend_y_na_shift: Annotated[
            float,
            symbol(
                id="e_N_by",
                glyph='e_{"N,by"}',
                description="Neutral-axis shift toward tension flange in pure y-y bending",
                unit="mm",
            ),
        ] = (
            bend_y_flange_lost_area * bend_y_flange_lever_arm
            + 2.0 * bend_y_web_lost_area * bend_y_web_lever_arm
        ) / bend_y_eff_area

        bend_y_flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fy",
                glyph='I_{"lost,fy"}',
                description="Second moment of area of lost flange strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            bend_y_flange_lost_width * wall_thickness**3 / 12.0
            + bend_y_flange_lost_area * bend_y_flange_lever_arm**2
        )

        bend_y_web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_wy",
                glyph='I_{"lost,wy"}',
                description="Second moment of area of one lost web strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            wall_thickness * bend_y_web_lost_width**3 / 12.0
            + bend_y_web_lost_area * bend_y_web_lever_arm**2
        )

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about major axis (y-y)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - bend_y_flange_lost_inertia
            - 2.0 * bend_y_web_lost_inertia
            - bend_y_eff_area * bend_y_na_shift**2
        )

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Effective major-axis elastic modulus (Class 4)",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 + bend_y_na_shift)

        bend_z_flange_comp_zone: Annotated[
            float,
            symbol(
                id="b_c_fz",
                glyph='b_{"c,fz"}',
                description="Compressed flat width of each horizontal wall in z-z bending",
                unit="mm",
            ),
        ] = (
            flange_flat_width
            if flange_stress_ratio_z >= 0.0
            else flange_flat_width / (1.0 - flange_stress_ratio_z)
        )

        bend_z_flange_eff_width: Annotated[
            float,
            symbol(
                id="b_eff_fz",
                glyph='b_{"eff,fz"}',
                description="Effective compressed width per horizontal wall in z-z bending",
                unit="mm",
            ),
        ] = (
            flange_bend_z["reduction_factor"] * bend_z_flange_comp_zone
            if section_class == 4
            else bend_z_flange_comp_zone
        )

        bend_z_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fz",
                glyph='b_{"lost,fz"}',
                description="Ineffective width per horizontal wall in z-z bending",
                unit="mm",
            ),
        ] = bend_z_flange_comp_zone - bend_z_flange_eff_width

        bend_z_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fz",
                glyph='A_{"lost,fz"}',
                description="Ineffective area per horizontal wall in z-z bending",
                unit="mm^2",
            ),
        ] = wall_thickness * bend_z_flange_lost_width

        bend_z_flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_fz",
                glyph="d_{f,z}",
                description="Lever arm from gross z-z axis to lost horizontal wall strip centroid",
                unit="mm",
            ),
        ] = (
            flange_flat_width / 2.0
            - flange_bend_z["edge_one_fraction"] * bend_z_flange_eff_width
            - bend_z_flange_lost_width / 2.0
        )

        bend_z_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_bz",
                glyph='A_{"eff,bz"}',
                description="Effective section area in pure z-z bending",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_z_web_lost_area - 2.0 * bend_z_flange_lost_area

        bend_z_na_shift: Annotated[
            float,
            symbol(
                id="e_N_bz",
                glyph='e_{"N,bz"}',
                description="Neutral-axis shift toward tension wall in pure z-z bending",
                unit="mm",
            ),
        ] = (
            bend_z_web_lost_area * bend_z_web_lever_arm
            + 2.0 * bend_z_flange_lost_area * bend_z_flange_lever_arm
        ) / bend_z_eff_area

        bend_z_web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_wz",
                glyph='I_{"lost,wz"}',
                description="Second moment of area of lost vertical wall strip about gross z-z",
                unit="mm^4",
            ),
        ] = (
            bend_z_web_lost_width * wall_thickness**3 / 12.0
            + bend_z_web_lost_area * bend_z_web_lever_arm**2
        )

        bend_z_flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fz",
                glyph='I_{"lost,fz"}',
                description="Second moment of area of one lost horizontal wall strip about gross z-z",
                unit="mm^4",
            ),
        ] = (
            wall_thickness * bend_z_flange_lost_width**3 / 12.0
            + bend_z_flange_lost_area * bend_z_flange_lever_arm**2
        )

        effective_second_moment_z: Annotated[
            float,
            symbol(
                id="I_eff_z",
                glyph="I_{eff,z}",
                description="Effective second moment of area about minor axis (z-z)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_z"]
            - bend_z_web_lost_inertia
            - 2.0 * bend_z_flange_lost_inertia
            - bend_z_eff_area * bend_z_na_shift**2
        )

        effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Effective minor-axis elastic modulus (Class 4)",
                unit="mm^3",
            ),
        ] = effective_second_moment_z / (section_width / 2.0 + bend_z_na_shift)

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing major-axis section modulus (W_pl,y Class 1–2; W_el,y Class 3; W_eff,y Class 4)",
                unit="mm^3",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
            if section_class == 3
            else effective_modulus_y
        )

        governing_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_gov",
                glyph="W_{z,gov}",
                description="Governing minor-axis section modulus (W_pl,z Class 1–2; W_el,z Class 3; W_eff,z Class 4)",
                unit="mm^3",
            ),
        ] = (
            profile["plastic_modulus_z"]
            if section_class <= 2
            else profile["elastic_modulus_z"]
            if section_class == 3
            else effective_modulus_z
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
            ),
        ] = 1 if (ltb_method == 1 and national_annex == 1) else 2

        hot_finished_uk_imperfection_lt: Annotated[
            float,
            symbol(
                id="alpha_LT_hf",
                glyph="α_{LT,HF,UK}",
                description="UK NA.2.17 hot-finished hollow-section LTB imperfection factor (b/c/d)",
                unit="",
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
            ),
        ] = 0.49 if depth_to_width_ratio <= 2.0 else 0.76

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="Governing LTB imperfection factor (UK NA.2.17 Cl. 6.3.2.3 or Cl. 6.3.2.2 curve d)",
                unit="",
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
            ),
        ] = 1 if section_depth <= section_width else torsional_susceptibility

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

    critical_moment = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_lt=buckling_length_lt,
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
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
