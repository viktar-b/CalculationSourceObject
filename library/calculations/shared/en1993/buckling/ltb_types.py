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

MomentFactorC2: TypeAlias = Annotated[
    float,
    symbol(
        glyph="C_{2}",
        description="Transverse load-height distribution factor for elastic critical moment (0 without transverse load)",
        unit="",
    ),
    bounds(ge=0.0),
]

MomentFactorC3: TypeAlias = Annotated[
    float,
    symbol(
        glyph="C_{3}",
        description="Monosymmetry moment distribution factor for elastic critical moment",
        unit="",
    ),
    bounds(ge=0.0),
]

LoadHeightZg: TypeAlias = Annotated[
    float,
    symbol(
        glyph="z_{g}",
        description="Point of load application relative to shear centre (+ toward compression flange destabilizing; - toward tension flange stabilizing)",
        unit="mm",
    ),
]

MonosymmetryParameterZj: TypeAlias = Annotated[
    float,
    symbol(
        glyph="z_{j}",
        description="Cross-section monosymmetry parameter (+ larger flange in compression; - smaller flange / stem toe in compression; 0 doubly symmetric)",
        unit="mm",
    ),
]

LtbLoadingCase: TypeAlias = Annotated[
    Literal[1, 2, 3, 4, 5],
    symbol(
        glyph="c_{bm}",
        description="Canonical bending-moment diagram case (NCCI SN003a / EN 1993-1-1 Table 6.6)",
        unit="",
        labels={
            1: "Linear end moments (ratio ψ)",
            2: "Uniformly distributed load (simply supported)",
            3: "Central point load (simply supported)",
            4: "Equal two-point loads at third points",
            5: "Fixed-end UDL",
        },
    ),
]

EndMomentRatioPsi: TypeAlias = Annotated[
    float,
    symbol(
        glyph="ψ_{bm}",
        description="End-moment ratio M_2 / M_1 for linear end moments (+1 uniform sagging, -1 antisymmetric)",
        unit="",
    ),
    bounds(ge=-1.0, le=1.0, reason="EN 1993-1-1 Table 6.6"),
]
