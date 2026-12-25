"""Effective section properties in pure major-axis bending (y-y) for back-to-back unequal angles."""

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
    calculate as reduce_outstand,
)
from _cso_bindings.core.geometry.primitives.angle_toe_strip import (
    calculate as evaluate_toe_strip,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.material.grades import En10025Part, SteelGrade

from .inputs import (
    AngleOrientation,
    AngleSpacing,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-unequal-angles-effective-bending",
    title="EN 1993: Back-to-back unequal angles effective properties (pure bending)",
    metadata={
        "standard": "EN 1993-1-1 / EN 1993-1-5",
        "keyOutputs": [
            "section_class",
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
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 10.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    angle_spacing: AngleSpacing = 10.0,
    angle_orientation: AngleOrientation = 1,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius < short_leg - thickness
    ), "Flat outstand width b_t - t_t - r_root must be positive."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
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
            "Back-to-back unequal leg angles with vertical back-to-back legs h_v, "
            "horizontal outstand legs b_h, gap s_t, EN 1993-1-1 horizontal axis y-y, "
            "and vertical symmetry axis z-z (r_root = r_1, r_toe = r_2)."
        ),
        alt=(
            "Schematic pair of unequal leg angles arranged back-to-back in a T "
            "shape with vertical legs h_v separated by gap s_t and horizontal "
            "outstand legs b_h along the top, showing overall breadth b_total, "
            "thickness t_t, root radius r_root, toe radius r_toe, compound "
            "centroid C, single-angle centroid coordinates C_y and C_z, horizontal "
            "offset d_y, horizontal axis y-y, and vertical symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Pure bending about axis y-y in both senses (vertical stem tips h_{v} or horizontal top flanges b_{h} in compression).\n"
            "- Classifies stems and flanges via Table 5.2 sheet 2 (c_{out,v}, c_{out,h}, α_{sc}) and reduces Class 4 plates via Cl. 4.4(2) (b̄ = h_{v} or b_{h}).\n"
            "- Iterates Class 4 Case 1 (3 passes), applies Cl. 4.3(4) in Case 2 (mode 2 clamps ψ_{sf} at -1.0), and clips strips to r_{toe}.\n"
            "- Composite y-y properties are independent of s_{t} and reduce to back-to-back equal angles when h_{t} = b_{t}; excludes z-z bending, shear, axial force, and LTB."
        ),
    )

    profile = section_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        angle_orientation=angle_orientation,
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
        ] = profile["vertical_leg"] - profile["centroid_from_toe_z"]

        root_tangent_from_flange: Annotated[
            float,
            symbol(
                id="z_r",
                glyph="z_{r}",
                description="Distance from outer top flange face to root-fillet tangent",
                unit="mm",
            ),
        ] = thickness + root_radius

        stem_flat_width: Annotated[
            float,
            symbol(
                id="c_out_v",
                glyph="c_{out,v}",
                description="Flat outstand width of each vertical stem leg (Table 5.2 sheet 2)",
                unit="mm",
            ),
        ] = profile["vertical_leg"] - root_tangent_from_flange

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_out_h",
                glyph="c_{out,h}",
                description="Flat outstand width of each horizontal flange leg (Table 5.2 sheet 2)",
                unit="mm",
            ),
        ] = profile["horizontal_leg"] - root_tangent_from_flange

        stem_outstand_slenderness: Annotated[
            float,
            symbol(
                id="ct_out_v",
                glyph="λ_{ct,v}",
                description="Vertical stem outstand width-to-thickness ratio c_{out,v} / t_t",
                unit="",
            ),
        ] = stem_flat_width / thickness

        flange_outstand_slenderness: Annotated[
            float,
            symbol(
                id="ct_out_h",
                glyph="λ_{ct,h}",
                description="Horizontal flange outstand width-to-thickness ratio c_{out,h} / t_t",
                unit="",
            ),
        ] = flange_flat_width / thickness

        stem_gross_leg_ratio: Annotated[
            float,
            symbol(
                id="lambda_hv",
                glyph="λ_{hv}",
                description="Vertical stem gross leg ratio h_v / t_t (EN 1993-1-5 Cl. 4.4(2))",
                unit="",
            ),
        ] = profile["vertical_leg"] / thickness

        flange_gross_leg_ratio: Annotated[
            float,
            symbol(
                id="lambda_bh",
                glyph="λ_{bh}",
                description="Horizontal flange gross leg ratio b_h / t_t (EN 1993-1-5 Cl. 4.4(2))",
                unit="",
            ),
        ] = profile["horizontal_leg"] / thickness

        gross_flange_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y_fl",
                glyph="W_{el,y,fl}",
                description="Gross elastic section modulus about y-y to outer top flange face",
                unit="mm^3",
            ),
        ] = profile["second_moment_y"] / centroid_from_flange

        stem_toe_spandrel_area: Annotated[
            float,
            symbol(
                id="A_toe_sp",
                glyph="A_{toe,sp}",
                description="Single rounded-toe spandrel area removed at stem leg tip",
                unit="mm^2",
            ),
        ] = toe_radius**2 * (1.0 - math.pi / 4.0)

        stem_sc_plastic_neutral_axis: Annotated[
            float,
            symbol(
                id="z_pna_sc",
                glyph="z_{pna,sc}",
                description="Plastic neutral axis depth from outer top flange face (clamped at z_r when inside flange/fillet)",
                unit="mm",
                comment="Exact in flat stems (z_{pna,sc} > z_r); flat stems are fully compressed when clamped to z_r",
            ),
        ] = max(
            root_tangent_from_flange,
            profile["vertical_leg"]
            - (0.5 * profile["area"] + 2.0 * stem_toe_spandrel_area)
            / (2.0 * thickness),
        )

        stem_sc_plastic_compressed_fraction: Annotated[
            float,
            symbol(
                id="alpha_sc",
                glyph="α_{sc}",
                description="Plastic compressed fraction of vertical stem flat outstand (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = max(
            1e-6,
            min(
                1.0,
                (profile["vertical_leg"] - stem_sc_plastic_neutral_axis)
                / stem_flat_width,
            ),
        )

    with document_section(
        id="stem-comp-stress",
        title="Case 1: Stem tips in compression — gross stress gradient",
    ):
        stem_sc_stress_ratio_gross: Annotated[
            float,
            symbol(
                id="psi_sc_1",
                glyph="ψ_{sc,1}",
                description="Gross elastic stress ratio at stem root relative to compressed free tip",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_flange - centroid_from_flange)
                / profile["centroid_from_toe_z"],
            ),
        )

    stem_tip_plate_1 = reduce_outstand(
        slenderness_ratio=stem_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=stem_sc_stress_ratio_gross,
        stress_mode=1,
    )

    with document_section(
        id="stem-comp-pass-1-width",
        title="Case 1: Stem tips in compression — classification and Pass 1 strip width",
    ):
        stem_sc_class1_limit: Annotated[
            float,
            symbol(
                id="c1_sc",
                glyph="λ_{1,sc}",
                description="Class 1 slenderness limit for stem tips in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 9.0 * material_factor / stem_sc_plastic_compressed_fraction

        stem_sc_class2_limit: Annotated[
            float,
            symbol(
                id="c2_sc",
                glyph="λ_{2,sc}",
                description="Class 2 slenderness limit for stem tips in compression (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 10.0 * material_factor / stem_sc_plastic_compressed_fraction

        stem_sc_class3_limit: Annotated[
            float,
            symbol(
                id="c3_sc",
                glyph="λ_{3,sc}",
                description="Class 3 slenderness limit (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = 21.0 * material_factor * math.sqrt(stem_tip_plate_1["buckling_factor"])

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
            if stem_outstand_slenderness <= stem_sc_class1_limit
            else 2
            if stem_outstand_slenderness <= stem_sc_class2_limit
            else 3
            if stem_outstand_slenderness <= stem_sc_class3_limit
            else 4
        )

        stem_sc_lost_width_1: Annotated[
            float,
            symbol(
                id="b_lost_sc_1",
                glyph="b_{lost,sc,1}",
                description="Pass 1 ineffective width removed from each compressed vertical stem",
                unit="mm",
            ),
        ] = (
            (
                (1.0 - stem_tip_plate_1["reduction_factor"])
                * (profile["vertical_leg"] - centroid_from_flange)
                if stem_sc_stress_ratio_gross < 0.0
                else min(
                    stem_flat_width,
                    (1.0 - stem_tip_plate_1["reduction_factor"])
                    * profile["vertical_leg"],
                )
            )
            if stem_sc_class == 4
            else 0.0
        )

        stem_sc_toe_width_1: Annotated[
            float,
            symbol(
                id="b_toe_sc_1",
                glyph="b_{toe,sc,1}",
                description="Pass 1 nominal stem toe-strip width (nonzero only when ψ_sc,1 >= 0)",
                unit="mm",
            ),
        ] = stem_sc_lost_width_1 if stem_sc_stress_ratio_gross >= 0.0 else 0.0

    stem_toe_strip_1 = evaluate_toe_strip(
        leg_length=profile["vertical_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=stem_sc_toe_width_1,
    )

    with document_section(
        id="stem-comp-pass-1-na",
        title="Case 1: Stem tips in compression — Pass 1 neutral-axis update",
    ):
        stem_sc_lost_area_1: Annotated[
            float,
            symbol(
                id="A_lost_sc_1",
                glyph="A_{lost,sc,1}",
                description="Pass 1 total ineffective area removed from the two compressed stems",
                unit="mm^2",
            ),
        ] = (
            2.0 * stem_sc_lost_width_1 * thickness
            if stem_sc_stress_ratio_gross < 0.0
            else 2.0 * stem_toe_strip_1["strip_area"]
        )

        stem_sc_lost_first_moment_1: Annotated[
            float,
            symbol(
                id="Q_lost_sc_1",
                glyph="Q_{lost,sc,1}",
                description="Pass 1 first moment of removed stem strips about outer top flange face",
                unit="mm^3",
            ),
        ] = (
            stem_sc_lost_area_1 * (centroid_from_flange + stem_sc_lost_width_1 / 2.0)
            if stem_sc_stress_ratio_gross < 0.0
            else 2.0 * stem_toe_strip_1["vertical_first_moment_about_back"]
        )

        stem_sc_effective_centroid_1: Annotated[
            float,
            symbol(
                id="z_ce_sc_1",
                glyph="z_{ce,sc,1}",
                description="Pass 1 effective centroid depth from outer top flange face",
                unit="mm",
            ),
        ] = (
            profile["area"] * centroid_from_flange - stem_sc_lost_first_moment_1
        ) / (profile["area"] - stem_sc_lost_area_1)

        stem_sc_stress_ratio_2: Annotated[
            float,
            symbol(
                id="psi_sc_2",
                glyph="ψ_{sc,2}",
                description="Pass 2 elastic stress ratio at stem root relative to compressed free tip",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_flange - stem_sc_effective_centroid_1)
                / (profile["vertical_leg"] - stem_sc_effective_centroid_1),
            ),
        )

    stem_tip_plate_2 = reduce_outstand(
        slenderness_ratio=stem_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=stem_sc_stress_ratio_2,
        stress_mode=1,
    )

    with document_section(
        id="stem-comp-pass-2-width",
        title="Case 1: Stem tips in compression — Pass 2 strip width",
    ):
        stem_sc_lost_width_2: Annotated[
            float,
            symbol(
                id="b_lost_sc_2",
                glyph="b_{lost,sc,2}",
                description="Pass 2 ineffective width removed from each compressed vertical stem",
                unit="mm",
            ),
        ] = (
            (
                (1.0 - stem_tip_plate_2["reduction_factor"])
                * (profile["vertical_leg"] - stem_sc_effective_centroid_1)
                if stem_sc_stress_ratio_2 < 0.0
                else min(
                    stem_flat_width,
                    (1.0 - stem_tip_plate_2["reduction_factor"])
                    * profile["vertical_leg"],
                )
            )
            if stem_sc_class == 4
            else 0.0
        )

        stem_sc_toe_width_2: Annotated[
            float,
            symbol(
                id="b_toe_sc_2",
                glyph="b_{toe,sc,2}",
                description="Pass 2 nominal stem toe-strip width (nonzero only when ψ_sc,2 >= 0)",
                unit="mm",
            ),
        ] = stem_sc_lost_width_2 if stem_sc_stress_ratio_2 >= 0.0 else 0.0

    stem_toe_strip_2 = evaluate_toe_strip(
        leg_length=profile["vertical_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=stem_sc_toe_width_2,
    )

    with document_section(
        id="stem-comp-pass-2-na",
        title="Case 1: Stem tips in compression — Pass 2 neutral-axis update",
    ):
        stem_sc_lost_area_2: Annotated[
            float,
            symbol(
                id="A_lost_sc_2",
                glyph="A_{lost,sc,2}",
                description="Pass 2 total ineffective area removed from the two compressed stems",
                unit="mm^2",
            ),
        ] = (
            2.0 * stem_sc_lost_width_2 * thickness
            if stem_sc_stress_ratio_2 < 0.0
            else 2.0 * stem_toe_strip_2["strip_area"]
        )

        stem_sc_lost_first_moment_2: Annotated[
            float,
            symbol(
                id="Q_lost_sc_2",
                glyph="Q_{lost,sc,2}",
                description="Pass 2 first moment of removed stem strips about outer top flange face",
                unit="mm^3",
            ),
        ] = (
            stem_sc_lost_area_2
            * (stem_sc_effective_centroid_1 + stem_sc_lost_width_2 / 2.0)
            if stem_sc_stress_ratio_2 < 0.0
            else 2.0 * stem_toe_strip_2["vertical_first_moment_about_back"]
        )

        stem_sc_effective_centroid_2: Annotated[
            float,
            symbol(
                id="z_ce_sc_2",
                glyph="z_{ce,sc,2}",
                description="Pass 2 effective centroid depth from outer top flange face",
                unit="mm",
            ),
        ] = (
            profile["area"] * centroid_from_flange - stem_sc_lost_first_moment_2
        ) / (profile["area"] - stem_sc_lost_area_2)

        stem_sc_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_sc",
                glyph="ψ_{sc}",
                description="Converged Pass 3 elastic stress ratio at stem root relative to free tip",
                unit="",
            ),
        ] = max(
            -3.0,
            min(
                1.0,
                (root_tangent_from_flange - stem_sc_effective_centroid_2)
                / (profile["vertical_leg"] - stem_sc_effective_centroid_2),
            ),
        )

    stem_tip_plate = reduce_outstand(
        slenderness_ratio=stem_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=stem_sc_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="stem-comp-pass-3-width",
        title="Case 1: Stem tips in compression — converged ineffective width",
    ):
        stem_sc_compressed_width: Annotated[
            float,
            symbol(
                id="b_c_sc",
                glyph="b_{c,sc}",
                description="Converged compressed flat width of each vertical stem outstand",
                unit="mm",
            ),
        ] = (
            profile["vertical_leg"] - stem_sc_effective_centroid_2
            if stem_sc_stress_ratio < 0.0
            else stem_flat_width
        )

        stem_sc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_sc",
                glyph="b_{lost,sc}",
                description="Ineffective width removed from each compressed vertical stem",
                unit="mm",
                comment="Next to Pass 2 NA for ψ_sc < 0; at free tip (b̄ = h_v, clipped to c_out,v) for ψ_sc >= 0",
            ),
        ] = (
            (
                (1.0 - stem_tip_plate["reduction_factor"]) * stem_sc_compressed_width
                if stem_sc_stress_ratio < 0.0
                else min(
                    stem_flat_width,
                    (1.0 - stem_tip_plate["reduction_factor"]) * profile["vertical_leg"],
                )
            )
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

        stem_sc_toe_width: Annotated[
            float,
            symbol(
                id="b_toe_sc",
                glyph="b_{toe,sc}",
                description="Converged stem toe-strip width (nonzero only when ψ_sc >= 0)",
                unit="mm",
            ),
        ] = stem_sc_lost_width if stem_sc_stress_ratio >= 0.0 else 0.0

    stem_toe_strip = evaluate_toe_strip(
        leg_length=profile["vertical_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=stem_sc_toe_width,
    )

    with document_section(
        id="stem-comp-effective",
        title="Case 1: Stem tips in compression — converged effective properties",
    ):
        stem_sc_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_sc",
                glyph="A_{lost,sc}",
                description="Total ineffective area removed from the two compressed stems (Case 1)",
                unit="mm^2",
            ),
        ] = (
            2.0 * stem_sc_lost_width * thickness
            if stem_sc_stress_ratio < 0.0
            else 2.0 * stem_toe_strip["strip_area"]
        )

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
                description="Centroid of interior removed stem strips from outer top flange face (ψ_sc < 0)",
                unit="mm",
            ),
        ] = stem_sc_effective_centroid_2 + stem_sc_lost_width / 2.0

        stem_sc_lost_first_moment: Annotated[
            float,
            symbol(
                id="Q_lost_sc",
                glyph="Q_{lost,sc}",
                description="First moment of removed stem strips about outer top flange face",
                unit="mm^3",
            ),
        ] = (
            stem_sc_lost_area * stem_sc_lost_centroid
            if stem_sc_stress_ratio < 0.0
            else 2.0 * stem_toe_strip["vertical_first_moment_about_back"]
        )

        stem_sc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_sc",
                glyph="z_{ce,sc}",
                description="Distance from outer top flange face to effective centroid y-y",
                unit="mm",
            ),
        ] = (
            profile["area"] * centroid_from_flange - stem_sc_lost_first_moment
        ) / stem_sc_effective_area

        stem_sc_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_sc",
                glyph="e_{N,sc}",
                description="Centroidal axis shift upward toward top tension flanges",
                unit="mm",
            ),
        ] = centroid_from_flange - stem_sc_effective_centroid

        stem_sc_tip_distance: Annotated[
            float,
            symbol(
                id="z_tip_sc",
                glyph="z_{tip,sc}",
                description="Distance from effective centroid y-y to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["vertical_leg"] - stem_sc_effective_centroid

        stem_sc_toe_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_toe_sc",
                glyph="I_{lost,toe,sc}",
                description="Second moment of rounded-toe stem strips about gross axis y-y",
                unit="mm^4",
            ),
        ] = 2.0 * (
            stem_toe_strip["vertical_second_moment_about_back"]
            - 2.0 * centroid_from_flange * stem_toe_strip["vertical_first_moment_about_back"]
            + centroid_from_flange**2 * stem_toe_strip["strip_area"]
        )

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
            if stem_sc_stress_ratio < 0.0
            else stem_sc_toe_lost_inertia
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
        slenderness_ratio=flange_gross_leg_ratio,
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(
        id="flange-comp-width",
        title="Case 2: Flanges in compression — flange classification and strip width",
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
            if flange_outstand_slenderness <= 9.0 * material_factor
            else 2
            if flange_outstand_slenderness <= 10.0 * material_factor
            else 3
            if flange_outstand_slenderness <= 14.0 * material_factor
            else 4
        )

        flange_fc_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_fl",
                glyph="b_{lost,fl}",
                description="Nominal ineffective width removed at each free outer flange toe (b̄ = b_h, clipped to c_out,h)",
                unit="mm",
            ),
        ] = (
            min(
                flange_flat_width,
                (1.0 - flange_plate["reduction_factor"]) * profile["horizontal_leg"],
            )
            if flange_fc_class == 4
            else 0.0
        )

    flange_toe_strip = evaluate_toe_strip(
        leg_length=profile["horizontal_leg"],
        thickness=thickness,
        toe_radius=toe_radius,
        strip_width=flange_fc_lost_width,
    )

    with document_section(
        id="flange-comp-flange",
        title="Case 2: Flanges in compression — intermediate neutral axis and stem stress ratio",
    ):
        flange_fc_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_fl",
                glyph="A_{lost,fl}",
                description="Total rounded-toe ineffective area removed from the two flange outstands",
                unit="mm^2",
            ),
        ] = 2.0 * flange_toe_strip["strip_area"]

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
            profile["area"] * centroid_from_flange
            - 2.0 * flange_toe_strip["horizontal_first_moment_about_back"]
        ) / flange_fc_area_after_flange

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
                (flange_fc_centroid_after_flange - profile["vertical_leg"])
                / max(stem_fc_compressed_width, 1e-6),
            )
            if stem_fc_compressed_width > 0.0
            else -1.0
        )

    stem_root_plate = reduce_outstand(
        slenderness_ratio=stem_gross_leg_ratio,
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
                and stem_outstand_slenderness > stem_fc_class3_limit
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

        flange_fc_effective_centroid: Annotated[
            float,
            symbol(
                id="z_ce_fc",
                glyph="z_{ce,fc}",
                description="Distance from outer top flange face to effective centroid y-y",
                unit="mm",
            ),
        ] = (
            profile["area"] * centroid_from_flange
            - 2.0 * flange_toe_strip["horizontal_first_moment_about_back"]
            - stem_fc_lost_area * stem_fc_lost_centroid
        ) / flange_fc_effective_area

        flange_fc_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_fc",
                glyph="e_{N,fc}",
                description="Centroidal axis shift downward toward bottom tension stem tips",
                unit="mm",
            ),
        ] = flange_fc_effective_centroid - centroid_from_flange

        flange_fc_tip_distance: Annotated[
            float,
            symbol(
                id="z_tip_fc",
                glyph="z_{tip,fc}",
                description="Distance from effective centroid y-y to gross bottom stem tips",
                unit="mm",
            ),
        ] = profile["vertical_leg"] - flange_fc_effective_centroid

        flange_fc_lost_flange_inertia: Annotated[
            float,
            symbol(
                id="I_lost_fl",
                glyph="I_{lost,fl}",
                description="Second moment of rounded-toe removed flange strips about gross axis y-y",
                unit="mm^4",
            ),
        ] = 2.0 * (
            flange_toe_strip["horizontal_second_moment_about_back"]
            - 2.0
            * centroid_from_flange
            * flange_toe_strip["horizontal_first_moment_about_back"]
            + centroid_from_flange**2 * flange_toe_strip["strip_area"]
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
        "vertical_leg": profile["vertical_leg"],
        "horizontal_leg": profile["horizontal_leg"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "gross_flange_modulus_y": gross_flange_modulus_y,
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "yield_strength": material["yield_strength"],
        "stem_sc_plastic_compressed_fraction": stem_sc_plastic_compressed_fraction,
        "stem_sc_stress_ratio": stem_sc_stress_ratio,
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
