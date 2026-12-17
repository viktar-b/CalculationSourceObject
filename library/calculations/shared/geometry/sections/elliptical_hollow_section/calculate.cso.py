"""Section properties for a hot-finished elliptical hollow section."""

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
    id="elliptical-hollow-section-properties",
    title="Elliptical hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/24-basic-section-properties-cold-and-hot-formed-elliptical-hollow-sections-wsw30681bd7.json",
        "ogSourceId": "wsw30681bd7",
        "standard": "BS EN 1993-1-1 / BS EN 10210-2 / SCI P363",
    },
)
@section(
    id="elliptical-hollow-section",
    title="Hot-finished elliptical hollow section",
    root=True,
)
def calculate(
    major_outer_diameter: Annotated[
        float,
        symbol(
            glyph="h_{t}",
            description="Outer diameter in the major axis",
            unit="mm",
        ),
    ] = 300.0,
    minor_outer_diameter: Annotated[
        float,
        symbol(
            glyph="b_{t}",
            description="Outer diameter in the minor axis",
            unit="mm",
        ),
    ] = 150.0,
    wall_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 8.0,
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
    assert major_outer_diameter > 0, "Major outer diameter must be positive"
    assert minor_outer_diameter > 0, "Minor outer diameter must be positive"
    assert wall_thickness > 0, "Section thickness must be positive"
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the section thickness"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert (
        0.0 <= poisson_ratio < 0.5
    ), "Poisson's ratio must be at least 0 and less than 0.5"
    assert density > 0, "Density must be positive"
    text(
        id="scope",
        content=(
            "Gross section properties for a hot-finished elliptical hollow section "
            "per BS EN 10210-2 and SCI P363, modelled as concentric outer and inner "
            "ellipses with dimensions h_t by b_t and (h_t - 2 t_t) by (b_t - 2 t_t). "
            "Uses EN 1993-1-1 principal centroidal axes: y-y is the horizontal major "
            "bending axis (spanning b_t) and z-z is the vertical minor bending axis "
            "(spanning h_t). Symbol convention relative to EC3 / SCI P363: S_yy, S_zz "
            "= elastic moduli W_el,y, W_el,z; Z_yy, Z_zz = plastic moduli W_pl,y, "
            "W_pl,z (note: opposite of legacy BS 5950 Z/S); K_yy, K_zz = radii of "
            "gyration i_y, i_z; W_t ≡ C_t (BS EN 10210-2 torsional modulus); E_t, "
            "ν_t, G_t, ρ_t = reference elastic modulus E (not tangent modulus), "
            "Poisson's ratio ν, shear modulus G (computed directly, vs EC3 Cl. 3.2.6 "
            "nominal 81000 N/mm²) and density ρ. Outer perimeter P_t uses Ramanujan's "
            "first approximation; mean perimeter p uses the two-term Gauss-Kummer "
            "series; torsional constant I_T and modulus W_t use the BS EN 10210-2 "
            "closed thin-walled approximation with finite-thickness term (accuracy "
            "reduces for very thick walls as b_t approaches 2 t_t). Geometric "
            "properties only; does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Elliptical hollow section showing h_t, b_t, t_t, mean perimeter p, and EN 1993-1-1 axes y-y and z-z.",
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p, centroid C, and EN 1993-1-1 principal axes y and z.",
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(
                id="G_t",
                glyph="G_{t}",
                description="Shear modulus",
                unit="N/mm^2",
                comment="Reference property; EC3 Cl. 3.2.6 nominal is 81000 N/mm²",
            ),
        ] = young_modulus / (2.0 * (1.0 + poisson_ratio))

    with document_section(id="properties", title="Section properties"):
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
        area: Annotated[
            float,
            symbol(
                id="A_t", glyph="A_{t}", description="Total section area", unit="mm^2"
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
                description="Mass per metre length",
                unit="kg/m",
                comment="Factor 10^6 converts mm² to m²",
            ),
        ] = (
            area * density / 10**6
        )
        centroid_y: Annotated[
            float,
            symbol(
                id="C_y",
                glyph="C_{y}",
                description="Centroid offset along y from outer tangent",
                unit="mm",
            ),
        ] = (
            minor_outer_diameter / 2.0
        )
        centroid_z: Annotated[
            float,
            symbol(
                id="C_z",
                glyph="C_{z}",
                description="Centroid offset along z from outer tangent",
                unit="mm",
            ),
        ] = (
            major_outer_diameter / 2.0
        )
        second_moment_yy: Annotated[
            float,
            symbol(
                id="I_yy",
                glyph="I_{yy}",
                description="Second moment of area about y-axis",
                unit="mm^4",
            ),
        ] = (math.pi / 64.0) * (
            major_outer_diameter**3 * minor_outer_diameter
            - (major_outer_diameter - 2.0 * wall_thickness) ** 3
            * (minor_outer_diameter - 2.0 * wall_thickness)
        )
        second_moment_zz: Annotated[
            float,
            symbol(
                id="I_zz",
                glyph="I_{zz}",
                description="Second moment of area about z-axis",
                unit="mm^4",
            ),
        ] = (math.pi / 64.0) * (
            major_outer_diameter * minor_outer_diameter**3
            - (major_outer_diameter - 2.0 * wall_thickness)
            * (minor_outer_diameter - 2.0 * wall_thickness) ** 3
        )
        radius_gyration_yy: Annotated[
            float,
            symbol(
                id="K_yy",
                glyph="K_{yy}",
                description="Radius of gyration about y-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_yy / area)
        radius_gyration_zz: Annotated[
            float,
            symbol(
                id="K_zz",
                glyph="K_{zz}",
                description="Radius of gyration about z-axis",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_zz / area)
        elastic_modulus_yy: Annotated[
            float,
            symbol(
                id="S_yy",
                glyph="S_{yy}",
                description="Elastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = (
            second_moment_yy / centroid_z
        )
        elastic_modulus_zz: Annotated[
            float,
            symbol(
                id="S_zz",
                glyph="S_{zz}",
                description="Elastic section modulus about z-axis",
                unit="mm^3",
            ),
        ] = (
            second_moment_zz / centroid_y
        )
        plastic_modulus_yy: Annotated[
            float,
            symbol(
                id="Z_yy",
                glyph="Z_{yy}",
                description="Plastic section modulus about y-axis",
                unit="mm^3",
            ),
        ] = (4.0 / 3.0) * (
            (major_outer_diameter / 2.0) ** 2 * (minor_outer_diameter / 2.0)
            - (major_outer_diameter / 2.0 - wall_thickness) ** 2
            * (minor_outer_diameter / 2.0 - wall_thickness)
        )
        plastic_modulus_zz: Annotated[
            float,
            symbol(
                id="Z_zz",
                glyph="Z_{zz}",
                description="Plastic section modulus about z-axis",
                unit="mm^3",
            ),
        ] = (4.0 / 3.0) * (
            (major_outer_diameter / 2.0) * (minor_outer_diameter / 2.0) ** 2
            - (major_outer_diameter / 2.0 - wall_thickness)
            * (minor_outer_diameter / 2.0 - wall_thickness) ** 2
        )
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
                id="p",
                glyph="p",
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
                description="Torsional constant",
                unit="mm^4",
                comment="Thin-walled approximation with finite-thickness term",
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
                comment="Thin-walled approximation (W_t ≡ C_t in BS EN 10210-2)",
            ),
        ] = torsional_constant / (
            wall_thickness + 2.0 * enclosed_area / mean_perimeter
        )

    return {
        "shear_modulus": shear_modulus,
        "perimeter": perimeter,
        "area": area,
        "mass_per_metre": mass_per_metre,
        "centroid_y": centroid_y,
        "centroid_z": centroid_z,
        "second_moment_yy": second_moment_yy,
        "second_moment_zz": second_moment_zz,
        "radius_gyration_yy": radius_gyration_yy,
        "radius_gyration_zz": radius_gyration_zz,
        "elastic_modulus_yy": elastic_modulus_yy,
        "elastic_modulus_zz": elastic_modulus_zz,
        "plastic_modulus_yy": plastic_modulus_yy,
        "plastic_modulus_zz": plastic_modulus_zz,
        "enclosed_area": enclosed_area,
        "mean_perimeter": mean_perimeter,
        "torsional_constant": torsional_constant,
        "torsional_modulus": torsional_modulus,
    }
