"""Section properties for a rectangular hollow cross-section."""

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
    id="rectangle-hollow-section-properties",
    title="Rectangular hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/04-basic-section-properties-rectangle-hollow-wsw3c0cd6ae.json",
        "ogSourceId": "wsw3c0cd6ae",
    },
)
@section(id="rectangle-hollow", title="Rectangular hollow section", root=True)
def calculate(
    outer_breadth: Annotated[
        float, symbol(glyph="b_{out}", description="Outer breadth", unit="mm")
    ] = 10.0,
    inner_breadth: Annotated[
        float, symbol(glyph='b_{"in"}', description="Inner breadth", unit="mm")
    ] = 9.0,
    outer_depth: Annotated[
        float, symbol(glyph="a_{out}", description="Outer depth", unit="mm")
    ] = 5.0,
    inner_depth: Annotated[
        float, symbol(glyph='a_{"in"}', description="Inner depth", unit="mm")
    ] = 4.0,
) -> CalculationResults:
    assert outer_breadth > 0, "Outer breadth must be positive"
    assert inner_breadth > 0, "Inner breadth must be positive"
    assert inner_breadth < outer_breadth, "Inner breadth must be less than outer breadth"
    assert outer_depth > 0, "Outer depth must be positive"
    assert inner_depth > 0, "Inner depth must be positive"
    assert inner_depth < outer_depth, "Inner depth must be less than outer depth"
    text(
        id="scope",
        content=(
            "Geometric properties of a concentric rectangular hollow cross-section "
            "with outer breadth b_out, inner breadth b_in, outer depth a_out, inner "
            "depth a_in, and sharp corners (no corner radii). Axes x and y pass "
            "through the centroid C; reference axes x_1 and y_1 lie along the bottom "
            "and left outer edges, with z and z_1 normal to the plane at C and the "
            "bottom-left vertex. J_z and J_z1 are geometric polar moments of inertia, "
            "distinct from the Saint-Venant torsion constant. Geometric properties only; "
            "does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Rectangular hollow cross-section showing outer/inner dimensions, plate thicknesses, and reference axes (schematic, not to scale).",
        alt="Concentric rectangular hollow cross-section with outer breadth b_out, inner breadth b_in, outer depth a_out, inner depth a_in, plate thicknesses t_horizontal and t_vertical, centroid C, centroidal axes x and y, outer edge axes x_1 and y_1, and out-of-plane axes z and z_1.",
    )

    horizontal_thickness: Annotated[
        float,
        symbol(
            id="t_horizontal",
            glyph="t_{horizontal}",
            description="Horizontal plate thickness",
            unit="mm",
        ),
    ] = (outer_depth - inner_depth) * 0.5
    vertical_thickness: Annotated[
        float,
        symbol(
            id="t_vertical",
            glyph="t_{vertical}",
            description="Vertical plate thickness",
            unit="mm",
        ),
    ] = (outer_breadth - inner_breadth) * 0.5
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = outer_breadth * outer_depth - inner_breadth * inner_depth
    outer_perimeter: Annotated[
        float,
        symbol(id="P_out", glyph="P_{out}", description="Outer perimeter", unit="mm"),
    ] = 2.0 * (outer_depth + outer_breadth)
    inner_perimeter: Annotated[
        float,
        symbol(id="P_in", glyph='P_{"in"}', description="Inner perimeter", unit="mm"),
    ] = 2.0 * (inner_depth + inner_breadth)
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = outer_breadth / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = outer_depth / 2.0

    with document_section(id="inertia", title="Second moments of area and moduli"):
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = (
            outer_breadth * outer_depth**3 / 12.0
            - inner_breadth * inner_depth**3 / 12.0
        )
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            outer_breadth**3 * outer_depth / 12.0
            - inner_breadth**3 * inner_depth / 12.0
        )
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = outer_breadth * outer_depth**3 / 3.0 - (
            inner_breadth
            * inner_depth
            * (inner_depth**2 + 3.0 * outer_depth**2)
        ) / 12.0
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = outer_breadth**3 * outer_depth / 3.0 - (
            inner_breadth
            * inner_depth
            * (inner_breadth**2 + 3.0 * outer_breadth**2)
        ) / 12.0
        polar_moment_z: Annotated[
            float,
            symbol(
                id="J_z",
                glyph="J_{z}",
                description="Polar moment of inertia about centre",
                unit="mm^4",
            ),
        ] = second_moment_x + second_moment_y
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar moment of inertia about bottom-left vertex (z1-axis)",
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
        ] = (outer_breadth * outer_depth**2 - inner_breadth * inner_depth**2) / 4.0
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = (outer_depth * outer_breadth**2 - inner_depth * inner_breadth**2) / 4.0

    return {
        "horizontal_thickness": horizontal_thickness,
        "vertical_thickness": vertical_thickness,
        "area": area,
        "outer_perimeter": outer_perimeter,
        "inner_perimeter": inner_perimeter,
        "centroid_x": centroid_x,
        "centroid_y": centroid_y,
        "second_moment_x": second_moment_x,
        "second_moment_y": second_moment_y,
        "second_moment_x1": second_moment_x1,
        "second_moment_y1": second_moment_y1,
        "polar_moment_z": polar_moment_z,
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
