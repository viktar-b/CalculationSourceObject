"""Section properties for a solid elliptical cross-section."""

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
    id="ellipse-section-properties",
    title="Ellipse section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/07-basic-section-properties-ellipse-wsw30884d59.json",
        "ogSourceId": "wsw30884d59",
    },
)
@section(id="ellipse", title="Solid elliptical section", root=True)
def calculate(
    major_axis_diameter: Annotated[
        float,
        symbol(
            glyph="a_{t}", description="Horizontal (x-axis) diameter", unit="mm"
        ),
    ] = 10.0,
    minor_axis_diameter: Annotated[
        float,
        symbol(
            glyph="b_{t}", description="Vertical (y-axis) diameter", unit="mm"
        ),
    ] = 5.0,
) -> CalculationResults:
    assert major_axis_diameter > 0, "Major axis diameter must be positive"
    assert minor_axis_diameter > 0, "Minor axis diameter must be positive"
    text(
        id="scope",
        content=(
            "Geometric properties of a solid elliptical cross-section defined by full "
            "axis diameters a_t along the x-axis and b_t along the y-axis (twice the "
            "semi-axes), valid for any positive a_t and b_t (a_t >= b_t is not "
            "enforced). Axes x and y pass through the centroid C and out-of-plane "
            "axis z passes through C; reference axes x_1 and y_1 are tangent to the "
            "bottom and left edges, meeting at the bounding-box vertex for z_1. "
            "Perimeter P_t uses Ramanujan's first approximation (within 0.0003% at "
            "a_t / b_t = 2; approaches -0.42% in the slender limit). J_z and J_z1 are "
            "geometric polar moments of inertia (I_x + I_y and I_x1 + I_y1), not the "
            "Saint-Venant torsion constant. Geometric properties only; does not "
            "establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Solid elliptical cross-section showing full axis diameters a_t and b_t and centroidal/tangent reference axes.",
        alt="Solid elliptical cross-section with horizontal diameter a_t, vertical diameter b_t, centroid C, centroidal axes x and y, tangent axes x_1 and y_1, and bounding-box vertex z_1.",
    )

    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = math.pi / 4.0 * major_axis_diameter * minor_axis_diameter
    perimeter: Annotated[
        float,
        symbol(id="P_t", glyph="P_{t}", description="Perimeter (approx.)", unit="mm"),
    ] = (
        math.pi
        / 2.0
        * (
            3.0 * (major_axis_diameter + minor_axis_diameter)
            - math.sqrt(
                (3.0 * major_axis_diameter + minor_axis_diameter)
                * (major_axis_diameter + 3.0 * minor_axis_diameter)
            )
        )
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = major_axis_diameter / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = minor_axis_diameter / 2.0

    with document_section(id="inertia", title="Second moments of area and moduli"):
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = math.pi * major_axis_diameter * minor_axis_diameter**3 / 64.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = math.pi * major_axis_diameter**3 * minor_axis_diameter / 64.0
        polar_moment_z: Annotated[
            float,
            symbol(
                id="J_z",
                glyph="J_{z}",
                description="Polar moment of inertia about centre",
                unit="mm^4",
            ),
        ] = second_moment_x + second_moment_y
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = second_moment_x + area * centroid_y**2
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = second_moment_y + area * centroid_x**2
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar moment of inertia about bounding-box vertex (z1-axis)",
                unit="mm^4",
            ),
        ] = second_moment_x1 + second_moment_y1
        radius_gyration_x: Annotated[
            float,
            symbol(
                id="K_x",
                glyph="K_{x}",
                description="Radius of gyration about x-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_x / area)
        radius_gyration_y: Annotated[
            float,
            symbol(
                id="K_y",
                glyph="K_{y}",
                description="Radius of gyration about y-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)
        radius_gyration_z: Annotated[
            float,
            symbol(
                id="K_z",
                glyph="K_{z}",
                description="Radius of gyration about z-axis",
                unit="mm",
            ),
        ] = math.sqrt(radius_gyration_x**2 + radius_gyration_y**2)
        radius_gyration_x1: Annotated[
            float,
            symbol(
                id="K_x1",
                glyph="K_{x_1}",
                description="Radius of gyration about x1-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_x1 / area)
        radius_gyration_y1: Annotated[
            float,
            symbol(
                id="K_y1",
                glyph="K_{y_1}",
                description="Radius of gyration about y1-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y1 / area)
        radius_gyration_z1: Annotated[
            float,
            symbol(
                id="K_z1",
                glyph="K_{z_1}",
                description="Radius of gyration about z1-axis",
                unit="mm",
            ),
        ] = math.sqrt(radius_gyration_x1**2 + radius_gyration_y1**2)
        elastic_modulus_x: Annotated[
            float,
            symbol(
                id="S_x",
                glyph="S_{x}",
                description="Elastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = second_moment_x / centroid_y
        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="S_y",
                glyph="S_{y}",
                description="Elastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = second_moment_y / centroid_x
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x",
                glyph="Z_{x}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = major_axis_diameter * minor_axis_diameter**2 / 6.0
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = minor_axis_diameter * major_axis_diameter**2 / 6.0

    return {
        "area": area,
        "perimeter": perimeter,
        "centroid_x": centroid_x,
        "centroid_y": centroid_y,
        "second_moment_x": second_moment_x,
        "second_moment_y": second_moment_y,
        "polar_moment_z": polar_moment_z,
        "second_moment_x1": second_moment_x1,
        "second_moment_y1": second_moment_y1,
        "polar_moment_z1": polar_moment_z1,
        "radius_gyration_x": radius_gyration_x,
        "radius_gyration_y": radius_gyration_y,
        "radius_gyration_z": radius_gyration_z,
        "radius_gyration_x1": radius_gyration_x1,
        "radius_gyration_y1": radius_gyration_y1,
        "radius_gyration_z1": radius_gyration_z1,
        "elastic_modulus_x": elastic_modulus_x,
        "elastic_modulus_y": elastic_modulus_y,
        "plastic_modulus_x": plastic_modulus_x,
        "plastic_modulus_y": plastic_modulus_y,
    }
