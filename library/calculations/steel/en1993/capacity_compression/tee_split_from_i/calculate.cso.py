"""Cross-section compression resistance and member buckling capacity for a tee split from an I-section."""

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
    calculate as perry_robertson,
)
from _cso_bindings.steel.en1993.effective_compression.tee_split_from_i.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="en1993-tee-split-from-i-capacity-compression",
    title="EN 1993: Tee split from I-section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_y",
            "buckling_resistance_z",
            "buckling_resistance_tf",
            "buckling_resistance",
        ],
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    section_breadth: Annotated[
        float,
        symbol(glyph="b_{t}", description="Section breadth", unit="mm"),
        bounds(gt=0),
    ] = 253.0,
    section_depth: Annotated[
        float,
        symbol(glyph="h_{t}", description="Section depth", unit="mm"),
        bounds(gt=0),
    ] = 338.9,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Web thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 11.7,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{f}", description="Flange thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 16.2,
    root_radius: Annotated[
        float,
        symbol(glyph="r_{t}", description="Root radius", unit="mm"),
        bounds(ge=0),
    ] = 15.2,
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
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Flexural buckling length about the y-y axis",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 14000.0,
    buckling_length_z: Annotated[
        float,
        symbol(
            glyph='L_{"cr,z"}',
            description="Flexural buckling length about the z-z axis",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 14000.0,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tee split from an I-section with b_t, h_t, t_f, t_w, r_t, "
            "and centroid C at C_y from the outer flange face. "
            "Shear centre S sits on the flange mid-plane, with EN 1993-1-1 axis y-y "
            "parallel to the flange and symmetry axis z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "Checks concentric compression of a rolled tee split from an I-section or H-section "
            "to BS EN 1993-1-1 Cl. 6.2.4 and 6.3.1.1 to 6.3.1.4.\n\n"
            "- Curve c (α = 0.49) applies to all grades, both axes, and torsional modes.\n"
            "- Symmetry axis z-z couples with torsion (Cl. 6.3.1.4; Vlasov), while y-y stays uncoupled.\n"
            "- N_cr,TF assumes pinned, fork-supported ends with L_cr,z = L_cr,t. N_b,T,Rd is a reference outside N_b,Rd.\n"
            "- Excludes Class 4 e_N,z moment ΔM_Ed,y (Cl. 6.2.9.3 and 6.3.3), shear, and connections."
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
                comment="BS EN 1993-1-1 Cl. 6.2.4, eq. (6.10)-(6.11); Cl. 6.2.4(4), excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
                glyph='bar(lambda)_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling about the y-y axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), eq. (6.50)-(6.51); uses A_eff without double reduction",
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
                glyph='bar(lambda)_{"zz"}',
                description="Non-dimensional slenderness for flexural buckling about the z-z axis",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1), eq. (6.50)-(6.51); uses A_eff without double reduction",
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
                comment="Vlasov thin-walled theory; includes shear-centre offset z_0^2",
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
                comment="Vlasov thin-walled theory",
            ),
        ] = math.sqrt(polar_radius_of_gyration_squared)

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph='N_{"cr,T"}',
                description="Elastic critical pure torsional buckling force (reference)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; Vlasov thin-walled theory",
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
                glyph='bar(lambda)_{"T"}',
                description="Non-dimensional slenderness for pure torsional buckling (reference)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2), eq. (6.52)-(6.53)",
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
                comment="Vlasov thin-walled theory; symmetry about z-z (y_0 = 0)",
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
                comment="Vlasov thin-walled theory; couples z-z flexure with torsion",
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
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; Timoshenko / Vlasov; assumes L_cr,z = L_cr,t",
            ),
        ] = (
            elastic_critical_force_z + elastic_critical_force_t - tf_discriminant
        ) / (2.0 * monosymmetry_coupling_factor)

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph='bar(lambda)_{"TF"}',
                description="Non-dimensional slenderness for torsional-flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2), eq. (6.52)-(6.53)",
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
                description="Design concentric flexural buckling resistance about the y-y axis",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3), eq. (6.47)-(6.48); Cl. 6.3.1.1(4), excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
                description="Design concentric flexural buckling resistance about the z-z axis",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3), eq. (6.47)-(6.48); Cl. 6.3.1.1(4), excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
                description="Design concentric pure torsional buckling resistance (reference)",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3)-(4) and 6.3.1.4; uncoupled reference; excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
                description="Design concentric torsional-flexural buckling resistance (coupled z-z and torsion)",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(3)-(4) and 6.3.1.4, eq. (6.47)-(6.48); excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
                comment="BS EN 1993-1-1 Cl. 6.3.1.1(4) and 6.3.1.4; min(N_b,y,Rd, N_b,z,Rd, N_b,TF,Rd); excludes Class 4 Delta M_Ed,y = N_Ed * e_N,z",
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
