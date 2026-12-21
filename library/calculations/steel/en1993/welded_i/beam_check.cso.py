"""Composed ULS beam design check assembly for doubly symmetric welded I-sections."""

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
from _cso_bindings.shared.en1993.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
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
from _cso_bindings.steel.en1993.welded_i.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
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
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-beam-check",
    title="EN 1993: Welded I-section ULS beam design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.6, 6.2.8 & 6.3.2 / BS EN 1993-1-5 Cl. 5.1 & 6",
        "keyOutputs": [
            "section_class",
            "plastic_shear_resistance",
            "bending_resistance",
            "buckling_moment_resistance",
            "transverse_force_resistance",
            "shear_utilization",
            "bending_utilization",
            "ltb_utilization",
            "web_transverse_force_utilization",
            "governing_utilization",
        ],
    },
)
@section(
    id="welded-i-beam-check",
    title="Welded I-section ULS beam design check",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 500.0,
    section_width: SectionWidth = 200.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 16.0,
    weld_throat: WeldThroat = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    eta: ShearBucklingEta = 1.0,
    load_type: WebLoadType = 1,
    stiff_bearing_length: StiffBearingLength = 100.0,
    stiffener_spacing: StiffenerSpacing = 2000.0,
    end_distance: EndClearDistance = 50.0,
    applied_moment_y: DesignMomentY = 300.0,
    applied_shear: DesignShearForce = 200.0,
    applied_transverse_force: DesignTransverseForce = 150.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness"
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive"
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness"
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Doubly symmetric welded I-section with 45° fillet welds and EN 1993-1-1 "
            "axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic welded I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, fillet weld throat a_w, flat web depth c_w, "
            "flat flange outstand c_f, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Evaluates ULS major-axis welded beam checks under non-negative M_{y,Ed}, V_{Ed}, and F_{Ed} without axial force or primary torsion.\n"
            "- Forwards ρ_{V} from Cl. 6.2.6 shear (A_{v,z,d} = η_{v} h_{w,c} t_{w}) into Cl. 6.2.8 bending for V_{Ed} > 0.5 V_{pl,Rd}; webs with h_{w,c}/t_{w} > 72 ε/η_{v} need EN 1993-1-5 Cl. 5 shear buckling.\n"
            "- Under UK NA.2.17(b), welded LTB uses λ̄_{LT,0} = 0.2, β_{LT} = 1.0, and Cl. 6.3.2.2 fallback for h_{t}/b_{t} > 3.1; CEN Cl. 6.3.2.3 uses 0.4 and 0.75."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
        density=constants["density"],
    )

    with document_section(
        id="beam-section-parameters",
        title="Shear area, governing yield strength, and LTB curve parameters",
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

        design_shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_d",
                glyph="A_{v,z,d}",
                description="Welded shear area parallel to web η h_w t_w (EN 1993-1-1 Cl. 6.2.6(3)(c))",
                unit="mm^2",
            ),
        ] = eta * clear_web_depth * web_thickness

        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_gov",
                glyph="f_{y,gov}",
                description="Governing nominal yield strength across web and flange",
                unit="N/mm^2",
            ),
        ] = min(effective["web_yield_strength"], effective["flange_yield_strength"])

        web_shear_modulus: Annotated[
            float,
            symbol(
                id="W_w_sh",
                glyph="W_{w,sh}",
                description="Web plastic modulus A_w^2 / (4 t_w) for Cl. 6.2.8(5) Class 1–2 high-shear reduction (0 for Class 3–4)",
                unit="mm^3",
            ),
        ] = (
            clear_web_depth**2 * web_thickness / 4.0
            if effective["section_class"] <= 2
            else 0.0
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

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="Welded I-section LTB imperfection factor (Table 6.4 / Table 6.5 / UK NA.2.17: curve c for r_hb <= 2, d for r_hb > 2)",
                unit="",
                conditional="table",
            ),
        ] = 0.49 if depth_to_width_ratio <= 2.0 else 0.76

        welded_lambda_lt_0: Annotated[
            float,
            symbol(
                id="lambda_LT_0_w",
                glyph='bar(lambda)_{"LT,0,w"}',
                description="Welded I-section LTB plateau slenderness",
                unit="",
                comment="UK NA.2.17(b): 0.2 for welded sections; CEN Cl. 6.3.2.3: 0.4",
                conditional="table",
            ),
        ] = 0.2 if national_annex == 1 else annex["lambda_lt_0"]

        welded_beta_lt: Annotated[
            float,
            symbol(
                id="beta_LT_w",
                glyph='β_{"LT,w"}',
                description="Welded I-section LTB curve correction factor",
                unit="",
                comment="UK NA.2.17(b): 1.0 for welded sections; CEN Cl. 6.3.2.3: 0.75",
                conditional="table",
            ),
        ] = 1.0 if national_annex == 1 else annex["beta_lt"]

        active_ltb_method: Annotated[
            int,
            symbol(
                id="m_LT_act",
                glyph='m_{"LT,act"}',
                description="Active LTB curve method (1 = Cl. 6.3.2.3, 2 = Cl. 6.3.2.2 general case)",
                unit="",
                comment="UK NA.2.17(b) falls back to Cl. 6.3.2.2 when h_t / b_t > 3.1",
                conditional="table",
            ),
        ] = 2 if (ltb_method == 2 or (national_annex == 1 and depth_to_width_ratio > 3.1)) else 1

    shear_cap = shear_resistance(
        shear_area=design_shear_area_z,
        yield_strength=effective["web_yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=annex["gamma_m0"],
    )

    web_cap = web_transverse_force(
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        flange_width=section_width,
        flange_thickness=flange_thickness,
        web_yield_strength=effective["web_yield_strength"],
        flange_yield_strength=effective["flange_yield_strength"],
        young_modulus=constants["young_modulus"],
        stiff_bearing_length=stiff_bearing_length,
        stiffener_spacing=stiffener_spacing,
        end_distance=end_distance,
        load_type=load_type,
        gamma_m1=annex["gamma_m1"],
    )

    bending_cap = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=governing_yield_strength,
        gamma_m0=annex["gamma_m0"],
        rho_v=shear_cap["high_shear_reduction_factor"],
        web_section_modulus=web_shear_modulus,
    )

    critical_cap = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        moment_factor_c1=moment_factor_c1,
    )

    ltb_cap = lateral_torsional_buckling(
        elastic_critical_moment=critical_cap["elastic_critical_moment"],
        section_modulus_y=bending_cap["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=active_ltb_method,
        lambda_lt_0=welded_lambda_lt_0,
        beta_lt=welded_beta_lt,
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=moment_modification_kc,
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
                description="Cross-section major-axis bending utilization M_y,Ed / M_c,Rd (Cl. 6.2.5 / 6.2.8)",
                unit="",
                conditional="table",
            ),
        ] = (
            applied_moment_y / bending_cap["bending_resistance"]
            if bending_cap["bending_resistance"] > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_utilization
            + applied_moment_y / bending_cap["unreduced_bending_resistance"]
        )
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Cross-section major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        ltb_utilization: Annotated[
            float,
            symbol(
                id="u_LT",
                glyph="u_{LT}",
                description="Lateral-torsional buckling utilization M_y,Ed / M_b,Rd (Cl. 6.3.2)",
                unit="",
            ),
        ] = applied_moment_y / ltb_cap["buckling_moment_resistance"]
        check(
            id="ltb-utilization",
            targets=("ltb_utilization",),
            explanation="Lateral-torsional buckling utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.2)",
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
        "section_class": effective["section_class"],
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
