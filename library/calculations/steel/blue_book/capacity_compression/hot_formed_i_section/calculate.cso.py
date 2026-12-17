"""Cross-section compression resistance and member buckling capacity for a hot-formed I-section."""

import math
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
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from _cso_bindings.steel.blue_book.effective_compression.hot_formed_i_section.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-hot-formed-i-capacity-compression",
    title="Blue Book: Hot-formed I-section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/37-pure-compression-section-capacity-hot-formed-I-sections-wsw597dca95.json",
        "ogSourceId": "wsw597dca95",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 1056.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 314.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 36.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 64.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 30.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="ρ_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph="γ_{M0}",
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph="γ_{M1}",
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph="L_{cr,y}",
            description="Buckling length about the major axis (y-y)",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_z: Annotated[
        float,
        symbol(
            glyph="L_{cr,z}",
            description="Buckling length about the minor axis (z-z)",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Buckling length for torsional buckling",
            unit="mm",
        ),
    ] = 14000.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_width > 0, "Section width must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert section_depth > 2 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert young_modulus > 0, "Young's modulus must be positive"
    assert -1.0 < poisson_ratio < 0.5, (
        "Poisson's ratio must lie strictly between -1 and 0.5"
    )
    assert density > 0, "Density must be positive"
    assert web_thickness <= 150.0, "Web thickness must not exceed 150 mm"
    assert flange_thickness <= 150.0, "Flange thickness must not exceed 150 mm"
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and (web_thickness > 120.0 or flange_thickness > 120.0)
    ), "EN 10025-4 S420M/S460M yield strengths cover thicknesses up to 120 mm"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert buckling_length_y > 0, "Major-axis buckling length L_cr,y must be positive"
    assert buckling_length_z > 0, "Minor-axis buckling length L_cr,z must be positive"
    assert buckling_length_t > 0, "Torsional buckling length L_cr,t must be positive"

    text(
        id="scope",
        content=(
            "Cross-section design compression resistance and member buckling "
            "resistance (major-axis flexural y-y, minor-axis flexural z-z, and "
            "torsional T) for a doubly symmetric hot-formed rolled I-section in "
            "uniform axial compression per BS EN 1993-1-1 Cl. 6.2.4 (eqs. 6.10 "
            "and 6.11), Cl. 6.3.1.1-6.3.1.4 (eqs. 6.47-6.52, Tables 6.1 and 6.2), "
            "BS EN 1993-1-5 Cl. 4.4, and SCI P363 (Blue Book). Default inputs "
            "match 1016x305x584 UKB (h_t = 1056 mm, b_t = 314 mm, t_w = 36 mm, "
            "t_f = 64 mm, r_t = 30 mm) in S355 (EN 10025-2) with gamma_M0 = 1.0, "
            "gamma_M1 = 1.0, and L_cr,y = L_cr,z = L_cr,t = 14000 mm from fixture "
            "#37 (wsw597dca95). Gross properties (EN 1993-1-1 axes: y-y major, "
            "z-z minor), thickness-stepped nominal yield strengths, Table 5.2 "
            "classification, and effective area A_eff are computed once via "
            "effective_compression/hot_formed_i_section (effective_section, "
            "qualifier es; where A_eff = A_t for Class 1-3 and is reduced for "
            "Class 4). Perry-Robertson reduction "
            "factors chi are computed via shared/en1993/buckling/perry_robertson "
            "for major-axis (buckling_y, qualifier by), minor-axis (buckling_z, "
            "qualifier bz), and torsional (buckling_torsion, qualifier bt) modes. "
            "Subscript qualifiers: c denotes cross-section compression, b denotes "
            "member buckling, cr denotes elastic critical force or buckling "
            "length, Rd denotes design resistance, hb denotes h_t / b_t, d1 and w1 "
            "denote h_t/b_t > 1.2 and <= 1.2 branches for S235-S420, d2 and w2 "
            "denote the corresponding S460 branches, 1 and 2 denote selected "
            "S235-S420 and S460 imperfection factors, and T or t denotes torsional "
            "buckling; delegated qualifiers wm/fm, wp/fp, sec, red, and eff follow "
            "effective_compression. Because a rolled I-section is doubly symmetric "
            "(y_0 = z_0 = 0), torsional buckling decouples from flexural buckling "
            "with i_0^2 = K_yy^2 + K_zz^2, and per BS EN 1993-1-1 Cl. 6.3.1.4(3) "
            "uses the z-z axis imperfection factor alpha_z. Note that BS EN "
            "1993-1-1 Table 6.2 tabulates rolled I-sections with h_t / b_t > 1.2 "
            "only up to t_f <= 100 mm; inputs with h_t / b_t > 1.2 and t_f > 100 "
            "mm lie outside Table 6.2 (this calculation retains the 40 < t_f <= "
            "100 mm curves: b/c for S235-S420 and a/a for S460, requiring "
            "independent verification if used in that range). Intentional "
            "differences vs fixture #37: (1) removes double-reduction of "
            "slenderness for Class 4 sections (fixture #37 multiplied "
            "A_eff * f_y / N_cr by Delta_A,reduction inside lambda_yy and "
            "lambda_zz; this calculation uses exact eq. (6.50), "
            "sqrt(A_eff * f_y,sec / N_cr), since A_eff is already reduced); "
            "(2) corrects BS EN 1993-1-1 Table 6.2 for z-z buckling when "
            "h_t / b_t <= 1.2 and S235-S420 from t_f <= 40 mm to t_f <= 100 mm "
            "(giving curve c, alpha = 0.49, rather than curve d, alpha = 0.76, "
            "for 40 < t_f <= 100 mm); (3) supplies missing units N on N_cr,T and "
            "kN on N_b,T,Rd (blank in fixture #37) and exposes i_0^2 explicitly; "
            "(4) adds governing member buckling resistance "
            "N_b,Rd = min(N_b,y,Rd, N_b,z,Rd, N_b,T,Rd) in kN; (5) corrects the "
            "gamma_M1 description from cross-section resistance to member "
            "instability resistance, completes all blank descriptions and units "
            "(empty unit for dimensionless quantities), decomposes nested "
            "Table 6.2 conditionals into flat single-branch expressions, applies "
            "the Cl. 6.3.1.2(4) chi = 1.0 rule for non-dimensional slenderness "
            "<= 0.2 inside perry_robertson, and inherits effective_compression "
            "fixes (typed SteelGrade/En10025Part inputs with thickness-stepped "
            "EN 10025-2/-3/-4 yield strengths, BS EN 1993-1-5 Table 4.1/4.2 "
            "citations, and 0/1 integer class indicators). Uniform pure axial "
            "compression only; excludes bending, shear, torsional-flexural "
            "coupling, and connection checks, and does not replace independent "
            "verification or engineering approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic hot-formed I-section showing h_t, b_t, d_t, t_f, t_w, "
            "r_t and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic hot-formed I-section with depth h_t, width b_t, web "
            "thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, and principal axes y and z."
        ),
    )

    effective_section = effective_compression(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design resistance of cross-section for uniform compression (BS EN 1993-1-1 Cl. 6.2.4)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m0 * 1000.0)
        )

        depth_to_width_ratio: Annotated[
            float,
            symbol(
                id="r_hb",
                glyph="r_{hb}",
                description="Section depth-to-width ratio h_t / b_t (BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = section_depth / section_width

    with document_section(
        id="major-axis-buckling",
        title="Major-axis flexural buckling (y-y)",
    ):
        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph="N_{cr,y}",
                description="Elastic critical flexural buckling force about the major axis (y-y)",
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["second_moment_of_area_about_major_axis"]
            / buckling_length_y**2
        )

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph="λ_{yy}",
                description="Non-dimensional slenderness for major-axis flexural buckling (BS EN 1993-1-1 eq. 6.50)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_y
        )

        imperfection_factor_y_deep_standard: Annotated[
            float,
            symbol(
                id="alpha_y_d1",
                glyph="α_{y,d1}",
                description="Major-axis imperfection factor for S235-S420 and h_t / b_t > 1.2 (curve a for t_f <= 40 mm, curve b for t_f <= 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 40.0 else 0.34

        imperfection_factor_y_wide_standard: Annotated[
            float,
            symbol(
                id="alpha_y_w1",
                glyph="α_{y,w1}",
                description="Major-axis imperfection factor for S235-S420 and h_t / b_t <= 1.2 (curve b for t_f <= 100 mm, curve d for t_f > 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.34 if flange_thickness <= 100.0 else 0.76

        imperfection_factor_y_standard: Annotated[
            float,
            symbol(
                id="alpha_y_1",
                glyph="α_{y,1}",
                description="Major-axis imperfection factor for S235-S420 (BS EN 1993-1-1 Table 6.2)",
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
                description="Major-axis imperfection factor for S460 and h_t / b_t > 1.2 (curve a0 for t_f <= 40 mm, curve a for t_f <= 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.13 if flange_thickness <= 40.0 else 0.21

        imperfection_factor_y_wide_s460: Annotated[
            float,
            symbol(
                id="alpha_y_w2",
                glyph="α_{y,w2}",
                description="Major-axis imperfection factor for S460 and h_t / b_t <= 1.2 (curve a for t_f <= 100 mm, curve c for t_f > 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 100.0 else 0.49

        imperfection_factor_y_s460: Annotated[
            float,
            symbol(
                id="alpha_y_2",
                glyph="α_{y,2}",
                description="Major-axis imperfection factor for S460 (BS EN 1993-1-1 Table 6.2)",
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
                description="Imperfection factor for major-axis flexural buckling (BS EN 1993-1-1 Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_y_s460
            if steel_grade == 460
            else imperfection_factor_y_standard
        )

    buckling_y = perry_robertson(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor_y,
    )

    with document_section(
        id="minor-axis-buckling",
        title="Minor-axis flexural buckling (z-z)",
    ):
        elastic_critical_force_z: Annotated[
            float,
            symbol(
                id="N_cr_z",
                glyph="N_{cr,z}",
                description="Elastic critical flexural buckling force about the minor axis (z-z)",
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["second_moment_of_area_about_minor_axis"]
            / buckling_length_z**2
        )

        slenderness_z: Annotated[
            float,
            symbol(
                id="lambda_zz",
                glyph="λ_{zz}",
                description="Non-dimensional slenderness for minor-axis flexural buckling (BS EN 1993-1-1 eq. 6.50)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_z
        )

        imperfection_factor_z_deep_standard: Annotated[
            float,
            symbol(
                id="alpha_z_d1",
                glyph="α_{z,d1}",
                description="Minor-axis imperfection factor for S235-S420 and h_t / b_t > 1.2 (curve b for t_f <= 40 mm, curve c for t_f <= 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.34 if flange_thickness <= 40.0 else 0.49

        imperfection_factor_z_wide_standard: Annotated[
            float,
            symbol(
                id="alpha_z_w1",
                glyph="α_{z,w1}",
                description="Minor-axis imperfection factor for S235-S420 and h_t / b_t <= 1.2 (curve c for t_f <= 100 mm, curve d for t_f > 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.49 if flange_thickness <= 100.0 else 0.76

        imperfection_factor_z_standard: Annotated[
            float,
            symbol(
                id="alpha_z_1",
                glyph="α_{z,1}",
                description="Minor-axis imperfection factor for S235-S420 (BS EN 1993-1-1 Table 6.2)",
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
                description="Minor-axis imperfection factor for S460 and h_t / b_t > 1.2 (curve a0 for t_f <= 40 mm, curve a for t_f <= 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.13 if flange_thickness <= 40.0 else 0.21

        imperfection_factor_z_wide_s460: Annotated[
            float,
            symbol(
                id="alpha_z_w2",
                glyph="α_{z,w2}",
                description="Minor-axis imperfection factor for S460 and h_t / b_t <= 1.2 (curve a for t_f <= 100 mm, curve c for t_f > 100 mm; BS EN 1993-1-1 Table 6.2)",
                unit="",
            ),
        ] = 0.21 if flange_thickness <= 100.0 else 0.49

        imperfection_factor_z_s460: Annotated[
            float,
            symbol(
                id="alpha_z_2",
                glyph="α_{z,2}",
                description="Minor-axis imperfection factor for S460 (BS EN 1993-1-1 Table 6.2)",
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
                description="Imperfection factor for minor-axis flexural and torsional buckling (BS EN 1993-1-1 Cl. 6.3.1.4(3), Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = (
            imperfection_factor_z_s460
            if steel_grade == 460
            else imperfection_factor_z_standard
        )

    buckling_z = perry_robertson(
        slenderness=slenderness_z,
        imperfection_factor=imperfection_factor_z,
    )

    with document_section(
        id="torsional-buckling",
        title="Torsional buckling",
    ):
        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about the shear centre for a doubly symmetric section (y_0 = z_0 = 0)",
                unit="mm^2",
            ),
        ] = (
            effective_section["radius_of_gyration_about_major_axis"] ** 2
            + effective_section["radius_of_gyration_about_minor_axis"] ** 2
        )

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical torsional buckling force (BS EN 1993-1-1 Cl. 6.3.1.4)",
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["warping_constant"]
            / buckling_length_t**2
            + effective_section["shear_modulus"] * effective_section["torsional_constant"]
        ) / polar_radius_of_gyration_squared

        slenderness_t: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph="λ_{T}",
                description="Non-dimensional slenderness for torsional buckling (BS EN 1993-1-1 eq. 6.52)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_t
        )

    buckling_torsion = perry_robertson(
        slenderness=slenderness_t,
        imperfection_factor=imperfection_factor_z,
    )

    with document_section(
        id="member-buckling-resistance",
        title="Member buckling resistances",
    ):
        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph="N_{b,y,Rd}",
                description="Design buckling resistance about the major axis (y-y) (BS EN 1993-1-1 Cl. 6.3.1.1)",
                unit="kN",
            ),
        ] = (
            buckling_y["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_z: Annotated[
            float,
            symbol(
                id="N_b_z_Rd",
                glyph="N_{b,z,Rd}",
                description="Design buckling resistance about the minor axis (z-z) (BS EN 1993-1-1 Cl. 6.3.1.1)",
                unit="kN",
            ),
        ] = (
            buckling_z["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_t: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph="N_{b,T,Rd}",
                description="Design torsional buckling resistance (BS EN 1993-1-1 Cl. 6.3.1.4)",
                unit="kN",
            ),
        ] = (
            buckling_torsion["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design buckling resistance of compression member (BS EN 1993-1-1 Cl. 6.3.1.1)",
                unit="kN",
            ),
        ] = min(buckling_resistance_y, buckling_resistance_z, buckling_resistance_t)

    return {
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "is_class_four": effective_section["is_class_four"],
        "cross_section_area": effective_section["cross_section_area"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "mass_per_metre_length": effective_section["mass_per_metre_length"],
        "compression_resistance": compression_resistance,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "imperfection_factor_y": imperfection_factor_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "elastic_critical_force_z": elastic_critical_force_z,
        "slenderness_z": slenderness_z,
        "imperfection_factor_z": imperfection_factor_z,
        "auxiliary_factor_z": buckling_z["auxiliary_factor"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_resistance_z,
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "elastic_critical_force_t": elastic_critical_force_t,
        "slenderness_t": slenderness_t,
        "auxiliary_factor_t": buckling_torsion["auxiliary_factor"],
        "reduction_factor_t": buckling_torsion["reduction_factor"],
        "buckling_resistance_t": buckling_resistance_t,
        "governing_buckling_resistance": governing_buckling_resistance,
    }
