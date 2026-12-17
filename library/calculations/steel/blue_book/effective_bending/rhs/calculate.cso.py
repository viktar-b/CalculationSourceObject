"""Effective section properties for cold-formed rectangular hollow sections (RHS) in pure major-axis bending."""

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
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.rhs.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-rhs-effective-bending",
    title="Blue Book: Cold-formed rectangular hollow section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/47-pure-bending-effective-section-properties-hot-formed-rectangular-hollow-sections-wsw66830f36.json",
        "ogSourceId": "wsw66830f36",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10219-1/-2:2006 / SCI P363",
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
    ] = 100.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 50.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 6.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert (
        section_thickness <= 40.0
    ), "Section thickness must not exceed 40 mm (BS EN 10219-1/-2:2006)"

    text(
        id="scope",
        content=(
            "Cross-section classification and effective section properties for a "
            "cold-formed rectangular hollow section (RHS) in pure y-y bending "
            "(across depth h_t; major axis when h_t >= b_t, formulas remain "
            "valid about y-y for any h_t, b_t) per BS EN 1993-1-1 Cl. 5.5.2 "
            "(Table 5.2), Cl. 6.2.2.5, BS EN 1993-1-5 Cl. 4.3(4), Cl. 4.4(2) "
            "and Table 4.1, BS EN 10219-1/-2:2006, and SCI P363, valid for wall "
            "thickness t_t <= 40 mm. Minor-axis (z-z) effective bending is not "
            "evaluated. Gross geometry uses BS EN 10219-2:2006 Annex B "
            "cold-formed concentric corner radii; hot-finished hollow sections "
            "to BS EN 10210-2 (r_in = t_t, r_out = 1.5 t_t, buckling curves "
            "a/a0) are a separate product standard and are excluded. Cold-formed "
            "yield strengths are governed by BS EN 10219-1 (t_t <= 40 mm), which "
            "matches EN 10025 values up to 40 mm for the covered grades and "
            "should be verified directly against the product standard or mill "
            "certificate."
        ),
    )
    text(
        id="method-notes",
        content=(
            "Gross-section notation uses S_yy = W_el,y (elastic), Z_yy = W_pl,y "
            "(plastic), and K_yy = i_y (radius of gyration) — opposite to "
            "BS 5950, where S is plastic and Z is elastic. Governing class is "
            "reported as C_cl (1 to 4). Flat widths follow EN 1993-1-1 "
            "Table 5.2, c_f = b_t - 3 t_t and c_w = h_t - 3 t_t (conservative vs "
            "geometric straight flats for t_t > 6 mm). Embedded plate-reduction "
            "call suffixes are fp (compression flange) and wp (webs); unclamped "
            "rho_0 applies only when lambda_p > lambda_p,lim. For Class 1-3 "
            "sections (c_f/t_t <= 42 epsilon_t and c_w/t_t <= 124 epsilon_t), "
            "reductions are gated off, returning exact gross A_t, e_N = 0, I_yy, "
            "and W_eff = S_yy (use Z_yy for Class 1-2 M_c,Rd). For Class 4 "
            "sections, the single-pass EN 1993-1-5 Cl. 4.3(4) sequence reduces "
            "the compression flange (psi_t,f = 1.0), finds e_N,f and web stress "
            "ratio psi_t,w, reduces both webs over b_c,w, and deducts "
            "ineffective strips including local bending inertias; e_N is "
            "positive toward the tension flange. Section properties only; does "
            "not establish M_c,Rd, shear/buckling checks, or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic rectangular hollow section showing depth h_t, width b_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y (major bending axis) and z-z.",
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )
    material = select_yield_strength(
        thickness=section_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="classification", title="Cross-section classification"):
        material_factor: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="epsilon_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat compression width of flange (b_t - 3 t_t)",
                unit="mm",
                comment="Conservative Table 5.2 width (vs b_t - 2 r_out for t_t > 6 mm)",
            ),
        ] = section_width - 3.0 * section_thickness

        web_flat_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat width of web (h_t - 3 t_t)",
                unit="mm",
                comment="Conservative Table 5.2 width (vs h_t - 2 r_out for t_t > 6 mm)",
            ),
        ] = section_depth - 3.0 * section_thickness

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if c_w/t_t > 124 epsilon_t or c_f/t_t > 42 epsilon_t, else 0)",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_local_buckling_ratio"] > 124.0 * material_factor
                or profile["flange_local_buckling_ratio"] > 42.0 * material_factor
            )
            else 0
        )

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if not Class 4 and c_w/t_t > 83 epsilon_t or c_f/t_t > 38 epsilon_t, else 0)",
                unit="",
            ),
        ] = (
            0
            if is_class_four == 1
            else (
                1
                if (
                    profile["web_local_buckling_ratio"] > 83.0 * material_factor
                    or profile["flange_local_buckling_ratio"] > 38.0 * material_factor
                )
                else 0
            )
        )

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (1 if not Class 3-4 and c_w/t_t > 72 epsilon_t or c_f/t_t > 33 epsilon_t, else 0)",
                unit="",
            ),
        ] = (
            0
            if (is_class_three == 1 or is_class_four == 1)
            else (
                1
                if (
                    profile["web_local_buckling_ratio"] > 72.0 * material_factor
                    or profile["flange_local_buckling_ratio"] > 33.0 * material_factor
                )
                else 0
            )
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (1 if c_w/t_t <= 72 epsilon_t and c_f/t_t <= 33 epsilon_t, else 0)",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_local_buckling_ratio"] <= 72.0 * material_factor
                and profile["flange_local_buckling_ratio"] <= 33.0 * material_factor
            )
            else 0
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_cl",
                glyph="C_{cl}",
                description="Governing EN 1993-1-1 Table 5.2 cross-section class (1 to 4)",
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
                id="psi_tf",
                glyph="psi_{t,f}",
                description="Edge stress ratio of compression flange (uniform compression)",
                unit="",
            ),
        ] = 1.0

    flange_plate = internal_plate_reduction(
        slenderness_ratio=profile["flange_local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=flange_stress_ratio,
    )

    with document_section(
        id="flange-effective",
        title="Compression flange effective width and intermediate neutral axis",
    ):
        flange_buckling_factor: Annotated[
            float,
            symbol(
                id="k_sigma_f",
                glyph="k_{sigma,f}",
                description="Plate buckling factor for compression flange (EN 1993-1-5 Table 4.1)",
                unit="",
            ),
        ] = flange_plate["buckling_factor"]

        flange_plate_slenderness: Annotated[
            float,
            symbol(
                id="lambda_pf",
                glyph="bar(lambda)_{p,f}",
                description="Non-dimensional plate slenderness of compression flange",
                unit="",
            ),
        ] = flange_plate["plate_slenderness"]

        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_flange",
                glyph='rho_{"flange"}',
                description="Applied plate-buckling reduction factor for compression flange (1.0 for Class 1-3)",
                unit="",
            ),
        ] = flange_plate["reduction_factor"] if is_class_four == 1 else 1.0

        flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective flat width of compression flange",
                unit="mm",
            ),
        ] = flange_reduction_factor * flange_flat_width

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective flat width of compression flange",
                unit="mm",
            ),
        ] = flange_flat_width - flange_effective_width

        flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Ineffective area of compression flange",
                unit="mm^2",
            ),
        ] = section_thickness * flange_lost_width

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross y-y axis to compression flange mid-plane",
                unit="mm",
            ),
        ] = section_depth / 2.0 - section_thickness / 2.0

        intermediate_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Intermediate section area (effective compression flange plus gross webs)",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_lost_area

        intermediate_na_shift: Annotated[
            float,
            symbol(
                id="e_Nf",
                glyph="e_{N,f}",
                description="Intermediate neutral-axis shift toward tension flange after flange reduction",
                unit="mm",
            ),
        ] = (flange_lost_area * flange_lever_arm) / intermediate_effective_area

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_tw",
                glyph="psi_{t,w}",
                description="Web edge stress ratio from intermediate neutral axis (EN 1993-1-5 Cl. 4.3(4))",
                unit="",
            ),
        ] = -(web_flat_width / 2.0 - intermediate_na_shift) / (
            web_flat_width / 2.0 + intermediate_na_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio,
    )

    with document_section(
        id="web-effective",
        title="Web effective width and ineffective strip position",
    ):
        web_buckling_factor: Annotated[
            float,
            symbol(
                id="k_sigma_w",
                glyph="k_{sigma,w}",
                description="Plate buckling factor for webs (EN 1993-1-5 Table 4.1)",
                unit="",
            ),
        ] = web_plate["buckling_factor"]

        web_plate_slenderness: Annotated[
            float,
            symbol(
                id="lambda_pw",
                glyph="bar(lambda)_{p,w}",
                description="Non-dimensional plate slenderness of webs",
                unit="",
            ),
        ] = web_plate["plate_slenderness"]

        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_web",
                glyph='rho_{"web"}',
                description="Applied plate-buckling reduction factor for webs (1.0 for Class 1-3)",
                unit="",
            ),
        ] = web_plate["reduction_factor"] if is_class_four == 1 else 1.0

        web_compression_zone: Annotated[
            float,
            symbol(
                id="b_cw",
                glyph="b_{c,w}",
                description="Compressed flat depth of each web (EN 1993-1-5 Table 4.1)",
                unit="mm",
            ),
        ] = (
            web_flat_width
            if web_stress_ratio >= 0.0
            else web_flat_width / (1.0 - web_stress_ratio)
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective compressed width per web",
                unit="mm",
            ),
        ] = web_reduction_factor * web_compression_zone

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective width per web",
                unit="mm",
            ),
        ] = web_compression_zone - web_effective_width

        web_effective_strip_one: Annotated[
            float,
            symbol(
                id="b_e1_w",
                glyph="b_{e1,w}",
                description="Effective web strip adjacent to compression-flange edge (per web)",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_effective_strip_two: Annotated[
            float,
            symbol(
                id="b_e2_w",
                glyph="b_{e2,w}",
                description="Effective web strip adjacent to neutral axis or lower-compression edge (per web)",
                unit="mm",
            ),
        ] = web_plate["edge_two_fraction"] * web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area per web (two webs in RHS)",
                unit="mm^2",
            ),
        ] = section_thickness * web_lost_width

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Signed distance from gross y-y axis to ineffective web strip centroid (positive toward compression flange)",
                unit="mm",
                comment="Unused when b_lost,w = 0 (Class 1-3 or unreduced web)",
            ),
        ] = web_flat_width / 2.0 - web_effective_strip_one - web_lost_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective section properties about y-y axis",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-section area in pure y-y bending",
                unit="mm^2",
            ),
        ] = (
            profile["cross_section_area"]
            if is_class_four == 0
            else profile["cross_section_area"] - flange_lost_area - 2.0 * web_lost_area
        )

        effective_area_ratio: Annotated[
            float,
            symbol(
                id="Delta_a_red",
                glyph='Delta_{"a,reduction"}',
                description="Effective-to-gross cross-section area ratio",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Effective neutral-axis shift toward tension flange",
                unit="mm",
            ),
        ] = (
            0.0
            if is_class_four == 0
            else (
                flange_lost_area * flange_lever_arm
                + 2.0 * web_lost_area * web_lever_arm
            )
            / effective_area
        )

        flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of ineffective flange strip about gross y-y axis (including local inertia)",
                unit="mm^4",
            ),
        ] = (
            flange_lost_width * section_thickness**3
        ) / 12.0 + flange_lost_area * flange_lever_arm**2

        web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Second moment of area of one ineffective web strip about gross y-y axis (including local inertia)",
                unit="mm^4",
            ),
        ] = (
            section_thickness * web_lost_width**3
        ) / 12.0 + web_lost_area * web_lever_arm**2

        effective_second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_eff",
                glyph="I_{eff}",
                description="Effective second moment of area about major axis y-y",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_y"]
            if is_class_four == 0
            else (
                profile["second_moment_of_area_y"]
                - flange_lost_inertia
                - 2.0 * web_lost_inertia
                - effective_area * neutral_axis_shift**2
            )
        )

        effective_modulus_compression: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus to extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (
            section_depth / 2.0 + neutral_axis_shift
        )

        effective_modulus_tension: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus to extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (
            section_depth / 2.0 - neutral_axis_shift
        )

        effective_section_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph="W_{eff}",
                description="Governing effective elastic section modulus about major axis y-y",
                unit="mm^3",
                comment="Equals S_yy for Class 1-3; use Z_yy for Class 1-2 M_c,Rd",
            ),
        ] = min(effective_modulus_compression, effective_modulus_tension)

    return {
        "cross_section_area": profile["cross_section_area"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "plastic_modulus_y": profile["plastic_modulus_y"],
        "yield_strength": material["yield_strength"],
        "material_factor": material_factor,
        "flange_flat_width": flange_flat_width,
        "web_flat_width": web_flat_width,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "flange_buckling_factor": flange_buckling_factor,
        "flange_plate_slenderness": flange_plate_slenderness,
        "flange_reduction_factor": flange_reduction_factor,
        "flange_effective_width": flange_effective_width,
        "flange_lost_width": flange_lost_width,
        "flange_lost_area": flange_lost_area,
        "intermediate_na_shift": intermediate_na_shift,
        "web_stress_ratio": web_stress_ratio,
        "web_buckling_factor": web_buckling_factor,
        "web_plate_slenderness": web_plate_slenderness,
        "web_reduction_factor": web_reduction_factor,
        "web_compression_zone": web_compression_zone,
        "web_effective_width": web_effective_width,
        "web_lost_width": web_lost_width,
        "web_effective_strip_one": web_effective_strip_one,
        "web_effective_strip_two": web_effective_strip_two,
        "web_lost_area": web_lost_area,
        "web_lever_arm": web_lever_arm,
        "flange_lever_arm": flange_lever_arm,
        "effective_area": effective_area,
        "effective_area_ratio": effective_area_ratio,
        "neutral_axis_shift": neutral_axis_shift,
        "flange_lost_inertia": flange_lost_inertia,
        "web_lost_inertia": web_lost_inertia,
        "effective_second_moment_of_area": effective_second_moment_of_area,
        "effective_modulus_compression": effective_modulus_compression,
        "effective_modulus_tension": effective_modulus_tension,
        "effective_section_modulus": effective_section_modulus,
    }
