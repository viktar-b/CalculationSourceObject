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
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10056-1 / SCI P363",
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
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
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
            "Cross-section classification, effective cross-sectional area, and "
            "Class 4 centroid shift e_N,x in uniform pure compression (ψ = 1.0) "
            "for two hot-rolled equal leg angles (BS EN 10056-1) arranged "
            "back-to-back (T-configuration, horizontal legs at top, vertical "
            "legs separated by gusset gap s_t >= 0) per BS EN 1993-1-1 "
            "Table 5.2 (sheet 3 of 3), BS EN 1993-1-5:2006 Cl. 4.4(2) and "
            "Table 4.2, and SCI P363 (Blue Book). Default inputs represent "
            "2 x 65 x 65 x 7 (r_root = 9 mm, r_toe = 4.5 mm, s_t = 0 mm) in "
            "S355 (EN 10025-2). Allowed discrete inputs: g_st in "
            "235/275/355/420/460 and p_std in 2/3/4 (EN 10025-2/-3/-4, "
            "supporting UK NA.2.4). Axis labels: x-x is the horizontal "
            "centroidal axis (EN 1993-1-1 y-y) and y-y is the vertical axis of "
            "symmetry through the gap (EN 1993-1-1 z-z). Assumes the two angles "
            "are in intermittent contact (or separated by gusset packs/gap "
            "s_t); angles in continuous contact with other components are "
            "excluded from BS EN 1993-1-1 Table 5.2 (sheet 3 of 3). Table 5.2 "
            "(sheet 3 of 3) defines only Class 3 limits for angles in uniform "
            "compression (h/t <= 15 ε and (b + h)/(2 t) <= 11.5 ε), with no "
            "Class 1 or Class 2 categories (isClassOne = isClassTwo = 0; C_sec "
            "is 3 or 4). For equal-leg angles (b = h = h_t), h_t/t_t <= 11.5 ε "
            "strictly governs over 15 ε. Per BS EN 1993-1-5:2006 Cl. 4.4(2), "
            "the appropriate width b_bar for equal-leg angles is the overall "
            "leg length h_t (not the clear flat width c = h_t - t_t - r_root "
            "used for I/H/T flange outstands). Outstand plate buckling is "
            "evaluated at ψ = 1.0, tip-compressed mode m_σ = 1 (k_σ = 0.43). "
            "When Class 4, each of the four legs loses an ineffective tip strip "
            "b_loss = h_t (1 - ρ) (area A_loss = b_loss · t_t), giving "
            "A_eff = A_t - 4 A_loss, valid while the removed strip remains "
            "clear of the root fillet and heel (h_t · ρ >= t_t + r_root). For "
            "11.5 ε < h_t/t_t <= 0.748 × 28.4 sqrt(0.43) ε (~13.93 ε), the "
            "section is formally Class 4 while λ_p <= 0.748 gives ρ = 1.0 and "
            "A_eff = A_t. Class 3 sections retain A_eff = A_t and e_N,x = 0. "
            "Because the gross centroid lies at c_b = h_t - C_y below the outer "
            "top face of the horizontal legs, Class 4 tip loss from the two "
            "horizontal legs (at t_t / 2) and two vertical legs (at "
            "y_v,loss = h_t - b_loss / 2) shifts the centroid to c_b,eff, "
            "giving e_N,x = c_b - c_b,eff (positive upward toward the outer "
            "face of the horizontal legs) and inducing an additional bending "
            "moment ΔM_Ed,x = N_Ed · e_N,x about x-x (EN 1993-1-1 y-y) per "
            "BS EN 1993-1-1 Cl. 6.2.2.5(4) and Cl. 6.2.9.3(2). Effective "
            "section properties and centroid shift only; compression "
            "resistance, combined axial-and-moment interaction from ΔM_Ed,x, "
            "buckling capacity, fastener spacing, and code compliance are out "
            "of scope."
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

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
        leg_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss",
                glyph='b_{"loss"}',
                description="Ineffective strip width removed at each leg tip when Class 4 (b_bar = h_t)",
                unit="mm",
                comment="BS EN 1993-1-5 Cl. 4.4(2) / Table 4.2",
            ),
        ] = (
            side_length * (1.0 - plate["reduction_factor"])
            if is_class_four == 1
            else 0.0
        )

        leg_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss",
                glyph='A_{"loss"}',
                description="Ineffective area removed from one leg when Class 4",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); 4 identical legs total",
            ),
        ] = leg_ineffective_width * thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); valid while h_t · ρ >= t_t + r_root",
            ),
        ] = gross_profile["cross_section_area"] - 4.0 * leg_ineffective_area

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2); retained ratio A_eff / A_t",
            ),
        ] = effective_area / gross_profile["cross_section_area"]

        gross_centroid_from_back: Annotated[
            float,
            symbol(
                id="c_b",
                glyph="c_{b}",
                description="Gross centroid distance from outer top face of horizontal legs",
                unit="mm",
                comment="C_y is measured upward from bottom vertical-leg toes",
            ),
        ] = side_length - gross_profile["single_angle_centroid_y"]

        vertical_loss_centroid: Annotated[
            float,
            symbol(
                id="y_v_loss",
                glyph='y_{v,"loss"}',
                description="Distance from outer top face to centroid of removed vertical-leg tip strip",
                unit="mm",
                comment="Equals h_t when unreduced (Class 3)",
            ),
        ] = side_length - leg_ineffective_width / 2.0

        removed_area_first_moment: Annotated[
            float,
            symbol(
                id="Q_loss",
                glyph='Q_{"loss"}',
                description="First moment of the four removed toe strips about outer top face",
                unit="mm^3",
                comment="2 horizontal legs at t_t/2 + 2 vertical legs at y_v,loss",
            ),
        ] = (
            2.0 * leg_ineffective_area * (thickness / 2.0)
            + 2.0 * leg_ineffective_area * vertical_loss_centroid
        )

        effective_centroid_from_back: Annotated[
            float,
            symbol(
                id="c_b_eff",
                glyph='c_{b,"eff"}',
                description="Effective centroid distance from outer top face of horizontal legs",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4)",
            ),
        ] = (
            (
                gross_profile["cross_section_area"] * gross_centroid_from_back
                - removed_area_first_moment
            )
            / effective_area
            if is_class_four == 1
            else gross_centroid_from_back
        )

        centroid_shift_x: Annotated[
            float,
            symbol(
                id="e_N_x",
                glyph="e_{N,x}",
                description="Shift of x-x centroidal axis, c_b - c_b,eff (positive toward outer face of horizontal legs; 0 for Class 3)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4) / Cl. 6.2.9.3(2); induces ΔM_Ed,x = N_Ed · e_N,x",
            ),
        ] = (
            gross_centroid_from_back - effective_centroid_from_back
            if is_class_four == 1
            else 0.0
        )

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
        "centroid_shift_x": centroid_shift_x,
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
