"""Composed Blue Book calculation: hot-formed I-section effective bending properties."""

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
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.hot_formed_i_section.calculate import (
    calculate as section_properties,
)


@calculation(
    id="blue-book-hot-formed-i-effective-bending",
    title="Blue Book: Hot-formed I-section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/45-pure-bending-effective-section-properties-hot-formed-I-sections-wsw2e0f7600.json",
        "ogSourceId": "wsw2e0f7600",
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
    ] = 1015.9,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 303.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 24.4,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 43.9,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 30.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="ρ_{t}", description="Density", unit="kg/m^3")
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
    assert section_depth > 0.0, "Section depth must be positive"
    assert section_width > 0.0, "Section width must be positive"
    assert web_thickness > 0.0, "Web thickness must be positive"
    assert flange_thickness > 0.0, "Flange thickness must be positive"
    assert root_radius >= 0.0, "Root radius must be non-negative"
    assert (
        section_depth - 2.0 * flange_thickness - 2.0 * root_radius > 0.0
    ), "Clear web depth between fillets must be positive"
    assert (
        section_width - web_thickness - 2.0 * root_radius > 0.0
    ), "Clear flange outstand width must be positive"
    assert young_modulus > 0.0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= ν_t < 0.5"
    assert density > 0.0, "Density must be positive"

    text(
        id="scope",
        content=(
            "Cross-section classification and effective major-axis (y-y) elastic "
            "section properties for a doubly symmetric hot-rolled I-section in "
            "pure bending per BS EN 1993-1-1 Cl. 5.5.2 and Table 5.2, BS EN "
            "1993-1-5 Cl. 4.3–4.4 and Tables 4.1–4.2, and SCI P363. Call "
            "qualifiers wm, fm, fr, and wr identify web yield strength, flange "
            "yield strength, compression-flange outstand reduction, and web "
            "internal-element reduction. In the composed gross section, S_yy and "
            "Z_yy denote elastic (W_el,y) and plastic (W_pl,y) section moduli.\n\n"
            "Nominal yield strengths are evaluated separately per element using "
            "EN 10025-2/-3/-4 thickness steps: f_y,w at t_w and f_y,fl at t_f "
            "(conservative for web slenderness ε_w when t_w < t_f compared with "
            "SCI P363's single governing f_y taken at t_f). Downstream bending "
            "resistance checks M_c,Rd should adopt the governing section yield "
            "strength (typically f_y,fl for t_f >= t_w).\n\n"
            "Follows the non-iterative EN 1993-1-5 Cl. 4.3(4) sequence: the single "
            "compression flange (two flat outstands c_f at ψ_f = 1.0) is reduced "
            "first to obtain the intermediate neutral-axis shift e_N,f toward the "
            "tension flange, updating the web edge stress ratio ψ_w = (e_N,f - "
            "c_w/2) / (c_w/2 + e_N,f) and compressed depth b_c,w = min(c_w, "
            "c_w/2 + e_N,f). Lever arms d_f and d_w are measured from the gross "
            "centroid toward the compression flange; e_N,f and e_N are positive "
            "toward the tension flange. Classification uses mutually exclusive "
            "0/1 integers alongside C_cls (1–4). For Classes 1–3, effective widths "
            "are gated to c_f and b_c,w and lost areas to zero, returning exact "
            "gross A_t, I_yy, and S_yy (default 1016 × 305 × 393 UKB in S355 is "
            "Class 1, so all loss terms are zero and d_w is unused). Effective "
            "section properties only; verify bending resistance, shear, buckling, "
            "and combined actions separately."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic hot-formed I-section showing h_t, b_t, d_t (= c_w), t_f, "
            "t_w, r_t, and EN 1993-1-1 axes y-y (major bending axis) and z-z."
        ),
        alt=(
            "Schematic hot-formed I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )

    profile = section_properties(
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

    with document_section(
        id="element-geometry", title="Element yield strengths and flat widths"
    ):
        web_yield_strength: Annotated[
            float,
            symbol(
                id="f_yw",
                glyph="f_{y,w}",
                description="Nominal yield strength of the web",
                unit="N/mm^2",
            ),
        ] = web_material["yield_strength"]

        flange_yield_strength: Annotated[
            float,
            symbol(
                id="f_yfl",
                glyph="f_{y,fl}",
                description="Nominal yield strength of the flange",
                unit="N/mm^2",
            ),
        ] = flange_material["yield_strength"]

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat compression flange outstand width beyond root fillet",
                unit="mm",
            ),
        ] = (section_width - web_thickness - 2.0 * root_radius) / 2.0

        web_clear_depth: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat web clear height between root fillets",
                unit="mm",
            ),
        ] = profile["depth_between_fillets"]

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="ψ_{f}",
                description="Compression flange edge stress ratio in pure major-axis bending",
                unit="",
            ),
        ] = 1.0

    flange_reduction = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness"],
        yield_strength=flange_yield_strength,
        stress_ratio=flange_stress_ratio,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        web_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_w",
                glyph="ε_{w}",
                description="Steel grade factor for the web",
                unit="",
            ),
        ] = math.sqrt(235.0 / web_yield_strength)

        flange_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_f",
                glyph="ε_{fl}",
                description="Steel grade factor for the flange",
                unit="",
            ),
        ] = flange_reduction["epsilon"]

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Indicator (1 if Class 4, else 0) per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_slenderness"] > 124.0 * web_epsilon
                or profile["flange_slenderness"] > 14.0 * flange_epsilon
            )
            else 0
        )

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Indicator (1 if Class 3, else 0) per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = (
            0
            if is_class_four == 1
            else 1
            if (
                profile["web_slenderness"] > 83.0 * web_epsilon
                or profile["flange_slenderness"] > 10.0 * flange_epsilon
            )
            else 0
        )

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Indicator (1 if Class 2, else 0) per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = (
            0
            if (is_class_four == 1 or is_class_three == 1)
            else 1
            if (
                profile["web_slenderness"] > 72.0 * web_epsilon
                or profile["flange_slenderness"] > 9.0 * flange_epsilon
            )
            else 0
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Indicator (1 if Class 1, else 0) per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_slenderness"] <= 72.0 * web_epsilon
                and profile["flange_slenderness"] <= 9.0 * flange_epsilon
            )
            else 0
        )

        section_class: Annotated[
            int,
            symbol(
                id="section_class",
                glyph='C_{"cls"}',
                description="Governing cross-section class (1 to 4) per EN 1993-1-1 Table 5.2",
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

    with document_section(
        id="flange-reduction",
        title="Compression flange effective width and intermediate shift",
    ):
        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_f",
                glyph="ρ_{f}",
                description="Plate-buckling reduction factor for compression flange outstand",
                unit="",
            ),
        ] = flange_reduction["reduction_factor"]

        effective_flange_outstand_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective width of one compression flange outstand",
                unit="mm",
            ),
        ] = (
            flange_reduction_factor * flange_outstand_width
            if is_class_four == 1
            else flange_outstand_width
        )

        lost_flange_outstand_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective tip width of one compression flange outstand (0 if not Class 4)",
                unit="mm",
            ),
        ] = (
            flange_outstand_width - effective_flange_outstand_width
            if is_class_four == 1
            else 0.0
        )

        flange_area_loss: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Total ineffective area of the single compression flange (two outstands)",
                unit="mm^2",
            ),
        ] = 2.0 * lost_flange_outstand_width * flange_thickness

        flange_loss_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross centroid to compression flange centroid",
                unit="mm",
            ),
        ] = profile["distance_from_major_axis_to_flange_centroid"]

        flange_reduced_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Section area after compression flange reduction only",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_area_loss

        flange_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral-axis shift from flange loss alone per EN 1993-1-5 Cl. 4.3(4)",
                unit="mm",
            ),
        ] = flange_area_loss * flange_loss_lever_arm / flange_reduced_area

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="ψ_{w}",
                description="Web edge stress ratio sigma_2 / sigma_1 after flange reduction per EN 1993-1-5 Cl. 4.3(4)",
                unit="",
            ),
        ] = (flange_neutral_axis_shift - web_clear_depth / 2.0) / (
            web_clear_depth / 2.0 + flange_neutral_axis_shift
        )

    web_reduction = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness"],
        yield_strength=web_yield_strength,
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-reduction", title="Web effective width"):
        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph="ρ_{w}",
                description="Plate-buckling reduction factor for the web",
                unit="",
            ),
        ] = web_reduction["reduction_factor"]

        web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed flat depth of the web after flange reduction",
                unit="mm",
            ),
        ] = min(web_clear_depth, web_clear_depth / 2.0 + flange_neutral_axis_shift)

        effective_web_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Total effective width of the compressed portion of the web",
                unit="mm",
            ),
        ] = (
            web_reduction_factor * web_compression_depth
            if is_class_four == 1
            else web_compression_depth
        )

        effective_web_edge_one: Annotated[
            float,
            symbol(
                id="b_e1",
                glyph="b_{e,1}",
                description="Effective web strip adjacent to the compression flange per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = web_reduction["edge_one_fraction"] * effective_web_width

        effective_web_edge_two: Annotated[
            float,
            symbol(
                id="b_e2",
                glyph="b_{e,2}",
                description="Effective web strip adjacent to the neutral axis or lower-compression edge per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = web_reduction["edge_two_fraction"] * effective_web_width

        lost_web_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective web strip width (0 if not Class 4)",
                unit="mm",
            ),
        ] = (
            web_compression_depth - effective_web_width
            if is_class_four == 1
            else 0.0
        )

        web_area_loss: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area of the web",
                unit="mm^2",
            ),
        ] = lost_web_width * web_thickness

        web_loss_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Distance from gross centroid to centroid of ineffective web strip (toward compression face)",
                unit="mm",
                comment="Unused when b_lost,w = 0",
            ),
        ] = web_clear_depth / 2.0 - effective_web_edge_one - lost_web_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective major-axis section properties",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure major-axis bending",
                unit="mm^2",
            ),
        ] = (
            profile["cross_section_area"] - flange_area_loss - web_area_loss
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="Delta_A_red",
                glyph="Δ_{A,red}",
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="Effective-to-gross ratio (1.0 when Class 1–3)",
            ),
        ] = effective_area / profile["cross_section_area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Shift of effective centroidal axis toward the tension flange",
                unit="mm",
            ),
        ] = (
            flange_area_loss * flange_loss_lever_arm + web_area_loss * web_loss_lever_arm
        ) / effective_area

        flange_loss_local_inertia: Annotated[
            float,
            symbol(
                id="I_0_f",
                glyph="I_{0,f}",
                description="Local centroidal second moment of area of lost flange strips",
                unit="mm^4",
            ),
        ] = 2.0 * lost_flange_outstand_width * flange_thickness**3 / 12.0

        web_loss_local_inertia: Annotated[
            float,
            symbol(
                id="I_0_w",
                glyph="I_{0,w}",
                description="Local centroidal second moment of area of lost web strip",
                unit="mm^4",
            ),
        ] = web_thickness * lost_web_width**3 / 12.0

        flange_loss_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of lost flange strips about the effective axis",
                unit="mm^4",
            ),
        ] = flange_loss_local_inertia + flange_area_loss * (
            flange_loss_lever_arm + neutral_axis_shift
        ) ** 2

        web_loss_inertia: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Second moment of area of lost web strip about the effective axis",
                unit="mm^4",
            ),
        ] = web_loss_local_inertia + web_area_loss * (
            web_loss_lever_arm + neutral_axis_shift
        ) ** 2

        effective_second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_eff",
                glyph="I_{eff}",
                description="Effective second moment of area about the major axis",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_about_major_axis"]
            + profile["cross_section_area"] * neutral_axis_shift**2
            - flange_loss_inertia
            - web_loss_inertia
            if is_class_four == 1
            else profile["second_moment_of_area_about_major_axis"]
        )

        effective_compression_modulus: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus to the extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (section_depth / 2.0 + neutral_axis_shift)

        effective_tension_modulus: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus to the extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (section_depth / 2.0 - neutral_axis_shift)

        effective_section_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph="W_{eff}",
                description="Governing effective elastic section modulus in pure major-axis bending",
                unit="mm^3",
                comment="Equals S_yy for Class 1–3; use Z_yy for Class 1–2 M_c,Rd",
            ),
        ] = min(effective_compression_modulus, effective_tension_modulus)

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
        "web_slenderness": profile["web_slenderness"],
        "flange_slenderness": profile["flange_slenderness"],
        "flange_outstand_width": flange_outstand_width,
        "web_clear_depth": web_clear_depth,
        "web_yield_strength": web_yield_strength,
        "flange_yield_strength": flange_yield_strength,
        "web_epsilon": web_epsilon,
        "flange_epsilon": flange_epsilon,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "flange_buckling_factor": flange_reduction["buckling_factor"],
        "flange_plate_slenderness": flange_reduction["plate_slenderness"],
        "flange_reduction_factor": flange_reduction_factor,
        "effective_flange_outstand_width": effective_flange_outstand_width,
        "lost_flange_outstand_width": lost_flange_outstand_width,
        "flange_area_loss": flange_area_loss,
        "flange_neutral_axis_shift": flange_neutral_axis_shift,
        "web_stress_ratio": web_stress_ratio,
        "web_buckling_factor": web_reduction["buckling_factor"],
        "web_plate_slenderness": web_reduction["plate_slenderness"],
        "web_reduction_factor": web_reduction_factor,
        "web_compression_depth": web_compression_depth,
        "effective_web_width": effective_web_width,
        "effective_web_edge_one": effective_web_edge_one,
        "effective_web_edge_two": effective_web_edge_two,
        "lost_web_width": lost_web_width,
        "web_area_loss": web_area_loss,
        "web_loss_lever_arm": web_loss_lever_arm,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
        "neutral_axis_shift": neutral_axis_shift,
        "effective_second_moment_of_area": effective_second_moment_of_area,
        "effective_compression_modulus": effective_compression_modulus,
        "effective_tension_modulus": effective_tension_modulus,
        "effective_section_modulus": effective_section_modulus,
    }
