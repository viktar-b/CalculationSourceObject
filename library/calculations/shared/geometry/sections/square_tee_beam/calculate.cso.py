"""Section properties for a sharp-cornered square tee-beam cross-section."""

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
    id="square-tee-beam-section-properties",
    title="Square tee-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/15-basic-section-properties-square-tee-beam-wsw2dc9d93a.json",
        "ogSourceId": "wsw2dc9d93a",
        "keyOutputs": [
            "area",
            "centroid_y",
            "second_moment_x",
            "second_moment_y",
            "elastic_modulus_x",
            "elastic_modulus_y",
            "plastic_modulus_x",
            "plastic_modulus_y",
        ],
    },
)
@section(id="square-tee-beam", title="Square tee-beam section", root=True)
def calculate(
    section_depth: Annotated[
        float,
        symbol(glyph="d_{t}", description="Section depth", unit="mm"),
        bounds(gt=0),
    ] = 100.0,
    section_breadth: Annotated[
        float,
        symbol(glyph="b_{t}", description="Section breadth", unit="mm"),
        bounds(gt=0),
    ] = 50.0,
    flange_thickness: Annotated[
        float,
        symbol(glyph="s_{t}", description="Flange thickness", unit="mm"),
        bounds(gt=0),
    ] = 10.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Web thickness", unit="mm"),
        bounds(gt=0),
    ] = 10.0,
) -> CalculationResults:
    assert (
        flange_thickness < section_depth
    ), "Flange thickness must be less than section depth"
    assert (
        web_thickness <= section_breadth
    ), "Web thickness must not exceed section breadth"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Square tee-beam cross-section with centroid C, where y_1 coincides with y "
            "(C_x = 0)."
        ),
        alt=(
            "Tee-beam cross-section with top flange breadth b_t and thickness s_t, "
            "web depth a_t and thickness t_t, overall depth d_t, centroid C at "
            "height C_y above bottom edge axis x_1, and coinciding vertical axes "
            "y and y_1 along the symmetry centreline."
        ),
    )
    text(
        id="scope",
        content=(
            "Sharp-cornered, symmetric tee-beam.\n\n"
            "- Axes x and y are principal. Axis x_1 sits on the web base, and z_1 sits "
            "at its centre.\n"
            "- Bottom web tip governs minimum S_x.\n"
            "- Excludes fillets, warping, and I_T (J_z and J_z1 are polar inertia)."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="a_t", glyph="a_{t}", description="Clear web depth", unit="mm")
    ] = section_depth - flange_thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = section_breadth * flange_thickness + web_depth * web_thickness
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 2.0 * (section_breadth + web_depth + flange_thickness)
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Distance to centroid (x-axis)",
            unit="mm",
            comment="Fixed by symmetry (y1 coincides with y)",
        ),
    ] = 0.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Distance to centroid (y-axis)",
            unit="mm",
        ),
    ] = section_depth - (
        section_depth**2 * web_thickness
        + flange_thickness**2 * (section_breadth - web_thickness)
    ) / (2.0 * (section_breadth * flange_thickness + web_depth * web_thickness))

    with document_section(id="inertia", title="Second moments of area"):
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = (
            web_thickness * centroid_y**3
            + section_breadth * (section_depth - centroid_y) ** 3
            - (section_breadth - web_thickness)
            * (section_depth - centroid_y - flange_thickness) ** 3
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
            web_depth * web_thickness**3 / 12.0
            + section_breadth**3 * flange_thickness / 12.0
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
                description="Polar second moment of area about centroid z",
                unit="mm^4",
                comment="Not the Saint-Venant torsional constant I_T",
            ),
        ] = second_moment_x + second_moment_y
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar second moment of area about web base centre z1",
                unit="mm^4",
                comment="Not the Saint-Venant torsional constant I_T",
            ),
        ] = second_moment_x1 + second_moment_y1

    with document_section(
        id="radii-and-moduli", title="Radii of gyration and section moduli"
    ):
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
                comment="Minimum (governing) value at bottom web edge",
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
        ] = second_moment_y / (section_breadth / 2.0)
        plastic_modulus_x_web: Annotated[
            float,
            symbol(
                id="Z_x1",
                glyph="Z_{x,1}",
                description="Plastic section modulus about x-axis (PNA in web)",
                unit="mm^3",
                comment="Candidate; inactive branch may be negative for extreme dimensions",
            ),
        ] = (
            web_thickness * (section_depth - flange_thickness) ** 2 / 4.0
            + section_breadth * section_depth * flange_thickness / 2.0
            - section_breadth**2 * flange_thickness**2 / (4.0 * web_thickness)
        )
        plastic_modulus_x_flange: Annotated[
            float,
            symbol(
                id="Z_x2",
                glyph="Z_{x,2}",
                description="Plastic section modulus about x-axis (PNA in flange)",
                unit="mm^3",
                comment="Candidate; inactive branch may be negative for extreme dimensions",
            ),
        ] = (
            web_thickness * section_depth**2 / 2.0
            + section_breadth * flange_thickness**2 / 4.0
            - section_depth * flange_thickness * web_thickness / 2.0
            - (section_depth - flange_thickness) ** 2
            * web_thickness**2
            / (4.0 * section_breadth)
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
            plastic_modulus_x_flange
            if flange_thickness > area / (2.0 * section_breadth)
            else plastic_modulus_x_web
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
            flange_thickness * section_breadth**2 / 4.0
            + (section_depth - flange_thickness) * web_thickness**2 / 4.0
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
        "plastic_modulus_x_web": plastic_modulus_x_web,
        "plastic_modulus_x_flange": plastic_modulus_x_flange,
        "plastic_modulus_x": plastic_modulus_x,
        "plastic_modulus_y": plastic_modulus_y,
    }
