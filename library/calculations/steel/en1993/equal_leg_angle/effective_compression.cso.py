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
from _cso_bindings.shared.geometry.primitives.angle_toe_strip import (
    calculate as evaluate_toe_strip,
)
from _cso_bindings.steel.en1993.equal_leg_angle.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    LegThickness,
    RootRadius,
    SideLength,
    SteelDensity,
    ToeRadius,
)


@calculation(
    id="en1993-equal-leg-angle-effective-compression",
    title="EN 1993: Equal leg angle effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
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
    side_length: SideLength = 150.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 16.0,
    toe_radius: ToeRadius = 8.0,
    density: SteelDensity = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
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
            "- Uniform concentric compression of a single equal leg angle (Table 5.2 sheet 3: Class 3 or 4 only).\n"
            "- Mean-leg limit h_t / t_t <= 11.5 ε governs for equal legs; plate reduction uses full leg h_t (Cl. 4.4(2)).\n"
            "- Clips Class 4 removed toe strips against inner toe rounding r_toe; retains A_eff = A_sec while λ̄_p <= 0.748.\n"
            "- Excludes Class 4 centroid-shift moment about v-v, continuous contact, and member buckling."
        ),
    )

    profile = section_properties(
        side_length=side_length,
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

    plate = outstand_plate_reduction(
        slenderness_ratio=profile["leg_slenderness_ratio"],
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
        ] = 15.0 * plate["epsilon"]

        class_three_limit_mean: Annotated[
            float,
            symbol(
                id="lambda_3m",
                glyph="λ_{3,m}",
                description="Class 3 mean leg ratio limit 11.5 ε for (b + h) / (2 t)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 11.5 * plate["epsilon"]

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
                profile["leg_slenderness_ratio"] <= class_three_limit_leg
                and profile["leg_slenderness_ratio"] <= class_three_limit_mean
            )
            else 4
        )

        leg_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss",
                glyph="b_{loss}",
                description="Ineffective strip width removed at each leg tip when Class 4",
                unit="mm",
            ),
        ] = (
            side_length * (1.0 - plate["reduction_factor"])
            if section_class == 4
            else 0.0
        )

    toe_strip = evaluate_toe_strip(
        leg_length=side_length,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=leg_ineffective_width,
    )

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        leg_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss",
                glyph="A_{loss}",
                description="Rounded-toe ineffective area removed from one leg when Class 4",
                unit="mm^2",
            ),
        ] = toe_strip["strip_area"]

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = profile["area"] - 2.0 * leg_ineffective_area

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
        "centroid_distance": profile["centroid_distance"],
        "leg_slenderness_ratio": profile["leg_slenderness_ratio"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_u": profile["second_moment_u"],
        "second_moment_v": profile["second_moment_v"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_u": profile["radius_of_gyration_u"],
        "radius_of_gyration_v": profile["radius_of_gyration_v"],
        "torsional_constant": profile["torsional_constant"],
        "governing_yield_strength": material["yield_strength"],
        "reduction_factor": plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
    }
