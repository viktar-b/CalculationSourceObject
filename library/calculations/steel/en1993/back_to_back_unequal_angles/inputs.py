"""Shared geometric input aliases for back-to-back hot-rolled unequal leg angles."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

LongLegLength: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Long leg length of each angle", unit="mm"),
    bounds(gt=0),
]

ShortLegLength: TypeAlias = Annotated[
    float,
    symbol(glyph="b_{t}", description="Short leg length of each angle", unit="mm"),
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

AngleSpacing: TypeAlias = Annotated[
    float,
    symbol(glyph="s_{t}", description="Clear spacing (gusset/packing thickness) between angles", unit="mm"),
    bounds(ge=0),
]

AngleOrientation: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="o_{ang}",
        description="Back-to-back leg orientation",
        unit="",
        labels={
            1: "Long legs back-to-back",
            2: "Short legs back-to-back",
        },
    ),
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
        description="Buckling length about horizontal axis y-y (parallel to outstand legs)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Buckling length about vertical symmetry axis z-z",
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
