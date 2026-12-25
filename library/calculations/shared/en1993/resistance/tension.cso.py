"""EN 1993-1-1 Cl. 6.2.3 cross-section axial tension resistance."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    bounds,
    calculation,
    section,
    symbol,
    text,
)


@calculation(
    id="en1993-tension-resistance",
    title="EN 1993-1-1 axial tension resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.3",
        "keyOutputs": [
            "plastic_tension_resistance",
            "ultimate_tension_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="tension-resistance", title="Axial tension resistance", root=True)
def calculate(
    gross_area: Annotated[
        float,
        symbol(glyph="A_{sec}", description="Gross cross-sectional area", unit="mm^2"),
        bounds(gt=0.0),
    ] = 5380.0,
    net_area: Annotated[
        float,
        symbol(
            glyph="A_{net}",
            description="Net cross-sectional area at bolt holes or cutouts",
            unit="mm^2",
        ),
        bounds(gt=0.0),
    ] = 4800.0,
    yield_strength: Annotated[
        float,
        symbol(glyph="f_{y}", description="Nominal yield strength", unit="N/mm^2"),
        bounds(gt=0.0),
    ] = 355.0,
    ultimate_strength: Annotated[
        float,
        symbol(
            glyph="f_{u}",
            description="Nominal ultimate tensile strength",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 470.0,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for resistance of cross-sections",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
    gamma_m2: Annotated[
        float,
        symbol(
            glyph='γ_{"M2"}',
            description="Partial factor for resistance of cross-sections in tension to fracture",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.1,
) -> CalculationResults:
    assert net_area <= gross_area, (
        "Net cross-sectional area A_net must not exceed gross area A_sec"
    )

    text(
        id="scope",
        content=(
            "- Concentric axial tension without bending; excludes Category C preloaded bolt connections "
            "(Cl. 6.2.3(4)), block tearing (EN 1993-1-8 Cl. 3.10.2), and single-leg angle eccentricity "
            "(EN 1993-1-8 Cl. 3.10.3).\n"
            "- Partial factor γ_{M2} is supplied by the caller (1.1 under UK NA.2.15; 1.25 CEN recommended)."
        ),
    )

    plastic_tension_resistance: Annotated[
        float,
        symbol(
            id="N_pl_Rd",
            glyph="N_{pl,Rd}",
            description="Design plastic resistance of gross cross-section (Cl. 6.2.3 Eq. (6.6))",
            unit="kN",
            comment="Factor 1000 converts N to kN",
        ),
    ] = gross_area * yield_strength / (gamma_m0 * 1000.0)

    ultimate_tension_resistance: Annotated[
        float,
        symbol(
            id="N_u_Rd",
            glyph="N_{u,Rd}",
            description="Design ultimate resistance of net cross-section at holes (Cl. 6.2.3 Eq. (6.7))",
            unit="kN",
            comment="Factor 1000 converts N to kN",
        ),
    ] = 0.9 * net_area * ultimate_strength / (gamma_m2 * 1000.0)
    applicable(
        id="net-section-at-holes",
        targets=("ultimate_tension_resistance",),
        explanation=(
            "Net cross-section ultimate resistance Eq. (6.7) applies only at holes for "
            "fasteners (A_net < A_sec)"
        ),
        predicate=net_area < gross_area,
    )

    tension_resistance: Annotated[
        float,
        symbol(
            id="N_t_Rd",
            glyph="N_{t,Rd}",
            description="Governing design axial tension resistance (Cl. 6.2.3 Eq. (6.5))",
            unit="kN",
        ),
    ] = (
        plastic_tension_resistance
        if net_area >= gross_area
        else min(plastic_tension_resistance, ultimate_tension_resistance)
    )

    return {
        "plastic_tension_resistance": plastic_tension_resistance,
        "ultimate_tension_resistance": ultimate_tension_resistance,
        "tension_resistance": tension_resistance,
    }
