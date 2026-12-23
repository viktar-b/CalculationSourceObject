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
        description="Shear-buckling factor η (1.0 UK NA / S > 460; 1.2 CEN S <= 460)",
        unit="",
    ),
    bounds(ge=1.0, le=1.2, reason="EN 1993-1-5 Cl. 5.1(2)"),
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

EndPostType: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="p_{end}",
        description="Transverse end-post and stiffening condition (EN 1993-1-5 Table 5.1)",
        unit="",
        labels={
            1: "Rigid end post (transversely stiffened web)",
            2: "Non-rigid end post (transversely stiffened web)",
            3: "Unstiffened web (transverse stiffeners at supports only)",
        },
    ),
]

DesignPanelMoment: TypeAlias = Annotated[
    float,
    symbol(
        glyph="M_{Ed,v}",
        description="Coexisting design bending moment in the shear panel",
        unit="kNm",
    ),
    bounds(ge=0.0),
]

HollowLoadPosition: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="p_{F}",
        description="Transverse load position along hollow-section member",
        unit="",
        labels={
            1: "Interior concentrated load (dispersion both sides)",
            2: "End support load (dispersion one side only)",
        },
    ),
]

FlangeOverhangSides: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="n_{fl}",
        description="Number of flange outstand sides projecting from web (EN 1993-1-5 Cl. 5.4(1))",
        unit="",
        labels={
            1: "One-sided flange (channel / PFC: b_f,eff <= t_w + 15 ε_f t_f)",
            2: "Two-sided symmetric flange (I- / H-section: b_f,eff <= t_w + 30 ε_f t_f)",
        },
    ),
]

SingleFlangeBearingPosition: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="p_{F,t}",
        description="Bearing load position along the single tee flange",
        unit="",
        labels={
            1: "Interior flange bearing (1:1 dispersion both sides)",
            2: "End-support flange bearing (end dispersion capped at c_end)",
        },
    ),
]
