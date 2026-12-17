"""Effective section properties in pure bending for square hollow sections (SHS)."""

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
from _cso_bindings.steel.blue_book.sections.shs.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-shs-effective-bending",
    title="Blue Book: Square hollow section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/46-pure-bending-effective-section-properties-hot-formed-square-hollow-sections-wsw8935cfd3.json",
        "ogSourceId": "wsw8935cfd3",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 200.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 12.5,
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
    assert section_depth > 0, "Section depth must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert section_thickness <= 150.0, "Section thickness must not exceed 150 mm"
    assert (
        (section_thickness <= 6.0 and section_depth > 4.0 * section_thickness)
        or (
            section_thickness > 6.0
            and section_thickness <= 10.0
            and section_depth > 5.0 * section_thickness
        )
        or (section_thickness > 10.0 and section_depth > 6.0 * section_thickness)
    ), "Section depth must exceed twice the BS EN 10219-2 outer corner radius"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= v_t < 0.5"
    assert density > 0, "Density must be positive"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and section_thickness > 120.0
    ), "EN 10025-4 S420M/S460M table values cover thicknesses up to 120 mm"

    text(
        id="scope",
        content=(
            "Effective section properties in pure bending for a square hollow section "
            "(SHS) per BS EN 1993-1-1, BS EN 1993-1-5, and SCI P363, anchored to frozen "
            "fixture #46 (wsw8935cfd3; default 200 x 12.5 SHS, S355). By symmetry the "
            "properties are identical about principal axes y-y and z-z. "
            "Composes gross SHS geometry (steel/blue_book/sections/shs), thickness-stepped "
            "nominal yield strength (shared/en1993/material/yield_strength), and internal "
            "compression element reduction (shared/en1993/plates/internal_element; call "
            "suffixes fp for the compression flange and wp for the webs). "
            "Corner radii follow the cold-formed BS EN 10219-2 Annex B calculation values "
            "(r_in = t_t, 1.5 t_t, 2 t_t and r_out = 2 t_t, 2.5 t_t, 3 t_t for t_t <= 6, "
            "6 < t_t <= 10, and t_t > 10 mm) rather than hot-finished BS EN 10210-2 "
            "(r_in = t_t, r_out = 1.5 t_t), matching the gross SHS module and fixture #46 "
            "despite the fixture filename's hot-formed label. "
            "Flat element width follows the BS EN 1993-1-1 Table 5.2 convention "
            "c_f = c_w = h_t - 3 t_t for consistency with the gross SHS module's local "
            "buckling ratio c/t, rather than the geometric straight-flat width h_t - 2 r_out. "
            "For Class 4 sections, applies the single-pass BS EN 1993-1-5 Cl. 4.3(4) "
            "procedure: reduce the single compression flange first at psi_t,f = 1.0, find "
            "the intermediate neutral axis shift e_N,f using the reduced flange and gross "
            "webs, compute the web flat-width edge stress ratio "
            "psi_t,w = -(c_w / 2 - e_N,f) / (c_w / 2 + e_N,f), and then reduce both webs "
            "using b_c,w = c_w / (1 - psi_t,w) for psi_t,w < 0 (or c_w for psi_t,w >= 0) "
            "and the Table 4.1 split b_e1,w, b_e2,w. Optional second iteration is omitted. "
            "Here A_eff is the effective area of the cross-section in pure bending (not the "
            "pure-compression effective area). For Class 1 to 3 sections (including Class 3 "
            "sections with 38.24 epsilon < c/t <= 42 epsilon where the raw EN 1993-1-5 "
            "flange reduction factor rho < 1), no effective-width reduction is applied per "
            "BS EN 1993-1-1 Cl. 5.5.2(1), returning exact gross A_t, e_N = 0, I_xx, and S_t. "
            "Intentional fixes and differences versus fixture #46: "
            "(1) Classification uses the governing compression-flange internal-element "
            "limits 33/38/42 epsilon (BS EN 1993-1-1 Table 5.2, sheet 1) instead of the "
            "pure-bending web limits 72/83/124 epsilon used in fixture #46, since c_f = c_w; "
            "encoded as integer C_sec (1 to 4) and 0/1 flags isClassOne to isClassFour "
            "pending standalone CSO boolean symbols. "
            "(2) Web stress ratio psi_t,w is computed from e_N,f and is dimensionless, "
            "fixing fixture #46's hardcoded -1 with erroneous unit mm; k_sigma is computed "
            "from EN 1993-1-5 Table 4.1, fixing hardcoded 23.9 and its erroneous "
            "constant-compression description. "
            "(3) Web reduction factor fixes fixture #46's missing outer parentheses, which "
            "evaluated lambda_p,w - 0.055 (3 + psi_t,w) / lambda_p,w^2 instead of "
            "(lambda_p,w - 0.055 (3 + psi_t,w)) / lambda_p,w^2, and clamps rho <= 1.0 "
            "(superseding fixture #46's redundant checkPsi flag). "
            "(4) Web compression depth uses b_c,w rather than c_w / 2, and the web "
            "ineffective-strip lever arm uses the exact centroid "
            "d_w = c_w / 2 - b_e1,w - b_lost,w / 2 in both e_N and I_lost,w rather than "
            "the approximate h_t / 4. "
            "(5) Effective-width reductions, e_N,f, and e_N are gated on Class 4; fixture "
            "#46 left e_N (and therefore W_eff,c, W_eff,t, W_eff) ungated when A_eff and "
            "I_eff were gated. "
            "(6) Bare SteelGrade, hardcoded unstepped S420 = 420 N/mm^2, and -1 fallback "
            "are replaced by validated SteelGrade and En10025Part choice inputs via "
            "yield_strength (identical for S275/S355/S460 under EN 10025-2; select part 3 "
            "or 4 for S420; check EN 10210-1/10219-1 for hollow sections). "
            "(7) Restored missing units and blank descriptions (including dimensionless v_t, "
            "I_xx in mm^4, and the mean perimeter wording via the gross SHS module). "
            "Effective section properties only; does not verify bending resistance, shear "
            "resistance, or member buckling."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic square hollow section showing side dimension h_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    profile = section_properties(
        section_depth=section_depth,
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

    with document_section(
        id="classification", title="Flat element widths and classification"
    ):
        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat width of compression flange per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_depth - 3.0 * section_thickness

        web_flat_height: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat height of web per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = flange_flat_width

        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="epsilon_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        class_one_limit: Annotated[
            float,
            symbol(
                id="lambda_c1",
                glyph="lambda_{c1}",
                description="Class 1 c/t limit for internal element in compression",
                unit="",
            ),
        ] = 33.0 * epsilon

        class_two_limit: Annotated[
            float,
            symbol(
                id="lambda_c2",
                glyph="lambda_{c2}",
                description="Class 2 c/t limit for internal element in compression",
                unit="",
            ),
        ] = 38.0 * epsilon

        class_three_limit: Annotated[
            float,
            symbol(
                id="lambda_c3",
                glyph="lambda_{c3}",
                description="Class 3 c/t limit for internal element in compression",
                unit="",
            ),
        ] = 42.0 * epsilon

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure bending (1 to 4; compression flange governs)",
                unit="",
            ),
        ] = (
            1
            if profile["local_buckling_ratio"] <= class_one_limit
            else 2
            if profile["local_buckling_ratio"] <= class_two_limit
            else 3
            if profile["local_buckling_ratio"] <= class_three_limit
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator flag (1 if Class 1, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator flag (1 if Class 2, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator flag (1 if Class 3, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator flag (1 if Class 4, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 4 else 0

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="psi_{t,f}",
                description="Edge stress ratio of compression flange in pure bending",
                unit="",
            ),
        ] = 1.0

    flange_plate = internal_plate_reduction(
        slenderness_ratio=profile["local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=flange_stress_ratio,
    )

    with document_section(
        id="flange-reduction",
        title="Compression flange reduction and shifted neutral axis",
    ):
        flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective width of compression flange",
                unit="mm",
                comment="Reduced only for Class 4 sections per EN 1993-1-1 Cl. 5.5.2(1)",
            ),
        ] = (
            flange_plate["reduction_factor"] * flange_flat_width
            if is_class_four == 1
            else flange_flat_width
        )

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective width of compression flange",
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
        ] = flange_lost_width * section_thickness

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Lever arm from gross centroidal axis to compression flange mid-plane",
                unit="mm",
            ),
        ] = section_depth / 2.0 - section_thickness / 2.0

        intermediate_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Section area after compression flange reduction only (gross webs)",
                unit="mm^2",
            ),
        ] = profile["cross_section_area"] - flange_lost_area

        intermediate_na_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral axis shift toward tension flange",
                unit="mm",
                comment="EN 1993-1-5 Cl. 4.3(4) using reduced flange and gross webs",
            ),
        ] = (
            (flange_lost_area * flange_lever_arm) / intermediate_effective_area
            if is_class_four == 1
            else 0.0
        )

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="psi_{t,w}",
                description="Web flat-width edge stress ratio from intermediate neutral axis",
                unit="",
            ),
        ] = -(web_flat_height / 2.0 - intermediate_na_shift) / (
            web_flat_height / 2.0 + intermediate_na_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-reduction", title="Web reduction"):
        web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed depth of web flat width per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = (
            web_flat_height
            if web_stress_ratio >= 0.0
            else web_flat_height / (1.0 - web_stress_ratio)
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective width of one web compression zone",
                unit="mm",
                comment="Reduced only for Class 4 sections per EN 1993-1-1 Cl. 5.5.2(1)",
            ),
        ] = (
            web_plate["reduction_factor"] * web_compression_depth
            if is_class_four == 1
            else web_compression_depth
        )

        web_effective_edge_one: Annotated[
            float,
            symbol(
                id="b_e1_w",
                glyph="b_{e1,w}",
                description="Web effective strip adjacent to compression flange",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_effective_edge_two: Annotated[
            float,
            symbol(
                id="b_e2_w",
                glyph="b_{e2,w}",
                description="Web effective strip adjacent to neutral axis",
                unit="mm",
            ),
        ] = web_plate["edge_two_fraction"] * web_effective_width

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective width of one web",
                unit="mm",
            ),
        ] = web_compression_depth - web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area of one web",
                unit="mm^2",
            ),
        ] = web_lost_width * section_thickness

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Lever arm from gross centroidal axis to web ineffective-strip centroid",
                unit="mm",
            ),
        ] = web_flat_height / 2.0 - web_effective_edge_one - web_lost_width / 2.0

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective area of cross-section in pure bending",
                unit="mm^2",
                comment="Removes one compression flange strip and two web strips",
            ),
        ] = (
            profile["cross_section_area"] - flange_lost_area - 2.0 * web_lost_area
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="Delta_a_red",
                glyph="Delta_{a,red}",
                description="Ratio of effective area in pure bending to gross area",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Shift of effective centroidal axis toward tension flange",
                unit="mm",
            ),
        ] = (
            (flange_lost_area * flange_lever_arm + 2.0 * web_lost_area * web_lever_arm)
            / effective_area
            if is_class_four == 1
            else 0.0
        )

        flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of flange ineffective strip about gross axis",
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
                description="Second moment of area of one web ineffective strip about gross axis",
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
                description="Effective second moment of area about bending axis (y-y or z-z)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_of_area_y"]
            - flange_lost_inertia
            - 2.0 * web_lost_inertia
            - effective_area * neutral_axis_shift**2
            if is_class_four == 1
            else profile["second_moment_of_area_y"]
        )

        effective_modulus_compression: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus (compression fibre)",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (section_depth / 2.0 + neutral_axis_shift)

        effective_modulus_tension: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus (tension fibre)",
                unit="mm^3",
            ),
        ] = effective_second_moment_of_area / (section_depth / 2.0 - neutral_axis_shift)

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph="W_{eff}",
                description="Governing effective elastic section modulus (y-y or z-z)",
                unit="mm^3",
            ),
        ] = min(effective_modulus_compression, effective_modulus_tension)

    return {
        "cross_section_area": profile["cross_section_area"],
        "local_buckling_ratio": profile["local_buckling_ratio"],
        "second_moment_of_area": profile["second_moment_of_area"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "second_moment_of_area_z": profile["second_moment_of_area_z"],
        "elastic_modulus": profile["elastic_modulus"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "yield_strength": material["yield_strength"],
        "epsilon": epsilon,
        "flange_flat_width": flange_flat_width,
        "web_flat_height": web_flat_height,
        "section_class": section_class,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "flange_buckling_factor": flange_plate["buckling_factor"],
        "flange_plate_slenderness": flange_plate["plate_slenderness"],
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "flange_effective_width": flange_effective_width,
        "flange_lost_width": flange_lost_width,
        "flange_lost_area": flange_lost_area,
        "intermediate_effective_area": intermediate_effective_area,
        "intermediate_na_shift": intermediate_na_shift,
        "web_stress_ratio": web_stress_ratio,
        "web_buckling_factor": web_plate["buckling_factor"],
        "web_plate_slenderness": web_plate["plate_slenderness"],
        "web_reduction_factor": web_plate["reduction_factor"],
        "web_compression_depth": web_compression_depth,
        "web_effective_width": web_effective_width,
        "web_effective_edge_one": web_effective_edge_one,
        "web_effective_edge_two": web_effective_edge_two,
        "web_lost_width": web_lost_width,
        "web_lost_area": web_lost_area,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
        "neutral_axis_shift": neutral_axis_shift,
        "flange_lost_inertia": flange_lost_inertia,
        "web_lost_inertia": web_lost_inertia,
        "effective_second_moment_of_area": effective_second_moment_of_area,
        "effective_second_moment_of_area_y": effective_second_moment_of_area,
        "effective_second_moment_of_area_z": effective_second_moment_of_area,
        "effective_modulus_compression": effective_modulus_compression,
        "effective_modulus_tension": effective_modulus_tension,
        "effective_modulus": effective_modulus,
        "effective_modulus_y": effective_modulus,
        "effective_modulus_z": effective_modulus,
    }
