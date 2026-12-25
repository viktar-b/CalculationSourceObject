"""Shared EN 1993-1-2 fire design choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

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

FireShadowSectionType: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="s_{sh}",
        description="Cross-section class for Cl. 4.2.5.1 shadow factor",
        unit="",
        labels={
            1: "I- or H-section under nominal fire (0.9 [A_m/V]_b / [A_m/V])",
            2: "Other cross-sections ([A_m/V]_b / [A_m/V], capped at 1.0)",
        },
    ),
]

FireUtilizationDegree: TypeAlias = Annotated[
    float,
    symbol(
        glyph="μ_{0}",
        description="Degree of utilization at time t = 0 in the fire design situation",
        unit="",
    ),
    bounds(ge=0.013, le=1.0, reason="EN 1993-1-2 Cl. 4.2.4 Eq. (4.22)"),
]
