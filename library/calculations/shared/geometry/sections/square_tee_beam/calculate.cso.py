"""Section properties for a sharp-cornered square tee-beam cross-section."""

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
    id="square-tee-beam-section-properties",
    title="Square tee-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/15-basic-section-properties-square-tee-beam-wsw2dc9d93a.json",
        "ogSourceId": "wsw2dc9d93a",
    },
)
@section(id="square-tee-beam", title="Square tee-beam section", root=True)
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
        flange_thickness < section_depth
    ), "Flange thickness must be less than section depth"
    assert (
        web_thickness <= section_breadth
    ), "Web thickness must not exceed section breadth"

    text(
        id="scope",
        content=(
            "Geometric properties of a sharp-cornered (no root fillets) tee-beam "
            "with a horizontal top flange of breadth b_t and thickness s_t centred "
            "on a vertical web of depth a_t = d_t - s_t and thickness t_t. Axes x "
            "and y pass through the centroid C. Reference axis x_1 lies along the "
            "bottom edge of the web (so C_y is measured upward from x_1), and "
            "reference axis y_1 coincides with the vertical symmetry axis y (so "
            "C_x = 0 and I_{y_1} = I_y); reference origin z_1 sits at their "
            "intersection at the web base centre. Because b_t >= t_t, C_y >= d_t / 2 "
            "always holds, so C_y is always the farther extreme-fibre distance "
            "governing the minimum elastic modulus S_x = I_x / C_y. J_z and J_{z_1} "
            "are polar moments of area, not the Saint-Venant torsional constant. "
            "Corrections relative to the original export (wsw2dc9d93a, preserving "
            "exact parity at the default inputs where s_t = t_t = 10 mm and the PNA "
            "lies in the web): "
            "(1) fixed Z_{x,2} (PNA in flange) trailing numerator from "
            "(d_t - s_t)^2 * s_t^2 to (d_t - s_t)^2 * t_t^2; "
            "(2) corrected units for Z_{x,1} and Z_{x,2} from mm^2 to mm^3; "
            "(3) kept C_x = 0 as a fixed symmetry property rather than a free input "
            "parameter; "
            "(4) fixed description typos ('centrois' -> 'centroid' on C_y, "
            "'arounx' -> 'about' on Z_x and Z_y) and added descriptions for Z_{x,1} "
            "and Z_{x,2}. "
            "Geometric properties only; does not establish structural capacity "
            "or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic square tee-beam cross-section showing d_t, b_t, s_t, t_t, "
            "a_t, centroid height C_y, centroidal axes x and y, and reference axes "
            "x_1 and y_1 (with y_1 coinciding with y, so C_x = 0)."
        ),
        alt=(
            "Tee-beam cross-section with top flange breadth b_t and thickness s_t, "
            "web depth a_t and thickness t_t, overall depth d_t, centroid C at "
            "height C_y above bottom edge axis x_1, and coinciding vertical axes "
            "y and y_1 along the symmetry centreline."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="a_t", glyph="a_{t}", description="Web depth", unit="mm")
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
                description="Plastic modulus about x-axis (PNA in web)",
                unit="mm^3",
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
                description="Plastic modulus about x-axis (PNA in flange)",
                unit="mm^3",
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
                description="Plastic modulus about the x-axis",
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
                description="Plastic modulus about the y-axis",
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
