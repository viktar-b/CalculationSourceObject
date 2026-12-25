"""Gross section properties for hot-finished (EN 10210-2) and cold-formed (EN 10219-2) square hollow sections (SHS)."""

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

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs",
    title="EN 1993: Square hollow section properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10210-2 / EN 10219-2",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "plastic_modulus_y",
        ],
    },
)
@section(
    id="shs-properties",
    title="Square hollow section properties",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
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
    ), "Section side h_t must leave positive flat walls clear of inner and outer corner radii"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Square hollow section (SHS) with side h_t, thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Uses EN 10210-2 Annex B corner radii (r_out = 1.5 t_t, r_in = 1.0 t_t) for "
            "hot-finished SHS and EN 10219-2 Annex B stepped concentric radii for cold-formed SHS.\n"
            "- Flat width-to-thickness ratio uses EN 1993-1-1 Table 5.2 c = h_t - 3 t_t "
            "(conservative relative to h_t - 2 r_out for cold-formed tubes).\n"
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
            section_depth**2 - (section_depth - 2.0 * wall_thickness) ** 2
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

        wall_slenderness_ratio: Annotated[
            float,
            symbol(
                id="c_div_t",
                glyph="c_{w}/t_{t}",
                description="Flat wall width-to-thickness ratio for local buckling",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (c = h_t - 3 t_t)",
            ),
        ] = (section_depth - 3.0 * wall_thickness) / wall_thickness

    with document_section(id="flexural", title="Second moment of area and moduli"):
        outer_corner_offset: Annotated[
            float,
            symbol(
                id="d_co",
                glyph="d_{c,o}",
                description="Outer corner arc-centre offset from centroidal axes",
                unit="mm",
            ),
        ] = section_depth / 2.0 - outer_corner_radius

        inner_corner_offset: Annotated[
            float,
            symbol(
                id="d_ci",
                glyph="d_{c,i}",
                description="Inner corner arc-centre offset from centroidal axes",
                unit="mm",
            ),
        ] = (section_depth - 2.0 * wall_thickness) / 2.0 - inner_corner_radius

        outer_spandrel_inertia: Annotated[
            float,
            symbol(
                id="I_sp_o",
                glyph="I_{sp,o}",
                description="Second moment of area removed by four outer corner spandrels",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset**2
            + (1.0 / 3.0) * outer_corner_radius**3 * outer_corner_offset
            + (1.0 / 3.0 - math.pi / 16.0) * outer_corner_radius**4
        )

        inner_spandrel_inertia: Annotated[
            float,
            symbol(
                id="I_sp_i",
                glyph="I_{sp,i}",
                description="Second moment of area restored by four inner corner fillets",
                unit="mm^4",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset**2
            + (1.0 / 3.0) * inner_corner_radius**3 * inner_corner_offset
            + (1.0 / 3.0 - math.pi / 16.0) * inner_corner_radius**4
        )

        second_moment: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-y and z-z axes",
                unit="mm^4",
            ),
        ] = (
            (section_depth**4 - (section_depth - 2.0 * wall_thickness) ** 4) / 12.0
            - outer_spandrel_inertia
            + inner_spandrel_inertia
        )

        radius_of_gyration: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about y-y and z-z axes",
                unit="mm",
            ),
        ] = math.sqrt(second_moment / area)

        elastic_modulus: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about y-y and z-z axes",
                unit="mm^3",
            ),
        ] = second_moment / (section_depth / 2.0)

        outer_spandrel_plastic: Annotated[
            float,
            symbol(
                id="W_sp_o",
                glyph="W_{sp,o}",
                description="Plastic modulus removed by four outer corner spandrels",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * outer_corner_radius**2 * outer_corner_offset
            + outer_corner_radius**3 / 6.0
        )

        inner_spandrel_plastic: Annotated[
            float,
            symbol(
                id="W_sp_i",
                glyph="W_{sp,i}",
                description="Plastic modulus restored by four inner corner fillets",
                unit="mm^3",
            ),
        ] = 4.0 * (
            (1.0 - math.pi / 4.0) * inner_corner_radius**2 * inner_corner_offset
            + inner_corner_radius**3 / 6.0
        )

        plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about y-y and z-z axes",
                unit="mm^3",
            ),
        ] = (
            (section_depth**3 - (section_depth - 2.0 * wall_thickness) ** 3) / 4.0
            - outer_spandrel_plastic
            + inner_spandrel_plastic
        )

    with document_section(id="torsion-shear", title="Torsion, shear area, and surface"):
        mean_perimeter: Annotated[
            float,
            symbol(
                id="p_m",
                glyph="p_{m}",
                description="Mean perimeter length",
                unit="mm",
            ),
        ] = 4.0 * (section_depth - wall_thickness) - 2.0 * mean_corner_radius * (
            4.0 - math.pi
        )

        enclosed_mean_area: Annotated[
            float,
            symbol(
                id="A_p",
                glyph="A_{p}",
                description="Area enclosed by mean perimeter",
                unit="mm^2",
            ),
        ] = (section_depth - wall_thickness) ** 2 - mean_corner_radius**2 * (
            4.0 - math.pi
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

        shear_area: Annotated[
            float,
            symbol(
                id="A_vz",
                glyph="A_{v,z}",
                description="Shear area parallel to z-z and y-y axes",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3)(f) (A h / (b + h) = A / 2)",
            ),
        ] = area / 2.0

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per metre length",
                unit="m^2/m",
            ),
        ] = (
            4.0 * (section_depth - 2.0 * outer_corner_radius)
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
        "web_slenderness_ratio": wall_slenderness_ratio,
        "flange_slenderness_ratio": wall_slenderness_ratio,
        "second_moment_y": second_moment,
        "second_moment_z": second_moment,
        "radius_of_gyration_y": radius_of_gyration,
        "radius_of_gyration_z": radius_of_gyration,
        "elastic_modulus_y": elastic_modulus,
        "elastic_modulus_z": elastic_modulus,
        "plastic_modulus_y": plastic_modulus,
        "plastic_modulus_z": plastic_modulus,
        "torsional_constant": torsional_constant,
        "torsional_modulus": torsional_modulus,
        "shear_area_y": shear_area,
        "shear_area_z": shear_area,
    }
