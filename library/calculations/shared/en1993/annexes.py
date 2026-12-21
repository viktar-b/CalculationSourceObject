"""Shared EN 1993 National Annex choice input alias."""

from typing import Annotated, Literal, TypeAlias

from cso_python import symbol

NationalAnnex: TypeAlias = Annotated[
    Literal[1, 2],
    symbol(
        glyph="n_{NA}",
        description="EN 1993 National Annex selection",
        unit="",
        labels={
            1: "UK National Annex",
            2: "CEN Recommended",
        },
    ),
]
