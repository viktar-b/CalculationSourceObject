"""Combined axial compression and biaxial bending interaction for parallel flange channels (PFC)."""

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
        "standard": "BS EN 1993-1-1 Cl. 6.2.1(7), Cl. 6.2.9, Cl. 6.3.3 & Annex B / BS EN 1993-1-5 / UK NA.2.17",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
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
            "- Loads act through shear centre S (no primary torsion); cross-section interaction uses Cl. 6.2.1(7) / Cl. 6.2.9.3 linear interaction.\n"
            "- Covers Class 1–4 under pure compression (Table 5.2); Class 4 uses EN 1993-1-5 effective A_{eff}, W_{eff,y}, W_{eff,z}, and centroid-shift moment ΔM_{z,Ed} = N_{Ed} |e_{N,z}| / 1000.\n"
            "- Uses Annex B Method 2 (curve c flexure α_{c} = 0.49, curve d LTB α_{LT} = 0.76); excludes torsional-flexural compression buckling."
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

    with document_section(
        id="buckling-curves",
        title="Flexural and LTB curve parameters",
    ):
        imperfection_factor_flexural: Final[Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Flexural buckling imperfection factor for channels (curve c, Table 6.2)",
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
                description="LTB imperfection factor for rolled channels (curve d: Table 6.4 / UK NA.2.17)",
                unit="",
            ),
        ]] = 0.76

    buckling_y = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor_flexural,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor_flexural,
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
        profile_family=4,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=delta_moment_z,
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
        delta_moment_z=delta_moment_z,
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
                description="Governing utilization across Cl. 6.2.1(7)/6.2.9.3 cross-section and Cl. 6.3.3 member checks (<= 1.0 required)",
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
