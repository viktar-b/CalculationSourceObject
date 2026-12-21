"""Shared EN 1993-1-1 Cl. 6.2.5 / 6.2.8 / 6.3.2 bending and LTB input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

LtbMethod: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="m_{LT}",
        description="Lateral-torsional buckling curve method (EN 1993-1-1 Cl. 6.3.2)",
        unit="",
        labels={
            1: "Cl. 6.3.2.3 Rolled / equivalent welded",
            2: "Cl. 6.3.2.2 General case",
        },
    ),
]

LtbBucklingLength: TypeAlias = Annotated[
    float,
    symbol(
        glyph="L_{cr,LT}",
        description="Unrestrained length between lateral-torsional restraints",
        unit="mm",
    ),
    bounds(gt=0),
]

MomentFactorC1: TypeAlias = Annotated[
    float,
    symbol(
        glyph="C_{1}",
        description="Bending moment distribution factor for elastic critical moment",
        unit="",
    ),
    bounds(gt=0),
]

MomentModificationKc: TypeAlias = Annotated[
    float,
    symbol(
        glyph="k_{c}",
        description="Moment distribution correction factor (Table 6.6; 1.0 disables modification)",
        unit="",
    ),
    bounds(gt=0, le=1.0, reason="EN 1993-1-1 Table 6.6"),
]

ShearReductionFactor: TypeAlias = Annotated[
    float,
    symbol(
        glyph="ρ_{V}",
        description="High-shear bending reduction factor (0.0 when V_Ed <= 0.5 V_pl,Rd)",
        unit="",
    ),
    bounds(ge=0.0, le=1.0, reason="EN 1993-1-1 Cl. 6.2.8(3)"),
]
