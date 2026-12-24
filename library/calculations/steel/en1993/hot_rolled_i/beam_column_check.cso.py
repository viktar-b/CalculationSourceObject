"""Composed ULS beam-column design check assembly for hot-rolled I- and H-sections."""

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

from _cso_bindings.shared.en1993.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_flexural_buckling,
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
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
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
from shared.en1993.resistance.types import DesignShearForce, ShearBucklingEta

from .inputs import (
    BucklingLengthT,
    BucklingLengthY,
    BucklingLengthZ,
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-hot-formed-i-beam-column-check",
    title="EN 1993: Hot-rolled I-section ULS beam-column design check",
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
    id="hot-rolled-i-beam-column-check",
    title="Hot-rolled I-section ULS beam-column design check",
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
    buckling_length_y: BucklingLengthY = 5000.0,
    buckling_length_z: BucklingLengthZ = 5000.0,
    buckling_length_t: BucklingLengthT = 5000.0,
    buckling_length_lt: LtbBucklingLength = 5000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    eta: ShearBucklingEta = 1.0,
    applied_axial_force: DesignAxialForce = 600.0,
    applied_moment_y: DesignMomentY = 100.0,
    applied_moment_z: DesignMomentZ = 25.0,
    applied_shear: DesignShearForce = 150.0,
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
            "Schematic hot-rolled I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Evaluates Class 1–4 ULS beam-column checks under non-negative N_{Ed}, M_{y,Ed}, M_{z,Ed}, and V_{Ed}; Class 4 uses EN 1993-1-5 effective A_{eff}, W_{eff,y}, W_{eff,z} with ΔM_{Ed} = 0 by double symmetry.\n"
            "- When V_{Ed} > 0.5 V_{pl,Rd} (Cl. 6.2.8 / 6.2.10), web yield strength reduces to (1 - ρ_{V}) f_{y} across axial, bending, and combined interaction resistances.\n"
            "- Plastic shear requires h_{w,c}/t_{w} <= 72 ε/η_{v}; excludes primary torsion."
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
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web depth between inner flange faces (h_t - 2 t_f)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * flange_thickness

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
        title="Effective bending moduli and unreduced resistances",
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
                description="Imperfection factor for minor-axis flexural and torsional buckling (Cl. 6.3.1.4(3), Table 6.2)",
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

    shear_cap = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=web_material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=annex["gamma_m0"],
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

    buckling_t = torsional_flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        radius_of_gyration_1=profile["radius_of_gyration_y"],
        radius_of_gyration_2=profile["radius_of_gyration_z"],
        shear_centre_offset=0.0,
        torsional_constant=profile["torsional_constant"],
        warping_constant=profile["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        imperfection_factor=imperfection_factor_z,
        gamma_m1=annex["gamma_m1"],
    )

    critical_cap = elastic_critical_moment(
        second_moment_z=profile["second_moment_z"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=profile["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    ltb_cap = lateral_torsional_buckling(
        elastic_critical_moment=critical_cap["elastic_critical_moment"],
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
        id="shear-reduced-and-governing-resistances",
        title="High-shear reduced resistances and governing capacities",
    ):
        sheared_web_area: Annotated[
            float,
            symbol(
                id="A_w_sh",
                glyph="A_{w,sh}",
                description="Effective clear web area subject to Cl. 6.2.8 / 6.2.10 yield reduction (1 - ρ_V) f_y",
                unit="mm^2",
            ),
        ] = clear_web_depth * web_thickness - web_comp_loss_area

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
        ] = shear_reduced_area * governing_yield_strength / (annex["gamma_m0"] * 1000.0)

        web_shear_modulus_y: Annotated[
            float,
            symbol(
                id="W_wy_sh",
                glyph="W_{wy,sh}",
                description="Web contribution to major-axis modulus reduced under high shear (Cl. 6.2.8(5))",
                unit="mm^3",
            ),
        ] = (
            clear_web_depth**2 * web_thickness / 4.0
            if section_class <= 2
            else (
                web_thickness * clear_web_depth**3 / 12.0 - bend_y_web_lost_inertia
            )
            / (section_depth / 2.0 + bend_y_na_shift)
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
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

        web_shear_modulus_z: Annotated[
            float,
            symbol(
                id="W_wz_sh",
                glyph="W_{wz,sh}",
                description="Web contribution to minor-axis modulus reduced under high shear (Cl. 6.2.8)",
                unit="mm^3",
            ),
        ] = (
            clear_web_depth * web_thickness**2 / 4.0
            if section_class <= 2
            else (clear_web_depth * web_thickness**3 / 12.0)
            / (section_width / 2.0 + bend_z_na_shift)
        )

        shear_reduced_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_V",
                glyph="W_{z,V}",
                description="Shear-reduced minor-axis section modulus W_z,gov - ρ_V W_wz,sh",
                unit="mm^3",
            ),
        ] = (
            governing_modulus_z
            - shear_cap["high_shear_reduction_factor"] * web_shear_modulus_z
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
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

        web_area_ratio_v: Annotated[
            float,
            symbol(
                id="r_aw_V",
                glyph="r_{aw,V}",
                description="Active web-to-area ratio after Cl. 6.2.8 shear reduction",
                unit="",
            ),
        ] = max(
            (shear_reduced_area - 2.0 * section_width * flange_thickness)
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

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing concentric buckling resistance min(N_c,V,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(
            compression_resistance_v,
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_y_v,
            moment_resistance_y_m1
            if torsional_susceptibility == 1
            else ltb_cap["buckling_moment_resistance"],
        )

        moment_resistance_z_m1_v: Annotated[
            float,
            symbol(
                id="M_z_M1_V_Rd",
                glyph='M_{"z,M1,V,Rd"}',
                description="Minor-axis member moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(moment_resistance_z_m1, bending_resistance_z_v)

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,V,Rd, M_b,y,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y_v, buckling_moment_resistance_y)

    cs_cap = interaction_cross_section(
        section_class=section_class,
        profile_family=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance_v,
        moment_resistance_y=bending_resistance_y_v,
        moment_resistance_z=bending_resistance_z_v,
        web_area_ratio=web_area_ratio_v,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member_cap = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=1,
        torsional_susceptibility=torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=buckling_resistance_y_v,
        buckling_resistance_z=buckling_resistance_z_v,
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=moment_resistance_z_m1_v,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=c_mlt,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
                "Unstiffened web slenderness h_w / t_w does not exceed 72 ε / η "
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
                description="Major-axis bending utilization M_y,Ed / M_Rd,act (Cl. 6.2.5 / 6.2.8 / 6.3.2)",
                unit="",
            ),
        ] = applied_moment_y / active_bending_resistance
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8 / 6.3.2)",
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
