"""EN 1993-1-1 Cl. 3.2.6 structural steel elastic and physical constants."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol


@calculation(
    id="en1993-elastic-constants",
    title="EN 1993-1-1 structural steel elastic constants",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 3.2.6 / BS EN 1991-1-1 Table A.4",
    },
)
@section(
    id="elastic-constants",
    title="Structural steel elastic and physical constants",
    root=True,
)
def calculate() -> CalculationResults:
    young_modulus: Annotated[
        float,
        symbol(
            id="E_st",
            glyph="E_{st}",
            description="Modulus of elasticity of structural steel",
            unit="N/mm^2",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ] = 210000.0

    poisson_ratio: Annotated[
        float,
        symbol(
            id="nu_st",
            glyph="ν_{st}",
            description="Poisson's ratio in the elastic stage",
            unit="",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ] = 0.3

    shear_modulus: Annotated[
        float,
        symbol(
            id="G_st",
            glyph="G_{st}",
            description="Elastic shear modulus",
            unit="N/mm^2",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ] = young_modulus / (2.0 * (1.0 + poisson_ratio))

    density: Annotated[
        float,
        symbol(
            id="rho_st",
            glyph="ρ_{st}",
            description="Mass density of structural steel",
            unit="kg/m^3",
            comment="BS EN 1991-1-1 Table A.4",
        ),
    ] = 7850.0

    thermal_expansion_coefficient: Annotated[
        float,
        symbol(
            id="alpha_th",
            glyph="α_{th}",
            description="Coefficient of linear thermal expansion (T <= 100 °C)",
            unit="1/K",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ] = 12.0e-6

    return {
        "young_modulus": young_modulus,
        "poisson_ratio": poisson_ratio,
        "shear_modulus": shear_modulus,
        "density": density,
        "thermal_expansion_coefficient": thermal_expansion_coefficient,
    }
