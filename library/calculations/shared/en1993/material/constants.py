"""Fixed BS EN 1993-1-1 Cl. 3.2.6 and BS EN 1991-1-1 Table A.4 structural steel constants."""

from typing import Annotated, Final

from cso_python import symbol

STEEL_YOUNG_MODULUS: Final[
    Annotated[
        float,
        symbol(
            glyph="E_{st}",
            description="Modulus of elasticity of structural steel",
            unit="N/mm^2",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ]
] = 210000.0

STEEL_POISSON_RATIO: Final[
    Annotated[
        float,
        symbol(
            glyph="ν_{st}",
            description="Poisson's ratio in the elastic stage",
            unit="",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ]
] = 0.3

STEEL_DENSITY: Final[
    Annotated[
        float,
        symbol(
            glyph="ρ_{st}",
            description="Mass density of structural steel",
            unit="kg/m^3",
            comment="BS EN 1991-1-1 Table A.4",
        ),
    ]
] = 7850.0

STEEL_THERMAL_EXPANSION: Final[
    Annotated[
        float,
        symbol(
            glyph="α_{th}",
            description="Coefficient of linear thermal expansion (T <= 100 °C)",
            unit="1/K",
            comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
        ),
    ]
] = 12.0e-6
