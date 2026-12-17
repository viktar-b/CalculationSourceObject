"""Cross-section compression resistance and member buckling capacity for a tee split from an I-section."""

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
from _cso_bindings.steel.blue_book.effective_compression.tee_split_from_i.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-tee-split-from-i-capacity-compression",
    title="Blue Book: Tee split from I-section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/43-pure-compression-section-capacity-hot-formed-tees-split-from-I-section-wsw425c0d04.json",
        "ogSourceId": "wsw425c0d04",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 253.0,
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 338.9,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.7,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 16.2,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.2,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='gamma_{"M0"}',
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Flexural buckling length about the y-y axis",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_z: Annotated[
        float,
        symbol(
            glyph='L_{"cr,z"}',
            description="Flexural buckling length about the z-z axis",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length",
            unit="mm",
        ),
    ] = 14000.0,
) -> CalculationResults:
    assert section_breadth > 0, "Section breadth must be positive."
    assert section_depth > 0, "Section depth must be positive."
    assert web_thickness > 0, "Web thickness must be positive."
    assert flange_thickness > 0, "Flange thickness must be positive."
    assert root_radius >= 0, "Root radius must be non-negative."
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert web_thickness <= 150.0, "Web thickness must not exceed 150 mm."
    assert flange_thickness <= 150.0, "Flange thickness must not exceed 150 mm."
    assert young_modulus > 0, "Young's modulus must be positive."
    assert -1.0 < poisson_ratio < 0.5, (
        "Poisson's ratio must lie strictly between -1 and 0.5."
    )
    assert density > 0, "Density must be positive."
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and (web_thickness > 120.0 or flange_thickness > 120.0)
    ), "EN 10025-4 S420M/S460M table values cover thicknesses up to 120 mm."
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive."
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive."
    assert buckling_length_y > 0, "Buckling length about y-y must be positive."
    assert buckling_length_z > 0, "Buckling length about z-z must be positive."
    assert buckling_length_t > 0, "Torsional buckling length must be positive."

    text(
        id="scope",
        content=(
            "Cross-section resistance and member buckling resistance in uniform "
            "pure compression for a parallel-flange rolled structural tee split "
            "from an I- or H-section, per BS EN 1993-1-1 Cl. 6.2.4, Cl. 6.3.1.1 "
            "to 6.3.1.4, and Tables 6.1 and 6.2, BS EN 1993-1-5 Cl. 4.4(2), "
            "NCCI SN001a (elastic critical torsional and torsional-flexural "
            "buckling forces), and SCI P363, anchored to frozen fixture #43 "
            "(wsw425c0d04). Default dimensions (b_t = 253 mm, h_t = 338.9 mm, "
            "t_w = 11.7 mm, t_f = 16.2 mm, r_t = 15.2 mm) correspond to a "
            "T 254 x 343 x 63 split from a UKB 686 x 254 x 125 (not a UC; "
            "fixture #43's subheading mislabelled it as split from a UC), "
            "with S355 (EN 10025-2), L_cr,y = L_cr,z = L_cr,t = 14000 mm, and "
            "gamma_M0 = gamma_M1 = 1.0 per the UK National Annex. "
            "Composes steel/blue_book/effective_compression/tee_split_from_i "
            "once (providing gross properties, element yield strengths, "
            "classification, effective area A_eff, and effective centroid shift "
            "e_N,z) and shared/en1993/buckling/perry_robertson four times: "
            "flexural buckling about y-y, flexural buckling about z-z, pure "
            "torsional buckling T (reference), and coupled torsional-flexural "
            "buckling TF (governing torsional-flexural mode). "
            "Per BS EN 1993-1-1 Table 6.2, rolled T-sections use buckling "
            "curve c (imperfection factor alpha = 0.49 from Table 6.1) for all "
            "steel grades about both principal axes, and for torsional and "
            "torsional-flexural buckling per Cl. 6.3.1.4(3). "
            "A tee is monosymmetric about z-z (y_0 = 0, z_0 != 0, where "
            "z_0 = C_y - t_f / 2 is the distance from the gross centroid to the "
            "shear centre on the flange mid-plane). Flexural buckling about y-y "
            "(deflection in the symmetry plane z-z) is uncoupled from torsion, "
            "whereas flexural buckling about z-z (lateral deflection along y, "
            "N_cr,z) couples with torsion (N_cr,T) through i_0^2 = "
            "K_yy^2 + K_zz^2 + z_0^2 and beta = 1 - z_0^2 / i_0^2, yielding "
            "the lower quadratic root N_cr,TF = (N_cr,z + N_cr,T - sqrt("
            "(N_cr,z - N_cr,T)^2 + 4 * (1 - beta) * N_cr,z * N_cr,T)) / "
            "(2 * beta) <= min(N_cr,z, N_cr,T) per NCCI SN001a / Timoshenko "
            "(evaluated using gross-section stiffness properties I_zz, I_T, "
            "I_w, i_0, and z_0 and assuming matching pinned, fork-supported "
            "warping boundary conditions). "
            "IMPORTANT CLASS 4 CAVEAT: For Class 4 tees (C_sec = 4), asymmetric "
            "stem reduction shifts the effective centroid toward the outer "
            "flange face by e_N,z = C_y - C_y,eff (57.34 mm for the default "
            "T 254 x 343 x 63). Under an applied axial load N_Ed, this shift "
            "induces an additional bending moment Delta M_Ed,y = N_Ed * e_N,z "
            "about y-y that requires combined axial compression and bending "
            "verification per BS EN 1993-1-1 Cl. 6.2.4 and Cl. 6.3.3. "
            "The values N_c,Rd and N_b,Rd reported here are concentric "
            "effective-area resistances only (matching the SCI P363 basis with "
            "this caveat) and do not include the Delta M_Ed,y interaction. "
            "GEOMETRY LIMIT: Upstream steel/blue_book/sections/tee_split_from_i "
            "evaluates U_t with (1 - I_zz / I_yy)^0.25 and therefore requires "
            "I_yy > I_zz (shallow wide tees with I_zz >= I_yy are unsupported). "
            "Intentional differences versus fixture #43: "
            "(1) added z_0^2 to i_0^2 and added coupled torsional-flexural "
            "buckling N_cr,TF (fixture #43 treated the tee as doubly symmetric, "
            "omitting z_0^2 from i_0^2 and overestimating N_cr,T, and omitted "
            "torsional-flexural coupling altogether); pure torsional buckling "
            "N_cr,T and N_b,T,Rd are retained for reference alongside governing "
            "N_cr,TF and N_b,TF,Rd; "
            "(2) added governing member buckling resistance "
            "N_b,Rd = min(N_b,y,Rd, N_b,z,Rd, N_b,TF,Rd) (fixture #43 reported "
            "no governing minimum; N_b,TF,Rd <= N_b,T,Rd holds automatically "
            "since N_cr,TF <= N_cr,T); "
            "(3) retained single-reduction slenderness "
            "lambda = sqrt(A_eff * f_y,section / N_cr) per BS EN 1993-1-1 "
            "Cl. 6.3.1.3(1) eq. (6.50) and Cl. 6.3.1.4(1) eq. (6.52)-(6.53) "
            "with no double reduction of A_eff (matching fixture #43's "
            "slenderness formula; N_cr,y and N_cr,z shift slightly because of "
            "upstream #28's I_yy and I_zz fixes), replaced fixture #43's two "
            "editable imperfection-factor inputs with the fixed Table 6.2 "
            "curve c value alpha = 0.49, and replaced duplicated inline "
            "Perry-Robertson formulas with shared/en1993/buckling/perry_robertson "
            "(enforcing chi = 1.0 for lambda <= 0.2 per Cl. 6.3.1.2(4) and "
            "chi <= 1.0); "
            "(4) corrected the gamma_M1 description from resistance of "
            "cross-sections to resistance of members to instability assessed by "
            "member checks, populated every missing description and unit, and "
            "normalised dimensionless units from '-' to ''; and "
            "(5) inherited upstream effective_compression/tee_split_from_i "
            "(#36) and sections/tee_split_from_i (#28) improvements, including "
            "all four #28 gross-section fixes (exact concave fillet spandrel "
            "centroidal inertia I_r,0, both fillets 2 * I_root in I_yy, missing "
            "root-fillet parallel-axis terms in I_zz, and shear-centre-to-toe "
            "depth h_s = h_t - t_f / 2 in U_t and X_t, plus corrected units and "
            "descriptions), thickness-stepped yield strength via "
            "shared/en1993/material/yield_strength across EN 10025-2/-3/-4 "
            "(replacing unstepped S420 = 420 N/mm^2 and the -1 fallback), "
            "integer C_sec and mutually exclusive 0/1 class indicators, direct "
            "rho <= 1.0 clamping in outstand_element, explicit e_N,z reporting, "
            "and leading input-validation guards. "
            "Concentric effective-area compression resistance only; does not "
            "cover combined axial-bending interaction for N_Ed * e_N,z, shear, "
            "connections, or independent engineering approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic tee split from an I-section showing b_t, h_t, t_f, t_w, "
            "root fillets r_t, centroid C at distance C_y from the outer flange "
            "face, and EN 1993-1-1 axes y-y and z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )

    eff = effective_compression(
        section_breadth=section_breadth,
        section_depth=section_depth,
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
        title="Design resistance under uniform compression",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design concentric resistance of cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4, eq. (6.10) / (6.11); excludes N_Ed * e_N,z bending for Class 4",
            ),
        ] = (
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m0 * 1000.0)
        )

    with document_section(
        id="flexural-buckling-y",
        title="Flexural buckling slenderness about y-y",
    ):
        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_buckling",
                glyph='alpha_{"buckling"}',
                description="Imperfection factor for rolled T-section (buckling curve c, all grades and modes)",
                unit="",
                comment="BS EN 1993-1-1 Tables 6.1 and 6.2; Cl. 6.3.1.4(3) for T and TF buckling",
            ),
        ] = 0.49

        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph='N_{"cr,y"}',
                description="Elastic critical flexural buckling force about the y-y axis",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2; uncoupled in-plane flexural mode",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * eff["second_moment_of_area_about_y_axis"]
            / buckling_length_y**2
        )

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph='lambda_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling about the y-y axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), eq. (6.50); uses A_eff without double reduction",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_y
        )

    buckling_y = perry_robertson(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="flexural-buckling-z",
        title="Flexural buckling slenderness about z-z",
    ):
        elastic_critical_force_z: Annotated[
            float,
            symbol(
                id="N_cr_z",
                glyph='N_{"cr,z"}',
                description="Elastic critical flexural buckling force about the z-z axis",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2; couples with torsion into N_cr,TF",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * eff["second_moment_of_area_about_z_axis"]
            / buckling_length_z**2
        )

        slenderness_z: Annotated[
            float,
            symbol(
                id="lambda_zz",
                glyph='lambda_{"zz"}',
                description="Non-dimensional slenderness for flexural buckling about the z-z axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), eq. (6.50); uses A_eff without double reduction",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_z
        )

    buckling_z = perry_robertson(
        slenderness=slenderness_z,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="torsional-buckling",
        title="Pure torsional buckling slenderness (reference)",
    ):
        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about the shear centre (y_0 = 0, z_0 != 0)",
                unit="mm^2",
                comment="NCCI SN001a; includes shear-centre offset z_0^2",
            ),
        ] = (
            eff["radius_of_gyration_about_y_axis"] ** 2
            + eff["radius_of_gyration_about_z_axis"] ** 2
            + eff["centroid_to_shear_centre_distance"] ** 2
        )

        polar_radius_of_gyration: Annotated[
            float,
            symbol(
                id="i_0",
                glyph="i_{0}",
                description="Polar radius of gyration about the shear centre",
                unit="mm",
                comment="NCCI SN001a",
            ),
        ] = math.sqrt(polar_radius_of_gyration_squared)

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph='N_{"cr,T"}',
                description="Elastic critical pure torsional buckling force (reference)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; NCCI SN001a",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * eff["warping_constant"]
            / buckling_length_t**2
            + eff["shear_modulus"] * eff["torsional_constant"]
        ) / polar_radius_of_gyration_squared

        slenderness_t: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph='lambda_{"T"}',
                description="Non-dimensional slenderness for pure torsional buckling (reference)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(1), eq. (6.52) / (6.53)",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_t
        )

    torsional_buckling = perry_robertson(
        slenderness=slenderness_t,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="torsional-flexural-buckling",
        title="Torsional-flexural buckling slenderness",
    ):
        monosymmetry_coupling_factor: Annotated[
            float,
            symbol(
                id="beta_TF",
                glyph="beta",
                description="Monosymmetry torsional-flexural coupling parameter (1 - z_0^2 / i_0^2)",
                unit="",
                comment="NCCI SN001a; symmetry about z-z (y_0 = 0)",
            ),
        ] = (
            1.0
            - eff["centroid_to_shear_centre_distance"] ** 2
            / polar_radius_of_gyration_squared
        )

        tf_discriminant: Annotated[
            float,
            symbol(
                id="D_TF",
                glyph='D_{"TF"}',
                description="Square-root discriminant of the torsional-flexural buckling quadratic",
                unit="N",
                comment="NCCI SN001a; couples z-z flexure with torsion",
            ),
        ] = math.sqrt(
            (elastic_critical_force_z - elastic_critical_force_t) ** 2
            + 4.0
            * (1.0 - monosymmetry_coupling_factor)
            * elastic_critical_force_z
            * elastic_critical_force_t
        )

        elastic_critical_force_tf: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph='N_{"cr,TF"}',
                description="Elastic critical torsional-flexural buckling force (coupled z-z and torsion)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; NCCI SN001a / Timoshenko",
            ),
        ] = (
            elastic_critical_force_z + elastic_critical_force_t - tf_discriminant
        ) / (2.0 * monosymmetry_coupling_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph='lambda_{"TF"}',
                description="Non-dimensional slenderness for torsional-flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(1), eq. (6.52) / (6.53)",
            ),
        ] = math.sqrt(
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / elastic_critical_force_tf
        )

    torsional_flexural = perry_robertson(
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
                glyph='N_{"b,y,Rd"}',
                description="Design flexural buckling resistance about the y-y axis",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3), eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_y["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_z: Annotated[
            float,
            symbol(
                id="N_b_z_Rd",
                glyph='N_{"b,z,Rd"}',
                description="Design flexural buckling resistance about the z-z axis",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3), eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_z["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_t: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph='N_{"b,T,Rd"}',
                description="Design pure torsional buckling resistance (reference)",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) and 6.3.1.4; uncoupled reference",
            ),
        ] = (
            torsional_buckling["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_tf: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph='N_{"b,TF,Rd"}',
                description="Design torsional-flexural buckling resistance (coupled z-z and torsion)",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) and 6.3.1.4, eq. (6.47) / (6.48)",
            ),
        ] = (
            torsional_flexural["reduction_factor"]
            * eff["effective_area"]
            * eff["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph='N_{"b,Rd"}',
                description="Governing design concentric buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 and 6.3.1.4; min(N_b,y,Rd, N_b,z,Rd, N_b,TF,Rd)",
            ),
        ] = min(
            buckling_resistance_y,
            buckling_resistance_z,
            buckling_resistance_tf,
        )

    return {
        "compression_resistance": compression_resistance,
        "buckling_resistance": buckling_resistance,
        "buckling_resistance_y": buckling_resistance_y,
        "buckling_resistance_z": buckling_resistance_z,
        "buckling_resistance_t": buckling_resistance_t,
        "buckling_resistance_tf": buckling_resistance_tf,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "elastic_critical_force_z": elastic_critical_force_z,
        "slenderness_z": slenderness_z,
        "auxiliary_factor_z": buckling_z["auxiliary_factor"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "polar_radius_of_gyration": polar_radius_of_gyration,
        "elastic_critical_force_t": elastic_critical_force_t,
        "slenderness_t": slenderness_t,
        "auxiliary_factor_t": torsional_buckling["auxiliary_factor"],
        "reduction_factor_t": torsional_buckling["reduction_factor"],
        "monosymmetry_coupling_factor": monosymmetry_coupling_factor,
        "tf_discriminant": tf_discriminant,
        "elastic_critical_force_tf": elastic_critical_force_tf,
        "slenderness_tf": slenderness_tf,
        "auxiliary_factor_tf": torsional_flexural["auxiliary_factor"],
        "reduction_factor_tf": torsional_flexural["reduction_factor"],
        "governing_yield_strength": eff["governing_yield_strength"],
        "section_class": eff["section_class"],
        "is_class_one": eff["is_class_one"],
        "is_class_two": eff["is_class_two"],
        "is_class_three": eff["is_class_three"],
        "is_class_four": eff["is_class_four"],
        "cross_section_area": eff["cross_section_area"],
        "effective_area": eff["effective_area"],
        "area_reduction_factor": eff["area_reduction_factor"],
        "mass_per_metre_length": eff["mass_per_metre_length"],
        "shear_modulus": eff["shear_modulus"],
        "centroid_distance_from_flange": eff["centroid_distance_from_flange"],
        "centroid_to_shear_centre_distance": eff["centroid_to_shear_centre_distance"],
        "effective_centroid_distance_from_flange": eff[
            "effective_centroid_distance_from_flange"
        ],
        "centroid_shift_z": eff["centroid_shift_z"],
        "second_moment_of_area_about_y_axis": eff[
            "second_moment_of_area_about_y_axis"
        ],
        "second_moment_of_area_about_z_axis": eff[
            "second_moment_of_area_about_z_axis"
        ],
        "radius_of_gyration_about_y_axis": eff["radius_of_gyration_about_y_axis"],
        "radius_of_gyration_about_z_axis": eff["radius_of_gyration_about_z_axis"],
        "warping_constant": eff["warping_constant"],
        "torsional_constant": eff["torsional_constant"],
    }
