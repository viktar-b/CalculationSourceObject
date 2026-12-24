"""Effective section properties in pure major-axis bending for a tee split from an I-section."""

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
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.en1993.tee_split_from_i.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-effective-bending",
    title="EN 1993: Tee split from I-section effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_second_moment_y",
            "effective_modulus_y",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure major-axis bending",
    root=True,
)
def calculate(
    section_breadth: SectionBreadth = 100.0,
    section_depth: SectionDepth = 150.0,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 or EN 10025-4."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tee split from an I-section with centroid C at C_y from the outer "
            "flange face and shear centre S. EN 1993-1-1 axes are flange y-y "
            "and symmetry z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Pure bending about axis y-y in both senses: Case A (stem tip in compression) and Case B (flange in compression).\n"
            "- Iterates Class 4 Case A over three passes from gross geometry; Case B follows EN 1993-1-5 Cl. 4.3(4) in one pass.\n"
            "- Uses clear stem outstand c_w,clr below root fillets, exact fillet-zone y_pna, and separate element f_y for ε_w and ε_f.\n"
            "- Clamps mode-2 root-compressed stem stress ratio ψ_w,rt at -1.0; excludes z-z bending, shear, axial loads, and LTB."
        ),
    )

    gross_section = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="outstand-geometry",
        title="Outstand dimensions, neutral axes and Case A stress ratio",
    ):
        root_end_depth: Annotated[
            float,
            symbol(
                id="z_rt",
                glyph="z_{rt}",
                description="Distance from outer flange face to end of root fillet",
                unit="mm",
            ),
        ] = flange_thickness + root_radius

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Clear flat width of one flange outstand",
                unit="mm",
            ),
        ] = (section_breadth - web_thickness - 2.0 * root_radius) / 2.0

        stem_clear_outstand_width: Annotated[
            float,
            symbol(
                id="c_w_clr",
                glyph="c_{w,clr}",
                description="Clear flat width of stem outstand below root fillet",
                unit="mm",
            ),
        ] = section_depth - root_end_depth

        stem_clear_slenderness_ratio: Annotated[
            float,
            symbol(
                id="lambda_cw",
                glyph="λ_{cw}",
                description="Clear flat stem outstand width-to-thickness ratio c_w,clr / t_w",
                unit="",
            ),
        ] = stem_clear_outstand_width / web_thickness

        stem_tip_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_w_tip",
                glyph="α_{w,tip}",
                description="Plastic compressed fraction of clear flat stem (tip in compression)",
                unit="",
            ),
        ] = min(
            1.0,
            (section_depth - gross_section["plastic_neutral_axis_y"])
            / stem_clear_outstand_width,
        )

        stem_root_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_w_rt",
                glyph="α_{w,rt}",
                description="Plastic compressed fraction of clear flat stem (flange in compression)",
                unit="",
            ),
        ] = max(
            0.0,
            (gross_section["plastic_neutral_axis_y"] - root_end_depth)
            / stem_clear_outstand_width,
        )

        stem_tip_stress_ratio_gross: Annotated[
            float,
            symbol(
                id="psi_w_tip_1",
                glyph="ψ_{w,tip,1}",
                description="Gross elastic stress ratio over clear stem (max compression at free tip)",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_end_depth - gross_section["centroid_from_flange"])
                / gross_section["centroid_from_toe"],
            ),
        )

    stem_tip_plate_1 = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_tip_stress_ratio_gross,
        stress_mode=1,
    )

    with document_section(
        id="stem-tip-pass-1",
        title="Case A: Stem tip in compression — classification and Pass 1",
    ):
        web_epsilon: Annotated[
            float,
            symbol(
                id="eps_w",
                glyph="ε_{w}",
                description="Steel grade material factor for web (stem)",
                unit="",
            ),
        ] = stem_tip_plate_1["epsilon"]

        stem_tip_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_st",
                glyph="λ_{1,st}",
                description="Class 1 stem slenderness limit (tip in compression)",
                unit="",
            ),
        ] = 9.0 * web_epsilon / stem_tip_compressed_fraction

        stem_tip_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_st",
                glyph="λ_{2,st}",
                description="Class 2 stem slenderness limit (tip in compression)",
                unit="",
            ),
        ] = 10.0 * web_epsilon / stem_tip_compressed_fraction

        stem_tip_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_st",
                glyph="λ_{3,st}",
                description="Class 3 stem slenderness limit (tip in compression)",
                unit="",
            ),
        ] = 21.0 * web_epsilon * math.sqrt(stem_tip_plate_1["buckling_factor"])

        stem_class_tip_compression: Annotated[
            int,
            symbol(
                id="C_st",
                glyph="C_{st}",
                description="Section class with stem tip in compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if stem_clear_slenderness_ratio <= stem_tip_class1_limit
            else 2
            if stem_clear_slenderness_ratio <= stem_tip_class2_limit
            else 3
            if stem_clear_slenderness_ratio <= stem_tip_class3_limit
            else 4
        )

        stem_tip_compressed_width_1: Annotated[
            float,
            symbol(
                id="b_c_st_1",
                glyph="b_{c,st,1}",
                description="Pass 1 compressed width of clear flat stem",
                unit="mm",
            ),
        ] = (
            section_depth - gross_section["centroid_from_flange"]
            if stem_tip_stress_ratio_gross < 0.0
            else stem_clear_outstand_width
        )

        stem_tip_lost_width_1: Annotated[
            float,
            symbol(
                id="b_lost_st_1",
                glyph="b_{lost,st,1}",
                description="Pass 1 ineffective stem width omitted from compressed zone",
                unit="mm",
            ),
        ] = (
            (1.0 - stem_tip_plate_1["reduction_factor"]) * stem_tip_compressed_width_1
            if stem_class_tip_compression == 4
            else 0.0
        )

        stem_tip_lost_area_1: Annotated[
            float,
            symbol(
                id="A_lost_st_1",
                glyph="A_{lost,st,1}",
                description="Pass 1 ineffective stem area omitted from compressed zone",
                unit="mm^2",
            ),
        ] = web_thickness * stem_tip_lost_width_1

        stem_tip_lost_centroid_1: Annotated[
            float,
            symbol(
                id="z_lost_st_1",
                glyph="z_{lost,st,1}",
                description="Pass 1 distance from outer flange face to omitted stem strip centroid",
                unit="mm",
            ),
        ] = (
            gross_section["centroid_from_flange"] + stem_tip_lost_width_1 / 2.0
            if stem_tip_stress_ratio_gross < 0.0
            else section_depth - stem_tip_lost_width_1 / 2.0
        )

        stem_tip_effective_centroid_1: Annotated[
            float,
            symbol(
                id="z_eff_st_1",
                glyph="z_{eff,st,1}",
                description="Pass 1 effective neutral-axis depth from outer flange face",
                unit="mm",
            ),
        ] = (
            gross_section["area"] * gross_section["centroid_from_flange"]
            - stem_tip_lost_area_1 * stem_tip_lost_centroid_1
        ) / (gross_section["area"] - stem_tip_lost_area_1)

        stem_tip_stress_ratio_2: Annotated[
            float,
            symbol(
                id="psi_w_tip_2",
                glyph="ψ_{w,tip,2}",
                description="Pass 2 elastic stress ratio over clear stem from Pass 1 neutral axis",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_end_depth - stem_tip_effective_centroid_1)
                / (section_depth - stem_tip_effective_centroid_1),
            ),
        )

    stem_tip_plate_2 = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_tip_stress_ratio_2,
        stress_mode=1,
    )

    with document_section(
        id="stem-tip-pass-2",
        title="Case A: Stem tip in compression — Pass 2 neutral-axis update",
    ):
        stem_tip_compressed_width_2: Annotated[
            float,
            symbol(
                id="b_c_st_2",
                glyph="b_{c,st,2}",
                description="Pass 2 compressed width of clear flat stem",
                unit="mm",
            ),
        ] = (
            section_depth - stem_tip_effective_centroid_1
            if stem_tip_stress_ratio_2 < 0.0
            else stem_clear_outstand_width
        )

        stem_tip_lost_width_2: Annotated[
            float,
            symbol(
                id="b_lost_st_2",
                glyph="b_{lost,st,2}",
                description="Pass 2 ineffective stem width omitted from compressed zone",
                unit="mm",
            ),
        ] = (
            (1.0 - stem_tip_plate_2["reduction_factor"]) * stem_tip_compressed_width_2
            if stem_class_tip_compression == 4
            else 0.0
        )

        stem_tip_lost_area_2: Annotated[
            float,
            symbol(
                id="A_lost_st_2",
                glyph="A_{lost,st,2}",
                description="Pass 2 ineffective stem area omitted from compressed zone",
                unit="mm^2",
            ),
        ] = web_thickness * stem_tip_lost_width_2

        stem_tip_lost_centroid_2: Annotated[
            float,
            symbol(
                id="z_lost_st_2",
                glyph="z_{lost,st,2}",
                description="Pass 2 distance from outer flange face to omitted stem strip centroid",
                unit="mm",
            ),
        ] = (
            stem_tip_effective_centroid_1 + stem_tip_lost_width_2 / 2.0
            if stem_tip_stress_ratio_2 < 0.0
            else section_depth - stem_tip_lost_width_2 / 2.0
        )

        stem_tip_effective_centroid_2: Annotated[
            float,
            symbol(
                id="z_eff_st_2",
                glyph="z_{eff,st,2}",
                description="Pass 2 effective neutral-axis depth from outer flange face",
                unit="mm",
            ),
        ] = (
            gross_section["area"] * gross_section["centroid_from_flange"]
            - stem_tip_lost_area_2 * stem_tip_lost_centroid_2
        ) / (gross_section["area"] - stem_tip_lost_area_2)

        stem_tip_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w_tip",
                glyph="ψ_{w,tip}",
                description="Converged Pass 3 elastic stress ratio over clear stem (max compression at free tip)",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_end_depth - stem_tip_effective_centroid_2)
                / (section_depth - stem_tip_effective_centroid_2),
            ),
        )

    stem_tip_plate = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_tip_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="stem-tip-compression",
        title="Case A: Stem tip in compression — converged effective properties",
    ):
        stem_tip_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_st",
                glyph="b_{c,st}",
                description="Converged compressed portion of clear flat stem width (Case A)",
                unit="mm",
            ),
        ] = (
            section_depth - stem_tip_effective_centroid_2
            if stem_tip_stress_ratio < 0.0
            else stem_clear_outstand_width
        )

        stem_tip_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_st",
                glyph="b_{eff,st}",
                description="Effective compressed width of clear flat stem (Case A)",
                unit="mm",
            ),
        ] = (
            stem_tip_plate["reduction_factor"] * stem_tip_compressed_width
            if stem_class_tip_compression == 4
            else stem_tip_compressed_width
        )

        stem_tip_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_st",
                glyph="b_{lost,st}",
                description="Ineffective stem width omitted from compressed zone (Case A)",
                unit="mm",
                comment="Next to Pass 2 NA z_eff,st,2 for ψ_w,tip < 0; at free tip for ψ_w,tip >= 0",
            ),
        ] = stem_tip_compressed_width - stem_tip_effective_width

        stem_tip_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_st",
                glyph="A_{lost,st}",
                description="Ineffective stem area omitted from compressed zone (Case A)",
                unit="mm^2",
            ),
        ] = web_thickness * stem_tip_lost_width

        effective_area_stem_compression: Annotated[
            float,
            symbol(
                id="A_eff_st",
                glyph="A_{eff,st}",
                description="Effective cross-sectional area (stem tip in compression)",
                unit="mm^2",
            ),
        ] = gross_section["area"] - stem_tip_lost_area

        stem_tip_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_st",
                glyph="z_{lost,st}",
                description="Distance from outer flange face to omitted stem strip centroid (Case A)",
                unit="mm",
            ),
        ] = (
            stem_tip_effective_centroid_2 + stem_tip_lost_width / 2.0
            if stem_tip_stress_ratio < 0.0
            else section_depth - stem_tip_lost_width / 2.0
        )

        stem_tip_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_st",
                glyph="d_{st}",
                description="Distance from gross centroid to omitted stem strip centroid (Case A)",
                unit="mm",
            ),
        ] = stem_tip_lost_centroid - gross_section["centroid_from_flange"]

        neutral_axis_shift_stem_compression: Annotated[
            float,
            symbol(
                id="e_N_st",
                glyph="e_{N,st}",
                description="Neutral axis shift toward flange (stem tip in compression)",
                unit="mm",
            ),
        ] = (
            stem_tip_lost_area * stem_tip_lost_lever_arm
            / effective_area_stem_compression
        )

        stem_tip_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_st",
                glyph="I_{lost,st}",
                description="Second moment of area of omitted stem strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            web_thickness * stem_tip_lost_width**3 / 12.0
            + stem_tip_lost_area * stem_tip_lost_lever_arm**2
        )

        effective_second_moment_stem_compression: Annotated[
            float,
            symbol(
                id="I_eff_st",
                glyph="I_{eff,st}",
                description="Effective second moment of area about y-y (stem tip in compression)",
                unit="mm^4",
            ),
        ] = (
            gross_section["second_moment_y"]
            - stem_tip_lost_second_moment
            - effective_area_stem_compression
            * neutral_axis_shift_stem_compression**2
        )

        effective_modulus_flange_stem_compression: Annotated[
            float,
            symbol(
                id="W_eff_st_f",
                glyph="W_{eff,st,f}",
                description="Effective section modulus to outer flange face (Case A)",
                unit="mm^3",
            ),
        ] = effective_second_moment_stem_compression / (
            gross_section["centroid_from_flange"] - neutral_axis_shift_stem_compression
        )

        effective_modulus_toe_stem_compression: Annotated[
            float,
            symbol(
                id="W_eff_st_toe",
                glyph="W_{eff,st,toe}",
                description="Effective section modulus to stem toe (Case A)",
                unit="mm^3",
            ),
        ] = effective_second_moment_stem_compression / (
            gross_section["centroid_from_toe"] + neutral_axis_shift_stem_compression
        )

        effective_modulus_stem_compression: Annotated[
            float,
            symbol(
                id="W_eff_st",
                glyph="W_{eff,st}",
                description="Governing effective modulus (stem tip in compression)",
                unit="mm^3",
            ),
        ] = min(
            effective_modulus_toe_stem_compression,
            effective_modulus_flange_stem_compression,
        )

    flange_plate = outstand_plate_reduction(
        slenderness_ratio=gross_section["flange_slenderness_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(
        id="flange-comp-flange",
        title="Case B: Flange in compression — flange outstands and stem stress ratio",
    ):
        flange_epsilon: Annotated[
            float,
            symbol(
                id="eps_f",
                glyph="ε_{f}",
                description="Steel grade material factor for flange",
                unit="",
            ),
        ] = flange_plate["epsilon"]

        flange_class_flange_compression: Annotated[
            int,
            symbol(
                id="C_f_fl",
                glyph="C_{f,fl}",
                description="Flange outstand class in uniform compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if gross_section["flange_slenderness_ratio"] <= 9.0 * flange_epsilon
            else 2
            if gross_section["flange_slenderness_ratio"] <= 10.0 * flange_epsilon
            else 3
            if gross_section["flange_slenderness_ratio"] <= 14.0 * flange_epsilon
            else 4
        )

        flange_effective_outstand_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective width of one flange outstand (Case B)",
                unit="mm",
            ),
        ] = (
            flange_plate["reduction_factor"] * flange_outstand_width
            if flange_class_flange_compression == 4
            else flange_outstand_width
        )

        flange_lost_outstand_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective width omitted per flange outstand (Case B)",
                unit="mm",
            ),
        ] = flange_outstand_width - flange_effective_outstand_width

        flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Total ineffective area omitted from both flange outstands",
                unit="mm^2",
            ),
        ] = 2.0 * flange_lost_outstand_width * flange_thickness

        flange_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross centroid to flange mid-plane",
                unit="mm",
            ),
        ] = gross_section["centroid_from_flange"] - flange_thickness / 2.0

        area_after_flange_reduction: Annotated[
            float,
            symbol(
                id="A_ef_fl",
                glyph="A_{ef,fl}",
                description="Section area with effective flange and gross stem (Case B)",
                unit="mm^2",
            ),
        ] = gross_section["area"] - flange_lost_area

        centroid_after_flange_reduction: Annotated[
            float,
            symbol(
                id="C_y_fl",
                glyph="C_{y,fl}",
                description="Intermediate centroid depth from outer flange face after flange reduction",
                unit="mm",
            ),
        ] = (
            gross_section["centroid_from_flange"]
            + flange_lost_area * flange_lost_lever_arm / area_after_flange_reduction
        )

        stem_root_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_rt",
                glyph="b_{c,rt}",
                description="Compressed clear stem width adjacent to root after flange reduction (Case B)",
                unit="mm",
            ),
        ] = max(0.0, centroid_after_flange_reduction - root_end_depth)

        stem_root_stress_ratio_raw: Annotated[
            float,
            symbol(
                id="psi_w_rt_0",
                glyph="ψ_{w,rt,0}",
                description="Unclamped elastic stress ratio over clear stem (max compression at root)",
                unit="",
            ),
        ] = (
            (centroid_after_flange_reduction - section_depth)
            / max(stem_root_compressed_width, 1e-6)
            if stem_root_compressed_width > 0.0
            else -1.0
        )

        stem_root_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w_rt",
                glyph="ψ_{w,rt}",
                description="Stem stress ratio clamped to EN 1993-1-5 Table 4.2 lower limit (-1.0)",
                unit="",
            ),
        ] = max(-1.0, stem_root_stress_ratio_raw)

    stem_root_plate = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_root_stress_ratio,
        stress_mode=2,
    )

    with document_section(
        id="flange-compression",
        title="Case B: Flange in compression — stem check and effective properties",
    ):
        stem_root_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_rt",
                glyph="λ_{1,rt}",
                description="Class 1 stem slenderness limit (tip in tension)",
                unit="",
            ),
        ] = (
            9.0 * web_epsilon / (max(stem_root_compressed_fraction, 1e-6) ** 1.5)
            if stem_root_compressed_fraction > 0.0
            else 0.0
        )

        stem_root_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_rt",
                glyph="λ_{2,rt}",
                description="Class 2 stem slenderness limit (tip in tension)",
                unit="",
            ),
        ] = (
            10.0 * web_epsilon / (max(stem_root_compressed_fraction, 1e-6) ** 1.5)
            if stem_root_compressed_fraction > 0.0
            else 0.0
        )

        stem_root_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_rt",
                glyph="λ_{3,rt}",
                description="Class 3 stem slenderness limit (tip in tension)",
                unit="",
            ),
        ] = 21.0 * web_epsilon * math.sqrt(stem_root_plate["buckling_factor"])

        stem_class_flange_compression: Annotated[
            int,
            symbol(
                id="C_w_fl",
                glyph="C_{w,fl}",
                description="Stem class with stem tip in tension (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if stem_root_compressed_width <= 0.0
            else 4
            if (
                flange_class_flange_compression >= 3
                and stem_clear_slenderness_ratio > stem_root_class3_limit
            )
            else 3
            if flange_class_flange_compression >= 3
            else 1
            if (
                gross_section["plastic_neutral_axis_y"] <= root_end_depth
                or stem_clear_slenderness_ratio <= stem_root_class1_limit
            )
            else 2
            if stem_clear_slenderness_ratio <= stem_root_class2_limit
            else 3
            if stem_clear_slenderness_ratio <= stem_root_class3_limit
            else 4
        )

        section_class_flange_compression: Annotated[
            int,
            symbol(
                id="C_fl_case",
                glyph="C_{fl}",
                description="Section class with flange in compression (1 to 4)",
                unit="",
            ),
        ] = max(flange_class_flange_compression, stem_class_flange_compression)

        stem_root_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w_rt",
                glyph="ρ_{w,rt}",
                description="Active reduction factor for root-compressed clear stem (Case B)",
                unit="",
            ),
        ] = (
            stem_root_plate["reduction_factor"]
            if stem_root_compressed_width > 0.0
            else 1.0
        )

        stem_root_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_rt",
                glyph="b_{eff,rt}",
                description="Effective compressed width of clear stem at root (Case B)",
                unit="mm",
            ),
        ] = (
            stem_root_reduction_factor * stem_root_compressed_width
            if section_class_flange_compression == 4
            else stem_root_compressed_width
        )

        stem_root_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_rt",
                glyph="b_{lost,rt}",
                description="Ineffective stem width between b_eff,rt and C_y,fl",
                unit="mm",
            ),
        ] = stem_root_compressed_width - stem_root_effective_width

        stem_root_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_rt",
                glyph="A_{lost,rt}",
                description="Ineffective stem root-side area omitted (Case B)",
                unit="mm^2",
            ),
        ] = web_thickness * stem_root_lost_width

        effective_area_flange_compression: Annotated[
            float,
            symbol(
                id="A_eff_fl",
                glyph="A_{eff,fl}",
                description="Effective cross-sectional area (flange in compression)",
                unit="mm^2",
            ),
        ] = gross_section["area"] - flange_lost_area - stem_root_lost_area

        stem_root_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_rt",
                glyph="d_{rt}",
                description="Signed lever arm from gross centroid to omitted stem strip centroid",
                unit="mm",
            ),
        ] = gross_section["centroid_from_flange"] - (
            centroid_after_flange_reduction - stem_root_lost_width / 2.0
        )

        neutral_axis_shift_flange_compression: Annotated[
            float,
            symbol(
                id="e_N_fl",
                glyph="e_{N,fl}",
                description="Neutral axis shift toward stem toe (flange in compression)",
                unit="mm",
            ),
        ] = (
            flange_lost_area * flange_lost_lever_arm
            + stem_root_lost_area * stem_root_lost_lever_arm
        ) / effective_area_flange_compression

        flange_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of omitted flange strips about gross y-y",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_lost_outstand_width * flange_thickness**3 / 12.0
            + flange_lost_area * flange_lost_lever_arm**2
        )

        stem_root_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_rt",
                glyph="I_{lost,rt}",
                description="Second moment of area of omitted stem root-side strip about gross y-y",
                unit="mm^4",
            ),
        ] = (
            web_thickness * stem_root_lost_width**3 / 12.0
            + stem_root_lost_area * stem_root_lost_lever_arm**2
        )

        effective_second_moment_flange_compression: Annotated[
            float,
            symbol(
                id="I_eff_fl",
                glyph="I_{eff,fl}",
                description="Effective second moment of area about y-y (flange in compression)",
                unit="mm^4",
            ),
        ] = (
            gross_section["second_moment_y"]
            - flange_lost_second_moment
            - stem_root_lost_second_moment
            - effective_area_flange_compression
            * neutral_axis_shift_flange_compression**2
        )

        effective_modulus_flange_flange_compression: Annotated[
            float,
            symbol(
                id="W_eff_fl_f",
                glyph="W_{eff,fl,f}",
                description="Effective section modulus to outer flange face (Case B)",
                unit="mm^3",
            ),
        ] = effective_second_moment_flange_compression / (
            gross_section["centroid_from_flange"]
            + neutral_axis_shift_flange_compression
        )

        effective_modulus_toe_flange_compression: Annotated[
            float,
            symbol(
                id="W_eff_fl_toe",
                glyph="W_{eff,fl,toe}",
                description="Effective section modulus to stem toe (Case B)",
                unit="mm^3",
            ),
        ] = effective_second_moment_flange_compression / (
            gross_section["centroid_from_toe"] - neutral_axis_shift_flange_compression
        )

        effective_modulus_flange_compression: Annotated[
            float,
            symbol(
                id="W_eff_fl",
                glyph="W_{eff,fl}",
                description="Governing effective modulus (flange in compression)",
                unit="mm^3",
            ),
        ] = min(
            effective_modulus_flange_flange_compression,
            effective_modulus_toe_flange_compression,
        )

    with document_section(
        id="governing-summary",
        title="Governing effective bending summary",
    ):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing section class across both major-axis bending senses (1 to 4)",
                unit="",
            ),
        ] = max(stem_class_tip_compression, section_class_flange_compression)

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Governing minimum effective second moment of area about y-y",
                unit="mm^4",
            ),
        ] = min(
            effective_second_moment_stem_compression,
            effective_second_moment_flange_compression,
        )

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing minimum effective section modulus about y-y",
                unit="mm^3",
            ),
        ] = min(
            effective_modulus_stem_compression,
            effective_modulus_flange_compression,
        )

    return {
        "area": gross_section["area"],
        "second_moment_y": gross_section["second_moment_y"],
        "second_moment_z": gross_section["second_moment_z"],
        "radius_of_gyration_y": gross_section["radius_of_gyration_y"],
        "radius_of_gyration_z": gross_section["radius_of_gyration_z"],
        "elastic_modulus_y": gross_section["elastic_modulus_y"],
        "elastic_modulus_z": gross_section["elastic_modulus_z"],
        "plastic_modulus_y": gross_section["plastic_modulus_y"],
        "plastic_modulus_z": gross_section["plastic_modulus_z"],
        "torsional_constant": gross_section["torsional_constant"],
        "warping_constant": gross_section["warping_constant"],
        "web_clear_slenderness_ratio": gross_section["web_clear_slenderness_ratio"],
        "flange_slenderness_ratio": gross_section["flange_slenderness_ratio"],
        "centroid_from_flange": gross_section["centroid_from_flange"],
        "shear_centre_offset_z": gross_section["shear_centre_offset_z"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "section_class_stem_compression": stem_class_tip_compression,
        "effective_area_stem_compression": effective_area_stem_compression,
        "neutral_axis_shift_stem_compression": neutral_axis_shift_stem_compression,
        "effective_second_moment_stem_compression": effective_second_moment_stem_compression,
        "effective_modulus_stem_compression": effective_modulus_stem_compression,
        "section_class_flange_compression": section_class_flange_compression,
        "effective_area_flange_compression": effective_area_flange_compression,
        "neutral_axis_shift_flange_compression": neutral_axis_shift_flange_compression,
        "effective_second_moment_flange_compression": effective_second_moment_flange_compression,
        "effective_modulus_flange_compression": effective_modulus_flange_compression,
        "section_class": section_class,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_modulus_y": effective_modulus_y,
    }
