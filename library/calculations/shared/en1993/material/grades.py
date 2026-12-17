"""Shared EN 10025 steel grade and product-standard choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

SteelGrade: TypeAlias = Annotated[
    Literal[235, 275, 355, 420, 460],
    symbol(
        glyph="g_{st}",
        description="Steel grade",
        unit="",
        comment="Allowed values: 235, 275, 355, 420, or 460",
        labels={
            235: "S235",
            275: "S275",
            355: "S355",
            420: "S420",
            460: "S460",
        },
    ),
]

En10025Part: TypeAlias = Annotated[
    Literal[2, 3, 4],
    symbol(
        glyph="p_{std}",
        description="EN 10025 product standard part",
        unit="",
        comment="Allowed values: 2 (non-alloy), 3 (N/NL), or 4 (M/ML)",
        labels={
            2: "EN 10025-2 (non-alloy)",
            3: "EN 10025-3 (normalized, N/NL)",
            4: "EN 10025-4 (TMCP, M/ML)",
        },
    ),
]
