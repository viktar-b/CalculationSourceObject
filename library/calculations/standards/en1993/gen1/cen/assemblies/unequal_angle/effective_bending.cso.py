"""Effective section properties in pure bending for a hot-rolled unequal leg angle."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.plates.outstand_element import (
    calculate as outstand_reduction,
)
from _cso_bindings.core.geometry.primitives.angle_toe_strip import (
    calculate as evaluate_toe_strip,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade

from .inputs import (
    BendingAxis,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle-effective-bending",
    title="EN 1993: Unequal leg angle effective properties (pure bending)",
    metadata={
        "standard": "EN 1993-1-1 / EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "tip_effective_modulus",
            "heel_effective_modulus",
            "effective_modulus",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
    root=True,
)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    bending_axis: BendingAxis = 1,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
    assert (
        root_radius < short_leg - thickness
    ), "Flat outstand width b_t - t_t - r_root must be positive."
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
            "r_root = r_1, r_toe = r_2, centroid C at (c_y, c_z), geometric axes "
            "y-y (parallel to b_t) and z-z (parallel to h_t), and principal axes u-u / v-v."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with sharp outer heel at "
            "bottom-left, vertical long leg h_t, horizontal short leg b_t, leg "
            "thickness t_t, inner root fillet r_root, rounded inner toes r_toe, "
            "centroid C at distances c_y and c_z from outer backs, horizontal "
            "axis y, vertical axis z, and rotated principal axes u and v at angle alpha_pr."
        ),
    )
    text(
        id="scope",
        content=(
            "- Pure bending about geometric axis y-y or z-z assumes continuous restraint against orthogonal bending and twist (I_{yz} != 0).\n"
            "- Classifies each leg via Table 5.2 sheet 2 (c_{out}, α_{tip}) and reduces Class 4 plates via EN 1993-1-5 Cl. 4.4(2) using full leg length (b̄ = h_{w} or b_{f}).\n"
            "- Iterates Class 4 tip compression (3 passes), applies Cl. 4.3(4) intermediate NA shift in heel compression, and clips strips to r_{toe}.\n"
            "- Gross principal-axis moduli W_{el,u} and W_{el,v} apply to Class 1–3 unrestrained bending only; reduces identically to equal-leg angle when h_{t} = b_{t}."
        ),
    )

    profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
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
        id="outstand-geometry",
        title="Active bending plane, outstand slenderness and material factor",
    ):
        web_leg_length: Annotated[
            float,
            symbol(
                id="h_w",
                glyph="h_{w}",
                description="Leg length in plane of bending perpendicular to active axis",
                unit="mm",
            ),
        ] = long_leg if bending_axis == 1 else short_leg

        flange_leg_length: Annotated[
            float,
            symbol(
                id="b_f",
                glyph="b_{f}",
                description="Leg length parallel to active bending axis",
                unit="mm",
            ),
        ] = short_leg if bending_axis == 1 else long_leg

        gross_centroid_from_back: Annotated[
            float,
            symbol(
                id="c_act",
                glyph="c_{act}",
                description="Gross centroid distance from outer back of flange leg toward web tip",
                unit="mm",
            ),
        ] = profile["centroid_z"] if bending_axis == 1 else profile["centroid_y"]

        gross_second_moment: Annotated[
            float,
            symbol(
                id="I_act",
                glyph="I_{act}",
                description="Gross second moment of area about active geometric bending axis",
                unit="mm^4",
            ),
        ] = profile["second_moment_y"] if bending_axis == 1 else profile["second_moment_z"]

        root_tangent_from_back: Annotated[
            float,
            symbol(
                id="z_r",
                glyph="z_{r}",
                description="Distance from outer back of flange leg to root-fillet tangent",
                unit="mm",
            ),
        ] = thickness + root_radius

        web_flat_width: Annotated[
            float,
            symbol(
                id="c_out_w",
                glyph="c_{out,w}",
                description="Flat outstand width of in-plane web leg (Table 5.2)",
                unit="mm",
            ),
        ] = web_leg_length - root_tangent_from_back

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_out_f",
                glyph="c_{out,f}",
                description="Flat outstand width of parallel flange leg (Table 5.2)",
                unit="mm",
            ),
        ] = flange_leg_length - root_tangent_from_back

        web_outstand_slenderness: Annotated[
            float,
            symbol(
                id="lambda_ct_w",
                glyph="λ_{ct,w}",
                description="In-plane web-leg flat outstand ratio c_{out,w} / t_t",
                unit="",
            ),
        ] = web_flat_width / thickness

        flange_outstand_slenderness: Annotated[
            float,
            symbol(
                id="lambda_ct_f",
                glyph="λ_{ct,f}",
                description="Parallel flange-leg flat outstand ratio c_{out,f} / t_t",
                unit="",
            ),
        ] = flange_flat_width / thickness

        web_gross_leg_ratio: Annotated[
            float,
            symbol(
                id="lambda_ht_w",
                glyph="λ_{ht,w}",
                description="In-plane web-leg gross ratio h_w / t_t (EN 1993-1-5 Cl. 4.4(2))",
                unit="",
            ),
        ] = web_leg_length / thickness

        flange_gross_leg_ratio: Annotated[
            float,
            symbol(
                id="lambda_ht_f",
                glyph="λ_{ht,f}",
                description="Parallel flange-leg gross ratio b_f / t_t (EN 1993-1-5 Cl. 4.4(2))",
                unit="",
            ),
        ] = flange_leg_length / thickness

        material_factor: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor (Table 5.2)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        web_toe_spandrel_area: Annotated[
            float,
            symbol(
                id="A_toe_sp",
                glyph="A_{toe,sp}",
                description="Single rounded-toe spandrel area removed at leg tip",
                unit="mm^2",
            ),
        ] = toe_radius**2 * (1.0 - math.pi / 4.0)

        tip_plastic_neutral_axis: Annotated[
            float,
            symbol(
                id="z_pna_tip",
                glyph="z_{pna,tip}",
                description="Plastic neutral axis depth from outer flange back (clamped at z_r when inside flange/fillet)",
                unit="mm",
                comment="Exact in flat outstand (z_{pna,tip} > z_r); flat outstand is fully compressed when clamped to z_r",
            ),
        ] = max(
            root_tangent_from_back,
            web_leg_length - (0.5 * profile["area"] + web_toe_spandrel_area) / thickness,
        )

        tip_plastic_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_tip",
                glyph="α_{tip}",
                description="Plastic compressed fraction of in-plane flat outstand (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = max(
            1e-6,
            min(
                1.0,
                (web_leg_length - tip_plastic_neutral_axis) / web_flat_width,
            ),
        )

    with document_section(
        id="tip-stress-ratio", title="Tip in compression: gross stress gradient"
    ):
        tip_stress_ratio_gross: Annotated[
            float,
            symbol(
                id="psi_tip_1",
                glyph="ψ_{tip,1}",
                description="Gross elastic stress ratio sigma_root / sigma_tip on in-plane leg flat outstand",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_back - gross_centroid_from_back)
                / (web_leg_length - gross_centroid_from_back),
            ),
        )

    tip_web_plate_1 = outstand_reduction(
        slenderness_ratio=web_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=tip_stress_ratio_gross,
        stress_mode=1,
    )

    with document_section(
        id="tip-pass-1-width",
        title="Tip in compression: classification and Pass 1 strip width",
    ):
        tip_class1_limit: Annotated[
            float,
            symbol(
                id="lambda_1_tip",
                glyph="λ_{1,tip}",
                description="Class 1 c/t limit for outstand tip in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor / tip_plastic_compressed_fraction

        tip_class2_limit: Annotated[
            float,
            symbol(
                id="lambda_2_tip",
                glyph="λ_{2,tip}",
                description="Class 2 c/t limit for outstand tip in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor / tip_plastic_compressed_fraction

        tip_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_tip",
                glyph="λ_{3,tip}",
                description="Class 3 c/t limit for outstand tip in compression",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(tip_web_plate_1["buckling_factor"])

        section_class_tip: Annotated[
            int,
            symbol(
                id="C_tip",
                glyph="C_{tip}",
                description="Cross-section class for active-axis bending with in-plane leg tip in compression",
                unit="",
            ),
        ] = (
            1
            if web_outstand_slenderness <= tip_class1_limit
            else 2
            if web_outstand_slenderness <= tip_class2_limit
            else 3
            if web_outstand_slenderness <= tip_class3_limit
            else 4
        )

        tip_lost_width_1: Annotated[
            float,
            symbol(
                id="b_lost_tip_1",
                glyph="b_{lost,tip,1}",
                description="Pass 1 ineffective width deducted from in-plane compressed zone",
                unit="mm",
            ),
        ] = (
            (
                (1.0 - tip_web_plate_1["reduction_factor"])
                * (web_leg_length - gross_centroid_from_back)
                if tip_stress_ratio_gross < 0.0
                else min(
                    web_flat_width,
                    (1.0 - tip_web_plate_1["reduction_factor"]) * web_leg_length,
                )
            )
            if section_class_tip == 4
            else 0.0
        )

        tip_toe_strip_width_1: Annotated[
            float,
            symbol(
                id="b_toe_tip_1",
                glyph="b_{toe,tip,1}",
                description="Pass 1 nominal toe-tip strip width (nonzero only when ψ_tip,1 >= 0)",
                unit="mm",
            ),
        ] = tip_lost_width_1 if tip_stress_ratio_gross >= 0.0 else 0.0

    tip_toe_strip_1 = evaluate_toe_strip(
        leg_length=web_leg_length,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=tip_toe_strip_width_1,
    )

    with document_section(
        id="tip-pass-1-na",
        title="Tip in compression: Pass 1 neutral-axis update",
    ):
        tip_lost_area_1: Annotated[
            float,
            symbol(
                id="A_lost_tip_1",
                glyph="A_{lost,tip,1}",
                description="Pass 1 ineffective in-plane leg area",
                unit="mm^2",
            ),
        ] = (
            tip_lost_width_1 * thickness
            if tip_stress_ratio_gross < 0.0
            else tip_toe_strip_1["strip_area"]
        )

        tip_lost_first_moment_1: Annotated[
            float,
            symbol(
                id="Q_lost_tip_1",
                glyph="Q_{lost,tip,1}",
                description="Pass 1 first moment of omitted in-plane strip about outer heel back",
                unit="mm^3",
            ),
        ] = (
            tip_lost_area_1 * (gross_centroid_from_back + tip_lost_width_1 / 2.0)
            if tip_stress_ratio_gross < 0.0
            else tip_toe_strip_1["vertical_first_moment_about_back"]
        )

        tip_effective_centroid_1: Annotated[
            float,
            symbol(
                id="z_eff_tip_1",
                glyph="z_{eff,tip,1}",
                description="Pass 1 effective neutral-axis distance from outer heel back",
                unit="mm",
            ),
        ] = (
            profile["area"] * gross_centroid_from_back - tip_lost_first_moment_1
        ) / (profile["area"] - tip_lost_area_1)

        tip_stress_ratio_2: Annotated[
            float,
            symbol(
                id="psi_tip_2",
                glyph="ψ_{tip,2}",
                description="Pass 2 elastic stress ratio on in-plane leg flat outstand",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_back - tip_effective_centroid_1)
                / (web_leg_length - tip_effective_centroid_1),
            ),
        )

    tip_web_plate_2 = outstand_reduction(
        slenderness_ratio=web_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=tip_stress_ratio_2,
        stress_mode=1,
    )

    with document_section(
        id="tip-pass-2-width",
        title="Tip in compression: Pass 2 strip width",
    ):
        tip_lost_width_2: Annotated[
            float,
            symbol(
                id="b_lost_tip_2",
                glyph="b_{lost,tip,2}",
                description="Pass 2 ineffective width deducted from in-plane compressed zone",
                unit="mm",
            ),
        ] = (
            (
                (1.0 - tip_web_plate_2["reduction_factor"])
                * (web_leg_length - tip_effective_centroid_1)
                if tip_stress_ratio_2 < 0.0
                else min(
                    web_flat_width,
                    (1.0 - tip_web_plate_2["reduction_factor"]) * web_leg_length,
                )
            )
            if section_class_tip == 4
            else 0.0
        )

        tip_toe_strip_width_2: Annotated[
            float,
            symbol(
                id="b_toe_tip_2",
                glyph="b_{toe,tip,2}",
                description="Pass 2 nominal toe-tip strip width (nonzero only when ψ_tip,2 >= 0)",
                unit="mm",
            ),
        ] = tip_lost_width_2 if tip_stress_ratio_2 >= 0.0 else 0.0

    tip_toe_strip_2 = evaluate_toe_strip(
        leg_length=web_leg_length,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=tip_toe_strip_width_2,
    )

    with document_section(
        id="tip-pass-2-na",
        title="Tip in compression: Pass 2 neutral-axis update",
    ):
        tip_lost_area_2: Annotated[
            float,
            symbol(
                id="A_lost_tip_2",
                glyph="A_{lost,tip,2}",
                description="Pass 2 ineffective in-plane leg area",
                unit="mm^2",
            ),
        ] = (
            tip_lost_width_2 * thickness
            if tip_stress_ratio_2 < 0.0
            else tip_toe_strip_2["strip_area"]
        )

        tip_lost_first_moment_2: Annotated[
            float,
            symbol(
                id="Q_lost_tip_2",
                glyph="Q_{lost,tip,2}",
                description="Pass 2 first moment of omitted in-plane strip about outer heel back",
                unit="mm^3",
            ),
        ] = (
            tip_lost_area_2 * (tip_effective_centroid_1 + tip_lost_width_2 / 2.0)
            if tip_stress_ratio_2 < 0.0
            else tip_toe_strip_2["vertical_first_moment_about_back"]
        )

        tip_effective_centroid_2: Annotated[
            float,
            symbol(
                id="z_eff_tip_2",
                glyph="z_{eff,tip,2}",
                description="Pass 2 effective neutral-axis distance from outer heel back",
                unit="mm",
            ),
        ] = (
            profile["area"] * gross_centroid_from_back - tip_lost_first_moment_2
        ) / (profile["area"] - tip_lost_area_2)

        tip_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_tip",
                glyph="ψ_{tip}",
                description="Converged Pass 3 elastic stress ratio sigma_root / sigma_tip on in-plane leg flat outstand",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_back - tip_effective_centroid_2)
                / (web_leg_length - tip_effective_centroid_2),
            ),
        )

    tip_web_plate = outstand_reduction(
        slenderness_ratio=web_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=tip_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="tip-pass-3-width",
        title="Tip in compression: converged ineffective width",
    ):
        tip_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_tip",
                glyph="b_{c,tip}",
                description="Converged elastic compressed width of in-plane leg flat outstand",
                unit="mm",
            ),
        ] = (
            web_leg_length - tip_effective_centroid_2
            if tip_stress_ratio < 0.0
            else web_flat_width
        )

        tip_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_tip",
                glyph="b_{lost,tip}",
                description="Ineffective width deducted from in-plane compressed zone",
                unit="mm",
                comment="Next to Pass 2 NA for ψ_tip < 0; at free tip (b̄ = h_w, clipped to c_out,w) for ψ_tip >= 0",
            ),
        ] = (
            (
                (1.0 - tip_web_plate["reduction_factor"]) * tip_compression_depth
                if tip_stress_ratio < 0.0
                else min(
                    web_flat_width,
                    (1.0 - tip_web_plate["reduction_factor"]) * web_leg_length,
                )
            )
            if section_class_tip == 4
            else 0.0
        )

        tip_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_tip",
                glyph="b_{eff,tip}",
                description="Effective compressed width of in-plane leg outstand",
                unit="mm",
            ),
        ] = tip_compression_depth - tip_lost_width

        tip_toe_strip_width: Annotated[
            float,
            symbol(
                id="b_toe_tip",
                glyph="b_{toe,tip}",
                description="Converged toe-tip strip width (nonzero only when ψ_tip >= 0)",
                unit="mm",
            ),
        ] = tip_lost_width if tip_stress_ratio >= 0.0 else 0.0

    tip_toe_strip = evaluate_toe_strip(
        leg_length=web_leg_length,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=tip_toe_strip_width,
    )

    with document_section(
        id="tip-effective",
        title="Tip in compression: converged effective properties",
    ):
        tip_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_tip",
                glyph="A_{lost,tip}",
                description="Actual ineffective in-plane leg area deducted (clipped to r_toe when ψ_tip >= 0)",
                unit="mm^2",
            ),
        ] = (
            tip_lost_width * thickness
            if tip_stress_ratio < 0.0
            else tip_toe_strip["strip_area"]
        )

        tip_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_tip",
                glyph="A_{eff,tip}",
                description="Effective area in active-axis bending (tip in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - tip_lost_area

        tip_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_tip",
                glyph="z_{lost,tip}",
                description="Centroid of interior deducted strip from outer heel back (ψ_tip < 0)",
                unit="mm",
            ),
        ] = tip_effective_centroid_2 + tip_lost_width / 2.0

        tip_lost_first_moment: Annotated[
            float,
            symbol(
                id="Q_lost_tip",
                glyph="Q_{lost,tip}",
                description="First moment of deducted in-plane strip about outer heel back",
                unit="mm^3",
            ),
        ] = (
            tip_lost_area * tip_lost_centroid
            if tip_stress_ratio < 0.0
            else tip_toe_strip["vertical_first_moment_about_back"]
        )

        tip_effective_centroid: Annotated[
            float,
            symbol(
                id="z_eff_tip",
                glyph="z_{eff,tip}",
                description="Distance from outer heel back to effective centroid (tip in compression)",
                unit="mm",
            ),
        ] = (
            profile["area"] * gross_centroid_from_back - tip_lost_first_moment
        ) / tip_effective_area

        tip_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_tip",
                glyph="e_{N,tip}",
                description="Shift of active neutral axis relative to gross centroid (tip in compression)",
                unit="mm",
            ),
        ] = tip_effective_centroid - gross_centroid_from_back

        tip_toe_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_toe",
                glyph="I_{lost,toe}",
                description="Second moment of rounded-toe tip strip about gross active axis",
                unit="mm^4",
            ),
        ] = (
            tip_toe_strip["vertical_second_moment_about_back"]
            - 2.0
            * gross_centroid_from_back
            * tip_toe_strip["vertical_first_moment_about_back"]
            + gross_centroid_from_back**2 * tip_toe_strip["strip_area"]
        )

        tip_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_tip",
                glyph="I_{lost,tip}",
                description="Second moment of area of deducted in-plane strip about gross active axis",
                unit="mm^4",
            ),
        ] = (
            thickness * tip_lost_width**3 / 12.0
            + tip_lost_area * (tip_lost_centroid - gross_centroid_from_back) ** 2
            if tip_stress_ratio < 0.0
            else tip_toe_lost_inertia
        )

        tip_effective_inertia: Annotated[
            float,
            symbol(
                id="I_eff_tip",
                glyph="I_{eff,tip}",
                description="Effective second moment of area about active axis (tip in compression)",
                unit="mm^4",
            ),
        ] = (
            gross_second_moment
            - tip_lost_inertia
            - tip_effective_area * tip_neutral_axis_shift**2
        )

        tip_extreme_fibre: Annotated[
            float,
            symbol(
                id="z_max_tip",
                glyph="z_{max,tip}",
                description="Governing gross extreme-fibre distance from effective active axis (tip in compression)",
                unit="mm",
            ),
        ] = max(tip_effective_centroid, web_leg_length - tip_effective_centroid)

        tip_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_tip",
                glyph="W_{eff,tip}",
                description="Effective elastic section modulus about active axis (tip in compression)",
                unit="mm^3",
            ),
        ] = tip_effective_inertia / tip_extreme_fibre

    heel_flange_plate = outstand_reduction(
        slenderness_ratio=flange_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(
        id="heel-flange-reduction",
        title="Heel in compression: flange-leg classification and strip width",
    ):
        heel_flange_class: Annotated[
            int,
            symbol(
                id="C_hf",
                glyph="C_{hf}",
                description="Class of uniformly compressed parallel flange leg (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if flange_outstand_slenderness <= 9.0 * material_factor
            else 2
            if flange_outstand_slenderness <= 10.0 * material_factor
            else 3
            if flange_outstand_slenderness <= 14.0 * material_factor
            else 4
        )

        heel_flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_hf",
                glyph="b_{lost,hf}",
                description="Nominal ineffective width deducted at free flange-leg toe (b̄ = b_f, clipped to c_out,f)",
                unit="mm",
            ),
        ] = (
            min(
                flange_flat_width,
                (1.0 - heel_flange_plate["reduction_factor"]) * flange_leg_length,
            )
            if heel_flange_class == 4
            else 0.0
        )

        heel_flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_hf",
                glyph="b_{eff,hf}",
                description="Effective width of uniformly compressed parallel flange leg (b_f - b_lost,hf)",
                unit="mm",
            ),
        ] = flange_leg_length - heel_flange_lost_width

    heel_flange_strip = evaluate_toe_strip(
        leg_length=flange_leg_length,
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=heel_flange_lost_width,
    )

    with document_section(
        id="heel-stress-ratios",
        title="Heel in compression: intermediate neutral axis and in-plane leg gradient",
    ):
        heel_flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_hf",
                glyph="A_{lost,hf}",
                description="Rounded-toe ineffective area deducted from parallel flange leg",
                unit="mm^2",
            ),
        ] = heel_flange_strip["strip_area"]

        heel_area_after_flange: Annotated[
            float,
            symbol(
                id="A_ef_hf",
                glyph="A_{ef,hf}",
                description="Intermediate section area after flange-leg reduction (Cl. 4.3(4))",
                unit="mm^2",
            ),
        ] = profile["area"] - heel_flange_lost_area

        heel_centroid_after_flange: Annotated[
            float,
            symbol(
                id="z_c_hf",
                glyph="z_{c,hf}",
                description="Intermediate neutral-axis distance from outer heel back after flange-leg reduction",
                unit="mm",
            ),
        ] = (
            profile["area"] * gross_centroid_from_back
            - heel_flange_strip["horizontal_first_moment_about_back"]
        ) / heel_area_after_flange

        heel_web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_hw",
                glyph="b_{c,hw}",
                description="Elastic compressed width of in-plane leg flat outstand near root (Cl. 4.3(4))",
                unit="mm",
            ),
        ] = max(0.0, heel_centroid_after_flange - root_tangent_from_back)

        heel_web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_hw",
                glyph="ψ_{hw}",
                description="Elastic stress ratio sigma_tip / sigma_root of in-plane leg outstand",
                unit="",
            ),
        ] = (
            (heel_centroid_after_flange - web_leg_length)
            / max(heel_web_compression_depth, 1e-6)
            if heel_web_compression_depth > 0.0
            else -1.0
        )

        heel_web_stress_ratio_table: Annotated[
            float,
            symbol(
                id="psi_hw_tab",
                glyph="ψ_{hw,tab}",
                description="In-plane leg stress ratio capped at Table 4.2 lower bound -1.0",
                unit="",
            ),
        ] = max(-1.0, min(1.0, heel_web_stress_ratio))

    heel_web_plate = outstand_reduction(
        slenderness_ratio=web_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=heel_web_stress_ratio_table,
        stress_mode=2,
    )

    with document_section(
        id="heel-effective",
        title="Heel in compression: in-plane leg check and effective properties",
    ):
        heel_web_class3_limit: Annotated[
            float,
            symbol(
                id="lambda_3_hw",
                glyph="λ_{3,hw}",
                description="Class 3 c/t limit for root-compressed in-plane leg",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(heel_web_plate["buckling_factor"])

        heel_web_class: Annotated[
            int,
            symbol(
                id="C_hw",
                glyph="C_{hw}",
                description="Class of in-plane leg in heel-in-compression",
                unit="",
            ),
        ] = (
            4
            if (
                heel_web_compression_depth > 0.0
                and web_outstand_slenderness > heel_web_class3_limit
            )
            else 1
        )

        section_class_heel: Annotated[
            int,
            symbol(
                id="C_heel",
                glyph="C_{heel}",
                description="Cross-section class for active-axis bending with heel in compression",
                unit="",
            ),
        ] = max(heel_flange_class, heel_web_class)

        heel_web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_hw",
                glyph="b_{eff,hw}",
                description="Effective compressed width of in-plane leg flat outstand near root",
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
                description="Ineffective width deducted from in-plane leg compressed zone",
                unit="mm",
            ),
        ] = heel_web_compression_depth - heel_web_effective_width

        heel_web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_hw",
                glyph="A_{lost,hw}",
                description="Ineffective area deducted from in-plane leg root-compressed zone",
                unit="mm^2",
            ),
        ] = heel_web_lost_width * thickness

        heel_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_heel",
                glyph="A_{eff,heel}",
                description="Effective area in active-axis bending (heel in compression)",
                unit="mm^2",
            ),
        ] = profile["area"] - heel_flange_lost_area - heel_web_lost_area

        heel_web_lost_centroid: Annotated[
            float,
            symbol(
                id="z_lost_hw",
                glyph="z_{lost,hw}",
                description="Distance from outer heel back to centroid of deducted in-plane strip",
                unit="mm",
            ),
        ] = heel_centroid_after_flange - heel_web_lost_width / 2.0

        heel_effective_centroid: Annotated[
            float,
            symbol(
                id="z_eff_heel",
                glyph="z_{eff,heel}",
                description="Distance from outer heel back to effective centroid (heel in compression)",
                unit="mm",
            ),
        ] = (
            profile["area"] * gross_centroid_from_back
            - heel_flange_strip["horizontal_first_moment_about_back"]
            - heel_web_lost_area * heel_web_lost_centroid
        ) / heel_effective_area

        heel_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_heel",
                glyph="e_{N,heel}",
                description="Shift of active neutral axis relative to gross centroid (heel in compression)",
                unit="mm",
            ),
        ] = heel_effective_centroid - gross_centroid_from_back

        heel_flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_hf",
                glyph="I_{lost,hf}",
                description="Second moment of rounded-toe flange-leg strip about gross active axis",
                unit="mm^4",
            ),
        ] = (
            heel_flange_strip["horizontal_second_moment_about_back"]
            - 2.0
            * gross_centroid_from_back
            * heel_flange_strip["horizontal_first_moment_about_back"]
            + gross_centroid_from_back**2 * heel_flange_lost_area
        )

        heel_web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_hw",
                glyph="I_{lost,hw}",
                description="Second moment of area of deducted in-plane strip about gross active axis",
                unit="mm^4",
            ),
        ] = (
            thickness * heel_web_lost_width**3 / 12.0
            + heel_web_lost_area
            * (heel_web_lost_centroid - gross_centroid_from_back) ** 2
        )

        heel_effective_inertia: Annotated[
            float,
            symbol(
                id="I_eff_heel",
                glyph="I_{eff,heel}",
                description="Effective second moment of area about active axis (heel in compression)",
                unit="mm^4",
            ),
        ] = (
            gross_second_moment
            - heel_flange_lost_inertia
            - heel_web_lost_inertia
            - heel_effective_area * heel_neutral_axis_shift**2
        )

        heel_extreme_fibre: Annotated[
            float,
            symbol(
                id="z_max_heel",
                glyph="z_{max,heel}",
                description="Governing gross extreme-fibre distance from effective active axis (heel in compression)",
                unit="mm",
            ),
        ] = max(heel_effective_centroid, web_leg_length - heel_effective_centroid)

        heel_effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_heel",
                glyph="W_{eff,heel}",
                description="Effective elastic section modulus about active axis (heel in compression)",
                unit="mm^3",
            ),
        ] = heel_effective_inertia / heel_extreme_fibre

    with document_section(
        id="governing-summary", title="Governing summary (restrained geometric axis)"
    ):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing section class across both bending senses about active axis",
                unit="",
            ),
        ] = max(section_class_tip, section_class_heel)

        effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_act",
                glyph="I_{eff,act}",
                description="Governing minimum effective second moment of area about active axis",
                unit="mm^4",
            ),
        ] = min(tip_effective_inertia, heel_effective_inertia)

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_act",
                glyph="W_{eff,act}",
                description="Governing minimum effective elastic section modulus about active axis",
                unit="mm^3",
            ),
        ] = min(tip_effective_modulus, heel_effective_modulus)

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment about y-y (gross I_y when z-z active)",
                unit="mm^4",
            ),
        ] = effective_second_moment if bending_axis == 1 else profile["second_moment_y"]

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Effective elastic modulus about y-y (gross W_el,y when z-z active)",
                unit="mm^3",
            ),
        ] = effective_modulus if bending_axis == 1 else profile["elastic_modulus_y"]

        effective_second_moment_z: Annotated[
            float,
            symbol(
                id="I_eff_z",
                glyph="I_{eff,z}",
                description="Effective second moment about z-z (gross I_z when y-y active)",
                unit="mm^4",
            ),
        ] = effective_second_moment if bending_axis == 2 else profile["second_moment_z"]

        effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Effective elastic modulus about z-z (gross W_el,z when y-y active)",
                unit="mm^3",
            ),
        ] = effective_modulus if bending_axis == 2 else profile["elastic_modulus_z"]

    return {
        "area": profile["area"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "second_moment_u": profile["second_moment_u"],
        "second_moment_v": profile["second_moment_v"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "elastic_modulus_u": profile["elastic_modulus_u"],
        "elastic_modulus_v": profile["elastic_modulus_v"],
        "yield_strength": material["yield_strength"],
        "tip_plastic_compressed_fraction": tip_plastic_compressed_fraction,
        "tip_stress_ratio": tip_stress_ratio,
        "section_class_tip": section_class_tip,
        "tip_effective_area": tip_effective_area,
        "tip_neutral_axis_shift": tip_neutral_axis_shift,
        "tip_effective_inertia": tip_effective_inertia,
        "tip_effective_modulus": tip_effective_modulus,
        "section_class_heel": section_class_heel,
        "heel_effective_area": heel_effective_area,
        "heel_neutral_axis_shift": heel_neutral_axis_shift,
        "heel_effective_inertia": heel_effective_inertia,
        "heel_effective_modulus": heel_effective_modulus,
        "section_class": section_class,
        "effective_second_moment": effective_second_moment,
        "effective_modulus": effective_modulus,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_modulus_y": effective_modulus_y,
        "effective_second_moment_z": effective_second_moment_z,
        "effective_modulus_z": effective_modulus_z,
    }
