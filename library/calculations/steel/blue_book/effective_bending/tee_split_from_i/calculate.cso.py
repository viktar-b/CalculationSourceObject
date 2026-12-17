"""Effective section properties in pure major-axis bending for a tee split from an I-section."""

import math
from typing import Annotated, Literal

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
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: Annotated[
        Literal[235, 275, 355, 420, 460],
        symbol(
            glyph="g_{st}",
            description="Steel grade",
            unit="",
            comment="Allowed: 235, 275, 355, 420, 460 (S235–S460)",
            labels={
                235: "S235",
                275: "S275",
                355: "S355",
                420: "S420",
                460: "S460",
            },
        ),
    ] = 355,
    en10025_part: Annotated[
        Literal[2, 3, 4],
        symbol(
            glyph="p_{std}",
            description="EN 10025 product standard part",
            unit="",
            comment="2: EN 10025-2; 3: -3 (N/NL); 4: -4 (M/ML)",
            labels={
                2: "EN 10025-2 (non-alloy)",
                3: "EN 10025-3 (normalized, N/NL)",
                4: "EN 10025-4 (TMCP, M/ML)",
            },
        ),
    ] = 2,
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

    text(
        id="scope",
        content=(
            "Cross-section classification and effective section properties in pure "
            "bending about y-y for a hot-rolled tee split from an I- or H-section "
            "per BS EN 1993-1-1 Cl. 5.5.2 / Table 5.2 (sheet 2), BS EN 1993-1-5 "
            "Cl. 4.4 / Table 4.2, and SCI P363. Call qualifiers wm, fm, stp, fp, "
            "and srp identify web yield strength, flange yield strength, stem-tip, "
            "flange, and stem-root outstand reductions. Note that ε_w uses f_y(t_w) "
            "while ε_f uses f_y(t_f) (conservative on the stem when t_w < t_f vs a "
            "single governing f_y(t_f)), and U_t in the gross section requires "
            "I_yy > I_zz.\n\n"
            "Coordinate z runs downward from the outer flange face (z = 0) through "
            "the fillet root end (z_rt = t_f + r_t) to the stem toe (z = h_t). "
            "Both bending senses are evaluated: Case A (stem tip in compression, "
            "M_y,-) and Case B (flange in compression, M_y,+). While the composed "
            "gross tee reports full-depth h_t / t_w, this calculation "
            "classifies and reduces the stem consistently on the clear flat "
            "outstand c_w,clr = h_t - t_f - r_t (and flange outstand c_f = "
            "(b_t - t_w - 2 r_t) / 2). Equal-area y_pna is clamped at t_f when the "
            "true PNA falls inside the fillet zone (conservative for Case A, "
            "slightly unconservative for Case B—and similarly where f_y,fm ≠ "
            "f_y,wm—though the clear stem remains wholly in plastic tension while "
            "y_pna <= z_rt).\n\n"
            "In Case A, per BS EN 1993-1-5:2006 Table 4.2, for Class 4 stems "
            "b_eff,st lies at the free tip when ψ_w,tip < 0 (b_lost,st omitted "
            "next to C_y) and at the root z_rt when ψ_w,tip >= 0 (b_lost,st "
            "omitted at the free tip). In Case B, per EN 1993-1-5 Cl. 4.4(3), the flange outstands are "
            "reduced first (gated on cls_f,fl = 4) to obtain the intermediate "
            "centroid C_y,fl (equal to gross C_y when cls_f,fl <= 3). The "
            "root-compressed stem zone b_c,rt = max(0, C_y,fl - z_rt) is then "
            "checked in mode 2 with ψ_w,rt conservatively clamped at Table 4.2's "
            "lower bound -1.0 (k_σ = 23.8). Class 1–3 cases return exact gross "
            "A_t, I_yy, S_yy,flange, and S_yy,toe. Section properties only."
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
                description="Plastic compressed fraction of clear flat stem (tip in compression)",
                unit="",
            ),
        ] = min(
            1.0,
            (section_depth - plastic_neutral_axis_depth) / stem_clear_outstand_width,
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
            (plastic_neutral_axis_depth - root_end_depth) / stem_clear_outstand_width,
        )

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
        ) / gross_section["centroid_distance_from_web_toe"]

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
                "Bending sense M_y,-: the flange acts in tension (Class 1), so the "
                "clear flat stem governs classification per EN 1993-1-1 Table 5.2 "
                "(sheet 2, tip in compression). For Class 4, per BS EN 1993-1-5:2006 "
                "Table 4.2, b_eff,st lies at the free stem tip when ψ_w,tip < 0 "
                "(b_lost,st omitted adjacent to the gross neutral axis C_y) and at "
                "the root z_rt when ψ_w,tip >= 0 (b_lost,st omitted at the free "
                "stem tip, z = h_t), shifting the effective neutral axis by e_N,st "
                "toward the flange (decreasing z)."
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
            if stem_clear_slenderness_ratio <= stem_tip_class1_limit
            else 2
            if stem_clear_slenderness_ratio <= stem_tip_class2_limit
            else 3
            if stem_clear_slenderness_ratio <= stem_tip_class3_limit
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
                description="Ineffective stem width omitted from compressed zone (Case A)",
                unit="mm",
                comment="Next to NA C_y for ψ_w,tip < 0; at free tip for ψ_w,tip >= 0 (Table 4.2)",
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
                description="Distance from gross centroid to omitted stem strip centroid (Case A)",
                unit="mm",
                comment="BS EN 1993-1-5:2006 Table 4.2: free-tip b_eff (ψ < 0) vs root (ψ >= 0)",
            ),
        ] = (
            stem_tip_lost_width / 2.0
            if stem_tip_stress_ratio < 0.0
            else gross_section["centroid_distance_from_web_toe"]
            - stem_tip_lost_width / 2.0
        )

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
            gross_section["centroid_distance_from_web_toe"]
            + neutral_axis_shift_stem_compression
        )

        effective_modulus_stem_compression: Annotated[
            float,
            symbol(
                id="W_eff_st",
                glyph="W_{eff,st}",
                description="Governing effective modulus (stem tip in compression, M_y,-)",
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

    with document_section(
        id="flange-comp-flange",
        title="Case B: Flange in compression — flange outstands and stem stress ratio",
    ):
        text(
            id="case-b-note",
            content=(
                "Bending sense M_y,+: both flange outstands act in uniform "
                "compression (ψ = 1.0) and are reduced when cls_f,fl = 4 to obtain "
                "intermediate centroid C_y,fl per EN 1993-1-5 Cl. 4.4(3) (C_y,fl = "
                "C_y when cls_f,fl <= 3). Any compressed clear stem below z_rt "
                "(b_c,rt = max(0, C_y,fl - z_rt)) is then checked in mode 2; for "
                "Class 4, b_lost,rt is omitted adjacent to C_y,fl alongside both "
                "flange losses b_lost,f, shifting the neutral axis by e_N,fl toward "
                "the stem toe (increasing z)."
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
        ] = gross_section["centroid_distance_from_flange"] - flange_thickness / 2.0

        area_after_flange_reduction: Annotated[
            float,
            symbol(
                id="A_ef_fl",
                glyph="A_{ef,fl}",
                description="Section area with effective flange and gross stem (Case B)",
                unit="mm^2",
            ),
        ] = gross_section["cross_section_area"] - flange_lost_area

        centroid_after_flange_reduction: Annotated[
            float,
            symbol(
                id="C_y_fl",
                glyph="C_{y,fl}",
                description="Intermediate centroid depth from outer flange face after flange reduction",
                unit="mm",
            ),
        ] = (
            gross_section["centroid_distance_from_flange"]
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
                comment="Unused (0) when α_w,rt = 0 (clear stem plastically in tension)",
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
                comment="Unused (0) when α_w,rt = 0 (clear stem plastically in tension)",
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
                id="cls_w_fl",
                glyph="cls_{w,fl}",
                description="Stem class with stem tip in tension (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if (
                gross_section["centroid_distance_from_flange"] <= root_end_depth
                or plastic_neutral_axis_depth <= root_end_depth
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
                    and stem_clear_slenderness_ratio > stem_root_class3_limit
                )
            )
            else max(flange_class_flange_compression, stem_class_flange_compression)
        )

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

        stem_root_lost_lever_arm: Annotated[
            float,
            symbol(
                id="d_rt",
                glyph="d_{rt}",
                description="Signed lever arm from gross centroid to omitted stem strip centroid (positive toward flange)",
                unit="mm",
            ),
        ] = gross_section["centroid_distance_from_flange"] - (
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
            gross_section["centroid_distance_from_web_toe"]
            - neutral_axis_shift_flange_compression
        )

        effective_modulus_flange_compression: Annotated[
            float,
            symbol(
                id="W_eff_fl",
                glyph="W_{eff,fl}",
                description="Governing effective modulus (flange in compression, M_y,+)",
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
