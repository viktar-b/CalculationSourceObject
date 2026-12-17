"""Shared EN 1993-1-5 plate-buckling choice input aliases."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

OutstandStressMode: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="m_{σ}",
        description="Outstand stress distribution orientation",
        unit="",
        comment="1 = tip compressed, 2 = root compressed",
        labels={
            1: "Max compression at free edge (tip)",
            2: "Max compression at supported edge (root)",
        },
    ),
]
