"""Effective section properties for a hot-rolled unequal leg angle in pure compression."""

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
from _cso_bindings.steel.en1993.unequal_angle.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    SteelDensity,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle-effective-compression",
    title="EN 1993: Unequal leg angle effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
            "governing_yield_strength",
            "long_leg_slenderness_ratio",
            "mean_leg_slenderness_ratio",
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
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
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
            "Unequal leg angle with long leg h_t, short leg b_t, thickness t_t, "
            "r_root = r_1, r_toe = r_2, centroid C at (c_y, c_z), geometric axes y-y "
            "and z-z, and rotated principal axes u-u and v-v at α_{pr}."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with sharp outer heel at "
            "bottom-left, vertical long leg h_t, horizontal short leg b_t, leg "
            "thickness t_t, inner root fillet r_root, rounded inner toes r_toe, "
            "centroid C at distances c_y and c_z, geometric axes y and z, and "
            "rotated principal axes u and v at angle alpha_pr."
        ),
    )

    text(
        id="scope",
        content=(
            "- Uniform concentric compression of a single unequal leg angle (Table 5.2 sheet 3: Class 3 or 4 only).\n"
            "- Checks h_t/t_t <= 15 ε and (h_t + b_t)/(2 t_t) <= 11.5 ε; Class 4 reduces each leg with k_{σ} = 0.43 and clips strips against r_toe (Cl. 4.4(2)).\n"
            "- Excludes Class 4 centroid-shift bending moments, continuous contact, and member buckling."
        ),
    )

    profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        density=density,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    long_leg_plate = outstand_plate_reduction(
        slenderness_ratio=profile["long_leg_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    short_leg_plate = outstand_plate_reduction(
        slenderness_ratio=profile["short_leg_slenderness_ratio"],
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
        ] = 15.0 * long_leg_plate["epsilon"]

        class_three_limit_mean: Annotated[
            float,
            symbol(
                id="lambda_3m",
                glyph="λ_{3,m}",
                description="Class 3 mean leg ratio limit 11.5 ε for (h_t + b_t) / (2 t_t)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 11.5 * long_leg_plate["epsilon"]

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Cross-section class in pure compression (3 or 4 only)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = (
            3
            if (
                profile["long_leg_slenderness_ratio"] <= class_three_limit_leg
                and profile["mean_leg_slenderness_ratio"] <= class_three_limit_mean
            )
            else 4
        )

        long_leg_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_h",
                glyph="b_{loss,h}",
                description="Ineffective strip width removed at long-leg tip when Class 4",
                unit="mm",
            ),
        ] = (
            long_leg * (1.0 - long_leg_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

        short_leg_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_b",
                glyph="b_{loss,b}",
                description="Ineffective strip width removed at short-leg tip when Class 4",
                unit="mm",
            ),
        ] = (
            short_leg * (1.0 - short_leg_plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

    long_leg_strip = evaluate_toe_strip(
        leg_length=long_leg,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=long_leg_ineffective_width,
    )
    short_leg_strip = evaluate_toe_strip(
        leg_length=short_leg,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=short_leg_ineffective_width,
    )

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        long_leg_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_h",
                glyph="A_{loss,h}",
                description="Rounded-toe ineffective area removed from long leg when Class 4",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = long_leg_strip["strip_area"]

        short_leg_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_b",
                glyph="A_{loss,b}",
                description="Rounded-toe ineffective area removed from short leg when Class 4",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = short_leg_strip["strip_area"]

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = profile["area"] - long_leg_ineffective_area - short_leg_ineffective_area

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio A_eff / A_sec",
                unit="",
            ),
        ] = effective_area / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "centroid_y": profile["centroid_y"],
        "centroid_z": profile["centroid_z"],
        "long_leg_slenderness_ratio": profile["long_leg_slenderness_ratio"],
        "short_leg_slenderness_ratio": profile["short_leg_slenderness_ratio"],
        "mean_leg_slenderness_ratio": profile["mean_leg_slenderness_ratio"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "second_moment_u": profile["second_moment_u"],
        "second_moment_v": profile["second_moment_v"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "radius_of_gyration_u": profile["radius_of_gyration_u"],
        "radius_of_gyration_v": profile["radius_of_gyration_v"],
        "shear_centre_u": profile["shear_centre_u"],
        "shear_centre_v": profile["shear_centre_v"],
        "torsional_constant": profile["torsional_constant"],
        "warping_constant": profile["warping_constant"],
        "governing_yield_strength": material["yield_strength"],
        "long_leg_reduction_factor": long_leg_plate["reduction_factor"],
        "short_leg_reduction_factor": short_leg_plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
    }
