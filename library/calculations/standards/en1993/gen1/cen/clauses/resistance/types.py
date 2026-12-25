"""Shared EN 1993 shear, web transverse force, and tension input type aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import bounds, symbol

WebLoadType: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="t_{F}",
        description="Transverse load application type (EN 1993-1-5 Fig. 6.1)",
        unit="",
        labels={
            1: "Type (a) — load through one flange resisted by web shear",
            2: "Type (b) — opposing forces applied through both flanges",
            3: "Type (c) — load through one flange adjacent to unstiffened end",
        },
    ),
]

ShearBucklingEta: TypeAlias = Annotated[
    float,
    symbol(
        glyph="η_{v}",
        description="Shear-buckling factor η (CEN recommended 1.2 for grades up to S460; 1.0 for higher grades)",
        unit="",
    ),
    bounds(ge=1.0, le=1.2, reason="EN 1993-1-1 Cl. 6.2.6(3) / EN 1993-1-5 Cl. 5.1(2)"),
]

DesignShearForce: TypeAlias = Annotated[
    float,
    symbol(
        glyph="V_{Ed}",
        description="Applied design shear force",
        unit="kN",
    ),
    bounds(ge=0.0),
]

DesignTransverseForce: TypeAlias = Annotated[
    float,
    symbol(
        glyph="F_{Ed}",
        description="Applied design concentrated transverse force on web",
        unit="kN",
    ),
    bounds(ge=0.0),
]

StiffBearingLength: TypeAlias = Annotated[
    float,
    symbol(
        glyph="s_{s}",
        description="Length of stiff bearing over which transverse force is applied",
        unit="mm",
    ),
    bounds(ge=0.0),
]

StiffenerSpacing: TypeAlias = Annotated[
    float,
    symbol(
        glyph="a_{st}",
        description="Distance between adjacent transverse web stiffeners",
        unit="mm",
    ),
    bounds(gt=0.0),
]

EndClearDistance: TypeAlias = Annotated[
    float,
    symbol(
        glyph="c_{end}",
        description="Clear distance from stiff bearing edge to free unstiffened member end",
        unit="mm",
    ),
    bounds(ge=0.0),
]

NetAreaRatio: TypeAlias = Annotated[
    float,
    symbol(
        glyph="r_{net}",
        description="Ratio of net cross-sectional area to gross area (A_net / A)",
        unit="",
    ),
    bounds(gt=0.0, le=1.0, reason="0 < A_net / A <= 1"),
]
