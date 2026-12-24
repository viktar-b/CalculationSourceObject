"""Combined axial compression and biaxial bending interaction for structural tees split from rolled I-sections."""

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
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_flexural_buckling,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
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
from _cso_bindings.steel.en1993.tee_split_from_i.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LoadHeightZg,
    LtbBucklingLength,
    MomentFactorC1,
    MomentFactorC2,
    MomentFactorC3,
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
    BucklingLengthT,
    BucklingLengthY,
    BucklingLengthZ,
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    TeeBendingDirection,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-interaction",
    title="EN 1993: Tee split from I-section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.1(7), Cl. 6.2.9.3, Cl. 6.3.3 & Annex B / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
            "member_interaction_ratio",
            "governing_utilization",
        ],
    },
)
@section(
    id="tee-split-from-i-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    bending_direction: TeeBendingDirection = 1,
    applied_axial_force: DesignAxialForce = 200.0,
    applied_moment_y: DesignMomentY = 35.0,
    applied_moment_z: DesignMomentZ = 8.0,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthT = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    moment_factor_c3: MomentFactorC3 = 1.0,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Structural tee split from an I- or H-section with centroid C at C_y "
            "from the outer flange face and shear centre S. EN 1993-1-1 axes are "
            "y-y (flange) and z-z (symmetry)."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Covers Class 1–4 rolled split tees under concentric axial compression and biaxial bending using Cl. 6.2.1(7) / Cl. 6.2.9.3 linear interaction and Annex B Method 2.\n"
            "- Class 4 includes centroid-shift moment ΔM_{y,Ed} = N_{Ed} |e_{N,y}| / 1000 evaluated in its physical compression sense (stem toe when e_{N,y} > 0, flange when e_{N,y} < 0; ΔM_{z,Ed} = 0 by z-z symmetry); minor-axis buckling uses min(N_{b,z,Rd}, N_{b,TF,Rd}).\n"
            "- Major-axis LTB accounts for monosymmetry z_{j} across flange-compressed and stem-compressed senses; excludes high-shear reduction and primary torsion."
        ),
    )

    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="stress-ratios",
        title="Governing yield strength and minor-axis flange stress ratio",
    ):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_gov",
                glyph="f_{y,gov}",
                description="Governing nominal yield strength across flange and stem",
                unit="N/mm^2",
            ),
        ] = min(effective["web_yield_strength"], effective["flange_yield_strength"])

        flange_z_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f_z",
                glyph="ψ_{f,z}",
                description="Elastic stress ratio at root edge of compressed flange outstand under z-z bending",
                unit="",
            ),
        ] = (web_thickness + 2.0 * root_radius) / section_breadth

    stem_comp = outstand_plate_reduction(
        slenderness_ratio=effective["web_clear_slenderness_ratio"],
        yield_strength=effective["web_yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    flange_comp = outstand_plate_reduction(
        slenderness_ratio=effective["flange_slenderness_ratio"],
        yield_strength=effective["flange_yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    minor_flange = outstand_plate_reduction(
        slenderness_ratio=effective["flange_slenderness_ratio"],
        yield_strength=effective["flange_yield_strength"],
        stress_ratio=flange_z_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="classification-and-effective-properties",
        title="Pure-compression effective area, centroid shift, minor-axis effective modulus, and monosymmetry z_j",
    ):
        stem_comp_class: Annotated[
            int,
            symbol(
                id="C_wc",
                glyph="C_{wc}",
                description="Stem outstand class in uniform compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = (
            1
            if effective["web_clear_slenderness_ratio"] <= 9.0 * stem_comp["epsilon"]
            else 2
            if effective["web_clear_slenderness_ratio"] <= 10.0 * stem_comp["epsilon"]
            else 3
            if effective["web_clear_slenderness_ratio"] <= 14.0 * stem_comp["epsilon"]
            else 4
        )

        flange_comp_class: Annotated[
            int,
            symbol(
                id="C_fc",
                glyph="C_{fc}",
                description="Flange outstand class in uniform compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = (
            1
            if effective["flange_slenderness_ratio"] <= 9.0 * flange_comp["epsilon"]
            else 2
            if effective["flange_slenderness_ratio"] <= 10.0 * flange_comp["epsilon"]
            else 3
            if effective["flange_slenderness_ratio"] <= 14.0 * flange_comp["epsilon"]
            else 4
        )

        comp_section_class: Annotated[
            int,
            symbol(
                id="C_comp",
                glyph='C_{"comp"}',
                description="Pure-compression cross-section class (1 to 4)",
                unit="",
            ),
        ] = max(stem_comp_class, flange_comp_class)

        active_major_class: Annotated[
            int,
            symbol(
                id="C_sec_y",
                glyph="C_{sec,y}",
                description="Active major-axis bending cross-section class (1 to 4)",
                unit="",
            ),
        ] = (
            effective["section_class_flange_compression"]
            if bending_direction == 1
            else effective["section_class_stem_compression"]
        )

        minor_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_f_z",
                glyph="λ_{3,f,z}",
                description="Class 3 slenderness limit for tip-compressed flange outstand in z-z bending",
                unit="",
            ),
        ] = (
            21.0
            * minor_flange["epsilon"]
            * math.sqrt(minor_flange["buckling_factor"])
        )

        minor_section_class: Annotated[
            int,
            symbol(
                id="C_sec_z",
                glyph="C_{sec,z}",
                description="Cross-section class in minor-axis (z-z) bending (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if effective["flange_slenderness_ratio"] <= 9.0 * minor_flange["epsilon"]
            else 2
            if effective["flange_slenderness_ratio"] <= 10.0 * minor_flange["epsilon"]
            else 3
            if effective["flange_slenderness_ratio"] <= minor_class3_limit
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="Governing cross-section class across compression and biaxial bending (1 to 4)",
                unit="",
            ),
        ] = max(comp_section_class, active_major_class, minor_section_class)

        stem_outstand_width: Annotated[
            float,
            symbol(
                id="c_wc",
                glyph="c_{wc}",
                description="Clear flat stem outstand width below flange and root fillets",
                unit="mm",
            ),
        ] = section_depth - flange_thickness - root_radius

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_fc",
                glyph="c_{fc}",
                description="Single flange outstand width clear of web and root fillet",
                unit="mm",
            ),
        ] = (section_breadth - web_thickness) / 2.0 - root_radius

        stem_ineffective_width: Annotated[
            float,
            symbol(
                id="c_wc_loss",
                glyph='c_{"wc,loss"}',
                description="Ineffective stem width removed at free toe when Class 4",
                unit="mm",
            ),
        ] = (
            stem_outstand_width * (1.0 - stem_comp["reduction_factor"])
            if comp_section_class == 4
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="c_fc_loss",
                glyph='c_{"fc,loss"}',
                description="Ineffective width removed at each free flange tip when Class 4",
                unit="mm",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_comp["reduction_factor"])
            if comp_section_class == 4
            else 0.0
        )

        stem_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_wc",
                glyph='A_{"loss,wc"}',
                description="Ineffective stem area deducted under pure compression",
                unit="mm^2",
            ),
        ] = stem_ineffective_width * web_thickness

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_fc",
                glyph='A_{"loss,fc"}',
                description="Ineffective flange area deducted under pure compression",
                unit="mm^2",
            ),
        ] = 2.0 * flange_ineffective_width * flange_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff_c",
                glyph="A_{eff,c}",
                description="Effective cross-sectional area in uniform compression",
                unit="mm^2",
            ),
        ] = effective["area"] - stem_ineffective_area - flange_ineffective_area

        effective_centroid_from_flange: Annotated[
            float,
            symbol(
                id="C_y_eff_c",
                glyph="C_{y,eff,c}",
                description="Distance from outer flange face to effective centroid in compression",
                unit="mm",
            ),
        ] = (
            (
                effective["area"] * effective["centroid_from_flange"]
                - stem_ineffective_area * (section_depth - stem_ineffective_width / 2.0)
                - flange_ineffective_area * (flange_thickness / 2.0)
            )
            / effective_area
            if comp_section_class == 4
            else effective["centroid_from_flange"]
        )

        centroid_shift_z: Annotated[
            float,
            symbol(
                id="e_N_y",
                glyph="e_{N,y}",
                description="Shift of y-y centroidal axis along z-z under uniform compression (Cl. 6.2.9.3)",
                unit="mm",
            ),
        ] = effective["centroid_from_flange"] - effective_centroid_from_flange

        delta_moment_y: Annotated[
            float,
            symbol(
                id="dM_y_Ed",
                glyph="Δ_{My,Ed}",
                description="Class 4 additional major-axis moment magnitude N_Ed |e_N,y| / 1000 (Cl. 6.2.9.3)",
                unit="kNm",
            ),
        ] = (
            applied_axial_force * abs(centroid_shift_z) / 1000.0
            if comp_section_class == 4
            else 0.0
        )

        delta_moment_y_primary: Annotated[
            float,
            symbol(
                id="dM_y_pri",
                glyph='Δ_{"My,pri"}',
                description="Class 4 centroid-shift moment acting in the selected bending sense (additive with M_y,Ed)",
                unit="kNm",
            ),
        ] = (
            applied_axial_force * (-centroid_shift_z) / 1000.0
            if (
                comp_section_class == 4
                and bending_direction == 1
                and centroid_shift_z < 0.0
            )
            else applied_axial_force * centroid_shift_z / 1000.0
            if (
                comp_section_class == 4
                and bending_direction == 2
                and centroid_shift_z > 0.0
            )
            else 0.0
        )

        delta_moment_y_opposing: Annotated[
            float,
            symbol(
                id="dM_y_opp",
                glyph='Δ_{"My,opp"}',
                description="Class 4 centroid-shift moment acting in the opposite bending sense (stem toe when e_N,y > 0 and d_bend = 1)",
                unit="kNm",
            ),
        ] = (
            applied_axial_force * centroid_shift_z / 1000.0
            if (
                comp_section_class == 4
                and bending_direction == 1
                and centroid_shift_z > 0.0
            )
            else applied_axial_force * (-centroid_shift_z) / 1000.0
            if (
                comp_section_class == 4
                and bending_direction == 2
                and centroid_shift_z < 0.0
            )
            else 0.0
        )

        active_effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y_act",
                glyph="W_{eff,y,act}",
                description="Active major-axis effective section modulus for selected bending sense",
                unit="mm^3",
            ),
        ] = (
            min(
                effective["elastic_modulus_y"],
                effective["effective_modulus_flange_compression"],
            )
            if bending_direction == 1
            else min(
                effective["elastic_modulus_y"],
                effective["effective_modulus_stem_compression"],
            )
        )

        opposing_major_class: Annotated[
            int,
            symbol(
                id="C_sec_y_opp",
                glyph='C_{"sec,y,opp"}',
                description="Major-axis bending class for the opposite bending sense (1 to 4)",
                unit="",
            ),
        ] = (
            effective["section_class_stem_compression"]
            if bending_direction == 1
            else effective["section_class_flange_compression"]
        )

        opposing_section_class: Annotated[
            int,
            symbol(
                id="C_class_opp",
                glyph='C_{"class,opp"}',
                description="Governing cross-section class for the opposite bending sense (1 to 4)",
                unit="",
            ),
        ] = max(comp_section_class, opposing_major_class, minor_section_class)

        opposing_effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y_opp",
                glyph='W_{"eff,y,opp"}',
                description="Major-axis effective section modulus for the opposite bending sense",
                unit="mm^3",
            ),
        ] = (
            min(
                effective["elastic_modulus_y"],
                effective["effective_modulus_stem_compression"],
            )
            if bending_direction == 1
            else min(
                effective["elastic_modulus_y"],
                effective["effective_modulus_flange_compression"],
            )
        )

        minor_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f_z",
                glyph="b_{lost,f,z}",
                description="Ineffective flange tip width omitted in Class 4 z-z bending",
                unit="mm",
            ),
        ] = (
            (1.0 - minor_flange["reduction_factor"]) * flange_outstand_width
            if minor_section_class == 4
            else 0.0
        )

        minor_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_z",
                glyph="A_{lost,z}",
                description="Ineffective compressed flange tip area in z-z bending",
                unit="mm^2",
            ),
        ] = flange_thickness * minor_lost_width

        minor_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_z",
                glyph="A_{eff,z}",
                description="Effective cross-sectional area in z-z bending",
                unit="mm^2",
            ),
        ] = effective["area"] - minor_lost_area

        minor_lost_centroid: Annotated[
            float,
            symbol(
                id="y_lost_z",
                glyph="y_{lost,z}",
                description="Centroid distance from gross z-z axis to omitted flange tip strip",
                unit="mm",
            ),
        ] = section_breadth / 2.0 - minor_lost_width / 2.0

        minor_na_shift: Annotated[
            float,
            symbol(
                id="e_N_z",
                glyph="e_{N,z}",
                description="Neutral axis shift toward tension flange tip in z-z bending",
                unit="mm",
            ),
        ] = minor_lost_area * minor_lost_centroid / minor_effective_area

        minor_effective_second_moment_z: Annotated[
            float,
            symbol(
                id="I_eff_z",
                glyph="I_{eff,z}",
                description="Effective second moment of area about symmetry axis z-z",
                unit="mm^4",
            ),
        ] = (
            effective["second_moment_z"]
            - (
                flange_thickness * minor_lost_width**3 / 12.0
                + minor_lost_area * minor_lost_centroid**2
            )
            - minor_effective_area * minor_na_shift**2
        )

        minor_effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Effective elastic section modulus about symmetry axis z-z",
                unit="mm^3",
            ),
        ] = min(
            effective["elastic_modulus_z"],
            minor_effective_second_moment_z / (section_breadth / 2.0 + minor_na_shift),
        )

        major_ltb_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_ltb",
                glyph="W_{y,LTB}",
                description="Major-axis bending modulus based on pure-bending class for LTB slenderness",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_y"]
            if active_major_class <= 2
            else effective["elastic_modulus_y"]
            if active_major_class == 3
            else active_effective_modulus_y
        )

        interaction_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_int",
                glyph="W_{y,int}",
                description="Active major-axis modulus for interaction (W_pl Class 1–2; W_el Class 3; W_eff Class 4)",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_y"]
            if section_class <= 2
            else effective["elastic_modulus_y"]
            if section_class == 3
            else active_effective_modulus_y
        )

        interaction_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_int",
                glyph="W_{z,int}",
                description="Active minor-axis modulus for interaction (W_pl Class 1–2; W_el Class 3; W_eff Class 4)",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_z"]
            if section_class <= 2
            else effective["elastic_modulus_z"]
            if section_class == 3
            else minor_effective_modulus_z
        )

        opposing_ltb_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_ltb_opp",
                glyph='W_{"y,LTB,opp"}',
                description="Major-axis pure-bending modulus for opposite bending sense LTB slenderness",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_y"]
            if opposing_major_class <= 2
            else effective["elastic_modulus_y"]
            if opposing_major_class == 3
            else opposing_effective_modulus_y
        )

        opposing_interaction_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_int_opp",
                glyph='W_{"y,int,opp"}',
                description="Major-axis modulus for opposite bending sense interaction",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_y"]
            if opposing_section_class <= 2
            else effective["elastic_modulus_y"]
            if opposing_section_class == 3
            else opposing_effective_modulus_y
        )

        tw_stem_depth: Annotated[
            float,
            symbol(
                id="h_w_tw",
                glyph="h_{w,tw}",
                description="Stem rectangle depth below flange inner face",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        tw_flange_area: Annotated[
            float,
            symbol(
                id="A_fl_tw",
                glyph="A_{fl,tw}",
                description="Thin-walled flange rectangle area",
                unit="mm^2",
            ),
        ] = section_breadth * flange_thickness

        tw_stem_area: Annotated[
            float,
            symbol(
                id="A_w_tw",
                glyph="A_{w,tw}",
                description="Thin-walled stem rectangle area",
                unit="mm^2",
            ),
        ] = tw_stem_depth * web_thickness

        tw_centroid_from_flange: Annotated[
            float,
            symbol(
                id="C_y_tw",
                glyph="C_{y,tw}",
                description="Two-rectangle centroid distance from outer flange face",
                unit="mm",
            ),
        ] = (
            tw_flange_area * (flange_thickness / 2.0)
            + tw_stem_area * (flange_thickness + tw_stem_depth / 2.0)
        ) / (tw_flange_area + tw_stem_area)

        tw_flange_coord: Annotated[
            float,
            symbol(
                id="z_fl_tw",
                glyph="z_{fl,tw}",
                description="Centroidal coordinate of flange mid-plane (+ toward flange)",
                unit="mm",
            ),
        ] = tw_centroid_from_flange - flange_thickness / 2.0

        tw_stem_coord: Annotated[
            float,
            symbol(
                id="z_w_tw",
                glyph="z_{w,tw}",
                description="Centroidal coordinate of stem rectangle (- toward stem toe)",
                unit="mm",
            ),
        ] = tw_centroid_from_flange - (flange_thickness + tw_stem_depth / 2.0)

        tw_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_tw",
                glyph="I_{y,tw}",
                description="Two-rectangle second moment of area about axis y-y",
                unit="mm^4",
            ),
        ] = (
            section_breadth * flange_thickness**3 / 12.0
            + tw_flange_area * tw_flange_coord**2
            + web_thickness * tw_stem_depth**3 / 12.0
            + tw_stem_area * tw_stem_coord**2
        )

        flange_wagner_integral: Annotated[
            float,
            symbol(
                id="J_fl_tw",
                glyph="J_{fl,tw}",
                description="Flange Wagner integral z (y^2 + z^2) dA",
                unit="mm^5",
            ),
        ] = tw_flange_coord * (
            flange_thickness * section_breadth**3 / 12.0
            + section_breadth * flange_thickness**3 / 4.0
            + tw_flange_area * tw_flange_coord**2
        )

        stem_wagner_integral: Annotated[
            float,
            symbol(
                id="J_w_tw",
                glyph="J_{w,tw}",
                description="Stem Wagner integral z (y^2 + z^2) dA",
                unit="mm^5",
            ),
        ] = tw_stem_coord * (
            tw_stem_depth * web_thickness**3 / 12.0
            + web_thickness * tw_stem_depth**3 / 4.0
            + tw_stem_area * tw_stem_coord**2
        )

        monosymmetry_zj_flange: Annotated[
            float,
            symbol(
                id="z_j_fl",
                glyph="z_{j,fl}",
                description="Monosymmetry parameter with flange in compression",
                unit="mm",
            ),
        ] = tw_flange_coord - (flange_wagner_integral + stem_wagner_integral) / (
            2.0 * tw_second_moment_y
        )

        monosymmetry_parameter_zj: Annotated[
            float,
            symbol(
                id="z_j_act",
                glyph="z_{j,act}",
                description="Signed monosymmetry parameter (+ flange compressed, - stem compressed)",
                unit="mm",
            ),
        ] = (
            monosymmetry_zj_flange
            if bending_direction == 1
            else -monosymmetry_zj_flange
        )

        monosymmetry_parameter_zj_opposing: Annotated[
            float,
            symbol(
                id="z_j_opp",
                glyph="z_{j,opp}",
                description="Signed monosymmetry parameter for the opposite bending sense (-z_j,act)",
                unit="mm",
            ),
        ] = -monosymmetry_parameter_zj

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design cross-section resistance in uniform compression (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = effective_area * governing_yield_strength / (annex["gamma_m0"] * 1000.0)

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design major-axis cross-section bending resistance for selected bending sense",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_y
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

        opposing_bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_opp_Rd",
                glyph='M_{"c,y,opp,Rd"}',
                description="Design major-axis cross-section bending resistance for opposite bending sense",
                unit="kNm",
            ),
        ] = (
            opposing_interaction_modulus_y
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

        bending_resistance_z: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis cross-section bending resistance for interaction",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_z
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

        moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Major-axis characteristic moment resistance divided by γ_M1",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_y
            * governing_yield_strength
            / (annex["gamma_m1"] * 1.0e6)
        )

        opposing_moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_opp_Rd",
                glyph='M_{"y,M1,opp,Rd"}',
                description="Opposite-sense major-axis characteristic moment resistance divided by γ_M1",
                unit="kNm",
            ),
        ] = (
            opposing_interaction_modulus_y
            * governing_yield_strength
            / (annex["gamma_m1"] * 1.0e6)
        )

        moment_resistance_z_m1: Annotated[
            float,
            symbol(
                id="M_z_M1_Rd",
                glyph='M_{"z,M1,Rd"}',
                description="Minor-axis characteristic moment resistance divided by γ_M1",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_z
            * governing_yield_strength
            / (annex["gamma_m1"] * 1.0e6)
        )

        imperfection_factor_c: Final[Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Imperfection factor for rolled T-section (buckling curve c, Table 6.2)",
                unit="",
            ),
        ]] = 0.49

        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled structural tees (curve d, Table 6.4)",
                unit="",
            ),
        ]] = 0.76

    y_buckling = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=effective["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor_c,
        gamma_m1=annex["gamma_m1"],
    )
    z_buckling = flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        second_moment_of_area=effective["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor_c,
        gamma_m1=annex["gamma_m1"],
    )
    tf_buckling = torsional_flexural_buckling(
        effective_area=effective_area,
        yield_strength=governing_yield_strength,
        radius_of_gyration_1=effective["radius_of_gyration_y"],
        radius_of_gyration_2=effective["radius_of_gyration_z"],
        shear_centre_offset=effective["shear_centre_offset_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=z_buckling["elastic_critical_force"],
        imperfection_factor=imperfection_factor_c,
        gamma_m1=annex["gamma_m1"],
    )
    critical_primary = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        moment_factor_c3=moment_factor_c3,
        monosymmetry_parameter_zj=monosymmetry_parameter_zj,
    )
    ltb_primary = lateral_torsional_buckling(
        elastic_critical_moment=critical_primary["elastic_critical_moment"],
        section_modulus_y=major_ltb_modulus_y,
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=0.2,
        beta_lt=1.0,
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=1.0,
    )
    critical_opposing = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        moment_factor_c3=moment_factor_c3,
        monosymmetry_parameter_zj=monosymmetry_parameter_zj_opposing,
    )
    ltb_opposing = lateral_torsional_buckling(
        elastic_critical_moment=critical_opposing["elastic_critical_moment"],
        section_modulus_y=opposing_ltb_modulus_y,
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=0.2,
        beta_lt=1.0,
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=1.0,
    )

    with document_section(
        id="interaction-resistances",
        title="Active member buckling resistances for Cl. 6.3.3",
    ):
        governing_minor_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_z_gov",
                glyph='N_{"b,z,gov"}',
                description="Governing minor/torsional-flexural buckling resistance min(N_b,z,Rd, N_b,TF,Rd)",
                unit="kN",
            ),
        ] = min(
            z_buckling["buckling_resistance"],
            tf_buckling["torsional_flexural_buckling_resistance"],
        )

        governing_minor_slenderness: Annotated[
            float,
            symbol(
                id="lambda_z_gov",
                glyph='bar(lambda)_{"z,gov"}',
                description="Governing minor/torsional-flexural slenderness max(λ̄_z, λ̄_TF)",
                unit="",
            ),
        ] = max(
            z_buckling["slenderness"],
            tf_buckling["torsional_flexural_slenderness"],
        )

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
            else ltb_primary["ltb_reduction_factor"]
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance for Cl. 6.3.3 (selected bending sense)",
                unit="kNm",
            ),
        ] = (
            moment_resistance_y_m1
            if torsional_susceptibility == 1
            else min(
                ltb_primary["buckling_moment_resistance"],
                ltb_reduction_factor * moment_resistance_y_m1,
            )
        )

        opposing_ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_opp",
                glyph='χ_{"LT,opp"}',
                description="Opposite-sense LTB reduction factor for Class 4 centroid-shift direction",
                unit="",
            ),
        ] = (
            1.0
            if torsional_susceptibility == 1
            else ltb_opposing["ltb_reduction_factor"]
        )

        opposing_buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_opp_Rd",
                glyph='M_{"b,y,opp,Rd"}',
                description="Opposite-sense major-axis buckling moment resistance for Class 4 centroid-shift check",
                unit="kNm",
            ),
        ] = (
            opposing_moment_resistance_y_m1
            if torsional_susceptibility == 1
            else min(
                ltb_opposing["buckling_moment_resistance"],
                opposing_ltb_reduction_factor * opposing_moment_resistance_y_m1,
            )
        )

    cs_primary = interaction_cross_section(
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
        delta_moment_y=delta_moment_y_primary,
        delta_moment_z=0.0,
    )

    cs_opposing = interaction_cross_section(
        section_class=opposing_section_class,
        profile_family=4,
        applied_axial_force=applied_axial_force,
        applied_moment_y=0.0,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=opposing_bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=delta_moment_y_opposing,
        delta_moment_z=0.0,
    )

    member_primary = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=1,
        torsional_susceptibility=torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=y_buckling["buckling_resistance"],
        buckling_resistance_z=governing_minor_buckling_resistance,
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=moment_resistance_z_m1,
        slenderness_y=y_buckling["slenderness"],
        slenderness_z=governing_minor_slenderness,
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=c_mlt,
        delta_moment_y=delta_moment_y_primary,
        delta_moment_z=0.0,
    )

    member_opposing = interaction_member_annex_b(
        section_class=opposing_section_class,
        annex_b_section_type=1,
        torsional_susceptibility=torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=0.0,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=y_buckling["buckling_resistance"],
        buckling_resistance_z=governing_minor_buckling_resistance,
        buckling_moment_resistance_y=opposing_buckling_moment_resistance_y,
        moment_resistance_z_m1=moment_resistance_z_m1,
        slenderness_y=y_buckling["slenderness"],
        slenderness_z=governing_minor_slenderness,
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=c_mlt,
        delta_moment_y=delta_moment_y_opposing,
        delta_moment_z=0.0,
    )

    with document_section(
        id="governing-interaction",
        title="Governing interaction utilization across bending and Class 4 shift senses",
    ):
        cross_section_utilization: Annotated[
            float,
            symbol(
                id="U_cs_gov",
                glyph='U_{"cs,gov"}',
                description="Governing Cl. 6.2.1(7)/6.2.9.3 cross-section utilization across bending and Class 4 shift senses",
                unit="",
            ),
        ] = (
            max(
                cs_primary["cross_section_utilization"],
                cs_opposing["cross_section_utilization"],
            )
            if delta_moment_y_opposing > 0.0
            else cs_primary["cross_section_utilization"]
        )

        interaction_ratio_6_61: Annotated[
            float,
            symbol(
                id="U_b_y_gov",
                glyph='U_{"b,y,gov"}',
                description="Governing Cl. 6.3.3 Eq. (6.61) ratio across bending and Class 4 shift senses",
                unit="",
            ),
        ] = (
            max(
                member_primary["interaction_ratio_6_61"],
                member_opposing["interaction_ratio_6_61"],
            )
            if delta_moment_y_opposing > 0.0
            else member_primary["interaction_ratio_6_61"]
        )

        interaction_ratio_6_62: Annotated[
            float,
            symbol(
                id="U_b_z_gov",
                glyph='U_{"b,z,gov"}',
                description="Governing Cl. 6.3.3 Eq. (6.62) ratio across bending and Class 4 shift senses",
                unit="",
            ),
        ] = (
            max(
                member_primary["interaction_ratio_6_62"],
                member_opposing["interaction_ratio_6_62"],
            )
            if delta_moment_y_opposing > 0.0
            else member_primary["interaction_ratio_6_62"]
        )

        member_interaction_ratio: Annotated[
            float,
            symbol(
                id="U_mb_gov",
                glyph='U_{"mb,gov"}',
                description="Governing Cl. 6.3.3 member buckling interaction ratio max(Eq. 6.61, Eq. 6.62)",
                unit="",
            ),
        ] = max(interaction_ratio_6_61, interaction_ratio_6_62)

        governing_utilization: Annotated[
            float,
            symbol(
                id="U_gov",
                glyph='U_{"gov"}',
                description="Governing utilization across Cl. 6.2.1(7)/6.2.9.3 cross-section and Cl. 6.3.3 member checks (<= 1.0 required)",
                unit="",
            ),
        ] = max(cross_section_utilization, member_interaction_ratio)

    return {
        "section_class": section_class,
        "governing_yield_strength": governing_yield_strength,
        "centroid_shift_z": centroid_shift_z,
        "delta_moment_y": delta_moment_y,
        "monosymmetry_parameter_zj": monosymmetry_parameter_zj,
        "compression_resistance": compression_resistance,
        "bending_resistance_y": bending_resistance_y,
        "bending_resistance_z": bending_resistance_z,
        "buckling_resistance_y": y_buckling["buckling_resistance"],
        "buckling_resistance_z": governing_minor_buckling_resistance,
        "buckling_resistance_tf": tf_buckling["torsional_flexural_buckling_resistance"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance_y": buckling_moment_resistance_y,
        "reduced_moment_resistance_y": cs_primary["reduced_moment_resistance_y"],
        "reduced_moment_resistance_z": cs_primary["reduced_moment_resistance_z"],
        "cross_section_utilization": cross_section_utilization,
        "k_yy": member_primary["k_yy"],
        "k_yz": member_primary["k_yz"],
        "k_zy": member_primary["k_zy"],
        "k_zz": member_primary["k_zz"],
        "interaction_ratio_6_61": interaction_ratio_6_61,
        "interaction_ratio_6_62": interaction_ratio_6_62,
        "member_interaction_ratio": member_interaction_ratio,
        "governing_utilization": governing_utilization,
    }
