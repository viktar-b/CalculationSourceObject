"""Section properties for a doubly-flanged unequal I-beam cross-section."""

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
    id="unequal-i-beam-section-properties",
    title="Unequal I-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/11-basic-section-properties-unequal-i-beam-wsw8282df5d.json",
        "ogSourceId": "wsw8282df5d",
    },
)
@section(id="unequal-i-beam", title="Unequal I-beam section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 5.0,
    top_flange_width: Annotated[
        float,
        symbol(glyph='b_{f,"top"}', description="Width of top flange", unit="mm"),
    ] = 50.0,
    top_flange_thickness: Annotated[
        float,
        symbol(glyph='t_{f,"top"}', description="Top flange thickness", unit="mm"),
    ] = 5.0,
    bottom_flange_width: Annotated[
        float,
        symbol(glyph='b_{f,"bot"}', description="Width of bottom flange", unit="mm"),
    ] = 30.0,
    bottom_flange_thickness: Annotated[
        float,
        symbol(glyph='t_{f,"bot"}', description="Bottom flange thickness", unit="mm"),
    ] = 4.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert top_flange_width > 0, "Top flange width must be positive"
    assert top_flange_thickness > 0, "Top flange thickness must be positive"
    assert bottom_flange_width > 0, "Bottom flange width must be positive"
    assert bottom_flange_thickness > 0, "Bottom flange thickness must be positive"
    assert (
        top_flange_thickness + bottom_flange_thickness < section_depth
    ), "Combined flange thicknesses must be less than section depth"
    assert (
        web_thickness <= top_flange_width
    ), "Web thickness must not exceed top flange width"
    assert (
        web_thickness <= bottom_flange_width
    ), "Web thickness must not exceed bottom flange width"

    text(
        id="scope",
        content=(
            "Geometric properties of a sharp-cornered (no root fillets) unequal "
            "I-beam symmetric about the vertical centroidal y-axis, with flanges "
            "centred on the web. Axes x, y, and out-of-plane z pass through the "
            "centroid C; reference edges x_1 and y_1 lie along the bottom of the "
            "lower flange and the leftmost edge of the wider flange, so "
            "C_x = max(b_{f,bot}, b_{f,top}) / 2 and C_y and the candidate plastic "
            "neutral axis heights y_{pna,1..3} are measured upward from x_1. S_x uses "
            "the farther extreme-fibre distance max(C_y, d_t - C_y) to return the "
            "governing minimum elastic modulus. I_zz = I_xx + I_yy is the geometric "
            "polar second moment of area about the centroidal z-axis, not the "
            "Saint-Venant torsion constant. All three PNA regimes are evaluated "
            "unconditionally as candidates; Z_{x,final} selects the active branch "
            "(assigning an exact flange-web boundary to the web regime). Results are "
            "computed at full unrounded precision. Geometric properties only; does "
            "not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic unequal I-beam cross-section showing d_t, h_w, t_w, "
            "b_{f,top}, t_{f,top}, b_{f,bot}, t_{f,bot}, centroid coordinates "
            "C_x and C_y, centroidal axes x and y, and bounding-edge axes x_1 and y_1."
        ),
        alt=(
            "Unequal I-beam cross-section with wider top flange b_{f,top} of "
            "thickness t_{f,top}, narrower bottom flange b_{f,bot} of thickness "
            "t_{f,bot}, web of depth h_w and thickness t_w, overall depth d_t, "
            "centroid C at (C_x, C_y) from bounding-edge axes x_1 and y_1, and "
            "centroidal axes x and y."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="h_w", glyph="h_{w}", description="Web depth", unit="mm")
    ] = section_depth - top_flange_thickness - bottom_flange_thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = (
        top_flange_width * top_flange_thickness
        + web_depth * web_thickness
        + bottom_flange_width * bottom_flange_thickness
    )
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = 2.0 * (
        bottom_flange_width + top_flange_width + section_depth - web_thickness
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = max(bottom_flange_width, top_flange_width) / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = section_depth - (1.0 / (2.0 * area)) * (
        web_thickness * section_depth**2
        + top_flange_thickness**2 * (top_flange_width - web_thickness)
        + bottom_flange_thickness
        * (bottom_flange_width - web_thickness)
        * (2.0 * section_depth - bottom_flange_thickness)
    )

    with document_section(id="inertia", title="Second moments of area"):
        second_moment_x_gross: Annotated[
            float,
            symbol(
                id="I_1x",
                glyph="I_{1,x}",
                description="Second moment about x-axis, gross envelope",
                unit="mm^4",
            ),
        ] = (1.0 / 3.0) * (
            top_flange_width * (section_depth - centroid_y) ** 3
            + bottom_flange_width * centroid_y**3
        )
        second_moment_x_cutout: Annotated[
            float,
            symbol(
                id="I_2x",
                glyph="I_{2,x}",
                description="Second moment about x-axis, void cutout",
                unit="mm^4",
                comment="Subtracted from I_1x; may be negative if C lies in a flange.",
            ),
        ] = (1.0 / 3.0) * (
            (top_flange_width - web_thickness)
            * (section_depth - centroid_y - top_flange_thickness) ** 3
            + (bottom_flange_width - web_thickness)
            * (centroid_y - bottom_flange_thickness) ** 3
        )
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_xx",
                glyph='I_{"xx"}',
                description="Total second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = second_moment_x_gross - second_moment_x_cutout
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            bottom_flange_thickness * bottom_flange_width**3 / 12.0
            + web_depth * web_thickness**3 / 12.0
            + top_flange_thickness * top_flange_width**3 / 12.0
        )
        polar_moment_z: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Polar second moment of area about z-axis",
                unit="mm^4",
            ),
        ] = second_moment_x + second_moment_y

    with document_section(
        id="other-properties", title="Radii of gyration and elastic moduli"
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
        elastic_modulus_x: Annotated[
            float,
            symbol(
                id="S_x",
                glyph="S_{x}",
                description="Elastic section modulus about x-axis (minimum)",
                unit="mm^3",
                comment="Governing extreme fibre.",
            ),
        ] = second_moment_x / max(centroid_y, section_depth - centroid_y)
        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="S_y",
                glyph="S_{y}",
                description="Elastic section modulus about y-axis (minimum)",
                unit="mm^3",
                comment="At wider flange tip.",
            ),
        ] = second_moment_y / centroid_x

    with document_section(id="plastic-modulus", title="Plastic section moduli"):
        upper_flange_area: Annotated[
            float,
            symbol(
                id="A_fu",
                glyph="A_{f}^{u}",
                description="Upper (top) flange area",
                unit="mm^2",
            ),
        ] = top_flange_width * top_flange_thickness
        lower_flange_area: Annotated[
            float,
            symbol(
                id="A_fd",
                glyph="A_{f}^{d}",
                description="Lower (bottom) flange area",
                unit="mm^2",
            ),
        ] = bottom_flange_width * bottom_flange_thickness
        pna_web: Annotated[
            float,
            symbol(
                id="y_pna_1",
                glyph="y_{pna,1}",
                description="Candidate PNA height (PNA in web)",
                unit="mm",
                comment="Valid only if PNA lies in web.",
            ),
        ] = bottom_flange_thickness + (1.0 / web_thickness) * (
            area / 2.0 - lower_flange_area
        )
        pna_lower_flange: Annotated[
            float,
            symbol(
                id="y_pna_2",
                glyph="y_{pna,2}",
                description="Candidate PNA height (PNA in lower flange)",
                unit="mm",
                comment="Valid only if A_f^d > A_t / 2.",
            ),
        ] = area / (2.0 * bottom_flange_width)
        pna_upper_flange: Annotated[
            float,
            symbol(
                id="y_pna_3",
                glyph="y_{pna,3}",
                description="Candidate PNA height (PNA in upper flange)",
                unit="mm",
                comment="Valid only if A_f^u > A_t / 2.",
            ),
        ] = section_depth - area / (2.0 * top_flange_width)
        plastic_modulus_x_web_upper_part: Annotated[
            float,
            symbol(
                id="Z_x1_temp",
                glyph="Z_{x,1,temp}",
                description="Candidate upper web term (PNA in web)",
                unit="mm^3",
            ),
        ] = (
            web_thickness * (section_depth - pna_web - top_flange_thickness) ** 2
        ) / 2.0
        plastic_modulus_x_web: Annotated[
            float,
            symbol(
                id="Z_x1",
                glyph="Z_{x,1}",
                description="Candidate plastic modulus about x-axis (PNA in web)",
                unit="mm^3",
            ),
        ] = (
            lower_flange_area * (pna_web - bottom_flange_thickness / 2.0)
            + upper_flange_area
            * (section_depth - pna_web - top_flange_thickness / 2.0)
            + web_thickness * (pna_web - bottom_flange_thickness) ** 2 / 2.0
            + plastic_modulus_x_web_upper_part
        )
        plastic_modulus_x_lower_upper_part: Annotated[
            float,
            symbol(
                id="Z_x2_temp",
                glyph="Z_{x,2,temp}",
                description="Candidate upper flange term (PNA in lower flange)",
                unit="mm^3",
            ),
        ] = (top_flange_width * top_flange_thickness) * (
            section_depth - pna_lower_flange - top_flange_thickness / 2.0
        )
        plastic_modulus_x_lower_flange: Annotated[
            float,
            symbol(
                id="Z_x2",
                glyph="Z_{x,2}",
                description="Candidate plastic modulus about x-axis (PNA in lower flange)",
                unit="mm^3",
            ),
        ] = (
            bottom_flange_width * pna_lower_flange**2 / 2.0
            + bottom_flange_width
            * (bottom_flange_thickness - pna_lower_flange) ** 2
            / 2.0
            + (web_thickness * web_depth / 2.0)
            * (
                section_depth
                + bottom_flange_thickness
                - top_flange_thickness
                - 2.0 * pna_lower_flange
            )
            + plastic_modulus_x_lower_upper_part
        )
        plastic_modulus_x_upper_web_part: Annotated[
            float,
            symbol(
                id="Z_x3_temp",
                glyph="Z_{x,3,temp}",
                description="Candidate web term (PNA in upper flange)",
                unit="mm^3",
            ),
        ] = (web_thickness * web_depth) * (
            pna_upper_flange - bottom_flange_thickness - web_depth / 2.0
        )
        plastic_modulus_x_upper_flange: Annotated[
            float,
            symbol(
                id="Z_x3",
                glyph="Z_{x,3}",
                description="Candidate plastic modulus about x-axis (PNA in upper flange)",
                unit="mm^3",
            ),
        ] = (
            (bottom_flange_width * bottom_flange_thickness)
            * (pna_upper_flange - bottom_flange_thickness / 2.0)
            + plastic_modulus_x_upper_web_part
            + top_flange_width * (section_depth - pna_upper_flange) ** 2 / 2.0
            + top_flange_width
            * (section_depth - top_flange_thickness - pna_upper_flange) ** 2
            / 2.0
        )
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x_final",
                glyph="Z_{x,final}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = (
            plastic_modulus_x_web
            if lower_flange_area <= area / 2.0 and upper_flange_area <= area / 2.0
            else plastic_modulus_x_lower_flange
            if lower_flange_area > area / 2.0
            else plastic_modulus_x_upper_flange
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
            bottom_flange_thickness * bottom_flange_width**2 / 4.0
            + web_depth * web_thickness**2 / 4.0
            + top_flange_thickness * top_flange_width**2 / 4.0
        )

    return {
        "web_depth": web_depth,
        "area": area,
        "perimeter": perimeter,
        "centroid_x": centroid_x,
        "centroid_y": centroid_y,
        "second_moment_x_gross": second_moment_x_gross,
        "second_moment_x_cutout": second_moment_x_cutout,
        "second_moment_x": second_moment_x,
        "second_moment_y": second_moment_y,
        "polar_moment_z": polar_moment_z,
        "radius_gyration_x": radius_gyration_x,
        "radius_gyration_y": radius_gyration_y,
        "elastic_modulus_x": elastic_modulus_x,
        "elastic_modulus_y": elastic_modulus_y,
        "upper_flange_area": upper_flange_area,
        "lower_flange_area": lower_flange_area,
        "pna_web": pna_web,
        "pna_lower_flange": pna_lower_flange,
        "pna_upper_flange": pna_upper_flange,
        "plastic_modulus_x_web_upper_part": plastic_modulus_x_web_upper_part,
        "plastic_modulus_x_web": plastic_modulus_x_web,
        "plastic_modulus_x_lower_upper_part": plastic_modulus_x_lower_upper_part,
        "plastic_modulus_x_lower_flange": plastic_modulus_x_lower_flange,
        "plastic_modulus_x_upper_web_part": plastic_modulus_x_upper_web_part,
        "plastic_modulus_x_upper_flange": plastic_modulus_x_upper_flange,
        "plastic_modulus_x": plastic_modulus_x,
        "plastic_modulus_y": plastic_modulus_y,
    }
