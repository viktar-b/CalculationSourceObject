"""Shared geometric input aliases for doubly symmetric welded I-sections and plate girders."""

from typing import Annotated, TypeAlias

from cso_python import bounds, symbol

SectionDepth: TypeAlias = Annotated[
    float,
    symbol(glyph="h_{t}", description="Overall section depth", unit="mm"),
    bounds(gt=0),
]

SectionWidth: TypeAlias = Annotated[
    float,
    symbol(glyph="b_{t}", description="Overall flange width", unit="mm"),
    bounds(gt=0),
]

WebThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{w}", description="Web plate thickness", unit="mm"),
    bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
]

FlangeThickness: TypeAlias = Annotated[
    float,
    symbol(glyph="t_{f}", description="Flange plate thickness", unit="mm"),
    bounds(gt=0, le=150.0, reason="EN 10025-2/-3/-4"),
]

WeldThroat: TypeAlias = Annotated[
    float,
    symbol(
        glyph="a_{w}",
        description="Web-to-flange fillet weld throat thickness",
        unit="mm",
    ),
    bounds(ge=0.0),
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
        description="Buckling length about the major axis (y-y)",
        unit="mm",
    ),
    bounds(gt=0),
]

BucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Buckling length about the minor axis (z-z)",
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
