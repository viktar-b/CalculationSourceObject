"""Section properties for a doubly symmetric tapered-flange I-beam cross-section."""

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
    id="tapered-i-beam-section-properties",
    title="Tapered I-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/10-basic-section-properties-tapered-i-beam-wsw2d52fddf.json",
        "ogSourceId": "wsw2d52fddf",
    },
)
@section(id="tapered-i-beam", title="Tapered I-beam section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 50.0,
    outer_flange_thickness: Annotated[
        float, symbol(glyph="s_{t}", description="Outer flange thickness", unit="mm")
    ] = 10.0,
    inner_flange_thickness: Annotated[
        float, symbol(glyph="n_{t}", description="Inner flange thickness", unit="mm")
    ] = 20.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 20.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_breadth > 0, "Section breadth must be positive"
    assert outer_flange_thickness > 0, "Outer flange thickness must be positive"
    assert (
        inner_flange_thickness >= outer_flange_thickness
    ), "Inner flange thickness must be at least outer flange thickness"
    assert web_thickness > 0, "Web thickness must be positive"
    assert (
        section_breadth > web_thickness
    ), "Section breadth must exceed web thickness"
    assert (
        section_depth > 2.0 * inner_flange_thickness
    ), "Section depth must exceed twice the inner flange thickness"

    text(
        id="scope",
        content=(
            "Doubly symmetric tapered-flange I-beam cross-section of overall depth "
            "d_t, breadth b_t, outer flange thickness s_t at the tips, inner flange "
            "thickness n_t at the web faces, and central web thickness t_w, "
            "neglecting root fillets and rounded tips. Each flange is decomposed into "
            "an outer rectangle and an isosceles trapezoid bridging the web. Axes x "
            "and y pass through the centroid C; reference axes x_1 and y_1 lie along "
            "the bottom flange outer face and left flange tip, intersecting at the "
            "bottom-left bounding vertex. J_z and J_{z_1} are polar second moments of "
            "area (I_{xx} + I_{yy} and I_{x_1} + I_{y_1}), not the Saint-Venant "
            "torsion constant. Corrections relative to the original export: "
            "alpha_{degrees} is computed as degrees(atan(g_t)) instead of "
            "degrees(g_t) (which treated the slope tan(alpha) as radians); "
            "I_{local,trapz} unit is corrected from mm^2 to mm^4; missing units are "
            "supplied for A_{flange,rect} (mm^2), alpha_{degrees} (deg), and Z_y "
            "(mm^3); g_t unit '-' is normalized to dimensionless; and omitted "
            "descriptions are supplied for intermediate quantities and Z_y. "
            "Geometric properties only; does not establish structural capacity or "
            "code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tapered-flange I-beam cross-section showing depth d_t, breadth b_t, "
            "outer flange thickness s_t, inner flange thickness n_t, web thickness "
            "t_w, clear web depth L_t, taper outstand a_trapz, taper rise h_trapz, "
            "and centroidal/edge reference axes."
        ),
        alt=(
            "Doubly symmetric tapered-flange I-beam cross-section with depth d_t, "
            "breadth b_t, outer flange thickness s_t, inner flange thickness n_t, "
            "web thickness t_w, clear web depth L_t, taper outstand a_trapz, taper "
            "rise h_trapz, centroid C at (C_x, C_y), centroidal axes x and y, and "
            "edge axes x_1 and y_1."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="L_t", glyph="L_{t}", description="Web depth", unit="mm")
    ] = section_depth - 2.0 * inner_flange_thickness
    taper_outstand: Annotated[
        float,
        symbol(
            id="a_trapz",
            glyph='a_{"trapz"}',
            description="Tapered flange segment",
            unit="mm",
        ),
    ] = (section_breadth - web_thickness) / 2.0
    taper_height: Annotated[
        float,
        symbol(
            id="h_trapz",
            glyph='h_{"trapz"}',
            description="Tapered flange segment height",
            unit="mm",
        ),
    ] = inner_flange_thickness - outer_flange_thickness
    flange_rect_area: Annotated[
        float,
        symbol(
            id="A_flange_rect",
            glyph='A_{"flange,rect"}',
            description="Rectangular outer flange area",
            unit="mm^2",
        ),
    ] = section_breadth * outer_flange_thickness
    trapezoid_area: Annotated[
        float,
        symbol(
            id="A_trapz",
            glyph="A_{trapz}",
            description="Trapezoidal flange segment area",
            unit="mm^2",
        ),
    ] = (web_thickness + section_breadth) / 2.0 * taper_height
    web_area: Annotated[
        float,
        symbol(id="A_web", glyph="A_{web}", description="Web area", unit="mm^2"),
    ] = web_depth * web_thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Total area", unit="mm^2")
    ] = 2.0 * flange_rect_area + 2.0 * trapezoid_area + web_area
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = (
        2.0 * section_breadth
        + 2.0 * web_depth
        + 4.0 * outer_flange_thickness
        + 4.0 * math.sqrt(taper_outstand**2 + taper_height**2)
    )
    taper_slope: Annotated[
        float,
        symbol(
            id="g_t",
            glyph="g_{t}",
            description="Slope of tapered segment",
            unit="",
        ),
    ] = taper_height / taper_outstand
    taper_angle_deg: Annotated[
        float,
        symbol(
            id="alpha_degrees",
            glyph='alpha_{"degrees"}',
            description="Taper angle",
            unit="deg",
        ),
    ] = math.degrees(math.atan(taper_slope))
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Distance to centroid (x-axis)",
            unit="mm",
        ),
    ] = section_breadth / 2.0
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
        trapezoid_local_ix: Annotated[
            float,
            symbol(
                id="I_local_trapz",
                glyph='I_{"local,trapz"}',
                description="Local second moment of area of one trapezoid about x-axis",
                unit="mm^4",
            ),
        ] = (
            taper_height**3
            * (
                web_thickness**2
                + 4.0 * web_thickness * section_breadth
                + section_breadth**2
            )
        ) / (36.0 * (web_thickness + section_breadth))
        top_trapezoid_centroid_y: Annotated[
            float,
            symbol(
                id="y_trapz_top",
                glyph='y_{"trapz,top"}',
                description="Distance from the bottom to the top trapezoid centroid",
                unit="mm",
            ),
        ] = (section_depth - outer_flange_thickness) - (
            taper_height * (2.0 * web_thickness + section_breadth)
        ) / (3.0 * (web_thickness + section_breadth))
        bottom_trapezoid_centroid_y: Annotated[
            float,
            symbol(
                id="y_trapz_bot",
                glyph='y_{"trapz,bot"}',
                description="Distance from the bottom to the bottom trapezoid centroid",
                unit="mm",
            ),
        ] = outer_flange_thickness + (
            taper_height * (2.0 * web_thickness + section_breadth)
        ) / (3.0 * (web_thickness + section_breadth))
        second_moment_x_rect: Annotated[
            float,
            symbol(
                id="I_xx_1",
                glyph='I_{"xx,1"}',
                description="Second moment of area of rectangular flanges and web about x-axis",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_rect_area * outer_flange_thickness**2 / 12.0
            + 2.0
            * flange_rect_area
            * (0.5 * (section_depth - outer_flange_thickness)) ** 2
            + web_area * web_depth**2 / 12.0
        )
        second_moment_x_trapz: Annotated[
            float,
            symbol(
                id="I_xx_2",
                glyph='I_{"xx,2"}',
                description="Second moment of area of trapezoidal segments about x-axis",
                unit="mm^4",
            ),
        ] = (
            2.0 * trapezoid_local_ix
            + trapezoid_area * (top_trapezoid_centroid_y - centroid_y) ** 2
            + trapezoid_area * (bottom_trapezoid_centroid_y - centroid_y) ** 2
        )
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_xx",
                glyph='I_{"xx"}',
                description="Total second moment of area about the x-axis",
                unit="mm^4",
            ),
        ] = second_moment_x_rect + second_moment_x_trapz
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Final second moment of area about the y-axis",
                unit="mm^4",
                comment="The local trapezoid formula is only suitable for isosceles trapezoids.",
            ),
        ] = (
            2.0 * flange_rect_area * section_breadth**2 / 12.0
            + 2.0
            * taper_height
            * (web_thickness + section_breadth)
            * (web_thickness**2 + section_breadth**2)
            / 48.0
            + web_area * web_thickness**2 / 12.0
        )
        polar_moment_z: Annotated[
            float,
            symbol(
                id="J_z",
                glyph="J_{z}",
                description="Polar moment of inertia about centre",
                unit="mm^4",
            ),
        ] = second_moment_x + second_moment_y
        second_moment_y1: Annotated[
            float,
            symbol(
                id="I_y1",
                glyph="I_{y_1}",
                description="Second moment of area about the y1-axis",
                unit="mm^4",
            ),
        ] = second_moment_y + area * centroid_x**2
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about the x1-axis",
                unit="mm^4",
            ),
        ] = second_moment_x + area * centroid_y**2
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
        flange_rect_clear_depth: Annotated[
            float,
            symbol(
                id="h_ws",
                glyph='h_{"w,s"}',
                description="Distance between flange rectangles",
                unit="mm",
            ),
        ] = section_depth - 2.0 * outer_flange_thickness
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x",
                glyph="Z_{x}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = (
            web_thickness * section_depth**2 / 4.0
            + taper_outstand
            * section_depth
            * (inner_flange_thickness + outer_flange_thickness)
            - (2.0 / 3.0)
            * taper_outstand
            * (
                inner_flange_thickness**2
                + inner_flange_thickness * outer_flange_thickness
                + outer_flange_thickness**2
            )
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
            section_depth * web_thickness**2 / 4.0
            + web_thickness
            * taper_outstand
            * (inner_flange_thickness + outer_flange_thickness)
            + (2.0 / 3.0)
            * taper_outstand**2
            * (inner_flange_thickness + 2.0 * outer_flange_thickness)
        )

    return {
        "web_depth": web_depth,
        "taper_outstand": taper_outstand,
        "taper_height": taper_height,
        "flange_rect_area": flange_rect_area,
        "trapezoid_area": trapezoid_area,
        "web_area": web_area,
        "area": area,
        "perimeter": perimeter,
        "taper_slope": taper_slope,
        "taper_angle_deg": taper_angle_deg,
        "centroid_x": centroid_x,
        "centroid_y": centroid_y,
        "trapezoid_local_ix": trapezoid_local_ix,
        "top_trapezoid_centroid_y": top_trapezoid_centroid_y,
        "bottom_trapezoid_centroid_y": bottom_trapezoid_centroid_y,
        "second_moment_x_rect": second_moment_x_rect,
        "second_moment_x_trapz": second_moment_x_trapz,
        "second_moment_x": second_moment_x,
        "second_moment_y": second_moment_y,
        "polar_moment_z": polar_moment_z,
        "second_moment_y1": second_moment_y1,
        "second_moment_x1": second_moment_x1,
        "polar_moment_z1": polar_moment_z1,
        "radius_gyration_x": radius_gyration_x,
        "radius_gyration_y": radius_gyration_y,
        "radius_gyration_z": radius_gyration_z,
        "radius_gyration_x1": radius_gyration_x1,
        "radius_gyration_y1": radius_gyration_y1,
        "radius_gyration_z1": radius_gyration_z1,
        "elastic_modulus_x": elastic_modulus_x,
        "elastic_modulus_y": elastic_modulus_y,
        "flange_rect_clear_depth": flange_rect_clear_depth,
        "plastic_modulus_x": plastic_modulus_x,
        "plastic_modulus_y": plastic_modulus_y,
    }
