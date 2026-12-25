"""Gross section properties for a structural tee split from a rolled I- or H-section."""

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
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i",
    title="EN 1993: Tee split from I- or H-section properties",
    metadata={
        "standard": "EN 1993-1-1",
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
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Structural tee split from an I- or H-section with EN 1993-1-1 axes "
            "y-y (flange) and z-z (symmetry). Point C marks the centroid (C_y "
            "from outer flange face) and S marks the shear centre."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, shear centre S at the flange mid-plane "
            "and z-z intersection, horizontal axis y-y, and vertical symmetry "
            "axis z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Rolled structural tees split from I- or H-sections only (excludes welded tees).\n"
            "- Uses exact fillet spandrel inertia I_{r,0} and a three-region PNA model (flange, root-fillet zone, stem) for W_{pl,y}.\n"
            "- El Darwish & Johnston (1965) α_1 torsion junction regression is calibrated for t_w <= t_f and r_t / t_f <= 1.0 (overpredicts I_T for larger r_t / t_f).\n"
            "- Shear area A_{v,z} follows EN 1993-1-1:2005+A1:2014 Cl. 6.2.6(3)(c) for rolled T-sections."
        ),
    )

    with document_section(
        id="areas-slenderness", title="Areas, mass, shear area and slenderness ratios"
    ):
        flange_area: Annotated[
            float,
            symbol(
                id="A_fl",
                glyph="A_{fl}",
                description="Flange area",
                unit="mm^2",
            ),
        ] = section_breadth * flange_thickness

        root_fillet_area: Annotated[
            float,
            symbol(
                id="A_r",
                glyph="A_{r}",
                description="Single root fillet area",
                unit="mm^2",
            ),
        ] = root_radius**2 * (1.0 - math.pi / 4.0)

        web_area: Annotated[
            float,
            symbol(
                id="A_w",
                glyph="A_{w}",
                description="Web (stem) area below flange",
                unit="mm^2",
            ),
        ] = (section_depth - flange_thickness) * web_thickness

        area: Annotated[
            float,
            symbol(id="A_sec", glyph="A_{sec}", description="Gross cross-sectional area", unit="mm^2"),
        ] = web_area + flange_area + 2.0 * root_fillet_area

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
                id="h_t_t_w",
                glyph="h_{t}/t_{w}",
                description="Full-depth rolled stem width-to-thickness ratio (Table 5.2 sheet 2)",
                unit="",
            ),
        ] = section_depth / web_thickness

        web_clear_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_w_t_w",
                glyph="c_{w}/t_{w}",
                description="Clear flat stem outstand width-to-thickness ratio",
                unit="",
            ),
        ] = (section_depth - flange_thickness - root_radius) / web_thickness

        flange_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_f_t_f",
                glyph="c_{f}/t_{f}",
                description="Flat flange outstand width-to-thickness ratio",
                unit="",
            ),
        ] = ((section_breadth - web_thickness) / 2.0 - root_radius) / flange_thickness

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Shear area parallel to stem (Cl. 6.2.6(3)(c) rolled T-section)",
                unit="mm^2",
            ),
        ] = 0.9 * (area - section_breadth * flange_thickness)

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per unit length",
                unit="m^2/m",
            ),
        ] = (
            2.0 * section_breadth
            + 2.0 * section_depth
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

    with document_section(
        id="centroid-inertia",
        title="Centroid, second moments of area and elastic moduli",
    ):
        flange_centroid_distance: Annotated[
            float,
            symbol(
                id="z_fl",
                glyph="z_{fl}",
                description="Distance from outer flange face to flange centroid",
                unit="mm",
            ),
        ] = flange_thickness / 2.0

        root_fillet_centroid_distance: Annotated[
            float,
            symbol(
                id="z_r",
                glyph="z_{r}",
                description="Distance from outer flange face to root fillet centroid",
                unit="mm",
            ),
        ] = (flange_thickness + root_radius) - (
            2.0 * root_radius / (3.0 * (4.0 - math.pi))
        )

        web_centroid_distance: Annotated[
            float,
            symbol(
                id="z_w",
                glyph="z_{w}",
                description="Distance from outer flange face to web centroid",
                unit="mm",
            ),
        ] = flange_thickness + (section_depth - flange_thickness) / 2.0

        centroid_from_flange: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Distance from outer face of flange to centroid",
                unit="mm",
            ),
        ] = (
            flange_area * flange_centroid_distance
            + 2.0 * root_fillet_area * root_fillet_centroid_distance
            + web_area * web_centroid_distance
        ) / area

        centroid_from_toe: Annotated[
            float,
            symbol(
                id="C_y_toe",
                glyph="C_{y,toe}",
                description="Distance from stem toe to centroid",
                unit="mm",
            ),
        ] = section_depth - centroid_from_flange

        flange_web_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_1",
                glyph="I_{y,1}",
                description="Second moment of area of flange and web about axis y-y",
                unit="mm^4",
            ),
        ] = (
            flange_area * flange_thickness**2 / 12.0
            + flange_area * (flange_centroid_distance - centroid_from_flange) ** 2
            + web_area * (section_depth - flange_thickness) ** 2 / 12.0
            + web_area * (web_centroid_distance - centroid_from_flange) ** 2
        )

        root_fillet_local_second_moment: Annotated[
            float,
            symbol(
                id="I_r_0",
                glyph="I_{r,0}",
                description="Centroidal second moment of area of one root fillet spandrel",
                unit="mm^4",
            ),
        ] = (1.0 - 5.0 * math.pi / 16.0) * root_radius**4 - root_fillet_area * (
            root_fillet_centroid_distance - flange_thickness
        ) ** 2

        root_fillet_second_moment_y: Annotated[
            float,
            symbol(
                id="I_y_r",
                glyph="I_{y,r}",
                description="Second moment of area of one root fillet about axis y-y",
                unit="mm^4",
            ),
        ] = (
            root_fillet_local_second_moment
            + root_fillet_area
            * (root_fillet_centroid_distance - centroid_from_flange) ** 2
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about axis y-y",
                unit="mm^4",
            ),
        ] = flange_web_second_moment_y + 2.0 * root_fillet_second_moment_y

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about symmetry axis z-z",
                unit="mm^4",
            ),
        ] = (
            flange_thickness * section_breadth**3 / 12.0
            + (section_depth - flange_thickness) * web_thickness**3 / 12.0
            + 2.0
            * (
                root_fillet_local_second_moment
                + root_fillet_area
                * (
                    web_thickness / 2.0
                    + root_fillet_centroid_distance
                    - flange_thickness
                )
                ** 2
            )
        )

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about symmetry axis z-z",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y_flange: Annotated[
            float,
            symbol(
                id="W_el_y_fl",
                glyph="W_{el,y,fl}",
                description="Elastic section modulus to outer flange face about axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_y / centroid_from_flange

        elastic_modulus_y_toe: Annotated[
            float,
            symbol(
                id="W_el_y_toe",
                glyph="W_{el,y,toe}",
                description="Elastic section modulus to stem toe about axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_y / centroid_from_toe

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Governing minimum elastic section modulus about axis y-y",
                unit="mm^3",
            ),
        ] = min(elastic_modulus_y_flange, elastic_modulus_y_toe)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about symmetry axis z-z",
                unit="mm^3",
            ),
        ] = second_moment_z / (section_breadth / 2.0)

        fillet_zone_area: Annotated[
            float,
            symbol(
                id="A_fz",
                glyph="A_{fz}",
                description="Combined stem and fillet area across root-fillet zone [t_f, t_f + r_t]",
                unit="mm^2",
            ),
        ] = web_thickness * root_radius + 2.0 * root_fillet_area

        fillet_zone_target_area: Annotated[
            float,
            symbol(
                id="A_fz_req",
                glyph="A_{fz,req}",
                description="Area required inside root-fillet zone to reach half total area",
                unit="mm^2",
            ),
        ] = max(0.0, min(0.5 * area - flange_area, fillet_zone_area))

    fillet_pna = solve_fillet_pna(
        stem_width=web_thickness,
        fillet_radius=root_radius,
        target_area=fillet_zone_target_area,
    )

    with document_section(
        id="plastic-moduli",
        title="Plastic neutral axis and plastic section moduli",
    ):
        pna_depth_in_flange: Annotated[
            float,
            symbol(
                id="y_pna_fl",
                glyph="y_{pna,fl}",
                description="Trial distance from outer flange face to PNA (flange regime)",
                unit="mm",
            ),
        ] = area / (2.0 * section_breadth)

        pna_depth_in_fillet: Annotated[
            float,
            symbol(
                id="y_pna_r",
                glyph="y_{pna,r}",
                description="Trial distance from outer flange face to PNA (root-fillet regime)",
                unit="mm",
            ),
        ] = flange_thickness + fillet_pna["pna_offset"]

        pna_depth_in_web: Annotated[
            float,
            symbol(
                id="y_pna_w",
                glyph="y_{pna,w}",
                description="Trial distance from outer flange face to PNA (stem regime)",
                unit="mm",
            ),
        ] = section_depth - area / (2.0 * web_thickness)

        plastic_neutral_axis_y: Annotated[
            float,
            symbol(
                id="y_pna",
                glyph="y_{pna}",
                description="Distance from outer flange face to plastic neutral axis",
                unit="mm",
                comment="Exact three-region PNA across flange, root-fillet zone, and stem",
            ),
        ] = (
            pna_depth_in_flange
            if 0.5 * area <= flange_area
            else (
                pna_depth_in_fillet
                if 0.5 * area < flange_area + fillet_zone_area
                else pna_depth_in_web
            )
        )

        total_first_moment_about_flange: Annotated[
            float,
            symbol(
                id="Q_tot_y",
                glyph="Q_{tot,y}",
                description="First moment of total cross-section area about outer flange face",
                unit="mm^3",
            ),
        ] = area * centroid_from_flange

        top_first_moment_flange: Annotated[
            float,
            symbol(
                id="Q_top_fl",
                glyph="Q_{top,fl}",
                description="First moment of area above PNA about outer flange face (flange regime)",
                unit="mm^3",
            ),
        ] = 0.5 * section_breadth * pna_depth_in_flange**2

        top_first_moment_fillet: Annotated[
            float,
            symbol(
                id="Q_top_r",
                glyph="Q_{top,r}",
                description="First moment of area above PNA about outer flange face (root-fillet regime)",
                unit="mm^3",
            ),
        ] = (
            flange_area * flange_centroid_distance
            + flange_thickness * (0.5 * area - flange_area)
            + fillet_pna["first_moment_about_base"]
        )

        top_first_moment_web: Annotated[
            float,
            symbol(
                id="Q_top_w",
                glyph="Q_{top,w}",
                description="First moment of area above PNA about outer flange face (stem regime)",
                unit="mm^3",
            ),
        ] = (
            flange_area * flange_centroid_distance
            + 2.0 * root_fillet_area * root_fillet_centroid_distance
            + 0.5 * web_thickness * (pna_depth_in_web**2 - flange_thickness**2)
        )

        top_first_moment_about_flange: Annotated[
            float,
            symbol(
                id="Q_top",
                glyph="Q_{top}",
                description="Governing first moment of half-section above PNA about outer flange face",
                unit="mm^3",
            ),
        ] = (
            top_first_moment_flange
            if 0.5 * area <= flange_area
            else (
                top_first_moment_fillet
                if 0.5 * area < flange_area + fillet_zone_area
                else top_first_moment_web
            )
        )

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about axis y-y",
                unit="mm^3",
            ),
        ] = total_first_moment_about_flange - 2.0 * top_first_moment_about_flange

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about symmetry axis z-z",
                unit="mm^3",
            ),
        ] = 2.0 * (
            (flange_area / 2.0) * (section_breadth / 4.0)
            + (web_area / 2.0) * (web_thickness / 4.0)
            + root_fillet_area
            * (web_thickness / 2.0 + root_fillet_centroid_distance - flange_thickness)
        )

    with document_section(
        id="torsion",
        title="Shear centre, torsion and warping",
    ):
        shear_centre_to_toe_depth: Annotated[
            float,
            symbol(
                id="h_s",
                glyph="h_{s}",
                description="Distance from flange shear centre (mid-plane) to stem toe",
                unit="mm",
            ),
        ] = section_depth - flange_thickness / 2.0

        shear_centre_offset_z: Annotated[
            float,
            symbol(
                id="z_0",
                glyph="z_{0}",
                description="Distance from centroid to shear centre (flange mid-plane) along z-z",
                unit="mm",
            ),
        ] = centroid_from_flange - flange_thickness / 2.0

        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant",
                unit="mm^6",
            ),
        ] = (
            (1.0 / 144.0) * flange_thickness**3 * section_breadth**3
            + (1.0 / 36.0) * shear_centre_to_toe_depth**3 * web_thickness**3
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
            + 0.1355 * root_radius / flange_thickness
            - 0.0865 * web_thickness * root_radius / flange_thickness**2
            - 0.0725 * web_thickness**2 / flange_thickness**2
            - 0.042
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
            (1.0 / 3.0) * section_breadth * flange_thickness**3
            + (1.0 / 3.0) * (section_depth - flange_thickness) * web_thickness**3
            + torsion_junction_coefficient * torsion_inscribed_diameter**4
            - 0.21 * flange_thickness**4
            - 0.105 * web_thickness**4
        )

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "web_slenderness_ratio": web_slenderness_ratio,
        "web_clear_slenderness_ratio": web_clear_slenderness_ratio,
        "flange_slenderness_ratio": flange_slenderness_ratio,
        "centroid_from_flange": centroid_from_flange,
        "centroid_from_toe": centroid_from_toe,
        "shear_centre_offset_z": shear_centre_offset_z,
        "second_moment_y": second_moment_y,
        "second_moment_z": second_moment_z,
        "radius_of_gyration_y": radius_of_gyration_y,
        "radius_of_gyration_z": radius_of_gyration_z,
        "elastic_modulus_y_flange": elastic_modulus_y_flange,
        "elastic_modulus_y_toe": elastic_modulus_y_toe,
        "elastic_modulus_y": elastic_modulus_y,
        "elastic_modulus_z": elastic_modulus_z,
        "plastic_neutral_axis_y": plastic_neutral_axis_y,
        "plastic_modulus_y": plastic_modulus_y,
        "plastic_modulus_z": plastic_modulus_z,
        "torsional_constant": torsional_constant,
        "warping_constant": warping_constant,
        "shear_area_z": shear_area_z,
    }
