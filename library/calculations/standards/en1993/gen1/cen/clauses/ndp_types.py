"""Shared EN 1993 Nationally Determined Parameter (NDP) bounded input type aliases."""

from typing import Annotated, TypeAlias

from cso_python import bounds, symbol

GammaM0: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M0"}',
        description="Partial factor for resistance of cross-sections",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-1 Cl. 6.1(1)"),
]

GammaM1: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M1"}',
        description="Partial factor for resistance of members to instability",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-1 Cl. 6.1(1)"),
]

GammaM2: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M2"}',
        description="Partial factor for resistance of cross-sections in tension to fracture",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-1 Cl. 6.1(1)"),
]

GammaM1Shell: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M1,sh"}',
        description="Partial factor for resistance of shells to buckling",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-6 Cl. 8.5.2(2)"),
]

GammaM2Conn: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M2,conn"}',
        description="Partial factor for resistance of bolts, welds, and plates in bearing",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-8 Table 2.1"),
]

GammaM3: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M3"}',
        description="Partial factor for slip resistance of preloaded bolts at ULS (Category C)",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-8 Table 2.1"),
]

GammaM3Ser: TypeAlias = Annotated[
    float,
    symbol(
        glyph='γ_{"M3,ser"}',
        description="Partial factor for slip resistance of preloaded bolts at SLS (Category B)",
        unit="",
    ),
    bounds(gt=0.0, reason="EN 1993-1-8 Table 2.1"),
]

LambdaLt0: TypeAlias = Annotated[
    float,
    symbol(
        glyph='bar(lambda)_{"LT,0"}',
        description="Plateau length for lateral-torsional buckling of rolled or equivalent welded sections",
        unit="",
    ),
    bounds(ge=0.0, le=0.4, reason="EN 1993-1-1 Cl. 6.3.2.3(1) max 0.4"),
]

BetaLt: TypeAlias = Annotated[
    float,
    symbol(
        glyph='β_{"LT"}',
        description="Correction factor for lateral-torsional buckling of rolled or equivalent welded sections",
        unit="",
    ),
    bounds(gt=0.0, le=1.0, reason="EN 1993-1-1 Cl. 6.3.2.3(1)"),
]
