"""Profile-agnostic flexural buckling resistance per BS EN 1993-1-1 Cl. 6.3.1.1-6.3.1.3."""

import math
from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)


@calculation(
    id="en1993-flexural-buckling-member",
    title="EN 1993-1-1 flexural buckling resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.1.1–6.3.1.3",
        "keyOutputs": [
            "elastic_critical_force",
            "slenderness",
            "reduction_factor",
            "buckling_resistance",
        ],
    },
)
@section(id="flexural-buckling", title="Flexural buckling resistance", root=True)
def calculate(
    effective_area: Annotated[
        float,
        symbol(
            glyph="A_{eff}",
            description="Cross-sectional area (gross A for Class 1–3; effective A_eff for Class 4)",
            unit="mm^2",
        ),
        bounds(gt=0),
    ] = 5380.0,
    yield_strength: Annotated[
        float,
        symbol(glyph="f_{y}", description="Nominal yield strength", unit="N/mm^2"),
        bounds(gt=0),
    ] = 355.0,
    second_moment_of_area: Annotated[
        float,
        symbol(
            glyph="I_{ax}",
            description="Gross second moment of area about the buckling axis",
            unit="mm^4",
        ),
        bounds(gt=0),
    ] = 83560000.0,
    buckling_length: Annotated[
        float,
        symbol(
            glyph="L_{cr}",
            description="Buckling length about the considered axis",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 4000.0,
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{st}", description="Modulus of elasticity", unit="N/mm^2"),
        bounds(gt=0),
    ] = 210000.0,
    imperfection_factor: Annotated[
        float,
        symbol(
            glyph="α_{fb}",
            description="Imperfection factor (EN 1993-1-1 Tables 6.1 and 6.2)",
            unit="",
        ),
        bounds(gt=0),
    ] = 0.21,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='γ_{"M1"}',
            description="Partial factor for resistance of members to instability",
            unit="",
        ),
        bounds(gt=0),
    ] = 1.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Supply gross area A for Class 1 to 3 and effective area A_eff for Class 4 "
            "with gross I_ax (eqs. 6.50–6.51, no double reduction).\n"
            "- Excludes Class 4 centroid-shift moments ΔM_Ed = N_Ed e_N per Cl. 6.3.1.1(4)."
        ),
    )

    elastic_critical_force: Annotated[
        float,
        symbol(
            id="N_cr",
            glyph="N_{cr}",
            description="Elastic critical flexural buckling force (Euler load)",
            unit="N",
        ),
    ] = math.pi**2 * young_modulus * second_moment_of_area / buckling_length**2

    slenderness: Annotated[
        float,
        symbol(
            id="lambda_fb",
            glyph="bar(lambda)_{fb}",
            description="Non-dimensional slenderness for flexural buckling (Cl. 6.3.1.3, eqs. 6.50–6.51)",
            unit="",
        ),
    ] = math.sqrt(effective_area * yield_strength / elastic_critical_force)

    buckling = perry_robertson(
        slenderness=slenderness,
        imperfection_factor=imperfection_factor,
    )

    buckling_resistance: Annotated[
        float,
        symbol(
            id="N_b_Rd",
            glyph="N_{b,Rd}",
            description="Design flexural buckling resistance (Cl. 6.3.1.1, eqs. 6.47–6.48)",
            unit="kN",
        ),
    ] = buckling["reduction_factor"] * effective_area * yield_strength / (
        gamma_m1 * 1000.0
    )

    return {
        "elastic_critical_force": elastic_critical_force,
        "slenderness": slenderness,
        "reduction_factor": buckling["reduction_factor"],
        "buckling_resistance": buckling_resistance,
    }
