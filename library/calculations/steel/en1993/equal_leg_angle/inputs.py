"""Shared geometric input aliases for hot-rolled equal leg angles (EN 10056-1)."""

from typing import Annotated, TypeAlias

from cso_python import bounds, symbol

SideLength: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Equal leg length", unit="mm"),
    bounds(gt=0),
]

LegThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{t}", description="Leg thickness", unit="mm"),
    bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
]

RootRadius: TypeAlias = Annotated[
    float,
    symbol(glyph="r_{root}", description="Inner root fillet radius", unit="mm"),
    bounds(ge=0),
]

ToeRadius: TypeAlias = Annotated[
    float,
    symbol(glyph="r_{toe}", description="Inner toe rounding radius", unit="mm"),
    bounds(ge=0),
]

SteelDensity: TypeAlias = Annotated[
    float,
    symbol(glyph="ρ_{st}", description="Mass density of structural steel", unit="kg/m^3"),
    bounds(gt=0),
]

BucklingLengthY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,y}",
        description="Buckling length about geometric axis y-y (restrained reference only)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthU: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,u}",
        description="Buckling length about major principal axis u-u (symmetry axis)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthV: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,v}",
        description="Buckling length about minor principal axis v-v",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthT: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,T}",
        description="Torsional buckling length",
        unit="mm",
    ),
    bounds(gt=0),
]
