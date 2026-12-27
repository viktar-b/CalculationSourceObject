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
        description="Preloaded high-strength bolt property class (EN 1993-1-8 Cl. 3.1.2)",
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
