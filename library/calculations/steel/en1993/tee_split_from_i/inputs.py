"""Shared geometric input aliases for structural tees split from rolled I- or H-sections."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

SectionBreadth: TypeAlias = Annotated[
    float,
    symbol(glyph="b_{t}", description="Flange breadth", unit="mm"),
    bounds(gt=0),
]

SectionDepth: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Overall section depth", unit="mm"),
    bounds(gt=0),
]

WebThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{w}", description="Web (stem) thickness", unit="mm"),
    bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
]

FlangeThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{f}", description="Flange thickness", unit="mm"),
    bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
]

RootRadius: TypeAlias = Annotated[
    float,
    symbol(glyph="r_{t}", description="Root fillet radius", unit="mm"),
    bounds(ge=0),
]

BucklingLengthY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,y}",
        description="Flexural buckling length about the y-y axis (parallel to flange)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Flexural buckling length about the z-z axis (symmetry axis)",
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

TeeBendingDirection: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="d_{bend}",
        description="Major-axis (y-y) bending sense",
        unit="",
        labels={
            1: "Flange in compression",
            2: "Stem toe in compression",
        },
    ),
]

TeeBearingLocation: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="b_{loc}",
        description="Concentrated transverse bearing location on tee flange",
        unit="",
        labels={
            1: "Interior bearing (both sides disperse)",
            2: "End support bearing (one side limited by c_end)",
        },
    ),
]
