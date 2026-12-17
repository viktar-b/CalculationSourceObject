"""Section properties for a solid circular cross-section."""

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
    id="circle-section-properties",
    title="Circle section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/05-basic-section-properties-circle-wsw2e67b7da.json",
        "ogSourceId": "wsw2e67b7da",
    },
)
@section(id="circle", title="Solid circular section", root=True)
def calculate(
    radius: Annotated[
        float, symbol(glyph="r_{t}", description="Radius", unit="mm")
    ] = 5.0,
) -> CalculationResults:
    assert radius > 0, "Radius must be positive"
    text(
        id="scope",
        content=(
            "Geometric properties of a solid circular cross-section of radius r_t. "
            "Axes x and y pass through the centroid C; reference axes x_1 and y_1 are "
            "tangent to the bottom and left edges, meeting at the bottom-left "
            "bounding-box vertex (tangent intersection) for z_1. Out-of-plane axis z "
            "passes through C. J_z equals the Saint-Venant torsion constant about C, "
            "whereas J_z1 is a purely geometric polar moment of inertia. Geometric "
            "properties only; does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Solid circular cross-section showing radius r_t, diameter D_t, and centroidal/tangent reference axes.",
        alt="Solid circular cross-section of radius r_t and diameter D_t with centroid C, centroidal axes x and y, tangent axes x_1 and y_1, and out-of-plane axes z and z_1.",
    )

    diameter: Annotated[
        float, symbol(id="D_t", glyph="D_{t}", description="Diameter", unit="mm")
    ] = 2.0 * radius
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = math.pi * radius**2
    circumference: Annotated[
        float,
        symbol(id="P_t", glyph="P_{t}", description="Circumference", unit="mm"),
    ] = 2.0 * math.pi * radius
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = radius
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = radius

    with document_section(id="inertia", title="Second moments of area and moduli"):
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = math.pi * radius**4 / 4.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = math.pi * radius**4 / 4.0
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = 5.0 * math.pi * radius**4 / 4.0
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = 5.0 * math.pi * radius**4 / 4.0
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
                description="Polar moment of inertia about tangent intersection (z1-axis)",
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
                id="S",
                glyph="S",
                description="Elastic section modulus",
                unit="mm^3",
            ),
        ] = second_moment_x / centroid_y
        plastic_modulus: Annotated[
            float,
            symbol(
                id="Z",
                glyph="Z",
                description="Plastic section modulus",
                unit="mm^3",
            ),
        ] = 4.0 * radius**3 / 3.0

    return {
        "diameter": diameter,
        "area": area,
        "circumference": circumference,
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
