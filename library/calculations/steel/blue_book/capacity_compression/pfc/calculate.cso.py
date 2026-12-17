"""Cross-section compression resistance and member buckling capacity for a hot-rolled parallel flange channel (PFC)."""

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
from _cso_bindings.steel.blue_book.effective_compression.pfc.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-pfc-capacity-compression",
    title="Blue Book: Parallel flange channel compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/41-pure-compression-section-capacity-hot-formed-parallel-flange-channels-wsw2f2c7798.json",
        "ogSourceId": "wsw2f2c7798",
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
    ] = 430.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 100.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 19.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph="gamma_{M0}",
            description="Partial factor for resistance of cross-sections (BS EN 1993-1-1 Cl. 6.1)",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph="gamma_{M1}",
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph="L_{cr,y}",
            description="Buckling length for flexural buckling about the major axis (y-y)",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_z: Annotated[
        float,
        symbol(
            glyph="L_{cr,z}",
            description="Buckling length for flexural buckling about the minor axis (z-z)",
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
    assert section_depth > 2 * flange_thickness + 2 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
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
    assert buckling_length_y > 0, "Major-axis buckling length must be positive"
    assert buckling_length_z > 0, "Minor-axis buckling length must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section compression resistance and member buckling capacity for "
            "a hot-rolled parallel flange channel (PFC) under uniform axial "
            "compression per BS EN 1993-1-1 Cl. 6.2.4, Cl. 6.3.1.1 to 6.3.1.4 "
            "(Tables 6.1 and 6.2), BS EN 1993-1-5 Cl. 4.4(2), NCCI SN001a, and "
            "SCI P363 (Blue Book). Default inputs represent a 430x100x64 PFC in "
            "S275 (EN 10025-2) with L_cr,y = L_cr,z = L_cr,t = 14000 mm and "
            "gamma_M0 = gamma_M1 = 1.0 from fixture #41 (wsw2f2c7798), using EN "
            "1993-1-1 axes (y-y major axis of symmetry, z-z minor axis). Gross "
            "section properties, thickness-stepped nominal yield strengths, "
            "classification, effective area A_eff, and Class 4 centroid shift "
            "e_N,y are evaluated once via steel/blue_book/effective_compression/pfc "
            "(qualifier es; using the governing yield strength "
            "f_y,sec = min(f_y,wm, f_y,fm); A_eff equals the gross area A_t for "
            "Class 1 to 3 sections). The "
            "Perry-Robertson buckling reduction factor chi is evaluated via "
            "shared/en1993/buckling/perry_robertson for major-axis flexural (by), "
            "minor-axis flexural (bz), pure torsional (bt, reference), and "
            "coupled torsional-flexural (btf) buckling using buckling curve c "
            "(alpha_c = 0.49), which applies to channel sections for all steel "
            "grades (S235 to S460) and both axes per BS EN 1993-1-1 Table 6.2, "
            "and to torsional and torsional-flexural buckling via the z-axis "
            "curve per Cl. 6.3.1.4(3). Because a PFC is monosymmetric about y-y "
            "(y_0 != 0, z_0 = 0), major-axis bending (deflection along z, "
            "N_cr,y) couples with torsion (N_cr,T) so N_cr,TF is strictly less "
            "than min(N_cr,y, N_cr,T) and always governs over pure torsion; the "
            "shear-centre offset e_0 outside the web centreline uses the standard "
            "thin-walled Vlasov/SCI P363 formula "
            "3*b_0^2*t_f / (6*b_0*t_f + h_0*t_w) with h_0 = h_t - t_f and "
            "b_0 = b_t - t_w / 2 (giving y_0 = 53.99 mm at defaults, neglecting "
            "root-fillet effects), and N_cr,TF uses the NCCI SN001a / Timoshenko "
            "closed form with the non-negative discriminant D_TF = "
            "(N_cr,y - N_cr,T)^2 + 4*(1 - beta_TF)*N_cr,y*N_cr,T (exact for "
            "coincident pinned/fork-supported modes). The governing buckling "
            "resistance is N_b,Rd = min(N_b,y,Rd, N_b,z,Rd, N_b,TF,Rd); N_b,T,Rd "
            "is reported for reference. For Class 4 PFCs, the forwarded centroid "
            "shift e_N,y (designated e_N,z in BS EN 1993-1-1 Cl. 6.2.9.3(2) for "
            "the shift of the z-z axis) induces an additional minor-axis bending "
            "moment Delta M_Ed,z = N_Ed * e_N,y that must be checked separately "
            "under combined axial compression and bending per Cl. 6.2.9.3 and "
            "Cl. 6.3.3. Intentional differences vs fixture #41 (wsw2f2c7798): "
            "(1) removed the erroneous extra Delta_A,reduction multiplier inside "
            "lambda_yy and lambda_zz for Class 4 sections, which double-reduced "
            "slenderness alongside A_eff (eq. 6.51 uses sqrt(A_eff*f_y/N_cr)); "
            "(2) included the shear-centre offset y_0^2 in i_0^2 and added "
            "coupled torsional-flexural buckling N_cr,TF, lambda_TF, and "
            "N_b,TF,Rd (fixture #41 treated the channel as doubly symmetric with "
            "i_0^2 = K_yy^2 + K_zz^2 and checked only uncoupled N_cr,t, "
            "overestimating the default torsional/TF critical load as 1926.6 kN "
            "vs N_cr,T = 1743.1 kN and N_cr,TF = 1488.6 kN); (3) inherited the "
            "fillet-inclusive C_y fix from fixture #25 / sections/pfc (correcting "
            "default C_y from 26.35 to 26.20 mm and slightly shifting I_zz, "
            "K_zz, I_w, N_cr,z, and N_b,z,Rd) and the 2-flange outstand count "
            "fix in A_eff from fixture #33 / effective_compression/pfc (4 to 2 "
            "outstands for Class 4 sections with rho_fp < 1, plus e_N,y, "
            "EN 10025-2/-3/-4 yield tables, EN 1993-1-5 citation fixes, and 0/1 "
            "class indicators); (4) enforced Table 6.2 curve c (alpha_c = 0.49) "
            "and Cl. 6.3.1.2(4) chi = 1.0 for lambda-bar <= 0.2 via "
            "perry_robertson, corrected the gamma_M1 description from "
            "cross-section resistance to member instability, normalized "
            "dimensionless units to '', filled missing descriptions, and added "
            "governing N_b,Rd. Uniform concentric axial compression only; does "
            "not check combined bending interaction from e_N,y, shear, bearing, "
            "connections, or overall code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic parallel flange channel (PFC) showing h_t, b_t, d_t, t_f, "
            "t_w, r_t, centroid C at distance C_y from the back of the web, shear "
            "centre S on axis y-y, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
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
        title="Cross-section compression resistance and buckling curve",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design cross-section resistance for uniform compression (BS EN 1993-1-1 Cl. 6.2.4, eq. 6.10/6.11)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m0 * 1000.0)
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="alpha_{c}",
                description="Imperfection factor for buckling curve c (channels, all grades and axes, and torsional/TF buckling; BS EN 1993-1-1 Tables 6.1 and 6.2, Cl. 6.3.1.4(3))",
                unit="",
            ),
        ] = 0.49

    with document_section(
        id="major-axis-buckling",
        title="Major-axis flexural buckling (y-y)",
    ):
        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph="N_{cr,y}",
                description="Elastic critical flexural buckling force about the major axis y-y (BS EN 1993-1-1 Cl. 6.3.1.3)",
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
                glyph="lambda_{yy}",
                description="Non-dimensional slenderness for major-axis flexural buckling (BS EN 1993-1-1 Cl. 6.3.1.3, eq. 6.50/6.51)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_y
        )

    buckling_y = perry_robertson(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor,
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
                description="Elastic critical flexural buckling force about the minor axis z-z (BS EN 1993-1-1 Cl. 6.3.1.3)",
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
                glyph="lambda_{zz}",
                description="Non-dimensional slenderness for minor-axis flexural buckling (BS EN 1993-1-1 Cl. 6.3.1.3, eq. 6.50/6.51)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_z
        )

    buckling_z = perry_robertson(
        slenderness=slenderness_z,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="shear-centre-and-torsion",
        title="Shear centre and pure torsional buckling",
    ):
        centreline_depth: Annotated[
            float,
            symbol(
                id="h_0",
                glyph="h_{0}",
                description="Distance between flange centrelines (h_t - t_f)",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        centreline_flange_width: Annotated[
            float,
            symbol(
                id="b_0",
                glyph="b_{0}",
                description="Centreline flange width measured from web centreline (b_t - t_w / 2)",
                unit="mm",
            ),
        ] = section_width - web_thickness / 2.0

        shear_centre_web_offset: Annotated[
            float,
            symbol(
                id="e_0",
                glyph="e_{0}",
                description="Thin-walled shear-centre distance outside web centreline (Vlasov / SCI P363)",
                unit="mm",
            ),
        ] = (
            3.0
            * centreline_flange_width**2
            * flange_thickness
            / (
                6.0 * centreline_flange_width * flange_thickness
                + centreline_depth * web_thickness
            )
        )

        shear_centre_offset_y: Annotated[
            float,
            symbol(
                id="y_0",
                glyph="y_{0}",
                description="Distance between centroid C and shear centre S along symmetry axis y-y (z_0 = 0)",
                unit="mm",
            ),
        ] = (
            effective_section["distance_to_centroid_in_the_y_y_axis"] - web_thickness / 2.0
        ) + shear_centre_web_offset

        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about shear centre S (NCCI SN001a)",
                unit="mm^2",
            ),
        ] = (
            effective_section["radius_of_gyration_about_major_axis"] ** 2
            + effective_section["radius_of_gyration_about_minor_axis"] ** 2
            + shear_centre_offset_y**2
        )

        polar_radius_of_gyration: Annotated[
            float,
            symbol(
                id="i_0",
                glyph="i_{0}",
                description="Polar radius of gyration about shear centre S",
                unit="mm",
            ),
        ] = math.sqrt(polar_radius_of_gyration_squared)

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical pure torsional buckling force about shear centre S (BS EN 1993-1-1 Cl. 6.3.1.4 / NCCI SN001a)",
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
                glyph="lambda_{T}",
                description="Non-dimensional slenderness for pure torsional buckling, reference (BS EN 1993-1-1 Cl. 6.3.1.4, eq. 6.52/6.53)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_t
        )

    buckling_torsion = perry_robertson(
        slenderness=slenderness_t,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="torsional-flexural-buckling",
        title="Torsional-flexural buckling",
    ):
        torsional_flexural_factor: Annotated[
            float,
            symbol(
                id="beta_TF",
                glyph="beta_{TF}",
                description="Monosymmetric torsional-flexural coupling parameter, 1 - y_0^2 / i_0^2 (NCCI SN001a)",
                unit="",
            ),
        ] = 1.0 - shear_centre_offset_y**2 / polar_radius_of_gyration_squared

        torsional_flexural_discriminant: Annotated[
            float,
            symbol(
                id="D_TF",
                glyph="D_{TF}",
                description="Quadratic discriminant for coupled major-axis flexural and torsional buckling (NCCI SN001a)",
                unit="N^2",
            ),
        ] = (
            elastic_critical_force_y - elastic_critical_force_t
        ) ** 2 + 4.0 * (
            1.0 - torsional_flexural_factor
        ) * elastic_critical_force_y * elastic_critical_force_t

        elastic_critical_force_tf: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph="N_{cr,TF}",
                description="Elastic critical torsional-flexural buckling force coupling y-y flexure and torsion (BS EN 1993-1-1 Cl. 6.3.1.4 / NCCI SN001a)",
                unit="N",
            ),
        ] = (
            (elastic_critical_force_y + elastic_critical_force_t)
            - math.sqrt(torsional_flexural_discriminant)
        ) / (2.0 * torsional_flexural_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="lambda_{TF}",
                description="Non-dimensional slenderness for torsional-flexural buckling (BS EN 1993-1-1 Cl. 6.3.1.4, eq. 6.52/6.53)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_tf
        )

    buckling_torsional_flexural = perry_robertson(
        slenderness=slenderness_tf,
        imperfection_factor=imperfection_factor,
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
                description="Design flexural buckling resistance about the major axis y-y (BS EN 1993-1-1 Cl. 6.3.1.1, eq. 6.47/6.48)",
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
                description="Design flexural buckling resistance about the minor axis z-z (BS EN 1993-1-1 Cl. 6.3.1.1, eq. 6.47/6.48)",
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
                description="Design pure torsional buckling resistance, reference only (BS EN 1993-1-1 Cl. 6.3.1.4)",
                unit="kN",
            ),
        ] = (
            buckling_torsion["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_tf: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph="N_{b,TF,Rd}",
                description="Design torsional-flexural buckling resistance (BS EN 1993-1-1 Cl. 6.3.1.1 and Cl. 6.3.1.4)",
                unit="kN",
            ),
        ] = (
            buckling_torsional_flexural["reduction_factor"]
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
        ] = min(
            buckling_resistance_y,
            buckling_resistance_z,
            buckling_resistance_tf,
        )

    return {
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "is_class_four": effective_section["is_class_four"],
        "cross_section_area": effective_section["cross_section_area"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "effective_centroid_y": effective_section["effective_centroid_y"],
        "centroid_shift_y": effective_section["centroid_shift_y"],
        "mass_per_metre_length": effective_section["mass_per_metre_length"],
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "elastic_critical_force_z": elastic_critical_force_z,
        "slenderness_z": slenderness_z,
        "auxiliary_factor_z": buckling_z["auxiliary_factor"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_resistance_z,
        "centreline_depth": centreline_depth,
        "centreline_flange_width": centreline_flange_width,
        "shear_centre_web_offset": shear_centre_web_offset,
        "shear_centre_offset_y": shear_centre_offset_y,
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "polar_radius_of_gyration": polar_radius_of_gyration,
        "elastic_critical_force_t": elastic_critical_force_t,
        "slenderness_t": slenderness_t,
        "auxiliary_factor_t": buckling_torsion["auxiliary_factor"],
        "reduction_factor_t": buckling_torsion["reduction_factor"],
        "buckling_resistance_t": buckling_resistance_t,
        "torsional_flexural_factor": torsional_flexural_factor,
        "elastic_critical_force_tf": elastic_critical_force_tf,
        "slenderness_tf": slenderness_tf,
        "auxiliary_factor_tf": buckling_torsional_flexural["auxiliary_factor"],
        "reduction_factor_tf": buckling_torsional_flexural["reduction_factor"],
        "buckling_resistance_tf": buckling_resistance_tf,
        "governing_buckling_resistance": governing_buckling_resistance,
    }
