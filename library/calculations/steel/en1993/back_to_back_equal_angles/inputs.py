"""Shared geometric input aliases for back-to-back hot-rolled equal leg angles."""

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

AngleSpacing: TypeAlias = Annotated[
    float,
    symbol(glyph="s_{t}", description="Clear spacing (packing thickness) between angles", unit="mm"),
    bounds(ge=0),
]

BucklingLengthY: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,y}",
        description="Buckling length about horizontal axis y-y (parallel to top legs)",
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

ConnectionMode: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="m_{conn}",
        description="End connection arrangement for back-to-back angle pair",
        unit="",
        labels={
            1: "Concentric bolted (both sides of gusset, Cl. 6.2.3)",
            2: "Single-side eccentric bolted (Cl. 3.10.3 per angle)",
            3: "Concentric welded (no bolt holes, Cl. 6.2.3)",
        },
    ),
]

BoltCount: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="n_{bolt}",
        description="Number of bolts in one line per angle (EN 1993-1-8 Cl. 3.10.3(2))",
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
