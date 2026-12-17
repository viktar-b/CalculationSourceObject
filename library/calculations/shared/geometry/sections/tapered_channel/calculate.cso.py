"""Section properties for a tapered-flange channel (C-section) cross-section."""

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
    id="tapered-channel-section-properties",
    title="Tapered channel section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/14-basic-section-properties-tapered-channel-wsw7a6b58e2.json",
        "ogSourceId": "wsw7a6b58e2",
    },
)
@section(id="tapered_channel", title="Tapered channel section", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="d_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    section_breadth: Annotated[
        float, symbol(glyph="b_{t}", description="Section breadth", unit="mm")
    ] = 50.0,
    outer_flange_thickness: Annotated[
        float, symbol(glyph="s_{t}", description="Outer flange thickness", unit="mm")
    ] = 8.0,
    inner_flange_thickness: Annotated[
        float, symbol(glyph="n_{t}", description="Inner flange thickness", unit="mm")
    ] = 10.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 10.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_breadth > 0, "Section breadth must be positive"
    assert outer_flange_thickness > 0, "Outer flange thickness must be positive"
    assert inner_flange_thickness > 0, "Inner flange thickness must be positive"
    assert web_thickness > 0, "Web thickness must be positive"
    assert (
        inner_flange_thickness >= outer_flange_thickness
    ), "Inner flange thickness must be greater than or equal to outer flange thickness"
    assert (
        2 * inner_flange_thickness < section_depth
    ), "Twice the inner flange thickness must be less than the section depth"
    assert (
        web_thickness < section_breadth
    ), "Web thickness must be less than the section breadth"

    text(
        id="scope",
        content=(
            "Geometric properties of a symmetric tapered-flange channel (C-section) of "
            "overall depth d_t, breadth b_t, web thickness t_w, and flat outer flange "
            "faces whose thickness tapers linearly from n_t at the inner web face to s_t "
            "at the flange tips (n_t >= s_t), opening in the positive x-direction with "
            "sharp corners (no root fillets). Axes x and y pass through the centroid C; "
            "reference axes x_1 and y_1 lie along the bottom outer face and left outer web "
            "face. Because n_t >= s_t, 2*n_t < d_t, and t_w < b_t, C_x < b_t/2 so S_y is "
            "governed by the flange tips at x = b_t. Fixes relative to the original export "
            "(all verified against exact polygon integrals across web-PNA, flange-PNA, and "
            "zero-taper cases): (1) P_t used 2*(L_t + 2*s_t) instead of d_t + L_t + 2*s_t, "
            "undercounting by 2*(n_t - s_t); (2) g_t omitted a factor of 2 in the "
            "denominator, giving twice the single-flange slope (unit normalized to empty); "
            "(3) y_{trapz,bot} used n_t - y_0 instead of y_0 from the bottom outer face; "
            "(4) x_{trapz} used b_t/3 instead of a_{h,t}/3; (5) I_{x,f} and I_{y,f} "
            "used rectangular formulas based only on s_t instead of exact right-trapezoid "
            "centroidal inertias (and I_{y,f} was missing unit mm^4), propagating into "
            "I_x, I_y, I_{x_1}, I_{y_1}, J_z, J_{z_1}, radii of gyration, S_x, and S_y; "
            "(6) u_{quad,term} omitted -n_t and divided by k_t without guarding k_t = 0, "
            "replaced by the rationalized root (A_t/2 - A_w)/(n_t + sqrt(n_t^2 + "
            "k_t*(A_t/2 - A_w))) returning 0 when A_t/2 <= A_w; (7) x_{PNA} omitted t_w + "
            "in the zero-taper flange-PNA branch; (8) Z_x and Z_y glyphs and section "
            "headings were swapped (and typo 'sextion' fixed). Geometric properties only; "
            "does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tapered channel cross-section showing depth d_t, breadth b_t, outer and inner "
            "flange thicknesses s_t and n_t, web thickness t_w, clear depths h_t and L_t, "
            "taper dimensions a_{h,t} and a_{v,t}, centroid C, and reference axes."
        ),
        alt=(
            "Tapered-flange channel cross-section opening to the right with depth d_t, "
            "breadth b_t, web thickness t_w, flanges tapering from inner thickness n_t to "
            "outer thickness s_t across horizontal segment a_{h,t} and vertical drop "
            "a_{v,t}, clear depths h_t at the tips and L_t at the web, centroid C at "
            "C_x and C_y, centroidal axes x and y, and edge axes x_1 and y_1."
        ),
    )

    flange_clear_depth: Annotated[
        float,
        symbol(
            id="h_t",
            glyph="h_{t}",
            description="Flange to flange depth",
            unit="mm",
        ),
    ] = (
        section_depth - 2.0 * outer_flange_thickness
    )
    web_depth: Annotated[
        float, symbol(id="L_t", glyph="L_{t}", description="Web depth", unit="mm")
    ] = (
        section_depth - 2.0 * inner_flange_thickness
    )
    taper_horizontal: Annotated[
        float,
        symbol(
            id="a_ht",
            glyph="a_{h,t}",
            description="Tapered horizontal flange segment",
            unit="mm",
        ),
    ] = (
        section_breadth - web_thickness
    )
    taper_vertical: Annotated[
        float,
        symbol(
            id="a_vt",
            glyph="a_{v,t}",
            description="Tapered vertical flange segment",
            unit="mm",
        ),
    ] = (
        inner_flange_thickness - outer_flange_thickness
    )
    flange_area: Annotated[
        float,
        symbol(
            id="A_trapz",
            glyph="A_{trapz}",
            description="Area of the trapezoidal segment",
            unit="mm^2",
        ),
    ] = ((outer_flange_thickness + inner_flange_thickness) / 2.0) * taper_horizontal
    web_area: Annotated[
        float,
        symbol(
            id="A_w",
            glyph="A_{w}",
            description="Area of the rectangular web",
            unit="mm^2",
        ),
    ] = (
        section_depth * web_thickness
    )
    area: Annotated[
        float, symbol(id="A_t", glyph="A_{t}", description="Area", unit="mm^2")
    ] = (
        2.0 * flange_area + web_area
    )
    perimeter: Annotated[
        float, symbol(id="P_t", glyph="P_{t}", description="Perimeter", unit="mm")
    ] = (
        section_depth
        + web_depth
        + 2.0
        * (
            section_breadth
            + outer_flange_thickness
            + math.sqrt(taper_horizontal**2 + taper_vertical**2)
        )
    )
    taper_slope: Annotated[
        float,
        symbol(
            id="g_t",
            glyph="g_{t}",
            description="Slope of tapered segment",
            unit="",
            comment="Single-flange inner-face slope magnitude",
        ),
    ] = (
        taper_vertical / taper_horizontal
    )
    flange_top_centroid_y: Annotated[
        float,
        symbol(
            id="y_trapz_top",
            glyph='y_{trapz,"top"}',
            description="Top trapezoidal flange centroid (y-axis)",
            unit="mm",
        ),
    ] = section_depth - (
        outer_flange_thickness**2
        + outer_flange_thickness * inner_flange_thickness
        + inner_flange_thickness**2
    ) / (3.0 * (outer_flange_thickness + inner_flange_thickness))
    web_centroid_y: Annotated[
        float,
        symbol(id="y_w", glyph="y_{w}", description="Web centroid (y-axis)", unit="mm"),
    ] = (
        section_depth / 2.0
    )
    flange_bottom_centroid_y: Annotated[
        float,
        symbol(
            id="y_trapz_bot",
            glyph='y_{trapz,"bot"}',
            description="Bottom trapezoidal flange centroid (y-axis)",
            unit="mm",
        ),
    ] = (
        outer_flange_thickness**2
        + outer_flange_thickness * inner_flange_thickness
        + inner_flange_thickness**2
    ) / (
        3.0 * (outer_flange_thickness + inner_flange_thickness)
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
    flange_local_centroid_x: Annotated[
        float,
        symbol(
            id="x_trapz",
            glyph="x_{trapz}",
            description="Trapezoidal flange centroid from inner web face",
            unit="mm",
        ),
    ] = (taper_horizontal / 3.0) * (
        (2.0 * outer_flange_thickness + inner_flange_thickness)
        / (outer_flange_thickness + inner_flange_thickness)
    )
    web_centroid_x: Annotated[
        float,
        symbol(id="x_w", glyph="x_{w}", description="Web centroid (x-axis)", unit="mm"),
    ] = (
        web_thickness / 2.0
    )
    flange_centroid_x: Annotated[
        float,
        symbol(
            id="x_f",
            glyph="x_{f}",
            description="Trapezoidal flange centroid from outer web face",
            unit="mm",
        ),
    ] = (
        web_thickness + flange_local_centroid_x
    )
    centroid_x: Annotated[
        float,
        symbol(
            id="C_x",
            glyph="C_{x}",
            description="Distance to centroid (x-axis)",
            unit="mm",
        ),
    ] = (web_area * web_centroid_x + 2.0 * flange_area * flange_centroid_x) / area

    with document_section(
        id="inertia", title="Second moments of area and elastic moduli"
    ):
        flange_centroid_offset_y: Annotated[
            float,
            symbol(
                id="y_0",
                glyph="y_{0}",
                description="Trapezoidal flange centroid distance from outer face",
                unit="mm",
            ),
        ] = flange_bottom_centroid_y
        flange_axis_offset_y: Annotated[
            float,
            symbol(
                id="delta_y",
                glyph="delta_{y}",
                description="Vertical distance between section and flange centroids",
                unit="mm",
            ),
        ] = (
            section_depth / 2.0 - flange_centroid_offset_y
        )
        web_second_moment_x: Annotated[
            float,
            symbol(
                id="I_xw",
                glyph="I_{x,w}",
                description="Web second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = (web_thickness * section_depth**3) / 12.0
        flange_second_moment_x: Annotated[
            float,
            symbol(
                id="I_xf",
                glyph="I_{x,f}",
                description="Flange centroidal second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = (
            taper_horizontal
            * (outer_flange_thickness + inner_flange_thickness)
            * (outer_flange_thickness**2 + inner_flange_thickness**2)
        ) / 12.0 - flange_area * flange_centroid_offset_y**2
        second_moment_x: Annotated[
            float,
            symbol(
                id="I_x",
                glyph="I_{x}",
                description="Second moment of area about x-axis",
                unit="mm^4",
            ),
        ] = web_second_moment_x + 2.0 * (
            flange_second_moment_x + flange_area * flange_axis_offset_y**2
        )
        web_second_moment_y: Annotated[
            float,
            symbol(
                id="I_yw",
                glyph="I_{y,w}",
                description="Web second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (section_depth * web_thickness**3) / 12.0
        flange_second_moment_y: Annotated[
            float,
            symbol(
                id="I_yf",
                glyph="I_{y,f}",
                description="Flange centroidal second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            taper_horizontal**3
            * (
                outer_flange_thickness**2
                + 4.0 * outer_flange_thickness * inner_flange_thickness
                + inner_flange_thickness**2
            )
        ) / (36.0 * (outer_flange_thickness + inner_flange_thickness))
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (
            web_second_moment_y
            + web_area * (web_centroid_x - centroid_x) ** 2
            + 2.0
            * (
                flange_second_moment_y
                + flange_area * (flange_centroid_x - centroid_x) ** 2
            )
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
                description="Polar moment of inertia about centre",
                unit="mm^4",
            ),
        ] = (
            second_moment_x + second_moment_y
        )
        polar_moment_z1: Annotated[
            float,
            symbol(
                id="J_z1",
                glyph="J_{z_1}",
                description="Polar moment of inertia about vertex",
                unit="mm^4",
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
                comment="Minimum value located at the tips of the flanges",
            ),
        ] = second_moment_y / (section_breadth - centroid_x)

    with document_section(
        id="plastic_x", title="Plastic section modulus about x-axis"
    ):
        plastic_neutral_axis_y: Annotated[
            float,
            symbol(
                id="y_PNA",
                glyph="y_{PNA}",
                description="Plastic neutral axis about x-axis",
                unit="mm",
            ),
        ] = (
            section_depth / 2.0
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
            (web_thickness * section_depth**2) / 4.0
            + (
                section_depth
                * taper_horizontal
                * (outer_flange_thickness + inner_flange_thickness)
            )
            / 2.0
            - (taper_horizontal / 3.0)
            * (
                outer_flange_thickness**2
                + outer_flange_thickness * inner_flange_thickness
                + inner_flange_thickness**2
            )
        )

    with document_section(
        id="plastic_y", title="Plastic section modulus about y-axis"
    ):
        taper_rate: Annotated[
            float,
            symbol(
                id="k_t",
                glyph="k_{t}",
                description="Flange thickness taper rate",
                unit="",
            ),
        ] = (outer_flange_thickness - inner_flange_thickness) / taper_horizontal
        flange_pna_offset: Annotated[
            float,
            symbol(
                id="u_quad_term",
                glyph="u_{quad,term}",
                description="Plastic neutral axis offset into flanges",
                unit="mm",
                comment="Zero when the plastic neutral axis lies in the web",
            ),
        ] = (
            0.0
            if area / 2.0 <= web_area
            else (area / 2.0 - web_area)
            / (
                inner_flange_thickness
                + math.sqrt(
                    inner_flange_thickness**2 + taper_rate * (area / 2.0 - web_area)
                )
            )
        )
        plastic_neutral_axis_x: Annotated[
            float,
            symbol(
                id="x_PNA",
                glyph="x_{PNA}",
                description="Plastic neutral axis about y-axis",
                unit="mm",
            ),
        ] = (
            area / (2.0 * section_depth)
            if area / 2.0 <= web_area
            else web_thickness + flange_pna_offset
        )
        web_plastic_modulus_y_web: Annotated[
            float,
            symbol(
                id="Z_w_pna_web",
                glyph="Z_{w,pna,web}",
                description="Web contribution to plastic modulus (PNA in web)",
                unit="mm^3",
            ),
        ] = section_depth * (
            plastic_neutral_axis_x**2 / 2.0
            + (web_thickness - plastic_neutral_axis_x) ** 2 / 2.0
        )
        flange_plastic_modulus_y_web: Annotated[
            float,
            symbol(
                id="Z_f_pna_web",
                glyph="Z_{f,pna,web}",
                description="Flange contribution to plastic modulus (PNA in web)",
                unit="mm^3",
            ),
        ] = (web_thickness - plastic_neutral_axis_x) * taper_horizontal * (
            outer_flange_thickness + inner_flange_thickness
        ) + (taper_horizontal**2 / 3.0) * (
            inner_flange_thickness + 2.0 * outer_flange_thickness
        )
        web_plastic_modulus_y_flange: Annotated[
            float,
            symbol(
                id="Z_w_pna_flange",
                glyph="Z_{w,pna,flange}",
                description="Web contribution to plastic modulus (PNA in flanges)",
                unit="mm^3",
            ),
        ] = section_depth * (
            plastic_neutral_axis_x * web_thickness - web_thickness**2 / 2.0
        )
        pna_past_web: Annotated[
            float,
            symbol(
                id="e_t",
                glyph="e_{t}",
                description="Offset of plastic neutral axis past inner web face",
                unit="mm",
            ),
        ] = (
            plastic_neutral_axis_x - web_thickness
        )
        flange_plastic_modulus_y_flange_rect: Annotated[
            float,
            symbol(
                id="Z_f_rect",
                glyph="Z_{f,rect}",
                description="Uniform-thickness flange term (PNA in flanges)",
                unit="mm^3",
            ),
        ] = inner_flange_thickness * (
            pna_past_web**2 / 2.0 + (taper_horizontal - pna_past_web) ** 2 / 2.0
        )
        flange_plastic_modulus_y_flange_taper: Annotated[
            float,
            symbol(
                id="Z_f_taper",
                glyph="Z_{f,taper}",
                description="Taper flange term (PNA in flanges)",
                unit="mm^3",
            ),
        ] = taper_rate * (
            pna_past_web**3 / 6.0
            + (taper_horizontal**3 - pna_past_web**3) / 3.0
            - (pna_past_web * (taper_horizontal**2 - pna_past_web**2)) / 2.0
        )
        flange_plastic_modulus_y_flange: Annotated[
            float,
            symbol(
                id="Z_f_pna_flange",
                glyph="Z_{f,pna,flange}",
                description="Flange contribution to plastic modulus (PNA in flanges)",
                unit="mm^3",
            ),
        ] = 2.0 * (
            flange_plastic_modulus_y_flange_rect
            + flange_plastic_modulus_y_flange_taper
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
            web_plastic_modulus_y_web + flange_plastic_modulus_y_web
            if plastic_neutral_axis_x <= web_thickness
            else web_plastic_modulus_y_flange + flange_plastic_modulus_y_flange
        )

    return {
        "flange_clear_depth": flange_clear_depth,
        "web_depth": web_depth,
        "taper_horizontal": taper_horizontal,
        "taper_vertical": taper_vertical,
        "flange_area": flange_area,
        "web_area": web_area,
        "area": area,
        "perimeter": perimeter,
        "taper_slope": taper_slope,
        "flange_top_centroid_y": flange_top_centroid_y,
        "web_centroid_y": web_centroid_y,
        "flange_bottom_centroid_y": flange_bottom_centroid_y,
        "centroid_y": centroid_y,
        "flange_local_centroid_x": flange_local_centroid_x,
        "web_centroid_x": web_centroid_x,
        "flange_centroid_x": flange_centroid_x,
        "centroid_x": centroid_x,
        "flange_centroid_offset_y": flange_centroid_offset_y,
        "flange_axis_offset_y": flange_axis_offset_y,
        "web_second_moment_x": web_second_moment_x,
        "flange_second_moment_x": flange_second_moment_x,
        "second_moment_x": second_moment_x,
        "web_second_moment_y": web_second_moment_y,
        "flange_second_moment_y": flange_second_moment_y,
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
        "plastic_neutral_axis_y": plastic_neutral_axis_y,
        "plastic_modulus_x": plastic_modulus_x,
        "taper_rate": taper_rate,
        "flange_pna_offset": flange_pna_offset,
        "plastic_neutral_axis_x": plastic_neutral_axis_x,
        "web_plastic_modulus_y_web": web_plastic_modulus_y_web,
        "flange_plastic_modulus_y_web": flange_plastic_modulus_y_web,
        "web_plastic_modulus_y_flange": web_plastic_modulus_y_flange,
        "pna_past_web": pna_past_web,
        "flange_plastic_modulus_y_flange_rect": flange_plastic_modulus_y_flange_rect,
        "flange_plastic_modulus_y_flange_taper": flange_plastic_modulus_y_flange_taper,
        "flange_plastic_modulus_y_flange": flange_plastic_modulus_y_flange,
        "plastic_modulus_y": plastic_modulus_y,
    }
