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
        "keyOutputs": [
            "cross_section_area",
            "governing_yield_strength",
            "leg_slenderness_ratio",
            "section_class",
            "effective_area",
            "area_reduction_factor",
        ],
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
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Equal leg angle with axes y-y and z-z parallel to the legs, major "
            "axis u-u (45° through heel), and minor axis v-v. Point C marks "
            "the centroid, with r_root = r_1 and r_toe = r_2."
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
            "Classifies a hot-rolled equal leg angle and computes A_eff in "
            "uniform compression per BS EN 1993-1-1, BS EN 1993-1-5, and SCI P363.\n\n"
            "- Applies Table 5.2 sheet 3 (Class 3 or 4 only, "
            "δ_c,1 = δ_c,2 = 0), where h_t/t_t ≤ 11.5 ε governs.\n"
            "- Uses full leg h_t as outstand width (Cl. 4.4(2)), not the clear "
            "flat outstand.\n"
            "- Keeps A_eff = A_t for Class 3, and for Class 4 while "
            "λ_p ≤ 0.748 (about 13.93 ε).\n"
            "- Excludes continuous contact, Class 4 shift e_N along u-u "
            "(moment about v-v), and buckling."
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
                glyph="δ_{c,1}",
                description="Class 1 indicator (always 0 for angles in uniform compression)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph="δ_{c,2}",
                description="Class 2 indicator (always 0 for angles in uniform compression)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph="δ_{c,3}",
                description="Class 3 indicator (1 if h_t/t_t <= 15 ε and (b + h)/(2 t) <= 11.5 ε, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph="δ_{c,4}",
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
