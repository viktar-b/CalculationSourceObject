"""Section properties for a rectangular angle (L-section) cross-section."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)


@calculation(
    id="rectangle-angle-section-properties",
    title="Rectangular angle section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/17-basic-section-properties-rectangle-angle-wsw37b7710a.json",
        "ogSourceId": "wsw37b7710a",
        "keyOutputs": [
            "area",
            "centroid_x",
            "centroid_y",
            "second_moment_x",
            "second_moment_y",
            "elastic_modulus_x",
            "elastic_modulus_y",
        ],
    },
)
@section(id="rectangle-angle", title="Rectangular angle section", root=True)
def calculate(
    section_depth: Annotated[
        float,
        symbol(glyph="h_{t}", description="Section depth", unit="mm"),
        bounds(gt=0),
    ] = 100.0,
    section_breadth: Annotated[
        float,
        symbol(glyph="b_{t}", description="Section breadth", unit="mm"),
        bounds(gt=0),
    ] = 50.0,
    thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Thickness", unit="mm"),
        bounds(gt=0),
    ] = 11.0,
) -> CalculationResults:
    assert thickness < section_depth, "Thickness must be less than section depth"
    assert thickness < section_breadth, "Thickness must be less than section breadth"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Rectangular angle cross-section with axes x, y, x_1, and y_1 (z through C "
            "and z_1 at outer corner, out of plane)."
        ),
        alt="Rectangular angle (L-section) cross-section with vertical leg of depth h_t on the left, horizontal leg of breadth b_t on the bottom, uniform thickness t_t, clear vertical leg depth L_t, clear horizontal leg outstand c_t, centroid C located by C_x, C_y, y_t and z_t, geometric centroidal axes x and y, outer-edge axes x_1 and y_1, and outer corner z_1.",
    )
    text(
        id="scope",
        content=(
            "Sharp-cornered angle of uniform thickness.\n\n"
            "- Axes x and y parallel the legs and are not principal (I_xy ≠ 0).\n"
            "- In-plane y_t and z_t run from C to the top and right tips.\n"
            "- S_x, S_y, Z_x, and Z_y apply only to restrained bending. Do not use K_y "
            "for unrestrained buckling (K_v < K_y).\n"
            "- Excludes fillets, I_xy, I_u, I_v, K_v, and I_T (J_z and J_z1 are polar "
            "inertia)."
        ),
    )

    outstand_breadth: Annotated[
        float,
        symbol(
            id="c_t",
            glyph="c_{t}",
            description="Clear horizontal leg outstand",
            unit="mm",
        ),
    ] = section_breadth - thickness
    web_depth: Annotated[
        float,
        symbol(
            id="L_t",
            glyph="L_{t}",
            description="Clear vertical leg depth",
            unit="mm",
        ),
    ] = section_depth - thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = thickness * (section_breadth + web_depth)
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 2.0 * (section_breadth + section_depth)
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid offset along x from y1",
            unit="mm",
        ),
    ] = (
        (1.0 / area)
        * (thickness / 2.0)
        * (section_breadth**2 + section_depth * thickness - thickness**2)
    )
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid offset along y from x1",
            unit="mm",
        ),
    ] = (
        thickness * (2.0 * web_depth + section_breadth) + web_depth**2
    ) / (2.0 * (web_depth + section_breadth))
    top_to_centroid: Annotated[
        float,
        symbol(
            id="y_t",
            glyph="y_{t}",
            description="Distance from top to centroid",
            unit="mm",
        ),
    ] = section_depth - centroid_y
    right_to_centroid: Annotated[
        float,
        symbol(
            id="z_t",
            glyph="z_{t}",
            description="Distance from right end to centroid",
            unit="mm",
            comment="In-plane x offset (distinct from z-axis)",
        ),
    ] = section_breadth - centroid_x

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
            thickness * top_to_centroid**3
            + section_breadth * (section_depth - top_to_centroid) ** 3
            - (section_breadth - thickness)
            * (section_depth - top_to_centroid - thickness) ** 3
        ) / 3.0
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            thickness * right_to_centroid**3
            + section_depth * (section_breadth - right_to_centroid) ** 3
            - (section_depth - thickness)
            * (section_breadth - right_to_centroid - thickness) ** 3
        ) / 3.0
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
                description="Polar second moment about centroid z",
                unit="mm^4",
                comment="Not Saint-Venant I_T",
            ),
        ] = second_moment_x + second_moment_y
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar second moment about corner z1",
                unit="mm^4",
                comment="Not Saint-Venant I_T",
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
                comment="Geometric axis; > K_v",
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
                comment="Min. at top tip (restrained)",
            ),
        ] = second_moment_x / (section_depth - centroid_y)
        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="S_y",
                glyph="S_{y}",
                description="Elastic section modulus about y-axis",
                unit="mm^3",
                comment="Min. at right tip (restrained)",
            ),
        ] = second_moment_y / (section_breadth - centroid_x)

    with document_section(id="plastic-moduli", title="Plastic section moduli"):
        plastic_modulus_x1: Annotated[
            float,
            symbol(
                id="Z_x1",
                glyph="Z_{x,1}",
                description="Plastic section modulus about x-axis (PNA in vertical leg)",
                unit="mm^3",
                comment="Candidate; inactive may be negative",
            ),
        ] = thickness * (
            (
                (section_depth - thickness) ** 2
                - section_breadth**2
                + 2.0 * section_depth * section_breadth
            )
            / 4.0
        )
        plastic_modulus_x2: Annotated[
            float,
            symbol(
                id="Z_x2",
                glyph="Z_{x,2}",
                description="Plastic section modulus about x-axis (PNA in horizontal leg)",
                unit="mm^3",
                comment="Candidate; inactive may be negative",
            ),
        ] = (
            section_breadth * thickness**2 / 4.0
            + section_depth * thickness * (section_depth - thickness) / 2.0
            - thickness**2 * (section_depth - thickness) ** 2 / (4.0 * section_breadth)
        )
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x",
                glyph="Z_{x}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = (
            plastic_modulus_x2
            if thickness > area / (2.0 * section_breadth)
            else plastic_modulus_x1
        )
        plastic_modulus_y1: Annotated[
            float,
            symbol(
                id="Z_y1",
                glyph="Z_{y,1}",
                description="Plastic section modulus about y-axis (PNA in horizontal leg)",
                unit="mm^3",
                comment="Candidate; inactive may be negative",
            ),
        ] = thickness * (
            (
                (section_breadth - thickness) ** 2
                - section_depth**2
                + 2.0 * section_depth * section_breadth
            )
            / 4.0
        )
        plastic_modulus_y2: Annotated[
            float,
            symbol(
                id="Z_y2",
                glyph="Z_{y,2}",
                description="Plastic section modulus about y-axis (PNA in vertical leg)",
                unit="mm^3",
                comment="Candidate; inactive may be negative",
            ),
        ] = (
            section_depth * thickness**2 / 4.0
            + section_breadth * thickness * (section_breadth - thickness) / 2.0
            - thickness**2 * (section_breadth - thickness) ** 2 / (4.0 * section_depth)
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
            plastic_modulus_y2
            if thickness > area / (2.0 * section_depth)
            else plastic_modulus_y1
        )

    return {
        "outstand_breadth": outstand_breadth,
        "web_depth": web_depth,
        "area": area,
        "perimeter": perimeter,
        "centroid_x": centroid_x,
        "centroid_y": centroid_y,
        "top_to_centroid": top_to_centroid,
        "right_to_centroid": right_to_centroid,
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
        "plastic_modulus_x1": plastic_modulus_x1,
        "plastic_modulus_x2": plastic_modulus_x2,
        "plastic_modulus_x": plastic_modulus_x,
        "plastic_modulus_y1": plastic_modulus_y1,
        "plastic_modulus_y2": plastic_modulus_y2,
        "plastic_modulus_y": plastic_modulus_y,
    }
