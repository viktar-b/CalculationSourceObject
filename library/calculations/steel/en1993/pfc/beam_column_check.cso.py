"""Composed ULS beam-column design check assembly for parallel flange channels (PFC)."""

import math
from typing import Annotated, Final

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
    id="en1993-pfc-beam-column-check",
    title="EN 1993: Parallel flange channel ULS beam-column design check",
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
    id="pfc-beam-column-check",
    title="Parallel flange channel ULS beam-column design check",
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
    buckling_length_y: BucklingLengthY = 3500.0,
    buckling_length_z: BucklingLengthZ = 3500.0,
    buckling_length_t: BucklingLengthT = 3500.0,
    buckling_length_lt: LtbBucklingLength = 3500.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 2,
    moment_modification_kc: MomentModificationKc = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    eta: ShearBucklingEta = 1.0,
    applied_axial_force: DesignAxialForce = 150.0,
    applied_moment_y: DesignMomentY = 40.0,
    applied_moment_z: DesignMomentZ = 6.0,
    applied_shear: DesignShearForce = 100.0,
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
            "- Evaluates Class 1–4 ULS PFC beam-columns loaded through shear centre S; Class 4 includes EN 1993-1-5 effective A_{eff}, W_{eff,y}, W_{eff,z}, and centroid-shift moment ΔM_{z,Ed} = N_{Ed} |e_{N,z}| / 1000.\n"
            "- High shear V_{Ed} > 0.5 V_{pl,Rd} reduces web yield strength to (1 - ρ_{V}) f_{y} across axial, bending, and combined interaction resistances.\n"
            "- Plastic shear requires h_{w,c}/t_{w} <= 72 ε/η_{v}; axial check includes torsional-flexural buckling."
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
        title="Cross-section classification, Class 4 effective area, and centroid shift",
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
                description="Flat outstand width of one channel flange",
                unit="mm",
            ),
        ] = section_width - web_thickness - root_radius

        web_comp_loss_area: Annotated[
            float,
            symbol(
                id="A_loss_wc",
                glyph='A_{"loss,wc"}',
                description="Ineffective web area in pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            profile["depth_between_fillets"]
            * web_thickness
            * (1.0 - web_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_comp_loss_width: Annotated[
            float,
            symbol(
                id="b_loss_fc",
                glyph='b_{"loss,fc"}',
                description="Ineffective tip width of each flange in pure compression (0 for Class 1–3)",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_comp["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        flange_comp_loss_area: Annotated[
            float,
            symbol(
                id="A_loss_fc",
                glyph='A_{"loss,fc"}',
                description="Total ineffective flange area in pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = 2.0 * flange_comp_loss_width * flange_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in compression (A_sec for Class 1–3)",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_comp_loss_area - web_comp_loss_area

        centroid_shift_y: Annotated[
            float,
            symbol(
                id="e_N_z",
                glyph="e_{N,z}",
                description="Shift of z-z centroidal axis along y under pure compression (Cl. 6.2.2.5(4))",
                unit="mm",
            ),
        ] = (
            (
                web_comp_loss_area * (profile["centroid_y"] - web_thickness / 2.0)
                - flange_comp_loss_area
                * (
                    section_width
                    - flange_comp_loss_width / 2.0
                    - profile["centroid_y"]
                )
            )
            / effective_area
            if section_class == 4
            else 0.0
        )

        delta_moment_z: Annotated[
            float,
            symbol(
                id="dM_z_Ed",
                glyph="Δ_{Mz,Ed}",
                description="Additional Class 4 minor-axis moment N_Ed |e_N,z| / 1000 (Cl. 6.2.9.3)",
                unit="kNm",
            ),
        ] = applied_axial_force * abs(centroid_shift_y) / 1000.0

        bend_y_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fy",
                glyph='b_{"lost,fy"}',
                description="Ineffective tip width of the single compression flange outstand in y-y bending",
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
        ] = bend_y_flange_lost_width * flange_thickness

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
                description="Flange outstand stress ratio under z-z bending with tips in compression",
                unit="",
            ),
        ] = (web_thickness + root_radius - profile["centroid_y"]) / (
            section_width - profile["centroid_y"]
        )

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
        id="effective-moduli-and-curves",
        title="Effective bending moduli, member resistances, and buckling curves",
    ):
        bend_y_web_comp_depth: Annotated[
            float,
            symbol(
                id="b_c_wy",
                glyph='b_{"c,wy"}',
                description="Compressed flat web depth in y-y bending",
                unit="mm",
            ),
        ] = (
            profile["depth_between_fillets"] / (1.0 - web_stress_ratio_y)
            if web_stress_ratio_y < 0.0
            else profile["depth_between_fillets"]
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
                description="Second moment of area of lost flange strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            bend_y_flange_lost_width * flange_thickness**3 / 12.0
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

        bend_z_flange_comp_width: Annotated[
            float,
            symbol(
                id="b_c_fz",
                glyph='b_{"c,fz"}',
                description="Compressed width of each flange outstand under z-z bending with tips compressed",
                unit="mm",
            ),
        ] = (
            flange_outstand_width
            if flange_stress_ratio_z >= 0.0
            else section_width - profile["centroid_y"]
        )

        bend_z_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fz",
                glyph='b_{"lost,fz"}',
                description="Ineffective width per flange under z-z bending with tips compressed",
                unit="mm",
            ),
        ] = (
            bend_z_flange_comp_width * (1.0 - flange_bend_z["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        bend_z_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fz",
                glyph='A_{"lost,fz"}',
                description="Total ineffective flange area under z-z bending with tips compressed",
                unit="mm^2",
            ),
        ] = 2.0 * bend_z_flange_lost_width * flange_thickness

        bend_z_flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_fz",
                glyph="d_{f,z}",
                description="Lever arm from gross centroid to lost flange strip under z-z tip compression",
                unit="mm",
            ),
        ] = (
            section_width - bend_z_flange_lost_width / 2.0 - profile["centroid_y"]
            if flange_stress_ratio_z >= 0.0
            else bend_z_flange_lost_width / 2.0
        )

        bend_z_tip_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_z1",
                glyph='A_{"eff,z1"}',
                description="Effective area under z-z bending with flange tips compressed",
                unit="mm^2",
            ),
        ] = profile["area"] - bend_z_flange_lost_area

        bend_z_tip_na_shift: Annotated[
            float,
            symbol(
                id="e_N_z1",
                glyph='e_{"N,z1"}',
                description="Neutral-axis shift toward web under z-z tip compression",
                unit="mm",
            ),
        ] = bend_z_flange_lost_area * bend_z_flange_lever_arm / bend_z_tip_eff_area

        effective_modulus_z_tip: Annotated[
            float,
            symbol(
                id="W_eff_z1",
                glyph='W_{"eff,z1"}',
                description="Effective minor-axis elastic modulus with flange tips compressed",
                unit="mm^3",
            ),
        ] = (
            profile["second_moment_z"]
            - 2.0 * flange_thickness * bend_z_flange_lost_width**3 / 12.0
            - bend_z_flange_lost_area * bend_z_flange_lever_arm**2
            - bend_z_tip_eff_area * bend_z_tip_na_shift**2
        ) / (section_width - profile["centroid_y"] + bend_z_tip_na_shift)

        bend_z_web_eff_area: Annotated[
            float,
            symbol(
                id="A_eff_z2",
                glyph='A_{"eff,z2"}',
                description="Effective area under z-z bending with web compressed",
                unit="mm^2",
            ),
        ] = profile["area"] - web_comp_loss_area

        bend_z_web_lever_arm: Annotated[
            float,
            symbol(
                id="d_wz",
                glyph="d_{w,z}",
                description="Lever arm from gross centroid to compressed web centroid",
                unit="mm",
            ),
        ] = profile["centroid_y"] - web_thickness / 2.0

        bend_z_web_na_shift: Annotated[
            float,
            symbol(
                id="e_N_z2",
                glyph='e_{"N,z2"}',
                description="Neutral-axis shift toward flange tips under z-z web compression",
                unit="mm",
            ),
        ] = web_comp_loss_area * bend_z_web_lever_arm / bend_z_web_eff_area

        effective_modulus_z_web: Annotated[
            float,
            symbol(
                id="W_eff_z2",
                glyph='W_{"eff,z2"}',
                description="Effective minor-axis elastic modulus with web compressed",
                unit="mm^3",
            ),
        ] = (
            profile["second_moment_z"]
            - web_comp_loss_area * web_thickness**2 / 12.0
            - web_comp_loss_area * bend_z_web_lever_arm**2
            - bend_z_web_eff_area * bend_z_web_na_shift**2
        ) / max(
            profile["centroid_y"] + bend_z_web_na_shift,
            section_width - profile["centroid_y"] - bend_z_web_na_shift,
        )

        effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Governing Class 4 minor-axis effective modulus min(W_eff,z1, W_eff,z2)",
                unit="mm^3",
            ),
        ] = min(effective_modulus_z_tip, effective_modulus_z_web)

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

        imperfection_factor_c: Final[Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Imperfection factor for channel flexural and torsional-flexural buckling (curve c)",
                unit="",
            ),
        ]] = 0.49

        effective_ltb_method: Annotated[
            int,
            symbol(
                id="m_LT_eff",
                glyph="m_{LT,eff}",
                description="Active LTB method (1 = Cl. 6.3.2.3 under UK NA.2.17; 2 = Cl. 6.3.2.2 general case)",
                unit="",
            ),
        ] = 1 if (ltb_method == 1 and national_annex == 1) else 2

        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled channels (curve d)",
                unit="",
            ),
        ]] = 0.76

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
        imperfection_factor=imperfection_factor_c,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor_c,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_tf = torsional_flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        radius_of_gyration_1=profile["radius_of_gyration_y"],
        radius_of_gyration_2=profile["radius_of_gyration_z"],
        shear_centre_offset=profile["shear_centre_offset_y"],
        torsional_constant=profile["torsional_constant"],
        warping_constant=profile["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_y["elastic_critical_force"],
        imperfection_factor=imperfection_factor_c,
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
        ltb_method=effective_ltb_method,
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
                description="Web contribution to major-axis modulus reduced under high shear (Cl. 6.2.8)",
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
                governing_modulus_z,
                0.5 * flange_thickness * (section_width - web_thickness) ** 2,
            )
            if section_class <= 2
            else min(
                governing_modulus_z,
                flange_thickness * (section_width - web_thickness) ** 2 / 3.0,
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
            governing_modulus_z
            - shear_cap["high_shear_reduction_factor"]
            * (governing_modulus_z - flange_only_modulus_z)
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
                description="Governing concentric buckling resistance min(N_c,V,Rd, N_b,y,Rd, N_b,z,Rd, N_b,TF,Rd)",
                unit="kN",
            ),
        ] = min(
            compression_resistance_v,
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_tf["torsional_flexural_buckling_resistance"],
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
        profile_family=4,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance_v,
        moment_resistance_y=bending_resistance_y_v,
        moment_resistance_z=bending_resistance_z_v,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=delta_moment_z,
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
        delta_moment_z=delta_moment_z,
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
                description="Cross-section axial and biaxial bending interaction utilization (Cl. 6.2.1(7) / 6.2.9.3 / 6.2.10)",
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
            explanation="Cross-section axial-bending interaction utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.1(7) / 6.2.9.3 / 6.2.10)",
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
