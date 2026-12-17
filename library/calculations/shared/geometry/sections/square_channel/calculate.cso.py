"""Section properties for a square channel (C-section) cross-section."""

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
    id="square-channel-section-properties",
    title="Square channel section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/13-basic-section-properties-square-channel-wsw8d0e0b3b.json",
        "ogSourceId": "wsw8d0e0b3b",
    },
)
@section(id="square_channel", title="Square channel section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 50.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 10.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{web}", description="Thickness of web", unit="mm")
    ] = 10.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_breadth > 0, "Section breadth must be positive"
    assert flange_thickness > 0, "Flange thickness must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert (
        2 * flange_thickness < section_depth
    ), "Twice the flange thickness must be less than the section depth"
    assert (
        web_thickness < section_breadth
    ), "Web thickness must be less than the section breadth"

    text(
        id="scope",
        content=(
            "Geometric properties of a square-flange channel (C-section) with equal top "
            "and bottom flanges of thickness t_f, web thickness t_web, overall depth d_t, "
            "and overall breadth b_t, opening in the positive x-direction with sharp "
            "corners (no root fillets). Axes x and y are principal centroidal axes "
            "passing through C (I_xy = 0, symmetric about x); reference axes x_1 and y_1 "
            "lie along the bottom outer face and left outer web face, respectively. "
            "Out-of-plane axis z passes through C, and z_1 passes through the bottom-left "
            "outer corner where x_1 and y_1 intersect. Because 2 t_f < d_t and "
            "t_web < b_t, C_x < b_t/2 so S_y is governed by the flange tips at distance "
            "b_t from y_1. J_z and J_z1 are polar second moments of area (I_x + I_y and "
            "I_x1 + I_y1), not the Saint-Venant torsional constant I_T; shear-centre "
            "offset and warping properties are excluded for this open channel. Geometric "
            "properties only; does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Square channel cross-section showing depth d_t, breadth b_t, flange thickness "
            "t_f, web thickness t_web, clear web depth a_t, centroid C, and reference axes."
        ),
        alt=(
            "Square channel cross-section opening to the right with outer depth d_t, "
            "breadth b_t, equal flange thickness t_f, web thickness t_web, clear web depth "
            "a_t, centroid C at offsets C_x and C_y, centroidal axes x and y, and edge "
            "axes x_1 and y_1."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="a_t", glyph="a_{t}", description="Clear web depth", unit="mm")
    ] = (
        section_depth - 2.0 * flange_thickness
    )
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = section_breadth * section_depth - web_depth * (
        section_breadth - web_thickness
    )
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = (
        2.0 * (2.0 * section_breadth + section_depth) - 2.0 * web_thickness
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Distance to centroid (x-axis)",
            unit="mm",
        ),
    ] = (
        2.0 * section_breadth**2 * flange_thickness + web_depth * web_thickness**2
    ) / (
        2.0 * area
    )
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Distance to centroid (y-axis)",
            unit="mm",
        ),
    ] = (
        section_depth / 2.0
    )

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
            (2.0 * flange_thickness * section_breadth**3) / 3.0
            + (web_depth * web_thickness**3) / 3.0
            - area * centroid_x**2
        )
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = (
            second_moment_x + area * centroid_y**2
        )
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about y1-axis",
                unit="mm^4",
            ),
        ] = (
            second_moment_y + area * centroid_x**2
        )
        polar_moment_z: Annotated[
            float,
            symbol(
                id="J_z",
                glyph="J_{z}",
                description="Polar second moment of area about centroid z",
                unit="mm^4",
                comment="Not the Saint-Venant torsional constant I_T",
            ),
        ] = (
            second_moment_x + second_moment_y
        )
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar second moment of area about outer corner z1",
                unit="mm^4",
                comment="Not the Saint-Venant torsional constant I_T",
            ),
        ] = (
            second_moment_x1 + second_moment_y1
        )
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
        ] = (
            second_moment_x / centroid_y
        )
        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="S_y",
                glyph="S_{y}",
                description="Elastic section modulus about y-axis",
                unit="mm^3",
                comment="Modulus is taken at the tips of the flanges",
            ),
        ] = second_moment_y / (section_breadth - centroid_x)
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x",
                glyph="Z_{x}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = (section_breadth * section_depth**2) / 4.0 - (
            (section_breadth - web_thickness) * web_depth**2
        ) / 4.0
        plastic_modulus_y_flange: Annotated[
            float,
            symbol(
                id="Z_y1",
                glyph="Z_{y,1}",
                description="Plastic section modulus about y-axis (1)",
                unit="mm^3",
                comment="Candidate for PNA in flanges; inactive branch may be non-physical/negative",
            ),
        ] = (
            (flange_thickness * (section_breadth - web_thickness) ** 2) / 2.0
            + (section_breadth * section_depth * web_thickness) / 2.0
            - (section_depth**2 * web_thickness**2) / (8.0 * flange_thickness)
        )
        plastic_modulus_y_web_term: Annotated[
            float,
            symbol(
                id="Z_y2_temp",
                glyph="Z_{y,2,temp}",
                description="Intermediate coupling term for Z_y,2",
                unit="mm^4",
            ),
        ] = (
            4.0
            * section_breadth
            * flange_thickness
            * web_thickness
            * (section_depth - 2.0 * flange_thickness)
        )
        plastic_modulus_y_web: Annotated[
            float,
            symbol(
                id="Z_y2",
                glyph="Z_{y,2}",
                description="Plastic section modulus about y-axis (2)",
                unit="mm^3",
                comment="Candidate for PNA in web; inactive branch may be non-physical/negative",
            ),
        ] = (
            4.0
            * flange_thickness
            * section_breadth**2
            * (section_depth - flange_thickness)
            + web_thickness**2 * (section_depth**2 - 4.0 * flange_thickness**2)
            - plastic_modulus_y_web_term
        ) / (
            4.0 * section_depth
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
            plastic_modulus_y_web
            if web_thickness > area / (2.0 * section_depth)
            else plastic_modulus_y_flange
        )

    return {
        "web_depth": web_depth,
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
        "plastic_modulus_y_flange": plastic_modulus_y_flange,
        "plastic_modulus_y_web_term": plastic_modulus_y_web_term,
        "plastic_modulus_y_web": plastic_modulus_y_web,
        "plastic_modulus_y": plastic_modulus_y,
    }
