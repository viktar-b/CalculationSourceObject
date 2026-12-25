"""Gross section properties for hot-finished (EN 10210-2) and cold-formed (EN 10219-2) rectangular hollow sections (RHS)."""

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

from standards.en1993.gen1.cen.clauses.material.grades import ManufacturingProcess

from standards.en1993.gen1.cen.clauses.material.constants import STEEL_DENSITY

from .inputs import SectionDepth, SectionWidth, WallThickness


@calculation(
    id="en1993-rhs",
    title="EN 1993: Rectangular hollow section properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10210-2 / EN 10219-2",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "second_moment_z",
        ],
    },
)
@section(
    id="rhs-properties",
    title="Rectangular hollow section properties",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
) -> CalculationResults:
    assert (
        manufacturing_process != 2 or wall_thickness <= 40.0
    ), "Cold-formed hollow sections (EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
    assert (
        manufacturing_process == 1 and section_depth > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_depth > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_depth > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_depth > 6.0 * wall_thickness)
        )
    ), "Section depth h_t must leave positive flat webs clear of inner and outer corner radii"
    assert (
        manufacturing_process == 1 and section_width > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_width > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_width > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_width > 6.0 * wall_thickness)
        )
    ), "Section width b_t must leave positive flat flanges clear of inner and outer corner radii"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Rectangular hollow section (RHS) with depth h_t, width b_t, thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y (major) and z-z (minor).",
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Uses EN 10210-2 Annex B corner radii (r_out = 1.5 t_t, r_in = 1.0 t_t) for "
            "hot-finished RHS and EN 10219-2 Annex B stepped concentric radii for cold-formed RHS.\n"
            "- EN 1993-1-1 axis y-y is the major axis when h_t >= b_t.\n"
            "- Flat width-to-thickness ratios use EN 1993-1-1 Table 5.2 c_w = h_t - 3 t_t "
            "and c_f = b_t - 3 t_t (conservative for all cold-formed tubes).\n"
            "- Excludes classification, effective properties, and member buckling."
        ),
    )

    with document_section(id="geometry", title="Corner radii, area, and slenderness"):
        inner_corner_radius: Annotated[
            float,
            symbol(
                id="r_in",
                glyph='r_{"in"}',
                description="Inner corner radius",
                unit="mm",
                comment="EN 10210-2: 1.0 t; EN 10219-2: 1.0 t / 1.5 t / 2.0 t",
            ),
        ] = (
            wall_thickness
            if manufacturing_process == 1
            else wall_thickness
            if wall_thickness <= 6.0
            else 1.5 * wall_thickness
            if wall_thickness <= 10.0
            else 2.0 * wall_thickness
        )

        outer_corner_radius: Annotated[
            float,
            symbol(
                id="r_out",
                glyph="r_{out}",
                description="Outer corner radius",
                unit="mm",
                comment="EN 10210-2: 1.5 t; EN 10219-2: 2.0 t / 2.5 t / 3.0 t",
            ),
        ] = (
            1.5 * wall_thickness
            if manufacturing_process == 1
            else 2.0 * wall_thickness
            if wall_thickness <= 6.0
            else 2.5 * wall_thickness
            if wall_thickness <= 10.0
            else 3.0 * wall_thickness
        )

        mean_corner_radius: Annotated[
            float,
            symbol(
                id="R_c",
                glyph="R_{c}",
                description="Mean corner radius",
                unit="mm",
            ),
        ] = (inner_corner_radius + outer_corner_radius) / 2.0

        area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = (
            section_width * section_depth
            - (section_width - 2.0 * wall_thickness)
            * (section_depth - 2.0 * wall_thickness)
        ) - (4.0 - math.pi) * (outer_corner_radius**2 - inner_corner_radius**2)

        mass_per_metre: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per unit length",
                unit="kg/m",
                comment="Factor 10^6 converts mm² to m²",
            ),
        ] = area * STEEL_DENSITY / 10**6

        web_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_w_div_t",
                glyph="c_{w}/t_{t}",
                description="Web flat width-to-thickness ratio",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (c_w = h_t - 3 t_t)",
            ),
        ] = (section_depth - 3.0 * wall_thickness) / wall_thickness

        flange_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_f_div_t",
                glyph="c_{f}/t_{t}",
                description="Flange flat width-to-thickness ratio",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (c_f = b_t - 3 t_t)",
            ),
        ] = (section_width - 3.0 * wall_thickness) / wall_thickness

    with document_section(id="inertia", title="Second moments of area"):
        outer_corner_offset_y: Annotated[
            float,
            symbol(
                id="d_co_y",
                glyph="d_{c,o,y}",
                description="Outer corner arc-centre offset from y-y axis",
                unit="mm",
            ),
        ] = section_depth / 2.0 - outer_corner_radius

        inner_corner_offset_y: Annotated[
            float,
            symbol(
                id="d_ci_y",
                glyph="d_{c,i,y}",
                description="Inner corner arc-centre offset from y-y axis",
                unit="mm",
            ),
        ] = (section_depth - 2.0 * wall_thickness) / 2.0 - inner_corner_radius

        outer_spandrel_inertia_y: Annotated[
            float,
            symbol(
                id="I_sp_oy",
                glyph="I_{sp,o,y}",
                description="Second moment of area about y-y removed by four outer corner spandrels",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset_y**2
            + (1.0 / 3.0) * outer_corner_radius**3 * outer_corner_offset_y
            + (1.0 / 3.0 - math.pi / 16.0) * outer_corner_radius**4
        )

        inner_spandrel_inertia_y: Annotated[
            float,
            symbol(
                id="I_sp_iy",
                glyph="I_{sp,i,y}",
                description="Second moment of area about y-y restored by four inner corner fillets",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset_y**2
            + (1.0 / 3.0) * inner_corner_radius**3 * inner_corner_offset_y
            + (1.0 / 3.0 - math.pi / 16.0) * inner_corner_radius**4
        )

        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-y axis",
                unit="mm^4",
            ),
        ] = (
            (
                section_width * section_depth**3
                - (section_width - 2.0 * wall_thickness)
                * (section_depth - 2.0 * wall_thickness) ** 3
            )
            / 12.0
            - outer_spandrel_inertia_y
            + inner_spandrel_inertia_y
        )

        outer_corner_offset_z: Annotated[
            float,
            symbol(
                id="d_co_z",
                glyph="d_{c,o,z}",
                description="Outer corner arc-centre offset from z-z axis",
                unit="mm",
            ),
        ] = section_width / 2.0 - outer_corner_radius

        inner_corner_offset_z: Annotated[
            float,
            symbol(
                id="d_ci_z",
                glyph="d_{c,i,z}",
                description="Inner corner arc-centre offset from z-z axis",
                unit="mm",
            ),
        ] = (section_width - 2.0 * wall_thickness) / 2.0 - inner_corner_radius

        outer_spandrel_inertia_z: Annotated[
            float,
            symbol(
                id="I_sp_oz",
                glyph="I_{sp,o,z}",
                description="Second moment of area about z-z removed by four outer corner spandrels",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset_z**2
            + (1.0 / 3.0) * outer_corner_radius**3 * outer_corner_offset_z
            + (1.0 / 3.0 - math.pi / 16.0) * outer_corner_radius**4
        )

        inner_spandrel_inertia_z: Annotated[
            float,
            symbol(
                id="I_sp_iz",
                glyph="I_{sp,i,z}",
                description="Second moment of area about z-z restored by four inner corner fillets",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset_z**2
            + (1.0 / 3.0) * inner_corner_radius**3 * inner_corner_offset_z
            + (1.0 / 3.0 - math.pi / 16.0) * inner_corner_radius**4
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about z-z axis",
                unit="mm^4",
            ),
        ] = (
            (
                section_depth * section_width**3
                - (section_depth - 2.0 * wall_thickness)
                * (section_width - 2.0 * wall_thickness) ** 3
            )
            / 12.0
            - outer_spandrel_inertia_z
            + inner_spandrel_inertia_z
        )

    with document_section(id="moduli", title="Radii of gyration and section moduli"):
        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about y-y axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about z-z axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about y-y axis",
                unit="mm^3",
            ),
        ] = second_moment_y / (section_depth / 2.0)

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about z-z axis",
                unit="mm^3",
            ),
        ] = second_moment_z / (section_width / 2.0)

        outer_spandrel_plastic_y: Annotated[
            float,
            symbol(
                id="W_sp_oy",
                glyph="W_{sp,o,y}",
                description="Plastic modulus about y-y removed by four outer corner spandrels",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset_y
            + outer_corner_radius**3 / 6.0
        )

        inner_spandrel_plastic_y: Annotated[
            float,
            symbol(
                id="W_sp_iy",
                glyph="W_{sp,i,y}",
                description="Plastic modulus about y-y restored by four inner corner fillets",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset_y
            + inner_corner_radius**3 / 6.0
        )

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about y-y axis",
                unit="mm^3",
            ),
        ] = (
            (
                section_width * section_depth**2
                - (section_width - 2.0 * wall_thickness)
                * (section_depth - 2.0 * wall_thickness) ** 2
            )
            / 4.0
            - outer_spandrel_plastic_y
            + inner_spandrel_plastic_y
        )

        outer_spandrel_plastic_z: Annotated[
            float,
            symbol(
                id="W_sp_oz",
                glyph="W_{sp,o,z}",
                description="Plastic modulus about z-z removed by four outer corner spandrels",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset_z
            + outer_corner_radius**3 / 6.0
        )

        inner_spandrel_plastic_z: Annotated[
            float,
            symbol(
                id="W_sp_iz",
                glyph="W_{sp,i,z}",
                description="Plastic modulus about z-z restored by four inner corner fillets",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset_z
            + inner_corner_radius**3 / 6.0
        )

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about z-z axis",
                unit="mm^3",
            ),
        ] = (
            (
                section_depth * section_width**2
                - (section_depth - 2.0 * wall_thickness)
                * (section_width - 2.0 * wall_thickness) ** 2
            )
            / 4.0
            - outer_spandrel_plastic_z
            + inner_spandrel_plastic_z
        )

    with document_section(id="torsion-shear", title="Torsion, shear areas, and surface"):
        mean_perimeter: Annotated[
            float,
            symbol(
                id="p_m",
                glyph="p_{m}",
                description="Mean perimeter length",
                unit="mm",
            ),
        ] = 2.0 * (
            (section_width - wall_thickness) + (section_depth - wall_thickness)
        ) - 2.0 * mean_corner_radius * (4.0 - math.pi)

        enclosed_mean_area: Annotated[
            float,
            symbol(
                id="A_p",
                glyph="A_{p}",
                description="Area enclosed by mean perimeter",
                unit="mm^2",
            ),
        ] = (section_width - wall_thickness) * (
            section_depth - wall_thickness
        ) - mean_corner_radius**2 * (4.0 - math.pi)

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant",
                unit="mm^4",
            ),
        ] = (
            4.0 * enclosed_mean_area**2 * wall_thickness / mean_perimeter
            + wall_thickness**3 * mean_perimeter / 3.0
        )

        torsional_modulus: Annotated[
            float,
            symbol(
                id="W_t",
                glyph="W_{t}",
                description="Torsional section modulus",
                unit="mm^3",
            ),
        ] = torsional_constant / (
            wall_thickness + 2.0 * enclosed_mean_area / mean_perimeter
        )

        shear_area_z: Annotated[
            float,
            symbol(
                id="A_vz",
                glyph="A_{v,z}",
                description="Shear area parallel to depth (webs)",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3)(f)",
            ),
        ] = area * section_depth / (section_width + section_depth)

        shear_area_y: Annotated[
            float,
            symbol(
                id="A_vy",
                glyph="A_{v,y}",
                description="Shear area parallel to width (flanges)",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3)(f)",
            ),
        ] = area * section_width / (section_width + section_depth)

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per metre length",
                unit="m^2/m",
            ),
        ] = (
            2.0 * (section_width - 2.0 * outer_corner_radius)
            + 2.0 * (section_depth - 2.0 * outer_corner_radius)
            + 2.0 * math.pi * outer_corner_radius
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

    return {
        "inner_corner_radius": inner_corner_radius,
        "outer_corner_radius": outer_corner_radius,
        "area": area,
        "mass_per_metre": mass_per_metre,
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
        "torsional_modulus": torsional_modulus,
        "shear_area_y": shear_area_y,
        "shear_area_z": shear_area_z,
    }
