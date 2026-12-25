"""EN 1993-1-2 critical steel temperature and shadow correction factor."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.temperature_reduction import (
    calculate as evaluate_temperature_reduction,
)

from .types import FireShadowSectionType, FireUtilizationDegree


@calculation(
    id="en1993-fire-critical-temperature",
    title="EN 1993-1-2 critical steel temperature and shadow factor",
    metadata={
        "standard": "EN 1993-1-2:2005 Cl. 4.2.4 Eq. (4.22) & Cl. 4.2.5.1",
        "keyOutputs": [
            "critical_temperature",
            "shadow_factor",
            "effective_section_factor",
            "yield_reduction_at_critical",
        ],
    },
)
@section(
    id="fire-critical-temperature",
    title="Critical temperature and shadow correction factor",
    root=True,
)
def calculate(
    utilization_degree: FireUtilizationDegree = 0.50,
    profile_section_factor: Annotated[
        float,
        symbol(
            glyph='[A_{m}/V]_{"prof"}',
            description="Unprotected profile section factor",
            unit="m^-1",
        ),
        bounds(gt=0.0),
    ] = 215.0,
    box_section_factor: Annotated[
        float,
        symbol(
            glyph="[A_{m}/V]_{b}",
            description="Box-encased section factor",
            unit="m^-1",
        ),
        bounds(gt=0.0),
    ] = 167.0,
    shadow_section_type: FireShadowSectionType = 1,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Eq. (4.22) applies to Class 1–3 carbon steel members where neither deformation criteria nor stability phenomena govern; for Class 4 members EN 1993-1-2 Annex E limits θ_{a,cr} to 350 °C unless verified with k_{p0.2,θ}.\n"
            "- Shadow correction factor k_{sh} applies to unprotected members under nominal fire exposure per Cl. 4.2.5.1 (protected members follow Cl. 4.2.5.2)."
        ),
    )

    with document_section(
        id="critical-temp-and-shadow",
        title="Critical steel temperature and shadow effect",
    ):
        critical_temperature: Annotated[
            float,
            symbol(
                id="theta_a_cr",
                glyph="θ_{a,cr}",
                description="Critical carbon steel temperature (Cl. 4.2.4 Eq. (4.22))",
                unit="°C",
            ),
        ] = (
            39.19 * math.log(1.0 / (0.9674 * utilization_degree**3.833) - 1.0)
            + 482.0
        )

        shadow_factor: Annotated[
            float,
            symbol(
                id="k_sh",
                glyph="k_{sh}",
                description="Correction factor for the shadow effect (Cl. 4.2.5.1)",
                unit="",
            ),
        ] = (
            min(1.0, 0.9 * box_section_factor / profile_section_factor)
            if shadow_section_type == 1
            else min(1.0, box_section_factor / profile_section_factor)
        )

        effective_section_factor: Annotated[
            float,
            symbol(
                id="A_m_V_eff",
                glyph='[A_{m}/V]_{"eff"}',
                description="Shadow-corrected unprotected section factor",
                unit="m^-1",
                comment="Cl. 4.2.5.1 Eq. (4.25): k_sh [A_m/V]",
            ),
        ] = shadow_factor * profile_section_factor

    reduction = evaluate_temperature_reduction(steel_temperature=critical_temperature)

    return {
        "critical_temperature": critical_temperature,
        "shadow_factor": shadow_factor,
        "effective_section_factor": effective_section_factor,
        "yield_reduction_at_critical": reduction["yield_reduction_factor"],
        "proof_reduction_at_critical": reduction["proof_reduction_factor"],
        "modulus_reduction_at_critical": reduction["modulus_reduction_factor"],
    }
