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
from _cso_bindings.core.geometry.primitives.fillet_pna import (
    calculate as solve_fillet_pna,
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
    id="en1993-pfc",
    title="EN 1993: Parallel flange channel properties",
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
@section(id="properties", title="Parallel flange channel properties", root=True)
def calculate(
    section_depth: SectionDepth = 430.0,
    section_width: SectionWidth = 100.0,
    web_thickness: WebThickness = 11.0,
    flange_thickness: FlangeThickness = 19.0,
    root_radius: RootRadius = 15.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Hot-rolled parallel flange channels only; C_y is measured from the outer web back.\n"
            "- Neglects fillet self-inertia; evaluates minor-axis PNA across web, root-fillet, and flange zones.\n"
            "- Shear centre S lies on the -y side of C (outside the web) by Vlasov thin-walled theory.\n"
            "- El Darwish & Johnston (1965) α_1 torsion junction regression is calibrated for t_w <= t_f and r_t / t_f <= 1.0 (overpredicts I_T for larger r_t / t_f)."
        ),
    )

    with document_section(id="geometry", title="Geometry, area, centroid and shear area"):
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

        rectangular_area: Annotated[
            float,
            symbol(
                id="A_rect",
                glyph="A_{rect}",
                description="Area of flanges and web without fillets",
                unit="mm^2",
            ),
        ] = 2.0 * section_width * flange_thickness + depth_of_web * web_thickness

        fillets_area: Annotated[
            float,
            symbol(
                id="A_fil",
                glyph="A_{fil}",
                description="Combined area of the two root fillets",
                unit="mm^2",
            ),
        ] = 2.0 * root_radius**2 * (1.0 - math.pi / 4.0)

        area: Annotated[
            float,
            symbol(
                id="A_sec",
                glyph="A_{sec}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = rectangular_area + fillets_area

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_L",
                glyph="m_{L}",
                description="Mass per unit length",
                unit="kg/m",
            ),
        ] = area * STEEL_DENSITY / 1.0e6

        centroid_y: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Distance to centroid along y-y axis from outer back of web",
                unit="mm",
            ),
        ] = (
            section_width**2 * flange_thickness
            + depth_of_web * web_thickness**2 / 2.0
            + fillets_area * (web_thickness + 0.2234 * root_radius)
        ) / area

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
        ] = (section_width - web_thickness - root_radius) / flange_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Shear area parallel to web (EN 1993-1-1 Cl. 6.2.6(3)(b))",
                unit="mm^2",
            ),
        ] = (
            area
            - 2.0 * section_width * flange_thickness
            + (web_thickness + root_radius) * flange_thickness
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
            - 2.0 * web_thickness
            - (4.0 - math.pi) * root_radius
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
            section_width * section_depth**3 / 12.0
            - (section_width - web_thickness) * depth_of_web**3 / 12.0
        )

        major_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_y_2",
                glyph="I_{y,2}",
                description="Major-axis second moment of area of two root fillets",
                unit="mm^4",
            ),
        ] = (
            fillets_area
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

        minor_axis_rectangular_second_moment: Annotated[
            float,
            symbol(
                id="I_z_1",
                glyph="I_{z,1}",
                description="Minor-axis second moment of area of flanges and web",
                unit="mm^4",
            ),
        ] = (
            web_thickness**3 * depth_of_web / 12.0
            + web_thickness * depth_of_web * (centroid_y - web_thickness / 2.0) ** 2
            + 2.0 * section_width**3 * flange_thickness / 12.0
            + 2.0
            * section_width
            * flange_thickness
            * (centroid_y - section_width / 2.0) ** 2
        )

        minor_axis_root_second_moment: Annotated[
            float,
            symbol(
                id="I_z_2",
                glyph="I_{z,2}",
                description="Minor-axis second moment of area of two root fillets",
                unit="mm^4",
            ),
        ] = (
            fillets_area
            * (centroid_y - web_thickness - 0.2234 * root_radius) ** 2
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about minor axis (z-z)",
                unit="mm^4",
            ),
        ] = minor_axis_rectangular_second_moment + minor_axis_root_second_moment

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
                description="Minimum elastic section modulus about minor axis (z-z, to flange tips)",
                unit="mm^3",
            ),
        ] = second_moment_z / (section_width - centroid_y)

        major_axis_rectangular_plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y_1",
                glyph="W_{pl,y,1}",
                description="Major-axis plastic modulus of flanges and web",
                unit="mm^3",
            ),
        ] = (
            section_width * section_depth**2 / 4.0
            - (section_width - web_thickness) * depth_of_web**2 / 4.0
        )

        major_axis_root_plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y_2",
                glyph="W_{pl,y,2}",
                description="Major-axis plastic modulus of two root fillets",
                unit="mm^3",
            ),
        ] = fillets_area * (depth_between_fillets / 2.0 + 0.7766 * root_radius)

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about major axis (y-y)",
                unit="mm^3",
            ),
        ] = major_axis_rectangular_plastic_modulus + major_axis_root_plastic_modulus

        root_fillet_centroid_offset: Annotated[
            float,
            symbol(
                id="c_r",
                glyph="c_{r}",
                description="Exact root-fillet centroid distance from inner web face",
                unit="mm",
            ),
        ] = root_radius * (10.0 - 3.0 * math.pi) / (12.0 - 3.0 * math.pi)

        flange_pair_thickness: Annotated[
            float,
            symbol(
                id="t_fp",
                glyph="t_{fp}",
                description="Combined thickness of both flanges across minor-axis fillet zone",
                unit="mm",
            ),
        ] = 2.0 * flange_thickness

        fillet_zone_area: Annotated[
            float,
            symbol(
                id="A_fz",
                glyph="A_{fz}",
                description="Combined flange and fillet area across root-fillet zone [t_w, t_w + r_t]",
                unit="mm^2",
            ),
        ] = flange_pair_thickness * root_radius + fillets_area

        fillet_zone_target_area: Annotated[
            float,
            symbol(
                id="A_fz_req",
                glyph="A_{fz,req}",
                description="Area required inside root-fillet zone to reach half total area",
                unit="mm^2",
            ),
        ] = max(0.0, min(0.5 * area - section_depth * web_thickness, fillet_zone_area))

    fillet_pna = solve_fillet_pna(
        stem_width=flange_pair_thickness,
        fillet_radius=root_radius,
        target_area=fillet_zone_target_area,
    )

    with document_section(
        id="minor-axis-plastic",
        title="Minor-axis plastic neutral axis and modulus",
    ):
        minor_axis_pna_inside_web: Annotated[
            float,
            symbol(
                id="y_pna_1",
                glyph="y_{pna,1}",
                description="Trial minor-axis plastic neutral axis from back of web (inside web)",
                unit="mm",
            ),
        ] = area / (2.0 * section_depth)

        minor_axis_pna_in_fillet: Annotated[
            float,
            symbol(
                id="y_pna_r",
                glyph="y_{pna,r}",
                description="Trial minor-axis plastic neutral axis from back of web (root-fillet zone)",
                unit="mm",
            ),
        ] = web_thickness + fillet_pna["pna_offset"]

        minor_axis_pna_outside_web: Annotated[
            float,
            symbol(
                id="y_pna_2",
                glyph="y_{pna,2}",
                description="Trial minor-axis plastic neutral axis from back of web (in flanges)",
                unit="mm",
            ),
        ] = web_thickness + (
            area / 2.0 - web_thickness * section_depth - fillets_area
        ) / flange_pair_thickness

        plastic_neutral_axis_z: Annotated[
            float,
            symbol(
                id="y_pna_z",
                glyph="y_{pna,z}",
                description="Distance from outer back of web to minor-axis plastic neutral axis",
                unit="mm",
                comment="Exact three-region PNA across web, root-fillet zone, and flanges",
            ),
        ] = (
            minor_axis_pna_inside_web
            if 0.5 * area <= section_depth * web_thickness
            else (
                minor_axis_pna_in_fillet
                if 0.5 * area < section_depth * web_thickness + fillet_zone_area
                else minor_axis_pna_outside_web
            )
        )

        first_moment_about_web_back: Annotated[
            float,
            symbol(
                id="Q_rear",
                glyph="Q_{rear}",
                description="First moment of total area about outer back of web",
                unit="mm^3",
            ),
        ] = (
            section_depth * web_thickness**2 / 2.0
            + flange_thickness * (section_width**2 - web_thickness**2)
            + fillets_area * (web_thickness + root_fillet_centroid_offset)
        )

        minor_axis_left_q_web: Annotated[
            float,
            symbol(
                id="Q_z_1",
                glyph="Q_{z,1}",
                description="First moment of area left of minor-axis PNA about back of web (web regime)",
                unit="mm^3",
            ),
        ] = 0.5 * section_depth * minor_axis_pna_inside_web**2

        minor_axis_left_q_fillet: Annotated[
            float,
            symbol(
                id="Q_z_r",
                glyph="Q_{z,r}",
                description="First moment of area left of minor-axis PNA about back of web (root-fillet regime)",
                unit="mm^3",
            ),
        ] = (
            0.5 * section_depth * web_thickness**2
            + web_thickness * (0.5 * area - section_depth * web_thickness)
            + fillet_pna["first_moment_about_base"]
        )

        minor_axis_left_first_moment_outside_web: Annotated[
            float,
            symbol(
                id="Q_z_2",
                glyph="Q_{z,2}",
                description="First moment of area left of minor-axis PNA about back of web (flange regime)",
                unit="mm^3",
            ),
        ] = (
            section_depth * web_thickness**2 / 2.0
            + fillets_area * (web_thickness + root_fillet_centroid_offset)
            + flange_thickness * (minor_axis_pna_outside_web**2 - web_thickness**2)
        )

        minor_axis_left_first_moment: Annotated[
            float,
            symbol(
                id="Q_z_left",
                glyph="Q_{z,left}",
                description="Governing first moment of half-section left of minor-axis PNA about back of web",
                unit="mm^3",
            ),
        ] = (
            minor_axis_left_q_web
            if 0.5 * area <= section_depth * web_thickness
            else (
                minor_axis_left_q_fillet
                if 0.5 * area < section_depth * web_thickness + fillet_zone_area
                else minor_axis_left_first_moment_outside_web
            )
        )

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about minor axis (z-z)",
                unit="mm^3",
            ),
        ] = first_moment_about_web_back - 2.0 * minor_axis_left_first_moment

    with document_section(id="torsion", title="Shear centre, torsion and warping"):
        centreline_depth: Annotated[
            float,
            symbol(
                id="h_0",
                glyph="h_{0}",
                description="Distance between flange centrelines (h_t - t_f)",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        centreline_flange_width: Annotated[
            float,
            symbol(
                id="b_0",
                glyph="b_{0}",
                description="Centreline flange width measured from web centreline",
                unit="mm",
            ),
        ] = section_width - web_thickness / 2.0

        shear_centre_web_offset: Annotated[
            float,
            symbol(
                id="e_0",
                glyph="e_{0}",
                description="Thin-walled shear-centre distance outside web centreline (Vlasov)",
                unit="mm",
            ),
        ] = (
            3.0
            * centreline_flange_width**2
            * flange_thickness
            / (
                6.0 * centreline_flange_width * flange_thickness
                + centreline_depth * web_thickness
            )
        )

        shear_centre_offset_y: Annotated[
            float,
            symbol(
                id="y_0",
                glyph="y_{0}",
                description="Distance magnitude between centroid C and shear centre S along y-y",
                unit="mm",
                comment="S lies outside the web (-y side of C)",
            ),
        ] = (centroid_y - web_thickness / 2.0) + shear_centre_web_offset

        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant",
                unit="mm^6",
            ),
        ] = flange_centroid_half_spacing**2 * (
            second_moment_z
            - area
            * (centroid_y - web_thickness / 2.0) ** 2
            * (flange_centroid_half_spacing**2 * area / second_moment_y - 1.0)
        )

        torsion_junction_coefficient: Annotated[
            float,
            symbol(
                id="alpha_1",
                glyph="α_{1}",
                description="Corner torsion junction coefficient",
                unit="",
                comment="El Darwish & Johnston (1965)",
            ),
        ] = (
            0.2621 * web_thickness / flange_thickness
            - 0.0908
            + 0.1231 * root_radius / flange_thickness
            - 0.0752 * root_radius * web_thickness / flange_thickness**2
            - 0.0945 * web_thickness**2 / flange_thickness**2
        )

        torsion_inscribed_diameter: Annotated[
            float,
            symbol(
                id="D_1",
                glyph="D_{1}",
                description="Inscribed corner circle diameter",
                unit="mm",
            ),
        ] = 2.0 * (
            3.0 * root_radius
            + web_thickness
            + flange_thickness
            - math.sqrt(
                2.0
                * (2.0 * root_radius + web_thickness)
                * (2.0 * root_radius + flange_thickness)
            )
        )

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
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "depth_between_fillets": depth_between_fillets,
        "flange_centroid_half_spacing": flange_centroid_half_spacing,
        "centroid_y": centroid_y,
        "shear_centre_offset_y": shear_centre_offset_y,
        "web_slenderness_ratio": web_slenderness_ratio,
        "flange_slenderness_ratio": flange_slenderness_ratio,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "plastic_modulus_y": plastic_modulus_y,
        "plastic_neutral_axis_z": plastic_neutral_axis_z,
        "plastic_modulus_z": plastic_modulus_z,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
