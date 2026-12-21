"""Shared input aliases for EN 1993 elliptical hollow section (EHS) calculations."""

from typing import Annotated, TypeAlias

from cso_python import bounds, symbol

MajorOuterDiameter: TypeAlias = Annotated[
    float,
    symbol(
        glyph="h_{t}",
        description="Outer diameter along the major axis",
        unit="mm",
    ),
    bounds(gt=0),
]

MinorOuterDiameter: TypeAlias = Annotated[
    float,
    symbol(
        glyph="b_{t}",
        description="Outer diameter along the minor axis",
        unit="mm",
    ),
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
