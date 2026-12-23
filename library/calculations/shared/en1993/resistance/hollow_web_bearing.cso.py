"""Transverse local sidewall yielding and buckling resistance for rectangular and square hollow sections (SHS/RHS)."""

import math
from typing import Annotated, Final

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
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from shared.en1993.material.constants import STEEL_YOUNG_MODULUS

from .types import (
    DesignTransverseForce,
    HollowLoadPosition,
    StiffBearingLength,
)


@calculation(
    id="en1993-hollow-web-bearing",
    title="EN 1993 hollow-section transverse sidewall yielding and buckling",
    metadata={
        "standard": "BS EN 1993-1-8 Cl. 7.5.2 Table 7.13 / BS EN 1993-1-1 Cl. 6.3.1.2",
        "keyOutputs": [
            "sidewall_yielding_resistance",
            "sidewall_buckling_resistance",
            "transverse_force_resistance",
            "transverse_force_utilization",
        ],
    },
)
@section(
    id="hollow-web-bearing",
    title="Hollow-section transverse sidewall bearing and buckling",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float,
        symbol(
            glyph="h_{t}",
            description="Overall depth of hollow section parallel to transverse load",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 200.0,
    wall_thickness: Annotated[
        float,
        symbol(
            glyph="t_{w}",
            description="Nominal wall thickness of each sidewall (dual webs, total 2 t_w)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 10.0,
    outer_corner_radius: Annotated[
        float,
        symbol(
            glyph="r_{o}",
            description="Outer corner radius of hollow section",
            unit="mm",
        ),
        bounds(ge=0.0),
    ] = 15.0,
    yield_strength: Annotated[
        float,
        symbol(
            glyph="f_{y}",
            description="Nominal yield strength of hollow section wall",
            unit="N/mm^2",
        ),
        bounds(gt=0.0),
    ] = 355.0,
    stiff_bearing_length: StiffBearingLength = 100.0,
    load_position: HollowLoadPosition = 1,
    applied_transverse_force: DesignTransverseForce = 200.0,
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='γ_{"M0"}',
            description="Partial factor for cross-section yielding resistance",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='γ_{"M1"}',
            description="Partial factor for sidewall buckling resistance",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 1.0,
) -> CalculationResults:
    assert section_depth > 2.0 * wall_thickness, (
        "Section depth h_t must exceed twice the wall thickness (h_t > 2 t_w)"
    )
    assert section_depth > 2.0 * outer_corner_radius, (
        "Section depth h_t must exceed twice the outer corner radius (h_t > 2 r_o)"
    )

    text(
        id="scope",
        content=(
            "- Applies to full-width bearing across both parallel sidewalls (total thickness 2 t_{w}) of an SHS or RHS.\n"
            "- Dispersion uses 1:2.5 spread through wall thickness per EN 1993-1-8 Table 7.13 "
            "(5 t_{w} interior; 2.5 t_{w} end support) and flat sidewall height h_{w} = h_{t} - 2 max(r_{o}, t_{w}).\n"
            "- Excludes chord face plastification for partial-width bearing plates (β < 1.0) "
            "and interaction with longitudinal chord stress."
        ),
    )

    with document_section(
        id="sidewall-geometry",
        title="Effective bearing width and sidewall buckling slenderness",
    ):
        effective_bearing_width: Annotated[
            float,
            symbol(
                id="b_eff",
                glyph="b_{eff}",
                description="Effective bearing and column width per sidewall (EN 1993-1-8 Table 7.13)",
                unit="mm",
            ),
        ] = (
            stiff_bearing_length + 5.0 * wall_thickness
            if load_position == 1
            else stiff_bearing_length + 2.5 * wall_thickness
        )

        flat_sidewall_depth: Annotated[
            float,
            symbol(
                id="h_w",
                glyph="h_{w}",
                description="Clear flat sidewall buckling height between corners",
                unit="mm",
            ),
        ] = section_depth - 2.0 * max(outer_corner_radius, wall_thickness)

        sidewall_radius_of_gyration: Annotated[
            float,
            symbol(
                id="i_w",
                glyph="i_{w}",
                description="Radius of gyration of rectangular sidewall strip t_w / sqrt(12)",
                unit="mm",
            ),
        ] = wall_thickness / math.sqrt(12.0)

        euler_slenderness: Annotated[
            float,
            symbol(
                id="lambda_1",
                glyph="λ_{1}",
                description="Reference Euler slenderness π sqrt(E_st / f_y)",
                unit="",
            ),
        ] = math.pi * math.sqrt(STEEL_YOUNG_MODULUS / yield_strength)

        sidewall_slenderness: Annotated[
            float,
            symbol(
                id="lambda_w",
                glyph="bar(lambda)_{sw}",
                description="Non-dimensional sidewall column buckling slenderness",
                unit="",
            ),
        ] = (flat_sidewall_depth / sidewall_radius_of_gyration) / euler_slenderness

        imperfection_factor_c: Final[
            Annotated[
                float,
                symbol(
                    id="alpha_c",
                    glyph="α_{c}",
                    description="Imperfection factor for EN 1993-1-1 buckling curve c (Table 6.1)",
                    unit="",
                ),
            ]
        ] = 0.49

    buckling = perry_robertson(
        slenderness=sidewall_slenderness,
        imperfection_factor=imperfection_factor_c,
    )

    with document_section(
        id="sidewall-resistance",
        title="Sidewall yielding, buckling, and governing resistance",
    ):
        sidewall_yielding_resistance: Annotated[
            float,
            symbol(
                id="F_y_Rd",
                glyph="F_{y,Rd}",
                description="Local sidewall yielding resistance of two sidewalls",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            2.0
            * wall_thickness
            * effective_bearing_width
            * yield_strength
            / (gamma_m0 * 1000.0)
        )

        sidewall_buckling_resistance: Annotated[
            float,
            symbol(
                id="F_b_Rd",
                glyph="F_{b,Rd}",
                description="Sidewall buckling resistance of two sidewalls (buckling curve c)",
                unit="kN",
                comment="Factor 1000 converts N to kN",
            ),
        ] = (
            2.0
            * wall_thickness
            * effective_bearing_width
            * buckling["reduction_factor"]
            * yield_strength
            / (gamma_m1 * 1000.0)
        )

        transverse_force_resistance: Annotated[
            float,
            symbol(
                id="F_Rd",
                glyph="F_{Rd}",
                description="Governing transverse force resistance of hollow-section sidewalls",
                unit="kN",
            ),
        ] = min(sidewall_yielding_resistance, sidewall_buckling_resistance)

        transverse_force_utilization: Annotated[
            float,
            symbol(
                id="u_F",
                glyph="u_{F}",
                description="Transverse force utilization ratio F_Ed / F_Rd",
                unit="",
            ),
        ] = applied_transverse_force / transverse_force_resistance

        check(
            id="transverse-force-utilization",
            targets=("transverse_force_utilization",),
            explanation="Transverse force utilization ratio does not exceed 1.0",
            predicate=transverse_force_utilization <= 1.0,
        )

    return {
        "effective_bearing_width": effective_bearing_width,
        "flat_sidewall_depth": flat_sidewall_depth,
        "sidewall_slenderness": sidewall_slenderness,
        "sidewall_buckling_factor": buckling["reduction_factor"],
        "sidewall_yielding_resistance": sidewall_yielding_resistance,
        "sidewall_buckling_resistance": sidewall_buckling_resistance,
        "transverse_force_resistance": transverse_force_resistance,
        "transverse_force_utilization": transverse_force_utilization,
    }
