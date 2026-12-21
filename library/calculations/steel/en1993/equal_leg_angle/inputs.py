"""Shared geometric input aliases for hot-rolled equal leg angles (EN 10056-1)."""

from typing import Annotated, Literal, TypeAlias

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

BucklingLengthZ: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,z}",
        description="Buckling length about geometric axis z-z (restrained reference or Annex BB.1.2)",
        unit="mm",
    ),
    bounds(gt=0),
]

BoltCount: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="n_{bolt}",
        description="Number of bolts in one line along the connected leg (EN 1993-1-8 Cl. 3.10.3(2))",
        unit="",
        labels={
            1: "1 bolt (Eq. 3.11)",
            2: "2 bolts in one line (Eq. 3.12, β_2)",
            3: "3 or more bolts in one line (Eq. 3.13, β_3)",
        },
    ),
]

HoleDiameter: TypeAlias = Annotated[
    float,
    symbol(glyph="d_{0}", description="Bolt hole diameter in connected leg", unit="mm"),
    bounds(gt=0),
]

EdgeDistanceE2: TypeAlias = Annotated[
    float,
    symbol(
        glyph="e_{2}",
        description="Edge distance from bolt-hole centre to adjacent free leg edge perpendicular to load",
        unit="mm",
    ),
    bounds(gt=0),
]

BoltPitchP1: TypeAlias = Annotated[
    float,
    symbol(
        glyph="p_{1}",
        description="Centre-to-centre bolt spacing parallel to load direction",
        unit="mm",
    ),
    bounds(gt=0),
]
