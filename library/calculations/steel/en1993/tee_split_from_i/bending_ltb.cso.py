"""Major-axis bending, monosymmetric LTB, and minor-axis bending resistance for rolled tees split from I-sections."""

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
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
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
    ShearReductionFactor,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    TeeBendingDirection,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-bending-ltb",
    title="EN 1993: Tee split from I-section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2.2 / BS EN 1993-1-5 / NCCI SN003a",
        "keyOutputs": [
            "bending_resistance",
            "buckling_moment_resistance",
            "governing_bending_resistance",
            "minor_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Bending and lateral-torsional buckling resistance",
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
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    moment_factor_c3: MomentFactorC3 = 1.0,
    rho_v: ShearReductionFactor = 0.0,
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
            "y-y (parallel to flange) and z-z (symmetry)."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, shear centre S at the flange mid-plane, "
            "horizontal axis y-y, and vertical symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Major-axis (y-y) bending and LTB of rolled structural tees using governing f_{y,gov} = min(f_{y,w}, f_{y,fl}) and conservative full-section shear reduction (1 - ρ_{V}).\n"
            "- Monosymmetry parameter z_{j} uses the exact two-rectangle thin-walled integral (flange b_{t} × t_{f}, stem (h_{t} - t_{f}) × t_{w}) and flips sign between flange-compressed and stem-compressed bending.\n"
            "- Applies Cl. 6.3.2.2 general-case LTB curve d (α_{LT} = 0.76 per Table 6.4); minor-axis M_{c,z,Rd} about symmetry axis z-z is unaffected by LTB; excludes biaxial bending and axial force."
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
        id="major-bending-setup",
        title="Major-axis governing strength, class, and effective modulus",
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

        active_section_class: Annotated[
            int,
            symbol(
                id="C_sec_y",
                glyph="C_{sec,y}",
                description="Active major-axis cross-section class for selected bending sense (1 to 4)",
                unit="",
            ),
        ] = (
            effective["section_class_flange_compression"]
            if bending_direction == 1
            else effective["section_class_stem_compression"]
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

    bending = cross_section_bending(
        section_class=active_section_class,
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=active_effective_modulus_y,
        yield_strength=governing_yield_strength,
        gamma_m0=annex["gamma_m0"],
        rho_v=rho_v,
        web_section_modulus=0.0,
    )

    with document_section(
        id="monosymmetry-parameter",
        title="Thin-walled monosymmetry parameter z_j",
    ):
        tw_flange_area: Annotated[
            float,
            symbol(
                id="A_fl_tw",
                glyph="A_{fl,tw}",
                description="Thin-walled flange rectangle area",
                unit="mm^2",
            ),
        ] = section_breadth * flange_thickness

        tw_stem_depth: Annotated[
            float,
            symbol(
                id="h_w_tw",
                glyph="h_{w,tw}",
                description="Stem rectangle depth below flange inner face",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        tw_stem_area: Annotated[
            float,
            symbol(
                id="A_w_tw",
                glyph="A_{w,tw}",
                description="Thin-walled stem rectangle area",
                unit="mm^2",
            ),
        ] = tw_stem_depth * web_thickness

        tw_total_area: Annotated[
            float,
            symbol(
                id="A_tw",
                glyph="A_{tw}",
                description="Two-rectangle thin-walled cross-section area",
                unit="mm^2",
            ),
        ] = tw_flange_area + tw_stem_area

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
        ) / tw_total_area

        tw_flange_coord: Annotated[
            float,
            symbol(
                id="z_fl_tw",
                glyph="z_{fl,tw}",
                description="Centroidal coordinate of flange mid-plane and shear centre S (+ toward flange)",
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
                description="Flange integral z (y^2 + z^2) dA (z positive toward flange)",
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
                description="Stem integral z (y^2 + z^2) dA (z positive toward flange)",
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
                description="Monosymmetry parameter with flange in compression (z_s - integral / (2 I_y))",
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
                description="Signed monosymmetry parameter for active bending sense (+ flange compressed, - stem compressed)",
                unit="mm",
            ),
        ] = (
            monosymmetry_zj_flange
            if bending_direction == 1
            else -monosymmetry_zj_flange
        )

    critical_moment = elastic_critical_moment(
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

    with document_section(
        id="ltb-curve",
        title="Lateral-torsional buckling curve selection",
    ):
        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled T-sections (Cl. 6.3.2.2 general case, curve d, Table 6.4)",
                unit="",
            ),
        ]] = 0.76

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=bending["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=annex["lambda_lt_0"],
        beta_lt=annex["beta_lt"],
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=1.0,
    )

    with document_section(
        id="governing-major-resistance",
        title="Governing major-axis bending resistance",
    ):
        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing design major-axis bending resistance",
                unit="kNm",
                comment="Minimum of cross-section resistance M_c,Rd and LTB resistance M_b,Rd",
            ),
        ] = min(bending["bending_resistance"], ltb["buckling_moment_resistance"])

    with document_section(
        id="minor-axis-stress-ratio",
        title="Minor-axis bending (z-z): compressed flange outstand stress ratio",
    ):
        flange_z_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f_z",
                glyph="ψ_{f,z}",
                description="Elastic stress ratio at root edge of compressed flange outstand under z-z bending",
                unit="",
            ),
        ] = (web_thickness + 2.0 * root_radius) / section_breadth

    minor_flange_plate = outstand_plate_reduction(
        slenderness_ratio=effective["flange_slenderness_ratio"],
        yield_strength=effective["flange_yield_strength"],
        stress_ratio=flange_z_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="minor-axis-bending",
        title="Minor-axis bending resistance (z-z, no LTB)",
    ):
        minor_flange_epsilon: Annotated[
            float,
            symbol(
                id="eps_f_z",
                glyph="ε_{f,z}",
                description="Steel grade factor for compressed flange outstand",
                unit="",
            ),
        ] = minor_flange_plate["epsilon"]

        minor_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_f_z",
                glyph="λ_{3,f,z}",
                description="Class 3 slenderness limit for tip-compressed flange outstand (Table 5.2)",
                unit="",
            ),
        ] = 21.0 * minor_flange_epsilon * math.sqrt(minor_flange_plate["buckling_factor"])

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
            if effective["flange_slenderness_ratio"] <= 9.0 * minor_flange_epsilon
            else 2
            if effective["flange_slenderness_ratio"] <= 10.0 * minor_flange_epsilon
            else 3
            if effective["flange_slenderness_ratio"] <= minor_class3_limit
            else 4
        )

        minor_flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f_z",
                glyph="c_{f,z}",
                description="Clear flat width of compressed flange outstand",
                unit="mm",
            ),
        ] = (section_breadth - web_thickness - 2.0 * root_radius) / 2.0

        minor_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f_z",
                glyph="b_{lost,f,z}",
                description="Ineffective flange tip width omitted in Class 4 z-z bending",
                unit="mm",
            ),
        ] = (
            (1.0 - minor_flange_plate["reduction_factor"]) * minor_flange_outstand_width
            if minor_section_class == 4
            else 0.0
        )

        minor_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_z",
                glyph="A_{lost,z}",
                description="Ineffective compressed flange tip area",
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

        minor_governing_modulus_z: Annotated[
            float,
            symbol(
                id="W_gov_z",
                glyph="W_{gov,z}",
                description="Governing section modulus for minor-axis (z-z) bending",
                unit="mm^3",
            ),
        ] = (
            effective["plastic_modulus_z"]
            if minor_section_class <= 2
            else effective["elastic_modulus_z"]
            if minor_section_class == 3
            else minor_effective_modulus_z
        )

        minor_bending_resistance: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis (z-z) bending resistance using f_y,gov (no LTB per Cl. 6.3.2.1(2))",
                unit="kNm",
                comment="Factor 10^6 converts Nmm to kNm",
            ),
        ] = (
            minor_governing_modulus_z
            * governing_yield_strength
            / (annex["gamma_m0"] * 1.0e6)
        )

    return {
        "section_class": active_section_class,
        "governing_yield_strength": governing_yield_strength,
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
        "monosymmetry_parameter_zj": monosymmetry_parameter_zj,
        "elastic_critical_moment": critical_moment["elastic_critical_moment"],
        "imperfection_factor_lt": imperfection_factor_lt,
        "ltb_slenderness": ltb["ltb_slenderness"],
        "ltb_reduction_factor": ltb["ltb_reduction_factor"],
        "buckling_moment_resistance": ltb["buckling_moment_resistance"],
        "governing_bending_resistance": governing_bending_resistance,
        "minor_section_class": minor_section_class,
        "minor_bending_resistance": minor_bending_resistance,
    }
