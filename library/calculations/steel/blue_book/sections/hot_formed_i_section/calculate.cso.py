"""Gross section properties for a doubly symmetric hot-rolled parallel-flange I- or H-section."""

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
    id="blue-book-hot-formed-i-section",
    title="Blue Book: Hot-formed I-section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/20-basic-section-properties-hot-formed-I-sections-wsw755a0a50.json",
        "ogSourceId": "wsw755a0a50",
        "standard": "BS EN 1993-1-1 / BS EN 10365 / BS 4-1 / SCI P363",
    },
)
@section(id="properties", title="Section properties", root=True)
def calculate(
    section_depth: Annotated[
        float, symbol(glyph="h_{t}", description="Section depth", unit="mm")
    ] = 1056,
    section_width: Annotated[
        float, symbol(glyph="b_{t}", description="Section width", unit="mm")
    ] = 314,
    web_thickness: Annotated[
        float, symbol(glyph="t_{w}", description="Web thickness", unit="mm")
    ] = 36,
    flange_thickness: Annotated[
        float, symbol(glyph="t_{f}", description="Flange thickness", unit="mm")
    ] = 64,
    root_radius: Annotated[
        float, symbol(glyph="r_{t}", description="Root radius", unit="mm")
    ] = 30,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000,
    poisson_ratio: Annotated[
        float, symbol(glyph="ν_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="ρ_{t}", description="Density", unit="kg/m^3")
    ] = 7850,
) -> CalculationResults:
    assert section_depth > 0, "Section depth h_t must be positive."
    assert section_width > 0, "Section width b_t must be positive."
    assert web_thickness > 0, "Web thickness t_w must be positive."
    assert flange_thickness > 0, "Flange thickness t_f must be positive."
    assert root_radius >= 0, "Root radius r_t must be non-negative."
    assert section_depth > 2 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + 2 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius."
    )
    assert young_modulus > 0, "Young's modulus E_t must be positive."
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 ≤ ν_t < 0.5."
    assert density > 0, "Density ρ_t must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for a doubly symmetric hot-rolled "
            "parallel-flange I- or H-section to BS EN 10365 / BS 4-1, SCI P363 "
            "(Blue Book), and BS EN 1993-1-1. Default parameters represent a "
            "UKB 1016 × 305 × 584 when run standalone. Uses EN 1993-1-1 principal "
            "centroidal axes: y-y (major, parallel to flanges) and z-z (minor, "
            "along the web). Symbol convention relative to EN 1993-1-1 / SCI P363: "
            "K_yy and K_zz denote radii of gyration (i_y, i_z); S_yy and S_zz "
            "denote elastic section moduli (W_el,y, W_el,z); and Z_Pyy and Z_Pzz "
            "denote plastic section moduli (W_pl,y, W_pl,z) — note that S (elastic) "
            "and Z (plastic) are inverted relative to BS 5950, where S is plastic "
            "and Z is elastic. Root fillets use the SCI P363 centroid offsets "
            "0.7766 r_t and 0.2234 r_t with negligible fillet self-inertia omitted; "
            "I_w = I_zz (h_t − t_f)² / 4 includes web and fillet contributions to "
            "I_zz (rather than the flange-only expression t_f b_t³ (h_t − t_f)² / 24); "
            "and α_1 applies to rolled sections with t_w ≤ t_f. When I_zz ≥ I_yy, "
            "g and U clamp to 0 (lateral-torsional buckling about y-y is inapplicable) "
            "and X is not used for LTB about y-y. Intermediate values are carried at "
            "full floating-point precision. Geometric properties only; does not "
            "establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Schematic hot-rolled I-section showing h_t, b_t, d_t, t_f, t_w, r_t "
            "and EN 1993-1-1 axes y-y and z-z."
        ),
        alt=(
            "Schematic hot-rolled I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(id="G_t", glyph="G_{t}", description="Shear modulus", unit="N/mm^2"),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(id="geometry", title="Geometry, area and detailing"):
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

        distance_to_centroid_in_the_y_y_axis: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Distance from centroid (z-z axis) to extreme flange edge along y",
                unit="mm",
            ),
        ] = section_width / 2

        distance_to_centroid_in_the_z_z_axis: Annotated[
            float,
            symbol(
                id="C_z",
                glyph="C_{z}",
                description="Distance from centroid (y-y axis) to extreme flange face along z",
                unit="mm",
            ),
        ] = section_depth / 2

        cross_section_area_1: Annotated[
            float,
            symbol(
                id="A_I",
                glyph='A_{"I"}',
                description="Cross-sectional area of flanges and web (without fillets)",
                unit="mm^2",
            ),
        ] = 2 * section_width * flange_thickness + depth_of_web * web_thickness

        flange_area: Annotated[
            float,
            symbol(
                id="A_flange",
                glyph="A_{flange}",
                description="Single flange area",
                unit="mm^2",
            ),
        ] = section_width * flange_thickness

        web_area: Annotated[
            float,
            symbol(id="A_web", glyph="A_{web}", description="Web area", unit="mm^2"),
        ] = depth_of_web * web_thickness

        cross_section_area_2: Annotated[
            float,
            symbol(
                id="A_root",
                glyph="A_{root}",
                description="Area of one root fillet",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1 - math.pi / 4)

        cross_section_area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Total cross-sectional area",
                unit="mm^2",
            ),
        ] = cross_section_area_1 + 4 * cross_section_area_2

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

        web_slenderness: Annotated[
            float,
            symbol(
                id="c_w_div_t_w",
                glyph="c_{w}/t_{w}",
                description="Web slenderness",
                unit="",
            ),
        ] = (section_depth - 2 * (flange_thickness + root_radius)) / web_thickness

        flange_slenderness: Annotated[
            float,
            symbol(
                id="c_f_div_t_f",
                glyph="c_{f}/t_{f}",
                description="Flange slenderness",
                unit="",
            ),
        ] = 0.5 * (section_width - (web_thickness + 2 * root_radius)) / flange_thickness

        end_clearance: Annotated[
            float,
            symbol(
                id="C_end_clearance",
                glyph="C_{end,clearance}",
                description="End clearance",
                unit="mm",
                comment="SCI P363 detailing: round half-up of t_w/2 + 2 mm.",
            ),
        ] = math.floor(web_thickness / 2 + 2.5)

        notch_width: Annotated[
            float,
            symbol(
                id="N_notch",
                glyph="N_{notch}",
                description="Notch width",
                unit="mm",
                comment="SCI P363 detailing: 10 mm clearance, rounded up to even mm.",
            ),
        ] = math.ceil(((section_width - web_thickness) / 2 + 10) * 0.5) * 2

        notch_depth: Annotated[
            float,
            symbol(
                id="n_notch",
                glyph="n_{notch}",
                description="Notch depth",
                unit="mm",
                comment="SCI P363 detailing: rounded up to even mm.",
            ),
        ] = math.ceil((section_depth - depth_between_fillets) / 2 * 0.5) * 2

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per metre length",
                unit="m^2/m",
                comment="Section perimeter divided by 1000 mm/m.",
            ),
        ] = (
            2 * section_depth
            + 4 * section_width
            + 2 * math.pi * root_radius
            - 8 * root_radius
            - 2 * web_thickness
        ) / 1000

        surface_area_per_tonne: Annotated[
            float,
            symbol(
                id="A_m_div_m_m",
                glyph="A_{m}/m_{m}",
                description="Surface area per tonne",
                unit="m^2/t",
                comment="1000 kg/t.",
            ),
        ] = surface_area_per_metre * 1000 / mass_per_metre_length

    with document_section(id="bending", title="Second moments of area and moduli"):
        major_axis_rectangular_second_moment: Annotated[
            float,
            symbol(
                id="I_yy_1",
                glyph="I_{yy,1}",
                description="Second moment of area about major axis — flanges and web",
                unit="mm^4",
            ),
        ] = (
            2 * flange_area * flange_thickness**2 / 12
            + 2 * flange_area * distance_from_major_axis_to_flange_centroid**2
            + web_area * depth_of_web**2 / 12
        )

        major_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_yy_2",
                glyph="I_{yy,2}",
                description="Second moment of area about major axis — four root fillets",
                unit="mm^4",
                comment="SCI P363 centroid factor 0.7766 (exact 0.77663); fillet self-inertia neglected.",
            ),
        ] = (
            4
            * cross_section_area_2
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

        second_moment_of_area_about_minor_axis: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Second moment of area about minor axis",
                unit="mm^4",
                comment="SCI P363 centroid factor 0.2234 (exact 0.22337); fillet self-inertia neglected.",
            ),
        ] = (
            2 * flange_area * section_width**2 / 12
            + web_area * web_thickness**2 / 12
            + 4 * cross_section_area_2 * (web_thickness / 2 + 0.2234 * root_radius) ** 2
        )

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
                description="Elastic section modulus about major axis",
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
                description="Elastic section modulus about minor axis",
                unit="mm^3",
            ),
        ] = (
            second_moment_of_area_about_minor_axis
            / distance_to_centroid_in_the_y_y_axis
        )

        major_axis_rectangular_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_Pyy_1",
                glyph="Z_{Pyy,1}",
                description="Plastic section modulus about major axis — flanges and web",
                unit="mm^3",
            ),
        ] = (
            2 * flange_area * distance_from_major_axis_to_flange_centroid
            + web_area * depth_of_web / 4
        )

        major_axis_root_plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_Pyy_2",
                glyph="Z_{Pyy,2}",
                description="Plastic section modulus about major axis — four root fillets",
                unit="mm^3",
                comment="SCI P363 centroid factor 0.7766 (exact 0.77663).",
            ),
        ] = (
            4
            * cross_section_area_2
            * (depth_between_fillets / 2 + 0.7766 * root_radius)
        )

        plastic_section_modulus_about_major_axis: Annotated[
            float,
            symbol(
                id="Z_Pyy",
                glyph="Z_{Pyy}",
                description="Plastic section modulus about major axis",
                unit="mm^3",
            ),
        ] = major_axis_rectangular_plastic_modulus + major_axis_root_plastic_modulus

        plastic_section_modulus_about_minor_axis: Annotated[
            float,
            symbol(
                id="Z_Pzz",
                glyph="Z_{Pzz}",
                description="Plastic section modulus about minor axis",
                unit="mm^3",
                comment="SCI P363 centroid factor 0.2234 (exact 0.22337).",
            ),
        ] = (
            2 * flange_area * (section_width / 4)
            + web_area * (web_thickness / 4)
            + 4 * cross_section_area_2 * (web_thickness / 2 + 0.2234 * root_radius)
        )

    with document_section(id="torsion", title="Torsional and buckling parameters"):
        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant",
                unit="mm^6",
                comment="Approximation including web and fillet I_zz; flange-only SCI P363 formula is t_f b_t³ (h_t − t_f)² / 24.",
            ),
        ] = (
            second_moment_of_area_about_minor_axis
            * (section_depth - flange_thickness) ** 2
            / 4
        )

        torsion_geometric_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="α_{1}",
                description="Torsion junction coefficient",
                unit="",
                comment="El Darwish–Johnston / SCI P363 regression for rolled sections with t_w ≤ t_f.",
            ),
        ] = (
            0.2204 * web_thickness / flange_thickness
            - 0.042
            + 0.1355 * root_radius / flange_thickness
            - 0.0865 * root_radius * web_thickness / flange_thickness**2
            - 0.0725 * web_thickness**2 / flange_thickness**2
        )

        torsion_geometric_dimension: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Inscribed circle diameter at web-flange junction",
                unit="mm",
            ),
        ] = (flange_thickness + root_radius) ** 2 / (
            2 * root_radius + flange_thickness
        ) + (root_radius + 0.25 * web_thickness) * web_thickness / (
            2 * root_radius + flange_thickness
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T", glyph="I_{T}", description="Torsional constant", unit="mm^4"
            ),
        ] = (
            2 / 3 * section_width * flange_thickness**3
            + 1 / 3 * (section_depth - 2 * flange_thickness) * web_thickness**3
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
                description="Buckling stiffness factor",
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
        "distance_to_centroid_in_the_y_y_axis": distance_to_centroid_in_the_y_y_axis,
        "distance_to_centroid_in_the_z_z_axis": distance_to_centroid_in_the_z_z_axis,
        "cross_section_area_1": cross_section_area_1,
        "flange_area": flange_area,
        "web_area": web_area,
        "cross_section_area_2": cross_section_area_2,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "web_slenderness": web_slenderness,
        "flange_slenderness": flange_slenderness,
        "end_clearance": end_clearance,
        "notch_width": notch_width,
        "notch_depth": notch_depth,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "major_axis_rectangular_second_moment": major_axis_rectangular_second_moment,
        "major_axis_root_second_moment": major_axis_root_second_moment,
        "second_moment_of_area_about_major_axis": second_moment_of_area_about_major_axis,
        "second_moment_of_area_about_minor_axis": second_moment_of_area_about_minor_axis,
        "radius_of_gyration_about_major_axis": radius_of_gyration_about_major_axis,
        "radius_of_gyration_about_minor_axis": radius_of_gyration_about_minor_axis,
        "elastic_section_modulus_about_the_major_axis": elastic_section_modulus_about_the_major_axis,
        "elastic_section_modulus_about_the_minor_axis": elastic_section_modulus_about_the_minor_axis,
        "major_axis_rectangular_plastic_modulus": major_axis_rectangular_plastic_modulus,
        "major_axis_root_plastic_modulus": major_axis_root_plastic_modulus,
        "plastic_section_modulus_about_major_axis": plastic_section_modulus_about_major_axis,
        "plastic_section_modulus_about_minor_axis": plastic_section_modulus_about_minor_axis,
        "warping_constant": warping_constant,
        "torsion_geometric_coefficient": torsion_geometric_coefficient,
        "torsion_geometric_dimension": torsion_geometric_dimension,
        "torsional_constant": torsional_constant,
        "torsional_index": torsional_index,
        "buckling_geometric_coefficient": buckling_geometric_coefficient,
        "buckling_parameter": buckling_parameter,
    }
