"""Pure 2D geometry helper for a tip strip clipped by a quarter-circle rounded toe on an angle leg."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)


@calculation(
    id="geometry-angle-toe-strip",
    title="Rounded-toe angle leg tip strip area and moments",
    metadata={
        "keyOutputs": [
            "strip_area",
            "horizontal_first_moment_about_back",
            "horizontal_second_moment_about_back",
            "vertical_first_moment_about_back",
            "vertical_second_moment_about_back",
        ],
    },
)
@section(id="angle-toe-strip", title="Rounded-toe strip geometry", root=True)
def calculate(
    leg_length: Annotated[
        float,
        symbol(
            glyph="h_{leg}",
            description="Outer angle leg length measured from outer heel back face to leg tip",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 150.0,
    thickness: Annotated[
        float,
        symbol(
            glyph="t_{t}",
            description="Constant angle leg thickness",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 12.0,
    toe_radius: Annotated[
        float,
        symbol(
            glyph="r_{toe}",
            description="Inner quarter-circle toe rounding radius",
            unit="mm",
        ),
        bounds(ge=0),
    ] = 8.0,
    strip_width: Annotated[
        float,
        symbol(
            glyph="b_{s}",
            description="Removed tip strip width measured inward from outer leg tip",
            unit="mm",
        ),
        bounds(ge=0),
    ] = 25.0,
) -> CalculationResults:
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness."
    assert toe_radius <= leg_length, "Toe radius must not exceed outer leg length."
    assert strip_width <= leg_length, "Strip width must not exceed outer leg length."

    text(
        id="scope",
        content=(
            "- Pure 2D geometry helper for a tip strip of width b_s removed inward from a rounded angle leg toe of radius r_toe.\n"
            "- Subtracts the missing inner toe spandrel overlap u_toe = min(b_s, r_toe) from the gross b_s * t_t rectangle.\n"
            "- Evaluates exact area and first/second moments about the outer leg back face for both horizontal and vertical leg orientations.\n"
            "- Reduces cleanly to rectangular strip formulas when r_toe = 0 or b_s = 0."
        ),
    )

    with document_section(id="overlap", title="Toe-spandrel overlap and strip area"):
        overlap_width: Annotated[
            float,
            symbol(
                id="u_toe",
                glyph="u_{toe}",
                description="Overlap width of removed strip inside the rounded toe zone [0, r_toe]",
                unit="mm",
            ),
        ] = min(1.0 * strip_width, 1.0 * toe_radius)

        safe_radius: Annotated[
            float,
            symbol(
                id="r_s",
                glyph="r_{s}",
                description="Positive guard radius for trigonometric evaluation when r_toe = 0",
                unit="mm",
            ),
        ] = 1.0 * toe_radius if toe_radius > 0.0 else 1.0

        delta_r: Annotated[
            float,
            symbol(
                id="delta_r",
                glyph="δ_{r}",
                description="Remaining radial distance r_toe - u_toe inside toe zone",
                unit="mm",
            ),
        ] = 1.0 * toe_radius - overlap_width

        chord_term: Annotated[
            float,
            symbol(
                id="g_toe",
                glyph="g_{toe}",
                description="Circular arc half-chord at overlap depth u_toe",
                unit="mm",
            ),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * overlap_width - overlap_width**2))

        sector_angle: Annotated[
            float,
            symbol(
                id="theta_toe",
                glyph="θ_{toe}",
                description="Circular arc sector angle swept over [0, u_toe]",
                unit="rad",
            ),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - overlap_width / safe_radius)))

        spandrel_area: Annotated[
            float,
            symbol(
                id="A_sp",
                glyph="A_{sp}",
                description="Missing toe-rounding spandrel area inside the removed strip",
                unit="mm^2",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else (
                toe_radius * overlap_width
                - 0.5 * toe_radius**2 * sector_angle
                + 0.5 * delta_r * chord_term
            )
        )

        strip_area: Annotated[
            float,
            symbol(
                id="A_strip",
                glyph="A_{strip}",
                description="Exact cross-sectional area of the rounded-toe removed strip",
                unit="mm^2",
            ),
        ] = strip_width * thickness - spandrel_area

    with document_section(
        id="horizontal-moments",
        title="Horizontal-leg strip moments about outer back face",
    ):
        flat_tip_thickness: Annotated[
            float,
            symbol(
                id="d_toe",
                glyph="d_{toe}",
                description="Remaining leg thickness at the outer tip (t_t - r_toe)",
                unit="mm",
            ),
        ] = 1.0 * thickness - 1.0 * toe_radius

        cubic_span: Annotated[
            float,
            symbol(
                id="k_cub",
                glyph="k_{cub}",
                description="Cubic radial span r_toe^3 - (r_toe - u_toe)^3",
                unit="mm^3",
            ),
        ] = toe_radius**3 - delta_r**3

        horizontal_spandrel_q: Annotated[
            float,
            symbol(
                id="Q_h_sp",
                glyph="Q_{h,sp}",
                description="First moment of missing toe spandrel slice about horizontal-leg back face",
                unit="mm^3",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else flat_tip_thickness * spandrel_area + cubic_span / 6.0
        )

        horizontal_first_moment_about_back: Annotated[
            float,
            symbol(
                id="Q_h_0",
                glyph="Q_{h,0}",
                description="First moment of horizontal-leg tip strip about outer back face",
                unit="mm^3",
            ),
        ] = 0.5 * strip_width * thickness**2 - horizontal_spandrel_q

        horizontal_arc_poly: Annotated[
            float,
            symbol(
                id="k_ha1",
                glyph="k_{h,1}",
                description="Polynomial and sector term of horizontal toe-spandrel inertia",
                unit="mm^4",
            ),
        ] = (
            toe_radius**3 * overlap_width / 3.0
            - 0.125 * toe_radius**4 * sector_angle
        )

        horizontal_arc_chord: Annotated[
            float,
            symbol(
                id="k_ha2",
                glyph="k_{h,2}",
                description="Chord term of horizontal toe-spandrel inertia",
                unit="mm^4",
            ),
        ] = delta_r * (chord_term**3 / 12.0 + 0.125 * toe_radius**2 * chord_term)

        horizontal_spandrel_i_arc: Annotated[
            float,
            symbol(
                id="I_h_arc",
                glyph="I_{h,arc}",
                description="Circular-arc second-moment integral term for horizontal-leg toe spandrel",
                unit="mm^4",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else horizontal_arc_poly + horizontal_arc_chord
        )

        horizontal_spandrel_i: Annotated[
            float,
            symbol(
                id="I_h_sp",
                glyph="I_{h,sp}",
                description="Second moment of missing toe spandrel slice about horizontal-leg back face",
                unit="mm^4",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else (
                flat_tip_thickness**2 * spandrel_area
                + flat_tip_thickness * cubic_span / 3.0
                + horizontal_spandrel_i_arc
            )
        )

        horizontal_second_moment_about_back: Annotated[
            float,
            symbol(
                id="I_h_0",
                glyph="I_{h,0}",
                description="Second moment of horizontal-leg tip strip about outer back face",
                unit="mm^4",
            ),
        ] = (1.0 / 3.0) * strip_width * thickness**3 - horizontal_spandrel_i

    with document_section(
        id="vertical-moments",
        title="Vertical-leg strip moments about outer heel back face",
    ):
        tip_m1_arc: Annotated[
            float,
            symbol(
                id="k_m1a",
                glyph="k_{1,a}",
                description="Polynomial and sector part of first spandrel moment from leg tip",
                unit="mm^3",
            ),
        ] = (
            0.5 * toe_radius * overlap_width**2
            - 0.5 * toe_radius**3 * sector_angle
        )

        tip_m1_chord: Annotated[
            float,
            symbol(
                id="k_m1c",
                glyph="k_{1,c}",
                description="Chord part of first spandrel moment from leg tip",
                unit="mm^3",
            ),
        ] = 0.5 * toe_radius * delta_r * chord_term + chord_term**3 / 3.0

        tip_moment_first: Annotated[
            float,
            symbol(
                id="M_s1",
                glyph="M_{s,1}",
                description="First moment of missing toe spandrel slice measured inward from leg tip",
                unit="mm^3",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else tip_m1_arc + tip_m1_chord
        )

        tip_m2_arc: Annotated[
            float,
            symbol(
                id="k_m2a",
                glyph="k_{2,a}",
                description="Polynomial and sector part of second spandrel moment from leg tip",
                unit="mm^4",
            ),
        ] = (
            toe_radius * overlap_width**3 / 3.0
            - 0.625 * toe_radius**4 * sector_angle
        )

        tip_m2_chord_lin: Annotated[
            float,
            symbol(
                id="k_m2b",
                glyph="k_{2,b}",
                description="Linear chord part of second spandrel moment from leg tip",
                unit="mm^4",
            ),
        ] = 0.625 * toe_radius**2 * delta_r * chord_term

        tip_m2_chord_cub: Annotated[
            float,
            symbol(
                id="k_m2c",
                glyph="k_{2,c}",
                description="Cubic chord part of second spandrel moment from leg tip",
                unit="mm^4",
            ),
        ] = (5.0 * toe_radius + 3.0 * overlap_width) * chord_term**3 / 12.0

        tip_moment_second: Annotated[
            float,
            symbol(
                id="M_s2",
                glyph="M_{s,2}",
                description="Second moment of missing toe spandrel slice measured inward from leg tip",
                unit="mm^4",
            ),
        ] = (
            0.0
            if toe_radius <= 0.0 or overlap_width <= 0.0
            else tip_m2_arc + tip_m2_chord_lin + tip_m2_chord_cub
        )

        vertical_spandrel_q: Annotated[
            float,
            symbol(
                id="Q_v_sp",
                glyph="Q_{v,sp}",
                description="First moment of missing toe spandrel slice about outer heel back face",
                unit="mm^3",
            ),
        ] = leg_length * spandrel_area - tip_moment_first

        vertical_first_moment_about_back: Annotated[
            float,
            symbol(
                id="Q_v_0",
                glyph="Q_{v,0}",
                description="First moment of vertical-leg tip strip about outer heel back face",
                unit="mm^3",
            ),
        ] = strip_width * thickness * (leg_length - 0.5 * strip_width) - vertical_spandrel_q

        vertical_spandrel_i: Annotated[
            float,
            symbol(
                id="I_v_sp",
                glyph="I_{v,sp}",
                description="Second moment of missing toe spandrel slice about outer heel back face",
                unit="mm^4",
            ),
        ] = leg_length**2 * spandrel_area - 2.0 * leg_length * tip_moment_first + tip_moment_second

        vertical_rect_i: Annotated[
            float,
            symbol(
                id="I_v_rect",
                glyph="I_{v,rect}",
                description="Second moment of unclipped rectangular vertical-leg strip about heel back face",
                unit="mm^4",
            ),
        ] = (thickness / 3.0) * (leg_length**3 - (leg_length - strip_width) ** 3)

        vertical_second_moment_about_back: Annotated[
            float,
            symbol(
                id="I_v_0",
                glyph="I_{v,0}",
                description="Second moment of vertical-leg tip strip about outer heel back face",
                unit="mm^4",
            ),
        ] = vertical_rect_i - vertical_spandrel_i

    return {
        "spandrel_area": spandrel_area,
        "strip_area": strip_area,
        "horizontal_first_moment_about_back": horizontal_first_moment_about_back,
        "horizontal_second_moment_about_back": horizontal_second_moment_about_back,
        "vertical_first_moment_about_back": vertical_first_moment_about_back,
        "vertical_second_moment_about_back": vertical_second_moment_about_back,
    }
