"""Perry-Robertson buckling reduction factor per BS EN 1993-1-1."""

import math
from typing import Annotated

from cso_python import CalculationResults, calculation, section, symbol, text


@calculation(
    id="en1993-perry-robertson-buckling",
    title="EN 1993-1-1 Perry-Robertson buckling reduction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.1.2 / Cl. 6.3.1.4 / Table 6.1",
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
    ] = 1.0,
    imperfection_factor: Annotated[
        float,
        symbol(
            glyph="α",
            description="Imperfection factor (EN 1993-1-1 Table 6.1)",
            unit="",
        ),
    ] = 0.34,
) -> CalculationResults:
    assert slenderness >= 0.0, "Non-dimensional slenderness must be non-negative"
    assert imperfection_factor > 0.0, "Imperfection factor must be positive"

    text(
        id="scope",
        content=(
            "Perry-Robertson buckling reduction factor chi for flexural, "
            "torsional, or torsional-flexural buckling per BS EN 1993-1-1 "
            "Cl. 6.3.1.2, eq. (6.49) (and Cl. 6.3.1.4 for torsional and "
            "torsional-flexural modes), evaluated from the non-dimensional "
            "slenderness (λ̄_rel ≡ λ̄) and the Table 6.1 imperfection factor "
            "alpha (a0 = 0.13, a = 0.21, b = 0.34, c = 0.49, d = 0.76). Caps "
            "chi <= 1.0, and sets chi = 1.0 for λ̄_rel <= 0.2 where "
            "buckling effects may be ignored per Cl. 6.3.1.2(4). Design "
            "buckling resistance N_b,Rd = chi * A * f_y / gamma_M1 (Class 1–3) "
            "or N_b,Rd = chi * A_eff * f_y / gamma_M1 (Class 4) per "
            "BS EN 1993-1-1 Cl. 6.3.1.1(3) is evaluated by the calling member "
            "check."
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
            comment="Applies only when λ̄_rel > 0.2; otherwise χ = 1",
        ),
    ] = 1.0 / (auxiliary_factor + math.sqrt(auxiliary_factor**2 - slenderness**2))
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
