"""Gross section properties for hot-finished elliptical hollow sections (EHS)."""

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
    MajorOuterDiameter,
    MinorOuterDiameter,
    WallThickness,
)


@calculation(
    id="en1993-ehs",
    title="EN 1993: Elliptical hollow section properties",
    metadata={
        "standard": "EN 1993-1-1 / EN 10210-2",
        "keyOutputs": [
            "area",
            "mass_per_metre",
            "second_moment_y",
            "second_moment_z",
        ],
    },
)
@section(
    id="ehs-properties",
    title="Elliptical hollow section properties",
    root=True,
)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
) -> CalculationResults:
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Elliptical hollow section (EHS) with EN 1993-1-1 axes y-y (major) and "
            "z-z (minor)."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Outer perimeter P_t uses Ramanujan's first approximation and mean perimeter "
            "p_m uses the two-term Gauss-Kummer series.\n"
            "- Thin-walled torsional properties I_T and W_t lose accuracy as b_t approaches 2 t_t.\n"
            "- Excludes classification, effective properties, shear area, and member buckling."
        ),
    )

    with document_section(id="geometry", title="Geometry, area, and mass"):
        perimeter: Annotated[
            float,
            symbol(
                id="P_t",
                glyph="P_{t}",
                description="Outer perimeter",
                unit="mm",
                comment="Ramanujan first approximation",
            ),
        ] = math.pi * (
            3.0 * (minor_outer_diameter / 2.0 + major_outer_diameter / 2.0)
            - math.sqrt(
                (3.0 * minor_outer_diameter / 2.0 + major_outer_diameter / 2.0)
                * (minor_outer_diameter / 2.0 + 3.0 * major_outer_diameter / 2.0)
            )
        )

        surface_area_per_metre: Annotated[
            float,
            symbol(
                id="A_m",
                glyph="A_{m}",
                description="Surface area per metre length",
                unit="m^2/m",
            ),
        ] = perimeter / 1000.0

        area: Annotated[
            float,
            symbol(
                id="A_t",
                glyph="A_{t}",
                description="Gross cross-sectional area",
                unit="mm^2",
            ),
        ] = (math.pi / 4.0) * (
            minor_outer_diameter * major_outer_diameter
            - (minor_outer_diameter - 2.0 * wall_thickness)
            * (major_outer_diameter - 2.0 * wall_thickness)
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

        centroid_y: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Centroid offset along y from outer tangent",
                unit="mm",
            ),
        ] = minor_outer_diameter / 2.0

        centroid_z: Annotated[
            float,
            symbol(
                id="C_z",
                glyph="C_{z}",
                description="Centroid offset along z from outer tangent",
                unit="mm",
            ),
        ] = major_outer_diameter / 2.0

    with document_section(id="flexural", title="Second moments of area and moduli"):
        second_moment_y: Annotated[
            float,
            symbol(
                id="I_y",
                glyph="I_{y}",
                description="Second moment of area about major axis y-y",
                unit="mm^4",
            ),
        ] = (math.pi / 64.0) * (
            major_outer_diameter**3 * minor_outer_diameter
            - (major_outer_diameter - 2.0 * wall_thickness) ** 3
            * (minor_outer_diameter - 2.0 * wall_thickness)
        )

        second_moment_z: Annotated[
            float,
            symbol(
                id="I_z",
                glyph="I_{z}",
                description="Second moment of area about minor axis z-z",
                unit="mm^4",
            ),
        ] = (math.pi / 64.0) * (
            major_outer_diameter * minor_outer_diameter**3
            - (major_outer_diameter - 2.0 * wall_thickness)
            * (minor_outer_diameter - 2.0 * wall_thickness) ** 3
        )

        radius_of_gyration_y: Annotated[
            float,
            symbol(
                id="i_y",
                glyph="i_{y}",
                description="Radius of gyration about major axis y-y",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_y / area)

        radius_of_gyration_z: Annotated[
            float,
            symbol(
                id="i_z",
                glyph="i_{z}",
                description="Radius of gyration about minor axis z-z",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_z / area)

        elastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_el_y",
                glyph="W_{el,y}",
                description="Elastic section modulus about major axis y-y",
                unit="mm^3",
            ),
        ] = second_moment_y / centroid_z

        elastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_el_z",
                glyph="W_{el,z}",
                description="Elastic section modulus about minor axis z-z",
                unit="mm^3",
            ),
        ] = second_moment_z / centroid_y

        plastic_modulus_y: Annotated[
            float,
            symbol(
                id="W_pl_y",
                glyph="W_{pl,y}",
                description="Plastic section modulus about major axis y-y",
                unit="mm^3",
            ),
        ] = (4.0 / 3.0) * (
            (major_outer_diameter / 2.0) ** 2 * (minor_outer_diameter / 2.0)
            - (major_outer_diameter / 2.0 - wall_thickness) ** 2
            * (minor_outer_diameter / 2.0 - wall_thickness)
        )

        plastic_modulus_z: Annotated[
            float,
            symbol(
                id="W_pl_z",
                glyph="W_{pl,z}",
                description="Plastic section modulus about minor axis z-z",
                unit="mm^3",
            ),
        ] = (4.0 / 3.0) * (
            (major_outer_diameter / 2.0) * (minor_outer_diameter / 2.0) ** 2
            - (major_outer_diameter / 2.0 - wall_thickness)
            * (minor_outer_diameter / 2.0 - wall_thickness) ** 2
        )

    with document_section(id="torsion", title="Torsional properties"):
        enclosed_area: Annotated[
            float,
            symbol(
                id="A_p",
                glyph="A_{p}",
                description="Area enclosed by mean perimeter",
                unit="mm^2",
            ),
        ] = (
            (math.pi / 4.0)
            * (major_outer_diameter - wall_thickness)
            * (minor_outer_diameter - wall_thickness)
        )

        mean_perimeter: Annotated[
            float,
            symbol(
                id="p_m",
                glyph="p_{m}",
                description="Mean perimeter length",
                unit="mm",
            ),
        ] = (
            (math.pi / 2.0)
            * (major_outer_diameter + minor_outer_diameter - 2.0 * wall_thickness)
            * (
                1.0
                + 0.25
                * (
                    (major_outer_diameter - minor_outer_diameter)
                    / (
                        major_outer_diameter
                        + minor_outer_diameter
                        - 2.0 * wall_thickness
                    )
                )
                ** 2
            )
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_T",
                glyph="I_{T}",
                description="St Venant torsional constant",
                unit="mm^4",
                comment="EN 10210-2 Annex B thin-walled formula with finite-thickness term",
            ),
        ] = (
            4.0 * enclosed_area**2 * wall_thickness / mean_perimeter
            + wall_thickness**3 * mean_perimeter / 3.0
        )

        torsional_modulus: Annotated[
            float,
            symbol(
                id="W_t",
                glyph="W_{t}",
                description="Torsional section modulus",
                unit="mm^3",
                comment="EN 10210-2 Annex B (W_t ≡ C_t)",
            ),
        ] = torsional_constant / (
            wall_thickness + 2.0 * enclosed_area / mean_perimeter
        )

    return {
        "area": area,
        "mass_per_metre": mass_per_metre,
        "perimeter": perimeter,
        "surface_area_per_metre": surface_area_per_metre,
        "surface_area_per_tonne": surface_area_per_tonne,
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
    }
