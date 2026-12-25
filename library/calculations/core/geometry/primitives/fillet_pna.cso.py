"""Pure 2D geometry helper for a plastic neutral axis crossing a symmetric concave root-fillet zone."""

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
    id="geometry-fillet-zone-pna",
    title="Symmetric concave root-fillet zone plastic neutral axis",
    metadata={
        "keyOutputs": [
            "zone_area",
            "pna_offset",
            "first_moment_about_base",
        ],
    },
)
@section(id="fillet-pna", title="Root-fillet zone area and first moment", root=True)
def calculate(
    stem_width: Annotated[
        float,
        symbol(
            glyph="t_{s}",
            description="Constant central stem width across the fillet zone",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 14.0,
    fillet_radius: Annotated[
        float,
        symbol(
            glyph="r",
            description="Concave quarter-circle root fillet radius",
            unit="mm",
        ),
        bounds(ge=0),
    ] = 30.0,
    target_area: Annotated[
        float,
        symbol(
            glyph="A_{req}",
            description="Required swept area measured from the junction face",
            unit="mm^2",
        ),
        bounds(ge=0),
    ] = 120.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Pure 2D geometry helper for two symmetric concave quarter-circle fillets of radius r flanking constant width t_s.\n"
            "- Integrates section width w(u) = t_s + 2r - 2*sqrt(2ru - u^2) and first moment u*w(u) analytically over [0, u].\n"
            "- Clamps A_req into [0, A_zone] and solves A(u) = A_cl via six clamped Newton-Raphson updates.\n"
            "- Handles the sharp-corner limit r = 0 directly by returning u_pna = 0 and Q_0 = 0."
        ),
    )

    with document_section(id="setup", title="Fillet zone area and initial estimate"):
        zone_area: Annotated[
            float,
            symbol(
                id="A_zone",
                glyph="A_{zone}",
                description="Total area across the fillet zone [0, r]",
                unit="mm^2",
            ),
        ] = stem_width * fillet_radius + 2.0 * fillet_radius**2 * (
            1.0 - math.pi / 4.0
        )

        clamped_target: Annotated[
            float,
            symbol(
                id="A_cl",
                glyph="A_{cl}",
                description="Target swept area clamped to [0, A_zone]",
                unit="mm^2",
            ),
        ] = min(1.0 * target_area, zone_area)

        max_offset: Annotated[
            float,
            symbol(
                id="r_lim",
                glyph="r_{lim}",
                description="Floating-point upper bound for PNA offset inside fillet zone",
                unit="mm",
            ),
        ] = 1.0 * fillet_radius

        safe_radius: Annotated[
            float,
            symbol(
                id="r_s",
                glyph="r_{s}",
                description="Positive guard radius for trigonometric evaluation when r = 0",
                unit="mm",
            ),
        ] = max_offset if fillet_radius > 0.0 else 1.0

        max_width: Annotated[
            float,
            symbol(
                id="w_max",
                glyph="w_{max}",
                description="Maximum section width at the junction face (u = 0)",
                unit="mm",
            ),
        ] = stem_width + 2.0 * safe_radius

        u_0: Annotated[
            float,
            symbol(
                id="u_0",
                glyph="u_{0}",
                description="Initial PNA offset estimate inside the fillet zone",
                unit="mm",
            ),
        ] = (
            0.5
            * (
                fillet_radius * clamped_target / zone_area
                + clamped_target / max_width
            )
            if zone_area > 0.0
            else 0.0
        )

    with document_section(id="newton-iterations", title="Newton-Raphson root refinement"):
        g_0: Annotated[
            float,
            symbol(id="g_0", glyph="g_{0}", description="Fillet chord term (pass 1)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_0 - u_0**2))

        theta_0: Annotated[
            float,
            symbol(id="theta_0", glyph="θ_{0}", description="Fillet sector angle (pass 1)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_0 / safe_radius)))

        residual_0: Annotated[
            float,
            symbol(id="f_0", glyph="f_{0}", description="Area residual (pass 1)", unit="mm^2"),
        ] = (
            max_width * u_0
            - safe_radius**2 * theta_0
            + (safe_radius - u_0) * g_0
            - clamped_target
        )

        u_1: Annotated[
            float,
            symbol(id="u_1", glyph="u_{1}", description="Updated PNA offset (pass 1)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_0 - residual_0 / (max_width - 2.0 * g_0)))
            if fillet_radius > 0.0
            else 0.0
        )

        g_1: Annotated[
            float,
            symbol(id="g_1", glyph="g_{1}", description="Fillet chord term (pass 2)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_1 - u_1**2))

        theta_1: Annotated[
            float,
            symbol(id="theta_1", glyph="θ_{1}", description="Fillet sector angle (pass 2)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_1 / safe_radius)))

        residual_1: Annotated[
            float,
            symbol(id="f_1", glyph="f_{1}", description="Area residual (pass 2)", unit="mm^2"),
        ] = (
            max_width * u_1
            - safe_radius**2 * theta_1
            + (safe_radius - u_1) * g_1
            - clamped_target
        )

        u_2: Annotated[
            float,
            symbol(id="u_2", glyph="u_{2}", description="Updated PNA offset (pass 2)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_1 - residual_1 / (max_width - 2.0 * g_1)))
            if fillet_radius > 0.0
            else 0.0
        )

        g_2: Annotated[
            float,
            symbol(id="g_2", glyph="g_{2}", description="Fillet chord term (pass 3)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_2 - u_2**2))

        theta_2: Annotated[
            float,
            symbol(id="theta_2", glyph="θ_{2}", description="Fillet sector angle (pass 3)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_2 / safe_radius)))

        residual_2: Annotated[
            float,
            symbol(id="f_2", glyph="f_{2}", description="Area residual (pass 3)", unit="mm^2"),
        ] = (
            max_width * u_2
            - safe_radius**2 * theta_2
            + (safe_radius - u_2) * g_2
            - clamped_target
        )

        u_3: Annotated[
            float,
            symbol(id="u_3", glyph="u_{3}", description="Updated PNA offset (pass 3)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_2 - residual_2 / (max_width - 2.0 * g_2)))
            if fillet_radius > 0.0
            else 0.0
        )

        g_3: Annotated[
            float,
            symbol(id="g_3", glyph="g_{3}", description="Fillet chord term (pass 4)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_3 - u_3**2))

        theta_3: Annotated[
            float,
            symbol(id="theta_3", glyph="θ_{3}", description="Fillet sector angle (pass 4)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_3 / safe_radius)))

        residual_3: Annotated[
            float,
            symbol(id="f_3", glyph="f_{3}", description="Area residual (pass 4)", unit="mm^2"),
        ] = (
            max_width * u_3
            - safe_radius**2 * theta_3
            + (safe_radius - u_3) * g_3
            - clamped_target
        )

        u_4: Annotated[
            float,
            symbol(id="u_4", glyph="u_{4}", description="Updated PNA offset (pass 4)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_3 - residual_3 / (max_width - 2.0 * g_3)))
            if fillet_radius > 0.0
            else 0.0
        )

        g_4: Annotated[
            float,
            symbol(id="g_4", glyph="g_{4}", description="Fillet chord term (pass 5)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_4 - u_4**2))

        theta_4: Annotated[
            float,
            symbol(id="theta_4", glyph="θ_{4}", description="Fillet sector angle (pass 5)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_4 / safe_radius)))

        residual_4: Annotated[
            float,
            symbol(id="f_4", glyph="f_{4}", description="Area residual (pass 5)", unit="mm^2"),
        ] = (
            max_width * u_4
            - safe_radius**2 * theta_4
            + (safe_radius - u_4) * g_4
            - clamped_target
        )

        u_5: Annotated[
            float,
            symbol(id="u_5", glyph="u_{5}", description="Updated PNA offset (pass 5)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_4 - residual_4 / (max_width - 2.0 * g_4)))
            if fillet_radius > 0.0
            else 0.0
        )

        g_5: Annotated[
            float,
            symbol(id="g_5", glyph="g_{5}", description="Fillet chord term (pass 6)", unit="mm"),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * u_5 - u_5**2))

        theta_5: Annotated[
            float,
            symbol(id="theta_5", glyph="θ_{5}", description="Fillet sector angle (pass 6)", unit="rad"),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - u_5 / safe_radius)))

        residual_5: Annotated[
            float,
            symbol(id="f_5", glyph="f_{5}", description="Area residual (pass 6)", unit="mm^2"),
        ] = (
            max_width * u_5
            - safe_radius**2 * theta_5
            + (safe_radius - u_5) * g_5
            - clamped_target
        )

        u_6: Annotated[
            float,
            symbol(id="u_6", glyph="u_{6}", description="Converged PNA offset (pass 6)", unit="mm"),
        ] = (
            max(0.0, min(max_offset, u_5 - residual_5 / (max_width - 2.0 * g_5)))
            if fillet_radius > 0.0
            else 0.0
        )

    with document_section(id="first-moment", title="Converged offset and first moment"):
        pna_offset: Annotated[
            float,
            symbol(
                id="u_pna",
                glyph="u_{pna}",
                description="Distance from junction face to plastic neutral axis inside fillet zone",
                unit="mm",
            ),
        ] = (
            0.0
            if fillet_radius <= 0.0 or clamped_target <= 0.0
            else (max_offset if clamped_target >= zone_area else u_6)
        )

        g_final: Annotated[
            float,
            symbol(
                id="g_pna",
                glyph="g_{pna}",
                description="Converged fillet chord term",
                unit="mm",
            ),
        ] = math.sqrt(max(0.0, 2.0 * safe_radius * pna_offset - pna_offset**2))

        theta_final: Annotated[
            float,
            symbol(
                id="theta_pna",
                glyph="θ_{pna}",
                description="Converged fillet sector angle",
                unit="rad",
            ),
        ] = math.acos(max(-1.0, min(1.0, 1.0 - pna_offset / safe_radius)))

        first_moment_about_base: Annotated[
            float,
            symbol(
                id="Q_0",
                glyph="Q_{0}",
                description="First moment of swept fillet-zone area [0, u_pna] about junction face u = 0",
                unit="mm^3",
            ),
        ] = (
            0.0
            if fillet_radius <= 0.0
            else (
                0.5 * max_width * pna_offset**2
                - safe_radius**3 * theta_final
                + safe_radius * (safe_radius - pna_offset) * g_final
                + (2.0 / 3.0) * g_final**3
            )
        )

    return {
        "zone_area": zone_area,
        "clamped_target": clamped_target,
        "pna_offset": pna_offset,
        "first_moment_about_base": first_moment_about_base,
    }
