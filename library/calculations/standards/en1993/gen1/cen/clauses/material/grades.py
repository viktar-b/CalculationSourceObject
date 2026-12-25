"""Shared EN 10025, EN 10210-1, and EN 10219-1 steel grade and product-standard choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

SteelGrade: TypeAlias = Annotated[
    Literal[235, 275, 355, 420, 460],
    symbol(
        glyph="g_{st}",
        description="Steel grade",
        unit="",
        labels={
            235: "S235",
            275: "S275",
            355: "S355",
            420: "S420",
            460: "S460",
        },
    ),
]

En10025Part: TypeAlias = Annotated[
    Literal[2, 3, 4],
    symbol(
        glyph="p_{std}",
        description="EN 10025 product standard part",
        unit="",
        labels={
            2: "EN 10025-2 (non-alloy)",
            3: "EN 10025-3 (normalized, N/NL)",
            4: "EN 10025-4 (TMCP, M/ML)",
        },
    ),
]

StrengthBasis: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="s_{mat}",
        description="Nominal yield and tensile strength basis (EN 1993-1-1 Cl. 3.2.1(1))",
        unit="",
        labels={
            1: "EN 10025-2/-3/-4:2019 product standard (Cl. 3.2.1(1)(a))",
            2: "EN 1993-1-1 Table 3.1 simplified values (Cl. 3.2.1(1)(b))",
        },
    ),
]

ManufacturingProcess: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="p_{mfg}",
        description="Hollow section manufacturing process",
        unit="",
        labels={
            1: "Hot-finished (EN 10210)",
            2: "Cold-formed (EN 10219)",
        },
    ),
]

HollowSteelDelivery: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="c_{del}",
        description="Hollow section steel delivery condition",
        unit="",
        labels={
            1: "Non-alloy (JRH/J0H/J2H/K2H)",
            2: "Normalized fine grain (NH/NLH)",
            3: "Thermomechanical fine grain (MH/MLH)",
        },
    ),
]
