"""Effective section properties in pure bending for a hot-rolled equal leg angle."""

import math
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
    calculate as outstand_reduction,
)
from _cso_bindings.steel.en1993.equal_leg_angle.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    LegThickness,
    RootRadius,
    SideLength,
    ToeRadius,
)


@calculation(
    id="en1993-equal-leg-angle-effective-bending",
    title="EN 1993: Equal leg angle effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
            "yield_strength",
            "section_class",
            "effective_second_moment_y",
            "tip_effective_modulus_y",
            "heel_effective_modulus_y",
            "effective_modulus_y",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
    root=True,
)
def calculate(
    side_length: SideLength = 100.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 16.0,
    toe_radius: ToeRadius = 8.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert (
        root_radius < side_length - thickness
    ), "Flat outstand width h_t - t_t - r_root must be positive"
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
            "Equal leg angle with leg h_t, thickness t_t, r_root = r_1, "
            "r_toe = r_2, and centroid C at c_t. Axes y-y and z-z parallel the "
            "legs, with major u-u and minor v-v."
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
            "- Pure bending about leg-parallel axis y-y assumes continuous restraint against z-z bending and twist (I_yz != 0).\n"
            "- Evaluates both senses (tip in compression and heel in compression) in one pass per EN 1993-1-5 Cl. 4.3(4); mode 2 clamps ψ at -1.0.\n"
            "- Deducts rectangular strips of thickness t_t without toe-fillet overlap and computes W_eff,y to gross extreme fibres.\n"
            "- For unrestrained bending, use principal-axis moduli W_el,u and W_el,v."
        ),
    )

    profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="outstand-geometry", title="Outstand slenderness and material factor"
    ):
        flat_outstand_width: Annotated[
            float,
            symbol(
                id="c_out",
                glyph="c_{out}",
                description="Flat outstand width of each leg (Table 5.2)",
                unit="mm",
            ),
        ] = side_length - thickness - root_radius

        outstand_slenderness: Annotated[
            float,
            symbol(
                id="lambda_ct",
                glyph="λ_{ct}",
                description="Flat outstand width-to-thickness ratio c / t",
                unit="",
            ),
        ] = flat_outstand_width / thickness

        material_factor: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor (Table 5.2)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

    with document_section(
        id="tip-stress-ratio", title="Tip in compression: stress gradient"
    ):
        tip_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_tip",
                glyph="ψ_{tip}",
                description="Elastic stress ratio sigma_root / sigma_tip on vertical-leg flat outstand",
                unit="",
            ),
        ] = (thickness + root_radius - profile["centroid_distance"]) / (
            side_length - profile["centroid_distance"]
        )

    tip_web_plate = outstand_reduction(
        slenderness_ratio=outstand_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=tip_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="tip-effective",
        title="Tip in compression: classification and effective properties",
    ):
        tip_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_tip",
                glyph="λ_{1,tip}",
                description="Class 1 c/t limit for outstand tip in compression",
                unit="",
            ),
        ] = 9.0 * material_factor

        tip_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_tip",
                glyph="λ_{2,tip}",
                description="Class 2 c/t limit for outstand tip in compression",
                unit="",
            ),
        ] = 10.0 * material_factor

        tip_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_tip",
                glyph="λ_{3,tip}",
                description="Class 3 c/t limit for outstand tip in compression",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(tip_web_plate["buckling_factor"])

        section_class_tip: Annotated[
            int,
            symbol(
                id="C_tip",
                glyph="C_{tip}",
                description="Cross-section class for y-y bending with vertical-leg tip in compression",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness <= tip_class1_limit
            else 2
            if outstand_slenderness <= tip_class2_limit
            else 3
            if outstand_slenderness <= tip_class3_limit
            else 4
        )

        tip_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_tip",
                glyph="b_{c,tip}",
                description="Elastic compressed width of vertical-leg flat outstand",
                unit="mm",
            ),
        ] = (
            flat_outstand_width / (1.0 - tip_stress_ratio)
            if tip_stress_ratio < 0.0
            else flat_outstand_width
        )

        tip_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_tip",
                glyph="b_{eff,tip}",
                description="Effective compressed width of vertical-leg flat outstand",
                unit="mm",
            ),
        ] = (
            tip_web_plate["reduction_factor"] * tip_compression_depth
            if section_class_tip == 4
            else tip_compression_depth
        )

        tip_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_tip",
                glyph="b_{lost,tip}",
                description="Ineffective width deducted from vertical-leg compressed zone",
                unit="mm",
            ),
        ] = tip_compression_depth - tip_effective_width

        tip_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_tip",
                glyph="A_{lost,tip}",
                description="Ineffective area deducted from vertical-leg compressed zone",
                unit="mm^2",
            ),
        ] = tip_lost_width * thickness

        tip_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_tip",
                glyph="A_{eff,tip}",
                description="Effective area in y-y bending (tip in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - tip_lost_area

        tip_lost_centroid_z: Annotated[
            float,
            symbol(
                id="z_lost_tip",
                glyph="z_{lost,tip}",
                description="Distance from outer heel back to centroid of deducted vertical-leg strip",
                unit="mm",
            ),
        ] = (
            side_length - tip_compression_depth + tip_lost_width / 2.0
            if tip_stress_ratio < 0.0
            else side_length - tip_lost_width / 2.0
        )

        tip_effective_centroid_z: Annotated[
            float,
            symbol(
                id="z_eff_tip",
                glyph="z_{eff,tip}",
                description="Distance from outer heel back to effective centroid (tip in compression)",
                unit="mm",
            ),
        ] = (
            profile["area"] * profile["centroid_distance"]
            - tip_lost_area * tip_lost_centroid_z
        ) / tip_effective_area

        tip_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_tip",
                glyph="e_{N,tip}",
                description="Shift of y-y neutral axis relative to gross centroid (tip in compression)",
                unit="mm",
            ),
        ] = tip_effective_centroid_z - profile["centroid_distance"]

        tip_lost_inertia_y: Annotated[
            float,
            symbol(
                id="I_lost_y_tip",
                glyph="I_{lost,y,tip}",
                description="Second moment of area of deducted vertical-leg strip about gross y-y axis",
                unit="mm^4",
            ),
        ] = (
            thickness * tip_lost_width**3 / 12.0
            + tip_lost_area * (tip_lost_centroid_z - profile["centroid_distance"]) ** 2
        )

        tip_effective_inertia_y: Annotated[
            float,
            symbol(
                id="I_eff_y_tip",
                glyph="I_{eff,y,tip}",
                description="Effective second moment of area about y-y (tip in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - tip_lost_inertia_y
            - tip_effective_area * tip_neutral_axis_shift**2
        )

        tip_extreme_fibre_z: Annotated[
            float,
            symbol(
                id="z_max_tip",
                glyph="z_{max,tip}",
                description="Governing gross extreme-fibre distance from effective y-y axis (tip in compression)",
                unit="mm",
            ),
        ] = max(tip_effective_centroid_z, side_length - tip_effective_centroid_z)

        tip_effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y_tip",
                glyph="W_{eff,y,tip}",
                description="Effective elastic section modulus about y-y (tip in compression)",
                unit="mm^3",
            ),
        ] = tip_effective_inertia_y / tip_extreme_fibre_z

    with document_section(
        id="heel-stress-ratios", title="Heel in compression: stress gradients"
    ):
        heel_flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_hf",
                glyph="ψ_{hf}",
                description="Stress ratio across uniformly compressed horizontal-leg outstand",
                unit="",
            ),
        ] = 1.0

        heel_web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_hw",
                glyph="b_{c,hw}",
                description="Elastic compressed width of vertical-leg flat outstand near root",
                unit="mm",
            ),
        ] = max(0.0, profile["centroid_distance"] - (thickness + root_radius))

        heel_web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_hw",
                glyph="ψ_{hw}",
                description="Elastic stress ratio sigma_tip / sigma_root of vertical-leg outstand",
                unit="",
            ),
        ] = (
            (profile["centroid_distance"] - side_length)
            / (profile["centroid_distance"] - thickness - root_radius)
            if profile["centroid_distance"] > thickness + root_radius
            else -1.0
        )

        heel_web_stress_ratio_table: Annotated[
            float,
            symbol(
                id="psi_hw_tab",
                glyph="ψ_{hw,tab}",
                description="Vertical-leg stress ratio capped at Table 4.2 lower bound -1.0",
                unit="",
            ),
        ] = max(-1.0, min(1.0, heel_web_stress_ratio))

    heel_flange_plate = outstand_reduction(
        slenderness_ratio=outstand_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=heel_flange_stress_ratio,
        stress_mode=1,
    )
    heel_web_plate = outstand_reduction(
        slenderness_ratio=outstand_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=heel_web_stress_ratio_table,
        stress_mode=2,
    )

    with document_section(
        id="heel-effective",
        title="Heel in compression: classification and effective properties",
    ):
        heel_flange_class: Annotated[
            int,
            symbol(
                id="C_hf",
                glyph="C_{hf}",
                description="Class of uniformly compressed horizontal leg (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness <= 9.0 * material_factor
            else 2
            if outstand_slenderness <= 10.0 * material_factor
            else 3
            if outstand_slenderness <= 14.0 * material_factor
            else 4
        )

        heel_web_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_hw",
                glyph="λ_{3,hw}",
                description="Class 3 c/t limit for root-compressed vertical leg",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(heel_web_plate["buckling_factor"])

        heel_web_class: Annotated[
            int,
            symbol(
                id="C_hw",
                glyph="C_{hw}",
                description="Class of vertical leg in heel-in-compression",
                unit="",
            ),
        ] = (
            4
            if (
                profile["centroid_distance"] > thickness + root_radius
                and outstand_slenderness > heel_web_class3_limit
            )
            else 1
        )

        section_class_heel: Annotated[
            int,
            symbol(
                id="C_heel",
                glyph="C_{heel}",
                description="Cross-section class for y-y bending with heel in compression",
                unit="",
            ),
        ] = max(heel_flange_class, heel_web_class)

        heel_flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_hf",
                glyph="b_{eff,hf}",
                description="Effective width of uniformly compressed horizontal-leg outstand",
                unit="mm",
            ),
        ] = (
            heel_flange_plate["reduction_factor"] * flat_outstand_width
            if heel_flange_class == 4
            else flat_outstand_width
        )

        heel_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_hf",
                glyph="b_{lost,hf}",
                description="Ineffective width deducted at free horizontal-leg toe",
                unit="mm",
            ),
        ] = flat_outstand_width - heel_flange_effective_width

        heel_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_hf",
                glyph="A_{lost,hf}",
                description="Ineffective area deducted from horizontal-leg toe",
                unit="mm^2",
            ),
        ] = heel_flange_lost_width * thickness

        heel_web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_hw",
                glyph="b_{eff,hw}",
                description="Effective compressed width of vertical-leg flat outstand near root",
                unit="mm",
            ),
        ] = (
            heel_web_plate["reduction_factor"] * heel_web_compression_depth
            if heel_web_class == 4
            else heel_web_compression_depth
        )

        heel_web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_hw",
                glyph="b_{lost,hw}",
                description="Ineffective width deducted from vertical-leg compressed zone",
                unit="mm",
            ),
        ] = heel_web_compression_depth - heel_web_effective_width

        heel_web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_hw",
                glyph="A_{lost,hw}",
                description="Ineffective area deducted from vertical-leg root-compressed zone",
                unit="mm^2",
            ),
        ] = heel_web_lost_width * thickness

        heel_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_heel",
                glyph="A_{eff,heel}",
                description="Effective area in y-y bending (heel in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - heel_flange_lost_area - heel_web_lost_area

        heel_flange_lost_centroid_z: Annotated[
            float,
            symbol(
                id="z_lost_hf",
                glyph="z_{lost,hf}",
                description="Distance from outer heel back to centroid of deducted horizontal-leg strip",
                unit="mm",
            ),
        ] = thickness / 2.0

        heel_web_lost_centroid_z: Annotated[
            float,
            symbol(
                id="z_lost_hw",
                glyph="z_{lost,hw}",
                description="Distance from outer heel back to centroid of deducted vertical-leg strip",
                unit="mm",
            ),
        ] = profile["centroid_distance"] - heel_web_lost_width / 2.0

        heel_effective_centroid_z: Annotated[
            float,
            symbol(
                id="z_eff_heel",
                glyph="z_{eff,heel}",
                description="Distance from outer heel back to effective centroid (heel in compression)",
                unit="mm",
            ),
        ] = (
            profile["area"] * profile["centroid_distance"]
            - heel_flange_lost_area * heel_flange_lost_centroid_z
            - heel_web_lost_area * heel_web_lost_centroid_z
        ) / heel_effective_area

        heel_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_heel",
                glyph="e_{N,heel}",
                description="Shift of y-y neutral axis relative to gross centroid (heel in compression)",
                unit="mm",
            ),
        ] = heel_effective_centroid_z - profile["centroid_distance"]

        heel_flange_lost_inertia_y: Annotated[
            float,
            symbol(
                id="I_lost_y_hf",
                glyph="I_{lost,y,hf}",
                description="Second moment of area of deducted horizontal-leg strip about gross y-y axis",
                unit="mm^4",
            ),
        ] = (
            heel_flange_lost_width * thickness**3 / 12.0
            + heel_flange_lost_area
            * (heel_flange_lost_centroid_z - profile["centroid_distance"]) ** 2
        )

        heel_web_lost_inertia_y: Annotated[
            float,
            symbol(
                id="I_lost_y_hw",
                glyph="I_{lost,y,hw}",
                description="Second moment of area of deducted vertical-leg strip about gross y-y axis",
                unit="mm^4",
            ),
        ] = (
            thickness * heel_web_lost_width**3 / 12.0
            + heel_web_lost_area
            * (heel_web_lost_centroid_z - profile["centroid_distance"]) ** 2
        )

        heel_effective_inertia_y: Annotated[
            float,
            symbol(
                id="I_eff_y_heel",
                glyph="I_{eff,y,heel}",
                description="Effective second moment of area about y-y (heel in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - heel_flange_lost_inertia_y
            - heel_web_lost_inertia_y
            - heel_effective_area * heel_neutral_axis_shift**2
        )

        heel_extreme_fibre_z: Annotated[
            float,
            symbol(
                id="z_max_heel",
                glyph="z_{max,heel}",
                description="Governing gross extreme-fibre distance from effective y-y axis (heel in compression)",
                unit="mm",
            ),
        ] = max(heel_effective_centroid_z, side_length - heel_effective_centroid_z)

        heel_effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y_heel",
                glyph="W_{eff,y,heel}",
                description="Effective elastic section modulus about y-y (heel in compression)",
                unit="mm^3",
            ),
        ] = heel_effective_inertia_y / heel_extreme_fibre_z

    with document_section(
        id="governing-summary", title="Governing summary (restrained y-y / z-z)"
    ):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing section class across both bending senses about y-y",
                unit="",
            ),
        ] = max(section_class_tip, section_class_heel)

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Governing minimum effective second moment of area about y-y",
                unit="mm^4",
            ),
        ] = min(tip_effective_inertia_y, heel_effective_inertia_y)

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing minimum effective elastic section modulus about y-y",
                unit="mm^3",
            ),
        ] = min(tip_effective_modulus_y, heel_effective_modulus_y)

    return {
        "area": profile["area"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_u": profile["second_moment_u"],
        "second_moment_v": profile["second_moment_v"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_u": profile["elastic_modulus_u"],
        "elastic_modulus_v": profile["elastic_modulus_v"],
        "yield_strength": material["yield_strength"],
        "section_class_tip": section_class_tip,
        "tip_effective_area": tip_effective_area,
        "tip_neutral_axis_shift": tip_neutral_axis_shift,
        "tip_effective_inertia_y": tip_effective_inertia_y,
        "tip_effective_modulus_y": tip_effective_modulus_y,
        "section_class_heel": section_class_heel,
        "heel_effective_area": heel_effective_area,
        "heel_neutral_axis_shift": heel_neutral_axis_shift,
        "heel_effective_inertia_y": heel_effective_inertia_y,
        "heel_effective_modulus_y": heel_effective_modulus_y,
        "section_class": section_class,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_modulus_y": effective_modulus_y,
    }
