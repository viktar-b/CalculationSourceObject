"""Effective section properties for a hot-rolled equal leg angle in pure compression."""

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
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.equal_leg_angle.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-equal-leg-angle-effective-compression",
    title="Blue Book: Equal leg angle effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/34-pure-compression-effective-section-properties-hot-formed-equal-leg-angles-wsw747a0751.json",
        "ogSourceId": "wsw747a0751",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    side_length: Annotated[
        float, symbol(glyph="h_{t}", description="Side length", unit="mm")
    ] = 150.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Leg thickness", unit="mm")
    ] = 10.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 16.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 8.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Cross-section classification and effective cross-sectional area "
            "in uniform pure compression (ψ = 1.0) for a hot-rolled equal "
            "leg angle (BS EN 10056-1) per BS EN 1993-1-1 Cl. 5.5.2 and "
            "Table 5.2 (sheet 3 of 3), BS EN 1993-1-5 Cl. 4.4(2) and "
            "Table 4.2, and SCI P363 (Blue Book). Default inputs represent an "
            "L 150 x 150 x 10 in S275 (EN 10025-2, r_root = r_1 = 16 mm, "
            "r_toe = r_2 = 8 mm). Orthogonal centroidal axes y-y and z-z run "
            "parallel to the legs; principal axes are u-u (major, along the "
            "45-degree heel symmetry axis) and v-v (minor). Allowed discrete "
            "inputs: g_st in 235/275/355/420/460 and p_std in 2/3/4 "
            "(EN 10025-2/-3/-4, supporting UK NA.2.4); outstand plate-buckling "
            "uses ψ = 1.0, tip-compressed mode m_σ = 1, k_σ = 0.43. Under "
            "BS EN 1993-1-1 Table 5.2 (sheet 3 of 3), angles in uniform "
            "compression not in continuous contact with other components are "
            "Class 3 when h/t <= 15 ε and (b + h)/(2 t) <= 11.5 ε, and Class 4 "
            "otherwise; no Class 1 or Class 2 applies (isClassOne = isClassTwo "
            "= 0; C_sec is 3 or 4). For an equal leg angle (b = h = h_t), "
            "h_t/t_t <= 11.5 ε strictly governs and also satisfies the "
            "Table 5.2 sheet 2 outstand flange check (h_t - t_t - r_root)/t_t "
            "<= 14 ε. Per BS EN 1993-1-5 Cl. 4.4(2), the relevant plate width "
            "for equal-leg angles is the full leg length b_bar = h_t (not the "
            "clear flat outstand h_t - t_t - r_root); for Class 4 sections an "
            "ineffective strip of width (1 - ρ) h_t is deducted from each leg: "
            "A_eff = A_t - 2 h_t t_t (1 - ρ). Class 3 sections retain A_eff = "
            "A_t. Between 11.5 ε and the Winter outstand threshold "
            "0.748 × 28.4 sqrt(0.43) ε (~13.93 ε), the angle is Class 4 while "
            "ρ = 1.0 gives A_eff = A_t. Effective section area only; does not "
            "evaluate the Class 4 centroid shift e_N along u-u (BS EN 1993-1-1 "
            "Cl. 6.2.2.5(4)), which induces an additional minor-axis moment "
            "ΔM_Ed,v = N_Ed · e_N about v-v when using A_eff (check separately "
            "per Cl. 6.2.4(4) / Cl. 6.2.9.3 and Cl. 6.3.3), nor compression "
            "resistance, buckling capacity, or code compliance."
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

    profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="slenderness", title="Leg slenderness"):
        leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="lambda_ht",
                glyph="lambda_{ht}",
                description="Full leg width-to-thickness ratio h_t / t_t",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3); BS EN 1993-1-5 Cl. 4.4(2), b_bar = h_t",
            ),
        ] = side_length / thickness

    plate = outstand_plate_reduction(
        slenderness_ratio=leg_slenderness_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        class_three_limit_leg: Annotated[
            float,
            symbol(
                id="lambda_3h",
                glyph="lambda_{3,h}",
                description="Class 3 single-leg ratio limit 15 · ε",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 15.0 * plate["epsilon"]

        class_three_limit_mean: Annotated[
            float,
            symbol(
                id="lambda_3m",
                glyph="lambda_{3,m}",
                description="Class 3 mean leg ratio limit 11.5 · ε for (b + h) / (2 t), governing when b = h",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 11.5 * plate["epsilon"]

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (3 or 4 only)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = (
            3
            if (
                leg_slenderness_ratio <= class_three_limit_leg
                and leg_slenderness_ratio <= class_three_limit_mean
            )
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (always 0 for angles in uniform compression)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (always 0 for angles in uniform compression)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if h_t/t_t <= 15 ε and (b + h)/(2 t) <= 11.5 ε, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if Class 3 angle slenderness limit is exceeded, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression (reduces both legs using b_bar = h_t when Class 4)",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); excludes Class 4 ΔM_Ed,v = N_Ed · e_N about v-v",
            ),
        ] = (
            profile["cross_section_area"]
            - 2.0 * side_length * thickness * (1.0 - plate["reduction_factor"])
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area A_eff / A_t",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2); retained area ratio",
            ),
        ] = effective_area / profile["cross_section_area"]

    return {
        "governing_yield_strength": material["yield_strength"],
        "epsilon": plate["epsilon"],
        "buckling_factor": plate["buckling_factor"],
        "plate_slenderness": plate["plate_slenderness"],
        "reduction_factor": plate["reduction_factor"],
        "leg_slenderness_ratio": leg_slenderness_ratio,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "centroid_distance": profile["centroid_distance"],
        "second_moment_of_area_yy": profile["second_moment_of_area_yy"],
        "second_moment_of_area_uu": profile["second_moment_of_area_uu"],
        "second_moment_of_area_vv": profile["second_moment_of_area_vv"],
        "radius_of_gyration_yy": profile["radius_of_gyration_yy"],
        "radius_of_gyration_uu": profile["radius_of_gyration_uu"],
        "radius_of_gyration_vv": profile["radius_of_gyration_vv"],
        "torsional_constant": profile["torsional_constant"],
    }
