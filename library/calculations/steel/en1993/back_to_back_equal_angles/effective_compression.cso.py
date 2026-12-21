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
from _cso_bindings.steel.en1993.back_to_back_equal_angles.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    AngleSpacing,
    LegThickness,
    RootRadius,
    SideLength,
    SteelDensity,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-equal-angles-effective-compression",
    title="EN 1993: Back-to-back equal angles effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10056-1",
        "keyOutputs": [
            "area",
            "governing_yield_strength",
            "leg_slenderness_ratio",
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
    side_length: SideLength = 65.0,
    thickness: LegThickness = 7.0,
    root_radius: RootRadius = 9.0,
    toe_radius: ToeRadius = 4.5,
    angle_spacing: AngleSpacing = 0.0,
    density: SteelDensity = 7850.0,
    steel_grade: SteelGrade = 355,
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
            "Back-to-back equal leg angles with EN 1993-1-1 horizontal axis y-y "
            "and vertical symmetry axis z-z, r_root = r_1, and r_toe = r_2."
        ),
        alt=(
            "Schematic pair of equal leg angles arranged back-to-back in a T "
            "shape with horizontal legs along the top and vertical legs pointing "
            "down separated by gap s_t, showing overall breadth b_total, side "
            "length h_t, thickness t_t, root radius r_root, toe radius r_toe, "
            "single-angle centroid distances C_y and C_z, horizontal offset d_y, "
            "horizontal centroidal axis y-y, and vertical symmetry axis z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Uniform concentric compression (Table 5.2 sheet 3: Class 3 or 4 only); retains A_eff = A_sec while λ̄_p <= 0.748.\n"
            "- Uses full leg h_t as outstand width (Cl. 4.4(2)), valid while h_t · ρ >= t_t + r_root.\n"
            "- Takes e_N,z positive toward the outer top face for ΔM_Ed,y = N_Ed · e_N,z (Cl. 6.2.2.5(4)).\n"
            "- Excludes continuous contact, fastener spacing, axial-bending interaction, and buckling."
        ),
    )

    gross_profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        density=density,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    plate = outstand_plate_reduction(
        slenderness_ratio=gross_profile["leg_slenderness_ratio"],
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
                description="Class 3 slenderness limit (b + h) / (2 t) = 11.5 ε for equal-leg angles",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3); governs over h/t <= 15 ε",
            ),
        ] = 11.5 * plate["epsilon"]

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Cross-section class in pure compression (3 or 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 4 if gross_profile["leg_slenderness_ratio"] > class_three_limit else 3

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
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

        leg_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss",
                glyph="A_{loss}",
                description="Ineffective area removed from one leg when Class 4",
                unit="mm^2",
            ),
        ] = leg_ineffective_width * thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
            ),
        ] = gross_profile["area"] - 4.0 * leg_ineffective_area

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
        ] = side_length - gross_profile["centroid_from_toe_z"]

        vertical_loss_centroid: Annotated[
            float,
            symbol(
                id="z_v_loss",
                glyph="z_{v,loss}",
                description="Distance from outer top face to centroid of removed vertical-leg tip strip",
                unit="mm",
            ),
        ] = side_length - leg_ineffective_width / 2.0

        removed_area_first_moment: Annotated[
            float,
            symbol(
                id="Q_loss",
                glyph="Q_{loss}",
                description="First moment of the four removed toe strips about outer top face",
                unit="mm^3",
            ),
        ] = (
            2.0 * leg_ineffective_area * (thickness / 2.0)
            + 2.0 * leg_ineffective_area * vertical_loss_centroid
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
                id="e_N_z",
                glyph="e_{N,z}",
                description="Shift of y-y centroidal axis along z-z, c_b - c_b,eff (positive toward outer top face)",
                unit="mm",
                comment="Cl. 6.2.2.5(4); induces ΔM_Ed,y = N_Ed · e_N,z",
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
        "leg_slenderness_ratio": gross_profile["leg_slenderness_ratio"],
        "centroid_from_toe_z": gross_profile["centroid_from_toe_z"],
        "centroid_offset_y": gross_profile["centroid_offset_y"],
        "second_moment_y": gross_profile["second_moment_y"],
        "second_moment_z": gross_profile["second_moment_z"],
        "radius_of_gyration_y": gross_profile["radius_of_gyration_y"],
        "radius_of_gyration_z": gross_profile["radius_of_gyration_z"],
        "governing_yield_strength": material["yield_strength"],
        "reduction_factor": plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "centroid_shift_z": centroid_shift_z,
    }
