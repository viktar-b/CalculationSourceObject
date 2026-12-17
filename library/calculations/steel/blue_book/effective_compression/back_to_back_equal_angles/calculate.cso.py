"""Effective section properties for back-to-back equal leg angles in pure compression."""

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
from _cso_bindings.steel.blue_book.sections.back_to_back_equal_angles.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-back-to-back-equal-angles-effective-compression",
    title="Blue Book: Back-to-back equal angles effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/35-pure-compression-effective-section-properties-hot-formed-back-to-back-equal-angles-wsw7de957c3.json",
        "ogSourceId": "wsw7de957c3",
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
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Cross-section classification and effective cross-sectional area in "
            "uniform pure compression (psi = 1.0) for two hot-rolled equal leg "
            "angles arranged back-to-back (T-configuration, horizontal legs at "
            "top, vertical legs separated by gusset gap s_t >= 0) per BS EN "
            "1993-1-1 Table 5.2 (sheet 3 of 3), BS EN 1993-1-5:2006 Cl. 4.4(2) "
            "and Table 4.2, and SCI P363 (Blue Book), based on frozen fixture "
            "#35 (wsw7de957c3; default 2 x 65 x 65 x 7, r_root = 9 mm, r_toe = "
            "4.5 mm, s_t = 0 mm, S355, EN 10025-2). Preserves the fixture axis "
            "glyphs: x-x is the horizontal centroidal axis (EN 1993-1-1 y-y) "
            "and y-y is the vertical axis of symmetry through the gap (EN "
            "1993-1-1 z-z). Assumes the two angles are in intermittent contact "
            "(or separated by gusset packs/gap s_t); angles in continuous "
            "contact with other components are excluded from BS EN 1993-1-1 "
            "Table 5.2 (sheet 3 of 3). Table 5.2 (sheet 3 of 3) defines only "
            "Class 3 limits for angles in uniform compression (h/t <= 15 "
            "epsilon and (b + h)/(2 t) <= 11.5 epsilon), with no Class 1 or "
            "Class 2 categories. For equal-leg angles (b = h = h_t), "
            "h_t/t_t <= 11.5 epsilon strictly governs over 15 epsilon: passing "
            "sections are Class 3 and exceeding sections are Class 4. Per BS EN "
            "1993-1-5:2006 Cl. 4.4(2), the appropriate width b_bar for "
            "equal-leg angles is taken as the overall leg length h_t (not the "
            "flat width c = h_t - t_t - r_root, which applies to outstand "
            "flanges of I/H/T sections). Using h_t is conservative relative to "
            "c, aligns with Table 5.2 classification, and matches SCI P363 and "
            "fixture #35. Local plate buckling is evaluated with "
            "shared/en1993/plates/outstand_element at stress ratio psi = 1.0 "
            "and stress mode 1 (maximum compression at free edge, k_sigma = "
            "0.43). When Class 4, all four outstand legs of the pair are "
            "reduced via A_eff = A_t - 4 h_t t_t (1 - rho), matching fixture "
            "#35's factor of 4 and SCI P363, valid while the ineffective toe "
            "strip h_t (1 - rho) remains clear of the root fillet and heel. "
            "For 11.5 epsilon < h_t/t_t <= 0.748 * 28.4 * sqrt(0.43) epsilon "
            "(approx. 13.93 epsilon), the section is formally Class 4 per "
            "EN 1993-1-1 Table 5.2 while lambda_p <= 0.748 yields rho = 1.0 "
            "and A_eff = A_t. Class 3 sections retain A_eff = A_t. "
            "Intentional differences versus fixture #35: (1) inherits the exact "
            "circular-spandrel factor gamma_yy,local = 1/3 - pi/16 - "
            "1/(9*(4 - pi)) (approx. 0.007545) from "
            "steel/blue_book/sections/back_to_back_equal_angles (#27) in place "
            "of fixture #35's quarter-circle factor pi/16 - 4/(9*pi) (approx. "
            "0.05488), which slightly alters gamma_yy,local, I_root, I_toes, "
            "I_xx, I_yy, K_x, K_y, S_xx, and S_yy (and adds the missing mm^4 "
            "unit on I_toes); (2) corrects the 'BS EN 1993-1-4 Table 4.2' "
            "citation typo on k_sigma to 'BS EN 1993-1-5 Table 4.2' and "
            "renames the mislabelled 'rho_internal' glyph to rho (fixture #35 "
            "already evaluated the outstand reduction formula); (3) replaces "
            "the inline yield-strength ladder (which left S420 flat at 420 "
            "N/mm^2 without thickness stepping, omitted S235 and EN 10025 part "
            "selection, returned -1 for unsupported grades, and omitted units "
            "on f_y) with shared/en1993/material/yield_strength across EN "
            "10025-2/-3/-4; (4) replaces the single isClassFour boolean with "
            "mutually exclusive 0/1 integer indicators isClassOne..isClassFour "
            "(isClassOne = isClassTwo = 0) plus integer C_sec (3 or 4), and "
            "relies on the min(1.0, ...) upper-bound clamp inside "
            "outstand_element instead of the misnamed checkPsi boolean; and "
            "(5) writes 4 h_t t_t (1 - rho) instead of the algebraically "
            "equivalent 4 t_t^2 (h_t / t_t) (1 - rho), replaces the expression "
            "glyph 'h_t div t_t' with lambda_ht, normalizes dimensionless units "
            "from '-' to '', and supplies missing descriptions and units. "
            "Effective area properties only; neutral-axis shift e_N of the "
            "effective Class 4 section, compression resistance, buckling "
            "capacity, fastener spacing, and code compliance are out of scope."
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

    gross_profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="slenderness", title="Leg slenderness ratio"):
        leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="lambda_ht",
                glyph="λ_{ht}",
                description="Leg width-to-thickness ratio h_t / t_t using overall leg length",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3); BS EN 1993-1-5 Cl. 4.4(2), b_bar = h_t",
            ),
        ] = side_length / thickness

    plate = outstand_plate_reduction(
        slenderness_ratio=leg_slenderness_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        class_three_limit: Annotated[
            float,
            symbol(
                id="lambda_c3",
                glyph="λ_{c,3}",
                description="Class 3 slenderness limit (b + h) / (2 t) = 11.5 epsilon for equal-leg angles",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3); governs over h/t <= 15 epsilon",
            ),
        ] = 11.5 * plate["epsilon"]

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (3 or 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3); no Class 1 or 2 for angles",
            ),
        ] = 4 if leg_slenderness_ratio > class_three_limit else 3

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (always 0; Table 5.2 sheet 3 defines only Class 3/4 for angles)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (always 0; Table 5.2 sheet 3 defines only Class 3/4 for angles)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if h_t/t_t <= 11.5 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if h_t/t_t > 11.5 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(id="effective-properties", title="Effective section area"):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); reduces all four outstand legs when Class 4",
            ),
        ] = (
            gross_profile["cross_section_area"]
            - 4.0 * side_length * thickness * (1.0 - plate["reduction_factor"])
            if is_class_four == 1
            else gross_profile["cross_section_area"]
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = effective_area / gross_profile["cross_section_area"]

    return {
        "governing_yield_strength": material["yield_strength"],
        "epsilon": plate["epsilon"],
        "leg_slenderness_ratio": leg_slenderness_ratio,
        "buckling_factor": plate["buckling_factor"],
        "plate_slenderness": plate["plate_slenderness"],
        "reduction_factor": plate["reduction_factor"],
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "shear_modulus": gross_profile["shear_modulus"],
        "cross_section_area": gross_profile["cross_section_area"],
        "mass_per_metre_length": gross_profile["mass_per_metre_length"],
        "overall_breadth": gross_profile["overall_breadth"],
        "single_angle_centroid_y": gross_profile["single_angle_centroid_y"],
        "centroid_horizontal_offset": gross_profile["centroid_horizontal_offset"],
        "second_moment_of_area_xx": gross_profile["second_moment_of_area_xx"],
        "second_moment_of_area_yy": gross_profile["second_moment_of_area_yy"],
        "radius_of_gyration_xx": gross_profile["radius_of_gyration_xx"],
        "radius_of_gyration_yy": gross_profile["radius_of_gyration_yy"],
    }
