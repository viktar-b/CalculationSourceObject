"""Composed ULS beam design check assembly for structural tees split from rolled I-sections."""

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
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.shared.en1993.resistance.web_transverse_force import (
    calculate as web_transverse_force,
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
from shared.en1993.resistance.interaction_types import DesignMomentY
from shared.en1993.resistance.types import (
    DesignShearForce,
    DesignTransverseForce,
    EndClearDistance,
    ShearBucklingEta,
    StiffBearingLength,
    StiffenerSpacing,
    WebLoadType,
)

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    TeeBendingDirection,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-beam-check",
    title="EN 1993: Tee split from I-section ULS beam design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.6, 6.2.8 & 6.3.2.2 / BS EN 1993-1-5 Cl. 6",
        "keyOutputs": [
            "section_class",
            "plastic_shear_resistance",
            "governing_bending_resistance",
            "governing_utilization",
        ],
    },
)
@section(
    id="tee-split-from-i-beam-check",
    title="Tee split from I-section ULS beam design check",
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
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    moment_factor_c3: MomentFactorC3 = 1.0,
    eta: ShearBucklingEta = 1.0,
    stiff_bearing_length: StiffBearingLength = 50.0,
    stiffener_spacing: StiffenerSpacing = 6000.0,
    end_distance: EndClearDistance = 0.0,
    load_type: WebLoadType = 1,
    applied_moment_y: DesignMomentY = 120.0,
    applied_shear: DesignShearForce = 180.0,
    applied_transverse_force: DesignTransverseForce = 100.0,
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
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st"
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
            "- Evaluates ULS rolled split-tee beam checks under non-negative M_{y,Ed}, V_{Ed}, and F_{Ed} across flange-compressed and stem-compressed bending senses.\n"
            "- Forwards ρ_{V} from Cl. 6.2.6 stem shear (A_{v,z} = 0.9 (A - b_{t} t_{f})) into Cl. 6.2.8 bending and monosymmetric Cl. 6.3.2.2 LTB.\n"
            "- Plastic shear requires h_{w,c}/t_{w} <= 72 ε/η_{v}; excludes axial force, biaxial bending, and torsion."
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
        id="stem-and-monosymmetry",
        title="Stem shear area, active bending class, and monosymmetry z_j",
    ):
        clear_stem_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear stem depth below flange (h_t - t_f)",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_chk",
                glyph="A_{v,z,chk}",
                description="Shear area parallel to stem 0.9 (A_sec - b_t t_f) (Cl. 6.2.6(3)(c))",
                unit="mm^2",
            ),
        ] = 0.9 * (effective["area"] - section_breadth * flange_thickness)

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
        ] = clear_stem_depth * web_thickness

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
            + tw_stem_area * (flange_thickness + clear_stem_depth / 2.0)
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
        ] = tw_centroid_from_flange - (flange_thickness + clear_stem_depth / 2.0)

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
            + web_thickness * clear_stem_depth**3 / 12.0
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
            clear_stem_depth * web_thickness**3 / 12.0
            + web_thickness * clear_stem_depth**3 / 4.0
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

        imperfection_factor_lt: Final[Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled structural tees (curve d, Table 6.4)",
                unit="",
            ),
        ]] = 0.76

    shear_cap = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=effective["web_yield_strength"],
        web_depth=clear_stem_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=annex["gamma_m0"],
    )

    web_cap = web_transverse_force(
        web_depth=clear_stem_depth,
        web_thickness=web_thickness,
        flange_width=section_breadth,
        flange_thickness=flange_thickness,
        web_yield_strength=effective["web_yield_strength"],
        flange_yield_strength=effective["flange_yield_strength"],
        stiff_bearing_length=stiff_bearing_length,
        stiffener_spacing=stiffener_spacing,
        end_distance=end_distance,
        load_type=load_type,
        gamma_m1=annex["gamma_m1"],
    )

    bending_cap = cross_section_bending(
        section_class=active_section_class,
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=active_effective_modulus_y,
        yield_strength=governing_yield_strength,
        gamma_m0=annex["gamma_m0"],
        rho_v=shear_cap["high_shear_reduction_factor"],
        web_section_modulus=0.0,
    )

    critical_cap = elastic_critical_moment(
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

    ltb_cap = lateral_torsional_buckling(
        elastic_critical_moment=critical_cap["elastic_critical_moment"],
        section_modulus_y=bending_cap["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=2,
        lambda_lt_0=0.2,
        beta_lt=1.0,
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=1.0,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing major-axis bending resistance min(M_c,Rd, M_b,Rd)",
                unit="kNm",
            ),
        ] = min(
            bending_cap["bending_resistance"],
            ltb_cap["buckling_moment_resistance"],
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
                "Unstiffened stem slenderness h_w,c / t_w does not exceed 72 ε / η "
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
                description="Major-axis cross-section bending utilization M_y,Ed / M_c,Rd (Cl. 6.2.5 / 6.2.8)",
                unit="",
            ),
        ] = applied_moment_y / bending_cap["bending_resistance"]
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Cross-section bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        ltb_utilization: Annotated[
            float,
            symbol(
                id="u_LT",
                glyph="u_{LT}",
                description="Lateral-torsional buckling utilization M_y,Ed / M_b,Rd (Cl. 6.3.2.2)",
                unit="",
            ),
        ] = applied_moment_y / ltb_cap["buckling_moment_resistance"]
        check(
            id="ltb-utilization",
            targets=("ltb_utilization",),
            explanation="Lateral-torsional buckling utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.2.2)",
            predicate=ltb_utilization <= 1.0,
        )

        web_transverse_force_utilization: Annotated[
            float,
            symbol(
                id="u_F",
                glyph="u_{F}",
                description="Web transverse force utilization F_Ed / F_Rd (EN 1993-1-5 Cl. 6)",
                unit="",
            ),
        ] = applied_transverse_force / web_cap["transverse_force_resistance"]
        check(
            id="web-transverse-force-utilization",
            targets=("web_transverse_force_utilization",),
            explanation="Web transverse force utilization does not exceed 1.0 (EN 1993-1-5 Cl. 6)",
            predicate=web_transverse_force_utilization <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam utilization across shear, bending, LTB, and web transverse force",
                unit="",
            ),
        ] = max(
            shear_utilization,
            bending_utilization,
            ltb_utilization,
            web_transverse_force_utilization,
        )
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": active_section_class,
        "high_shear_reduction_factor": shear_cap["high_shear_reduction_factor"],
        "web_slenderness_ratio": shear_cap["web_slenderness_ratio"],
        "shear_buckling_slenderness_limit": shear_cap[
            "shear_buckling_slenderness_limit"
        ],
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "bending_resistance": bending_cap["bending_resistance"],
        "buckling_moment_resistance": ltb_cap["buckling_moment_resistance"],
        "governing_bending_resistance": governing_bending_resistance,
        "transverse_force_resistance": web_cap["transverse_force_resistance"],
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "ltb_utilization": ltb_utilization,
        "web_transverse_force_utilization": web_transverse_force_utilization,
        "governing_utilization": governing_utilization,
    }
