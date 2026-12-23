"""Block tearing resistance for concentric and eccentric bolt groups per BS EN 1993-1-8 Cl. 3.10.2."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    check,
    document_section,
    section,
    symbol,
    text,
)

from .types import BlockTearingLoading


@calculation(
    id="en1993-block-tearing",
    title="EN 1993-1-8 block tearing resistance",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 3.10.2 Eqs. (3.9) & (3.10)",
        "keyOutputs": [
            "concentric_resistance",
            "eccentric_resistance",
            "governing_resistance",
            "block_tearing_utilization",
        ],
    },
)
@section(id="block-tearing", title="Block tearing resistance", root=True)
def calculate(
    loading_eccentricity: BlockTearingLoading = 1,
    net_tension_area: Annotated[
        float,
        symbol(
            glyph="A_{nt}",
            description="Net area subjected to tension along failure perimeter",
            unit="mm^2",
        ),
        bounds(gt=0.0),
    ] = 400.0,
    net_shear_area: Annotated[
        float,
        symbol(
            glyph="A_{nv}",
            description="Net area subjected to shear along failure perimeter",
            unit="mm^2",
        ),
        bounds(gt=0.0),
    ] = 1200.0,
    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y}",
            description="Nominal yield strength of connected steel element",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    ultimate_strength: Annotated[
        float,
        symbol(
            glyph="f_{u}",
            description="Nominal ultimate tensile strength of connected steel element",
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
            description="Partial factor for resistance of net sections in fracture",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.25,
    applied_force: Annotated[
        float,
        symbol(
            glyph="V_{Ed}",
            description="Design shear or tension force inducing block tearing",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 200.0,
) -> CalculationResults:
    assert (
        ultimate_strength >= yield_strength
    ), "Ultimate tensile strength f_u must be at least yield strength f_y"

    text(
        id="scope",
        content=(
            "- Net tension area A_{nt} and net shear area A_{nv} must be calculated by the caller "
            "after deducting nominal bolt hole diameters d_{0} along the governing failure block (EN 1993-1-8 Fig. 3.8).\n"
            "- Applies to coped beam webs, fin plates, end plates, and tension gusset connections."
        ),
    )

    with document_section(
        id="resistance-components",
        title="Tension fracture and shear yielding components",
    ):
        tension_fracture_component: Annotated[
            float,
            symbol(
                id="V_nt_Rd",
                glyph="V_{nt,Rd}",
                description="Net tension face fracture component f_u A_{nt} / γ_{M2}",
                unit="kN",
            ),
        ] = ultimate_strength * net_tension_area / (gamma_m2 * 1000.0)

        shear_yield_component: Annotated[
            float,
            symbol(
                id="V_nv_Rd",
                glyph="V_{nv,Rd}",
                description="Net shear face yielding component (f_y / √3) A_{nv} / γ_{M0}",
                unit="kN",
            ),
        ] = (yield_strength / math.sqrt(3.0)) * net_shear_area / (gamma_m0 * 1000.0)

    with document_section(
        id="block-tearing-resistance",
        title="Block tearing design resistance and utilization",
    ):
        concentric_resistance: Annotated[
            float,
            symbol(
                id="V_eff_1_Rd",
                glyph="V_{eff,1,Rd}",
                description="Design block tearing resistance for concentric loading (Eq. 3.9)",
                unit="kN",
            ),
        ] = tension_fracture_component + shear_yield_component

        eccentric_resistance: Annotated[
            float,
            symbol(
                id="V_eff_2_Rd",
                glyph="V_{eff,2,Rd}",
                description="Design block tearing resistance for eccentric loading (Eq. 3.10)",
                unit="kN",
            ),
        ] = 0.5 * tension_fracture_component + shear_yield_component

        governing_resistance: Annotated[
            float,
            symbol(
                id="V_eff_Rd",
                glyph="V_{eff,Rd}",
                description="Governing design block tearing resistance for selected loading",
                unit="kN",
            ),
        ] = (
            concentric_resistance
            if loading_eccentricity == 1
            else eccentric_resistance
        )

        block_tearing_utilization: Annotated[
            float,
            symbol(
                id="eta_bt",
                glyph="η_{bt}",
                description="Block tearing utilization ratio V_Ed / V_{eff,Rd}",
                unit="",
            ),
        ] = applied_force / governing_resistance
        check(
            id="block-tearing-utilization",
            targets=("block_tearing_utilization",),
            explanation="Block tearing utilization does not exceed 1.0 (EN 1993-1-8 Cl. 3.10.2)",
            predicate=block_tearing_utilization <= 1.0,
        )

    return {
        "tension_fracture_component": tension_fracture_component,
        "shear_yield_component": shear_yield_component,
        "concentric_resistance": concentric_resistance,
        "eccentric_resistance": eccentric_resistance,
        "governing_resistance": governing_resistance,
        "block_tearing_utilization": block_tearing_utilization,
    }
