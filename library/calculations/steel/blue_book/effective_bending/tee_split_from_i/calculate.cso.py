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
from _cso_bindings.steel.blue_book.sections.tee_split_from_i.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-tee-split-from-i-effective-bending",
    title="Blue Book: Tee split from I-section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/52-pure-bending-effective-section-properties-hot-formed-tees-split-from-I-section-wsw2533a7de.json",
        "ogSourceId": "wsw2533a7de",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure major-axis bending",
    root=True,
)
def calculate(
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 100.0,
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 150.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.7,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 16.2,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.2,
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
    assert section_breadth > 0, "Section breadth must be positive."
    assert section_depth > 0, "Section depth must be positive."
    assert web_thickness > 0, "Web thickness must be positive."
    assert flange_thickness > 0, "Flange thickness must be positive."
    assert web_thickness <= 150.0, "Web thickness must not exceed 150 mm."
    assert flange_thickness <= 150.0, "Flange thickness must not exceed 150 mm."
    assert root_radius >= 0, "Root radius must be non-negative."
    assert section_breadth > web_thickness + 2 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert young_modulus > 0, "Young's modulus must be positive."
    assert -1 < poisson_ratio < 0.5, (
        "Poisson's ratio must lie strictly between -1 and 0.5."
    )
    assert density > 0, "Density must be positive."
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 or EN 10025-4."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and (web_thickness > 120.0 or flange_thickness > 120.0)
    ), "EN 10025-4 S420M/S460M tables cover thicknesses up to 120 mm."

    text(
        id="scope",
        content=(
            "Cross-section classification and effective section properties in pure "
            "bending about the y-y axis for a hot-rolled structural tee split from "
            "an I- or H-section, following BS EN 1993-1-1 Cl. 5.5.2 / Table 5.2 "
            "(sheet 2), BS EN 1993-1-5 Cl. 4.4 / Table 4.2, and SCI P363 (Blue Book), "
            "replacing fixture #52 (wsw2533a7de, originally tagged WIP). "
            "Coordinate z runs downward from the outer flange face (z = 0) through the "
            "stem fillet root end (z_rt = t_f + r_t) to the stem toe (z = h_t). "
            "Both major-axis bending senses are evaluated separately: Case A (stem tip "
            "in compression, flange in tension, M_{y,-}) and Case B (flange in "
            "compression, stem tip in tension, M_{y,+}). "
            "Per EN 1993-1-1 Table 5.2 sheet 2, stem classification uses full depth "
            "h_t / t_w (with geometric equal-area plastic neutral axis depth y_pna "
            "from the composed gross-section module, clamped to t_f when the true PNA "
            "falls inside the root-fillet zone so the compressed-stem fraction remains "
            "conservative for Case A). Per EN 1993-1-5 Cl. 4.4 / SCI P363, plate "
            "buckling and effective widths use the clear flat outstands c_f = "
            "(b_t - t_w - 2*r_t)/2 and c_{w,clr} = h_t - t_f - r_t with elastic stress "
            "ratios evaluated over those exact flat widths. In Case B, when C_y > z_rt, "
            "the root-compressed stem stress ratio is clamped at the EN 1993-1-5 "
            "Table 4.2 lower limit psi = -1.0 (k_sigma = 23.8); more-negative ratios "
            "correspond to even higher buckling factors, while the actual compressed "
            "width remains b_{c,rt} = C_y - z_rt. For Class 1 to 3 sections, exact "
            "gross A_t, I_yy, S_{yy,flange} and S_{yy,toe} are returned. "
            "Composes the gross tee calculation (#28), inheriting its four geometry "
            "corrections over the original export: exact concave fillet spandrel local "
            "inertia I_{r,0} in I_root and I_zz, both symmetrical root fillets "
            "(2*I_root) in I_yy, the missing fillet parallel-axis term in I_zz, and "
            "h_s = h_t - t_f/2 in U_t and X_t (plus corrected units and descriptions). "
            "Note that the composed U_t formula requires I_yy > I_zz (y-y acting as "
            "the major axis), and S420/S235 yield strengths are delegated to the "
            "shared EN 10025-2/-3/-4 module instead of fixture #52's unstepped 420 "
            "value (and missing f_{y,fl} unit). "
            "Additional WIP defects corrected relative to fixture #52: "
            "(1) removed the WIP tag and split the two bending senses instead of "
            "classifying web and flange simultaneously under uniform-compression limits "
            "9*eps, 10*eps, 14*eps (on the 100 x 150 default, #52 misclassified the "
            "section as Class 4 rather than Class 3 in Case A and Class 1 in Case B); "
            "(2) replaced bare boolean class flags with integer section classes 1 to 4; "
            "(3) replaced hardcoded psi_{t,web} = 0 and k_{sigma,web} = 1.7 (the "
            "root-compressed factor) with actual elastic stress ratios and EN 1993-1-5 "
            "Table 4.2 factors from the shared outstand module; "
            "(4) replaced full-depth h_t in lambda_{p,w} and b_{eff,w} with clear flat "
            "width c_{w,clr} and compressed width b_c, and restored missing units; "
            "(5) removed simultaneous subtraction of flange and stem-tip losses and "
            "fixed the stem-tip lever arm from d_w = b_{lost,w}/2 to (h_t - b_{lost}/2) "
            "- C_y (with distinct opposing neutral-axis shifts e_{N,st} toward the "
            "flange and e_{N,fl} toward the stem toe); and "
            "(6) replaced both W_{eff,top} and W_{eff,bot} dividing by C_y +/- e_N "
            "with exact flange-face (C_y -/+ e_N) and stem-toe (C_{y,toe} +/- e_N) "
            "extreme-fibre distances (on the default section #52 overstated W_eff by "
            "2.39x). Section properties only; verify buckling resistance and lateral "
            "restraint separately."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic tee split from an I-section showing b_t, h_t, t_f, t_w, "
            "root fillets r_t, centroid C at distance C_y from the outer flange "
            "face, and EN 1993-1-1 axes y-y and z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )

    gross_section = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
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
        title="Outstand dimensions, neutral axes and stress ratios",
    ):
        stem_toe_distance: Annotated[
            float,
            symbol(
                id="C_y_toe",
                glyph="C_{y,toe}",
                description="Distance from gross centroid to stem toe (h_t - C_y)",
                unit="mm",
            ),
        ] = section_depth - gross_section["centroid_distance_from_flange"]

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
                description="Clear flat stem outstand width-to-thickness ratio c_{w,clr} / t_w",
                unit="",
            ),
        ] = stem_clear_outstand_width / web_thickness

        plastic_neutral_axis_depth: Annotated[
            float,
            symbol(
                id="y_pna",
                glyph="y_{pna}",
                description="Distance from outer flange face to geometric plastic neutral axis",
                unit="mm",
            ),
        ] = (
            max(flange_thickness, gross_section["plastic_neutral_axis_depth_in_web"])
            if flange_thickness <= gross_section["plastic_neutral_axis_depth_in_flange"]
            else gross_section["plastic_neutral_axis_depth_in_flange"]
        )

        stem_tip_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_w_tip",
                glyph="α_{w,tip}",
                description="Plastic compressed fraction of full depth h_t with stem tip in compression",
                unit="",
            ),
        ] = (section_depth - plastic_neutral_axis_depth) / section_depth

        stem_root_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_w_rt",
                glyph="α_{w,rt}",
                description="Plastic compressed fraction of full depth h_t with flange in compression",
                unit="",
            ),
        ] = plastic_neutral_axis_depth / section_depth

        stem_tip_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w_tip",
                glyph="ψ_{w,tip}",
                description="Elastic stress ratio over clear stem (max compression at free tip)",
                unit="",
            ),
        ] = (
            root_end_depth - gross_section["centroid_distance_from_flange"]
        ) / stem_toe_distance

        stem_root_stress_ratio_raw: Annotated[
            float,
            symbol(
                id="psi_w_rt_0",
                glyph="ψ_{w,rt,0}",
                description="Unclamped elastic stress ratio over clear stem (max compression at root)",
                unit="",
            ),
        ] = (
            (gross_section["centroid_distance_from_flange"] - section_depth)
            / max(gross_section["centroid_distance_from_flange"] - root_end_depth, 1e-6)
            if gross_section["centroid_distance_from_flange"] > root_end_depth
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

    stem_tip_plate = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_tip_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="stem-tip-compression",
        title="Case A: Stem tip in compression (flange in tension)",
    ):
        text(
            id="case-a-note",
            content=(
                "Bending sense M_{y,-}: the flange acts in tension (Class 1), so the "
                "stem governs classification per EN 1993-1-1 Table 5.2 (sheet 2, tip in "
                "compression). For Class 4, the ineffective strip b_{lost,st} is "
                "removed at the free stem tip (z = h_t), shifting the effective "
                "neutral axis by e_{N,st} toward the flange (decreasing z)."
            ),
        )

        web_epsilon: Annotated[
            float,
            symbol(
                id="eps_w",
                glyph="ε_{w}",
                description="Steel grade material factor for web (stem)",
                unit="",
            ),
        ] = stem_tip_plate["epsilon"]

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
        ] = 21.0 * web_epsilon * math.sqrt(stem_tip_plate["buckling_factor"])

        stem_class_tip_compression: Annotated[
            int,
            symbol(
                id="cls_st",
                glyph="cls_{st}",
                description="Section class with stem tip in compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if gross_section["web_local_buckling_ratio"] <= stem_tip_class1_limit
            else 2
            if gross_section["web_local_buckling_ratio"] <= stem_tip_class2_limit
            else 3
            if gross_section["web_local_buckling_ratio"] <= stem_tip_class3_limit
            else 4
        )

        stem_tip_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_st",
                glyph="b_{c,st}",
                description="Compressed portion of clear flat stem width (Case A)",
                unit="mm",
            ),
        ] = (
            stem_clear_outstand_width / (1.0 - stem_tip_stress_ratio)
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
                description="Ineffective width omitted at stem tip (Case A)",
                unit="mm",
            ),
        ] = stem_tip_compressed_width - stem_tip_effective_width

        stem_tip_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_st",
                glyph="A_{lost,st}",
                description="Ineffective area omitted at stem tip (Case A)",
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
        ] = gross_section["cross_section_area"] - stem_tip_lost_area

        area_ratio_stem_compression: Annotated[
            float,
            symbol(
                id="eta_A_st",
                glyph="η_{A,st}",
                description="Ratio of effective to gross area (stem tip in compression)",
                unit="",
            ),
        ] = effective_area_stem_compression / gross_section["cross_section_area"]

        stem_tip_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_st",
                glyph="d_{st}",
                description="Distance from gross centroid to ineffective stem-tip strip centroid",
                unit="mm",
            ),
        ] = stem_toe_distance - stem_tip_lost_width / 2.0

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
                description="Second moment of area of omitted stem-tip strip about gross y-y",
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
            gross_section["second_moment_of_area_about_y_axis"]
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
            gross_section["centroid_distance_from_flange"]
            - neutral_axis_shift_stem_compression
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
            stem_toe_distance + neutral_axis_shift_stem_compression
        )

        effective_modulus_stem_compression: Annotated[
            float,
            symbol(
                id="W_eff_st",
                glyph="W_{eff,st}",
                description="Governing effective modulus (stem tip in compression, M_{y,-})",
                unit="mm^3",
            ),
        ] = min(
            effective_modulus_toe_stem_compression,
            effective_modulus_flange_stem_compression,
        )

    flange_plate = outstand_plate_reduction(
        slenderness_ratio=gross_section["flange_local_buckling_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    stem_root_plate = outstand_plate_reduction(
        slenderness_ratio=stem_clear_slenderness_ratio,
        yield_strength=web_material["yield_strength"],
        stress_ratio=stem_root_stress_ratio,
        stress_mode=2,
    )

    with document_section(
        id="flange-compression",
        title="Case B: Flange in compression (stem tip in tension)",
    ):
        text(
            id="case-b-note",
            content=(
                "Bending sense M_{y,+}: both flange outstands are in uniform "
                "compression (psi = 1.0) and the stem tip is in tension. When "
                "C_y <= z_rt, the entire clear stem below the fillet is in tension "
                "(rho_{w,rt} = 1.0, stem Class 1). When C_y > z_rt, the stem segment "
                "between z_rt and C_y is compressed at the supported root; if the "
                "section is Class 4 (including when a Class 3 flange coincides with an "
                "elastically slender stem exceeding the Class 3 limit), ineffective "
                "width b_{lost,rt} is omitted between b_{eff,rt} and C_y alongside "
                "both flange outstand losses b_{lost,f}, shifting the neutral axis by "
                "e_{N,fl} toward the stem toe (increasing z)."
            ),
        )

        flange_epsilon: Annotated[
            float,
            symbol(
                id="eps_f",
                glyph="ε_{f}",
                description="Steel grade material factor for flange",
                unit="",
            ),
        ] = flange_plate["epsilon"]

        flange_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_f",
                glyph="λ_{1,f}",
                description="Class 1 flange outstand limit (uniform compression)",
                unit="",
            ),
        ] = 9.0 * flange_epsilon

        flange_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_f",
                glyph="λ_{2,f}",
                description="Class 2 flange outstand limit (uniform compression)",
                unit="",
            ),
        ] = 10.0 * flange_epsilon

        flange_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_f",
                glyph="λ_{3,f}",
                description="Class 3 flange outstand limit (uniform compression)",
                unit="",
            ),
        ] = 14.0 * flange_epsilon

        flange_class_flange_compression: Annotated[
            int,
            symbol(
                id="cls_f_fl",
                glyph="cls_{f,fl}",
                description="Flange outstand class in uniform compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if gross_section["flange_local_buckling_ratio"] <= flange_class1_limit
            else 2
            if gross_section["flange_local_buckling_ratio"] <= flange_class2_limit
            else 3
            if gross_section["flange_local_buckling_ratio"] <= flange_class3_limit
            else 4
        )

        stem_root_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_rt",
                glyph="λ_{1,rt}",
                description="Class 1 stem slenderness limit (tip in tension)",
                unit="",
            ),
        ] = 9.0 * web_epsilon / (
            stem_root_compressed_fraction * math.sqrt(stem_root_compressed_fraction)
        )

        stem_root_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_rt",
                glyph="λ_{2,rt}",
                description="Class 2 stem slenderness limit (tip in tension)",
                unit="",
            ),
        ] = 10.0 * web_epsilon / (
            stem_root_compressed_fraction * math.sqrt(stem_root_compressed_fraction)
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
                id="cls_w_fl",
                glyph="cls_{w,fl}",
                description="Stem class with stem tip in tension (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if (
                gross_section["centroid_distance_from_flange"] <= root_end_depth
                or plastic_neutral_axis_depth <= flange_thickness
                or gross_section["web_local_buckling_ratio"] <= stem_root_class1_limit
            )
            else 2
            if gross_section["web_local_buckling_ratio"] <= stem_root_class2_limit
            else 3
            if gross_section["web_local_buckling_ratio"] <= stem_root_class3_limit
            else 4
        )

        section_class_flange_compression: Annotated[
            int,
            symbol(
                id="cls_fl",
                glyph="cls_{fl}",
                description="Section class with flange in compression (1 to 4)",
                unit="",
            ),
        ] = (
            4
            if (
                flange_class_flange_compression == 4
                or stem_class_flange_compression == 4
                or (
                    flange_class_flange_compression == 3
                    and gross_section["centroid_distance_from_flange"] > root_end_depth
                    and gross_section["web_local_buckling_ratio"]
                    > stem_root_class3_limit
                )
            )
            else max(flange_class_flange_compression, stem_class_flange_compression)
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
            if section_class_flange_compression == 4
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
            if gross_section["centroid_distance_from_flange"] > root_end_depth
            else 1.0
        )

        stem_root_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_rt",
                glyph="b_{c,rt}",
                description="Compressed portion of clear flat stem adjacent to root (Case B)",
                unit="mm",
            ),
        ] = (
            gross_section["centroid_distance_from_flange"] - root_end_depth
            if gross_section["centroid_distance_from_flange"] > root_end_depth
            else 0.0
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
                description="Ineffective stem width between b_{eff,rt} and gross centroid",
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
        ] = gross_section["cross_section_area"] - flange_lost_area - stem_root_lost_area

        area_ratio_flange_compression: Annotated[
            float,
            symbol(
                id="eta_A_fl",
                glyph="η_{A,fl}",
                description="Ratio of effective to gross area (flange in compression)",
                unit="",
            ),
        ] = effective_area_flange_compression / gross_section["cross_section_area"]

        flange_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross centroid to flange mid-plane",
                unit="mm",
            ),
        ] = gross_section["centroid_distance_from_flange"] - flange_thickness / 2.0

        stem_root_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_rt",
                glyph="d_{rt}",
                description="Distance from gross centroid to omitted stem root-side strip centroid",
                unit="mm",
            ),
        ] = stem_root_lost_width / 2.0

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
            gross_section["second_moment_of_area_about_y_axis"]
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
            gross_section["centroid_distance_from_flange"]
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
            stem_toe_distance - neutral_axis_shift_flange_compression
        )

        effective_modulus_flange_compression: Annotated[
            float,
            symbol(
                id="W_eff_fl",
                glyph="W_{eff,fl}",
                description="Governing effective modulus (flange in compression, M_{y,+})",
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
        governing_section_class: Annotated[
            int,
            symbol(
                id="cls_gov",
                glyph="cls_{gov}",
                description="Governing section class across both major-axis bending senses",
                unit="",
            ),
        ] = max(stem_class_tip_compression, section_class_flange_compression)

        governing_effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_gov",
                glyph="I_{eff,gov}",
                description="Minimum effective second moment of area across both bending senses",
                unit="mm^4",
            ),
        ] = min(
            effective_second_moment_stem_compression,
            effective_second_moment_flange_compression,
        )

        governing_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph="W_{eff}",
                description="Governing effective section modulus across both bending senses",
                unit="mm^3",
            ),
        ] = min(
            effective_modulus_stem_compression,
            effective_modulus_flange_compression,
        )

    return {
        "cross_section_area": gross_section["cross_section_area"],
        "mass_per_metre_length": gross_section["mass_per_metre_length"],
        "centroid_distance_from_flange": gross_section["centroid_distance_from_flange"],
        "centroid_distance_from_web_toe": gross_section["centroid_distance_from_web_toe"],
        "second_moment_of_area_about_y_axis": gross_section[
            "second_moment_of_area_about_y_axis"
        ],
        "elastic_section_modulus_flange_about_y_axis": gross_section[
            "elastic_section_modulus_flange_about_y_axis"
        ],
        "elastic_section_modulus_toe_about_y_axis": gross_section[
            "elastic_section_modulus_toe_about_y_axis"
        ],
        "plastic_section_modulus_about_y_axis": gross_section[
            "plastic_section_modulus_about_y_axis"
        ],
        "web_local_buckling_ratio": gross_section["web_local_buckling_ratio"],
        "flange_local_buckling_ratio": gross_section["flange_local_buckling_ratio"],
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "flange_outstand_width": flange_outstand_width,
        "stem_clear_outstand_width": stem_clear_outstand_width,
        "stem_clear_slenderness_ratio": stem_clear_slenderness_ratio,
        "plastic_neutral_axis_depth": plastic_neutral_axis_depth,
        "stem_tip_stress_ratio": stem_tip_stress_ratio,
        "stem_root_stress_ratio": stem_root_stress_ratio,
        "stem_class_tip_compression": stem_class_tip_compression,
        "stem_tip_buckling_factor": stem_tip_plate["buckling_factor"],
        "stem_tip_plate_slenderness": stem_tip_plate["plate_slenderness"],
        "stem_tip_reduction_factor": stem_tip_plate["reduction_factor"],
        "stem_tip_effective_width": stem_tip_effective_width,
        "stem_tip_lost_width": stem_tip_lost_width,
        "effective_area_stem_compression": effective_area_stem_compression,
        "neutral_axis_shift_stem_compression": neutral_axis_shift_stem_compression,
        "effective_second_moment_stem_compression": effective_second_moment_stem_compression,
        "effective_modulus_flange_stem_compression": effective_modulus_flange_stem_compression,
        "effective_modulus_toe_stem_compression": effective_modulus_toe_stem_compression,
        "effective_modulus_stem_compression": effective_modulus_stem_compression,
        "flange_class_flange_compression": flange_class_flange_compression,
        "stem_class_flange_compression": stem_class_flange_compression,
        "section_class_flange_compression": section_class_flange_compression,
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "flange_effective_outstand_width": flange_effective_outstand_width,
        "flange_lost_outstand_width": flange_lost_outstand_width,
        "stem_root_buckling_factor": stem_root_plate["buckling_factor"],
        "stem_root_reduction_factor": stem_root_reduction_factor,
        "stem_root_lost_width": stem_root_lost_width,
        "effective_area_flange_compression": effective_area_flange_compression,
        "neutral_axis_shift_flange_compression": neutral_axis_shift_flange_compression,
        "effective_second_moment_flange_compression": effective_second_moment_flange_compression,
        "effective_modulus_flange_flange_compression": effective_modulus_flange_flange_compression,
        "effective_modulus_toe_flange_compression": effective_modulus_toe_flange_compression,
        "effective_modulus_flange_compression": effective_modulus_flange_compression,
        "governing_section_class": governing_section_class,
        "governing_effective_second_moment": governing_effective_second_moment,
        "governing_effective_modulus": governing_effective_modulus,
    }
