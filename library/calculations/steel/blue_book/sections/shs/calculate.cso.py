"""Gross section properties for cold-formed square hollow sections (SHS)."""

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
    id="blue-book-shs",
    title="Blue Book: Cold-formed square hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/22-basic-section-properties-cold-and-hot-formed-square-hollow-sections-wsw7bfe10b7.json",
        "ogSourceId": "wsw7bfe10b7",
        "standard": "BS EN 1993-1-1 / BS EN 10219-2:2006 / SCI P363",
    },
)
@section(
    id="shs-properties",
    title="Cold-formed square hollow section properties",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 180.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 12.5,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert (
        section_thickness <= 40.0
    ), "Section thickness must not exceed 40 mm (BS EN 10219-2:2006)"
    assert (
        (section_thickness <= 6.0 and section_depth > 4.0 * section_thickness)
        or (
            section_thickness > 6.0
            and section_thickness <= 10.0
            and section_depth > 5.0 * section_thickness
        )
        or (section_thickness > 10.0 and section_depth > 6.0 * section_thickness)
    ), "Section depth must exceed twice the BS EN 10219-2 outer corner radius"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= ν_t < 0.5"
    assert density > 0, "Density must be positive"

    text(
        id="scope",
        content=(
            "Gross section properties for a cold-formed square hollow section "
            "(SHS) per BS EN 10219-2:2006 Annex B (Annex A in 2019) and SCI P363, "
            "valid for wall thickness t_t <= 40 mm. Assumes concentric rounded "
            "corners (r_out - r_in = t_t) with r_in = t_t, 1.5 t_t, 2 t_t and "
            "r_out = 2 t_t, 2.5 t_t, 3 t_t for t_t <= 6 mm, 6 < t_t <= 10 mm, "
            "and t_t > 10 mm, respectively. Hot-finished hollow sections to "
            "BS EN 10210-2 (r_in = t_t, r_out = 1.5 t_t, buckling curves a/a0) "
            "are a separate product standard and are excluded. The local buckling "
            "ratio uses the EN 1993-1-1 Table 5.2 flat width c = h_t - 3 t_t. "
            "Centroidal principal axes follow EN 1993-1-1 (y-y and z-z). Symbol "
            "convention: S_t = W_el (elastic modulus), Z_t = W_pl (plastic "
            "modulus), and K_t = i (radius of gyration) — opposite to BS 5950, "
            "where S is plastic and Z is elastic; I_xx denotes the equal flexural "
            "second moment of area about y-y and z-z (I_y = I_z, distinct from "
            "the EN 1993-1-1 longitudinal x-axis). Intermediate values are "
            "evaluated at full precision before display rounding. Geometric "
            "properties only; does not establish structural capacity or code "
            "compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic square hollow section showing side dimension h_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(id="G_t", glyph="G_{t}", description="Shear modulus", unit="N/mm^2"),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(id="geometry", title="Geometry and area"):
        inner_corner_radius: Annotated[
            float,
            symbol(
                id="r_in",
                glyph='r_{"in"}',
                description="Inner corner radius",
                unit="mm",
                comment="BS EN 10219-2:2006 Annex B; thresholds 6 mm, 10 mm",
            ),
        ] = (
            section_thickness
            if section_thickness <= 6
            else 1.5 * section_thickness
            if section_thickness <= 10
            else 2 * section_thickness
        )

        outer_corner_radius: Annotated[
            float,
            symbol(
                id="r_out",
                glyph="r_{out}",
                description="Outer corner radius",
                unit="mm",
                comment="BS EN 10219-2:2006 Annex B; thresholds 6 mm, 10 mm",
            ),
        ] = (
            2 * section_thickness
            if section_thickness <= 6
            else 2.5 * section_thickness
            if section_thickness <= 10
            else 3 * section_thickness
        )

        mean_corner_radius: Annotated[
            float,
            symbol(
                id="R_c",
                glyph="R_{c}",
                description="Average of inner and outer corner radii",
                unit="mm",
            ),
        ] = (inner_corner_radius + outer_corner_radius) / 2

        cross_section_area: Annotated[
            float,
            symbol(id="A_t", glyph="A_{t}", description="Area of section", unit="mm^2"),
        ] = (
            section_depth**2 - (section_depth - 2 * section_thickness) ** 2
        ) - (outer_corner_radius**2 - inner_corner_radius**2) * (4 - math.pi)

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

        local_buckling_ratio: Annotated[
            float,
            symbol(
                id="c_div_t",
                glyph="c/t",
                description="Ratio for local buckling",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (c = h_t - 3 t_t)",
            ),
        ] = (section_depth - 3 * section_thickness) / section_thickness

    with document_section(id="flexural", title="Second moment of area and moduli"):
        corner_centre_offset: Annotated[
            float,
            symbol(
                id="D_i",
                glyph="D_{i}",
                description="Corner arc-centre offset from centroidal axes",
                unit="mm",
            ),
        ] = section_depth / 2 - outer_corner_radius

        corner_second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_corners",
                glyph="I_{corners}",
                description="Corner contribution to second moment of area",
                unit="mm^4",
                comment="Includes offset cross-term 2 D_i Q_y about y-y (and z-z) for 4 quarter-ring corners",
            ),
        ] = 4 * (
            (math.pi * (outer_corner_radius**4 - inner_corner_radius**4)) / 16
            + (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * corner_centre_offset**2
            + (
                2
                * corner_centre_offset
                * (outer_corner_radius**3 - inner_corner_radius**3)
            )
            / 3
        )

        second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_xx",
                glyph='I_{"xx"}',
                description="Second moment of area about principal axes y-y and z-z",
                unit="mm^4",
            ),
        ] = (
            (section_thickness * (section_depth - 2 * outer_corner_radius) ** 3) / 6
            + 2
            * (section_depth - 2 * outer_corner_radius)
            * section_thickness
            * (
                section_thickness**2 / 12
                + ((section_depth - section_thickness) / 2) ** 2
            )
            + corner_second_moment_of_area
        )

        radius_of_gyration: Annotated[
            float,
            symbol(
                id="K_t",
                glyph="K_{t}",
                description="Radius of gyration",
                unit="mm",
                comment="EC3 i; equal about y-y and z-z",
            ),
        ] = math.sqrt(second_moment_of_area / cross_section_area)

        elastic_modulus: Annotated[
            float,
            symbol(
                id="S_t",
                glyph="S_{t}",
                description="Elastic section modulus about y-y and z-z axes",
                unit="mm^3",
                comment="EC3 W_el (not BS 5950 S); y-y and z-z",
            ),
        ] = second_moment_of_area / (section_depth / 2)

        corner_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_corner",
                glyph="Z_{corner}",
                description="Corner component of half-section first moment",
                unit="mm^3",
            ),
        ] = 2 * (
            (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * (section_depth / 2 - outer_corner_radius)
            + (outer_corner_radius**3 - inner_corner_radius**3) / 3
        )

        plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_t",
                glyph="Z_{t}",
                description="Plastic section modulus about y-y and z-z axes",
                unit="mm^3",
                comment="EC3 W_pl (not BS 5950 Z); y-y and z-z",
            ),
        ] = 2 * (
            (section_depth - 2 * outer_corner_radius)
            * section_thickness
            * (section_depth - section_thickness)
            / 2
            + section_thickness * ((section_depth - 2 * outer_corner_radius) / 2) ** 2
            + corner_plastic_modulus
        )

    with document_section(id="torsion-surface", title="Torsion and surface area"):
        mean_perimeter: Annotated[
            float,
            symbol(
                id="P_t",
                glyph="P_{t}",
                description="Mean perimeter length",
                unit="mm",
            ),
        ] = 4 * (section_depth - section_thickness) - (
            mean_corner_radius * 2
        ) * (4 - math.pi)

        enclosed_mean_area: Annotated[
            float,
            symbol(
                id="A_p",
                glyph="A_{p}",
                description="Area enclosed by mean perimeter",
                unit="mm^2",
            ),
        ] = (section_depth - section_thickness) ** 2 - mean_corner_radius**2 * (
            4 - math.pi
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="Torsional constant",
                unit="mm^4",
            ),
        ] = (
            4 * enclosed_mean_area**2 * section_thickness
        ) / mean_perimeter + (section_thickness**3 * mean_perimeter) / 3

        torsional_modulus: Annotated[
            float,
            symbol(
                id="W_t",
                glyph="W_{t}",
                description="Torsional section modulus",
                unit="mm^3",
            ),
        ] = torsional_constant / (
            section_thickness + (2 * enclosed_mean_area) / mean_perimeter
        )

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_s",
                glyph="A_{s}",
                description="Surface area per metre",
                unit="m^2/m",
            ),
        ] = (
            4 * (section_depth - 2 * outer_corner_radius)
            + 2 * math.pi * outer_corner_radius
        ) / 1000

    return {
        "shear_modulus": shear_modulus,
        "inner_corner_radius": inner_corner_radius,
        "outer_corner_radius": outer_corner_radius,
        "mean_corner_radius": mean_corner_radius,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "local_buckling_ratio": local_buckling_ratio,
        "corner_centre_offset": corner_centre_offset,
        "corner_second_moment_of_area": corner_second_moment_of_area,
        "second_moment_of_area": second_moment_of_area,
        "second_moment_of_area_y": second_moment_of_area,
        "second_moment_of_area_z": second_moment_of_area,
        "radius_of_gyration": radius_of_gyration,
        "radius_of_gyration_y": radius_of_gyration,
        "radius_of_gyration_z": radius_of_gyration,
        "elastic_modulus": elastic_modulus,
        "elastic_modulus_y": elastic_modulus,
        "elastic_modulus_z": elastic_modulus,
        "corner_plastic_modulus": corner_plastic_modulus,
        "plastic_modulus": plastic_modulus,
        "plastic_modulus_y": plastic_modulus,
        "plastic_modulus_z": plastic_modulus,
        "mean_perimeter": mean_perimeter,
        "enclosed_mean_area": enclosed_mean_area,
        "torsional_constant": torsional_constant,
        "torsional_modulus": torsional_modulus,
        "surface_area_per_metre": surface_area_per_metre,
    }
