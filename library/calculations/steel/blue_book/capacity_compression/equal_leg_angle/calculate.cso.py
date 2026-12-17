"""Cross-section compression resistance and member buckling capacity for a hot-formed equal leg angle."""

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
from _cso_bindings.steel.blue_book.effective_compression.equal_leg_angle.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-equal-leg-angle-capacity-compression",
    title="Blue Book: Equal leg angle compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/42-pure-compression-section-capacity-hot-formed-equal-leg-angles-wsw464a1fa7.json",
        "ogSourceId": "wsw464a1fa7",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    side_length: Annotated[
        float, symbol(glyph="h_{t}", description="Side length", unit="mm")
    ] = 200.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Leg thickness", unit="mm")
    ] = 24.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 18.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 9.0,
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
            description="Partial factor for resistance of cross-sections",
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
            description="Buckling length about geometric axis y-y parallel to leg (reference only when restrained against buckling about v-v)",
            unit="mm",
        ),
    ] = 1000.0,
    buckling_length_u: Annotated[
        float,
        symbol(
            glyph="L_{cr,u}",
            description="Buckling length about major principal axis u-u (axis of symmetry)",
            unit="mm",
        ),
    ] = 1000.0,
    buckling_length_v: Annotated[
        float,
        symbol(
            glyph="L_{cr,v}",
            description="Buckling length about minor principal axis v-v",
            unit="mm",
        ),
    ] = 1000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Torsional buckling length (retained for interface parity; warping constant I_w is taken as zero for an equal leg angle)",
            unit="mm",
        ),
    ] = 1000.0,
) -> CalculationResults:
    assert side_length > 0, "Side length must be positive"
    assert thickness > 0, "Leg thickness must be positive"
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert thickness <= 150.0, "Leg thickness must not exceed 150 mm"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert toe_radius >= 0, "Toe radius must be non-negative"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert (
        -1.0 < poisson_ratio < 0.5
    ), "Poisson's ratio must lie strictly between -1 and 0.5"
    assert density > 0, "Density must be positive"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and thickness > 120.0
    ), "EN 10025-4 S420M/S460M yield strengths cover thicknesses up to 120 mm"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert buckling_length_y > 0, "Buckling length about y-y axis must be positive"
    assert buckling_length_u > 0, "Buckling length about u-u axis must be positive"
    assert buckling_length_v > 0, "Buckling length about v-v axis must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section design compression resistance and member buckling "
            "resistance under uniform concentric axial compression for a "
            "hot-formed equal leg angle (BS EN 10056-1) per BS EN 1993-1-1 "
            "Cl. 6.2.4 (eqs. 6.10 and 6.11) and Cl. 6.3.1.1-6.3.1.4 "
            "(eqs. 6.47-6.53, Tables 6.1 and 6.2), BS EN 1993-1-5 Cl. 4.4(2), "
            "NCCI SN001a, and SCI P363 (Blue Book), based on frozen fixture #42 "
            "(wsw464a1fa7; default 200 x 200 x 24 in S275 under EN 10025-2, "
            "r_root = r_1 = 18 mm, r_toe = r_2 = 9 mm, gamma_M0 = gamma_M1 = 1.0, "
            "and buckling lengths L_cr = 1000 mm). Gross section properties, "
            "thickness-stepped nominal yield strength f_y, Table 5.2 (sheet 3) "
            "classification (Class 3 or 4 only), and effective area A_eff "
            "(equal to gross A_t for Class 3 and reduced for Class 4) are "
            "composed once via steel/blue_book/effective_compression/equal_leg_angle "
            "(call effective_section). Perry-Robertson reduction factors chi "
            "are composed via shared/en1993/buckling/perry_robertson for minor "
            "principal axis flexural buckling v-v (buckling_v), major principal "
            "axis flexural buckling u-u (buckling_u), torsional-flexural buckling "
            "TF (buckling_tf), and geometric-axis restrained reference buckling "
            "y-y (buckling_y), capping chi = 1.0 for non-dimensional slenderness "
            "<= 0.2 per Cl. 6.3.1.2(4) and chi <= 1.0. Per BS EN 1993-1-1 "
            "Table 6.2, L-sections use buckling curve b (alpha = 0.34) for all "
            "steel grades and all axes, and for torsional-flexural buckling per "
            "Cl. 6.3.1.4(3). Subscript qualifiers: c denotes cross-section "
            "compression, b denotes member buckling, cr denotes elastic critical "
            "force or buckling length, Rd denotes design resistance, vv and uu "
            "denote minor and major principal axes, yy denotes the leg-parallel "
            "geometric axis, T denotes pure torsion about the shear centre, TF "
            "denotes coupled torsional-flexural buckling, and 0 denotes quantities "
            "referenced to the shear centre. Both N_Ed <= N_c,Rd (Cl. 6.2.4) and "
            "N_Ed <= N_b,Rd (Cl. 6.3.1.1) must be satisfied independently. "
            "Because an equal leg angle is monosymmetric about the major principal "
            "axis u-u (passing at 45 degrees through the sharp outer heel at "
            "(0, 0) and the centroid at (c_t, c_t)), the shear centre sits at the "
            "intersection of the two leg centrelines (t_t/2, t_t/2), giving "
            "shear-centre offset u_0 = (c_t - t_t/2)*sqrt(2) along u-u (v_0 = 0) "
            "and squared polar radius of gyration i_0^2 = K_uu^2 + K_vv^2 + u_0^2 "
            "(note K_uu^2 + K_vv^2 = 2*K_yy^2). Primary warping stiffness is "
            "negligible for an equal leg angle (I_w is taken as zero), so "
            "N_cr,T = G_t*I_T/i_0^2 does not depend on L_cr,t (retained as a "
            "positive input for parity with fixture #42). Bending about the "
            "symmetry axis u-u (deflection along v, N_cr,u) couples with torsion "
            "about the shear centre per NCCI SN001a with beta_TF = 1 - u_0^2/i_0^2 "
            "(assuming pinned, fork-restrained ends with matching torsional "
            "buckling length), while flexural buckling about v-v (deflection "
            "along u) remains uncoupled. Because 0 < beta_TF < 1 gives "
            "N_cr,TF < min(N_cr,u, N_cr,T), the governing unrestrained member "
            "buckling resistance is N_b,Rd = min(N_b,u,Rd, N_b,v,Rd, N_b,TF,Rd). "
            "Intentional differences versus fixture #42: "
            "(1) added minor principal axis v-v and major principal axis u-u "
            "flexural buckling checks with inputs L_cr,u and L_cr,v defaulting "
            "to 1000 mm matching L_cr,y; fixture #42 checked only the "
            "non-principal geometric axis y-y (I_yy ~ 3331 cm^4 versus governing "
            "I_vv ~ 1378 cm^4, 2.4 times smaller), which is unconservative for an "
            "unrestrained strut, and labelled N_b,y,Rd directly as N_b,Rd without "
            "taking the minimum across modes (N_b,y,Rd is retained strictly as a "
            "reference for members continuously restrained against buckling about "
            "v-v and is excluded from N_b,Rd); "
            "(2) added the shear-centre offset u_0^2 to i_0^2 (fixture #42 used "
            "2*K_yy^2 only, overstating N_cr,T) and added coupled "
            "torsional-flexural buckling N_cr,TF and N_b,TF,Rd (omitted in "
            "fixture #42); "
            "(3) removed the Class 4 double-reduction bug in non-dimensional "
            "slenderness (fixture #42 multiplied A_eff*f_y/N_cr,y by "
            "Delta_a,reduction = A_eff/A_t when Class 4; this sheet evaluates "
            "sqrt(A_eff*f_y/N_cr) directly per BS EN 1993-1-1 eqs. (6.50) and "
            "(6.52) because A_eff is already reduced); "
            "(4) inherited the four gross-section fixes from "
            "sections/equal_leg_angle (fixture #26: exact circular-spandrel "
            "factor gamma_yy,local, negated local spandrel term in I_xy,toes, "
            "and corrected extreme-fibre distances in S_uu and S_vv, slightly "
            "updating I_yy, I_uu, I_vv, K_yy, K_uu, K_vv, N_cr and buckling "
            "resistances while leaving A_t, c_t, I_T, A_eff and N_c,Rd unchanged) "
            "and the effective_compression/equal_leg_angle fixes (typed "
            "SteelGrade and En10025Part inputs replacing unstepped S420 and -1 "
            "fallback, 0/1 integer class indicators, and rho <= 1.0 clamping); "
            "(5) fixed the 'Geometru Input' section-title typo, the "
            "'BS EN 1993-1-4 Table 4.2' citation typo on k_sigma (corrected to "
            "BS EN 1993-1-5 Table 4.2 upstream), and the gamma_M1 description "
            "(from resistance of cross-sections to resistance of members to "
            "instability assessed by member checks), fixed alpha_buckling = 0.34 "
            "as a Table 6.2 code constant, completed all blank descriptions, "
            "normalized dimensionless units from '-' to '', and added leading "
            "input guards. "
            "Scope caveats: (a) BS EN 1993-1-1 Annex BB.1.2 effective slenderness "
            "rules for angles connected through one leg in triangulated trusses "
            "are not applied automatically (a concentrically loaded, pin-ended "
            "member is assumed); (b) for Class 4 angles, the centroid shift e_N "
            "of the effective cross-section along u-u induces an additional "
            "bending moment N_Ed*e_N requiring combined axial-bending verification "
            "per BS EN 1993-1-1 Cl. 6.2.4, 6.2.9.3 and 6.3.3, which is not "
            "evaluated here; and (c) this sheet covers uniform axial compression "
            "only and does not replace independent numerical verification, "
            "connection design, or human engineering approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic equal leg angle showing leg length h_t, thickness t_t, "
            "root radius r_root (r_1), toe radius r_toe (r_2), centroid "
            "distance c_t, orthogonal axes y-y and z-z, and principal axes "
            "u-u and v-v."
        ),
        alt=(
            "Schematic equal leg angle cross-section with sharp outer heel at "
            "bottom-left, equal legs of length h_t and thickness t_t, inner "
            "root fillet r_root, rounded inner toes r_toe, centroid distance "
            "c_t from both outer faces, horizontal axis y, vertical axis z, "
            "major principal axis u along the 45-degree symmetry line, and "
            "minor principal axis v perpendicular to u."
        ),
    )

    effective_section = effective_compression(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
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
                description=(
                    "Design resistance of cross-section for uniform compression "
                    "(BS EN 1993-1-1 Cl. 6.2.4, eqs. 6.10 and 6.11)"
                ),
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
                id="alpha_buckling",
                glyph='alpha_{"buckling"}',
                description=(
                    "Imperfection factor for L-sections, buckling curve b for "
                    "all steel grades and all modes (BS EN 1993-1-1 Cl. 6.3.1.4(3), "
                    "Tables 6.1 and 6.2)"
                ),
                unit="",
            ),
        ] = 0.34

    with document_section(
        id="minor-principal-axis-buckling",
        title="Minor principal axis flexural buckling (v-v)",
    ):
        elastic_critical_force_v: Annotated[
            float,
            symbol(
                id="N_cr_v",
                glyph="N_{cr,v}",
                description=(
                    "Elastic critical flexural buckling force about minor "
                    "principal axis v-v (BS EN 1993-1-1 Cl. 6.3.1.2)"
                ),
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["second_moment_of_area_vv"]
            / buckling_length_v**2
        )

        slenderness_v: Annotated[
            float,
            symbol(
                id="lambda_vv",
                glyph='lambda_{"vv"}',
                description=(
                    "Non-dimensional slenderness for flexural buckling about "
                    "minor principal axis v-v (BS EN 1993-1-1 Cl. 6.3.1.3, eq. 6.50)"
                ),
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_v
        )

    buckling_v = perry_robertson(
        slenderness=slenderness_v,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="major-principal-axis-buckling",
        title="Major principal axis flexural buckling (u-u)",
    ):
        elastic_critical_force_u: Annotated[
            float,
            symbol(
                id="N_cr_u",
                glyph="N_{cr,u}",
                description=(
                    "Elastic critical flexural buckling force about major "
                    "principal axis u-u (BS EN 1993-1-1 Cl. 6.3.1.2)"
                ),
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["second_moment_of_area_uu"]
            / buckling_length_u**2
        )

        slenderness_u: Annotated[
            float,
            symbol(
                id="lambda_uu",
                glyph='lambda_{"uu"}',
                description=(
                    "Non-dimensional slenderness for flexural buckling about "
                    "major principal axis u-u (BS EN 1993-1-1 Cl. 6.3.1.3, eq. 6.50)"
                ),
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_u
        )

    buckling_u = perry_robertson(
        slenderness=slenderness_u,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="torsional-flexural-buckling",
        title="Torsional and torsional-flexural buckling (TF)",
    ):
        shear_centre_offset_u: Annotated[
            float,
            symbol(
                id="u_0",
                glyph="u_{0}",
                description=(
                    "Distance between centroid and shear centre along symmetry "
                    "axis u-u (shear centre at leg-centreline intersection "
                    "(t_t/2, t_t/2); v_0 = 0)"
                ),
                unit="mm",
            ),
        ] = (effective_section["centroid_distance"] - thickness / 2.0) * math.sqrt(2.0)

        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description=(
                    "Squared polar radius of gyration about the shear centre "
                    "(NCCI SN001a)"
                ),
                unit="mm^2",
            ),
        ] = (
            effective_section["radius_of_gyration_uu"] ** 2
            + effective_section["radius_of_gyration_vv"] ** 2
            + shear_centre_offset_u**2
        )

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description=(
                    "Elastic critical torsional buckling force about the shear "
                    "centre with negligible warping constant I_w = 0 (NCCI SN001a)"
                ),
                unit="N",
            ),
        ] = (
            effective_section["shear_modulus"]
            * effective_section["torsional_constant"]
            / polar_radius_of_gyration_squared
        )

        torsional_flexural_factor: Annotated[
            float,
            symbol(
                id="beta_TF",
                glyph="beta_{TF}",
                description=(
                    "Torsional-flexural coupling parameter 1 - u_0^2 / i_0^2 "
                    "for monosymmetric section about u-u (NCCI SN001a)"
                ),
                unit="",
            ),
        ] = 1.0 - shear_centre_offset_u**2 / polar_radius_of_gyration_squared

        torsional_flexural_discriminant_root: Annotated[
            float,
            symbol(
                id="Delta_TF",
                glyph="Delta_{TF}",
                description=(
                    "Square root of the torsional-flexural buckling quadratic "
                    "discriminant coupling u-u flexure and torsion (NCCI SN001a)"
                ),
                unit="N",
            ),
        ] = math.sqrt(
            (elastic_critical_force_u - elastic_critical_force_t) ** 2
            + 4.0
            * (1.0 - torsional_flexural_factor)
            * elastic_critical_force_u
            * elastic_critical_force_t
        )

        elastic_critical_force_tf: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph="N_{cr,TF}",
                description=(
                    "Elastic critical torsional-flexural buckling force coupling "
                    "u-u flexure and torsion (NCCI SN001a)"
                ),
                unit="N",
            ),
        ] = (
            elastic_critical_force_u
            + elastic_critical_force_t
            - torsional_flexural_discriminant_root
        ) / (2.0 * torsional_flexural_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="lambda_{TF}",
                description=(
                    "Non-dimensional slenderness for torsional-flexural buckling "
                    "(BS EN 1993-1-1 Cl. 6.3.1.4, eqs. 6.52 and 6.53)"
                ),
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_tf
        )

    buckling_tf = perry_robertson(
        slenderness=slenderness_tf,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="geometric-axis-buckling-reference",
        title="Geometric axis flexural buckling reference (y-y, restrained)",
    ):
        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph="N_{cr,y}",
                description=(
                    "Elastic critical flexural buckling force about leg-parallel "
                    "geometric axis y-y (reference only when continuously "
                    "restrained against buckling about v-v)"
                ),
                unit="N",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective_section["second_moment_of_area_yy"]
            / buckling_length_y**2
        )

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph="lambda_{yy}",
                description=(
                    "Non-dimensional slenderness about leg-parallel geometric "
                    "axis y-y (reference only; BS EN 1993-1-1 Cl. 6.3.1.3, eq. 6.50)"
                ),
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
        id="member-buckling-resistance",
        title="Member buckling resistances",
    ):
        buckling_resistance_v: Annotated[
            float,
            symbol(
                id="N_b_v_Rd",
                glyph="N_{b,v,Rd}",
                description=(
                    "Design flexural buckling resistance about minor principal "
                    "axis v-v (BS EN 1993-1-1 Cl. 6.3.1.1, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
            ),
        ] = (
            buckling_v["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_u: Annotated[
            float,
            symbol(
                id="N_b_u_Rd",
                glyph="N_{b,u,Rd}",
                description=(
                    "Design flexural buckling resistance about major principal "
                    "axis u-u (BS EN 1993-1-1 Cl. 6.3.1.1, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
            ),
        ] = (
            buckling_u["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        buckling_resistance_tf: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph="N_{b,TF,Rd}",
                description=(
                    "Design torsional-flexural buckling resistance "
                    "(BS EN 1993-1-1 Cl. 6.3.1.4, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
            ),
        ] = (
            buckling_tf["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description=(
                    "Governing unrestrained design buckling resistance, minimum "
                    "of u-u, v-v and TF modes (BS EN 1993-1-1 Cl. 6.3.1.1 and 6.3.1.4)"
                ),
                unit="kN",
            ),
        ] = min(buckling_resistance_u, buckling_resistance_v, buckling_resistance_tf)

        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph="N_{b,y,Rd}",
                description=(
                    "Reference design flexural buckling resistance about "
                    "geometric axis y-y only when continuously restrained against "
                    "buckling about v-v (excluded from unrestrained N_b,Rd)"
                ),
                unit="kN",
            ),
        ] = (
            buckling_y["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

    return {
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "is_class_one": effective_section["is_class_one"],
        "is_class_two": effective_section["is_class_two"],
        "is_class_three": effective_section["is_class_three"],
        "is_class_four": effective_section["is_class_four"],
        "cross_section_area": effective_section["cross_section_area"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "mass_per_metre_length": effective_section["mass_per_metre_length"],
        "centroid_distance": effective_section["centroid_distance"],
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_v": elastic_critical_force_v,
        "slenderness_v": slenderness_v,
        "auxiliary_factor_v": buckling_v["auxiliary_factor"],
        "reduction_factor_v": buckling_v["reduction_factor"],
        "buckling_resistance_v": buckling_resistance_v,
        "elastic_critical_force_u": elastic_critical_force_u,
        "slenderness_u": slenderness_u,
        "auxiliary_factor_u": buckling_u["auxiliary_factor"],
        "reduction_factor_u": buckling_u["reduction_factor"],
        "buckling_resistance_u": buckling_resistance_u,
        "shear_centre_offset_u": shear_centre_offset_u,
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "elastic_critical_force_t": elastic_critical_force_t,
        "torsional_flexural_factor": torsional_flexural_factor,
        "elastic_critical_force_tf": elastic_critical_force_tf,
        "slenderness_tf": slenderness_tf,
        "auxiliary_factor_tf": buckling_tf["auxiliary_factor"],
        "reduction_factor_tf": buckling_tf["reduction_factor"],
        "buckling_resistance_tf": buckling_resistance_tf,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "governing_buckling_resistance": governing_buckling_resistance,
    }
