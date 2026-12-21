"""Shared EN 1993-1-2 fire design choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

FireExposureSides: TypeAlias = Annotated[
    Literal[3, 4],
    symbol(
        glyph="n_{exp}",
        description="Number of sides exposed to fire",
        unit="",
        labels={
            3: "3-sided (top face protected by concrete slab)",
            4: "4-sided (exposed on all sides)",
        },
    ),
]

FireProtectionType: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="m_{prot}",
        description="Fire exposure and encasement configuration",
        unit="",
        labels={
            1: "Unprotected / contour-encased profile (Table 4.2)",
            2: "Box-encased protection (Table 4.3)",
        },
    ),
]
