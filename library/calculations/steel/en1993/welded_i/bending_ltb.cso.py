"""Major-axis bending and lateral-torsional buckling resistance for welded I-sections."""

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
from _cso_bindings.steel.en1993.welded_i.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
    ShearReductionFactor,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-bending-ltb",
    title="EN 1993: Welded I-section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2 / UK NA.2.17",
        "keyOutputs": [
            "section_class",
            "governing_yield_strength",
            "bending_resistance",
            "elastic_critical_moment",
            "ltb_slenderness",
            "modified_ltb_reduction_factor",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Major-axis bending and lateral-torsional buckling resistance",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    rho_v: ShearReductionFactor = 0.0,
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
            "- Major-axis (y-y) bending and LTB for doubly symmetric welded I-sections using f_{y,gov} = min(f_{y,w}, f_{y,fl}).\n"
            "- Cl. 6.2.8 high-shear reduction uses web Eq. (6.30) for Class 1–2 and conservative full-section (1 - ρ_{V}) for Class 3–4.\n"
            "- Under UK NA.2.17(b), welded LTB uses λ̄_{LT,0} = 0.2 and β_{LT} = 1.0, falling back to Cl. 6.3.2.2 for h_{t}/b_{t} > 3.1; CEN Cl. 6.3.2.3 uses 0.4 and 0.75."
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
        id="bending-parameters",
        title="Governing strength and shear-web bending modulus",
    ):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_gov",
                glyph="f_{y,gov}",
                description="Governing nominal yield strength across flange and web",
                unit="N/mm^2",
            ),
        ] = min(effective["web_yield_strength"], effective["flange_yield_strength"])

        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_web",
                glyph="h_{web}",
                description="Clear web depth between inner flange faces (h_t - 2 t_f)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * flange_thickness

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

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=governing_yield_strength,
        gamma_m0=annex["gamma_m0"],
        rho_v=rho_v,
        web_section_modulus=web_shear_modulus,
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        moment_factor_c1=moment_factor_c1,
    )

    with document_section(
        id="ltb-curve",
        title="Lateral-torsional buckling curve selection",
    ):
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

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=bending["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=active_ltb_method,
        lambda_lt_0=welded_lambda_lt_0,
        beta_lt=welded_beta_lt,
        gamma_m1=annex["gamma_m1"],
        moment_modification_kc=moment_modification_kc,
    )

    with document_section(
        id="governing-resistance",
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

    return {
        "section_class": effective["section_class"],
        "governing_yield_strength": governing_yield_strength,
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
        "elastic_critical_moment": critical_moment["elastic_critical_moment"],
        "imperfection_factor_lt": imperfection_factor_lt,
        "ltb_slenderness": ltb["ltb_slenderness"],
        "ltb_reduction_factor": ltb["ltb_reduction_factor"],
        "moment_modification_factor": ltb["moment_modification_factor"],
        "modified_ltb_reduction_factor": ltb["modified_ltb_reduction_factor"],
        "buckling_moment_resistance": ltb["buckling_moment_resistance"],
        "governing_bending_resistance": governing_bending_resistance,
    }
