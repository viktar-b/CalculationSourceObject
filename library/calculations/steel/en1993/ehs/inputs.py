"""Shared input aliases for EN 1993 elliptical hollow section (EHS) calculations."""

from typing import Annotated, Literal, TypeAlias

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

YoungModulus: TypeAlias = Annotated[
    float,
    symbol(glyph="E_{st}", description="Modulus of elasticity", unit="N/mm^2"),
    bounds(gt=0),
]

ShellLength: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{sh}",
        description="Unstiffened shell length between boundaries (Class 4)",
        unit="mm",
    ),
    bounds(gt=0),
]

FabricationQuality: TypeAlias = Annotated[
    Literal[16, 25, 40],
    symbol(
        glyph="Q_{wk}",
        description="Fabrication tolerance quality parameter (EN 1993-1-6 Table D.2)",
        unit="",
        labels={
            16: "Class C (normal, Q = 16)",
            25: "Class B (high, Q = 25)",
            40: "Class A (excellent, Q = 40)",
        },
    ),
]

BoundaryConditionFactor: TypeAlias = Annotated[
    Literal[1, 3, 6],
    symbol(
        glyph="C_{xb}",
        description="Long-cylinder boundary condition parameter (EN 1993-1-6 Table D.1)",
        unit="",
        labels={
            1: "BC2–BC2 (axially free, u ≠ 0, C_xb = 1)",
            3: "BC1–BC2 (one end axially restrained, C_xb = 3)",
            6: "BC1–BC1 (axially restrained, u = 0, C_xb = 6)",
        },
    ),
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
        description="Torsional buckling length (inactive for closed EHS with I_w = 0)",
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
