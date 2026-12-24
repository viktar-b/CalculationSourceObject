"""Standard ISO 4014/4017, ISO 898-1, EN 1090-2, and EN 14399-7 structural bolt geometry resolver (M12–M36)."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .types import IsoBoltSize


@calculation(
    id="en1993-iso-bolt-geometry",
    title="EN 1993-1-8 ISO metric structural bolt geometry (M12–M36)",
    metadata={
        "standard": "ISO 4014/4017, ISO 898-1, BS EN 1090-2 Table 11, BS EN 14399-7 & BS EN 1993-1-8 Table 3.3",
        "keyOutputs": [
            "bolt_diameter",
            "tensile_stress_area",
            "hole_diameter",
            "mean_head_diameter",
        ],
    },
)
@section(id="iso-bolt-geometry", title="ISO metric structural bolt geometry", root=True)
def calculate(
    bolt_size: IsoBoltSize = 20,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Resolves coarse-pitch metric structural fastener dimensions per ISO 4014/4017 (Product Grade B hex head), "
            "ISO 898-1 (tensile stress area A_{s}), EN 1090-2 Table 11 (normal and oversized hole clearances), "
            "and EN 14399-7 (nominal countersunk head depth c_{cs}).\n"
            "- EN 14399-3/-4 large-series HSFG hex heads have wider across-flats than ISO 4014/4017; "
            "supply assembly-specific d_{m} when checking punching shear on large-series preloaded bolts."
        ),
    )

    with document_section(
        id="shank-and-thread-areas",
        title="Nominal diameter and cross-sectional areas",
    ):
        bolt_diameter: Annotated[
            float,
            symbol(
                id="d_b",
                glyph="d_{b}",
                description="Nominal bolt shank diameter",
                unit="mm",
            ),
        ] = 1.0 * bolt_size

        gross_shank_area: Annotated[
            float,
            symbol(
                id="A_b",
                glyph="A_{b}",
                description="Gross cross-sectional area of unthreaded shank",
                unit="mm^2",
            ),
        ] = math.pi * bolt_diameter**2 / 4.0

        tensile_stress_area: Annotated[
            float,
            symbol(
                id="A_s",
                glyph="A_{s}",
                description="Coarse-pitch tensile stress area (ISO 898-1)",
                unit="mm^2",
                conditional="table",
            ),
        ] = (
            84.3
            if bolt_size == 12
            else 157.0
            if bolt_size == 16
            else 245.0
            if bolt_size == 20
            else 303.0
            if bolt_size == 22
            else 353.0
            if bolt_size == 24
            else 459.0
            if bolt_size == 27
            else 561.0
            if bolt_size == 30
            else 817.0
        )

    with document_section(
        id="hole-clearances-and-diameters",
        title="Standard and oversized hole diameters (EN 1090-2 Table 11)",
    ):
        hole_clearance: Annotated[
            float,
            symbol(
                id="c_cl",
                glyph="c_{cl}",
                description="Nominal clearance for normal round bolt hole",
                unit="mm",
            ),
        ] = (
            1.0
            if bolt_size == 12
            else 2.0
            if bolt_size <= 24
            else 3.0
        )

        hole_diameter: Annotated[
            float,
            symbol(
                id="d_0",
                glyph="d_{0}",
                description="Standard round bolt hole diameter",
                unit="mm",
            ),
        ] = bolt_diameter + hole_clearance

        oversized_hole_clearance: Annotated[
            float,
            symbol(
                id="c_ov",
                glyph="c_{ov}",
                description="Nominal clearance for oversized round bolt hole",
                unit="mm",
            ),
        ] = (
            3.0
            if bolt_size == 12
            else 4.0
            if bolt_size <= 22
            else 6.0
            if bolt_size == 24
            else 8.0
        )

        oversized_hole_diameter: Annotated[
            float,
            symbol(
                id="d_0_ov",
                glyph="d_{0,ov}",
                description="Oversized round bolt hole diameter",
                unit="mm",
            ),
        ] = bolt_diameter + oversized_hole_clearance

    with document_section(
        id="head-geometry",
        title="Hexagon and countersunk head dimensions",
    ):
        hex_across_flats: Annotated[
            float,
            symbol(
                id="s_af",
                glyph="s_{af}",
                description="Standard hexagon width across flats (ISO 4014/4017)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            18.0
            if bolt_size == 12
            else 24.0
            if bolt_size == 16
            else 30.0
            if bolt_size == 20
            else 34.0
            if bolt_size == 22
            else 36.0
            if bolt_size == 24
            else 41.0
            if bolt_size == 27
            else 46.0
            if bolt_size == 30
            else 55.0
        )

        hex_across_points: Annotated[
            float,
            symbol(
                id="e_ap",
                glyph="e_{ap}",
                description="Minimum hexagon width across corners (ISO 4014 Grade B)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            19.85
            if bolt_size == 12
            else 26.17
            if bolt_size == 16
            else 32.95
            if bolt_size == 20
            else 37.29
            if bolt_size == 22
            else 39.55
            if bolt_size == 24
            else 45.2
            if bolt_size == 27
            else 50.85
            if bolt_size == 30
            else 60.79
        )

        mean_head_diameter: Annotated[
            float,
            symbol(
                id="d_m",
                glyph="d_{m}",
                description="Mean of across-flats and across-points head dimensions (EN 1993-1-8 Table 3.4)",
                unit="mm",
            ),
        ] = 0.5 * (hex_across_flats + hex_across_points)

        countersunk_head_depth: Annotated[
            float,
            symbol(
                id="c_cs",
                glyph="c_{cs}",
                description="Nominal structural countersunk head depth (EN 14399-7)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            8.0
            if bolt_size == 12
            else 10.0
            if bolt_size == 16
            else 13.0
            if bolt_size == 20
            else 14.0
            if bolt_size == 22
            else 16.0
            if bolt_size == 24
            else 17.5
            if bolt_size == 27
            else 19.5
            if bolt_size == 30
            else 23.0
        )

    with document_section(
        id="minimum-detailing-distances",
        title="Minimum edge, end, and pitch detailing distances (EN 1993-1-8 Table 3.3)",
    ):
        min_end_distance: Annotated[
            float,
            symbol(
                id="e_1_min",
                glyph="e_{1,min}",
                description="Minimum end distance parallel to load transfer (1.2 d_0)",
                unit="mm",
            ),
        ] = 1.2 * hole_diameter

        min_edge_distance: Annotated[
            float,
            symbol(
                id="e_2_min",
                glyph="e_{2,min}",
                description="Minimum edge distance perpendicular to load transfer (1.2 d_0)",
                unit="mm",
            ),
        ] = 1.2 * hole_diameter

        min_spacing_parallel: Annotated[
            float,
            symbol(
                id="p_1_min",
                glyph="p_{1,min}",
                description="Minimum centre-to-centre spacing parallel to load transfer (2.2 d_0)",
                unit="mm",
            ),
        ] = 2.2 * hole_diameter

        min_spacing_perpendicular: Annotated[
            float,
            symbol(
                id="p_2_min",
                glyph="p_{2,min}",
                description="Minimum centre-to-centre spacing perpendicular to load transfer (2.4 d_0)",
                unit="mm",
            ),
        ] = 2.4 * hole_diameter

    return {
        "bolt_diameter": bolt_diameter,
        "gross_shank_area": gross_shank_area,
        "tensile_stress_area": tensile_stress_area,
        "hole_clearance": hole_clearance,
        "hole_diameter": hole_diameter,
        "oversized_hole_clearance": oversized_hole_clearance,
        "oversized_hole_diameter": oversized_hole_diameter,
        "hex_across_flats": hex_across_flats,
        "hex_across_points": hex_across_points,
        "mean_head_diameter": mean_head_diameter,
        "countersunk_head_depth": countersunk_head_depth,
        "min_end_distance": min_end_distance,
        "min_edge_distance": min_edge_distance,
        "min_spacing_parallel": min_spacing_parallel,
        "min_spacing_perpendicular": min_spacing_perpendicular,
    }
