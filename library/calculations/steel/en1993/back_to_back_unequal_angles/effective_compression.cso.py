"""Effective section properties for back-to-back unequal leg angles in pure compression."""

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
from _cso_bindings.shared.geometry.primitives.angle_toe_strip import (
    calculate as evaluate_toe_strip,
)
from _cso_bindings.steel.en1993.back_to_back_unequal_angles.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    AngleOrientation,
    AngleSpacing,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    SteelDensity,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-unequal-angles-effective-compression",
    title="EN 1993: Back-to-back unequal angles effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10056-1",
        "keyOutputs": [
            "area",
            "governing_yield_strength",
            "long_leg_slenderness_ratio",
            "mean_leg_slenderness_ratio",
            "section_class",
            "effective_area",
            "area_reduction_factor",
            "centroid_shift_z",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    angle_spacing: AngleSpacing = 10.0,
    angle_orientation: AngleOrientation = 1,
    density: SteelDensity = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Back-to-back unequal leg angles with vertical legs h_v, horizontal "
            "outstand legs b_h, gap s_t, EN 1993-1-1 horizontal axis y-y, and "
            "vertical symmetry axis z-z."
        ),
        alt=(
            "Schematic pair of unequal leg angles arranged back-to-back in a T "
            "shape with vertical legs h_v separated by gap s_t and horizontal "
            "legs b_h along the top, showing overall breadth b_total, thickness "
            "t_t, root radius r_root, toe radius r_toe, centroid C, axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Uniform concentric compression (Table 5.2 sheet 3: Class 3 or 4 only); checks h_t/t_t <= 15 ε and (h_t + b_t)/(2 t_t) <= 11.5 ε.\n"
            "- Class 4 reduces vertical and horizontal legs with k_{σ} = 0.43 (Cl. 4.4(2)) and clips removed tip strips against inner toe rounding r_toe.\n"
            "- Takes e_{N,y} positive toward outer top face for ΔM_{Ed,y} = N_{Ed} · e_{N,y} (Cl. 6.2.9.3(2) Eq. (6.44)).\n"
            "- Excludes continuous contact, fastener spacing, axial-bending interaction, and buckling."
        ),
    )

    gross_profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        angle_orientation=angle_orientation,
        density=density,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="leg-slenderness", title="Oriented leg slenderness ratios"):
        vertical_leg_slenderness: Annotated[
            float,
            symbol(
                id="r_v_t",
                glyph="h_{v}/t_{t}",
                description="Vertical back-to-back leg width-to-thickness ratio",
                unit="",
            ),
        ] = gross_profile["vertical_leg"] / thickness

        horizontal_leg_slenderness: Annotated[
            float,
            symbol(
                id="r_h_t",
                glyph="b_{h}/t_{t}",
                description="Horizontal outstand leg width-to-thickness ratio",
                unit="",
            ),
        ] = gross_profile["horizontal_leg"] / thickness

    vertical_plate = outstand_plate_reduction(
        slenderness_ratio=vertical_leg_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    horizontal_plate = outstand_plate_reduction(
        slenderness_ratio=horizontal_leg_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        class_three_limit_leg: Annotated[
            float,
            symbol(
                id="lambda_3h",
                glyph="λ_{3,h}",
                description="Class 3 single-leg ratio limit 15 ε",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 15.0 * vertical_plate["epsilon"]

        class_three_limit_mean: Annotated[
            float,
            symbol(
                id="lambda_3m",
                glyph="λ_{3,m}",
                description="Class 3 mean leg ratio limit 11.5 ε for (h_t + b_t) / (2 t_t)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 11.5 * vertical_plate["epsilon"]

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Cross-section class in pure compression (3 or 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = (
            3
            if (
                gross_profile["long_leg_slenderness_ratio"] <= class_three_limit_leg
                and gross_profile["mean_leg_slenderness_ratio"] <= class_three_limit_mean
            )
            else 4
        )

        vertical_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_v",
                glyph="b_{loss,v}",
                description="Ineffective strip width removed at each vertical leg tip when Class 4",
                unit="mm",
            ),
        ] = (
            gross_profile["vertical_leg"] * (1.0 - vertical_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        horizontal_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_h",
                glyph="b_{loss,h}",
                description="Ineffective strip width removed at each horizontal leg tip when Class 4",
                unit="mm",
            ),
        ] = (
            gross_profile["horizontal_leg"] * (1.0 - horizontal_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

    vertical_strip = evaluate_toe_strip(
        leg_length=gross_profile["vertical_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=vertical_ineffective_width,
    )
    horizontal_strip = evaluate_toe_strip(
        leg_length=gross_profile["horizontal_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=horizontal_ineffective_width,
    )

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
        vertical_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_v",
                glyph="A_{loss,v}",
                description="Rounded-toe ineffective area removed from one vertical leg when Class 4",
                unit="mm^2",
            ),
        ] = vertical_strip["strip_area"]

        horizontal_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_h",
                glyph="A_{loss,h}",
                description="Rounded-toe ineffective area removed from one horizontal leg when Class 4",
                unit="mm^2",
            ),
        ] = horizontal_strip["strip_area"]

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
            ),
        ] = (
            gross_profile["area"]
            - 2.0 * vertical_ineffective_area
            - 2.0 * horizontal_ineffective_area
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio A_eff / A_sec",
                unit="",
            ),
        ] = effective_area / gross_profile["area"]

        gross_centroid_from_back: Annotated[
            float,
            symbol(
                id="c_b",
                glyph="c_{b}",
                description="Gross centroid distance from outer top face of horizontal legs",
                unit="mm",
            ),
        ] = gross_profile["vertical_leg"] - gross_profile["centroid_from_toe_z"]

        removed_area_first_moment: Annotated[
            float,
            symbol(
                id="Q_loss",
                glyph="Q_{loss}",
                description="Exact first moment of the four rounded-toe removed strips about outer top face",
                unit="mm^3",
            ),
        ] = (
            2.0 * horizontal_strip["horizontal_first_moment_about_back"]
            + 2.0 * vertical_strip["vertical_first_moment_about_back"]
        )

        effective_centroid_from_back: Annotated[
            float,
            symbol(
                id="c_b_eff",
                glyph="c_{b,eff}",
                description="Effective centroid distance from outer top face of horizontal legs",
                unit="mm",
            ),
        ] = (
            (
                gross_profile["area"] * gross_centroid_from_back
                - removed_area_first_moment
            )
            / effective_area
            if section_class == 4
            else gross_centroid_from_back
        )

        centroid_shift_z: Annotated[
            float,
            symbol(
                id="e_N_y",
                glyph="e_{N,y}",
                description="Shift of y-y centroidal axis along z-z, c_b - c_b,eff (positive toward outer top face)",
                unit="mm",
                comment="Cl. 6.2.9.3(2) Eq. (6.44); induces ΔM_Ed,y = N_Ed · e_N,y",
            ),
        ] = (
            gross_centroid_from_back - effective_centroid_from_back
            if section_class == 4
            else 0.0
        )

    return {
        "area": gross_profile["area"],
        "mass_per_metre": gross_profile["mass_per_metre"],
        "overall_breadth": gross_profile["overall_breadth"],
        "long_leg_slenderness_ratio": gross_profile["long_leg_slenderness_ratio"],
        "short_leg_slenderness_ratio": gross_profile["short_leg_slenderness_ratio"],
        "mean_leg_slenderness_ratio": gross_profile["mean_leg_slenderness_ratio"],
        "centroid_from_toe_z": gross_profile["centroid_from_toe_z"],
        "centroid_offset_y": gross_profile["centroid_offset_y"],
        "shear_centre_offset_z": gross_profile["shear_centre_offset_z"],
        "second_moment_y": gross_profile["second_moment_y"],
        "second_moment_z": gross_profile["second_moment_z"],
        "radius_of_gyration_y": gross_profile["radius_of_gyration_y"],
        "radius_of_gyration_z": gross_profile["radius_of_gyration_z"],
        "torsional_constant": gross_profile["torsional_constant"],
        "warping_constant": gross_profile["warping_constant"],
        "governing_yield_strength": material["yield_strength"],
        "vertical_reduction_factor": vertical_plate["reduction_factor"],
        "horizontal_reduction_factor": horizontal_plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "centroid_shift_z": centroid_shift_z,
    }
