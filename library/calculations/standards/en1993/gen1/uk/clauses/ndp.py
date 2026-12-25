"""UK National Annex to BS EN 1993 Nationally Determined Parameter (NDP) constants."""

from typing import Annotated, Final

from cso_python import symbol

UK_GAMMA_M0: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M0,UK"}',
            description="UK NA partial factor for resistance of cross-sections",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.15",
        ),
    ]
] = 1.0

UK_GAMMA_M1: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M1,UK"}',
            description="UK NA partial factor for resistance of members to instability",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.15",
        ),
    ]
] = 1.0

UK_GAMMA_M2: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M2,UK"}',
            description="UK NA partial factor for resistance of cross-sections in tension to fracture",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.15",
        ),
    ]
] = 1.1

UK_ETA_SHEAR: Final[
    Annotated[
        float,
        symbol(
            glyph='η_{v,"UK"}',
            description="UK NA shear-buckling factor η for structural steels",
            unit="",
            comment="NA to BS EN 1993-1-5 Cl. NA.2.4",
        ),
    ]
] = 1.0

UK_LAMBDA_LT_0_ROLLED: Final[
    Annotated[
        float,
        symbol(
            glyph='bar(lambda)_{"LT,0,r,UK"}',
            description="UK NA LTB plateau slenderness for rolled and hollow sections",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.17(a)",
        ),
    ]
] = 0.4

UK_BETA_LT_ROLLED: Final[
    Annotated[
        float,
        symbol(
            glyph='β_{"LT,r,UK"}',
            description="UK NA LTB curve correction factor for rolled and hollow sections",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.17(a)",
        ),
    ]
] = 0.75

UK_LAMBDA_LT_0_WELDED: Final[
    Annotated[
        float,
        symbol(
            glyph='bar(lambda)_{"LT,0,w,UK"}',
            description="UK NA LTB plateau slenderness for welded sections",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.17(b)",
        ),
    ]
] = 0.2

UK_BETA_LT_WELDED: Final[
    Annotated[
        float,
        symbol(
            glyph='β_{"LT,w,UK"}',
            description="UK NA LTB curve correction factor for welded sections",
            unit="",
            comment="NA to BS EN 1993-1-1 Cl. NA.2.17(b)",
        ),
    ]
] = 1.0

UK_GAMMA_M1_SHELL: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M1,sh,UK"}',
            description="UK NA partial factor for resistance of shells to buckling (Class 4 CHS/EHS)",
            unit="",
            comment="EN 1993-1-6 Cl. 8.5.2(2) minimum recommended (no UK NA published)",
        ),
    ]
] = 1.1

UK_GAMMA_M2_CONN: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M2,conn,UK"}',
            description="UK NA partial factor for resistance of bolts, welds, and plates in bearing",
            unit="",
            comment="NA to BS EN 1993-1-8 Table NA.1",
        ),
    ]
] = 1.25

UK_GAMMA_M3: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M3,UK"}',
            description="UK NA partial factor for slip resistance of preloaded bolts at ULS (Category C)",
            unit="",
            comment="NA to BS EN 1993-1-8 Table NA.1",
        ),
    ]
] = 1.25

UK_GAMMA_M3_SER: Final[
    Annotated[
        float,
        symbol(
            glyph='γ_{"M3,ser,UK"}',
            description="UK NA partial factor for slip resistance of preloaded bolts at SLS (Category B)",
            unit="",
            comment="NA to BS EN 1993-1-8 Table NA.1",
        ),
    ]
] = 1.1
