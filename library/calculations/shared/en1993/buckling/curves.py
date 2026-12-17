"""Shared EN 1993-1-1 Table 6.1 buckling curve choice input alias."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

BucklingCurve: TypeAlias = Annotated[
    Literal[1, 2, 3, 4, 5],
    symbol(
        glyph="c_{b}",
        description="EN 1993-1-1 buckling curve (Table 6.1)",
        unit="",
        labels={
            1: "a0 (alpha = 0.13)",
            2: "a (alpha = 0.21)",
            3: "b (alpha = 0.34)",
            4: "c (alpha = 0.49)",
            5: "d (alpha = 0.76)",
        },
    ),
]
