"""Effective section properties for a hot-rolled PFC in pure major-axis bending."""

import math
from typing import Annotated, Literal

from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.pfc.calculate import (
    calculate as pfc_section_properties,
)
from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)


@calculation(
    id="blue-book-pfc-effective-bending",
    title="Blue Book: Parallel flange channel effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/49-pure-bending-effective-section-properties-hot-formed-parallel-flange-channels-wsw8c8b5ccb.json",
        "ogSourceId": "wsw8c8b5ccb",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
        "keyOutputs": [
            "cross_section_area",
            "flange_yield_strength",
            "web_yield_strength",
            "section_class",
            "effective_area",
            "neutral_axis_shift",
            "effective_second_moment_major",
            "effective_section_modulus",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure major-axis bending",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 430.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 100.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 19.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.0,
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
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel with centroid C at C_y from the web back "
            "and shear centre S. EN 1993-1-1 axes are major y-y and minor z-z."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "Covers hot-rolled PFC class and effective y-y properties "
            "per BS EN 1993-1-1, BS EN 1993-1-5 Cl. 4.3, and SCI P363.\n\n"
            "- Assumes load acts at shear centre S and ignores principal-axis "
            "rotation.\n"
            "- Uses separate EN 10025 values f_y,w and f_y,fl.\n"
            "- Reduces the compression flange, then the web in one pass. Classes "
            "1 to 3 return gross values.\n"
            "- Excludes z-z bending, torsion, warping, shear, and lateral-torsional "
            "buckling."
        ),
    )

    profile = pfc_section_properties(
        section_depth=section_depth,
        section_width=section_width,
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

    with document_section(id="classification", title="Cross-section classification"):
        web_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_w",
                glyph='f_{"y,w"}',
                description="Nominal yield strength of web",
                unit="N/mm^2",
            ),
        ] = web_material["yield_strength"]

        flange_yield_strength: Annotated[
            float,
            symbol(
                id="f_y_fl",
                glyph='f_{"y,fl"}',
                description="Nominal yield strength of flange",
                unit="N/mm^2",
            ),
        ] = flange_material["yield_strength"]

        web_flat_depth: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat web depth between root fillets",
                unit="mm",
            ),
        ] = profile["depth_between_fillets"]

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat outstand width of the compression flange",
                unit="mm",
            ),
        ] = section_width - web_thickness - root_radius

        web_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_w",
                glyph='epsilon_{"web"}',
                description="Material factor epsilon for web (EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = math.sqrt(235.0 / web_yield_strength)

        flange_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_f",
                glyph='epsilon_{"flange"}',
                description="Material factor epsilon for flange (EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = math.sqrt(235.0 / flange_yield_strength)

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_4",
                glyph='I_{"c4"}',
                description="Class 4 (slender) indicator flag (1 if true, 0 otherwise)",
                unit="",
            ),
        ] = (
            1
            if profile["web_slenderness"] > 124.0 * web_epsilon
            or profile["flange_slenderness"] > 14.0 * flange_epsilon
            else 0
        )

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_3",
                glyph='I_{"c3"}',
                description="Class 3 (semi-compact) indicator flag (1 if true, 0 otherwise)",
                unit="",
            ),
        ] = (
            1
            if is_class_four == 0
            and (
                profile["web_slenderness"] > 83.0 * web_epsilon
                or profile["flange_slenderness"] > 10.0 * flange_epsilon
            )
            else 0
        )

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_2",
                glyph='I_{"c2"}',
                description="Class 2 (compact) indicator flag (1 if true, 0 otherwise)",
                unit="",
            ),
        ] = (
            1
            if is_class_four == 0
            and is_class_three == 0
            and (
                profile["web_slenderness"] > 72.0 * web_epsilon
                or profile["flange_slenderness"] > 9.0 * flange_epsilon
            )
            else 0
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_1",
                glyph='I_{"c1"}',
                description="Class 1 (plastic) indicator flag (1 if true, 0 otherwise)",
                unit="",
            ),
        ] = (
            1
            if is_class_four == 0 and is_class_three == 0 and is_class_two == 0
            else 0
        )

        section_class: Annotated[
            int,
            symbol(
                id="section_class",
                glyph='C_{"cls"}',
                description="Governing cross-section class in major-axis bending (1 to 4)",
                unit="",
            ),
        ] = (
            4
            if is_class_four == 1
            else 3
            if is_class_three == 1
            else 2
            if is_class_two == 1
            else 1
        )

    flange_stress_ratio: Annotated[
        float,
        symbol(
            id="psi_f",
            glyph='psi_{"t,flange"}',
            description="Stress ratio across compression flange outstand (uniform compression)",
            unit="",
        ),
    ] = 1.0

    flange_plate = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness"],
        yield_strength=flange_yield_strength,
        stress_ratio=flange_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="flange-effective",
        title="Compression flange effective width and intermediate shift",
    ):
        flange_buckling_factor: Annotated[
            float,
            symbol(
                id="k_sigma_f",
                glyph='k_{sigma,"flange"}',
                description="Compression flange plate buckling factor (EN 1993-1-5 Table 4.2)",
                unit="",
            ),
        ] = flange_plate["buckling_factor"]

        flange_plate_slenderness: Annotated[
            float,
            symbol(
                id="lambda_p_f",
                glyph='bar(lambda)_{"p,flange"}',
                description="Non-dimensional plate slenderness of compression flange",
                unit="",
            ),
        ] = flange_plate["plate_slenderness"]

        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_f",
                glyph='rho_{"flange"}',
                description="Plate-buckling reduction factor for compression flange (EN 1993-1-5 Cl. 4.4)",
                unit="",
            ),
        ] = flange_plate["reduction_factor"]

        flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph='b_{"eff,f"}',
                description="Effective width of the single compression flange outstand",
                unit="mm",
            ),
        ] = (
            flange_reduction_factor * flange_outstand_width
            if is_class_four == 1
            else flange_outstand_width
        )

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph='b_{"lost,f"}',
                description="Ineffective width removed from compression flange outstand",
                unit="mm",
            ),
        ] = flange_outstand_width - flange_effective_width

        flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph='A_{"lost,f"}',
                description="Ineffective area of compression flange (single outstand)",
                unit="mm^2",
            ),
        ] = flange_lost_width * flange_thickness

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Lever arm from gross major axis to compression flange centroid",
                unit="mm",
            ),
        ] = profile["distance_from_major_axis_to_flange_centroid"]

        area_after_flange_loss: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph='A_{"eff,f"}',
                description="Section area with effective compression flange and gross web",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_lost_area

        intermediate_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph='e_{"N,f"}',
                description="Intermediate neutral axis shift toward tension flange (EN 1993-1-5 Cl. 4.3(4))",
                unit="mm",
            ),
        ] = flange_lost_area * flange_lever_arm / area_after_flange_loss

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph='psi_{"t,web"}',
                description="Web edge stress ratio sigma_2 / sigma_1 after flange reduction (EN 1993-1-5 Cl. 4.3(4))",
                unit="",
            ),
        ] = (intermediate_neutral_axis_shift - web_flat_depth / 2.0) / (
            web_flat_depth / 2.0 + intermediate_neutral_axis_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness"],
        yield_strength=web_yield_strength,
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-effective", title="Web effective width"):
        web_buckling_factor: Annotated[
            float,
            symbol(
                id="k_sigma_w",
                glyph='k_{sigma,"web"}',
                description="Web plate buckling factor (EN 1993-1-5 Table 4.1)",
                unit="",
            ),
        ] = web_plate["buckling_factor"]

        web_plate_slenderness: Annotated[
            float,
            symbol(
                id="lambda_p_w",
                glyph='bar(lambda)_{"p,web"}',
                description="Non-dimensional plate slenderness of web",
                unit="",
            ),
        ] = web_plate["plate_slenderness"]

        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph='rho_{"web"}',
                description="Plate-buckling reduction factor for web (EN 1993-1-5 Cl. 4.4)",
                unit="",
            ),
        ] = web_plate["reduction_factor"]

        web_compressed_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph='b_{"c,w"}',
                description="Compressed flat web depth (EN 1993-1-5 Table 4.1)",
                unit="mm",
            ),
        ] = (
            web_flat_depth / (1.0 - web_stress_ratio)
            if web_stress_ratio < 0.0
            else web_flat_depth
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph='b_{"eff,w"}',
                description="Effective width of compressed web zone",
                unit="mm",
            ),
        ] = (
            web_reduction_factor * web_compressed_depth
            if is_class_four == 1
            else web_compressed_depth
        )

        web_effective_width_top: Annotated[
            float,
            symbol(
                id="b_e1",
                glyph='b_{"e1"}',
                description="Effective web strip adjacent to compression flange root (EN 1993-1-5 Table 4.1)",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_effective_width_lower: Annotated[
            float,
            symbol(
                id="b_e2",
                glyph='b_{"e2"}',
                description="Effective web strip adjacent to neutral axis or lower-compression edge (EN 1993-1-5 Table 4.1)",
                unit="mm",
            ),
        ] = web_effective_width - web_effective_width_top

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph='b_{"lost,w"}',
                description="Ineffective strip height removed from compressed web",
                unit="mm",
            ),
        ] = web_compressed_depth - web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph='A_{"lost,w"}',
                description="Ineffective area of compressed web",
                unit="mm^2",
            ),
        ] = web_lost_width * web_thickness

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Lever arm to lost web strip centroid",
                unit="mm",
                comment="Unused when b_lost,w = 0",
            ),
        ] = web_flat_depth / 2.0 - web_effective_width_top - web_lost_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective major-axis section properties",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective area in major-axis bending",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_lost_area - web_lost_area

        effective_area_ratio: Annotated[
            float,
            symbol(
                id="Delta_A_reduction",
                glyph='Delta_{"A,reduction"}',
                description="Effective-to-gross area ratio",
                unit="",
                comment="1.0 when Class 1–3",
            ),
        ] = effective_area / profile["cross_section_area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Neutral axis shift toward tension flange",
                unit="mm",
            ),
        ] = (
            flange_lost_area * flange_lever_arm + web_lost_area * web_lever_arm
        ) / effective_area

        flange_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph='I_{"lost,f"}',
                description="Lost flange strip inertia about gross y-y",
                unit="mm^4",
                comment="Includes self-inertia",
            ),
        ] = (
            flange_lost_width * flange_thickness**3 / 12.0
            + flange_lost_area * flange_lever_arm**2
        )

        web_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph='I_{"lost,w"}',
                description="Lost web strip inertia about gross y-y",
                unit="mm^4",
                comment="Includes self-inertia",
            ),
        ] = (
            web_thickness * web_lost_width**3 / 12.0
            + web_lost_area * web_lever_arm**2
        )

        effective_second_moment_major: Annotated[
            float,
            symbol(
                id="I_eff",
                glyph='I_{"eff"}',
                description="Effective second moment about y-y",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_about_major_axis"]
            - flange_lost_second_moment
            - web_lost_second_moment
            - effective_area * neutral_axis_shift**2
        )

        effective_modulus_compression: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph='W_{"eff,c"}',
                description="Effective major-axis elastic section modulus to extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_major / (section_depth / 2.0 + neutral_axis_shift)

        effective_modulus_tension: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph='W_{"eff,t"}',
                description="Effective major-axis elastic section modulus to extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_major / (section_depth / 2.0 - neutral_axis_shift)

        effective_section_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph='W_{"eff"}',
                description="Governing effective major-axis elastic section modulus",
                unit="mm^3",
                comment="Equals S_yy for Class 1–3; use Z_yy for Class 1–2 M_c,Rd",
            ),
        ] = min(effective_modulus_compression, effective_modulus_tension)

    return {
        "cross_section_area": profile["cross_section_area"],
        "second_moment_of_area_about_major_axis": profile[
            "second_moment_of_area_about_major_axis"
        ],
        "elastic_section_modulus_about_the_major_axis": profile[
            "elastic_section_modulus_about_the_major_axis"
        ],
        "plastic_section_modulus_about_major_axis": profile[
            "plastic_section_modulus_about_major_axis"
        ],
        "web_yield_strength": web_yield_strength,
        "flange_yield_strength": flange_yield_strength,
        "web_epsilon": web_epsilon,
        "flange_epsilon": flange_epsilon,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "flange_reduction_factor": flange_reduction_factor,
        "flange_effective_width": flange_effective_width,
        "flange_lost_width": flange_lost_width,
        "flange_lost_area": flange_lost_area,
        "intermediate_neutral_axis_shift": intermediate_neutral_axis_shift,
        "web_stress_ratio": web_stress_ratio,
        "web_reduction_factor": web_reduction_factor,
        "web_compressed_depth": web_compressed_depth,
        "web_effective_width": web_effective_width,
        "web_effective_width_top": web_effective_width_top,
        "web_effective_width_lower": web_effective_width_lower,
        "web_lost_width": web_lost_width,
        "web_lost_area": web_lost_area,
        "effective_area": effective_area,
        "effective_area_ratio": effective_area_ratio,
        "neutral_axis_shift": neutral_axis_shift,
        "effective_second_moment_major": effective_second_moment_major,
        "effective_modulus_compression": effective_modulus_compression,
        "effective_modulus_tension": effective_modulus_tension,
        "effective_section_modulus": effective_section_modulus,
    }
