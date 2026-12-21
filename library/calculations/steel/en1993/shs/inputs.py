"""Shared input aliases for EN 1993 square hollow section (SHS) calculations."""

from typing import Annotated, TypeAlias

from cso_python import bounds, symbol

SectionDepth: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Section side dimension", unit="mm"),
    bounds(gt=0),
]

WallThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{t}", description="Nominal wall thickness", unit="mm"),
    bounds(gt=0, le=65.0, reason="BS EN 10210-1/-2 (<= 65 mm)"),
]

SteelDensity: TypeAlias = Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Mass density of steel", unit="kg/m^3"),
    bounds(gt=0),
]

BucklingLength: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr}",
        description="Governing flexural buckling length, max(L_cr,y, L_cr,z)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthTorsion: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,T}",
        description="Torsional buckling length (inactive for closed SHS with I_w = 0)",
        unit="mm",
    ),
    bounds(gt=0),
]
