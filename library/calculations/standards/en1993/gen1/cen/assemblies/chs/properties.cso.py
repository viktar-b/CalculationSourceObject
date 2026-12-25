"""Gross section properties for circular hollow sections (CHS)."""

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

from .inputs import OutsideDiameter, WallThickness


@calculation(
    id="en1993-chs",
    title="EN 1993: Circular hollow section properties",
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
@section(id="chs-properties", title="Circular hollow section properties", root=True)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
) -> CalculationResults:
    assert (
        wall_thickness < outside_diameter / 2.0
    ), "Wall thickness must be less than half the outside diameter (t_t < d_out / 2)"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Circular hollow section (CHS) with EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Applies identically to hot-finished (EN 10210-2) and cold-formed "
            "(EN 10219-2) tubes because a circle has no corner radii.\n"
            "- Axial symmetry gives identical flexural and shear properties about y-y and z-z.\n"
            "- Excludes classification, shell buckling, and member resistance."
        ),
    )

    with document_section(id="section-properties", title="Section properties"):
        area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = (math.pi / 4.0) * (
            outside_diameter**2 - (outside_diameter - 2.0 * wall_thickness) ** 2
        )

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

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per metre length",
                unit="m^2/m",
            ),
        ] = math.pi * outside_diameter / 1000.0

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

        diameter_to_thickness_ratio: Annotated[
            float,
            symbol(
                id="d_div_t",
                glyph="d_{out}/t_{t}",
                description="Diameter-to-thickness ratio for local buckling",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = outside_diameter / wall_thickness

        second_moment: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about y-y and z-z axes",
                unit="mm^4",
            ),
        ] = (math.pi / 64.0) * (
            outside_diameter**4 - (outside_diameter - 2.0 * wall_thickness) ** 4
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
        ] = second_moment / (outside_diameter / 2.0)

        plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about y-y and z-z axes",
                unit="mm^3",
            ),
        ] = (1.0 / 6.0) * (
            outside_diameter**3 - (outside_diameter - 2.0 * wall_thickness) ** 3
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant",
                unit="mm^4",
            ),
        ] = 2.0 * second_moment

        torsional_modulus: Annotated[
            float,
            symbol(
                id="W_t",
                glyph="W_{t}",
                description="Torsional section modulus",
                unit="mm^3",
            ),
        ] = 2.0 * elastic_modulus

        shear_area: Annotated[
            float,
            symbol(
                id="A_vz",
                glyph="A_{v,z}",
                description="Shear area parallel to z-z and y-y axes",
                unit="mm^2",
                comment="EN 1993-1-1 Cl. 6.2.6(3)(g)",
            ),
        ] = 2.0 * area / math.pi

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
        "diameter_to_thickness_ratio": diameter_to_thickness_ratio,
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
