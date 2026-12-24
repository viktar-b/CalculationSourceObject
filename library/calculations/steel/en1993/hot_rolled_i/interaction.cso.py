"""Combined axial compression and biaxial bending interaction for hot-rolled I-sections."""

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
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.shared.en1993.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.steel.en1993.hot_rolled_i.properties import (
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
    id="en1993-hot-formed-i-interaction",
    title="EN 1993: Hot-rolled I-section axial and biaxial bending interaction",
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
    id="hot-rolled-i-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 250.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 16.0,
    root_radius: RootRadius = 15.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 800.0,
    applied_moment_y: DesignMomentY = 120.0,
    applied_moment_z: DesignMomentZ = 30.0,
    buckling_length_y: BucklingLengthY = 5000.0,
    buckling_length_z: BucklingLengthZ = 5000.0,
    buckling_length_lt: LtbBucklingLength = 5000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert section_depth <= 1.2 * section_width or flange_thickness <= 100.0, (
        "BS EN 1993-1-1:2005 Table 6.2 does not cover rolled I-sections with h/b > 1.2 and t_f > 100 mm (2005 edition coverage boundary)"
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
            "Hot-rolled I-section with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor)."
        ),
        alt=(
            "Schematic hot-rolled I-section with depth h_t, width b_t, web "
            "thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Covers Class 1–4 hot-rolled I/H sections under uniform-compression classification (Table 5.2); Class 4 uses EN 1993-1-5 effective A_{eff}, W_{eff,y}, W_{eff,z} with ΔM_{Ed} = 0 by double symmetry.\n"
            "- Applies Annex B Method 2 (Table B.2 unrestrained; Table B.1 with χ_{LT} = 1.0 laterally restrained); Annex A and Cl. 6.2.8 high-shear reduction are excluded.\n"
            "- Uses governing f_{y,gov} = min(f_{y,w}, f_{y,fl}) and non-negative N_{Ed}, M_{y,Ed}, M_{z,Ed}."
        ),
    )
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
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
    web_comp = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=1.0,
    )
    flange_comp = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(
        id="classification-and-effective-compression",
        title="Cross-section classification and Class 4 effective properties",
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

        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Internal web class under pure compression (Table 5.2 sheet 1)",
                unit="",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * web_comp["epsilon"]
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * web_comp["epsilon"]
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * web_comp["epsilon"]
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_f",
                glyph="C_{f}",
                description="Outstand flange class under pure compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = (
            1
            if profile["flange_slenderness_ratio"] <= 9.0 * flange_comp["epsilon"]
            else 2
            if profile["flange_slenderness_ratio"] <= 10.0 * flange_comp["epsilon"]
            else 3
            if profile["flange_slenderness_ratio"] <= 14.0 * flange_comp["epsilon"]
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="Governing pure-compression cross-section class (1 to 4)",
                unit="",
            ),
        ] = max(web_class, flange_class)

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f_flat",
                glyph="c_{f}",
                description="Flat flange outstand width beyond root fillet",
                unit="mm",
            ),
        ] = 0.5 * (section_width - web_thickness - 2.0 * root_radius)

        web_comp_loss_area: Annotated[
            float,
            symbol(
                id="A_loss_wc",
                glyph='A_{"loss,wc"}',
                description="Ineffective flat web area under pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            profile["depth_between_fillets"]
            * web_thickness
            * (1.0 - web_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_comp_loss_area: Annotated[
            float,
            symbol(
                id="A_loss_fc",
                glyph='A_{"loss,fc"}',
                description="Ineffective flange outstand area under pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            4.0
            * flange_outstand_width
            * flange_thickness
            * (1.0 - flange_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in compression (A_sec for Class 1–3)",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_comp_loss_area - web_comp_loss_area

        bend_y_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fy",
                glyph='b_{"lost,fy"}',
                description="Ineffective tip width of one compression flange outstand in y-y bending",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_y_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fy",
                glyph='A_{"lost,fy"}',
                description="Ineffective area of the single compression flange in y-y bending",
                unit="mm^2",
            ),
        ] = 2.0 * bend_y_flange_lost_width * flange_thickness

        bend_y_flange_shift: Annotated[
            float,
            symbol(
                id="e_N_fy",
                glyph='e_{"N,fy"}',
                description="Intermediate neutral-axis shift from compression flange loss (EN 1993-1-5 Cl. 4.3(4))",
                unit="mm",
            ),
        ] = (
            bend_y_flange_lost_area
            * profile["flange_centroid_half_spacing"]
            / (profile["area"] - bend_y_flange_lost_area)
        )

        web_stress_ratio_y: Annotated[
            float,
            symbol(
                id="psi_wy",
                glyph="ψ_{w,y}",
                description="Web edge stress ratio in y-y bending after flange reduction",
                unit="",
            ),
        ] = (bend_y_flange_shift - profile["depth_between_fillets"] / 2.0) / (
            profile["depth_between_fillets"] / 2.0 + bend_y_flange_shift
        )

        flange_stress_ratio_z: Annotated[
            float,
            symbol(
                id="psi_fz",
                glyph="ψ_{f,z}",
                description="Compressed flange outstand stress ratio in pure z-z bending",
                unit="",
            ),
        ] = (section_width / 2.0 - flange_outstand_width) / (section_width / 2.0)

    web_bend_y = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=web_stress_ratio_y,
    )
    flange_bend_z = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=flange_stress_ratio_z,
        stress_mode=1,
    )

    with document_section(
        id="effective-moduli-and-resistances",
        title="Effective bending moduli and cross-section resistances",
    ):
        bend_y_web_comp_depth: Annotated[
            float,
            symbol(
                id="b_c_wy",
                glyph='b_{"c,wy"}',
                description="Compressed flat web depth in y-y bending",
                unit="mm",
            ),
        ] = min(
            profile["depth_between_fillets"],
            profile["depth_between_fillets"] / 2.0 + bend_y_flange_shift,
        )

        bend_y_web_eff_width: Annotated[
            float,
            symbol(
                id="b_eff_wy",
                glyph='b_{"eff,wy"}',
                description="Effective compressed web depth in y-y bending",
                unit="mm",
            ),
        ] = (
            web_bend_y["reduction_factor"] * bend_y_web_comp_depth
            if section_class == 4
            else bend_y_web_comp_depth
        )

        bend_y_web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_wy",
                glyph='b_{"lost,wy"}',
                description="Ineffective web strip width in y-y bending",
                unit="mm",
            ),
        ] = bend_y_web_comp_depth - bend_y_web_eff_width

        bend_y_web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_wy",
                glyph='A_{"lost,wy"}',
                description="Ineffective web strip area in y-y bending",
                unit="mm^2",
            ),
        ] = bend_y_web_lost_width * web_thickness

        bend_y_web_lever_arm: Annotated[
            float,
            symbol(
                id="d_wy",
                glyph="d_{w,y}",
                description="Lever arm from gross y-y axis to lost web strip centroid",
                unit="mm",
            ),
        ] = (
            profile["depth_between_fillets"] / 2.0
            - web_bend_y["edge_one_fraction"] * bend_y_web_eff_width
            - bend_y_web_lost_width / 2.0
        )

        bend_y_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_by",
                glyph='A_{"eff,by"}',
                description="Effective cross-section area in pure y-y bending",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_y_flange_lost_area - bend_y_web_lost_area

        bend_y_na_shift: Annotated[
            float,
            symbol(
                id="e_N_by",
                glyph='e_{"N,by"}',
                description="Neutral-axis shift toward tension flange in pure y-y bending",
                unit="mm",
            ),
        ] = (
            bend_y_flange_lost_area * profile["flange_centroid_half_spacing"]
            + bend_y_web_lost_area * bend_y_web_lever_arm
        ) / bend_y_eff_area

        bend_y_flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fy",
                glyph='I_{"lost,fy"}',
                description="Second moment of area of lost flange strips about gross y-y",
                unit="mm^4",
            ),
        ] = (
            2.0 * bend_y_flange_lost_width * flange_thickness**3 / 12.0
            + bend_y_flange_lost_area * profile["flange_centroid_half_spacing"] ** 2
        )

        bend_y_web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_wy",
                glyph='I_{"lost,wy"}',
                description="Second moment of area of lost web strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            web_thickness * bend_y_web_lost_width**3 / 12.0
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
            - bend_y_web_lost_inertia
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

        bend_z_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fz",
                glyph='b_{"lost,fz"}',
                description="Ineffective tip width of one compressed flange outstand in z-z bending",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_bend_z["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_z_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fz",
                glyph='A_{"lost,fz"}',
                description="Total ineffective area of the two compressed flange tips in z-z bending",
                unit="mm^2",
            ),
        ] = 2.0 * bend_z_flange_lost_width * flange_thickness

        bend_z_flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_fz",
                glyph="d_{f,z}",
                description="Lever arm from gross z-z axis to lost flange tip centroid",
                unit="mm",
            ),
        ] = section_width / 2.0 - bend_z_flange_lost_width / 2.0

        bend_z_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_bz",
                glyph='A_{"eff,bz"}',
                description="Effective cross-section area in pure z-z bending",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_z_flange_lost_area

        bend_z_na_shift: Annotated[
            float,
            symbol(
                id="e_N_bz",
                glyph='e_{"N,bz"}',
                description="Neutral-axis shift toward tension flange tips in pure z-z bending",
                unit="mm",
            ),
        ] = bend_z_flange_lost_area * bend_z_flange_lever_arm / bend_z_eff_area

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
            - 2.0 * flange_thickness * bend_z_flange_lost_width**3 / 12.0
            - bend_z_flange_lost_area * bend_z_flange_lever_arm**2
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
        ] = effective_area * governing_yield_strength / (annex["gamma_m0"] * 1000.0)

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

        web_area_ratio: Annotated[
            float,
            symbol(
                id="r_aw",
                glyph="r_{aw}",
                description="Geometric web-to-gross area ratio (A - 2 b_t t_f) / A",
                unit="",
            ),
        ] = max(
            (profile["area"] - 2.0 * section_width * flange_thickness) / profile["area"],
            0.0,
        )

    with document_section(
        id="buckling-curves",
        title="Flexural and LTB curve selection",
    ):
        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t (Tables 6.2 & 6.4 / 6.5)",
                unit="",
            ),
        ] = section_depth / section_width

        imperfection_factor_y_standard: Annotated[
            float,
            symbol(
                id="alpha_y_1",
                glyph="α_{y,1}",
                description="Major-axis imperfection factor for S235–S420 (Table 6.2)",
                unit="",
            ),
        ] = (
            (0.21 if flange_thickness <= 40.0 else 0.34)
            if depth_to_width_ratio > 1.2
            else (0.34 if flange_thickness <= 100.0 else 0.76)
        )

        imperfection_factor_y_s460: Annotated[
            float,
            symbol(
                id="alpha_y_2",
                glyph="α_{y,2}",
                description="Major-axis imperfection factor for S460 (Table 6.2)",
                unit="",
            ),
        ] = (
            (0.13 if flange_thickness <= 40.0 else 0.21)
            if depth_to_width_ratio > 1.2
            else (0.21 if flange_thickness <= 100.0 else 0.49)
        )

        imperfection_factor_y: Annotated[
            float,
            symbol(
                id="alpha_y",
                glyph="α_{y}",
                description="Imperfection factor for major-axis flexural buckling (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_y_s460
            if steel_grade == 460
            else imperfection_factor_y_standard
        )

        imperfection_factor_z_standard: Annotated[
            float,
            symbol(
                id="alpha_z_1",
                glyph="α_{z,1}",
                description="Minor-axis imperfection factor for S235–S420 (Table 6.2)",
                unit="",
            ),
        ] = (
            (0.34 if flange_thickness <= 40.0 else 0.49)
            if depth_to_width_ratio > 1.2
            else (0.49 if flange_thickness <= 100.0 else 0.76)
        )

        imperfection_factor_z_s460: Annotated[
            float,
            symbol(
                id="alpha_z_2",
                glyph="α_{z,2}",
                description="Minor-axis imperfection factor for S460 (Table 6.2)",
                unit="",
            ),
        ] = (
            (0.13 if flange_thickness <= 40.0 else 0.21)
            if depth_to_width_ratio > 1.2
            else (0.21 if flange_thickness <= 100.0 else 0.49)
        )

        imperfection_factor_z: Annotated[
            float,
            symbol(
                id="alpha_z",
                glyph="α_{z}",
                description="Imperfection factor for minor-axis flexural buckling (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_z_s460
            if steel_grade == 460
            else imperfection_factor_z_standard
        )

        rolled_uk_imperfection_lt: Annotated[
            float,
            symbol(
                id="alpha_LT_uk",
                glyph="α_{LT,UK}",
                description="UK NA.2.17 rolled I/H LTB imperfection factor (b/c/d)",
                unit="",
            ),
        ] = (
            0.34
            if depth_to_width_ratio <= 2.0
            else 0.49
            if depth_to_width_ratio <= 3.1
            else 0.76
        )

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="Governing LTB imperfection factor (Table 6.4 / Table 6.5 / UK NA.2.17)",
                unit="",
            ),
        ] = (
            (0.21 if depth_to_width_ratio <= 2.0 else 0.34)
            if ltb_method == 2
            else rolled_uk_imperfection_lt
            if national_annex == 1
            else (0.34 if depth_to_width_ratio <= 2.0 else 0.49)
        )

    buckling_y = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor_y,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor_z,
        gamma_m1=annex["gamma_m1"],
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=profile["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=governing_modulus_y,
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=ltb_method,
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
            ),
        ] = (
            moment_resistance_y_m1
            if torsional_susceptibility == 1
            else ltb["buckling_moment_resistance"]
        )

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=web_area_ratio,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
