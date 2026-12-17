"""Section properties for a hollow elliptical cross-section."""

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
    id="hollow-ellipse-section-properties",
    title="Hollow ellipse section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/08-basic-section-properties-hollow-ellipse-wsw5d4a65c3.json",
        "ogSourceId": "wsw5d4a65c3",
    },
)
@section(id="hollow-ellipse", title="Hollow elliptical section", root=True)
def calculate(
    outer_major_axis: Annotated[
        float,
        symbol(
            glyph="a_{out}",
            description="Outer horizontal (x-axis) diameter",
            unit="mm",
        ),
    ] = 10.0,
    inner_major_axis: Annotated[
        float,
        symbol(
            glyph='a_{"in"}',
            description="Inner horizontal (x-axis) diameter",
            unit="mm",
        ),
    ] = 4.0,
    outer_minor_axis: Annotated[
        float,
        symbol(
            glyph="b_{out}",
            description="Outer vertical (y-axis) diameter",
            unit="mm",
        ),
    ] = 5.0,
    inner_minor_axis: Annotated[
        float,
        symbol(
            glyph='b_{"in"}',
            description="Inner vertical (y-axis) diameter",
            unit="mm",
        ),
    ] = 2.0,
) -> CalculationResults:
    assert outer_major_axis > 0, "Outer major axis must be positive"
    assert inner_major_axis > 0, "Inner major axis must be positive"
    assert outer_minor_axis > 0, "Outer minor axis must be positive"
    assert inner_minor_axis > 0, "Inner minor axis must be positive"
    assert (
        outer_major_axis > inner_major_axis
    ), "Outer major axis must be greater than inner major axis"
    assert (
        outer_minor_axis > inner_minor_axis
    ), "Outer minor axis must be greater than inner minor axis"
    text(
        id="scope",
        content=(
            "Geometric properties of two concentric, axis-aligned ellipses forming a "
            "hollow elliptical cross-section (wall thickness need not be uniform). "
            "Inputs a_out, a_in (along x) and b_out, b_in (along y) are full axis "
            "diameters, valid for any a_out > a_in > 0 and b_out > b_in > 0 "
            "(a_out >= b_out is not enforced). Axes x, y, and out-of-plane z pass "
            "through the centroid C; reference axes x_1 and y_1 are tangent to the "
            "bottom and left outer edges, meeting at the bounding-box vertex for z_1. "
            "Perimeters P_t (outer only, excluding inner) and P_t,inner use "
            "Ramanujan's first approximation (within 0.0003% at a / b = 2; approaches "
            "-0.42% in the slender limit). J_z and J_z1 are geometric polar moments of "
            "inertia (I_x + I_y and I_x1 + I_y1), not the Saint-Venant torsion "
            "constant. Geometric properties only; does not establish structural "
            "capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Hollow elliptical cross-section showing outer/inner full axis diameters and reference axes (schematic, not to scale).",
        alt="Hollow elliptical cross-section with outer diameters a_out and b_out, inner diameters a_in and b_in, centroid C, centroidal axes x and y, tangent axes x_1 and y_1, and bounding-box vertex z_1.",
    )

    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = (
        math.pi
        / 4.0
        * (outer_major_axis * outer_minor_axis - inner_major_axis * inner_minor_axis)
    )
    outer_perimeter: Annotated[
        float,
        symbol(
            id="P_t",
            glyph="P_{t}",
            description="Outer perimeter (approx.)",
            unit="mm",
            comment="Excludes inner perimeter.",
        ),
    ] = (
        math.pi
        / 2.0
        * (
            3.0 * (outer_major_axis + outer_minor_axis)
            - math.sqrt(
                (3.0 * outer_major_axis + outer_minor_axis)
                * (outer_major_axis + 3.0 * outer_minor_axis)
            )
        )
    )
    inner_perimeter: Annotated[
        float,
        symbol(
            id="P_t_inner",
            glyph='P_{"t,inner"}',
            description="Inner perimeter (approx.)",
            unit="mm",
        ),
    ] = (
        math.pi
        / 2.0
        * (
            3.0 * (inner_major_axis + inner_minor_axis)
            - math.sqrt(
                (3.0 * inner_major_axis + inner_minor_axis)
                * (inner_major_axis + 3.0 * inner_minor_axis)
            )
        )
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid distance along x (from y1-axis)",
            unit="mm",
        ),
    ] = outer_major_axis / 2.0
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid distance along y (from x1-axis)",
            unit="mm",
        ),
    ] = outer_minor_axis / 2.0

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
            math.pi
            * (
                outer_major_axis * outer_minor_axis**3
                - inner_major_axis * inner_minor_axis**3
            )
            / 64.0
        )
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            math.pi
            * (
                outer_major_axis**3 * outer_minor_axis
                - inner_major_axis**3 * inner_minor_axis
            )
            / 64.0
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
                description="Polar moment of inertia about bounding-box vertex (z1-axis)",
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
            outer_major_axis * outer_minor_axis**2
            - inner_major_axis * inner_minor_axis**2
        ) / 6.0
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = (
            outer_minor_axis * outer_major_axis**2
            - inner_minor_axis * inner_major_axis**2
        ) / 6.0

    return {
        "area": area,
        "outer_perimeter": outer_perimeter,
        "inner_perimeter": inner_perimeter,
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
