"""Gross section properties for a hot-rolled equal leg angle."""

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

from standards.en1993.gen1.cen.clauses.material.constants import STEEL_DENSITY

from .inputs import (
    LegThickness,
    RootRadius,
    SideLength,
    ToeRadius,
)


@calculation(
    id="en1993-equal-leg-angle",
    title="EN 1993: Equal leg angle properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10056-1",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_u",
            "second_moment_v",
        ],
    },
)
@section(id="equal-leg-angle", title="Equal leg angle section properties", root=True)
def calculate(
    side_length: SideLength = 200.0,
    thickness: LegThickness = 24.0,
    root_radius: RootRadius = 18.0,
    toe_radius: ToeRadius = 9.0,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length (t_t < h_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face (r_root + r_toe <= h_t - t_t)."

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Equal leg angle with axes y-y and z-z parallel to the legs, major "
            "axis u-u (45° through heel), and minor axis v-v. Point C marks "
            "the centroid, with r_root = r_1 and r_toe = r_2."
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

    text(
        id="scope",
        content=(
            "- Hot-rolled equal leg angle with sharp outer heel, inner root fillet r_root, and rounded toes r_toe.\n"
            "- Includes exact circular spandrel self-inertia for fillets and governing heel or rounded-toe distance for W_el,v.\n"
            "- Uses El Darwish & Johnston (1965) α_1 for St Venant torsion I_T; shear area A_v,z equals single leg h_t · t_t."
        ),
    )

    with document_section(id="area-and-centroid", title="Area, mass, shear area and centroid"):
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
        ] = -(toe_radius**2 * (1.0 - math.pi / 4.0))

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_root_r",
                glyph="A_{root,r}",
                description="Root fillet area (added spandrel)",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1.0 - math.pi / 4.0)

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = flange_area + web_area + root_fillet_area + 2.0 * toe_fillet_area

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per unit length",
                unit="m^2/m",
            ),
        ] = (
            4.0 * side_length
            - (2.0 - math.pi / 2.0) * root_radius
            - (4.0 - math.pi) * toe_radius
        ) / 1000.0

        surface_area_per_tonne: Annotated[
            float,
            symbol(
                id="A_m_t",
                glyph="A_{m,t}",
                description="Surface area per tonne of steel",
                unit="m^2/t",
                comment="Factor 1000 converts kg/m to t/m",
            ),
        ] = 1000.0 * surface_area_per_metre / mass_per_metre

        leg_slenderness_ratio: Annotated[
            float,
            symbol(
                id="h_t_t_t",
                glyph="h_{t}/t_{t}",
                description="Full leg width-to-thickness ratio",
                unit="",
            ),
        ] = side_length / thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Nominal leg shear area parallel to z-z (h_t · t_t)",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3) omits rolled angles; single-leg gross area used",
            ),
        ] = side_length * thickness

        web_centroid_z: Annotated[
            float,
            symbol(
                id="z_web",
                glyph="z_{web}",
                description="Centroid distance of vertical leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness + (side_length - thickness) / 2.0

        flange_centroid_z: Annotated[
            float,
            symbol(
                id="z_flange",
                glyph="z_{flange}",
                description="Centroid distance of horizontal leg from bottom outer face",
                unit="mm",
            ),
        ] = thickness / 2.0

        root_fillet_centroid_z: Annotated[
            float,
            symbol(
                id="z_root",
                glyph="z_{root}",
                description="Centroid distance of root fillet from bottom outer face",
                unit="mm",
            ),
        ] = (thickness + root_radius) - (2.0 * root_radius) / (3.0 * (4.0 - math.pi))

        web_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_w",
                glyph="z_{toe,w}",
                description="Centroid distance of vertical-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (side_length - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        flange_toe_centroid_z: Annotated[
            float,
            symbol(
                id="z_toe_f",
                glyph="z_{toe,f}",
                description="Centroid distance of horizontal-leg toe spandrel from bottom outer face",
                unit="mm",
            ),
        ] = (thickness - toe_radius) + (2.0 * toe_radius) / (3.0 * (4.0 - math.pi))

        centroid_distance: Annotated[
            float,
            symbol(
                id="c_t",
                glyph="c_{t}",
                description="Distance to centroid from outer leg backs",
                unit="mm",
            ),
        ] = (
            web_area * web_centroid_z
            + flange_area * flange_centroid_z
            + root_fillet_area * root_fillet_centroid_z
            + toe_fillet_area * web_toe_centroid_z
            + toe_fillet_area * flange_toe_centroid_z
        ) / area

    with document_section(
        id="inertia-and-moduli", title="Second moments of area and moduli"
    ):
        second_moment_y_rectangular: Annotated[
            float,
            symbol(
                id="I_y_wf",
                glyph="I_{y,w,f}",
                description="Rectangular leg contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            web_area * (side_length - thickness) ** 2 / 12.0
            + web_area * (web_centroid_z - centroid_distance) ** 2
            + flange_area * thickness**2 / 12.0
            + flange_area * (flange_centroid_z - centroid_distance) ** 2
        )

        spandrel_second_moment_factor: Annotated[
            float,
            symbol(
                id="gamma_sp",
                glyph="γ_{sp}",
                description="Centroidal second-moment factor for a circular spandrel",
                unit="",
            ),
        ] = 1.0 / 3.0 - math.pi / 16.0 - 1.0 / (9.0 * (4.0 - math.pi))

        second_moment_y_root: Annotated[
            float,
            symbol(
                id="I_y_root",
                glyph="I_{y,root}",
                description="Root fillet contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = spandrel_second_moment_factor * root_radius**4 + root_fillet_area * (
            root_fillet_centroid_z - centroid_distance
        ) ** 2

        second_moment_y_toes: Annotated[
            float,
            symbol(
                id="I_y_toes",
                glyph="I_{y,toes}",
                description="Toe rounding contribution to second moment of area about y-y",
                unit="mm^4",
            ),
        ] = (
            -2.0 * spandrel_second_moment_factor * toe_radius**4
            + toe_fillet_area * (flange_toe_centroid_z - centroid_distance) ** 2
            + toe_fillet_area * (web_toe_centroid_z - centroid_distance) ** 2
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-y axis (equals z-z by symmetry)",
                unit="mm^4",
            ),
        ] = second_moment_y_rectangular + second_moment_y_root + second_moment_y_toes

        product_of_area_flange: Annotated[
            float,
            symbol(
                id="I_yz_flange",
                glyph="I_{yz,fl}",
                description="Horizontal leg contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            flange_area
            * (flange_centroid_z - centroid_distance)
            * (side_length / 2.0 - centroid_distance)
        )

        product_of_area_web: Annotated[
            float,
            symbol(
                id="I_yz_web",
                glyph="I_{yz,w}",
                description="Vertical leg contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            web_area
            * (web_centroid_z - centroid_distance)
            * (thickness / 2.0 - centroid_distance)
        )

        spandrel_product_of_area_factor: Annotated[
            float,
            symbol(
                id="delta_sp",
                glyph="δ_{sp}",
                description="Centroidal product-of-area factor for a circular spandrel",
                unit="",
                comment="Sign convention: integral y' z' dA (+y right, +z up from centroid)",
            ),
        ] = 1.0 / 8.0 - 1.0 / (9.0 * (4.0 - math.pi))

        product_of_area_root: Annotated[
            float,
            symbol(
                id="I_yz_root",
                glyph="I_{yz,r}",
                description="Root fillet contribution to product of area",
                unit="mm^4",
            ),
        ] = (
            root_fillet_area * (root_fillet_centroid_z - centroid_distance) ** 2
            + spandrel_product_of_area_factor * root_radius**4
        )

        product_of_area_toes: Annotated[
            float,
            symbol(
                id="I_yz_toes",
                glyph="I_{yz,toe}",
                description="Toe rounding contribution to product of area",
                unit="mm^4",
            ),
        ] = 2.0 * (
            toe_fillet_area
            * (flange_toe_centroid_z - centroid_distance)
            * (web_toe_centroid_z - centroid_distance)
            - spandrel_product_of_area_factor * toe_radius**4
        )

        product_of_area_yz: Annotated[
            float,
            symbol(
                id="I_yz",
                glyph="I_{yz}",
                description="Product of area about orthogonal centroidal axes y-y and z-z",
                unit="mm^4",
            ),
        ] = (
            product_of_area_flange
            + product_of_area_web
            + product_of_area_root
            + product_of_area_toes
        )

        second_moment_u: Annotated[
            float,
            symbol(
                id="I_u",
                glyph="I_{u}",
                description="Second moment of area about major principal axis u-u",
                unit="mm^4",
            ),
        ] = second_moment_y - product_of_area_yz

        second_moment_v: Annotated[
            float,
            symbol(
                id="I_v",
                glyph="I_{v}",
                description="Second moment of area about minor principal axis v-v",
                unit="mm^4",
            ),
        ] = second_moment_y + product_of_area_yz

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about y-y axis (equals z-z)",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_u: Annotated[
            float,
            symbol(
                id="i_u",
                glyph="i_{u}",
                description="Radius of gyration about major principal axis u-u",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_u / area)

        radius_of_gyration_v: Annotated[
            float,
            symbol(
                id="i_v",
                glyph="i_{v}",
                description="Radius of gyration about minor principal axis v-v",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_v / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about y-y axis (to toe)",
                unit="mm^3",
            ),
        ] = second_moment_y / (side_length - centroid_distance)

        elastic_modulus_u: Annotated[
            float,
            symbol(
                id="W_el_u",
                glyph="W_{el,u}",
                description="Elastic section modulus about major principal axis u-u",
                unit="mm^3",
            ),
        ] = second_moment_u / (side_length / math.sqrt(2.0))

        extreme_fibre_distance_v: Annotated[
            float,
            symbol(
                id="v_max",
                glyph="v_{max}",
                description="Maximum extreme-fibre distance from minor principal axis v-v",
                unit="mm",
            ),
        ] = max(
            centroid_distance * math.sqrt(2.0),
            (
                side_length
                + thickness
                - toe_radius * (2.0 - math.sqrt(2.0))
                - 2.0 * centroid_distance
            )
            / math.sqrt(2.0),
        )

        elastic_modulus_v: Annotated[
            float,
            symbol(
                id="W_el_v",
                glyph="W_{el,v}",
                description="Minimum elastic section modulus about minor principal axis v-v",
                unit="mm^3",
            ),
        ] = second_moment_v / extreme_fibre_distance_v

    with document_section(id="torsion", title="Torsional constant"):
        torsion_junction_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="α_{1}",
                description="Root-junction torsional coefficient",
                unit="",
                comment="El Darwish & Johnston (1965)",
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
        ] = 2.0 * (
            (3.0 * root_radius + 2.0 * thickness)
            - (2.0 * root_radius + thickness) * math.sqrt(2.0)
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
            side_length * thickness**3 / 3.0
            + (side_length - thickness) * thickness**3 / 3.0
            + torsion_junction_coefficient * torsion_inscribed_diameter**4
            - 0.21 * thickness**4
        )

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "centroid_distance": centroid_distance,
        "leg_slenderness_ratio": leg_slenderness_ratio,
        "second_moment_y": second_moment_y,
        "product_of_area_yz": product_of_area_yz,
        "second_moment_u": second_moment_u,
        "second_moment_v": second_moment_v,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_u": radius_of_gyration_u,
        "radius_of_gyration_v": radius_of_gyration_v,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_u": elastic_modulus_u,
        "elastic_modulus_v": elastic_modulus_v,
        "torsional_constant": torsional_constant,
        "shear_area_z": shear_area_z,
    }
