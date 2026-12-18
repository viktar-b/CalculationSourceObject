"""Cross-section compression resistance and member buckling capacity for back-to-back equal leg angles."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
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
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_x",
            "buckling_resistance_y",
            "buckling_resistance_tf",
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
    side_length: Annotated[
        float,
        symbol(glyph="h_{t}", description="Side length", unit="mm"),
        bounds(gt=0),
    ] = 65.0,
    thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Section thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 7.0,
    root_radius: Annotated[
        float,
        symbol(glyph="r_{root}", description="Root radius", unit="mm"),
        bounds(ge=0),
    ] = 9.0,
    toe_radius: Annotated[
        float,
        symbol(glyph="r_{toe}", description="Toe radius", unit="mm"),
        bounds(ge=0),
    ] = 4.5,
    angle_spacing: Annotated[
        float,
        symbol(
            glyph="s_{t}",
            description="Space between angles",
            unit="mm",
            comment="Closely spaced detailing limit: s_t <= 3 t_t",
        ),
        bounds(ge=0),
    ] = 0.0,
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2"),
        bounds(gt=0),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(glyph="nu_{t}", description="Poisson's ratio", unit=""),
        bounds(gt=-1.0, lt=0.5),
    ] = 0.3,
    density: Annotated[
        float,
        symbol(glyph="rho_{t}", description="Density", unit="kg/m^3"),
        bounds(gt=0),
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
        bounds(gt=0),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
        bounds(gt=0),
    ] = 1.0,
    buckling_length_x: Annotated[
        float,
        symbol(
            glyph="L_{cr,x}",
            description="Buckling length about horizontal axis x-x",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph="L_{cr,y}",
            description="Buckling length about vertical symmetry axis y-y",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Torsional buckling length (unused because warping constant I_w is conservatively neglected)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
) -> CalculationResults:
    assert thickness < side_length, "Section thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed section thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert angle_spacing <= 3.0 * thickness, (
        "Packing thickness must not exceed 3 * t_t for this closely spaced check (use EN 1993-1-1 Cl. 6.4.2-6.4.3 otherwise)"
    )
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Back-to-back equal leg angles with b_total, h_t, t_t, r_root = r_1, "
            "r_toe = r_2, C_x, C_y, d_x, and gap s_t (drawn for s_t > 0). "
            "Filled C and open circles mark the compound and single-angle centroids, "
            "with horizontal axis x-x and vertical symmetry axis y-y."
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
    text(
        id="scope",
        content=(
            "Checks concentric compression of two back-to-back equal leg angles "
            "to BS EN 1993-1-1 Cl. 6.2.4, 6.3.1.1 to 6.3.1.4, 6.4.4, and SCI P363.\n\n"
            "- Compound x-x matches EN 1993-1-1 y-y, and symmetry axis y-y matches z-z.\n"
            "- Curve c (α_b = 0.49) governs x-x, y-y, and coupled y-y torsional-flexural modes.\n"
            "- Warping I_w = 0 leaves L_cr,t unused. N_cr,TF assumes pinned modes with L_cr,y = L_cr,t.\n"
            "- Neglects shear deformation only for spacing within s_conn,max = 15 K_vv (Table 6.9) and s_t ≤ 3 t_t.\n"
            "- Excludes Class 4 e_N,x moment ΔM_Ed,x (Cl. 6.2.9.3 and 6.3.3), interconnection shear, bending, and shear."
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
        centroid_shift_x: Annotated[
            float,
            symbol(
                id="e_N_x",
                glyph="e_{N,x}",
                description="Effective centroid shift along y-y axis (Class 4)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4); shift of x-x axis toward outer horizontal-leg backs (0 for Class 3)",
            ),
        ] = effective_section["centroid_shift_x"]

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design concentric resistance of cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10)-(6.11); Cl. 6.2.4(4), excludes Class 4 Delta M_Ed,x = N_Ed * e_N,x",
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
                glyph="bar(lambda)_{x}",
                description="Non-dimensional slenderness for flexural buckling about x-x axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)-(6.51)",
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
                glyph="bar(lambda)_{y}",
                description="Non-dimensional slenderness for flexural buckling about y-y axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)-(6.51)",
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
                comment="Thin-walled shear centre at flange mid-plane t_t / 2 from top outer face (= y_0 in sheet x-y axes)",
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
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; N_cr,TF <= min(N_cr,y, N_cr,T); assumes L_cr,y = L_cr,t",
            ),
        ] = (
            elastic_critical_force_y + elastic_critical_force_t - tf_discriminant
        ) / (2.0 * monosymmetry_coupling_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="bar(lambda)_{TF}",
                description="Non-dimensional slenderness for torsional-flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2) Eq. (6.52)-(6.53); uses y-y curve c per Cl. 6.3.1.4(3)",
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
                description="Design concentric flexural buckling resistance about horizontal axis x-x",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47)-(6.48); Cl. 6.3.1.1(4), excludes Class 4 Delta M_Ed,x = N_Ed * e_N,x",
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
                description="Design concentric flexural buckling resistance about vertical symmetry axis y-y",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3) Eq. (6.47)-(6.48); Cl. 6.3.1.1(4), excludes Class 4 Delta M_Ed,x = N_Ed * e_N,x",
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
                description="Design concentric torsional-flexural buckling resistance",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3)-(4) / 6.3.1.4; excludes Class 4 Delta M_Ed,x = N_Ed * e_N,x",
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
                description="Governing design concentric buckling resistance of compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(4) / 6.3.1.4; min(x-x, y-y, TF); excludes Class 4 Delta M_Ed,x = N_Ed * e_N,x",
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
                comment="BS EN 1993-1-1 Cl. 6.4.4 / Table 6.9 (i_min = K_vv); s_t <= 3 t_t is supplementary detailing practice",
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
        "centroid_shift_x": centroid_shift_x,
        "mass_per_metre_length": effective_section["mass_per_metre_length"],
        "overall_breadth": effective_section["overall_breadth"],
        "single_angle_centroid_y": effective_section["single_angle_centroid_y"],
        "second_moment_of_area_xx": effective_section["second_moment_of_area_xx"],
        "second_moment_of_area_yy": effective_section["second_moment_of_area_yy"],
        "radius_of_gyration_xx": effective_section["radius_of_gyration_xx"],
        "radius_of_gyration_yy": effective_section["radius_of_gyration_yy"],
    }
