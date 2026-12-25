"""UK NA to BS EN 1993 major-axis bending and LTB resistance for hot-rolled I-sections."""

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

from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.effective_bending import (
    calculate as effective_bending,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.elastic_critical_moment import (
    calculate as elastic_critical_moment,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.lateral_torsional import (
    calculate as lateral_torsional_buckling,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.standards.en1993.gen1.uk.clauses.ltb_curves import (
    calculate as uk_ltb_curves,
)
from standards.en1993.gen1.cen.assemblies.hot_rolled_i.inputs import (
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)
from standards.en1993.gen1.cen.clauses.buckling.ltb_types import (
    LtbBucklingLength,
    LtbMethod,
    MomentFactorC1,
    MomentModificationKc,
    ShearReductionFactor,
)
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade
from standards.en1993.gen1.uk.clauses.ndp import UK_GAMMA_M0, UK_GAMMA_M1


@calculation(
    id="uk-en1993-hot-rolled-i-bending-ltb",
    title="UK NA to BS EN 1993: Hot-rolled I-section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2 / UK NA.2.15 & NA.2.17",
        "keyOutputs": [
            "section_class",
            "bending_resistance",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="uk-hot-rolled-i-bending-ltb",
    title="Major-axis bending and lateral-torsional buckling resistance (UK NA)",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 450.0,
    section_width: SectionWidth = 190.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 14.0,
    root_radius: RootRadius = 10.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    ltb_method: LtbMethod = 1,
    moment_modification_kc: MomentModificationKc = 1.0,
    rho_v: ShearReductionFactor = 0.0,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="../../../cen/assemblies/hot_rolled_i/diagram.svg",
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
            "- Major-axis (y-y) bending and LTB for rolled I/H sections per NA to BS EN 1993-1-1 using governing f_{y,gov} = min(f_{y,w}, f_{y,fl}).\n"
            "- Cl. 6.2.8 high-shear reduction uses exact web Eq. (6.30) for Class 1–2 and conservative full-section (1 - ρ_{V}) for Class 3–4.\n"
            "- Applies UK NA.2.17 rolled I/H LTB curves (b/c/d at h_{t}/b_{t} = 2.0 and 3.1) for Cl. 6.3.2.3 or Table 6.4 for Cl. 6.3.2.2; excludes biaxial bending and axial interaction."
        ),
    )

    effective = effective_bending(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="bending-parameters",
        title="Governing strength, shear-web modulus, and aspect ratio",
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

        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t",
                unit="",
            ),
        ] = section_depth / section_width

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=governing_yield_strength,
        gamma_m0=UK_GAMMA_M0,
        rho_v=rho_v,
        web_section_modulus=web_shear_modulus,
    )

    critical_moment = elastic_critical_moment(
        second_moment_z=effective["second_moment_z"],
        torsional_constant=effective["torsional_constant"],
        warping_constant=effective["warping_constant"],
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
    )

    uk_ltb = uk_ltb_curves(
        uk_ltb_profile=1,
        depth_to_width_ratio=depth_to_width_ratio,
        ltb_method=ltb_method,
    )

    ltb = lateral_torsional_buckling(
        elastic_critical_moment=critical_moment["elastic_critical_moment"],
        section_modulus_y=bending["governing_section_modulus"],
        yield_strength=governing_yield_strength,
        imperfection_factor_lt=uk_ltb["imperfection_factor_lt"],
        ltb_method=uk_ltb["active_ltb_method"],
        lambda_lt_0=uk_ltb["lambda_lt_0"],
        beta_lt=uk_ltb["beta_lt"],
        gamma_m1=UK_GAMMA_M1,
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
        "imperfection_factor_lt": uk_ltb["imperfection_factor_lt"],
        "ltb_slenderness": ltb["ltb_slenderness"],
        "ltb_reduction_factor": ltb["ltb_reduction_factor"],
        "moment_modification_factor": ltb["moment_modification_factor"],
        "modified_ltb_reduction_factor": ltb["modified_ltb_reduction_factor"],
        "buckling_moment_resistance": ltb["buckling_moment_resistance"],
        "governing_bending_resistance": governing_bending_resistance,
    }
