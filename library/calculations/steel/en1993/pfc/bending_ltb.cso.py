"""Major-axis bending and lateral-torsional buckling resistance for parallel flange channels (PFC)."""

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
from _cso_bindings.steel.en1993.pfc.effective_bending import (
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
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-bending-ltb",
    title="EN 1993: Parallel flange channel bending and LTB resistance",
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
    section_depth: SectionDepth = 300.0,
    section_width: SectionWidth = 90.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 15.5,
    root_radius: RootRadius = 12.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_lt: LtbBucklingLength = 5000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 2,
    moment_modification_kc: MomentModificationKc = 1.0,
    rho_v: ShearReductionFactor = 0.0,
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
            "- Monosymmetric channel bent about symmetry axis y-y with transverse load through shear centre S (no primary torsion); uses governing f_{y,gov} = min(f_{y,w}, f_{y,fl}).\n"
            "- Cl. 6.2.8 high-shear reduction applies conservative full-section (1 - ρ_{V}).\n"
            "- Uses curve d (α_{LT} = 0.76) for all h_{t}/b_{t} ratios: UK NA.2.17 permits Cl. 6.3.2.3 (all other hot-rolled sections), while CEN applies Cl. 6.3.2.2 general case."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
        density=constants["density"],
    )

    with document_section(
        id="bending-parameters",
        title="Governing strength",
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

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=governing_yield_strength,
        gamma_m0=annex["gamma_m0"],
        rho_v=rho_v,
        web_section_modulus=0.0,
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
        effective_ltb_method: Annotated[
            int,
            symbol(
                id="m_LT_eff",
                glyph="m_{LT,eff}",
                description="Active LTB method (1 = Cl. 6.3.2.3 under UK NA.2.17; 2 = Cl. 6.3.2.2 general case)",
                unit="",
                conditional="table",
            ),
        ] = 1 if (ltb_method == 1 and national_annex == 1) else 2

        imperfection_factor_lt: Annotated[
            float,
            symbol(
                id="alpha_LT",
                glyph="α_{LT}",
                description="LTB imperfection factor for rolled channels (curve d: Table 6.4 / UK NA.2.17 all other hot-rolled sections)",
                unit="",
            ),
        ] = 0.76

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=bending["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=imperfection_factor_lt,
        ltb_method=effective_ltb_method,
        lambda_lt_0=annex["lambda_lt_0"],
        beta_lt=annex["beta_lt"],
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
