"""Section properties for a solid square cross-section."""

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
    id="square-section-properties",
    title="Square section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/01-basic-section-properties-square-wsw29e8fc72.json",
        "ogSourceId": "wsw29e8fc72",
    },
)
@section(id="square", title="Solid square section", root=True)
def calculate(
    side_length: Annotated[
        float, symbol(glyph="a_{t}", description="Side length", unit="mm")
    ] = 50.0,
) -> CalculationResults:
    assert side_length > 0, "Side length must be positive"
    text(
        id="scope",
        content=(
            "Geometric properties of a solid square cross-section of side length a_t. "
            "Axes x and y pass through the centroid C; reference axes x_1 and y_1 lie "
            "along the bottom and left edges, with out-of-plane axes z at C and z_1 at "
            "the bottom-left vertex (x_1 and y_1 intersection). J_z and J_z1 are "
            "geometric polar moments of inertia (I_x + I_y and I_x1 + I_y1), not the "
            "Saint-Venant torsion constant (for a solid square, I_T \u2248 0.1406 a_t^4, "
            "about 15.6% lower than J_z = a_t^4 / 6; using J_z for torsion is "
            "unconservative). Geometric properties only; does not establish structural "
            "capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Solid square cross-section showing side length a_t and centroidal/edge reference axes.",
        alt="Solid square cross-section of side length a_t with centroid C, centroidal axes x and y, edge axes x_1 and y_1, and out-of-plane axes z and z_1.",
    )

    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = side_length**2
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 4.0 * side_length
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = side_length / 2.0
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
        ] = side_length**4 / 12.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = second_moment_x
        polar_moment_z: Annotated[
            float,
            symbol(
                id="J_z",
                glyph="J_{z}",
                description="Polar moment of inertia about centre",
                unit="mm^4",
                comment="Geometric polar moment, not Saint-Venant I_T.",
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
        ] = side_length**4 / 3.0
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = second_moment_x1
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar moment of inertia about bottom-left vertex (z1-axis)",
                unit="mm^4",
                comment="Geometric polar moment, not Saint-Venant I_T.",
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
        ] = side_length**3 / 4.0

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
        "elastic_modulus": elastic_modulus,
        "plastic_modulus": plastic_modulus,
    }
