"""Effective section properties in pure major-axis bending (y-y) for back-to-back equal angles."""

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
    calculate as reduce_outstand,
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
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-equal-angles-effective-bending",
    title="EN 1993: Back-to-back equal angles effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
            "yield_strength",
            "section_class",
            "neutral_axis_shift",
            "effective_second_moment_y",
            "stem_sc_effective_modulus",
            "flange_fc_effective_modulus",
            "effective_modulus_y",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending (y-y)",
    root=True,
)
def calculate(
    side_length: SideLength = 65.0,
    thickness: LegThickness = 7.0,
    root_radius: RootRadius = 9.0,
    toe_radius: ToeRadius = 4.5,
    angle_spacing: AngleSpacing = 0.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius < side_length - thickness
    ), "Flat outstand width h_t - t_t - r_root must be positive"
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
            "- Pure bending about horizontal axis y-y in both senses (stem tips in compression and top flanges in compression).\n"
            "- Follows the EN 1993-1-5 Cl. 4.3(4) single-pass procedure in Case 2 (flanges reduced first, then root-compressed stems); mode 2 clamps ψ_sf at -1.0.\n"
            "- Deducts rectangular strips of thickness t_t without toe-fillet overlap and computes W_eff,y to gross extreme fibres.\n"
            "- Assumes composite action (y-y properties are independent of s_t); excludes z-z bending, shear, axial loads, and LTB."
        ),
    )

    profile = section_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
    )
    material = select_yield_strength(
        thickness=thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="outstand-geometry", title="Outstand geometry and material factor"
    ):
        material_factor: Annotated[
            float,
            symbol(
                id="eps_t",
                glyph="ε_{t}",
                description="Steel grade factor (Table 5.2)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        centroid_from_flange: Annotated[
            float,
            symbol(
                id="z_c",
                glyph="z_{c}",
                description="Distance from outer top flange face to gross centroidal axis y-y",
                unit="mm",
            ),
        ] = side_length - profile["centroid_from_toe_z"]

        root_tangent_from_flange: Annotated[
            float,
            symbol(
                id="z_r",
                glyph="z_{r}",
                description="Distance from outer top flange face to root-fillet tangent",
                unit="mm",
            ),
        ] = thickness + root_radius

        outstand_flat_width: Annotated[
            float,
            symbol(
                id="c_out",
                glyph="c_{out}",
                description="Flat outstand width (Table 5.2 sheet 2)",
                unit="mm",
            ),
        ] = side_length - root_tangent_from_flange

        outstand_slenderness_ratio: Annotated[
            float,
            symbol(
                id="ct_out",
                glyph="λ_{ct,out}",
                description="Outstand width-to-thickness ratio c_out / t_t",
                unit="",
            ),
        ] = outstand_flat_width / thickness

        gross_flange_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y_fl",
                glyph="W_{el,y,fl}",
                description="Gross elastic section modulus about y-y to outer top flange face",
                unit="mm^3",
            ),
        ] = profile["second_moment_y"] / centroid_from_flange

    with document_section(
        id="stem-comp-stress",
        title="Case 1: Stem tips in compression — stress gradient",
    ):
        stem_sc_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_sc",
                glyph="ψ_{sc}",
                description="Elastic stress ratio at stem root relative to compressed free tip",
                unit="",
            ),
        ] = (
            root_tangent_from_flange - centroid_from_flange
        ) / profile["centroid_from_toe_z"]

        stem_sc_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_sc",
                glyph="b_{c,sc}",
                description="Compressed flat width of each vertical stem outstand (elastic)",
                unit="mm",
            ),
        ] = (
            outstand_flat_width
            if stem_sc_stress_ratio >= 0.0
            else outstand_flat_width / (1.0 - stem_sc_stress_ratio)
        )

    stem_tip_plate = reduce_outstand(
        slenderness_ratio=outstand_slenderness_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=stem_sc_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="stem-comp-effective",
        title="Case 1: Stem tips in compression — classification and effective properties",
    ):
        stem_sc_class3_limit: Annotated[
            float,
            symbol(
                id="c3_sc",
                glyph="λ_{3,sc}",
                description="Class 3 slenderness limit (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(stem_tip_plate["buckling_factor"])

        stem_sc_class: Annotated[
            int,
            symbol(
                id="C_sc",
                glyph="C_{sc}",
                description="Cross-section class for stem tips in compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness_ratio <= 9.0 * material_factor
            else 2
            if outstand_slenderness_ratio <= 10.0 * material_factor
            else 3
            if outstand_slenderness_ratio <= stem_sc_class3_limit
            else 4
        )

        stem_sc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_sc",
                glyph="b_{lost,sc}",
                description="Ineffective width removed from each compressed vertical stem",
                unit="mm",
            ),
        ] = (
            (1.0 - stem_tip_plate["reduction_factor"]) * stem_sc_compressed_width
            if stem_sc_class == 4
            else 0.0
        )

        stem_sc_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_sc",
                glyph="b_{eff,sc}",
                description="Effective compressed width of each vertical stem outstand",
                unit="mm",
            ),
        ] = stem_sc_compressed_width - stem_sc_lost_width

        stem_sc_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_sc",
                glyph="A_{lost,sc}",
                description="Total ineffective area removed from the two compressed stems (Case 1)",
                unit="mm^2",
            ),
        ] = 2.0 * stem_sc_lost_width * thickness

        stem_sc_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_sc",
                glyph="A_{eff,sc}",
                description="Effective cross-sectional area (stem tips in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - stem_sc_lost_area

        stem_sc_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_sc",
                glyph="z_{lost,sc}",
                description="Centroid of removed stem strips from outer top flange face (Case 1)",
                unit="mm",
            ),
        ] = (
            side_length - stem_sc_compressed_width + stem_sc_lost_width / 2.0
            if stem_sc_stress_ratio < 0.0
            else side_length - stem_sc_lost_width / 2.0
        )

        stem_sc_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_sc",
                glyph="e_{N,sc}",
                description="Centroidal axis shift upward toward top tension flanges",
                unit="mm",
            ),
        ] = (
            0.0
            if stem_sc_class != 4
            else (stem_sc_lost_area * (stem_sc_lost_centroid - centroid_from_flange))
            / stem_sc_effective_area
        )

        stem_sc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_sc",
                glyph="z_{ce,sc}",
                description="Distance from outer top flange face to effective centroid y-y",
                unit="mm",
            ),
        ] = centroid_from_flange - stem_sc_neutral_axis_shift

        stem_sc_tip_distance: Annotated[
            float,
            symbol(
                id="z_tip_sc",
                glyph="z_{tip,sc}",
                description="Distance from effective centroid y-y to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["centroid_from_toe_z"] + stem_sc_neutral_axis_shift

        stem_sc_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_sc",
                glyph="I_{lost,sc}",
                description="Second moment of area of removed stem strips about gross axis y-y",
                unit="mm^4",
            ),
        ] = (
            2.0 * thickness * stem_sc_lost_width**3 / 12.0
            + stem_sc_lost_area * (stem_sc_lost_centroid - centroid_from_flange) ** 2
        )

        stem_sc_effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_sc",
                glyph="I_{eff,sc}",
                description="Effective second moment of area about y-y (stem tips in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - stem_sc_lost_second_moment
            - stem_sc_effective_area * stem_sc_neutral_axis_shift**2
        )

        stem_sc_modulus_flange: Annotated[
            float,
            symbol(
                id="W_eff_fl_sc",
                glyph="W_{eff,fl,sc}",
                description="Effective modulus to outer top tension flange face (Case 1)",
                unit="mm^3",
            ),
        ] = stem_sc_effective_second_moment / stem_sc_effective_centroid

        stem_sc_modulus_tip: Annotated[
            float,
            symbol(
                id="W_eff_tip_sc",
                glyph="W_{eff,tip,sc}",
                description="Effective modulus to gross compressed stem tips (Case 1)",
                unit="mm^3",
            ),
        ] = stem_sc_effective_second_moment / stem_sc_tip_distance

        stem_sc_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_sc",
                glyph="W_{eff,sc}",
                description="Minimum effective section modulus about y-y (Case 1)",
                unit="mm^3",
            ),
        ] = min(stem_sc_modulus_flange, stem_sc_modulus_tip)

    flange_plate = reduce_outstand(
        slenderness_ratio=outstand_slenderness_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(
        id="flange-comp-flange",
        title="Case 2: Flanges in compression — flange outstands and stem stress ratio",
    ):
        flange_fc_class: Annotated[
            int,
            symbol(
                id="C_fl_fc",
                glyph="C_{fl,fc}",
                description="Flange outstand class in uniform compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness_ratio <= 9.0 * material_factor
            else 2
            if outstand_slenderness_ratio <= 10.0 * material_factor
            else 3
            if outstand_slenderness_ratio <= 14.0 * material_factor
            else 4
        )

        flange_fc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fl",
                glyph="b_{lost,fl}",
                description="Ineffective width removed at each free outer flange toe",
                unit="mm",
            ),
        ] = (
            (1.0 - flange_plate["reduction_factor"]) * outstand_flat_width
            if flange_fc_class == 4
            else 0.0
        )

        flange_fc_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fl",
                glyph="A_{lost,fl}",
                description="Total ineffective area removed from the two flange outstands",
                unit="mm^2",
            ),
        ] = 2.0 * flange_fc_lost_width * thickness

        flange_fc_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_fl",
                glyph="z_{lost,fl}",
                description="Centroid of removed flange strips from outer top flange face",
                unit="mm",
            ),
        ] = thickness / 2.0

        flange_fc_area_after_flange: Annotated[
            float,
            symbol(
                id="A_ef_fl",
                glyph="A_{ef,fl}",
                description="Section area with effective flanges and gross stems",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_fc_lost_area

        flange_fc_centroid_after_flange: Annotated[
            float,
            symbol(
                id="z_c_fl",
                glyph="z_{c,fl}",
                description="Centroid depth from outer top flange face after flange reduction",
                unit="mm",
            ),
        ] = (
            centroid_from_flange
            + flange_fc_lost_area
            * (centroid_from_flange - flange_fc_lost_centroid)
            / flange_fc_area_after_flange
        )

        stem_fc_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_sf",
                glyph="b_{c,sf}",
                description="Root-compressed flat depth of each vertical stem (Case 2)",
                unit="mm",
            ),
        ] = max(0.0, flange_fc_centroid_after_flange - root_tangent_from_flange)

        stem_fc_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_sf",
                glyph="ψ_{sf}",
                description="Stem stress ratio clamped to Table 4.2 lower bound -1.0 (root compression)",
                unit="",
            ),
        ] = (
            max(
                -1.0,
                (flange_fc_centroid_after_flange - side_length)
                / max(stem_fc_compressed_width, 1e-6),
            )
            if stem_fc_compressed_width > 0.0
            else -1.0
        )

    stem_root_plate = reduce_outstand(
        slenderness_ratio=outstand_slenderness_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=stem_fc_stress_ratio,
        stress_mode=2,
    )

    with document_section(
        id="flange-comp-effective",
        title="Case 2: Flanges in compression — stem root check and effective properties",
    ):
        stem_fc_class3_limit: Annotated[
            float,
            symbol(
                id="c3_sf",
                glyph="λ_{3,sf}",
                description="Stem root-compressed Class 3 limit (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(stem_root_plate["buckling_factor"])

        stem_fc_class: Annotated[
            int,
            symbol(
                id="C_sf",
                glyph="C_{sf}",
                description="Stem root-compressed class (4 if slender, else 1)",
                unit="",
            ),
        ] = (
            4
            if (
                stem_fc_compressed_width > 0.0
                and outstand_slenderness_ratio > stem_fc_class3_limit
            )
            else 1
        )

        flange_fc_section_class: Annotated[
            int,
            symbol(
                id="C_fc",
                glyph="C_{fc}",
                description="Cross-section class for flanges in compression (1 to 4)",
                unit="",
            ),
        ] = max(flange_fc_class, stem_fc_class)

        stem_fc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_sf",
                glyph="b_{lost,sf}",
                description="Ineffective width removed per stem adjacent to neutral axis z_c,fl",
                unit="mm",
            ),
        ] = (
            (1.0 - stem_root_plate["reduction_factor"]) * stem_fc_compressed_width
            if stem_fc_class == 4
            else 0.0
        )

        stem_fc_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_sf",
                glyph="A_{lost,sf}",
                description="Total ineffective area removed from the two root-compressed stems",
                unit="mm^2",
            ),
        ] = 2.0 * stem_fc_lost_width * thickness

        stem_fc_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_sf",
                glyph="z_{lost,sf}",
                description="Centroid of removed stem strips from outer top flange face (Case 2)",
                unit="mm",
            ),
        ] = flange_fc_centroid_after_flange - stem_fc_lost_width / 2.0

        flange_fc_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_fc",
                glyph="A_{eff,fc}",
                description="Effective cross-sectional area (flanges in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_fc_lost_area - stem_fc_lost_area

        flange_fc_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_fc",
                glyph="e_{N,fc}",
                description="Centroidal axis shift downward toward bottom tension stem tips",
                unit="mm",
            ),
        ] = (
            0.0
            if flange_fc_section_class != 4
            else (
                flange_fc_lost_area * (centroid_from_flange - flange_fc_lost_centroid)
                + stem_fc_lost_area * (centroid_from_flange - stem_fc_lost_centroid)
            )
            / flange_fc_effective_area
        )

        flange_fc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_fc",
                glyph="z_{ce,fc}",
                description="Distance from outer top flange face to effective centroid y-y",
                unit="mm",
            ),
        ] = centroid_from_flange + flange_fc_neutral_axis_shift

        flange_fc_tip_distance: Annotated[
            float,
            symbol(
                id="z_tip_fc",
                glyph="z_{tip,fc}",
                description="Distance from effective centroid y-y to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["centroid_from_toe_z"] - flange_fc_neutral_axis_shift

        flange_fc_lost_flange_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fl",
                glyph="I_{lost,fl}",
                description="Second moment of area of removed flange strips about gross axis y-y",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_fc_lost_width * thickness**3 / 12.0
            + flange_fc_lost_area
            * (centroid_from_flange - flange_fc_lost_centroid) ** 2
        )

        flange_fc_lost_stem_inertia: Annotated[
            float,
            symbol(
                id="I_lost_sf",
                glyph="I_{lost,sf}",
                description="Second moment of area of removed stem strips about gross axis y-y",
                unit="mm^4",
            ),
        ] = (
            2.0 * thickness * stem_fc_lost_width**3 / 12.0
            + stem_fc_lost_area * (centroid_from_flange - stem_fc_lost_centroid) ** 2
        )

        flange_fc_effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_fc",
                glyph="I_{eff,fc}",
                description="Effective second moment of area about y-y (flanges in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - flange_fc_lost_flange_inertia
            - flange_fc_lost_stem_inertia
            - flange_fc_effective_area * flange_fc_neutral_axis_shift**2
        )

        flange_fc_modulus_flange: Annotated[
            float,
            symbol(
                id="W_eff_fl_fc",
                glyph="W_{eff,fl,fc}",
                description="Effective modulus to outer top compressed flange face (Case 2)",
                unit="mm^3",
            ),
        ] = flange_fc_effective_second_moment / flange_fc_effective_centroid

        flange_fc_modulus_tip: Annotated[
            float,
            symbol(
                id="W_eff_tip_fc",
                glyph="W_{eff,tip,fc}",
                description="Effective modulus to gross bottom tension stem tips (Case 2)",
                unit="mm^3",
            ),
        ] = flange_fc_effective_second_moment / flange_fc_tip_distance

        flange_fc_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_fc",
                glyph="W_{eff,fc}",
                description="Minimum effective section modulus about y-y (Case 2)",
                unit="mm^3",
            ),
        ] = min(flange_fc_modulus_flange, flange_fc_modulus_tip)

    with document_section(
        id="governing-summary", title="Governing pure-bending summary (axis y-y)"
    ):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing cross-section class across both y-y bending senses (1 to 4)",
                unit="",
            ),
        ] = max(stem_sc_class, flange_fc_section_class)

        stem_sc_governs: Annotated[
            int,
            symbol(
                id="gov_sc",
                glyph="δ_{sc}",
                description="Bending-sense indicator (1 = stem compression governs W_eff,y, 0 = flange)",
                unit="",
            ),
        ] = (
            1
            if stem_sc_effective_modulus <= flange_fc_effective_modulus
            else 0
        )

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective area for the bending sense governing W_eff,y",
                unit="mm^2",
            ),
        ] = (
            stem_sc_effective_area
            if stem_sc_governs == 1
            else flange_fc_effective_area
        )

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Neutral-axis shift magnitude for the governing bending sense",
                unit="mm",
            ),
        ] = (
            stem_sc_neutral_axis_shift
            if stem_sc_governs == 1
            else flange_fc_neutral_axis_shift
        )

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about y-y for governing sense",
                unit="mm^4",
            ),
        ] = (
            stem_sc_effective_second_moment
            if stem_sc_governs == 1
            else flange_fc_effective_second_moment
        )

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing minimum effective section modulus about axis y-y",
                unit="mm^3",
            ),
        ] = min(stem_sc_effective_modulus, flange_fc_effective_modulus)

    return {
        "area": profile["area"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "gross_flange_modulus_y": gross_flange_modulus_y,
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "yield_strength": material["yield_strength"],
        "stem_sc_class": stem_sc_class,
        "stem_sc_effective_area": stem_sc_effective_area,
        "stem_sc_neutral_axis_shift": stem_sc_neutral_axis_shift,
        "stem_sc_effective_second_moment": stem_sc_effective_second_moment,
        "stem_sc_effective_modulus": stem_sc_effective_modulus,
        "flange_fc_section_class": flange_fc_section_class,
        "flange_fc_effective_area": flange_fc_effective_area,
        "flange_fc_neutral_axis_shift": flange_fc_neutral_axis_shift,
        "flange_fc_effective_second_moment": flange_fc_effective_second_moment,
        "flange_fc_effective_modulus": flange_fc_effective_modulus,
        "section_class": section_class,
        "effective_area": effective_area,
        "neutral_axis_shift": neutral_axis_shift,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_modulus_y": effective_modulus_y,
    }
