"""Section properties for a square hollow cross-section."""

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
    id="square-hollow-section-properties",
    title="Square hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/02-basic-section-properties-square-hollow-wsw5263dcdc.json",
        "ogSourceId": "wsw5263dcdc",
    },
)
@section(id="square-hollow", title="Square hollow section", root=True)
def calculate(
    outer_depth: Annotated[
        float, symbol(glyph="a_{outer}", description="Outer depth", unit="mm")
    ] = 10.0,
    inner_depth: Annotated[
        float, symbol(glyph="a_{inner}", description="Inner depth", unit="mm")
    ] = 9.0,
) -> CalculationResults:
    assert outer_depth > 0, "Outer depth must be positive"
    assert inner_depth > 0, "Inner depth must be positive"
    assert inner_depth < outer_depth, "Inner depth must be less than outer depth"
    text(
        id="scope",
        content=(
            "Geometric properties of a concentric square hollow cross-section with "
            "outer side a_outer, inner side a_inner, and sharp corners (no corner radii). "
            "Axes x and y pass through the centroid C; reference axes x_1 and y_1 lie "
            "along the bottom and left outer edges, with out-of-plane axes z at C and "
            "z_1 at the bottom-left vertex (x_1 and y_1 intersection). J_z and J_z1 are "
            "geometric polar moments of inertia, distinct from the Saint-Venant torsion "
            "constant. Geometric properties only; does not establish structural capacity "
            "or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Square hollow cross-section showing outer depth a_outer, inner depth a_inner, wall thickness t_t, and centroidal/edge reference axes (schematic, not to scale).",
        alt="Concentric square hollow cross-section with outer depth a_outer, inner depth a_inner, wall thickness t_t, centroid C, centroidal axes x and y, outer edge axes x_1 and y_1, and out-of-plane axes z and z_1.",
    )

    wall_thickness: Annotated[
        float,
        symbol(
            id="t_t",
            glyph="t_{t}",
            description="Thickness of the section",
            unit="mm",
        ),
    ] = (outer_depth - inner_depth) * 0.5
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = outer_depth**2 - inner_depth**2
    outer_perimeter: Annotated[
        float,
        symbol(id="P_out", glyph="P_{out}", description="Outer perimeter", unit="mm"),
    ] = 4.0 * outer_depth
    inner_perimeter: Annotated[
        float,
        symbol(id="P_in", glyph='P_{"in"}', description="Inner perimeter", unit="mm"),
    ] = 4.0 * inner_depth
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = outer_depth / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = centroid_x

    with document_section(id="inertia", title="Second moments of area and moduli"):
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = outer_depth**4 / 12.0 - inner_depth**4 / 12.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = second_moment_x
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = outer_depth**4 / 3.0 - (
            inner_depth**2 * (inner_depth**2 + 3.0 * outer_depth**2)
        ) / 12.0
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = second_moment_x1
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
        elastic_modulus: Annotated[
            float,
            symbol(
                id="S_t",
                glyph="S_{t}",
                description="Elastic section modulus",
                unit="mm^3",
            ),
        ] = second_moment_x / centroid_y
        plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_t",
                glyph="Z_{t}",
                description="Plastic section modulus",
                unit="mm^3",
            ),
        ] = (outer_depth**3 - inner_depth**3) / 4.0

    return {
        "wall_thickness": wall_thickness,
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
        "elastic_modulus": elastic_modulus,
        "plastic_modulus": plastic_modulus,
    }
