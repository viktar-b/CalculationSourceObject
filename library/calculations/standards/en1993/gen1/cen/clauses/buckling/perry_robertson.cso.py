"""Perry-Robertson buckling reduction factor per EN 1993-1-1."""

import math
from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text


@calculation(
    id="en1993-perry-robertson-buckling",
    title="EN 1993-1-1 buckling curve reduction factor (Cl. 6.3.1.2)",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.3.1.2 / Cl. 6.3.1.4 / Table 6.1",
        "keyOutputs": ["reduction_factor"],
    },
)
@section(id="buckling-reduction", title="Buckling reduction factor", root=True)
def calculate(
    slenderness: Annotated[
        float,
        symbol(
            glyph='bar(lambda)_{"rel"}',
            description="Non-dimensional slenderness (λ̄_rel ≡ λ̄)",
            unit="",
        ),
        bounds(ge=0.0),
    ] = 1.0,
    imperfection_factor: Annotated[
        float,
        symbol(
            glyph="α",
            description="Imperfection factor (EN 1993-1-1 Table 6.1)",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 0.34,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "Buckling reduction factor χ per EN 1993-1-1 Cl. 6.3.1.2, eq. (6.49), "
            "and Cl. 6.3.1.4.\n\n"
            "- Covers flexural, torsional, and torsional-flexural modes.\n"
            "- Table 6.1 α is 0.13 (a0), 0.21 (a), 0.34 (b), 0.49 (c), or 0.76 (d).\n"
            "- Ignores buckling for λ̄_rel ≤ 0.2 per Cl. 6.3.1.2(4).\n"
            "- Excludes buckling resistance N_b,Rd per Cl. 6.3.1.1(3)."
        ),
    )

    auxiliary_factor: Annotated[
        float,
        symbol(
            id="Phi",
            glyph="Φ",
            description="Auxiliary buckling parameter",
            unit="",
        ),
    ] = 0.5 * (1.0 + imperfection_factor * (slenderness - 0.2) + slenderness**2)
    unclamped_reduction_factor: Annotated[
        float,
        symbol(
            id="chi_0",
            glyph="χ_{0}",
            description="Unclamped Perry-Robertson reduction factor",
            unit="",
            comment="Evaluated only when λ̄_rel > 0.2; returns 1.0 on the plateau",
        ),
    ] = (
        1.0
        if slenderness <= 0.2
        else 1.0 / (auxiliary_factor + math.sqrt(auxiliary_factor**2 - slenderness**2))
    )
    reduction_factor: Annotated[
        float,
        symbol(
            id="chi",
            glyph="χ",
            description="Buckling reduction factor (chi <= 1.0)",
            unit="",
        ),
    ] = 1.0 if slenderness <= 0.2 else min(1.0, unclamped_reduction_factor)

    return {
        "auxiliary_factor": auxiliary_factor,
        "unclamped_reduction_factor": unclamped_reduction_factor,
        "reduction_factor": reduction_factor,
    }
