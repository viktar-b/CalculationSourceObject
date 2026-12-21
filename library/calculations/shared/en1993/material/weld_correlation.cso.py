"""Fillet weld correlation factor beta_w by steel grade per BS EN 1993-1-8 Table 4.1."""

from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol

from .grades import SteelGrade


@calculation(
    id="en1993-weld-correlation",
    title="EN 1993-1-8 fillet weld correlation factor",
    metadata={
        "standard": "BS EN 1993-1-8 Table 4.1",
        "keyOutputs": ["correlation_factor"],
    },
)
@section(id="weld-correlation", title="Fillet weld correlation factor", root=True)
def calculate(
    steel_grade: SteelGrade = 355,
) -> CalculationResults:
    correlation_factor: Annotated[
        float,
        symbol(
            id="beta_w",
            glyph="β_{w}",
            description="Correlation factor for fillet welds (EN 1993-1-8 Table 4.1)",
            unit="",
            comment="Applies across EN 10025, EN 10210, and EN 10219 steel grades",
            conditional="table",
        ),
    ] = (
        0.8
        if steel_grade == 235
        else 0.85
        if steel_grade == 275
        else 0.9
        if steel_grade == 355
        else 1.0
    )

    return {
        "correlation_factor": correlation_factor,
    }
