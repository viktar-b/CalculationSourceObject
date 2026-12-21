"""Cross-section compression resistance and member buckling capacity for a hot-rolled I-section."""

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
from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_flexural_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.hot_rolled_i.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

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
    id="en1993-hot-formed-i-capacity-compression",
    title="EN 1993: Hot-rolled I-section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_y",
            "buckling_resistance_z",
            "buckling_resistance_t",
            "governing_buckling_resistance",
        ],
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 1056.0,
    section_width: SectionWidth = 314.0,
    web_thickness: WebThickness = 36.0,
    flange_thickness: FlangeThickness = 64.0,
    root_radius: RootRadius = 30.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 14000.0,
    buckling_length_z: BucklingLengthZ = 14000.0,
    buckling_length_t: BucklingLengthT = 14000.0,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert section_depth <= 1.2 * section_width or flange_thickness <= 100.0, (
        "EN 1993-1-1 Table 6.2 covers rolled I-sections with h/b > 1.2 only up to t_f <= 100 mm"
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
            "Schematic hot-rolled I-section with depth h_t, width b_t, web "
            "thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Concentric compression of hot-rolled I- and H-sections; excludes welded sections, bending, shear, and combined actions.\n"
            "- Tables 6.1 and 6.2 select buckling curves a0 to d by h_t / b_t, t_f, and grade; torsional buckling uses α_z.\n"
            "- Double symmetry (e_sc = 0) decouples pure torsional buckling from flexural buckling."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=constants["density"],
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section resistance and buckling curves",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design cross-section resistance for uniform compression (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t (Table 6.2)",
                unit="",
            ),
        ] = section_depth / section_width

        imperfection_factor_y_deep_standard: Annotated[
            float,
            symbol(
                id="alpha_y_d1",
                glyph="α_{y,d1}",
                description="Major-axis imperfection factor for S235–S420, h_t / b_t > 1.2 (curve a for t_f <= 40 mm, b for 40 < t_f <= 100 mm)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 40.0 else 0.34

        imperfection_factor_y_wide_standard: Annotated[
            float,
            symbol(
                id="alpha_y_w1",
                glyph="α_{y,w1}",
                description="Major-axis imperfection factor for S235–S420, h_t / b_t <= 1.2 (curve b for t_f <= 100 mm, d for t_f > 100 mm)",
                unit="",
            ),
        ] = 0.34 if flange_thickness <= 100.0 else 0.76

        imperfection_factor_y_standard: Annotated[
            float,
            symbol(
                id="alpha_y_1",
                glyph="α_{y,1}",
                description="Major-axis imperfection factor for S235–S420 (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_y_deep_standard
            if depth_to_width_ratio > 1.2
            else imperfection_factor_y_wide_standard
        )

        imperfection_factor_y_deep_s460: Annotated[
            float,
            symbol(
                id="alpha_y_d2",
                glyph="α_{y,d2}",
                description="Major-axis imperfection factor for S460, h_t / b_t > 1.2 (curve a0 for t_f <= 40 mm, a for 40 < t_f <= 100 mm)",
                unit="",
            ),
        ] = 0.13 if flange_thickness <= 40.0 else 0.21

        imperfection_factor_y_wide_s460: Annotated[
            float,
            symbol(
                id="alpha_y_w2",
                glyph="α_{y,w2}",
                description="Major-axis imperfection factor for S460, h_t / b_t <= 1.2 (curve a for t_f <= 100 mm, c for t_f > 100 mm)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 100.0 else 0.49

        imperfection_factor_y_s460: Annotated[
            float,
            symbol(
                id="alpha_y_2",
                glyph="α_{y,2}",
                description="Major-axis imperfection factor for S460 (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_y_deep_s460
            if depth_to_width_ratio > 1.2
            else imperfection_factor_y_wide_s460
        )

        imperfection_factor_y: Annotated[
            float,
            symbol(
                id="alpha_y",
                glyph="α_{y}",
                description="Imperfection factor for major-axis flexural buckling (Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_y_s460
            if steel_grade == 460
            else imperfection_factor_y_standard
        )

        imperfection_factor_z_deep_standard: Annotated[
            float,
            symbol(
                id="alpha_z_d1",
                glyph="α_{z,d1}",
                description="Minor-axis imperfection factor for S235–S420, h_t / b_t > 1.2 (curve b for t_f <= 40 mm, c for 40 < t_f <= 100 mm)",
                unit="",
            ),
        ] = 0.34 if flange_thickness <= 40.0 else 0.49

        imperfection_factor_z_wide_standard: Annotated[
            float,
            symbol(
                id="alpha_z_w1",
                glyph="α_{z,w1}",
                description="Minor-axis imperfection factor for S235–S420, h_t / b_t <= 1.2 (curve c for t_f <= 100 mm, d for t_f > 100 mm)",
                unit="",
            ),
        ] = 0.49 if flange_thickness <= 100.0 else 0.76

        imperfection_factor_z_standard: Annotated[
            float,
            symbol(
                id="alpha_z_1",
                glyph="α_{z,1}",
                description="Minor-axis imperfection factor for S235–S420 (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_z_deep_standard
            if depth_to_width_ratio > 1.2
            else imperfection_factor_z_wide_standard
        )

        imperfection_factor_z_deep_s460: Annotated[
            float,
            symbol(
                id="alpha_z_d2",
                glyph="α_{z,d2}",
                description="Minor-axis imperfection factor for S460, h_t / b_t > 1.2 (curve a0 for t_f <= 40 mm, a for 40 < t_f <= 100 mm)",
                unit="",
            ),
        ] = 0.13 if flange_thickness <= 40.0 else 0.21

        imperfection_factor_z_wide_s460: Annotated[
            float,
            symbol(
                id="alpha_z_w2",
                glyph="α_{z,w2}",
                description="Minor-axis imperfection factor for S460, h_t / b_t <= 1.2 (curve a for t_f <= 100 mm, c for t_f > 100 mm)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 100.0 else 0.49

        imperfection_factor_z_s460: Annotated[
            float,
            symbol(
                id="alpha_z_2",
                glyph="α_{z,2}",
                description="Minor-axis imperfection factor for S460 (Table 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_z_deep_s460
            if depth_to_width_ratio > 1.2
            else imperfection_factor_z_wide_s460
        )

        imperfection_factor_z: Annotated[
            float,
            symbol(
                id="alpha_z",
                glyph="α_{z}",
                description="Imperfection factor for minor-axis flexural and torsional buckling (Cl. 6.3.1.4(3), Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_z_s460
            if steel_grade == 460
            else imperfection_factor_z_standard
        )

        shear_centre_offset: Annotated[
            float,
            symbol(
                id="e_sc",
                glyph="e_{sc}",
                description="Shear-centre offset from centroid (zero by double symmetry)",
                unit="mm",
            ),
        ] = 0.0

    buckling_y = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_y,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_z,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_t = torsional_flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        radius_of_gyration_1=effective_section["radius_of_gyration_y"],
        radius_of_gyration_2=effective_section["radius_of_gyration_z"],
        shear_centre_offset=shear_centre_offset,
        torsional_constant=effective_section["torsional_constant"],
        warping_constant=effective_section["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor_z,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="governing-resistance",
        title="Governing member buckling resistance",
    ):
        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design buckling resistance of compression member (Cl. 6.3.1.1)",
                unit="kN",
            ),
        ] = min(
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "compression_resistance": compression_resistance,
        "imperfection_factor_y": imperfection_factor_y,
        "elastic_critical_force_y": buckling_y["elastic_critical_force"],
        "slenderness_y": buckling_y["slenderness"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "imperfection_factor_z": imperfection_factor_z,
        "elastic_critical_force_z": buckling_z["elastic_critical_force"],
        "slenderness_z": buckling_z["slenderness"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "polar_radius_of_gyration_squared": buckling_t[
            "polar_radius_of_gyration_squared"
        ],
        "elastic_critical_force_t": buckling_t["elastic_critical_torsional_force"],
        "slenderness_t": buckling_t["torsional_slenderness"],
        "reduction_factor_t": buckling_t["torsional_reduction_factor"],
        "buckling_resistance_t": buckling_t["torsional_buckling_resistance"],
        "governing_buckling_resistance": governing_buckling_resistance,
    }
