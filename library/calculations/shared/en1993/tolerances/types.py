"""Shared EN 10210-2 and EN 10219-2 hollow section profile choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

HotFinishedHollowProfile: TypeAlias = Annotated[
    Literal[1, 2, 3],
    symbol(
        glyph="m_{prof}",
        description="Hot-finished hollow section profile shape",
        unit="",
        labels={
            1: "Circular hollow section (CHS)",
            2: "Square / rectangular hollow section (SHS / RHS)",
            3: "Elliptical hollow section (EHS)",
        },
    ),
]

ColdFormedHollowProfile: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="m_{prof}",
        description="Cold-formed hollow section profile shape",
        unit="",
        labels={
            1: "Circular hollow section (CHS)",
            2: "Square / rectangular hollow section (SHS / RHS)",
        },
    ),
]
