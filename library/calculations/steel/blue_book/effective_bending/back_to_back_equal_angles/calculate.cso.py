"""Effective section properties in pure bending for back-to-back equal angles (BS EN 1993-1-1 / -1-5)."""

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
    calculate as reduce_outstand,
)
from _cso_bindings.steel.blue_book.sections.back_to_back_equal_angles.calculate import (
    calculate as section_properties,
)


@calculation(
    id="blue-book-back-to-back-equal-angles-effective-bending",
    title="Blue Book: Back-to-back equal angles effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/51-pure-bending-effective-section-properties-hot-formed-back-to-back-equal-angles-wsw83cae5b5.json",
        "ogSourceId": "wsw83cae5b5",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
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
    assert side_length > 0, "Side length must be positive"
    assert thickness > 0, "Section thickness must be positive"
    assert thickness < side_length, "Section thickness must be less than side length"
    assert (
        thickness <= 150.0
    ), "Section thickness must not exceed 150 mm for EN 10025 yield-strength tables"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert toe_radius >= 0, "Toe radius must be non-negative"
    assert toe_radius <= thickness, "Toe radius must not exceed section thickness"
    assert (
        root_radius < side_length - thickness
    ), "Flat outstand width h_t - t_t - r_root must be positive"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert angle_spacing >= 0, "Space between angles must be non-negative"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert (
        -1.0 < poisson_ratio < 0.5
    ), "Poisson's ratio must lie strictly between -1 and 0.5"
    assert density > 0, "Density must be positive"

    text(
        id="scope",
        content=(
            "Cross-section classification and Class 4 effective properties in pure "
            "bending about the horizontal centroidal axis x-x (parallel to the "
            "flanges; EN 1993-1-1 y-y) for two hot-rolled equal leg angles arranged "
            "back-to-back in a T-configuration (horizontal flanges at top, vertical "
            "stems pointing down across gap s_t >= 0) to BS EN 1993-1-1 Cl. 5.5.2 / "
            "Table 5.2 (sheet 2), BS EN 1993-1-5 Cl. 4.3–4.4 / Table 4.2, and SCI "
            "P363 (default 2 × 65 × 65 × 7, S355). Section axes follow the composed "
            "profile: x-x is horizontal (EN 1993-1-1 y-y) and y-y is the vertical "
            "symmetry axis (EN 1993-1-1 z-z). Centroid distance C_y is measured "
            "upward from the bottom stem toe, so z_c = h_t - C_y is measured "
            "downward from the outer top flange face. Assumes composite action "
            "between the angles (so x-x bending properties are independent of s_t). "
            "Call qualifiers stp, fp, and srp identify the stem-tip, flange, and "
            "stem-root outstand-reduction checks.\n\n"
            "Both bending senses about x-x are evaluated. Case 1 (stem tips in "
            "compression, subscript sc) checks the two vertical stem outstands "
            "(c_out = h_t - t_t - r_root) with maximum compression at the free tip "
            "(mode 1). Because 2 (c_out t_t + A_toe) < A_t / 2 for every valid "
            "equal-leg angle pair, the plastic neutral axis lies above z_r = t_t + "
            "r_root, giving plastic compression fraction α_pl,sc = 1.0 for Class 1/2 "
            "limits (9 ε, 10 ε), while elastic ψ_sc governs Class 3 "
            "(21 ε √k_σ) and effective width; the flanges stay in elastic tension "
            "for all practical angles (t_t / h_t <= 0.382; in plastic bending the "
            "PNA can lie slightly inside t_t when t_t^2 > A_root, placing a thin "
            "inner flange sliver in compression). Per BS EN 1993-1-5:2006 "
            "Table 4.2, for Class 4 stems b_eff,sc lies adjacent to the free tip "
            "when ψ_sc < 0 (b_lost,sc removed next to the neutral axis z_c) and "
            "adjacent to the root z_r when ψ_sc >= 0 (b_lost,sc removed at the "
            "free tip).\n\n"
            "Case 2 (flanges in compression, subscript fc) treats the two flange "
            "outstands as uniformly compressed (ψ = 1.0, mode 1; Class 1/2/3 limits "
            "9/10/14 ε) and checks any root-compressed stem strip b_c,sf below z_r "
            "using the effective-flange centroid z_c,fl (EN 1993-1-5 Cl. 4.4(3)) "
            "and mode 2; ψ_sf is conservatively clamped at Table 4.2's lower bound "
            "ψ = -1.0 (k_σ = 23.8) since Table 4.2 spans -1 <= ψ <= 1, while under "
            "plastic bending the flat stems are wholly in tension. Class 1–3 "
            "elements zero their lost widths to return exact gross A_t, I_xx, and "
            "S_xx. Ineffective strips are deducted as rectangles of thickness t_t "
            "(neglecting minor toe-fillet overlap), and W_eff uses distances to the "
            "gross extreme fibres (z = 0, z = h_t) per EN 1993-1-5 Cl. 4.3. "
            "Interconnection spacing (EN 1993-1-1 Cl. 6.4.4), y-y bending, shear, "
            "axial/combined actions, and lateral-torsional buckling are out of scope."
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

    profile = section_properties(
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

    with document_section(
        id="outstand-geometry", title="Outstand geometry and material factor"
    ):
        material_factor: Annotated[
            float,
            symbol(
                id="eps_t",
                glyph="ε_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        centroid_from_flange: Annotated[
            float,
            symbol(
                id="z_c",
                glyph="z_{c}",
                description="Distance from outer top flange face to gross centroid x-x",
                unit="mm",
            ),
        ] = side_length - profile["single_angle_centroid_y"]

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
                description="Flat outstand width per EN 1993-1-1 Table 5.2 sheet 2",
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

        gross_flange_modulus_xx: Annotated[
            float,
            symbol(
                id="S_xx_fl",
                glyph='S_{"xx",fl}',
                description="Gross elastic section modulus about x-x to outer top flange face",
                unit="mm^3",
            ),
        ] = profile["second_moment_of_area_xx"] / centroid_from_flange

        gross_min_modulus_xx: Annotated[
            float,
            symbol(
                id="S_xx_el",
                glyph='S_{"xx",el}',
                description="Minimum gross elastic section modulus about axis x-x",
                unit="mm^3",
            ),
        ] = min(profile["elastic_section_modulus_xx"], gross_flange_modulus_xx)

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
        ) / profile["single_angle_centroid_y"]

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
        stem_sc_plastic_alpha: Annotated[
            float,
            symbol(
                id="alpha_pl_sc",
                glyph="α_{pl,sc}",
                description="Plastic compression fraction of flat stem (PNA lies above z_r)",
                unit="",
            ),
        ] = 1.0

        stem_sc_class1_limit: Annotated[
            float,
            symbol(
                id="c1_sc",
                glyph="L_{1,sc}",
                description="Class 1 slenderness limit (EN 1993-1-1 Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor / stem_sc_plastic_alpha

        stem_sc_class2_limit: Annotated[
            float,
            symbol(
                id="c2_sc",
                glyph="L_{2,sc}",
                description="Class 2 slenderness limit (EN 1993-1-1 Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor / stem_sc_plastic_alpha

        stem_sc_class3_limit: Annotated[
            float,
            symbol(
                id="c3_sc",
                glyph="L_{3,sc}",
                description="Class 3 slenderness limit (EN 1993-1-1 Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(stem_tip_plate["buckling_factor"])

        stem_sc_class: Annotated[
            int,
            symbol(
                id="cls_sc",
                glyph="C_{cl,sc}",
                description="Cross-section class for stem tips in compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness_ratio <= stem_sc_class1_limit
            else 2
            if outstand_slenderness_ratio <= stem_sc_class2_limit
            else 3
            if outstand_slenderness_ratio <= stem_sc_class3_limit
            else 4
        )

        stem_sc_is_class4: Annotated[
            int,
            symbol(
                id="is_c4_sc",
                glyph="δ_{4,sc}",
                description="Class 4 indicator for stem tips in compression (1 = yes, 0 = no)",
                unit="",
            ),
        ] = 1 if stem_sc_class == 4 else 0

        stem_sc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_sc",
                glyph="b_{lost,sc}",
                description="Ineffective width removed from each compressed vertical stem",
                unit="mm",
                comment="Next to NA z_c for ψ_sc < 0; at free tip for ψ_sc >= 0 (Table 4.2)",
            ),
        ] = (
            (1.0 - stem_tip_plate["reduction_factor"]) * stem_sc_compressed_width
            if stem_sc_is_class4 == 1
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
        ] = profile["cross_section_area"] - stem_sc_lost_area

        stem_sc_area_ratio: Annotated[
            float,
            symbol(
                id="eta_A_sc",
                glyph="η_{A,sc}",
                description="Effective-to-gross area retention ratio (stem tips in compression)",
                unit="",
            ),
        ] = stem_sc_effective_area / profile["cross_section_area"]

        stem_sc_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_sc",
                glyph="z_{lost,sc}",
                description="Centroid of removed stem strips from outer top flange face (Case 1)",
                unit="mm",
                comment="BS EN 1993-1-5:2006 Table 4.2: free-tip b_eff (ψ < 0) vs root (ψ >= 0)",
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
            stem_sc_lost_area * (stem_sc_lost_centroid - centroid_from_flange)
        ) / stem_sc_effective_area

        stem_sc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_sc",
                glyph="z_{ce,sc}",
                description="Distance from outer top flange face to effective centroid x-x",
                unit="mm",
            ),
        ] = centroid_from_flange - stem_sc_neutral_axis_shift

        stem_sc_tip_distance: Annotated[
            float,
            symbol(
                id="y_tip_sc",
                glyph="y_{tip,sc}",
                description="Distance from effective centroid x-x to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["single_angle_centroid_y"] + stem_sc_neutral_axis_shift

        stem_sc_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_sc",
                glyph="I_{lost,sc}",
                description="Second moment of area of removed stem strips about gross axis x-x",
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
                description="Effective second moment of area about x-x (stem tips in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_xx"]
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
                description="Minimum effective section modulus about x-x (Case 1)",
                unit="mm^3",
            ),
        ] = min(stem_sc_modulus_flange, stem_sc_modulus_tip)

    text(
        id="flange-comp-note",
        content=(
            "Case 2 evaluates bending with the two horizontal flange outstands in "
            "uniform compression (psi = 1.0, mode 1) and the vertical stems primarily "
            "in tension; the small stem strip compressed near the root fillet is "
            "checked using mode 2 after updating the centroid for any flange reduction."
        ),
    )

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
        flange_fc_class1_limit: Annotated[
            float,
            symbol(
                id="c1_fl",
                glyph="L_{1,fl}",
                description="Flange Class 1 limit in uniform compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor

        flange_fc_class2_limit: Annotated[
            float,
            symbol(
                id="c2_fl",
                glyph="L_{2,fl}",
                description="Flange Class 2 limit in uniform compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor

        flange_fc_class3_limit: Annotated[
            float,
            symbol(
                id="c3_fl",
                glyph="L_{3,fl}",
                description="Flange Class 3 limit in uniform compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 14.0 * material_factor

        flange_fc_class: Annotated[
            int,
            symbol(
                id="cls_fl",
                glyph="C_{cl,fl}",
                description="Flange outstand class in uniform compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness_ratio <= flange_fc_class1_limit
            else 2
            if outstand_slenderness_ratio <= flange_fc_class2_limit
            else 3
            if outstand_slenderness_ratio <= flange_fc_class3_limit
            else 4
        )

        flange_fc_is_class4: Annotated[
            int,
            symbol(
                id="is_c4_fl",
                glyph="δ_{4,fl}",
                description="Flange outstand Class 4 indicator (1 = yes, 0 = no)",
                unit="",
            ),
        ] = 1 if flange_fc_class == 4 else 0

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
            if flange_fc_is_class4 == 1
            else 0.0
        )

        flange_fc_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_fl",
                glyph="b_{eff,fl}",
                description="Effective width of each compressed horizontal flange outstand",
                unit="mm",
            ),
        ] = outstand_flat_width - flange_fc_lost_width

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
        ] = profile["cross_section_area"] - flange_fc_lost_area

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
                glyph="L_{3,sf}",
                description="Stem root-compressed Class 3 limit (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(stem_root_plate["buckling_factor"])

        stem_fc_is_class4: Annotated[
            int,
            symbol(
                id="is_c4_sf",
                glyph="δ_{4,sf}",
                description="Stem root-compressed Class 4 indicator (1 = yes, 0 = no)",
                unit="",
            ),
        ] = (
            1
            if (
                stem_fc_compressed_width > 0.0
                and outstand_slenderness_ratio > stem_fc_class3_limit
            )
            else 0
        )

        flange_fc_section_class: Annotated[
            int,
            symbol(
                id="cls_fc",
                glyph="C_{cl,fc}",
                description="Cross-section class for flanges in compression (1 to 4)",
                unit="",
            ),
        ] = (
            4
            if (flange_fc_is_class4 == 1 or stem_fc_is_class4 == 1)
            else flange_fc_class
        )

        flange_fc_section_is_class4: Annotated[
            int,
            symbol(
                id="is_c4_fc",
                glyph="δ_{4,fc}",
                description="Class 4 indicator for flanges in compression (1 = yes, 0 = no)",
                unit="",
            ),
        ] = 1 if flange_fc_section_class == 4 else 0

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
            if stem_fc_is_class4 == 1
            else 0.0
        )

        stem_fc_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_sf",
                glyph="b_{eff,sf}",
                description="Effective root-compressed width per vertical stem (Case 2)",
                unit="mm",
            ),
        ] = stem_fc_compressed_width - stem_fc_lost_width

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
        ] = profile["cross_section_area"] - flange_fc_lost_area - stem_fc_lost_area

        flange_fc_area_ratio: Annotated[
            float,
            symbol(
                id="eta_A_fc",
                glyph="η_{A,fc}",
                description="Effective-to-gross area retention ratio (flanges in compression)",
                unit="",
            ),
        ] = flange_fc_effective_area / profile["cross_section_area"]

        flange_fc_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_fc",
                glyph="e_{N,fc}",
                description="Centroidal axis shift downward toward bottom tension stem tips",
                unit="mm",
            ),
        ] = (
            flange_fc_lost_area * (centroid_from_flange - flange_fc_lost_centroid)
            + stem_fc_lost_area * (centroid_from_flange - stem_fc_lost_centroid)
        ) / flange_fc_effective_area

        flange_fc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_fc",
                glyph="z_{ce,fc}",
                description="Distance from outer top flange face to effective centroid x-x",
                unit="mm",
            ),
        ] = centroid_from_flange + flange_fc_neutral_axis_shift

        flange_fc_tip_distance: Annotated[
            float,
            symbol(
                id="y_tip_fc",
                glyph="y_{tip,fc}",
                description="Distance from effective centroid x-x to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["single_angle_centroid_y"] - flange_fc_neutral_axis_shift

        flange_fc_lost_flange_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fl",
                glyph="I_{lost,fl}",
                description="Second moment of area of removed flange strips about gross axis x-x",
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
                description="Second moment of area of removed stem strips about gross axis x-x",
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
                description="Effective second moment of area about x-x (flanges in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_xx"]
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
                description="Minimum effective section modulus about x-x (Case 2)",
                unit="mm^3",
            ),
        ] = min(flange_fc_modulus_flange, flange_fc_modulus_tip)

    with document_section(
        id="governing-summary", title="Governing pure-bending summary (axis x-x)"
    ):
        governing_section_class: Annotated[
            int,
            symbol(
                id="cls_gov",
                glyph="C_{cl}",
                description="Governing cross-section class across both x-x bending senses (1 to 4)",
                unit="",
            ),
        ] = max(stem_sc_class, flange_fc_section_class)

        governing_is_class4: Annotated[
            int,
            symbol(
                id="is_c4",
                glyph="δ_{4}",
                description="Governing Class 4 indicator (1 = Class 4 in either sense, 0 = no)",
                unit="",
            ),
        ] = 1 if governing_section_class == 4 else 0

        stem_sc_governs: Annotated[
            int,
            symbol(
                id="gov_sc",
                glyph="δ_{sc}",
                description="Bending-sense indicator (1 = stem compression governs W_eff,xx, 0 = flange)",
                unit="",
            ),
        ] = (
            1
            if stem_sc_effective_modulus <= flange_fc_effective_modulus
            else 0
        )

        governing_effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective area for the bending sense governing W_eff,xx",
                unit="mm^2",
            ),
        ] = (
            stem_sc_effective_area
            if stem_sc_governs == 1
            else flange_fc_effective_area
        )

        governing_area_ratio: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio for governing sense",
                unit="",
            ),
        ] = governing_effective_area / profile["cross_section_area"]

        governing_neutral_axis_shift: Annotated[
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

        governing_effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_xx",
                glyph='I_{eff,"xx"}',
                description="Effective second moment of area about x-x for governing sense",
                unit="mm^4",
            ),
        ] = (
            stem_sc_effective_second_moment
            if stem_sc_governs == 1
            else flange_fc_effective_second_moment
        )

        governing_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_xx",
                glyph='W_{eff,"xx"}',
                description="Governing minimum effective section modulus about axis x-x",
                unit="mm^3",
            ),
        ] = min(stem_sc_effective_modulus, flange_fc_effective_modulus)

    return {
        "shear_modulus": profile["shear_modulus"],
        "overall_breadth": profile["overall_breadth"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "single_angle_centroid_x": profile["single_angle_centroid_x"],
        "single_angle_centroid_y": profile["single_angle_centroid_y"],
        "centroid_from_flange": centroid_from_flange,
        "second_moment_of_area_xx": profile["second_moment_of_area_xx"],
        "second_moment_of_area_yy": profile["second_moment_of_area_yy"],
        "elastic_section_modulus_xx": profile["elastic_section_modulus_xx"],
        "gross_flange_modulus_xx": gross_flange_modulus_xx,
        "gross_min_modulus_xx": gross_min_modulus_xx,
        "elastic_section_modulus_yy": profile["elastic_section_modulus_yy"],
        "yield_strength": material["yield_strength"],
        "material_factor": material_factor,
        "outstand_flat_width": outstand_flat_width,
        "outstand_slenderness_ratio": outstand_slenderness_ratio,
        "stem_sc_stress_ratio": stem_sc_stress_ratio,
        "stem_sc_buckling_factor": stem_tip_plate["buckling_factor"],
        "stem_sc_reduction_factor": stem_tip_plate["reduction_factor"],
        "stem_sc_class": stem_sc_class,
        "stem_sc_is_class4": stem_sc_is_class4,
        "stem_sc_effective_width": stem_sc_effective_width,
        "stem_sc_lost_width": stem_sc_lost_width,
        "stem_sc_effective_area": stem_sc_effective_area,
        "stem_sc_neutral_axis_shift": stem_sc_neutral_axis_shift,
        "stem_sc_effective_second_moment": stem_sc_effective_second_moment,
        "stem_sc_modulus_flange": stem_sc_modulus_flange,
        "stem_sc_modulus_tip": stem_sc_modulus_tip,
        "stem_sc_effective_modulus": stem_sc_effective_modulus,
        "flange_fc_reduction_factor": flange_plate["reduction_factor"],
        "flange_fc_class": flange_fc_class,
        "flange_fc_lost_width": flange_fc_lost_width,
        "stem_fc_compressed_width": stem_fc_compressed_width,
        "stem_fc_stress_ratio": stem_fc_stress_ratio,
        "stem_fc_reduction_factor": stem_root_plate["reduction_factor"],
        "stem_fc_is_class4": stem_fc_is_class4,
        "stem_fc_lost_width": stem_fc_lost_width,
        "flange_fc_section_class": flange_fc_section_class,
        "flange_fc_section_is_class4": flange_fc_section_is_class4,
        "flange_fc_effective_area": flange_fc_effective_area,
        "flange_fc_neutral_axis_shift": flange_fc_neutral_axis_shift,
        "flange_fc_effective_second_moment": flange_fc_effective_second_moment,
        "flange_fc_modulus_flange": flange_fc_modulus_flange,
        "flange_fc_modulus_tip": flange_fc_modulus_tip,
        "flange_fc_effective_modulus": flange_fc_effective_modulus,
        "governing_section_class": governing_section_class,
        "governing_is_class4": governing_is_class4,
        "stem_sc_governs": stem_sc_governs,
        "governing_effective_area": governing_effective_area,
        "governing_area_ratio": governing_area_ratio,
        "governing_neutral_axis_shift": governing_neutral_axis_shift,
        "governing_effective_second_moment": governing_effective_second_moment,
        "governing_effective_modulus": governing_effective_modulus,
    }
