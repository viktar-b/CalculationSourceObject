"""EN 1993-1-1 Cl. 3.2.6 structural steel elastic and physical constants."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol

from .constants import (
    STEEL_DENSITY,
    STEEL_POISSON_RATIO,
    STEEL_THERMAL_EXPANSION,
    STEEL_YOUNG_MODULUS,
)


@calculation(
    id="en1993-elastic-constants",
    title="EN 1993-1-1 structural steel elastic and physical constants",
    metadata={
        "standard": "EN 1993-1-1 Cl. 3.2.6 / EN 1991-1-1 Table A.4",
        "keyOutputs": ["shear_modulus"],
    },
)
@section(
    id="elastic-constants",
    title="Structural steel elastic and physical constants",
    root=True,
)
def calculate() -> CalculationResults:
    shear_modulus: Annotated[
        float,
        symbol(
            id="G_st",
            glyph="G_{st}",
            description="Elastic shear modulus",
            unit="N/mm^2",
            comment="EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ] = STEEL_YOUNG_MODULUS / (2.0 * (1.0 + STEEL_POISSON_RATIO))

    return {
        "young_modulus": STEEL_YOUNG_MODULUS,
        "poisson_ratio": STEEL_POISSON_RATIO,
        "shear_modulus": shear_modulus,
        "density": STEEL_DENSITY,
        "thermal_expansion_coefficient": STEEL_THERMAL_EXPANSION,
    }
