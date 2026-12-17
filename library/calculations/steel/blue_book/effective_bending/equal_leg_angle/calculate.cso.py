"""Effective section properties in pure bending for a hot-rolled equal leg angle."""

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
    calculate as outstand_reduction,
)
from _cso_bindings.steel.blue_book.sections.equal_leg_angle.calculate import (
    calculate as equal_leg_angle_properties,
)


@calculation(
    id="blue-book-equal-leg-angle-effective-bending",
    title="Blue Book: Equal leg angle effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/50-pure-bending-effective-section-properties-hot-formed-equal-leg-angles-wsw168a1987.json",
        "ogSourceId": "wsw168a1987",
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
    ] = 100.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Leg thickness", unit="mm")
    ] = 10.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 16.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 8.0,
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
    ] = 275,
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
    assert thickness > 0, "Leg thickness must be positive"
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert (
        thickness <= 150.0
    ), "Leg thickness must not exceed 150 mm for EN 10025 yield-strength lookup"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert toe_radius >= 0, "Toe radius must be non-negative"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
    assert (
        root_radius < side_length - thickness
    ), "Flat outstand width h_t - t_t - r_root must be positive"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert (
        -1.0 < poisson_ratio < 0.5
    ), "Poisson's ratio must lie strictly between -1 and 0.5"
    assert density > 0, "Density must be positive"

    text(
        id="scope",
        content=(
            "Cross-section classification and effective section properties in pure "
            "bending for a hot-rolled equal leg angle to BS EN 1993-1-1 Cl. 5.5.2 / "
            "Table 5.2 (sheet 2), BS EN 1993-1-5 Cl. 4.3–4.4 / Table 4.2, and SCI "
            "P363. Default inputs are 100 × 100 × 10 in S275 (EN 10025-2) with "
            "non-standard default radii r_root = 16 mm and r_toe = 8 mm (standard "
            "BS EN 10056-1 catalogue radii for 100 × 100 × 10 are r_1 = 12 mm and "
            "r_2 = 6 mm; 16/8 mm corresponds to 150 × 150). Call qualifiers twp, "
            "hfp, and hwp identify the tip-compressed vertical leg, heel-compressed "
            "horizontal leg, and heel-compressed vertical leg outstand reductions.\n\n"
            "Coordinates follow the diagram with the outer heel at z = 0, the "
            "horizontal leg along z = 0 to t_t, the vertical leg along z = 0 to "
            "h_t, and the horizontal centroidal axis y-y at z = c_t (in the composed "
            "gross section, I_xy corresponds to I_yz). Because I_xy ≠ 0, pure "
            "bending about geometric axis y-y (or z-z, identical by symmetry) "
            "applies only when continuously restrained against bending about the "
            "perpendicular geometric axis; unrestrained angles bend about principal "
            "axes u-u and v-v (gross S_uu and S_vv are reported in the composed "
            "gross section and forwarded in the public outputs).\n\n"
            "Both uniaxial bending senses about y-y are evaluated using flat "
            "outstand width c = h_t - t_t - r_root: (a) vertical-leg tip in "
            "compression (horizontal leg in tension; vertical leg checked in mode 1 "
            "with α_p,tip = 1.0 since the PNA lies below t_t + r_root), and "
            "(b) heel and horizontal leg in compression (horizontal leg at ψ = 1.0, "
            "k_σ = 0.43; vertical-leg root checked in mode 2 when c_t > t_t + "
            "r_root, conservatively clamped at Table 4.2's lower bound ψ = -1.0, "
            "k_σ = 23.8). Elastic stress ratios ψ are evaluated in a single pass "
            "from the gross centroid c_t without iteration for both bending senses: "
            "for very slender Class 4 angles with tip in compression, iterating to "
            "the shifted centroid further lowers W_eff,y,tip; for heel in "
            "compression, the vertical-leg root-compressed zone likewise uses gross "
            "c_t rather than an intermediate effective-flange centroid per EN "
            "1993-1-5 Cl. 4.3(4). Per BS EN 1993-1-5:2006 Table 4.2, for tip in "
            "compression b_eff,tip lies adjacent to the free tip when ψ_tip < 0 "
            "(so b_lost,tip is deducted next to the neutral axis) and adjacent to "
            "the supported root when ψ_tip >= 0 (b_lost,tip deducted at the free "
            "tip). Ineffective strips are deducted as rectangles of "
            "thickness t_t (ignoring minor toe-fillet overlap), and W_eff uses the "
            "gross extreme-fibre distance max(z_eff, h_t - z_eff). Does not check "
            "LTB, shear, axial interaction, or principal-axis Class 4 reductions."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic equal leg angle showing leg length h_t, thickness t_t, "
            "root radius r_root (r_1), toe radius r_toe (r_2), centroid "
            "distance c_t, orthogonal axes y-y and z-z, and principal axes "
            "u-u and v-v."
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

    profile = equal_leg_angle_properties(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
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
        id="outstand-geometry", title="Outstand slenderness and material factor"
    ):
        gross_leg_ratio: Annotated[
            float,
            symbol(
                id="lambda_ht",
                glyph="λ_{ht}",
                description="Gross leg length-to-thickness ratio h_t / t_t",
                unit="",
            ),
        ] = side_length / thickness

        flat_outstand_width: Annotated[
            float,
            symbol(
                id="c_out",
                glyph="c_{out}",
                description="Flat outstand width of each leg (EN 1993-1-1 Table 5.2)",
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
                description="Steel grade factor (EN 1993-1-1 Table 5.2)",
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
        tip_plastic_alpha: Annotated[
            float,
            symbol(
                id="alpha_p_tip",
                glyph="α_{p,tip}",
                description="Plastic compressed fraction of vertical-leg outstand (PNA below t_t + r_root)",
                unit="",
            ),
        ] = 1.0

        tip_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_tip",
                glyph="λ_{1,tip}",
                description="Class 1 c/t limit for outstand tip in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor / tip_plastic_alpha

        tip_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_tip",
                glyph="λ_{2,tip}",
                description="Class 2 c/t limit for outstand tip in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor / tip_plastic_alpha

        tip_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_tip",
                glyph="λ_{3,tip}",
                description="Class 3 c/t limit for outstand tip in compression (Table 5.2 sheet 2)",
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
                comment="Next to NA for ψ_tip < 0; at free tip for ψ_tip >= 0 (Table 4.2)",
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
        ] = profile["cross_section_area"] - tip_lost_area

        tip_area_ratio: Annotated[
            float,
            symbol(
                id="Delta_A_tip",
                glyph="Δ_{A,tip}",
                description="Effective-to-gross area ratio (tip in compression)",
                unit="",
            ),
        ] = tip_effective_area / profile["cross_section_area"]

        tip_lost_centroid_z: Annotated[
            float,
            symbol(
                id="z_lost_tip",
                glyph="z_{lost,tip}",
                description="Distance from outer heel back to centroid of deducted vertical-leg strip",
                unit="mm",
                comment="BS EN 1993-1-5:2006 Table 4.2: free-tip b_eff (ψ < 0) vs root (ψ >= 0)",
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
            profile["cross_section_area"] * profile["centroid_distance"]
            - tip_lost_area * tip_lost_centroid_z
        ) / tip_effective_area

        tip_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_tip",
                glyph="e_{N,tip}",
                description="Shift of y-y neutral axis relative to gross centroid (positive toward tip; tip in compression)",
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
                id="I_y_eff_tip",
                glyph="I_{y,eff,tip}",
                description="Effective second moment of area about y-y (tip in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_yy"]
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
                description="Elastic stress ratio sigma_tip / sigma_root of vertical-leg outstand (-1.0 when wholly in tension)",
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
                description="Vertical-leg stress ratio capped at EN 1993-1-5 Table 4.2 lower bound -1.0",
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
        heel_flange_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_hf",
                glyph="λ_{1,hf}",
                description="Class 1 c/t limit for uniformly compressed horizontal leg (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor

        heel_flange_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_hf",
                glyph="λ_{2,hf}",
                description="Class 2 c/t limit for uniformly compressed horizontal leg (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor

        heel_flange_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_hf",
                glyph="λ_{3,hf}",
                description="Class 3 c/t limit for uniformly compressed horizontal leg (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 14.0 * material_factor

        heel_flange_class: Annotated[
            int,
            symbol(
                id="C_hf",
                glyph="C_{hf}",
                description="Class of uniformly compressed horizontal leg",
                unit="",
            ),
        ] = (
            1
            if outstand_slenderness <= heel_flange_class1_limit
            else 2
            if outstand_slenderness <= heel_flange_class2_limit
            else 3
            if outstand_slenderness <= heel_flange_class3_limit
            else 4
        )

        heel_web_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_hw",
                glyph="λ_{3,hw}",
                description="Class 3 c/t limit for root-compressed vertical leg (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(heel_web_plate["buckling_factor"])

        heel_web_class: Annotated[
            int,
            symbol(
                id="C_hw",
                glyph="C_{hw}",
                description="Class of vertical leg in heel-in-compression (1 when plastically in tension or elastically non-slender; 4 if elastic root exceeds Class 3)",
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
                description="Ineffective width deducted from vertical-leg compressed zone next to neutral axis",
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

        heel_total_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_heel",
                glyph="A_{lost,heel}",
                description="Total ineffective area (heel in compression)",
                unit="mm^2",
            ),
        ] = heel_flange_lost_area + heel_web_lost_area

        heel_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_heel",
                glyph="A_{eff,heel}",
                description="Effective area in y-y bending (heel in compression)",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - heel_total_lost_area

        heel_area_ratio: Annotated[
            float,
            symbol(
                id="Delta_A_heel",
                glyph="Δ_{A,heel}",
                description="Effective-to-gross area ratio (heel in compression)",
                unit="",
            ),
        ] = heel_effective_area / profile["cross_section_area"]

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
            profile["cross_section_area"] * profile["centroid_distance"]
            - heel_flange_lost_area * heel_flange_lost_centroid_z
            - heel_web_lost_area * heel_web_lost_centroid_z
        ) / heel_effective_area

        heel_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_heel",
                glyph="e_{N,heel}",
                description="Shift of y-y neutral axis relative to gross centroid (positive toward tip; heel in compression)",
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
                id="I_y_eff_heel",
                glyph="I_{y,eff,heel}",
                description="Effective second moment of area about y-y (heel in compression)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_yy"]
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
        governing_section_class: Annotated[
            int,
            symbol(
                id="C_gov",
                glyph="C_{gov}",
                description="Governing section class across both bending senses about y-y (or z-z)",
                unit="",
            ),
        ] = max(section_class_tip, section_class_heel)

        governing_effective_inertia_y: Annotated[
            float,
            symbol(
                id="I_y_eff",
                glyph="I_{y,eff}",
                description="Governing (minimum) effective second moment of area about y-y (equals z-z by symmetry)",
                unit="mm^4",
            ),
        ] = min(tip_effective_inertia_y, heel_effective_inertia_y)

        governing_effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing (minimum) effective elastic section modulus about y-y (equals z-z by symmetry)",
                unit="mm^3",
            ),
        ] = min(tip_effective_modulus_y, heel_effective_modulus_y)

        text(
            id="principal-axes-note",
            content=(
                "For unrestrained bending, use the principal-axis gross elastic moduli "
                "S_uu and S_vv from the composed equal leg angle section calculation "
                "(forwarded in the public outputs) rather than the restrained geometric-"
                "axis values above."
            ),
        )

    return {
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "centroid_distance": profile["centroid_distance"],
        "second_moment_of_area_yy": profile["second_moment_of_area_yy"],
        "product_of_area_xy": profile["product_of_area_xy"],
        "second_moment_of_area_uu": profile["second_moment_of_area_uu"],
        "second_moment_of_area_vv": profile["second_moment_of_area_vv"],
        "elastic_section_modulus_yy": profile["elastic_section_modulus_yy"],
        "elastic_section_modulus_uu": profile["elastic_section_modulus_uu"],
        "elastic_section_modulus_vv": profile["elastic_section_modulus_vv"],
        "yield_strength": material["yield_strength"],
        "gross_leg_ratio": gross_leg_ratio,
        "flat_outstand_width": flat_outstand_width,
        "outstand_slenderness": outstand_slenderness,
        "material_factor": material_factor,
        "tip_stress_ratio": tip_stress_ratio,
        "tip_buckling_factor": tip_web_plate["buckling_factor"],
        "tip_reduction_factor": tip_web_plate["reduction_factor"],
        "section_class_tip": section_class_tip,
        "tip_compression_depth": tip_compression_depth,
        "tip_effective_width": tip_effective_width,
        "tip_lost_width": tip_lost_width,
        "tip_effective_area": tip_effective_area,
        "tip_effective_centroid_z": tip_effective_centroid_z,
        "tip_neutral_axis_shift": tip_neutral_axis_shift,
        "tip_effective_inertia_y": tip_effective_inertia_y,
        "tip_effective_modulus_y": tip_effective_modulus_y,
        "heel_flange_class": heel_flange_class,
        "heel_web_class": heel_web_class,
        "section_class_heel": section_class_heel,
        "heel_flange_reduction_factor": heel_flange_plate["reduction_factor"],
        "heel_flange_effective_width": heel_flange_effective_width,
        "heel_flange_lost_width": heel_flange_lost_width,
        "heel_web_stress_ratio": heel_web_stress_ratio,
        "heel_web_buckling_factor": heel_web_plate["buckling_factor"],
        "heel_web_reduction_factor": heel_web_plate["reduction_factor"],
        "heel_web_lost_width": heel_web_lost_width,
        "heel_effective_area": heel_effective_area,
        "heel_effective_centroid_z": heel_effective_centroid_z,
        "heel_neutral_axis_shift": heel_neutral_axis_shift,
        "heel_effective_inertia_y": heel_effective_inertia_y,
        "heel_effective_modulus_y": heel_effective_modulus_y,
        "governing_section_class": governing_section_class,
        "governing_effective_inertia_y": governing_effective_inertia_y,
        "governing_effective_modulus_y": governing_effective_modulus_y,
    }
