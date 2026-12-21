"""Shared input aliases for EN 1993 rectangular hollow section (RHS) calculations."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

SectionDepth: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Section depth", unit="mm"),
    bounds(gt=0),
]

SectionWidth: TypeAlias = Annotated[
    float,
    symbol(glyph="b_{t}", description="Section width", unit="mm"),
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

BucklingLengthY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,y}",
        description="Buckling length about major axis y-y",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Buckling length about minor axis z-z",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthTorsion: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,T}",
        description="Torsional buckling length (inactive with warping constant I_w neglected)",
        unit="mm",
    ),
    bounds(gt=0),
]

BendingAxis: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="a_{bend}",
        description="Bending axis",
        unit="",
        labels={
            1: "Major axis (y-y)",
            2: "Minor axis (z-z)",
        },
    ),
]
