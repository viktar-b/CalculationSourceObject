"""Gross section properties for a hot-rolled equal leg angle (SCI P363)."""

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


@calculation(
    id="blue-book-equal-leg-angle",
    title="Blue Book: Equal leg angle properties",
    metadata={
        "ogFixture": "fixtures/og-cso/26-basic-section-properties-equal-leg-angles-wsw7b44ffe6.json",
        "ogSourceId": "wsw7b44ffe6",
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="equal-leg-angle", title="Equal leg angle section properties", root=True)
def calculate(
    side_length: Annotated[
        float, symbol(glyph="h_{t}", description="Side length", unit="mm")
    ] = 200.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Leg thickness", unit="mm")
    ] = 24.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{root}", description="Root radius", unit="mm")
    ] = 18.0,
    toe_radius: Annotated[
        float, symbol(glyph="r_{toe}", description="Toe radius", unit="mm")
    ] = 9.0,
    young_modulus: Annotated[
        float,
        symbol(
            glyph="E_{t}",
            description="Young's modulus",
            unit="N/mm^2",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(
            glyph="ν_{t}",
            description="Poisson's ratio",
            unit="",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
) -> CalculationResults:
    assert side_length > 0, "Side length h_t must be positive."
    assert thickness > 0, "Leg thickness t_t must be positive."
    assert thickness < side_length, "Leg thickness must be less than side length (t_t < h_t)."
    assert root_radius >= 0, "Root radius r_root must be non-negative."
    assert toe_radius >= 0, "Toe radius r_toe must be non-negative."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe ≤ t_t)."
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face (r_root + r_toe ≤ h_t − t_t)."
    assert young_modulus > 0, "Young's modulus E_t must be positive."
    assert (
        -1 < poisson_ratio < 0.5
    ), "Poisson's ratio must satisfy −1 < ν_t < 0.5."
    assert density > 0, "Density ρ_t must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for a hot-rolled equal leg angle to "
            "BS EN 10056-1, SCI P363 (Blue Book), and BS EN 1993-1-1. Default "
            "parameters represent L 200 × 200 × 24 (r_root = r_1 = 18 mm, "
            "r_toe = r_2 = 9 mm) when run standalone. Orthogonal centroidal axes "
            "y-y and z-z run parallel to the horizontal and vertical legs; by "
            "symmetry I_zz = I_yy, K_zz = K_yy, and S_zz = S_yy. Principal "
            "centroidal axes are u-u (major, along the 45° axis of symmetry "
            "through the heel) and v-v (minor, perpendicular to u-u). Symbol "
            "convention relative to EN 1993-1-1 / SCI P363: K denotes radius of "
            "gyration (i) and S denotes elastic section modulus (W_el) — not BS 5950 "
            "plastic modulus S. Legacy subscript xy is retained on I_xy and "
            "δ_xy,local for the product of area ∫y′z′ dA about centroidal axes "
            "y-y (+ right) and z-z (+ up), so I_uu = I_yy − I_xy and "
            "I_vv = I_yy + I_xy. Root-junction coefficient α_1 corresponds to "
            "SCI P363 α_3 for equal angles, and exact circular-spandrel local "
            "inertia factors are used for root and toe fillets. Elastic moduli use "
            "true extreme-fibre distances: h_t / √2 for S_uu and y_v,max (greater "
            "of heel distance c_t √2 and rounded inner-toe distance) for S_vv. "
            "Material properties E_t, ν_t, and G_t are included for reference only; "
            "all section properties are purely geometric. Does not establish "
            "structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic equal leg angle showing leg length h_t, thickness t_t, "
            "root radius r_root (r_1), toe radius r_toe (r_2), centroid C at "
            "distance c_t, orthogonal axes y-y and z-z, and principal axes "
            "u-u and v-v."
        ),
        alt=(
            "Schematic equal leg angle cross-section with sharp outer heel at "
            "bottom-left, equal legs of length h_t and thickness t_t, inner "
            "root fillet r_root, rounded inner toes r_toe, centroid C at distance "
            "c_t from both outer faces, horizontal axis y, vertical axis z, "
            "major principal axis u along the 45-degree symmetry line, and "
            "minor principal axis v perpendicular to u."
        ),
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(
                id="G_t",
                glyph="G_{t}",
                description="Shear modulus",
                unit="N/mm^2",
                comment="Reference only; unused in geometric formulas.",
            ),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(id="area-and-centroid", title="Area, mass and centroid"):
        web_area: Annotated[
            float,
            symbol(
                id="A_web",
                glyph="A_{web}",
                description="Vertical leg area excluding heel overlap",
                unit="mm^2",
            ),
        ] = (side_length - thickness) * thickness

        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Horizontal leg area including heel",
                unit="mm^2",
            ),
        ] = side_length * thickness

        toe_fillet_area: Annotated[
            float,
            symbol(
                id="A_toe_r",
                glyph="A_{toe,r}",
                description="Single toe rounding area (removed spandrel)",
                unit="mm^2",
            ),
        ] = -(toe_radius**2 * (1 - math.pi / 4))

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root_r",
                glyph="A_{root,r}",
                description="Root fillet area (added spandrel)",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1 - math.pi / 4)

        cross_section_area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Cross-sectional area",
                unit="mm^2",
            ),
        ] = flange_area + web_area + root_fillet_area + 2 * toe_fillet_area

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

        web_centroid_y: Annotated[
            float,
            symbol(
                id="y_web",
                glyph="y_{web}",
                description="Centroid distance of vertical leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness + (side_length - thickness) / 2

        flange_centroid_y: Annotated[
            float,
            symbol(
                id="y_flange",
                glyph="y_{flange}",
                description="Centroid distance of horizontal leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness / 2

        root_fillet_centroid_y: Annotated[
            float,
            symbol(
                id="y_root",
                glyph="y_{root}",
                description="Centroid distance of root fillet from bottom outer face",
                unit="mm",
            ),
        ] = (thickness + root_radius) - (2 * root_radius) / (3 * (4 - math.pi))

        web_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_w",
                glyph="y_{toe,w}",
                description="Centroid distance of vertical-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (side_length - toe_radius) + (2 * toe_radius) / (3 * (4 - math.pi))

        flange_toe_centroid_y: Annotated[
            float,
            symbol(
                id="y_toe_f",
                glyph="y_{toe,f}",
                description="Centroid distance of horizontal-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (thickness - toe_radius) + (2 * toe_radius) / (3 * (4 - math.pi))

        centroid_distance: Annotated[
            float,
            symbol(
                id="c_t",
                glyph="c_{t}",
                description="Distance to centroid from outer leg backs",
                unit="mm",
            ),
        ] = (
            web_area * web_centroid_y
            + flange_area * flange_centroid_y
            + root_fillet_area * root_fillet_centroid_y
            + toe_fillet_area * web_toe_centroid_y
            + toe_fillet_area * flange_toe_centroid_y
        ) / cross_section_area

    with document_section(
        id="inertia-and-moduli", title="Second moments of area and moduli"
    ):
        second_moment_yy_rectangular: Annotated[
            float,
            symbol(
                id="I_yy_wf",
                glyph="I_{yy,w,f}",
                description="Rectangular leg contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            web_area * (side_length - thickness) ** 2 / 12
            + web_area * (web_centroid_y - centroid_distance) ** 2
            + flange_area * thickness**2 / 12
            + flange_area * (flange_centroid_y - centroid_distance) ** 2
        )

        spandrel_second_moment_factor: Annotated[
            float,
            symbol(
                id="gamma_yy_local",
                glyph="gamma_{yy,local}",
                description="Centroidal second-moment factor for a circular spandrel",
                unit="",
            ),
        ] = 1 / 3 - math.pi / 16 - 1 / (9 * (4 - math.pi))

        second_moment_yy_root: Annotated[
            float,
            symbol(
                id="I_yy_root",
                glyph="I_{yy,root}",
                description="Root fillet contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_y - centroid_distance
        ) ** 2

        second_moment_yy_toes: Annotated[
            float,
            symbol(
                id="I_yy_toes",
                glyph="I_{yy,toes}",
                description="Toe rounding contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            -2 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_y - centroid_distance) ** 2
            + toe_fillet_area * (web_toe_centroid_y - centroid_distance) ** 2
        )

        second_moment_of_area_yy: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about y-y axis (equals z-z by symmetry)",
                unit="mm^4",
            ),
        ] = second_moment_yy_rectangular + second_moment_yy_root + second_moment_yy_toes

        product_of_area_flange: Annotated[
            float,
            symbol(
                id="I_xy_flange",
                glyph="I_{xy,flange}",
                description="Horizontal leg contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            flange_area
            * (flange_centroid_y - centroid_distance)
            * (side_length / 2 - centroid_distance)
        )

        product_of_area_web: Annotated[
            float,
            symbol(
                id="I_xy_web",
                glyph="I_{xy,web}",
                description="Vertical leg contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            web_area
            * (web_centroid_y - centroid_distance)
            * (thickness / 2 - centroid_distance)
        )

        spandrel_product_of_area_factor: Annotated[
            float,
            symbol(
                id="delta_xy_local",
                glyph="delta_{xy,local}",
                description="Centroidal product-of-area factor for a circular spandrel",
                unit="",
                comment="Sign convention: ∫y′z′ dA (+y right, +z up from centroid).",
            ),
        ] = 1 / 8 - 1 / (9 * (4 - math.pi))

        product_of_area_root: Annotated[
            float,
            symbol(
                id="I_xy_root",
                glyph="I_{xy,root}",
                description="Root fillet contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            root_fillet_area * (root_fillet_centroid_y - centroid_distance) ** 2
            + spandrel_product_of_area_factor * root_radius**4
        )

        product_of_area_toes: Annotated[
            float,
            symbol(
                id="I_xy_toes",
                glyph="I_{xy,toes}",
                description="Toe rounding contribution to product of area",
                unit="mm^4",
            ),
        ] = 2 * (
            toe_fillet_area
            * (flange_toe_centroid_y - centroid_distance)
            * (web_toe_centroid_y - centroid_distance)
            - spandrel_product_of_area_factor * toe_radius**4
        )

        product_of_area_xy: Annotated[
            float,
            symbol(
                id="I_xy",
                glyph="I_{xy}",
                description="Product of area about orthogonal centroidal axes y-y and z-z",
                unit="mm^4",
                comment="Legacy xy subscript for y-z axes; sign convention ∫y′z′ dA (+y right, +z up).",
            ),
        ] = (
            product_of_area_flange
            + product_of_area_web
            + product_of_area_root
            + product_of_area_toes
        )

        second_moment_of_area_uu: Annotated[
            float,
            symbol(
                id="I_uu",
                glyph='I_{"uu"}',
                description="Second moment of area about major principal axis u-u",
                unit="mm^4",
            ),
        ] = second_moment_of_area_yy - product_of_area_xy

        second_moment_of_area_vv: Annotated[
            float,
            symbol(
                id="I_vv",
                glyph='I_{"vv"}',
                description="Second moment of area about minor principal axis v-v",
                unit="mm^4",
            ),
        ] = second_moment_of_area_yy + product_of_area_xy

        radius_of_gyration_yy: Annotated[
            float,
            symbol(
                id="K_yy",
                glyph="K_{yy}",
                description="Radius of gyration about y-y axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_yy / cross_section_area)

        radius_of_gyration_uu: Annotated[
            float,
            symbol(
                id="K_uu",
                glyph='K_{"uu"}',
                description="Radius of gyration about major principal axis u-u",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_uu / cross_section_area)

        radius_of_gyration_vv: Annotated[
            float,
            symbol(
                id="K_vv",
                glyph='K_{"vv"}',
                description="Radius of gyration about minor principal axis v-v",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_vv / cross_section_area)

        elastic_section_modulus_yy: Annotated[
            float,
            symbol(
                id="S_yy",
                glyph="S_{yy}",
                description="Elastic section modulus about y-y axis (to toe)",
                unit="mm^3",
            ),
        ] = second_moment_of_area_yy / (side_length - centroid_distance)

        elastic_section_modulus_uu: Annotated[
            float,
            symbol(
                id="S_uu",
                glyph='S_{"uu"}',
                description="Elastic section modulus about major principal axis u-u",
                unit="mm^3",
            ),
        ] = second_moment_of_area_uu / (side_length / math.sqrt(2))

        extreme_fibre_distance_vv: Annotated[
            float,
            symbol(
                id="y_v_max",
                glyph="y_{v,max}",
                description="Maximum extreme-fibre distance from minor principal axis v-v",
                unit="mm",
            ),
        ] = max(
            centroid_distance * math.sqrt(2),
            (
                side_length
                + thickness
                - toe_radius * (2 - math.sqrt(2))
                - 2 * centroid_distance
            )
            / math.sqrt(2),
        )

        elastic_section_modulus_vv: Annotated[
            float,
            symbol(
                id="S_vv",
                glyph='S_{"vv"}',
                description="Elastic section modulus about minor principal axis v-v (minimum)",
                unit="mm^3",
            ),
        ] = second_moment_of_area_vv / extreme_fibre_distance_vv

    with document_section(
        id="torsion-and-buckling", title="Torsional and buckling properties"
    ):
        torsion_geometric_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="alpha_{1}",
                description="Root-junction torsional coefficient",
                unit="",
                comment="Corresponds to SCI P363 α_3 for equal angles.",
            ),
        ] = 0.0768 + 0.0479 * root_radius / thickness

        torsion_inscribed_diameter: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Diameter of largest inscribed circle at root",
                unit="mm",
            ),
        ] = 2 * (
            (3 * root_radius + 2 * thickness)
            - (2 * root_radius + thickness) * math.sqrt(2)
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant",
                unit="mm^4",
            ),
        ] = (
            side_length * thickness**3 / 3
            + (side_length - thickness) * thickness**3 / 3
            + torsion_geometric_coefficient * torsion_inscribed_diameter**4
            - 0.21 * thickness**4
        )

        buckling_geometric_constant: Annotated[
            float,
            symbol(
                id="g",
                glyph="g",
                description="Buckling geometric constant",
                unit="",
            ),
        ] = math.sqrt(1 - second_moment_of_area_vv / second_moment_of_area_uu)

        equivalent_slenderness_coefficient: Annotated[
            float,
            symbol(
                id="phi_alpha",
                glyph="φ_{a}",
                description="Equivalent slenderness coefficient",
                unit="",
            ),
        ] = (
            elastic_section_modulus_uu * buckling_geometric_constant
        ) / math.sqrt(cross_section_area * torsional_constant)

    return {
        "shear_modulus": shear_modulus,
        "web_area": web_area,
        "flange_area": flange_area,
        "toe_fillet_area": toe_fillet_area,
        "root_fillet_area": root_fillet_area,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "web_centroid_y": web_centroid_y,
        "flange_centroid_y": flange_centroid_y,
        "root_fillet_centroid_y": root_fillet_centroid_y,
        "web_toe_centroid_y": web_toe_centroid_y,
        "flange_toe_centroid_y": flange_toe_centroid_y,
        "centroid_distance": centroid_distance,
        "second_moment_yy_rectangular": second_moment_yy_rectangular,
        "spandrel_second_moment_factor": spandrel_second_moment_factor,
        "second_moment_yy_root": second_moment_yy_root,
        "second_moment_yy_toes": second_moment_yy_toes,
        "second_moment_of_area_yy": second_moment_of_area_yy,
        "product_of_area_flange": product_of_area_flange,
        "product_of_area_web": product_of_area_web,
        "spandrel_product_of_area_factor": spandrel_product_of_area_factor,
        "product_of_area_root": product_of_area_root,
        "product_of_area_toes": product_of_area_toes,
        "product_of_area_xy": product_of_area_xy,
        "second_moment_of_area_uu": second_moment_of_area_uu,
        "second_moment_of_area_vv": second_moment_of_area_vv,
        "radius_of_gyration_yy": radius_of_gyration_yy,
        "radius_of_gyration_uu": radius_of_gyration_uu,
        "radius_of_gyration_vv": radius_of_gyration_vv,
        "elastic_section_modulus_yy": elastic_section_modulus_yy,
        "elastic_section_modulus_uu": elastic_section_modulus_uu,
        "extreme_fibre_distance_vv": extreme_fibre_distance_vv,
        "elastic_section_modulus_vv": elastic_section_modulus_vv,
        "torsion_geometric_coefficient": torsion_geometric_coefficient,
        "torsion_inscribed_diameter": torsion_inscribed_diameter,
        "torsional_constant": torsional_constant,
        "buckling_geometric_constant": buckling_geometric_constant,
        "equivalent_slenderness_coefficient": equivalent_slenderness_coefficient,
    }
