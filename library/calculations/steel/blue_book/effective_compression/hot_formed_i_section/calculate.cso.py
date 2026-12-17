"""Cross-section classification and effective properties for a hot-formed I-section in pure compression."""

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
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.hot_formed_i_section.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-hot-formed-i-effective-compression",
    title="Blue Book: Hot-formed I-section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/29-pure-compression-effective-section-properties-hot-formed-I-sections-wsw97c4d10e.json",
        "ogSourceId": "wsw97c4d10e",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="ρ_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_width > 0, "Section width must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert section_depth > 2 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + 2 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius"
    )
    assert young_modulus > 0, "Young's modulus must be positive"
    assert -1.0 < poisson_ratio < 0.5, (
        "Poisson's ratio must lie strictly between -1 and 0.5"
    )
    assert density > 0, "Density must be positive"
    assert web_thickness <= 150.0, "Web thickness must not exceed 150 mm"
    assert flange_thickness <= 150.0, "Flange thickness must not exceed 150 mm"
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and (web_thickness > 120.0 or flange_thickness > 120.0)
    ), "EN 10025-4 S420M/S460M yield strengths cover thicknesses up to 120 mm"

    text(
        id="scope",
        content=(
            "Cross-section classification and effective cross-sectional area for a "
            "doubly symmetric hot-formed rolled I-section under uniform axial "
            "compression per BS EN 1993-1-1 Table 5.2, BS EN 1993-1-5 Cl. 4.4 "
            "(Tables 4.1 and 4.2), and SCI P363 (Blue Book). Default inputs match "
            "1016x305x393 UKB in S355 (EN 10025-2) from fixture #29 (wsw97c4d10e). "
            "Gross section properties are computed via hot_formed_i_section, using "
            "EN 1993-1-1 axes (y-y major, z-z minor). Nominal yield strengths "
            "f_y,wm (web) and f_y,fm (flange) are stepped independently by element "
            "thickness via shared/en1993/material/yield_strength (supporting UK "
            "NA.2.4 to BS EN 1993-1-1), and each element uses its own material "
            "factor epsilon = sqrt(235 / f_y) for classification and plate "
            "slenderness. The governing section yield strength is f_y,sec = "
            "min(f_y,wm, f_y,fm). Plate-buckling reduction factors rho_wp (internal "
            "web, psi = 1.0, k_sigma = 4.0) and rho_fp (outstand flange, psi = 1.0, "
            "k_sigma = 0.43) come from the shared EN 1993-1-5 plate helpers, where "
            "qualifiers wm/fm denote web/flange material calls, wp/fp denote "
            "web/flange plate calls, c,1..c,4 denote mutually exclusive 0/1 class "
            "indicators, sec denotes the governing section class (1 to 4), and "
            "red/eff denote reduced and effective areas. When the section is Class 4 "
            "(c_w/t_w > 42*epsilon_wp or c_f/t_f > 14*epsilon_fp), both plate "
            "reduction factors rho_wp and rho_fp are applied to their respective "
            "flat widths per BS EN 1993-1-5 Cl. 4.4(2) (matching SCI P363 and "
            "fixture #29), retaining root fillets and the central flange zone "
            "t_w + 2*r_t at full effectiveness; for Class 1, 2, or 3 sections, "
            "A_eff = A_t. Note that for a section governed by a Class 4 flange "
            "alone, an internal web with 38.24*epsilon_wp < c_w/t_w <= 42*epsilon_wp "
            "(lambda_p > 0.6732) is also reduced when applying Cl. 4.4(2) to all "
            "compression elements of a Class 4 section. Intentional differences vs "
            "fixture #29: (1) corrects buckling-factor citations from BS EN 1993-1-4 "
            "to BS EN 1993-1-5 Tables 4.1 and 4.2; (2) replaces the inline yield "
            "table (which left S420 flat at 420 N/mm^2, omitted S235 and EN 10025 "
            "part selection, returned -1 for unsupported grades, and omitted units "
            "on f_y,fl) with typed SteelGrade and En10025Part inputs, explicit "
            "thickness/part preconditions, and thickness-stepped EN 10025-2/-3/-4 "
            "values; (3) encodes class flags as mutually exclusive 0/1 integers plus "
            "an integer governing section class C_sec (1 to 4) and relies on the "
            "min(1.0, ...) upper-bound clamp inside the plate helpers rather than "
            "separate checkWeb/checkFlange boolean flags. Because the section is "
            "doubly symmetric in uniform compression, there is no neutral-axis "
            "shift. Effective section properties only; does not establish member "
            "compression or buckling resistance or overall code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic hot-formed I-section showing h_t, b_t, d_t, t_f, t_w, "
            "r_t and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic hot-formed I-section with depth h_t, width b_t, web "
            "thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, and principal axes y and z."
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

    with document_section(id="gross-and-material", title="Governing material strength"):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph="f_{y,sec}",
                description="Governing nominal yield strength of section",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=1.0,
    )
    flange_plate = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        is_class_four: Annotated[
            int,
            symbol(
                id="delta_c4",
                glyph="δ_{c,4}",
                description="Class 4 indicator in pure compression: 1 if web or flange exceeds Class 3 limit, else 0 (BS EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_slenderness"] > 42.0 * web_plate["epsilon"]
                or profile["flange_slenderness"] > 14.0 * flange_plate["epsilon"]
            )
            else 0
        )

        is_class_three: Annotated[
            int,
            symbol(
                id="delta_c3",
                glyph="δ_{c,3}",
                description="Class 3 indicator in pure compression: 1 if not Class 4 and web or flange exceeds Class 2 limit, else 0 (BS EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = (
            0
            if is_class_four == 1
            else 1
            if (
                profile["web_slenderness"] > 38.0 * web_plate["epsilon"]
                or profile["flange_slenderness"] > 10.0 * flange_plate["epsilon"]
            )
            else 0
        )

        is_class_two: Annotated[
            int,
            symbol(
                id="delta_c2",
                glyph="δ_{c,2}",
                description="Class 2 indicator in pure compression: 1 if not Class 3 or 4 and web or flange exceeds Class 1 limit, else 0 (BS EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = (
            0
            if (is_class_four == 1 or is_class_three == 1)
            else 1
            if (
                profile["web_slenderness"] > 33.0 * web_plate["epsilon"]
                or profile["flange_slenderness"] > 9.0 * flange_plate["epsilon"]
            )
            else 0
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="delta_c1",
                glyph="δ_{c,1}",
                description="Class 1 indicator in pure compression: 1 if web and flange both satisfy Class 1 limits, else 0 (BS EN 1993-1-1 Table 5.2)",
                unit="",
            ),
        ] = (
            1
            if (
                profile["web_slenderness"] <= 33.0 * web_plate["epsilon"]
                and profile["flange_slenderness"] <= 9.0 * flange_plate["epsilon"]
            )
            else 0
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing cross-section class in pure compression, 1 to 4 (BS EN 1993-1-1 Table 5.2)",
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
        id="effective-properties", title="Effective section properties"
    ):
        reduced_area: Annotated[
            float,
            symbol(
                id="A_red",
                glyph="A_{red}",
                description="Candidate reduced area deducting ineffective flat web and flange-outstand strips, applied when Class 4 (BS EN 1993-1-5 Cl. 4.4)",
                unit="mm^2",
            ),
        ] = (
            profile["cross_section_area"]
            - 4.0
            * flange_thickness**2
            * profile["flange_slenderness"]
            * (1.0 - flange_plate["reduction_factor"])
            - web_thickness**2
            * profile["web_slenderness"]
            * (1.0 - web_plate["reduction_factor"])
        )

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure compression (BS EN 1993-1-5 Cl. 4.4)",
                unit="mm^2",
            ),
        ] = reduced_area if is_class_four == 1 else profile["cross_section_area"]

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_A_red",
                glyph="Δ_{A,red}",
                description="Total effective-to-gross area reduction factor A_eff / A_t",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

    return {
        "governing_yield_strength": governing_yield_strength,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "web_epsilon": web_plate["epsilon"],
        "flange_epsilon": flange_plate["epsilon"],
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
        "second_moment_of_area_about_major_axis": profile[
            "second_moment_of_area_about_major_axis"
        ],
        "second_moment_of_area_about_minor_axis": profile[
            "second_moment_of_area_about_minor_axis"
        ],
        "radius_of_gyration_about_major_axis": profile[
            "radius_of_gyration_about_major_axis"
        ],
        "radius_of_gyration_about_minor_axis": profile[
            "radius_of_gyration_about_minor_axis"
        ],
        "warping_constant": profile["warping_constant"],
        "torsional_constant": profile["torsional_constant"],
        "web_slenderness": profile["web_slenderness"],
        "flange_slenderness": profile["flange_slenderness"],
    }
