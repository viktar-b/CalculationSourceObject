"""Effective section properties for a structural tee split from a rolled I-section in pure compression."""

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
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.blue_book.sections.tee_split_from_i.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-tee-split-from-i-effective-compression",
    title="Blue Book: Tee split from I-section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/36-pure-compression-effective-section-properties-hot-formed-tees-split-from-I-section-wsw4cfbd74c.json",
        "ogSourceId": "wsw4cfbd74c",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / SCI P363",
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 253.0,
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 338.9,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.7,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 16.2,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.2,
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
    text(
        id="scope",
        content=(
            "Cross-section classification and effective section properties in "
            "uniform pure compression (psi = 1.0) for a parallel-flange rolled "
            "structural tee split from an I- or H-section, per BS EN 1993-1-1 "
            "Table 5.2 (sheet 2 of 3), BS EN 1993-1-5 Cl. 4.4(2) and Table 4.2, "
            "and SCI P363, based on fixture #36 (wsw4cfbd74c). Default dimensions "
            "(b_t = 253 mm, h_t = 338.9 mm, t_w = 11.7 mm, t_f = 16.2 mm, "
            "r_t = 15.2 mm) correspond to a T 254 x 343 x 63 split from a "
            "UKB 686 x 254 x 125 (fixture #36's subheading mislabelled it as "
            "split from a UC). "
            "Both the two flange outstands (c_f = (b_t - t_w) / 2 - r_t) and the "
            "single stem (web) outstand (c_w = h_t, matching the rolled tee "
            "diagram in BS EN 1993-1-1 Table 5.2 sheet 2, fixture #28, and "
            "fixture #36) are classified and reduced as unstiffened outstand "
            "compression elements (Class 1 <= 9 epsilon, Class 2 <= 10 epsilon, "
            "Class 3 <= 14 epsilon, k_sigma = 0.43 for psi = 1.0, each using its "
            "own element yield strength). When Class 4, A_eff deducts ineffective "
            "strips from both free flange tips and the free stem toe: "
            "A_eff = A_t - c_w * t_w * (1 - rho_w) - 2 * c_f * t_f * (1 - rho_f). "
            "Using the full depth c_w = h_t is conservative relative to the clear "
            "flat stem width h_t - t_f - r_t under BS EN 1993-1-5 Cl. 4.4 because "
            "it also reduces the flange-junction overlap t_f and fillet length r_t; "
            "the t_f * t_w overlap cancels algebraically in A_t, so A_eff > 0 for "
            "all valid geometries. Class 1 to 3 sections retain the full gross "
            "area A_t even in the narrow band 13.93 epsilon < c/t <= 14 epsilon "
            "(between the Winter limit lambda_p = 0.748 and the Class 3 limit). "
            "Because a rolled tee is monosymmetric about z-z, asymmetric stem "
            "reduction in a Class 4 section shifts the effective centroid from "
            "C_y to C_{y,eff} by e_{N,z} = C_y - C_{y,eff} (positive toward the "
            "outer flange face), inducing an additional bending moment "
            "N_Ed * e_{N,z} about axis y-y under BS EN 1993-1-1 Cl. 6.2.4 and "
            "Cl. 6.3.3. "
            "Intentional differences versus fixture #36: "
            "(1) gross section properties compose steel/blue_book/sections/tee_split_from_i "
            "(which inherits the four geometric fixes from fixture #28: exact "
            "concave fillet spandrel centroidal inertia I_{r,0}, both fillets "
            "2*I_root in I_yy, missing root-fillet parallel-axis terms in I_zz, "
            "and shear-centre-to-toe depth h_s = h_t - t_f/2 in U_t and X_t, plus "
            "corrected units/descriptions; A_t, m_m, c_w/t_w, c_f/t_f, C_y, and "
            "z_0 are unchanged, and U_t requires I_yy > I_zz); "
            "(2) replaced the inline yield-strength ladder (which hardcoded "
            "f_{y,420} = 420 N/mm^2 without thickness stepping, returned -1 for "
            "unknown grades, and left f_{y,fl} and f_{y,section} unitless) with "
            "shared/en1993/material/yield_strength across EN 10025-2/-3/-4; "
            "(3) replaced boolean flags isClassOne..isClassFour with mutually "
            "exclusive int indicators (0 or 1) plus integer section_class (1 to 4), "
            "and enforced rho <= 1.0 inside shared/en1993/plates/outstand_element "
            "instead of emitting checkWeb/checkFlange booleans; "
            "(4) added explicit outstand widths, ineffective strip areas, "
            "effective centroid C_{y,eff}, and centroid shift e_{N,z} (not "
            "computed in fixture #36; for extreme stem slenderness where "
            "h_t * rho_w < t_f + r_t, the removed strip boundary enters the "
            "fillet/flange-junction zone); and "
            "(5) restored missing descriptions/units and normalized dimensionless "
            "units from '-' to ''. "
            "Effective section properties only; does not establish compression "
            "resistance, combined axial-bending capacity for N_Ed * e_{N,z}, "
            "buckling capacity, or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic tee split from an I-section showing b_t, h_t, t_f, t_w, "
            "root fillets r_t, centroid C at distance C_y from the outer flange "
            "face, and EN 1993-1-1 axes y-y and z-z."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )

    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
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
                id="f_y_section",
                glyph='f_{y,"section"}',
                description="Governing nominal yield strength of section",
                unit="N/mm^2",
            ),
        ] = min(web_material["yield_strength"], flange_material["yield_strength"])

    web_plate = outstand_plate_reduction(
        slenderness_ratio=profile["web_local_buckling_ratio"],
        yield_strength=web_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )
    flange_plate = outstand_plate_reduction(
        slenderness_ratio=profile["flange_local_buckling_ratio"],
        yield_strength=flange_material["yield_strength"],
        stress_ratio=1.0,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Governing cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = (
            4
            if (
                profile["web_local_buckling_ratio"] > 14.0 * web_plate["epsilon"]
                or profile["flange_local_buckling_ratio"]
                > 14.0 * flange_plate["epsilon"]
            )
            else 3
            if (
                profile["web_local_buckling_ratio"] > 10.0 * web_plate["epsilon"]
                or profile["flange_local_buckling_ratio"]
                > 10.0 * flange_plate["epsilon"]
            )
            else 2
            if (
                profile["web_local_buckling_ratio"] > 9.0 * web_plate["epsilon"]
                or profile["flange_local_buckling_ratio"]
                > 9.0 * flange_plate["epsilon"]
            )
            else 1
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator (1 if both stem and flange satisfy c/t <= 9 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (1 if governing element lies in 9 epsilon < c/t <= 10 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if governing element lies in 10 epsilon < c/t <= 14 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if stem or flange exceeds 14 epsilon, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(
        id="effective-properties", title="Effective area and centroid shift"
    ):
        web_outstand_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Stem (web) outstand width (full tee depth h_t for rolled tee)",
                unit="mm",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = section_depth

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Single flange outstand width clear of web and root fillet",
                unit="mm",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = (section_breadth - web_thickness) / 2.0 - root_radius

        web_ineffective_width: Annotated[
            float,
            symbol(
                id="c_w_ineff",
                glyph='c_{w,"ineff"}',
                description="Ineffective stem width removed at free toe when Class 4",
                unit="mm",
                comment="BS EN 1993-1-5 Table 4.2",
            ),
        ] = (
            web_outstand_width * (1.0 - web_plate["reduction_factor"])
            if is_class_four == 1
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="c_f_ineff",
                glyph='c_{f,"ineff"}',
                description="Ineffective width removed at each free flange tip when Class 4",
                unit="mm",
                comment="BS EN 1993-1-5 Table 4.2",
            ),
        ] = (
            flange_outstand_width * (1.0 - flange_plate["reduction_factor"])
            if is_class_four == 1
            else 0.0
        )

        web_ineffective_area: Annotated[
            float,
            symbol(
                id="A_w_loss",
                glyph='A_{w,"loss"}',
                description="Ineffective stem area deducted when Class 4",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
            ),
        ] = web_ineffective_width * web_thickness

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_f_loss",
                glyph='A_{f,"loss"}',
                description="Combined ineffective area deducted from both flange outstands when Class 4",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2)",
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
            - web_ineffective_area
            - flange_ineffective_area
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

        web_ineffective_centroid_distance: Annotated[
            float,
            symbol(
                id="y_w_loss",
                glyph='y_{w,"loss"}',
                description="Distance from outer flange face to centroid of removed stem strip (equals h_t if unreduced)",
                unit="mm",
                comment="BS EN 1993-1-5 Table 4.2",
            ),
        ] = section_depth - web_ineffective_width / 2.0

        effective_centroid_distance_from_flange: Annotated[
            float,
            symbol(
                id="C_y_eff",
                glyph='C_{y,"eff"}',
                description="Distance from outer face of flange to centroid of effective cross-section along z-z",
                unit="mm",
                comment="BS EN 1993-1-5 Cl. 4.4 / Table 4.2",
            ),
        ] = (
            (
                profile["cross_section_area"] * profile["centroid_distance_from_flange"]
                - web_ineffective_area * web_ineffective_centroid_distance
                - flange_ineffective_area * (flange_thickness / 2.0)
            )
            / effective_area
            if is_class_four == 1
            else profile["centroid_distance_from_flange"]
        )

        centroid_shift_z: Annotated[
            float,
            symbol(
                id="e_Nz",
                glyph="e_{N,z}",
                description="Effective centroid shift along z-z relative to gross centroid (positive toward outer flange face)",
                unit="mm",
                comment="BS EN 1993-1-1 Cl. 6.2.4 / 6.3.3",
            ),
        ] = (
            profile["centroid_distance_from_flange"]
            - effective_centroid_distance_from_flange
        )

    return {
        "governing_yield_strength": governing_yield_strength,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "web_epsilon": web_plate["epsilon"],
        "flange_epsilon": flange_plate["epsilon"],
        "web_buckling_factor": web_plate["buckling_factor"],
        "flange_buckling_factor": flange_plate["buckling_factor"],
        "web_plate_slenderness": web_plate["plate_slenderness"],
        "flange_plate_slenderness": flange_plate["plate_slenderness"],
        "web_reduction_factor": web_plate["reduction_factor"],
        "flange_reduction_factor": flange_plate["reduction_factor"],
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "effective_centroid_distance_from_flange": effective_centroid_distance_from_flange,
        "centroid_shift_z": centroid_shift_z,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "web_local_buckling_ratio": profile["web_local_buckling_ratio"],
        "flange_local_buckling_ratio": profile["flange_local_buckling_ratio"],
        "centroid_distance_from_flange": profile["centroid_distance_from_flange"],
        "centroid_to_shear_centre_distance": profile[
            "centroid_to_shear_centre_distance"
        ],
        "second_moment_of_area_about_y_axis": profile[
            "second_moment_of_area_about_y_axis"
        ],
        "second_moment_of_area_about_z_axis": profile[
            "second_moment_of_area_about_z_axis"
        ],
        "radius_of_gyration_about_y_axis": profile["radius_of_gyration_about_y_axis"],
        "radius_of_gyration_about_z_axis": profile["radius_of_gyration_about_z_axis"],
        "warping_constant": profile["warping_constant"],
        "torsional_constant": profile["torsional_constant"],
    }
