"""Effective section properties in pure compression for a hot-rolled parallel flange channel (PFC)."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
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
        "keyOutputs": [
            "cross_section_area",
            "governing_yield_strength",
            "web_slenderness",
            "flange_slenderness",
            "section_class",
            "effective_area",
            "area_reduction_factor",
            "centroid_shift_y",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float,
        symbol(glyph="h_{t}", description="Section depth", unit="mm"),
        bounds(gt=0),
    ] = 430.0,
    section_width: Annotated[
        float,
        symbol(glyph="b_{t}", description="Section width", unit="mm"),
        bounds(gt=0),
    ] = 100.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Web thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 11.0,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{f}", description="Flange thickness", unit="mm"),
        bounds(gt=0, le=150.0),
    ] = 19.0,
    root_radius: Annotated[
        float,
        symbol(glyph="r_{t}", description="Root radius", unit="mm"),
        bounds(ge=0),
    ] = 15.0,
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2"),
        bounds(gt=0),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(glyph="nu_{t}", description="Poisson's ratio", unit=""),
        bounds(gt=-1.0, lt=0.5),
    ] = 0.3,
    density: Annotated[
        float,
        symbol(glyph="rho_{t}", description="Density", unit="kg/m^3"),
        bounds(gt=0),
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
) -> CalculationResults:
    assert section_depth > 2 * flange_thickness + 2 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
    )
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
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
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
            "Classifies a hot-rolled PFC and computes A_eff and e_N,z in "
            "uniform compression per BS EN 1993-1-1, BS EN 1993-1-5, and SCI P363.\n\n"
            "- Uses each element's f_y for ε (stricter on borderline webs than "
            "flange f_y) and exports minimum f_y,sec.\n"
            "- Reduces web and flanges above their Winter limits when Class 4 "
            "(Table 5.2, Cl. 4.4(2)).\n"
            "- Keeps root fillets and corner zones effective.\n"
            "- Takes e_N,z positive toward flange tips along y for "
            "N_Ed · e_N,z about z-z (Cl. 6.2.2.5(4)).\n"
            "- Excludes resistance, axial-bending interaction, and buckling."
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
                comment="BS EN 1993-1-1 Cl. 3.2.1 / UK NA.2.4; pair with A_eff for N_c,Rd (Cl. 6.2.4 Eq. (6.11))",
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
                glyph="δ_{c,1}",
                description="Class 1 indicator in pure compression (1 if both web and flange are Class 1, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph="δ_{c,2}",
                description="Class 2 indicator in pure compression (1 if governing class is 2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph="δ_{c,3}",
                description="Class 3 indicator in pure compression (1 if governing class is 3, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph="δ_{c,4}",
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
                comment="BS EN 1993-1-5 Cl. 4.4(2); pair with f_y,sec for N_c,Rd",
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
                comment="BS EN 1993-1-5 Cl. 4.4(2); retained ratio A_eff / A_t",
            ),
        ] = effective_area / profile["cross_section_area"]

        centroid_shift_y: Annotated[
            float,
            symbol(
                id="e_N_y",
                glyph="e_{N,z}",
                description="Shift of the z-z centroidal axis measured along the y-axis, C_y,eff - C_y (positive toward flange tips; induces ΔM_Ed,z = N_Ed · e_N,z)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.2.5(4) / Cl. 6.2.9.3(2) Eq. (6.44)",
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
