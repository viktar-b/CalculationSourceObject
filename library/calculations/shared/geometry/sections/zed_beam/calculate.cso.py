"""Section properties for an equal-flange zed beam cross-section."""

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
    id="zed-beam-section-properties",
    title="Zed beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/18-basic-section-properties-zed-beam-wsw33a420d7.json",
        "ogSourceId": "wsw33a420d7",
    },
)
@section(id="zed-beam", title="Zed beam section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    flange_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Flange breadth", unit="mm")
    ] = 50.0,
    thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Thickness", unit="mm")
    ] = 10.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert flange_breadth > 0, "Flange breadth must be positive"
    assert thickness > 0, "Thickness must be positive"
    assert (
        section_depth > 2.0 * thickness
    ), "Section depth must exceed twice the thickness"
    assert flange_breadth > thickness, "Flange breadth must exceed the thickness"
    text(
        id="scope",
        content=(
            "Geometric properties of a square-cornered, point-symmetric zed beam of "
            "overall depth d_t, flange breadth b_t (including web thickness), overall "
            "width 2*b_t - t_t, and uniform thickness t_t, without root fillets. "
            "Axes x and y are orthogonal geometric centroidal axes through C; they are "
            "not principal axes because the product of inertia I_xy is non-zero. "
            "Reference axes x_1 and y_1 lie along the bottom flange outer face and the "
            "leftmost top flange tip, and J_z, J_z1 are polar second moments of area "
            "(not Saint-Venant torsion constants). Fixes two defects in the original "
            "export: (1) P_t is corrected from 2*(b_t + d_t) - t_t (290 mm at defaults) "
            "to the true polygon perimeter 2*(2*b_t - t_t + d_t) (380 mm at defaults); "
            "(2) Z_y is corrected from b_t*t_t*(b_t - 0.5*t_t) (which omitted d_t and "
            "matched only when d_t = 2*b_t) to b_t*c_t*t_t + d_t*t_t^2/4 (still "
            "22500 mm^3 at defaults). Geometric properties only; does not establish "
            "structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Zed beam cross-section showing d_t, d_w, b_t, c_t, t_t and centroidal/edge reference axes.",
        alt="Zed beam cross-section of depth d_t, web depth d_w, flange breadth b_t, inner flange breadth c_t, and thickness t_t, with centroid C, centroidal axes x and y, and edge axes x_1 and y_1.",
    )

    web_depth: Annotated[
        float, symbol(id="d_w", glyph="d_{w}", description="Web depth", unit="mm")
    ] = section_depth - 2.0 * thickness
    inner_flange_breadth: Annotated[
        float,
        symbol(
            id="c_t",
            glyph="c_{t}",
            description="Inner flange breadth",
            unit="mm",
        ),
    ] = flange_breadth - thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = thickness * (section_depth + 2.0 * (flange_breadth - thickness))
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 2.0 * (2.0 * flange_breadth - thickness + section_depth)
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Distance to centroid (x-axis)",
            unit="mm",
        ),
    ] = (2.0 * flange_breadth - thickness) / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Distance to centroid (y-axis)",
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
            flange_breadth * section_depth**3
            - inner_flange_breadth * (section_depth - 2.0 * thickness) ** 3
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
            inner_flange_breadth * thickness * flange_breadth**2 / 2.0
            + thickness * inner_flange_breadth**3 / 6.0
            + section_depth * thickness**3 / 12.0
        )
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
                description="Polar moment of inertia about vertex",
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
                description="Plastic section modulus about the x-axis",
                unit="mm^3",
                comment="Since the top and bottom flanges are equal, PNA lies in the web",
            ),
        ] = (
            flange_breadth * thickness * (section_depth - thickness)
            + thickness * web_depth**2 / 4.0
        )
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about the y-axis",
                unit="mm^3",
            ),
        ] = (
            flange_breadth * inner_flange_breadth * thickness
            + section_depth * thickness**2 / 4.0
        )

    return {
        "web_depth": web_depth,
        "inner_flange_breadth": inner_flange_breadth,
        "area": area,
        "perimeter": perimeter,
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
