"""Cross-section compression resistance and member buckling capacity for a hot-formed equal leg angle."""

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
from _cso_bindings.steel.en1993.effective_compression.equal_leg_angle.calculate import (
    calculate as effective_compression,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="en1993-equal-leg-angle-capacity-compression",
    title="EN 1993: Equal leg angle compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_u",
            "buckling_resistance_v",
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
    ] = 200.0,
    thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Leg thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 24.0,
    root_radius: Annotated[
        float,
        symbol(glyph="r_{root}", description="Root radius", unit="mm"),
        bounds(ge=0),
    ] = 18.0,
    toe_radius: Annotated[
        float,
        symbol(glyph="r_{toe}", description="Toe radius", unit="mm"),
        bounds(ge=0),
    ] = 9.0,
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
    steel_grade: SteelGrade = 275,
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
            glyph="L_{cr,y}",
            description="Buckling length about geometric axis y-y parallel to leg (reference only when continuously restrained against deflection along y-y (buckling about z-z) and twist)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
    buckling_length_u: Annotated[
        float,
        symbol(
            glyph="L_{cr,u}",
            description="Buckling length about major principal axis u-u (axis of symmetry)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
    buckling_length_v: Annotated[
        float,
        symbol(
            glyph="L_{cr,v}",
            description="Buckling length about minor principal axis v-v",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph="L_{cr,t}",
            description="Torsional buckling length (unused because warping constant I_w is taken as zero for an equal leg angle)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 1000.0,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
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
            "Equal leg angle with leg h_t, thickness t_t, r_root = r_1, r_toe = r_2, "
            "and centroid C at c_t from each outer face. "
            "Axes y-y and z-z run parallel to the legs, with major principal axis u-u "
            "and minor principal axis v-v."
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
    text(
        id="scope",
        content=(
            "Checks concentric compression of an equal leg angle (BS EN 10056-1) "
            "to BS EN 1993-1-1 Cl. 6.2.4 and 6.3.1.1 to 6.3.1.4.\n\n"
            "- Curve b (α_b = 0.34) applies to all grades, axes, and torsional-flexural modes.\n"
            "- Symmetry axis u-u couples with torsion (Cl. 6.3.1.4; Vlasov), while v-v stays uncoupled.\n"
            "- Warping I_w = 0 leaves L_cr,t unused. N_cr,TF assumes pinned, fork-restrained ends with L_cr,u = L_cr,t.\n"
            "- N_b,y,Rd needs continuous y-y deflection and twist restraint, and sits outside N_b,Rd.\n"
            "- Excludes Annex BB.1.2 truss rules, Class 4 e_N moment ΔM_Ed,v (Cl. 6.2.9.3 and 6.3.3), and bending."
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
                    "Design concentric resistance of cross-section for uniform "
                    "compression (BS EN 1993-1-1 Cl. 6.2.4, eqs. 6.10 and 6.11)"
                ),
                unit="kN",
                comment="Cl. 6.2.4(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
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
                glyph="alpha_{b}",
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
                glyph='bar(lambda)_{"vv"}',
                description=(
                    "Non-dimensional slenderness for flexural buckling about "
                    "minor principal axis v-v (BS EN 1993-1-1 Cl. 6.3.1.3(1), eqs. 6.50 and 6.51)"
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
                glyph='bar(lambda)_{"uu"}',
                description=(
                    "Non-dimensional slenderness for flexural buckling about "
                    "major principal axis u-u (BS EN 1993-1-1 Cl. 6.3.1.3(1), eqs. 6.50 and 6.51)"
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
                    "(Vlasov thin-walled theory)"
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
                    "centre with negligible warping constant I_w = 0 (BS EN 1993-1-1 Cl. 6.3.1.4)"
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
                    "for monosymmetric section about u-u (Vlasov)"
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
                    "discriminant coupling u-u flexure and torsion (Vlasov)"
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
                    "u-u flexure and torsion (BS EN 1993-1-1 Cl. 6.3.1.4)"
                ),
                unit="N",
                comment="Assumes matching pinned, fork-restrained modes (L_cr,u = L_cr,t)",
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
                glyph="bar(lambda)_{TF}",
                description=(
                    "Non-dimensional slenderness for torsional-flexural buckling "
                    "(BS EN 1993-1-1 Cl. 6.3.1.4(2), eqs. 6.52 and 6.53)"
                ),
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
                    "restrained against deflection along y-y (buckling about z-z) and twist)"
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
                glyph="bar(lambda)_{yy}",
                description=(
                    "Non-dimensional slenderness about leg-parallel geometric "
                    "axis y-y (reference only; BS EN 1993-1-1 Cl. 6.3.1.3(1), eqs. 6.50 and 6.51)"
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
                    "Design concentric flexural buckling resistance about minor "
                    "principal axis v-v (BS EN 1993-1-1 Cl. 6.3.1.1, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
                comment="Cl. 6.3.1.1(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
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
                    "Design concentric flexural buckling resistance about major "
                    "principal axis u-u (BS EN 1993-1-1 Cl. 6.3.1.1, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
                comment="Cl. 6.3.1.1(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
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
                    "Design concentric torsional-flexural buckling resistance "
                    "(BS EN 1993-1-1 Cl. 6.3.1.4, eqs. 6.47 and 6.48)"
                ),
                unit="kN",
                comment="Cl. 6.3.1.1(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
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
                description=(
                    "Governing unrestrained design concentric buckling resistance, "
                    "minimum of u-u, v-v and TF modes (BS EN 1993-1-1 Cl. 6.3.1.1 and 6.3.1.4)"
                ),
                unit="kN",
                comment="Cl. 6.3.1.1(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
            ),
        ] = min(buckling_resistance_u, buckling_resistance_v, buckling_resistance_tf)

        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph="N_{b,y,Rd}",
                description=(
                    "Reference design concentric flexural buckling resistance about "
                    "geometric axis y-y only when continuously restrained against "
                    "deflection along y-y (buckling about z-z) and twist (excluded from N_b,Rd)"
                ),
                unit="kN",
                comment="Cl. 6.3.1.1(4); excludes Class 4 Delta M_Ed,v = N_Ed * e_N about v-v",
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
        "auxiliary_factor_tf": buckling_torsional_flexural["auxiliary_factor"],
        "reduction_factor_tf": buckling_torsional_flexural["reduction_factor"],
        "buckling_resistance_tf": buckling_resistance_tf,
        "elastic_critical_force_y": elastic_critical_force_y,
        "slenderness_y": slenderness_y,
        "auxiliary_factor_y": buckling_y["auxiliary_factor"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_resistance_y,
        "governing_buckling_resistance": governing_buckling_resistance,
    }
