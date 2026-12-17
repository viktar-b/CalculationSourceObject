"""Effective section properties for cold-formed rectangular hollow sections (RHS) in pure compression."""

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
    id="blue-book-rhs-effective-compression",
    title="Blue Book: Cold-formed rectangular hollow section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/31-pure-compression-effective-section-properties-hot-formed-rectangular-hollow-sections-wsw8b2bf41b.json",
        "ogSourceId": "wsw8b2bf41b",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10219-1/-2:2006 / SCI P363",
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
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
            "Cross-section classification and effective area in uniform pure "
            "compression (psi = 1.0) for a cold-formed rectangular hollow "
            "section (RHS) per BS EN 1993-1-1 Table 5.2 (sheet 1 of 3), "
            "BS EN 1993-1-5 Cl. 4.4(2) and Table 4.1, BS EN 10219-1/-2:2006, "
            "and SCI P363, valid for wall thickness t_t <= 40 mm. Gross section "
            "properties use BS EN 10219-2:2006 Annex B cold-formed concentric "
            "corner radii (r_in = t_t, 1.5 t_t, 2 t_t and r_out = 2 t_t, "
            "2.5 t_t, 3 t_t for t_t <= 6, 6 < t_t <= 10, and t_t > 10 mm). "
            "Hot-finished hollow sections to BS EN 10210-2 (r_in = t_t, "
            "r_out = 1.5 t_t, buckling curves a/a0) are a separate product "
            "standard and are excluded. Cold-formed hollow-section yield "
            "strengths are governed by BS EN 10219-1 (t_t <= 40 mm), which "
            "matches EN 10025 values up to 40 mm for the covered grades and "
            "should be verified directly against the product standard or mill "
            "certificate. Both the web pair (c_w = h_t - 3 t_t, qualifier wp) "
            "and flange pair (c_f = b_t - 3 t_t, qualifier fp) are evaluated as "
            "internal compression elements at psi = 1.0; flat widths follow "
            "EN 1993-1-1 Table 5.2 (conservatively exceeding geometric straight "
            "flats for t_t > 6 mm). Classification uses max(c_w/t_t, c_f/t_t) "
            "and is reported as C_sec (1 to 4). For Class 4 sections, "
            "A_eff = A_t - 2 c_w t_t (1 - rho_wp) - 2 c_f t_t (1 - rho_fp); "
            "Class 1 to 3 sections retain full gross area A_t even when c/t "
            "lies between lambda_p = 0.6732 and 42 epsilon_t. In embedded "
            "plate-reduction steps, unclamped rho_0 applies only when "
            "lambda_p > lambda_p,lim (clamped to rho = 1.0 otherwise). "
            "Effective section properties under concentric compression only; "
            "does not establish compression resistance, member buckling "
            "capacity, or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic rectangular hollow section showing depth h_t, width b_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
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
        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="epsilon_{t}",
                description="Steel grade factor",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        governing_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_gov_div_t",
                glyph='c_{"gov"}/t_{t}',
                description="Governing internal compression flat width-to-thickness ratio",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = max(
            profile["web_local_buckling_ratio"],
            profile["flange_local_buckling_ratio"],
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = (
            1
            if governing_slenderness_ratio <= 33 * epsilon
            else 2
            if governing_slenderness_ratio <= 38 * epsilon
            else 3
            if governing_slenderness_ratio <= 42 * epsilon
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (1 if governing c/t <= 33 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (1 if 33 epsilon < governing c/t <= 38 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if 38 epsilon < governing c/t <= 42 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if governing c/t > 42 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = 1 if section_class == 4 else 0

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )
    flange_plate = internal_plate_reduction(
        slenderness_ratio=profile["flange_local_buckling_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )

    with document_section(id="effective-properties", title="Effective section area"):
        web_flat_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Web flat width for local buckling",
                unit="mm",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = section_depth - 3 * section_thickness

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flange flat width for local buckling",
                unit="mm",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = section_width - 3 * section_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); 2 webs + 2 flanges when Class 4; Table 5.2 c conservatively overlaps corner arcs for t_t > 6 mm",
            ),
        ] = (
            profile["cross_section_area"]
            - 2 * web_flat_width * section_thickness * (1 - web_plate["reduction_factor"])
            - 2 * flange_flat_width * section_thickness * (1 - flange_plate["reduction_factor"])
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = effective_area / profile["cross_section_area"]

    return {
        "governing_yield_strength": material["yield_strength"],
        "epsilon": epsilon,
        "web_buckling_factor": web_plate["buckling_factor"],
        "web_plate_slenderness": web_plate["plate_slenderness"],
        "web_reduction_factor": web_plate["reduction_factor"],
        "flange_buckling_factor": flange_plate["buckling_factor"],
        "flange_plate_slenderness": flange_plate["plate_slenderness"],
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "web_local_buckling_ratio": profile["web_local_buckling_ratio"],
        "flange_local_buckling_ratio": profile["flange_local_buckling_ratio"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "second_moment_of_area_z": profile["second_moment_of_area_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
    }
