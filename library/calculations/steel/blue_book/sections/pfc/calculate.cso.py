"""Gross section properties for a hot-rolled parallel flange channel (PFC)."""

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
    id="blue-book-pfc",
    title="Blue Book: Parallel flange channel properties",
    metadata={
        "ogFixture": "fixtures/og-cso/25-basic-section-properties-parallel-flange-channels-wsw85bf4be7.json",
        "ogSourceId": "wsw85bf4be7",
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="properties", title="Parallel flange channel properties", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 430.0,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 100.0,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 11.0,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 19.0,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 15.0,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="ν_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
) -> CalculationResults:
    assert section_depth > 0, "Section depth h_t must be positive."
    assert section_width > 0, "Section width b_t must be positive."
    assert web_thickness > 0, "Web thickness t_w must be positive."
    assert flange_thickness > 0, "Flange thickness t_f must be positive."
    assert root_radius >= 0, "Root radius r_t must be non-negative."
    assert section_depth > 2 * flange_thickness + 2 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius."
    )
    assert young_modulus > 0, "Young's modulus E_t must be positive."
    assert -1 < poisson_ratio < 0.5, (
        "Poisson's ratio must satisfy −1 < ν_t < 0.5."
    )
    assert density > 0, "Density ρ_t must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for a hot-rolled parallel flange channel (PFC) "
            "per SCI P363 (Blue Book) and BS EN 1993-1-1, using y-y as the major "
            "axis and z-z as the minor axis. Default parameters represent a "
            "430 × 100 × 64 PFC when run standalone. Centroid coordinates C_y and "
            "C_z are measured from the outer back face of the web (along y-y, "
            "including both root fillets A_II) and an outer flange face (along z-z). "
            "Symbol convention relative to EN 1993-1-1 / SCI P363: K_yy and K_zz "
            "denote radii of gyration (i_y, i_z); S_yy and S_zz denote elastic "
            "section moduli (W_el,y, W_el,z); and Z_yy and Z_zz denote plastic "
            "section moduli (W_pl,y, W_pl,z) — note that S (elastic) and Z (plastic) "
            "are inverted relative to BS 5950, where S is plastic and Z is elastic. "
            "Root fillets use the SCI P363 centroid offsets 0.2234 r_t and "
            "0.7766 r_t with fillet self-inertia neglected; the L-junction torsion "
            "coefficient α_1 uses the El Darwish–Johnston / SCI P363 regression for "
            "rolled channels with t_w ≤ t_f; and Z_zz follows the two-branch plastic "
            "neutral axis check (inside the web, or in the flanges outside the "
            "web-and-fillet zone). When I_zz ≥ I_yy, g and U clamp to 0 "
            "(lateral-torsional buckling about y-y is inapplicable) and X is not "
            "used for LTB about y-y. The shear centre S lies on the y-y axis outside "
            "the back of the web and is shown schematically. Geometric properties "
            "only; does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic parallel flange channel (PFC) showing h_t, b_t, d_t, t_f, "
            "t_w, r_t, centroid C at distance C_y from the back of the web, shear "
            "centre S, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(
                id="G_t", glyph="G_{t}", description="Shear modulus", unit="N/mm^2"
            ),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(id="geometry", title="Geometry, area, and centroid"):
        depth_of_web: Annotated[
            float,
            symbol(id="h_w", glyph="h_{w}", description="Depth of web", unit="mm"),
        ] = section_depth - 2 * flange_thickness

        depth_between_fillets: Annotated[
            float,
            symbol(
                id="d_t",
                glyph="d_{t}",
                description="Depth between fillets",
                unit="mm",
            ),
        ] = section_depth - 2 * flange_thickness - 2 * root_radius

        distance_from_major_axis_to_flange_centroid: Annotated[
            float,
            symbol(
                id="h_f",
                glyph="h_{f}",
                description="Half-distance between flange centroids (from y-y axis)",
                unit="mm",
                comment="Half-spacing (h_t − t_f)/2; SCI P363 defines h_f as full spacing h − t_f.",
            ),
        ] = section_depth / 2 - flange_thickness / 2

        cross_section_area_1: Annotated[
            float,
            symbol(
                id="A_I",
                glyph='A_{"I"}',
                description="Cross-sectional area (1) — flanges and web",
                unit="mm^2",
            ),
        ] = 2 * section_width * flange_thickness + depth_of_web * web_thickness

        cross_section_area_2: Annotated[
            float,
            symbol(
                id="A_II",
                glyph='A_{"II"}',
                description="Cross-sectional area (2) — two root fillets",
                unit="mm^2",
            ),
        ] = 2 * root_radius**2 * (1 - math.pi / 4)

        cross_section_area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Cross-sectional area",
                unit="mm^2",
            ),
        ] = cross_section_area_1 + cross_section_area_2

        distance_to_centroid_in_the_z_z_axis: Annotated[
            float,
            symbol(
                id="C_z",
                glyph="C_{z}",
                description="Distance to centroid along z-z axis (from outer flange)",
                unit="mm",
            ),
        ] = section_depth / 2

        distance_to_centroid_in_the_y_y_axis: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Distance to centroid along y-y axis (from back of web)",
                unit="mm",
            ),
        ] = (
            section_width**2 * flange_thickness
            + depth_of_web * web_thickness**2 / 2
            + cross_section_area_2 * (web_thickness + 0.2234 * root_radius)
        ) / cross_section_area

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

    with document_section(id="bending", title="Second moments of area and moduli"):
        major_axis_rectangular_second_moment: Annotated[
            float,
            symbol(
                id="I_yy_1",
                glyph="I_{yy,1}",
                description="Second moment of area about major axis (1) — flanges and web",
                unit="mm^4",
            ),
        ] = section_width * section_depth**3 / 12 - (
            section_width - web_thickness
        ) * depth_of_web**3 / 12

        major_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_yy_2",
                glyph="I_{yy,2}",
                description="Second moment of area about major axis (2) — two root fillets",
                unit="mm^4",
            ),
        ] = (
            cross_section_area_2
            * (depth_between_fillets / 2 + 0.7766 * root_radius) ** 2
        )

        second_moment_of_area_about_major_axis: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about major axis",
                unit="mm^4",
            ),
        ] = major_axis_rectangular_second_moment + major_axis_root_second_moment

        minor_axis_rectangular_second_moment: Annotated[
            float,
            symbol(
                id="I_zz_1",
                glyph="I_{zz,1}",
                description="Second moment of area about minor axis (1) — flanges and web",
                unit="mm^4",
            ),
        ] = (
            web_thickness**3 * depth_of_web / 12
            + web_thickness
            * depth_of_web
            * (distance_to_centroid_in_the_y_y_axis - web_thickness / 2) ** 2
            + 2 * section_width**3 * flange_thickness / 12
            + 2
            * section_width
            * flange_thickness
            * (distance_to_centroid_in_the_y_y_axis - section_width / 2) ** 2
        )

        minor_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_zz_2",
                glyph="I_{zz,2}",
                description="Second moment of area about minor axis (2) — two root fillets",
                unit="mm^4",
            ),
        ] = (
            cross_section_area_2
            * (
                distance_to_centroid_in_the_y_y_axis
                - web_thickness
                - 0.2234 * root_radius
            )
            ** 2
        )

        second_moment_of_area_about_minor_axis: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Second moment of area about minor axis",
                unit="mm^4",
            ),
        ] = minor_axis_rectangular_second_moment + minor_axis_root_second_moment

        web_slenderness: Annotated[
            float,
            symbol(
                id="c_w_div_t_w",
                glyph="c_{w}/t_{w}",
                description="Web local buckling ratio",
                unit="",
            ),
        ] = depth_between_fillets / web_thickness

        flange_slenderness: Annotated[
            float,
            symbol(
                id="c_f_div_t_f",
                glyph="c_{f}/t_{f}",
                description="Flange local buckling ratio",
                unit="",
            ),
        ] = (section_width - web_thickness - root_radius) / flange_thickness

        radius_of_gyration_about_major_axis: Annotated[
            float,
            symbol(
                id="K_yy",
                glyph="K_{yy}",
                description="Radius of gyration about major axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_about_major_axis / cross_section_area)

        radius_of_gyration_about_minor_axis: Annotated[
            float,
            symbol(
                id="K_zz",
                glyph="K_{zz}",
                description="Radius of gyration about minor axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area_about_minor_axis / cross_section_area)

        elastic_section_modulus_about_the_major_axis: Annotated[
            float,
            symbol(
                id="S_yy",
                glyph="S_{yy}",
                description="Elastic section modulus about the major axis",
                unit="mm^3",
            ),
        ] = (
            second_moment_of_area_about_major_axis
            / distance_to_centroid_in_the_z_z_axis
        )

        elastic_section_modulus_about_the_minor_axis: Annotated[
            float,
            symbol(
                id="S_zz",
                glyph="S_{zz}",
                description="Elastic section modulus about the minor axis (minimum, to flange tips)",
                unit="mm^3",
            ),
        ] = second_moment_of_area_about_minor_axis / (
            section_width - distance_to_centroid_in_the_y_y_axis
        )

        major_axis_rectangular_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_yy_1",
                glyph="Z_{yy,1}",
                description="Plastic section modulus about major axis (1) — flanges and web",
                unit="mm^3",
            ),
        ] = section_width * section_depth**2 / 4 - (
            section_width - web_thickness
        ) * depth_of_web**2 / 4

        major_axis_root_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_yy_2",
                glyph="Z_{yy,2}",
                description="Plastic section modulus about major axis (2) — two root fillets",
                unit="mm^3",
            ),
        ] = cross_section_area_2 * (
            depth_between_fillets / 2 + 0.7766 * root_radius
        )

        plastic_section_modulus_about_major_axis: Annotated[
            float,
            symbol(
                id="Z_yy",
                glyph="Z_{yy}",
                description="Plastic section modulus about major axis",
                unit="mm^3",
            ),
        ] = major_axis_rectangular_plastic_modulus + major_axis_root_plastic_modulus

        minor_axis_pna_inside_web: Annotated[
            float,
            symbol(
                id="y_pna_1",
                glyph="y_{pna,1}",
                description="Trial plastic neutral axis from back of web (inside web)",
                unit="mm",
            ),
        ] = cross_section_area / (2 * section_depth)

        minor_axis_pna_outside_web: Annotated[
            float,
            symbol(
                id="y_pna_2",
                glyph="y_{pna,2}",
                description="Trial plastic neutral axis from back of web (outside web)",
                unit="mm",
            ),
        ] = web_thickness + (
            cross_section_area / 2
            - web_thickness * section_depth
            - cross_section_area_2
        ) / (2 * flange_thickness)

        first_moment_of_area_about_rear: Annotated[
            float,
            symbol(
                id="Z_total",
                glyph="Z_{total}",
                description="First moment of total area about back of web",
                unit="mm^3",
            ),
        ] = (
            section_depth * web_thickness**2 / 2
            + flange_thickness * (section_width**2 - web_thickness**2)
            + cross_section_area_2 * (web_thickness + 0.2234 * root_radius)
        )

        minor_axis_left_first_moment_outside_web: Annotated[
            float,
            symbol(
                id="Z_zz_2_temp",
                glyph="Z_{zz,2,temp}",
                description="Trial first moment of area left of minor-axis PNA about back of web (outside web)",
                unit="mm^3",
            ),
        ] = (
            section_depth * web_thickness**2 / 2
            + cross_section_area_2 * (web_thickness + 0.2234 * root_radius)
            + flange_thickness
            * (minor_axis_pna_outside_web**2 - web_thickness**2)
        )

        plastic_section_modulus_about_minor_axis: Annotated[
            float,
            symbol(
                id="Z_zz",
                glyph="Z_{zz}",
                description="Plastic section modulus about minor axis",
                unit="mm^3",
            ),
        ] = (
            (
                first_moment_of_area_about_rear
                - section_depth * minor_axis_pna_inside_web**2
            )
            if 0.5 * cross_section_area <= section_depth * web_thickness
            else (
                first_moment_of_area_about_rear
                - 2 * minor_axis_left_first_moment_outside_web
            )
        )

    with document_section(id="torsion", title="Torsional and buckling parameters"):
        warping_constant: Annotated[
            float,
            symbol(
                id="I_w", glyph="I_{w}", description="Warping constant", unit="mm^6"
            ),
        ] = distance_from_major_axis_to_flange_centroid**2 * (
            second_moment_of_area_about_minor_axis
            - cross_section_area
            * (distance_to_centroid_in_the_y_y_axis - web_thickness / 2) ** 2
            * (
                distance_from_major_axis_to_flange_centroid**2
                * cross_section_area
                / second_moment_of_area_about_major_axis
                - 1
            )
        )

        torsion_geometric_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="alpha_{1}",
                description="Torsion junction coefficient",
                unit="",
                comment="El Darwish–Johnston / SCI P363 regression for rolled channels with t_w ≤ t_f.",
            ),
        ] = (
            0.2621 * web_thickness / flange_thickness
            - 0.0908
            + 0.1231 * root_radius / flange_thickness
            - 0.0752 * root_radius * web_thickness / flange_thickness**2
            - 0.0945 * web_thickness**2 / flange_thickness**2
        )

        torsion_geometric_dimension: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Inscribed corner circle diameter",
                unit="mm",
            ),
        ] = 2 * (
            3 * root_radius
            + web_thickness
            + flange_thickness
            - math.sqrt(
                2
                * (2 * root_radius + web_thickness)
                * (2 * root_radius + flange_thickness)
            )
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
            2 / 3 * section_width * flange_thickness**3
            + 1 / 3 * depth_of_web * web_thickness**3
            + 2 * torsion_geometric_coefficient * torsion_geometric_dimension**4
            - 0.42 * flange_thickness**4
        )

        torsional_index: Annotated[
            float,
            symbol(
                id="X",
                glyph="X",
                description="Torsional index",
                unit="",
                comment="Not used for LTB about y-y when I_zz ≥ I_yy.",
            ),
        ] = math.sqrt(
            math.pi**2
            * young_modulus
            * cross_section_area
            * warping_constant
            / (
                20
                * shear_modulus
                * torsional_constant
                * second_moment_of_area_about_minor_axis
            )
        )

        buckling_geometric_coefficient: Annotated[
            float,
            symbol(
                id="g",
                glyph="g",
                description="Buckling geometric coefficient",
                unit="",
                comment="Clamps to 0 when I_zz ≥ I_yy (LTB about y-y is inapplicable).",
            ),
        ] = math.sqrt(
            max(
                0,
                1
                - second_moment_of_area_about_minor_axis
                / second_moment_of_area_about_major_axis,
            )
        )

        buckling_parameter: Annotated[
            float,
            symbol(
                id="U",
                glyph="U",
                description="Buckling parameter",
                unit="",
                comment="Equals 0 when I_zz ≥ I_yy (LTB about y-y is inapplicable).",
            ),
        ] = (
            plastic_section_modulus_about_major_axis
            * buckling_geometric_coefficient
            / cross_section_area
        ) ** 0.5 * (
            second_moment_of_area_about_minor_axis / warping_constant
        ) ** 0.25

    return {
        "shear_modulus": shear_modulus,
        "depth_of_web": depth_of_web,
        "depth_between_fillets": depth_between_fillets,
        "distance_from_major_axis_to_flange_centroid": distance_from_major_axis_to_flange_centroid,
        "cross_section_area_1": cross_section_area_1,
        "cross_section_area_2": cross_section_area_2,
        "cross_section_area": cross_section_area,
        "distance_to_centroid_in_the_z_z_axis": distance_to_centroid_in_the_z_z_axis,
        "distance_to_centroid_in_the_y_y_axis": distance_to_centroid_in_the_y_y_axis,
        "mass_per_metre_length": mass_per_metre_length,
        "major_axis_rectangular_second_moment": major_axis_rectangular_second_moment,
        "major_axis_root_second_moment": major_axis_root_second_moment,
        "second_moment_of_area_about_major_axis": second_moment_of_area_about_major_axis,
        "minor_axis_rectangular_second_moment": minor_axis_rectangular_second_moment,
        "minor_axis_root_second_moment": minor_axis_root_second_moment,
        "second_moment_of_area_about_minor_axis": second_moment_of_area_about_minor_axis,
        "web_slenderness": web_slenderness,
        "flange_slenderness": flange_slenderness,
        "radius_of_gyration_about_major_axis": radius_of_gyration_about_major_axis,
        "radius_of_gyration_about_minor_axis": radius_of_gyration_about_minor_axis,
        "elastic_section_modulus_about_the_major_axis": elastic_section_modulus_about_the_major_axis,
        "elastic_section_modulus_about_the_minor_axis": elastic_section_modulus_about_the_minor_axis,
        "major_axis_rectangular_plastic_modulus": major_axis_rectangular_plastic_modulus,
        "major_axis_root_plastic_modulus": major_axis_root_plastic_modulus,
        "plastic_section_modulus_about_major_axis": plastic_section_modulus_about_major_axis,
        "minor_axis_pna_inside_web": minor_axis_pna_inside_web,
        "minor_axis_pna_outside_web": minor_axis_pna_outside_web,
        "first_moment_of_area_about_rear": first_moment_of_area_about_rear,
        "minor_axis_left_first_moment_outside_web": minor_axis_left_first_moment_outside_web,
        "plastic_section_modulus_about_minor_axis": plastic_section_modulus_about_minor_axis,
        "warping_constant": warping_constant,
        "torsion_geometric_coefficient": torsion_geometric_coefficient,
        "torsion_geometric_dimension": torsion_geometric_dimension,
        "torsional_constant": torsional_constant,
        "torsional_index": torsional_index,
        "buckling_geometric_coefficient": buckling_geometric_coefficient,
        "buckling_parameter": buckling_parameter,
    }
