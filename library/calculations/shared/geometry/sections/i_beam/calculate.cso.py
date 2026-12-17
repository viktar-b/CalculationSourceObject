"""Section properties for a doubly symmetric squared I-beam cross-section."""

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
    id="i-beam-section-properties",
    title="I-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/09-basic-section-properties-i-beam-wsw6712fc08.json",
        "ogSourceId": "wsw6712fc08",
    },
)
@section(id="i-beam", title="Parallel-flange I-beam section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 50.0,
    flange_thickness: Annotated[
        float, symbol(glyph="s_{t}", description="Flange thickness", unit="mm")
    ] = 10.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Web thickness", unit="mm")
    ] = 10.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_breadth > 0, "Section breadth must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert (
        section_depth > 2.0 * flange_thickness
    ), "Section depth must exceed twice the flange thickness"
    assert (
        section_breadth > web_thickness
    ), "Section breadth must exceed web thickness"

    text(
        id="scope",
        content=(
            "Doubly symmetric parallel-flange I-beam cross-section of overall depth "
            "d_t, breadth b_t, equal parallel flange thickness s_t, and central web "
            "thickness t_t, neglecting root fillets and rounded tips (sharp corners). "
            "Axes x, y, and out-of-plane z pass through the centroid C; reference "
            "axes x_1 and y_1 lie along the bottom flange outer face and left flange "
            "tip, intersecting at the bottom-left bounding vertex for z_1. J_z and "
            "J_z1 are geometric polar moments of inertia (I_x + I_y and I_x1 + I_y1), "
            "not the Saint-Venant torsion constant. Geometric properties only; does "
            "not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel-flange I-beam cross-section showing depth d_t, breadth b_t, "
            "flange thickness s_t, web thickness t_t, clear web depth h_t, and "
            "centroidal/edge reference axes."
        ),
        alt=(
            "Parallel-flange I-beam cross-section with depth d_t, breadth b_t, flange "
            "thickness s_t, web thickness t_t, web depth h_t, centroid C at "
            "(C_x, C_y), centroidal axes x and y, edge axes x_1 and y_1, and "
            "bottom-left vertex z_1."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="h_t", glyph="h_{t}", description="Web depth", unit="mm")
    ] = section_depth - 2.0 * flange_thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = section_breadth * section_depth - web_depth * (
        section_breadth - web_thickness
    )
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 2.0 * (2.0 * section_breadth + section_depth - web_thickness)
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = section_breadth / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = section_depth / 2.0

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
            section_breadth * section_depth**3
            - web_depth**3 * (section_breadth - web_thickness)
        ) / 12.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_thickness * section_breadth**3
            + web_depth * web_thickness**3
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
        ] = (
            section_breadth * section_depth**2 / 4.0
            - (section_breadth - web_thickness) * web_depth**2 / 4.0
        )
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = (
            web_depth * web_thickness**2 / 4.0
            + flange_thickness * section_breadth**2 / 2.0
        )

    return {
        "web_depth": web_depth,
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
