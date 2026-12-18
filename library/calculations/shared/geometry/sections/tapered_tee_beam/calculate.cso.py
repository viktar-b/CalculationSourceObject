"""Section properties for a tapered tee-beam cross-section."""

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
    id="tapered-tee-beam-section-properties",
    title="Tapered tee-beam section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/16-basic-section-properties-tapered-tee-beam-wsw1ecc831d.json",
        "ogSourceId": "wsw1ecc831d",
        "keyOutputs": [
            "area",
            "centroid_y",
            "second_moment_x",
            "radius_gyration_x",
            "elastic_modulus_x",
            "plastic_modulus_x",
            "plastic_modulus_y",
        ],
    },
)
@section(id="tapered-tee-beam", title="Tapered tee-beam section", root=True)
def calculate(
    depth: Annotated[
        float,
        symbol(glyph="d_{t}", description="Depth", unit="mm"),
        bounds(gt=0),
    ] = 100.0,
    breadth: Annotated[
        float,
        symbol(glyph="b_{t}", description="Breadth", unit="mm"),
        bounds(gt=0),
    ] = 50.0,
    flange_thickness: Annotated[
        float,
        symbol(glyph="s_{t}", description="Flange thickness", unit="mm"),
        bounds(gt=0),
    ] = 10.0,
    major_web_thickness: Annotated[
        float,
        symbol(glyph="T_{t}", description="Major web thickness", unit="mm"),
        bounds(gt=0),
    ] = 10.0,
    minor_web_thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Minor web thickness", unit="mm"),
        bounds(gt=0),
    ] = 10.0,
) -> CalculationResults:
    assert depth > flange_thickness, "Depth must exceed flange thickness"
    assert (
        breadth >= major_web_thickness
    ), "Breadth must be at least major web thickness"
    assert (
        major_web_thickness >= minor_web_thickness
    ), "Major web thickness must be at least minor web thickness"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tapered tee-beam cross-section with centroid C and axes x, y, x_1, and "
            "y_1."
        ),
        alt="Tapered tee-beam cross-section with top flange of breadth b_t and thickness s_t, trapezoidal web of depth a_t tapering from T_t at the flange junction to t_t at the bottom tip, total depth d_t, centroid C located by C_x and C_y, centroidal axes x and y, and edge axes x_1 and y_1.",
    )
    text(
        id="scope",
        content=(
            "Sharp-cornered, symmetric tapered tee-beam.\n\n"
            "- Principal axes x and y meet at C. Axis x_1 sits at the web tip, and y_1 "
            "sits on the left flange edge.\n"
            "- Measure y_f, y_w, and C_y upward from x_1, and y_PNA downward from the "
            "top fibre.\n"
            "- Web tip governs S_x. S, Z, and K match W_el, W_pl, and i.\n"
            "- Excludes fillets, weak-axis terms (I_y, I_y1, K_y, S_y), warping, and "
            "I_T."
        ),
    )

    web_depth: Annotated[
        float, symbol(id="a_t", glyph="a_{t}", description="Clear web depth", unit="mm")
    ] = depth - flange_thickness
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = (
        breadth * flange_thickness
        + web_depth * (major_web_thickness + minor_web_thickness) / 2.0
    )
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = (
        2.0 * flange_thickness
        + breadth
        + (breadth - major_web_thickness)
        + minor_web_thickness
        + 2.0
        * math.sqrt(
            ((major_web_thickness - minor_web_thickness) / 2.0) ** 2 + web_depth**2
        )
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Centroid offset along x from y1",
            unit="mm",
        ),
    ] = breadth / 2.0
    flange_area: Annotated[
        float,
        symbol(id="A_f", glyph="A_{f}", description="Flange area", unit="mm^2"),
    ] = breadth * flange_thickness
    flange_centroid_y: Annotated[
        float,
        symbol(
            id="y_f",
            glyph="y_{f}",
            description="Flange centroid",
            unit="mm",
            comment="Measured upward from x1 (bottom web tip)",
        ),
    ] = web_depth + flange_thickness / 2.0
    web_area: Annotated[
        float, symbol(id="A_w", glyph="A_{w}", description="Web area", unit="mm^2")
    ] = (major_web_thickness + minor_web_thickness) / 2.0 * web_depth
    web_centroid_y: Annotated[
        float,
        symbol(
            id="y_w",
            glyph="y_{w}",
            description="Web centroid",
            unit="mm",
            comment="Measured upward from x1 (bottom web tip)",
        ),
    ] = (web_depth / 3.0) * (
        (2.0 * major_web_thickness + minor_web_thickness)
        / (major_web_thickness + minor_web_thickness)
    )
    centroid_y: Annotated[
        float,
        symbol(
            id="C_y",
            glyph="C_{y}",
            description="Centroid offset along y from x1",
            unit="mm",
            comment="Measured upward from x1 (bottom web tip)",
        ),
    ] = (flange_area * flange_centroid_y + web_area * web_centroid_y) / area

    with document_section(
        id="inertia", title="Second moments of area and elastic modulus"
    ):
        flange_second_moment_x: Annotated[
            float,
            symbol(
                id="I_xf",
                glyph="I_{x,f}",
                description="Flange term",
                unit="mm^4",
            ),
        ] = (
            breadth * flange_thickness**3 / 12.0
            + flange_area * (flange_centroid_y - centroid_y) ** 2
        )
        web_second_moment_x: Annotated[
            float,
            symbol(
                id="I_xw",
                glyph="I_{x,w}",
                description="Web term",
                unit="mm^4",
            ),
        ] = (
            web_depth**3 * (minor_web_thickness + 3.0 * major_web_thickness) / 12.0
            - web_area * web_centroid_y**2
            + web_area * (web_centroid_y - centroid_y) ** 2
        )
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = flange_second_moment_x + web_second_moment_x
        second_moment_x1: Annotated[
            float,
            symbol(
                id="I_x1",
                glyph="I_{x_1}",
                description="Second moment of area about x1-axis",
                unit="mm^4",
            ),
        ] = (
            breadth * flange_thickness**3 / 12.0
            + breadth * flange_thickness * (web_depth + flange_thickness / 2.0) ** 2
            + (web_depth**3 / 12.0)
            * (minor_web_thickness + 3.0 * major_web_thickness)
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
        radius_gyration_x1: Annotated[
            float,
            symbol(
                id="K_x1",
                glyph="K_{x_1}",
                description="Radius of gyration about x1-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_x1 / area)
        elastic_modulus_x: Annotated[
            float,
            symbol(
                id="S_x",
                glyph="S_{x}",
                description="Elastic section modulus about x-axis",
                unit="mm^3",
                comment="Minimum value at the bottom web tip",
            ),
        ] = second_moment_x / centroid_y

    with document_section(
        id="plastic-modulus-x", title="Plastic section modulus about x-axis"
    ):
        web_taper_rate: Annotated[
            float,
            symbol(
                id="m_t",
                glyph="m_{t}",
                description="Web width taper rate",
                unit="",
                comment="Negative or zero when tapering downward (t_t ≤ T_t)",
            ),
        ] = (minor_web_thickness - major_web_thickness) / web_depth
        pna_depth_x: Annotated[
            float,
            symbol(
                id="y_PNA",
                glyph="y_{PNA}",
                description="Plastic neutral axis about x-axis",
                unit="mm",
                comment="Measured downward from top of flange",
            ),
        ] = (
            area / (2.0 * breadth)
            if area / 2.0 <= flange_area
            else flange_thickness
            + (web_area - flange_area)
            / (
                major_web_thickness
                + math.sqrt(
                    major_web_thickness**2
                    + web_taper_rate * (web_area - flange_area)
                )
            )
        )
        text(
            id="pna-web-note",
            content=(
                "Parameters z_PNA to Z_w,b are active only when the PNA lies in the "
                "web (y_PNA > s_t)."
            ),
        )
        pna_depth_in_web: Annotated[
            float,
            symbol(
                id="z_PNA",
                glyph="z_{PNA}",
                description="Plastic neutral axis depth in web",
                unit="mm",
            ),
        ] = pna_depth_x - flange_thickness
        web_thickness_at_pna: Annotated[
            float,
            symbol(
                id="w_PNA",
                glyph="w_{PNA}",
                description="Web thickness at plastic neutral axis",
                unit="mm",
            ),
        ] = major_web_thickness + web_taper_rate * pna_depth_in_web
        upper_web_area: Annotated[
            float,
            symbol(
                id="A_wt",
                glyph="A_{w,t}",
                description="Upper web area above PNA",
                unit="mm^2",
            ),
        ] = pna_depth_in_web * (major_web_thickness + web_thickness_at_pna) / 2.0
        upper_web_centroid_distance: Annotated[
            float,
            symbol(
                id="y_ct",
                glyph="y_{c,t}",
                description="Upper web centroid distance from PNA",
                unit="mm",
            ),
        ] = (
            pna_depth_in_web
            * (2.0 * major_web_thickness + web_thickness_at_pna)
            / (3.0 * (major_web_thickness + web_thickness_at_pna))
        )
        upper_web_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_wt",
                glyph="Z_{w,t}",
                description="Upper web plastic modulus contribution",
                unit="mm^3",
            ),
        ] = upper_web_area * upper_web_centroid_distance
        lower_web_area: Annotated[
            float,
            symbol(
                id="A_wb",
                glyph="A_{w,b}",
                description="Lower web area below PNA",
                unit="mm^2",
            ),
        ] = (
            (depth - pna_depth_x)
            * (web_thickness_at_pna + minor_web_thickness)
            / 2.0
        )
        lower_web_centroid_distance: Annotated[
            float,
            symbol(
                id="y_cb",
                glyph="y_{c,b}",
                description="Lower web centroid distance from PNA",
                unit="mm",
            ),
        ] = (
            (depth - pna_depth_x)
            * (web_thickness_at_pna + 2.0 * minor_web_thickness)
            / (3.0 * (web_thickness_at_pna + minor_web_thickness))
        )
        lower_web_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_wb",
                glyph="Z_{w,b}",
                description="Lower web plastic modulus contribution",
                unit="mm^3",
            ),
        ] = lower_web_area * lower_web_centroid_distance
        plastic_modulus_x: Annotated[
            float,
            symbol(
                id="Z_x",
                glyph="Z_{x}",
                description="Plastic section modulus about x-axis",
                unit="mm^3",
            ),
        ] = (
            breadth * pna_depth_x**2 / 2.0
            + breadth * (flange_thickness - pna_depth_x) ** 2 / 2.0
            + web_area * (depth - web_centroid_y - pna_depth_x)
            if pna_depth_x <= flange_thickness
            else flange_area * (pna_depth_x - flange_thickness / 2.0)
            + upper_web_plastic_modulus
            + lower_web_plastic_modulus
        )

    with document_section(
        id="plastic-modulus-y", title="Plastic section modulus about y-axis"
    ):
        pna_position_y: Annotated[
            float,
            symbol(
                id="x_PNA",
                glyph="x_{PNA}",
                description="Plastic neutral axis about y-axis",
                unit="mm",
                comment="Measured along x from y1 (coincides with y by symmetry)",
            ),
        ] = centroid_x
        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_y",
                glyph="Z_{y}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = flange_thickness * breadth**2 / 4.0 + (web_depth / 4.0) * (
            major_web_thickness * minor_web_thickness
            + (minor_web_thickness - major_web_thickness) ** 2 / 3.0
        )

    return {
        "web_depth": web_depth,
        "area": area,
        "perimeter": perimeter,
        "centroid_x": centroid_x,
        "flange_area": flange_area,
        "flange_centroid_y": flange_centroid_y,
        "web_area": web_area,
        "web_centroid_y": web_centroid_y,
        "centroid_y": centroid_y,
        "flange_second_moment_x": flange_second_moment_x,
        "web_second_moment_x": web_second_moment_x,
        "second_moment_x": second_moment_x,
        "second_moment_x1": second_moment_x1,
        "radius_gyration_x": radius_gyration_x,
        "radius_gyration_x1": radius_gyration_x1,
        "elastic_modulus_x": elastic_modulus_x,
        "web_taper_rate": web_taper_rate,
        "pna_depth_x": pna_depth_x,
        "pna_depth_in_web": pna_depth_in_web,
        "web_thickness_at_pna": web_thickness_at_pna,
        "upper_web_area": upper_web_area,
        "upper_web_centroid_distance": upper_web_centroid_distance,
        "upper_web_plastic_modulus": upper_web_plastic_modulus,
        "lower_web_area": lower_web_area,
        "lower_web_centroid_distance": lower_web_centroid_distance,
        "lower_web_plastic_modulus": lower_web_plastic_modulus,
        "plastic_modulus_x": plastic_modulus_x,
        "pna_position_y": pna_position_y,
        "plastic_modulus_y": plastic_modulus_y,
    }
