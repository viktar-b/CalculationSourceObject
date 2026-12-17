"""Effective section properties for a hot-formed PFC in pure major-axis bending."""

import math
from typing import Annotated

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
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-pfc-effective-bending",
    title="Blue Book: Parallel flange channel effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/49-pure-bending-effective-section-properties-hot-formed-parallel-flange-channels-wsw8c8b5ccb.json",
        "ogSourceId": "wsw8c8b5ccb",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Effective cross-section properties for a hot-formed parallel flange "
            "channel (PFC) under pure major-axis bending (y-y) per BS EN 1993-1-1 "
            "Cl. 5.5.2 and Table 5.2, BS EN 1993-1-5 Cl. 4.3(4), Cl. 4.4(2) and "
            "Tables 4.1-4.2, and SCI P363 (Blue Book). Defaults match the "
            "430x100x64 PFC in S275 (EN 10025-2) from fixture #49 (wsw8c8b5ccb). "
            "Major-axis bending is evaluated about the shifted horizontal y-y axis "
            "assuming loading passes through the shear centre (no torsion or "
            "warping), neglecting any minor principal-axis inclination from "
            "asymmetric flange loss; minor-axis Class 4 flange loss, shear, "
            "lateral-torsional buckling, and combined loading are outside scope. "
            "A PFC has one compression flange outstand (c_f = b_t - t_w - r_t, "
            "psi = 1.0) and one internal web (c_w = d_t = h_t - 2*t_f - 2*r_t). "
            "Classification uses element-specific material factors from f_y,w and "
            "f_y,fl (web: 72/83/124 * eps; outstand flange: 9/10/14 * eps). For "
            "Class 4 sections, the non-iterative EN 1993-1-5 Cl. 4.3(4) sequence "
            "reduces the compression flange outstand first, finds the intermediate "
            "neutral axis shift e_N,f toward the tension flange, computes the web "
            "stress ratio psi_t,web = (e_N,f - c_w/2) / (c_w/2 + e_N,f), and then "
            "reduces the web (using b_c,w = c_w / (1 - psi_t,web) when "
            "psi_t,web < 0 and b_c,w = c_w when psi_t,web >= 0). "
            "Intentional differences vs fixture #49: "
            "(1) Root section title fixed from copy-pasted 'Effective Section "
            "Properties - Compression' to pure major-axis bending. "
            "(2) Composes pfc.calculate, whose C_y includes both root fillets A_II "
            "(shifting C_y from 26.35 to 26.20 mm on defaults, plus I_zz_1, I_zz_2, "
            "I_zz, K_zz, S_zz, I_w, X, g, and U; major-axis A_t, I_yy, S_yy, and "
            "Z_yy are unaffected). "
            "(3) Composes yield_strength.calculate with explicit EN 10025 part "
            "selection and thickness-stepped f_y (fixture #49 hardcoded S420 at "
            "420 N/mm^2, returned -1 for unsupported grades, and omitted N/mm^2 on "
            "f_y,fl). "
            "(4) Replaces fixed input psi_t,web = -1, k_sigma,web = 23.9, "
            "k_sigma,flange = 0.43, and b_c = d_t/2 with shared EN 1993-1-5 "
            "Table 4.1/4.2 helpers and the Cl. 4.3(4) flange-first shift e_N,f "
            "(fixture #49 already used a single flange outstand, mutually exclusive "
            "isClassTwo, and -A_eff * e_N^2 in I_eff). "
            "(5) Replaces approximate d_w = h_t/4 (107.5 mm on defaults) with the "
            "exact Table 4.1 strip centroid d_w = c_w/2 - b_e1 - b_lost,w/2 "
            "(108.6 mm on defaults). "
            "(6) Adds missing local self-inertias b_lost,f * t_f^3 / 12 and "
            "t_w * b_lost,w^3 / 12 to I_lost,f and I_lost,w. "
            "(7) Gates effective-width reductions, e_N,f, and e_N to zero loss "
            "when I_c4 = 0 (Class 1-3), covering the narrow EN 1993-1-1 Table 5.2 vs "
            "EN 1993-1-5 Cl. 4.4(2) rounding band (13.93 < c_f/(t_f*eps_f) <= 14 "
            "and 121.37 < c_w/(t_w*eps_w) <= 124) where fixture #49 left e_N and "
            "W_eff,c/t ungated. "
            "(8) Encodes isClassOne..Four as strictly mutually exclusive 0/1 "
            "integers plus section_class (1..4), omits redundant rho <= 1 boolean "
            "checks, replaces '-' dimensionless units with '', and populates all "
            "blank descriptions."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic parallel flange channel (PFC) showing h_t, b_t, d_t, t_f, "
            "t_w, r_t, centroid C at distance C_y from the back of the web, shear "
            "centre S, and EN 1993-1-1 axes y-y (major bending axis) and z-z "
            "(minor axis). Pure major-axis bending puts one flange outstand in "
            "uniform compression and the opposite flange in tension."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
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
                glyph='lambda_{"p,flange"}',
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
                glyph='lambda_{"p,web"}',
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
                description="Effective web strip adjacent to neutral axis or lower edge (EN 1993-1-5 Table 4.1)",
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
                description="Lever arm from gross major axis to ineffective web strip centroid",
                unit="mm",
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
                description="Effective cross-sectional area in pure major-axis bending",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_lost_area - web_lost_area

        effective_area_ratio: Annotated[
            float,
            symbol(
                id="Delta_A_reduction",
                glyph='Delta_{"A,reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Neutral axis shift toward tension flange from gross major axis",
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
                description="Second moment of area of ineffective flange strip about gross major axis (including self-inertia)",
                unit="mm^4",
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
                description="Second moment of area of ineffective web strip about gross major axis (including self-inertia)",
                unit="mm^4",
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
                description="Effective second moment of area about major axis y-y",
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
