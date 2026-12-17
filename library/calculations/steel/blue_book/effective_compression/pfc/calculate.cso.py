"""Effective section properties in pure compression for a hot-rolled parallel flange channel (PFC)."""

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
from _cso_bindings.steel.blue_book.sections.pfc.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-pfc-effective-compression",
    title="Blue Book: Parallel flange channel effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/33-pure-compression-effective-section-properties-hot-formed-parallel-flange-channels-wsw813d25ef.json",
        "ogSourceId": "wsw813d25ef",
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
    assert section_depth > 0, "Section depth must be positive"
    assert section_width > 0, "Section width must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert root_radius >= 0, "Root radius must be non-negative"
    assert section_depth > 2 * flange_thickness + 2 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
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
            "Cross-section classification, effective area, and centroid shift for "
            "a hot-rolled parallel flange channel (PFC) in uniform pure axial "
            "compression (psi = 1.0) per BS EN 1993-1-1 Cl. 5.5.2 (Table 5.2, "
            "sheets 1 and 2) and Cl. 6.2.2.5, BS EN 1993-1-5 Cl. 4.4(2) (Tables "
            "4.1 and 4.2), and SCI P363 (Blue Book). Default inputs represent a "
            "430x100x64 PFC in S275 (EN 10025-2) from fixture #33 (wsw813d25ef), "
            "using EN 1993-1-1 axes (y-y major axis of symmetry, z-z minor axis). "
            "Gross properties are computed via steel/blue_book/sections/pfc, "
            "thickness-stepped nominal yield strengths via "
            "shared/en1993/material/yield_strength (supporting UK NA.2.4 to BS EN "
            "1993-1-1; qualifiers wm and fm denote web and flange material calls), "
            "and plate-buckling reduction factors via "
            "shared/en1993/plates/internal_element (web, psi = 1.0, k_sigma = 4.0) "
            "and shared/en1993/plates/outstand_element (flange, psi = 1.0, "
            "stress_mode = 1, k_sigma = 0.43; qualifiers wp and fp denote web and "
            "flange plate calls). Each element uses its own nominal yield strength "
            "for epsilon = sqrt(235 / f_y) in classification and plate slenderness, "
            "while f_y,sec = min(f_y,wm, f_y,fm) is reported as the governing "
            "section yield strength for downstream resistance checks. A channel "
            "contains 1 internal web of flat depth c_w = d_t = h_t - 2*t_f - 2*r_t "
            "and 2 outstand flanges of flat width c_f = b_t - t_w - r_t. Class 1 "
            "to 3 sections retain the full gross area A_t even when a plate sits "
            "between the Winter slenderness limit (lambda_p = 0.6732 for the web, "
            "0.748 for the flange) and the Table 5.2 Class 4 threshold. When the "
            "section is Class 4 (c_w/t_w > 42*epsilon_wp or c_f/t_f > "
            "14*epsilon_fp), both rho_wp and rho_fp are applied per BS EN 1993-1-5 "
            "Cl. 4.4(2) (matching SCI P363 and fixture #33; note that if a Class 4 "
            "flange governs while 38.24*epsilon_wp < c_w/t_w <= 42*epsilon_wp, "
            "the web is also reduced), leaving root fillets and the two corner "
            "zones t_w + r_t by t_f fully effective. Because a PFC is "
            "monosymmetric about y-y, Class 4 loss of web area (centred at t_w / 2 "
            "from the back of the web) and/or flange-tip area (centred at "
            "b_t - b_loss,f / 2 from the back of the web) shifts the centroid along "
            "the y-axis by e_N,y = C_y,eff - C_y (positive toward the flange tips; "
            "zero shift along z by symmetry). In BS EN 1993-1-1 Cl. 6.2.9.3(2) "
            "notation this shift of the z-z centroidal axis is designated e_N,z "
            "and induces an additional minor-axis moment Delta M_Ed,z = N_Ed * "
            "e_N,y about z-z that downstream Class 4 checks must include. "
            "Intentional differences vs fixture #33 (wsw813d25ef): (1) fixed the "
            "flange outstand count in A_eff from 4 (copied from an I-section) to "
            "2, deducting 2*c_f*t_f*(1 - rho_fp) + d_t*t_w*(1 - rho_wp) instead of "
            "4*c_f*t_f*(1 - rho_fp) + d_t*t_w*(1 - rho_wp) (latent at the Class 2 "
            "default; active whenever a Class 4 PFC has rho_fp < 1); (2) inherited "
            "the fillet-inclusive C_y fix from steel/blue_book/sections/pfc "
            "(fixture #33 omitted both root fillets A_II from C_y, shifting C_y "
            "from 26.20 to 26.35 mm and altering I_zz,1, I_zz,2, I_zz, K_zz, S_zz, "
            "I_w, X, g, and U at defaults); (3) fixed the buckling-factor citation "
            "typo from 'BS EN 1993-1-4' to 'BS EN 1993-1-5' Tables 4.1 and 4.2; "
            "(4) replaced the inline yield-strength tables (which held S420 flat "
            "at 420 N/mm^2 without thickness steps, returned -1 for unsupported "
            "grades, and omitted units on f_y,fl) with yield_strength across EN "
            "10025-2/-3/-4, adding en10025_part and S235 and exposing f_y,sec; "
            "(5) replaced boolean flags isClassOne..isClassFour with mutually "
            "exclusive 0/1 integers plus integer element and governing section "
            "classes (1 to 4), relied on the rho <= 1.0 clamp inside the plate "
            "helpers instead of separate checkWeb/checkFlange booleans, restored "
            "blank descriptions and normalized dimensionless units from '-' to '', "
            "and added C_y,eff and e_N,y (not computed in fixture #33). Effective "
            "section properties only; does not establish compression resistance, "
            "buckling capacity, combined axial-and-moment interaction from e_N,y, "
            "or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic parallel flange channel (PFC) showing h_t, b_t, d_t, t_f, "
            "t_w, r_t, centroid C at distance C_y from the back of the web, shear "
            "centre S, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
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

    with document_section(id="governing-material", title="Governing yield strength"):
        governing_yield_strength: Annotated[
            float,
            symbol(
                id="f_ysec",
                glyph='f_{y,"sec"}',
                description="Governing nominal yield strength of section (minimum of web and flange)",
                unit="N/mm^2",
                comment="BS EN 1993-1-1 Cl. 3.2.1 / UK NA.2.4",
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
        web_class: Annotated[
            int,
            symbol(
                id="C_web",
                glyph='C_{"web"}',
                description="Internal web class in uniform compression (1 to 4; limits 33, 38, 42 epsilon)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = (
            1
            if profile["web_slenderness"] <= 33 * web_plate["epsilon"]
            else 2
            if profile["web_slenderness"] <= 38 * web_plate["epsilon"]
            else 3
            if profile["web_slenderness"] <= 42 * web_plate["epsilon"]
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_fl",
                glyph='C_{"fl"}',
                description="Outstand flange class in uniform compression (1 to 4; limits 9, 10, 14 epsilon)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = (
            1
            if profile["flange_slenderness"] <= 9 * flange_plate["epsilon"]
            else 2
            if profile["flange_slenderness"] <= 10 * flange_plate["epsilon"]
            else 3
            if profile["flange_slenderness"] <= 14 * flange_plate["epsilon"]
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Governing cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 5.5.2(6) / Table 5.2",
            ),
        ] = max(web_class, flange_class)

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator in pure compression (1 if both web and flange are Class 1, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator in pure compression (1 if governing class is 2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator in pure compression (1 if governing class is 3, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator in pure compression (1 if web or flange exceeds Class 3 limit, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat outstand width of one flange (b_t - t_w - r_t)",
                unit="mm",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = section_width - web_thickness - root_radius

        web_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_w",
                glyph='A_{"loss",w}',
                description="Ineffective area removed from the single internal web (c_w = d_t; 0 for Class 1 to 3)",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2) / Table 4.1",
            ),
        ] = (
            profile["depth_between_fillets"]
            * web_thickness
            * (1.0 - web_plate["reduction_factor"])
            if is_class_four == 1
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="b_loss_f",
                glyph='b_{"loss",f}',
                description="Ineffective strip width at each flange free tip (0 for Class 1 to 3)",
                unit="mm",
                comment="BS EN 1993-1-5 Table 4.2",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_plate["reduction_factor"])
            if is_class_four == 1
            else 0.0
        )

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_loss_f",
                glyph='A_{"loss",f}',
                description="Total ineffective area removed from the two outstand flanges (0 for Class 1 to 3)",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2) / Table 4.2; 2 outstands",
            ),
        ] = 2.0 * flange_ineffective_width * flange_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = (
            profile["cross_section_area"]
            - flange_ineffective_area
            - web_ineffective_area
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_A_reduction",
                glyph='Delta_{A,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = effective_area / profile["cross_section_area"]

        centroid_shift_y: Annotated[
            float,
            symbol(
                id="e_N_y",
                glyph="e_{N,y}",
                description="Centroid shift along y-axis, C_y,eff - C_y (positive toward flange tips; shifts z-z axis)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4)",
            ),
        ] = (
            (
                web_ineffective_area
                * (
                    profile["distance_to_centroid_in_the_y_y_axis"]
                    - web_thickness / 2.0
                )
                - flange_ineffective_area
                * (
                    section_width
                    - flange_ineffective_width / 2.0
                    - profile["distance_to_centroid_in_the_y_y_axis"]
                )
            )
            / effective_area
            if is_class_four == 1
            else 0.0
        )

        effective_centroid_y: Annotated[
            float,
            symbol(
                id="C_y_eff",
                glyph='C_{y,"eff"}',
                description="Effective centroid distance along y-axis from back of web",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4)",
            ),
        ] = profile["distance_to_centroid_in_the_y_y_axis"] + centroid_shift_y

    return {
        "governing_yield_strength": governing_yield_strength,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "web_epsilon": web_plate["epsilon"],
        "web_buckling_factor": web_plate["buckling_factor"],
        "web_plate_slenderness": web_plate["plate_slenderness"],
        "web_reduction_factor": web_plate["reduction_factor"],
        "flange_epsilon": flange_plate["epsilon"],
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
        "effective_centroid_y": effective_centroid_y,
        "centroid_shift_y": centroid_shift_y,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "distance_to_centroid_in_the_y_y_axis": profile[
            "distance_to_centroid_in_the_y_y_axis"
        ],
        "distance_to_centroid_in_the_z_z_axis": profile[
            "distance_to_centroid_in_the_z_z_axis"
        ],
        "web_slenderness": profile["web_slenderness"],
        "flange_slenderness": profile["flange_slenderness"],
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
    }
