"""Shared EN 1993-1-8 bolt and connection choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

BoltClass: TypeAlias = Annotated[
    Literal[46, 56, 88, 109],
    symbol(
        glyph="c_{b}",
        description="Bolt property class (EN 1993-1-8 Table 3.1)",
        unit="",
        labels={
            46: "Class 4.6",
            56: "Class 5.6",
            88: "Class 8.8",
            109: "Class 10.9",
        },
    ),
]

PreloadedBoltClass: TypeAlias = Annotated[
    Literal[88, 109],
    symbol(
        glyph="c_{bp}",
        description="Preloaded HSFG bolt property class (EN 1993-1-8 Cl. 3.1.2)",
        unit="",
        labels={
            88: "Class 8.8",
            109: "Class 10.9",
        },
    ),
]

BoltHeadType: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="h_{b}",
        description="Bolt head geometry (EN 1993-1-8 Table 3.4)",
        unit="",
        labels={
            1: "Hexagonal head (k_2 = 0.9)",
            2: "Countersunk head (k_2 = 0.63)",
        },
    ),
]

ShearPlaneLocation: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="s_{pl}",
        description="Shear plane location along bolt shaft",
        unit="",
        labels={
            1: "Threaded portion (A_s)",
            2: "Unthreaded shank (A)",
        },
    ),
]

BoltLoadPosition: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="p_{ld}",
        description="Bolt position parallel to load transfer direction",
        unit="",
        labels={
            1: "End bolt (governed by e_1)",
            2: "Inner bolt (governed by p_1)",
        },
    ),
]

BoltEdgePosition: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="p_{ed}",
        description="Bolt position perpendicular to load transfer direction",
        unit="",
        labels={
            1: "Edge bolt (governed by e_2 and p_2)",
            2: "Inner bolt (governed by p_2)",
        },
    ),
]

SlipCategory: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="c_{sl}",
        description="Slip-resistant connection category (EN 1993-1-8 Cl. 3.4.1)",
        unit="",
        labels={
            1: "Category B (slip-resistant at SLS)",
            2: "Category C (slip-resistant at ULS)",
        },
    ),
]

HoleType: TypeAlias = Annotated[
    Literal[1, 2, 3, 4, 5],
    symbol(
        glyph="t_{hl}",
        description="Bolt hole type for slip resistance (EN 1993-1-8 Table 3.6)",
        unit="",
        labels={
            1: "Normal round hole",
            2: "Oversized or short slotted hole perpendicular to load",
            3: "Long slotted hole perpendicular to load",
            4: "Short slotted hole parallel to load",
            5: "Long slotted hole parallel to load",
        },
    ),
]

IsoBoltSize: TypeAlias = Annotated[
    Literal[12, 16, 20, 22, 24, 27, 30, 36],
    symbol(
        glyph="b_{sz}",
        description="Standard ISO metric structural bolt size designation (M12–M36)",
        unit="",
        labels={
            12: "M12",
            16: "M16",
            20: "M20",
            22: "M22",
            24: "M24",
            27: "M27",
            30: "M30",
            36: "M36",
        },
    ),
]

HoleBearingType: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="t_{hb}",
        description="Bolt hole type for bearing resistance (EN 1993-1-8 Cl. 3.6.1(4))",
        unit="",
        labels={
            1: "Standard round hole (factor 1.0)",
            2: "Oversized hole (factor 0.8)",
            3: "Slotted hole perpendicular to load (factor 0.6)",
        },
    ),
]

BlockTearingLoading: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="e_{bt}",
        description="Bolt group loading eccentricity for block tearing (EN 1993-1-8 Cl. 3.10.2)",
        unit="",
        labels={
            1: "Concentric loading (Eq. 3.9)",
            2: "Eccentric loading (Eq. 3.10)",
        },
    ),
]

ButtWeldType: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="t_{bw}",
        description="Butt weld joint type (EN 1993-1-8 Cl. 4.7)",
        unit="",
        labels={
            1: "Full penetration butt weld (Cl. 4.7.1)",
            2: "Partial penetration butt weld (Cl. 4.7.2)",
            3: "T-butt joint with double-sided reinforced welds (Cl. 4.7.3)",
        },
    ),
]
