"""Gross section properties for cold-formed rectangular hollow sections (RHS)."""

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
    id="blue-book-rhs",
    title="Blue Book: Cold-formed rectangular hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/23-basic-section-properties-cold-and-hot-formed-rectangular-hollow-sections-wsw857e4637.json",
        "ogSourceId": "wsw857e4637",
        "standard": "BS EN 1993-1-1 / BS EN 10219-2:2006 / SCI P363",
    },
)
@section(
    id="rhs-properties",
    title="Cold-formed rectangular hollow section properties",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 100.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 50.0,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 6.0,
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
    assert section_width > 0, "Section width must be positive"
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
    assert (
        (section_thickness <= 6.0 and section_width > 4.0 * section_thickness)
        or (
            section_thickness > 6.0
            and section_thickness <= 10.0
            and section_width > 5.0 * section_thickness
        )
        or (section_thickness > 10.0 and section_width > 6.0 * section_thickness)
    ), "Section width must exceed twice the BS EN 10219-2 outer corner radius"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= ν_t < 0.5"
    assert density > 0, "Density must be positive"

    text(
        id="scope",
        content=(
            "Gross section properties for a cold-formed rectangular hollow "
            "section (RHS) per BS EN 10219-2:2006 Annex B (Annex A in 2019) and "
            "SCI P363, valid for t_t <= 40 mm. Assumes concentric corners "
            "(r_out - r_in = t_t): r_in = t_t, 1.5 t_t, 2 t_t and r_out = 2 t_t, "
            "2.5 t_t, 3 t_t for t_t <= 6 mm, 6 < t_t <= 10 mm, and t_t > 10 mm. "
            "Hot-finished hollow sections to BS EN 10210-2 (r_in = t_t, "
            "r_out = 1.5 t_t, buckling curves a/a0) are a separate product "
            "standard and are excluded. Local buckling ratios use EN 1993-1-1 "
            "Table 5.2 flat widths c_w = h_t - 3 t_t and c_f = b_t - 3 t_t. "
            "Centroidal axes follow EN 1993-1-1: y-y (across h_t; major when "
            "h_t >= b_t) and z-z (across b_t; minor when h_t >= b_t). Symbol "
            "convention: S_yy, S_zz = W_el,y, W_el,z (elastic), Z_yy, Z_zz = "
            "W_pl,y, W_pl,z (plastic), K_yy, K_zz = i_y, i_z (radii of gyration) "
            "— opposite to BS 5950, where S is plastic and Z is elastic. "
            "Intermediate values are evaluated at full precision. Geometric "
            "properties only; does not establish structural capacity or code "
            "compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic rectangular hollow section showing depth h_t, width b_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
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
        ] = 2 * section_thickness * (
            section_width + section_depth - 2 * section_thickness
        ) - (4 - math.pi) * (2 * section_thickness * mean_corner_radius)

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = (cross_section_area / 10**6) * density

        web_local_buckling_ratio: Annotated[
            float,
            symbol(
                id="c_w_div_t_t",
                glyph="c_{w}/t_{t}",
                description="Web local buckling ratio",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (c_w = h_t - 3 t_t)",
            ),
        ] = (section_depth - 3 * section_thickness) / section_thickness

        flange_local_buckling_ratio: Annotated[
            float,
            symbol(
                id="c_f_div_t_t",
                glyph="c_{f}/t_{t}",
                description="Flange local buckling ratio",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (c_f = b_t - 3 t_t)",
            ),
        ] = (section_width - 3 * section_thickness) / section_thickness

    with document_section(id="inertia", title="Second moments of area"):
        corner_centre_offset_y: Annotated[
            float,
            symbol(
                id="D_y_i",
                glyph="D_{y,i}",
                description="Corner arc-centre offset from y-y axis",
                unit="mm",
            ),
        ] = section_depth / 2 - outer_corner_radius

        corner_second_moment_of_area_y: Annotated[
            float,
            symbol(
                id="I_yy_corners",
                glyph="I_{yy,corners}",
                description="Corner contribution to second moment of area about y-y axis",
                unit="mm^4",
            ),
        ] = 4 * (
            (math.pi * (outer_corner_radius**4 - inner_corner_radius**4)) / 16
            + (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * corner_centre_offset_y**2
            + (
                2
                * corner_centre_offset_y
                * (outer_corner_radius**3 - inner_corner_radius**3)
            )
            / 3
        )

        web_second_moment_of_area_y: Annotated[
            float,
            symbol(
                id="I_yy_web",
                glyph="I_{yy,web}",
                description="Flat web contribution to second moment of area about y-y axis",
                unit="mm^4",
            ),
        ] = (section_thickness * (section_depth - 2 * outer_corner_radius) ** 3) / 6

        second_moment_of_area_y: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about y-y axis",
                unit="mm^4",
            ),
        ] = (
            web_second_moment_of_area_y
            + 2
            * (
                (section_width - 2 * outer_corner_radius) * section_thickness**3 / 12
                + (section_width - 2 * outer_corner_radius)
                * section_thickness
                * ((section_depth - section_thickness) / 2) ** 2
            )
            + corner_second_moment_of_area_y
        )

        corner_centre_offset_z: Annotated[
            float,
            symbol(
                id="D_z_i",
                glyph="D_{z,i}",
                description="Corner arc-centre offset from z-z axis",
                unit="mm",
            ),
        ] = section_width / 2 - outer_corner_radius

        corner_second_moment_of_area_z: Annotated[
            float,
            symbol(
                id="I_zz_corners",
                glyph="I_{zz,corners}",
                description="Corner contribution to second moment of area about z-z axis",
                unit="mm^4",
            ),
        ] = 4 * (
            (math.pi * (outer_corner_radius**4 - inner_corner_radius**4)) / 16
            + (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * corner_centre_offset_z**2
            + (
                2
                * corner_centre_offset_z
                * (outer_corner_radius**3 - inner_corner_radius**3)
            )
            / 3
        )

        web_second_moment_of_area_z: Annotated[
            float,
            symbol(
                id="I_zz_flange",
                glyph="I_{zz,flange}",
                description="Flat flange contribution to second moment of area about z-z axis",
                unit="mm^4",
            ),
        ] = (section_thickness * (section_width - 2 * outer_corner_radius) ** 3) / 6

        second_moment_of_area_z: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Second moment of area about z-z axis",
                unit="mm^4",
            ),
        ] = (
            web_second_moment_of_area_z
            + 2
            * (
                (section_depth - 2 * outer_corner_radius) * section_thickness**3 / 12
                + (section_depth - 2 * outer_corner_radius)
                * section_thickness
                * ((section_width - section_thickness) / 2) ** 2
            )
            + corner_second_moment_of_area_z
        )

    with document_section(id="moduli", title="Radii of gyration and section moduli"):
        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="K_yy",
                glyph="K_{yy}",
                description="Radius of gyration about y-y axis",
                unit="mm",
                comment="EC3 i_y",
            ),
        ] = math.sqrt(second_moment_of_area_y / cross_section_area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="K_zz",
                glyph="K_{zz}",
                description="Radius of gyration about z-z axis",
                unit="mm",
                comment="EC3 i_z",
            ),
        ] = math.sqrt(second_moment_of_area_z / cross_section_area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="S_yy",
                glyph="S_{yy}",
                description="Elastic section modulus about y-y axis",
                unit="mm^3",
                comment="EC3 W_el,y (not BS 5950 S)",
            ),
        ] = second_moment_of_area_y / (section_depth / 2)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="S_zz",
                glyph="S_{zz}",
                description="Elastic section modulus about z-z axis",
                unit="mm^3",
                comment="EC3 W_el,z (not BS 5950 S)",
            ),
        ] = second_moment_of_area_z / (section_width / 2)

        corner_plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_yy_corners",
                glyph="Z_{yy,corners}",
                description="Plastic section modulus about y-y axis (half-section corners)",
                unit="mm^3",
            ),
        ] = 2 * (
            (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * (section_depth / 2 - outer_corner_radius)
            + (outer_corner_radius**3 - inner_corner_radius**3) / 3
        )

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="Z_yy",
                glyph="Z_{yy}",
                description="Plastic section modulus about y-y axis",
                unit="mm^3",
                comment="EC3 W_pl,y (not BS 5950 Z)",
            ),
        ] = 2 * (
            (section_width - 2 * outer_corner_radius)
            * section_thickness
            * (section_depth - section_thickness)
            / 2
            + section_thickness * ((section_depth - 2 * outer_corner_radius) / 2) ** 2
            + corner_plastic_modulus_y
        )

        corner_plastic_modulus_z: Annotated[
            float,
            symbol(
                id="Z_zz_corners",
                glyph="Z_{zz,corners}",
                description="Plastic section modulus about z-z axis (half-section corners)",
                unit="mm^3",
            ),
        ] = 2 * (
            (math.pi * (outer_corner_radius**2 - inner_corner_radius**2))
            / 4
            * (section_width / 2 - outer_corner_radius)
            + (outer_corner_radius**3 - inner_corner_radius**3) / 3
        )

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="Z_zz",
                glyph="Z_{zz}",
                description="Plastic section modulus about z-z axis",
                unit="mm^3",
                comment="EC3 W_pl,z (not BS 5950 Z)",
            ),
        ] = 2 * (
            (section_depth - 2 * outer_corner_radius)
            * section_thickness
            * (section_width - section_thickness)
            / 2
            + section_thickness * ((section_width - 2 * outer_corner_radius) / 2) ** 2
            + corner_plastic_modulus_z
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
        ] = 2 * (
            (section_width - section_thickness) + (section_depth - section_thickness)
        ) - (2 * mean_corner_radius) * (4 - math.pi)

        enclosed_mean_area: Annotated[
            float,
            symbol(
                id="A_p",
                glyph="A_{p}",
                description="Area enclosed by mean perimeter",
                unit="mm^2",
            ),
        ] = (section_width - section_thickness) * (
            section_depth - section_thickness
        ) - mean_corner_radius**2 * (4 - math.pi)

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
            2 * (section_width - 2 * outer_corner_radius)
            + 2 * (section_depth - 2 * outer_corner_radius)
            + 2 * math.pi * outer_corner_radius
        ) / 1000

    return {
        "shear_modulus": shear_modulus,
        "inner_corner_radius": inner_corner_radius,
        "outer_corner_radius": outer_corner_radius,
        "mean_corner_radius": mean_corner_radius,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "web_local_buckling_ratio": web_local_buckling_ratio,
        "flange_local_buckling_ratio": flange_local_buckling_ratio,
        "corner_centre_offset_y": corner_centre_offset_y,
        "corner_second_moment_of_area_y": corner_second_moment_of_area_y,
        "web_second_moment_of_area_y": web_second_moment_of_area_y,
        "second_moment_of_area_y": second_moment_of_area_y,
        "corner_centre_offset_z": corner_centre_offset_z,
        "corner_second_moment_of_area_z": corner_second_moment_of_area_z,
        "web_second_moment_of_area_z": web_second_moment_of_area_z,
        "second_moment_of_area_z": second_moment_of_area_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "corner_plastic_modulus_y": corner_plastic_modulus_y,
        "plastic_modulus_y": plastic_modulus_y,
        "corner_plastic_modulus_z": corner_plastic_modulus_z,
        "plastic_modulus_z": plastic_modulus_z,
        "mean_perimeter": mean_perimeter,
        "enclosed_mean_area": enclosed_mean_area,
        "torsional_constant": torsional_constant,
        "torsional_modulus": torsional_modulus,
        "surface_area_per_metre": surface_area_per_metre,
    }
