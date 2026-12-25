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

from standards.en1993.gen1.cen.clauses.material.constants import STEEL_DENSITY

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-hot-formed-i-section",
    title="EN 1993: Hot-rolled I-section properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10365",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "second_moment_z",
        ],
    },
)
@section(id="properties", title="Section properties", root=True)
def calculate(
    section_depth: SectionDepth = 1056.0,
    section_width: SectionWidth = 314.0,
    web_thickness: WebThickness = 36.0,
    flange_thickness: FlangeThickness = 64.0,
    root_radius: RootRadius = 30.0,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Hot-rolled I- or H-section with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor)."
        ),
        alt=(
            "Schematic hot-rolled I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Parallel-flange hot-rolled I- and H-sections only (excludes welded or tapered sections).\n"
            "- Neglects fillet self-inertia; uses exact thin-walled Vlasov warping constant I_w = t_f b_t^3 (h_t - t_f)^2 / 24.\n"
            "- El Darwish & Johnston (1965) α_1 torsion junction regression is calibrated for t_w <= t_f and r_t / t_f <= 1.0 (overpredicts I_T for larger r_t / t_f).\n"
            "- Base geometric shear area A_{v,z} applies Cl. 6.2.6(3)(a) with base η = 1.0 (shear design assemblies apply the η_v h_w t_w floor)."
        ),
    )

    with document_section(id="geometry", title="Geometry, area and shear area"):
        depth_of_web: Annotated[
            float,
            symbol(id="h_w", glyph="h_{w}", description="Clear depth between flanges", unit="mm"),
        ] = section_depth - 2.0 * flange_thickness

        depth_between_fillets: Annotated[
            float,
            symbol(
                id="d_t",
                glyph="d_{t}",
                description="Flat web depth between root fillets",
                unit="mm",
            ),
        ] = section_depth - 2.0 * flange_thickness - 2.0 * root_radius

        flange_centroid_half_spacing: Annotated[
            float,
            symbol(
                id="h_f",
                glyph="h_{f}",
                description="Half-distance between flange centroids (from y-y axis)",
                unit="mm",
            ),
        ] = (section_depth - flange_thickness) / 2.0

        flange_area: Annotated[
            float,
            symbol(
                id="A_fl",
                glyph="A_{fl}",
                description="Single flange area",
                unit="mm^2",
            ),
        ] = section_width * flange_thickness

        web_area: Annotated[
            float,
            symbol(id="A_w", glyph="A_{w}", description="Clear web area", unit="mm^2"),
        ] = depth_of_web * web_thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_r",
                glyph="A_{r}",
                description="Area of one root fillet spandrel",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1.0 - math.pi / 4.0)

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = 2.0 * flange_area + web_area + 4.0 * root_fillet_area

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        web_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_w_t_w",
                glyph="c_{w}/t_{w}",
                description="Flat web width-to-thickness ratio",
                unit="",
            ),
        ] = depth_between_fillets / web_thickness

        flange_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_f_t_f",
                glyph="c_{f}/t_{f}",
                description="Flat flange outstand width-to-thickness ratio",
                unit="",
            ),
        ] = 0.5 * (section_width - web_thickness - 2.0 * root_radius) / flange_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Base geometric shear area parallel to web (EN 1993-1-1 Cl. 6.2.6(3)(a), base η = 1.0)",
                unit="mm^2",
            ),
        ] = max(
            area
            - 2.0 * section_width * flange_thickness
            + (web_thickness + 2.0 * root_radius) * flange_thickness,
            depth_of_web * web_thickness,
        )

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per unit length",
                unit="m^2/m",
            ),
        ] = (
            2.0 * section_depth
            + 4.0 * section_width
            + 2.0 * math.pi * root_radius
            - 8.0 * root_radius
            - 2.0 * web_thickness
        ) / 1000.0

        surface_area_per_tonne: Annotated[
            float,
            symbol(
                id="A_m_t",
                glyph="A_{m,t}",
                description="Surface area per tonne of steel",
                unit="m^2/t",
                comment="Factor 1000 converts kg/m to t/m",
            ),
        ] = 1000.0 * surface_area_per_metre / mass_per_metre

    with document_section(id="bending", title="Second moments of area and moduli"):
        major_axis_rectangular_second_moment: Annotated[
            float,
            symbol(
                id="I_y_1",
                glyph="I_{y,1}",
                description="Major-axis second moment of area of flanges and web",
                unit="mm^4",
            ),
        ] = (
            2.0 * flange_area * flange_thickness**2 / 12.0
            + 2.0 * flange_area * flange_centroid_half_spacing**2
            + web_area * depth_of_web**2 / 12.0
        )

        major_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_y_2",
                glyph="I_{y,2}",
                description="Major-axis second moment of area of four root fillets",
                unit="mm^4",
                comment="Spandrel centroid factor 0.7766 (exact 0.77663); fillet self-inertia neglected",
            ),
        ] = (
            4.0
            * root_fillet_area
            * (depth_between_fillets / 2.0 + 0.7766 * root_radius) ** 2
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about major axis (y-y)",
                unit="mm^4",
            ),
        ] = major_axis_rectangular_second_moment + major_axis_root_second_moment

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about minor axis (z-z)",
                unit="mm^4",
                comment="Spandrel centroid factor 0.2234 (exact 0.22337); fillet self-inertia neglected",
            ),
        ] = (
            2.0 * flange_area * section_width**2 / 12.0
            + web_area * web_thickness**2 / 12.0
            + 4.0 * root_fillet_area * (web_thickness / 2.0 + 0.2234 * root_radius) ** 2
        )

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about major axis (y-y)",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about minor axis (z-z)",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about major axis (y-y)",
                unit="mm^3",
            ),
        ] = second_moment_y / (section_depth / 2.0)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about minor axis (z-z)",
                unit="mm^3",
            ),
        ] = second_moment_z / (section_width / 2.0)

        major_axis_rectangular_plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y_1",
                glyph="W_{pl,y,1}",
                description="Major-axis plastic modulus of flanges and web",
                unit="mm^3",
            ),
        ] = (
            2.0 * flange_area * flange_centroid_half_spacing
            + web_area * depth_of_web / 4.0
        )

        major_axis_root_plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y_2",
                glyph="W_{pl,y,2}",
                description="Major-axis plastic modulus of four root fillets",
                unit="mm^3",
            ),
        ] = (
            4.0
            * root_fillet_area
            * (depth_between_fillets / 2.0 + 0.7766 * root_radius)
        )

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about major axis (y-y)",
                unit="mm^3",
            ),
        ] = major_axis_rectangular_plastic_modulus + major_axis_root_plastic_modulus

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about minor axis (z-z)",
                unit="mm^3",
            ),
        ] = (
            2.0 * flange_area * (section_width / 4.0)
            + web_area * (web_thickness / 4.0)
            + 4.0 * root_fillet_area * (web_thickness / 2.0 + 0.2234 * root_radius)
        )

    with document_section(id="torsion", title="Torsional and warping constants"):
        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant (thin-walled Vlasov flange formula)",
                unit="mm^6",
            ),
        ] = (
            flange_thickness
            * section_width**3
            * (section_depth - flange_thickness) ** 2
            / 24.0
        )

        torsion_junction_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="α_{1}",
                description="Web-flange torsion junction coefficient",
                unit="",
                comment="El Darwish & Johnston (1965)",
            ),
        ] = (
            0.2204 * web_thickness / flange_thickness
            - 0.042
            + 0.1355 * root_radius / flange_thickness
            - 0.0865 * root_radius * web_thickness / flange_thickness**2
            - 0.0725 * web_thickness**2 / flange_thickness**2
        )

        torsion_inscribed_diameter: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Inscribed circle diameter at web-flange junction",
                unit="mm",
            ),
        ] = (
            (flange_thickness + root_radius) ** 2
            + (root_radius + 0.25 * web_thickness) * web_thickness
        ) / (2.0 * root_radius + flange_thickness)

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant",
                unit="mm^4",
            ),
        ] = (
            (2.0 / 3.0) * section_width * flange_thickness**3
            + (1.0 / 3.0) * depth_of_web * web_thickness**3
            + 2.0 * torsion_junction_coefficient * torsion_inscribed_diameter**4
            - 0.42 * flange_thickness**4
        )

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "depth_between_fillets": depth_between_fillets,
        "flange_centroid_half_spacing": flange_centroid_half_spacing,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "web_slenderness_ratio": web_slenderness_ratio,
        "flange_slenderness_ratio": flange_slenderness_ratio,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "plastic_modulus_y": plastic_modulus_y,
        "plastic_modulus_z": plastic_modulus_z,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
