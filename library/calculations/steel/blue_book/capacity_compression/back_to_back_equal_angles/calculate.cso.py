"""Cross-section compression resistance and member buckling capacity for back-to-back equal leg angles."""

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
    calculate as perry_robertson_buckling,
)
from _cso_bindings.steel.blue_book.effective_compression.back_to_back_equal_angles.calculate import (
    calculate as effective_compression_properties,
)
from _cso_bindings.steel.blue_book.sections.equal_leg_angle.calculate import (
    calculate as single_angle_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-back-to-back-equal-angles-capacity-compression",
    title="Blue Book: Back-to-back equal angles compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/44-pure-compression-section-capacity-hot-formed-back-to-back-equal-angles-wsw52579a78.json",
        "ogSourceId": "wsw52579a78",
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
    ] = 65.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 7.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 9.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 4.5,
    angle_spacing: Annotated[
        float, symbol(glyph="s_{t}", description="Space between angles", unit="mm")
    ] = 0.0,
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
    buckling_length_x: Annotated[
        float,
        symbol(
            glyph="L_{cr,x}",
            description="Buckling length about horizontal axis x-x",
            unit="mm",
        ),
    ] = 1000.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph="L_{cr,y}",
            description="Buckling length about vertical symmetry axis y-y",
            unit="mm",
        ),
    ] = 1000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Torsional buckling length (retained for interface parity; warping constant I_w is conservatively neglected)",
            unit="mm",
        ),
    ] = 1000.0,
) -> CalculationResults:
    assert side_length > 0, "Side length must be positive"
    assert thickness > 0, "Section thickness must be positive"
    assert thickness < side_length, "Section thickness must be less than side length"
    assert thickness <= 150.0, "Section thickness must not exceed 150 mm"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert toe_radius >= 0, "Toe radius must be non-negative"
    assert toe_radius <= thickness, "Toe radius must not exceed section thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert angle_spacing >= 0, "Space between angles must be non-negative"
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
    assert buckling_length_x > 0, "Buckling length about x-x axis must be positive"
    assert buckling_length_y > 0, "Buckling length about y-y axis must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section design compression resistance and member buckling "
            "resistance (flexural x-x, flexural y-y, and coupled "
            "torsional-flexural TF) under uniform concentric axial compression "
            "for two hot-rolled equal leg angles arranged back-to-back "
            "(T-configuration, horizontal legs at top, vertical legs pointing "
            "down separated by gusset gap s_t >= 0) per BS EN 1993-1-1 "
            "Cl. 6.2.4, Cl. 6.3.1.1-6.3.1.4, and Cl. 6.4.4 / Table 6.9, BS EN "
            "1993-1-5 Cl. 4.4(2) and Table 4.2, and SCI P363 (Blue Book). "
            "Default inputs match frozen fixture #44 (wsw52579a78): 2 x 65 x "
            "65 x 7, r_root = 9 mm, r_toe = 4.5 mm, s_t = 0 mm, S355 (EN "
            "10025-2), gamma_M0 = 1.0, gamma_M1 = 1.0, and L_cr,x = L_cr,y = "
            "L_cr,t = 1000 mm. Axis convention matches fixtures #27, #35, and "
            "#44: x-x is the horizontal centroidal axis parallel to the "
            "outstanding horizontal flanges (corresponding to EN 1993-1-1 y-y) "
            "and y-y is the vertical axis of symmetry through the gap "
            "(corresponding to EN 1993-1-1 z-z). Composes "
            "steel/blue_book/effective_compression/back_to_back_equal_angles "
            "once (binding effective_section, qualifier es) for gross compound "
            "properties, thickness-stepped yield strength, Table 5.2 "
            "classification, and effective area A_eff; "
            "steel/blue_book/sections/equal_leg_angle once (binding "
            "single_angle, qualifier sa) for the single-angle St Venant "
            "torsional constant I_T and minor principal radius of gyration "
            "K_vv; and shared/en1993/buckling/perry_robertson three times for "
            "x-x flexural (buckling_x, bx), y-y flexural (buckling_y, by), and "
            "TF buckling (buckling_tf, bt). Buckling "
            "imperfection factor alpha_b = 0.49 follows BS EN 1993-1-1 "
            "Tables 6.1 and 6.2 curve c for compound/T-type back-to-back "
            "sections, matching fixture #44 and SCI P363 (as distinct from "
            "curve b, alpha = 0.34, for a single rolled angle). Per "
            "Cl. 6.3.1.4(3), torsional-flexural buckling uses the imperfection "
            "factor for the EN 1993-1-1 z-z axis (here y-y), also curve c "
            "(0.49). Non-dimensional slendernesses lambda_x, lambda_y, and "
            "lambda_TF are evaluated from sqrt(A_eff * f_y / N_cr) per "
            "Eqs. (6.50) and (6.52) with no double reduction of A_eff (where "
            "A_eff = A_t for Class 3 and is reduced across all four legs for "
            "Class 4). Because the section is monosymmetric about y-y, flexural "
            "buckling about x-x is uncoupled, while flexural buckling about "
            "y-y (deflection perpendicular to y-y) couples with torsion T. The "
            "pair St Venant torsional constant is taken as I_T,pair = 2 I_T "
            "(sum of the two intermittently connected angles; conservative "
            "when s_t = 0 compared with continuous seam welding), and the small "
            "warping constant I_w is conservatively neglected (I_w = 0). Input "
            "L_cr,t is retained for interface parity although no warping term "
            "enters N_cr,T; the closed-form coupled equation assumes matching "
            "pin-ended flexural and torsional boundary conditions "
            "(L_cr,y = L_cr,t). In fixture #27, C_y is measured upward from the "
            "bottom stem toe to the centroid, so c_back = h_t - C_y is the "
            "distance from the top outer flange face to the centroid; under the "
            "thin-walled T-section idealisation the shear centre lies on y-y at "
            "the flange mid-plane (t_t / 2 from the top outer flange face), "
            "giving eccentricity z_0 = |c_back - t_t / 2| along y-y (and "
            "x_0 = 0). Closely spaced built-up member requirement (BS EN "
            "1993-1-1 Cl. 6.4.4 / Table 6.9): N_b,y,Rd and N_b,TF,Rd ignore "
            "shear deformation only when bolted or welded interconnections are "
            "spaced at most s_conn,max = 15 K_vv (where i_min = K_vv is the "
            "minor principal radius of gyration of one angle) with packing "
            "thickness s_t <= 3 t_t; otherwise laced or battened built-up "
            "member checks per Cl. 6.4.2-6.4.3 govern. Class 4 centroid-shift "
            "note: when Class 4, effective_compression deducts an equal toe "
            "strip b_lost = h_t (1 - rho) from all four legs (two horizontal "
            "flange legs losing 2 b_lost t_t centred at t_t / 2 from the top "
            "outer face, and two vertical stem legs losing 2 b_lost t_t centred "
            "at h_t - b_lost / 2 from the top outer face). This reduction stays "
            "symmetric about y-y but shifts the effective centroid along y-y "
            "toward the top flange, introducing an additional bending moment "
            "Delta M_x = N_Ed e_N about x-x per Cl. 6.2.4(3) that must be "
            "checked separately per Cl. 6.2.9.3 / 6.3.3. Intentional "
            "differences versus fixture #44: (1) adds the coupled "
            "torsional-flexural buckling check (I_T,pair, c_back, z_0, i_0^2, "
            "N_cr,T, beta_TF, D_TF, N_cr,TF, lambda_TF, N_b,TF,Rd, plus "
            "interface-parity input L_cr,t), omitted in fixture #44, which "
            "frequently governs slender double-angle pairs; (2) adds governing "
            "member buckling resistance "
            "N_b,Rd = min(N_b,x,Rd, N_b,y,Rd, N_b,TF,Rd) and the Table 6.9 "
            "maximum interconnection spacing s_conn,max = 15 K_vv; "
            "(3) inherits upstream fixes from #27 and #35, including the exact "
            "circular-spandrel factor gamma_yy,local = 1/3 - pi/16 - "
            "1/(9*(4 - pi)) replacing pi/16 - 4/(9*pi) (slightly shifting "
            "I_root, I_toes, I_xx, I_yy, K_x, K_y, S_xx, S_yy, N_cr,x, N_cr,y, "
            "and the resulting flexural buckling resistances), typed "
            "SteelGrade/En10025Part inputs with thickness-stepped EN "
            "10025-2/-3/-4 yield strengths, 0/1 integer class indicators "
            "replacing booleans, renamed rho and lambda_ht glyphs, and BS EN "
            "1993-1-5 Table 4.2 citation on k_sigma; (4) consolidates duplicate "
            "alpha_x = alpha_y = 0.49 inputs into alpha_b = 0.49 and evaluates "
            "Phi, chi_0, and chi via perry_robertson (setting chi = 1.0 for "
            "lambda-bar <= 0.2 per Cl. 6.3.1.2(4)); and (5) clarifies "
            "gamma_M0/gamma_M1 descriptions, completes blank descriptions and "
            "units (empty unit for dimensionless quantities), and adds leading "
            "input precondition guards. Pure concentric axial compression only; "
            "excludes Class 4 centroid-shift bending moments, combined "
            "axial-bending interaction, shear, connection/pack detailing, and "
            "independent engineering approval."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic back-to-back equal leg angles showing overall breadth "
            "b_total, leg length h_t, thickness t_t, root radius r_root (r_1), "
            "toe radius r_toe (r_2), gap s_t, single-angle centroid coordinates "
            "C_x and C_y, centroid offset d_x, and compound axes x-x and y-y."
        ),
        alt=(
            "Schematic pair of equal leg angles arranged back-to-back in a T "
            "shape with horizontal legs along the top and vertical legs pointing "
            "down separated by gap s_t, showing overall breadth b_total, side "
            "length h_t, thickness t_t, root radius r_root, toe radius r_toe, "
            "single-angle centroid distances C_x and C_y from the outer toes, "
            "horizontal offset d_x from the symmetry axis, horizontal centroidal "
            "axis x-x, and vertical symmetry axis y-y."
        ),
    )

    effective_section = effective_compression_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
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
                description="Design resistance of cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10) / (6.11)",
            ),
        ] = (
            effective_section["effective_area"] * effective_section["governing_yield_strength"]
        ) / (gamma_m0 * 1000.0)

    with document_section(
        id="buckling-curve",
        title="Member buckling imperfection factor",
    ):
        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_b",
                glyph="alpha_{b}",
                description="Imperfection factor (curve c for compound back-to-back equal angles)",
                unit="",
                comment="BS EN 1993-1-1 Tables 6.1 and 6.2; SCI P363",
            ),
        ] = 0.49

    with document_section(
        id="buckling-x",
        title="Flexural buckling about horizontal axis (x-x)",
    ):
        elastic_critical_force_x: Annotated[
            float,
            symbol(
                id="N_cr_x",
                glyph="N_{cr,x}",
                description="Elastic critical flexural buckling force about horizontal axis x-x",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 / 6.3.1.3; x-x corresponds to EN 1993-1-1 y-y",
            ),
        ] = (
            math.pi**2 * young_modulus * effective_section["second_moment_of_area_xx"]
        ) / (buckling_length_x**2)

        slenderness_x: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="lambda_{x}",
                description="Non-dimensional slenderness for flexural buckling about x-x axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)",
            ),
        ] = math.sqrt(
            (effective_section["effective_area"] * effective_section["governing_yield_strength"])
            / elastic_critical_force_x
        )

    buckling_x = perry_robertson_buckling(
        slenderness=slenderness_x,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-y",
        title="Flexural buckling about vertical symmetry axis (y-y)",
    ):
        elastic_critical_force_y: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph="N_{cr,y}",
                description="Elastic critical flexural buckling force about vertical symmetry axis y-y",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 / 6.3.1.3; y-y corresponds to EN 1993-1-1 z-z",
            ),
        ] = (
            math.pi**2 * young_modulus * effective_section["second_moment_of_area_yy"]
        ) / (buckling_length_y**2)

        slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_y",
                glyph="lambda_{y}",
                description="Non-dimensional slenderness for flexural buckling about y-y axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)",
            ),
        ] = math.sqrt(
            (effective_section["effective_area"] * effective_section["governing_yield_strength"])
            / elastic_critical_force_y
        )

    buckling_y = perry_robertson_buckling(
        slenderness=slenderness_y,
        imperfection_factor=imperfection_factor,
    )

    single_angle = single_angle_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )

    with document_section(
        id="buckling-torsional-flexural",
        title="Torsional-flexural buckling (TF)",
    ):
        pair_torsional_constant: Annotated[
            float,
            symbol(
                id="I_T_pair",
                glyph='I_{T,"pair"}',
                description="Combined St Venant torsional constant of the two angles",
                unit="mm^4",
                comment="Sum of two individual angle I_T values; warping constant I_w = 0 neglected",
            ),
        ] = 2.0 * single_angle["torsional_constant"]

        centroid_from_flange_back: Annotated[
            float,
            symbol(
                id="c_back",
                glyph='c_{"back"}',
                description="Distance from top outer flange face to compound centroid",
                unit="mm",
                comment="C_y is measured upward from bottom stem toe",
            ),
        ] = side_length - effective_section["single_angle_centroid_y"]

        shear_centre_eccentricity: Annotated[
            float,
            symbol(
                id="z_0",
                glyph="z_{0}",
                description="Distance along symmetry axis y-y between centroid and shear centre",
                unit="mm",
                comment="Thin-walled shear centre taken at flange mid-plane t_t / 2 from top outer face",
            ),
        ] = abs(centroid_from_flange_back - thickness / 2.0)

        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about the shear centre",
                unit="mm^2",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; x_0 = 0 by symmetry about y-y",
            ),
        ] = (
            effective_section["radius_of_gyration_xx"] ** 2
            + effective_section["radius_of_gyration_yy"] ** 2
            + shear_centre_eccentricity**2
        )

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical pure torsional buckling force (I_w = 0 neglected)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4",
            ),
        ] = (
            effective_section["shear_modulus"] * pair_torsional_constant
        ) / polar_radius_of_gyration_squared

        monosymmetry_coupling_factor: Annotated[
            float,
            symbol(
                id="beta_TF",
                glyph="beta_{TF}",
                description="Torsional-flexural coupling parameter for monosymmetric section",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; 0 < beta_TF <= 1",
            ),
        ] = 1.0 - (shear_centre_eccentricity**2) / polar_radius_of_gyration_squared

        tf_discriminant: Annotated[
            float,
            symbol(
                id="D_TF",
                glyph="D_{TF}",
                description="Discriminant root in coupled torsional-flexural elastic critical load",
                unit="N",
                comment="Couples y-y flexural mode with torsional mode T",
            ),
        ] = math.sqrt(
            (elastic_critical_force_y - elastic_critical_force_t) ** 2
            + 4.0
            * (1.0 - monosymmetry_coupling_factor)
            * elastic_critical_force_y
            * elastic_critical_force_t
        )

        elastic_critical_force_tf: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph="N_{cr,TF}",
                description="Elastic critical torsional-flexural buckling force",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; N_cr,TF <= min(N_cr,y, N_cr,T)",
            ),
        ] = (
            elastic_critical_force_y + elastic_critical_force_t - tf_discriminant
        ) / (2.0 * monosymmetry_coupling_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="lambda_{TF}",
                description="Non-dimensional slenderness for torsional-flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2) Eq. (6.52); uses y-y curve c per Cl. 6.3.1.4(3)",
            ),
        ] = math.sqrt(
            (effective_section["effective_area"] * effective_section["governing_yield_strength"])
            / elastic_critical_force_tf
        )

    buckling_tf = perry_robertson_buckling(
        slenderness=slenderness_tf,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="buckling-resistances",
        title="Design member buckling resistances",
    ):
        buckling_resistance_x: Annotated[
            float,
            symbol(
                id="N_b_x_Rd",
                glyph="N_{b,x,Rd}",
                description="Design flexural buckling resistance about horizontal axis x-x",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_x["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph="N_{b,y,Rd}",
                description="Design flexural buckling resistance about vertical symmetry axis y-y",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47) / (6.48)",
            ),
        ] = (
            buckling_y["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        buckling_resistance_tf: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph="N_{b,TF,Rd}",
                description="Design torsional-flexural buckling resistance",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) / 6.3.1.4",
            ),
        ] = (
            buckling_tf["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
        ) / (gamma_m1 * 1000.0)

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 / 6.3.1.4; minimum of x-x, y-y, and TF",
            ),
        ] = min(buckling_resistance_x, buckling_resistance_y, buckling_resistance_tf)

    with document_section(
        id="interconnection-spacing",
        title="Closely spaced built-up member detailing",
    ):
        max_interconnection_spacing: Annotated[
            float,
            symbol(
                id="s_conn_max",
                glyph='s_{"conn,max"}',
                description="Maximum spacing of bolted or welded interconnections (15 i_min)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.4.4 / Table 6.9; i_min = K_vv, valid for s_t <= 3 t_t",
            ),
        ] = 15.0 * single_angle["radius_of_gyration_vv"]

    return {
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_x": elastic_critical_force_x,
        "slenderness_x": slenderness_x,
        "auxiliary_factor_x": buckling_x["auxiliary_factor"],
        "unclamped_reduction_factor_x": buckling_x["unclamped_reduction_factor"],
        "reduction_factor_x": buckling_x["reduction_factor"],
        "buckling_resistance_x": buckling_resistance_x,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "unclamped_reduction_factor_y": buckling_y["unclamped_reduction_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "single_angle_torsional_constant": single_angle["torsional_constant"],
        "pair_torsional_constant": pair_torsional_constant,
        "centroid_from_flange_back": centroid_from_flange_back,
        "shear_centre_eccentricity": shear_centre_eccentricity,
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "elastic_critical_force_t": elastic_critical_force_t,
        "monosymmetry_coupling_factor": monosymmetry_coupling_factor,
        "tf_discriminant": tf_discriminant,
        "elastic_critical_force_tf": elastic_critical_force_tf,
        "slenderness_tf": slenderness_tf,
        "auxiliary_factor_tf": buckling_tf["auxiliary_factor"],
        "unclamped_reduction_factor_tf": buckling_tf["unclamped_reduction_factor"],
        "reduction_factor_tf": buckling_tf["reduction_factor"],
        "buckling_resistance_tf": buckling_resistance_tf,
        "governing_buckling_resistance": governing_buckling_resistance,
        "single_angle_radius_of_gyration_vv": single_angle["radius_of_gyration_vv"],
        "max_interconnection_spacing": max_interconnection_spacing,
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "epsilon": effective_section["epsilon"],
        "section_class": effective_section["section_class"],
        "is_class_four": effective_section["is_class_four"],
        "shear_modulus": effective_section["shear_modulus"],
        "cross_section_area": effective_section["cross_section_area"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "mass_per_metre_length": effective_section["mass_per_metre_length"],
        "overall_breadth": effective_section["overall_breadth"],
        "single_angle_centroid_y": effective_section["single_angle_centroid_y"],
        "second_moment_of_area_xx": effective_section["second_moment_of_area_xx"],
        "second_moment_of_area_yy": effective_section["second_moment_of_area_yy"],
        "radius_of_gyration_xx": effective_section["radius_of_gyration_xx"],
        "radius_of_gyration_yy": effective_section["radius_of_gyration_yy"],
    }
