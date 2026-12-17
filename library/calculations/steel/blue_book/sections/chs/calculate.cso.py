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


@calculation(
    id="blue-book-chs",
    title="Blue Book: Circular hollow section properties",
    metadata={
        "ogFixture": "fixtures/og-cso/21-basic-section-properties-cold-and-hot-formed-circular-hollow-sections-wsw5d170d5f.json",
        "ogSourceId": "wsw5d170d5f",
        "standard": "BS EN 10210-2:2019 / BS EN 10219-2:2019 / BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="chs-properties", title="Circular hollow section properties", root=True)
def calculate(
    outside_diameter: Annotated[
        float, symbol(glyph="d_{out}", description="Outside diameter", unit="mm")
    ] = 33.7,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 3.0,
    young_modulus: Annotated[
        float,
        symbol(
            glyph="E_{t}",
            description="Young's modulus",
            unit="N/mm^2",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(
            glyph="ν_{t}",
            description="Poisson's ratio",
            unit="",
            comment="Reference only; unused in geometric formulas.",
        ),
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
) -> CalculationResults:
    assert outside_diameter > 0, "Outside diameter d_out must be positive."
    assert section_thickness > 0, "Section thickness t_t must be positive."
    assert (
        section_thickness < outside_diameter / 2
    ), "Section thickness must be less than half the outside diameter (t_t < d_out / 2)."
    assert young_modulus > 0, "Young's modulus E_t must be positive."
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 ≤ ν_t < 0.5."
    assert density > 0, "Density ρ_t must be positive."

    text(
        id="scope",
        content=(
            "Gross section properties for a circular hollow section (CHS) to "
            "BS EN 10210-2, BS EN 10219-2, BS EN 1993-1-1, and SCI P363 (Blue Book). "
            "Unlike rectangular and square hollow sections, a circular profile has "
            "no corner radii, so the geometric formulas apply identically to "
            "hot-finished (BS EN 10210-2) and cold-formed (BS EN 10219-2) CHS of "
            "equal outside diameter d_out and wall thickness t_t. Uses EN 1993-1-1 "
            "principal centroidal axes y-y and z-z; by circular symmetry I, K_t, "
            "S_t, and Z_t are equal about both axes. Symbol convention relative to "
            "EN 1993-1-1 / SCI P363: I denotes flexural second moment of area "
            "(I_y = I_z); K_t denotes radius of gyration (i); S_t denotes elastic "
            "section modulus (W_el); Z_t denotes plastic section modulus (W_pl) — "
            "note that S (elastic) and Z (plastic) are inverted relative to BS 5950, "
            "where S is plastic and Z is elastic; and I_T denotes the torsional "
            "constant (I_t in EN 1993-1-1). Material properties E_t, ν_t, and G_t "
            "are included for reference only; all section properties are purely "
            "geometric. Does not establish structural capacity or code compliance."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic circular hollow section showing outside diameter d_out, wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    with document_section(id="material", title="Material properties"):
        shear_modulus: Annotated[
            float,
            symbol(
                id="G_t",
                glyph="G_{t}",
                description="Shear modulus",
                unit="N/mm^2",
                comment="Reference only; unused in geometric formulas.",
            ),
        ] = young_modulus / (2 * (1 + poisson_ratio))

    with document_section(id="section-properties", title="Section properties"):
        cross_section_area: Annotated[
            float,
            symbol(id="A_t", glyph="A_{t}", description="Area of section", unit="mm^2"),
        ] = (math.pi / 4) * outside_diameter**2 - (math.pi / 4) * (
            outside_diameter - 2 * section_thickness
        ) ** 2

        mass_per_metre_length: Annotated[
            float,
            symbol(
                id="m_m",
                glyph="m_{m}",
                description="Mass per metre length",
                unit="kg/m",
            ),
        ] = cross_section_area * density / 10**6

        local_buckling_ratio: Annotated[
            float,
            symbol(
                id="d_div_t",
                glyph="d/t",
                description="Ratio for local buckling",
                unit="",
            ),
        ] = outside_diameter / section_thickness

        second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_t",
                glyph="I",
                description="Second moment of area about y-y and z-z axes",
                unit="mm^4",
            ),
        ] = (math.pi / 64) * (
            outside_diameter**4 - (outside_diameter - 2 * section_thickness) ** 4
        )

        radius_of_gyration: Annotated[
            float,
            symbol(
                id="K_t",
                glyph="K_{t}",
                description="Radius of gyration about y-y and z-z axes",
                unit="mm",
            ),
        ] = math.sqrt(second_moment_of_area / cross_section_area)

        elastic_modulus: Annotated[
            float,
            symbol(
                id="S_t",
                glyph="S_{t}",
                description="Elastic section modulus",
                unit="mm^3",
            ),
        ] = second_moment_of_area / (outside_diameter / 2)

        plastic_modulus: Annotated[
            float,
            symbol(
                id="Z_t",
                glyph="Z_{t}",
                description="Plastic section modulus",
                unit="mm^3",
            ),
        ] = (1 / 6) * (
            outside_diameter**3 - (outside_diameter - 2 * section_thickness) ** 3
        )

        torsional_constant: Annotated[
            float,
            symbol(
                id="I_torsion",
                glyph="I_{T}",
                description="Torsional constant",
                unit="mm^4",
            ),
        ] = 2 * second_moment_of_area

        torsional_modulus: Annotated[
            float,
            symbol(
                id="W_t",
                glyph="W_{t}",
                description="Torsional section modulus",
                unit="mm^3",
            ),
        ] = 2 * elastic_modulus

    return {
        "shear_modulus": shear_modulus,
        "cross_section_area": cross_section_area,
        "mass_per_metre_length": mass_per_metre_length,
        "local_buckling_ratio": local_buckling_ratio,
        "second_moment_of_area": second_moment_of_area,
        "second_moment_of_area_y": second_moment_of_area,
        "second_moment_of_area_z": second_moment_of_area,
        "radius_of_gyration": radius_of_gyration,
        "radius_of_gyration_y": radius_of_gyration,
        "radius_of_gyration_z": radius_of_gyration,
        "elastic_modulus": elastic_modulus,
        "elastic_modulus_y": elastic_modulus,
        "elastic_modulus_z": elastic_modulus,
        "plastic_modulus": plastic_modulus,
        "plastic_modulus_y": plastic_modulus,
        "plastic_modulus_z": plastic_modulus,
        "torsional_constant": torsional_constant,
        "torsional_modulus": torsional_modulus,
    }
