"""BS EN 10210-2 dimensional, shape, straightness, twist, and mass tolerances for hot-finished structural hollow sections."""

from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    applicable,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .types import HotFinishedHollowProfile


@calculation(
    id="en1993-tolerances-en10210-hollow",
    title="EN 10210-2 hot-finished hollow section tolerances",
    metadata={
        "standard": "BS EN 10210-2:2006 / :2019 Table 2",
        "keyOutputs": [
            "major_dimension_tolerance",
            "thickness_tolerance_minus",
            "straightness_tolerance",
            "mass_tolerance_plus_limit",
        ],
    },
)
@section(
    id="en10210-hollow-tolerances",
    title="Hot-finished structural hollow section tolerances",
    root=True,
)
def calculate(
    profile_shape: HotFinishedHollowProfile = 2,
    outside_depth: Annotated[
        float,
        symbol(
            glyph="H_{nom}",
            description="Nominal outside depth or diameter (D for CHS, H for SHS/RHS/EHS)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 200.0,
    outside_width: Annotated[
        float,
        symbol(
            glyph="B_{nom}",
            description="Nominal outside width (set equal to H_nom for CHS and SHS)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 100.0,
    wall_thickness: Annotated[
        float,
        symbol(glyph="t_{nom}", description="Nominal wall thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 10.0,
    member_length: Annotated[
        float,
        symbol(glyph="L_{mem}", description="Nominal member length", unit="mm"),
        bounds(gt=0.0),
    ] = 6000.0,
    nominal_mass_per_metre: Annotated[
        float,
        symbol(glyph="m_{L}", description="Nominal mass per unit length", unit="kg/m"),
        bounds(gt=0.0),
    ] = 43.0,
) -> CalculationResults:
    assert (
        profile_shape != 1 or outside_width == outside_depth
    ), "For CHS (m_prof = 1), nominal outside width must equal outside diameter (B_nom == H_nom)"
    assert (
        2.0 * wall_thickness < outside_depth and 2.0 * wall_thickness < outside_width
    ), "Twice the wall thickness must be less than both outside dimensions (2 t_nom < H_nom and 2 t_nom < B_nom)"

    text(
        id="scope",
        content=(
            "- Positive wall thickness deviation is limited by mass; seamless sections allow local transitions to -12.5% over <= 25% of circumference.\n"
            "- For EHS with H_{nom} < 250 mm, Table 2 footnote a doubles both outside-dimension and twist tolerances.\n"
            "- Non-applicable shape tolerances report 0 for the selected profile.\n"
            "- Individual-length mass limits are -6% / +8% per BS EN 10210-2 Table 2 (±6% applies to welded EN 10210-2:2006)."
        ),
    )

    with document_section(id="dimensional-tolerances", title="Outside dimension and thickness tolerances"):
        base_major_tolerance: Annotated[
            float,
            symbol(
                id="Delta_H_base",
                glyph="Δ_{H,0}",
                description="Uncapped ±1% outside depth/diameter tolerance (min 0.5 mm)",
                unit="mm",
            ),
        ] = max(0.01 * outside_depth, 0.5)

        base_minor_tolerance: Annotated[
            float,
            symbol(
                id="Delta_B_base",
                glyph="Δ_{B,0}",
                description="Uncapped ±1% outside width tolerance (min 0.5 mm)",
                unit="mm",
            ),
        ] = max(0.01 * outside_width, 0.5)

        major_dimension_tolerance: Annotated[
            float,
            symbol(
                id="Delta_H",
                glyph="Δ_{H}",
                description="Permissible symmetric outside depth/diameter deviation (±ΔH)",
                unit="mm",
                comment="Capped at ±10 mm for CHS; doubled for EHS with H_nom < 250 mm (Table 2)",
            ),
        ] = (
            min(base_major_tolerance, 10.0)
            if profile_shape == 1
            else 2.0 * base_major_tolerance
            if profile_shape == 3 and outside_depth < 250.0
            else base_major_tolerance
        )

        minor_dimension_tolerance: Annotated[
            float,
            symbol(
                id="Delta_B",
                glyph="Δ_{B}",
                description="Permissible symmetric outside width deviation (±ΔB)",
                unit="mm",
                comment="Capped at ±10 mm for CHS; doubled for EHS with H_nom < 250 mm (Table 2)",
            ),
        ] = (
            min(base_minor_tolerance, 10.0)
            if profile_shape == 1
            else 2.0 * base_minor_tolerance
            if profile_shape == 3 and outside_depth < 250.0
            else base_minor_tolerance
        )

        thickness_tolerance_minus_percent: Final[
            Annotated[
                float,
                symbol(
                    id="delta_t_neg",
                    glyph="δ_{t,neg}",
                    description="Permissible lower wall thickness deviation percentage",
                    unit="%",
                    comment="-10%; upper limit governed by mass tolerance",
                ),
            ]
        ] = 10.0

        thickness_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_t_neg",
                glyph="Δ_{t,neg}",
                description="Permissible lower wall thickness deviation magnitude (-Δt)",
                unit="mm",
            ),
        ] = wall_thickness * thickness_tolerance_minus_percent / 100.0

    with document_section(id="shape-tolerances", title="Shape, corner, and twist tolerances"):
        corner_radius_max: Annotated[
            float,
            symbol(
                id="R_c_max",
                glyph="R_{c,max}",
                description="Maximum external corner profile radius (3 t_nom for SHS/RHS)",
                unit="mm",
                comment="0 indicates not applicable (CHS/EHS)",
            ),
        ] = 3.0 * wall_thickness if profile_shape == 2 else 0.0

        concavity_convexity_tolerance: Annotated[
            float,
            symbol(
                id="e_cc",
                glyph="e_{cc}",
                description="Maximum face concavity/convexity (1% of governing side for SHS/RHS)",
                unit="mm",
                comment="0 indicates not applicable (CHS/EHS)",
            ),
        ] = 0.01 * max(outside_depth, outside_width) if profile_shape == 2 else 0.0

        out_of_roundness_percent: Annotated[
            float,
            symbol(
                id="e_ov",
                glyph="e_{ov}",
                description="Maximum out-of-roundness for CHS (D/t <= 100)",
                unit="%",
                comment="0 for SHS/RHS/EHS; CHS with D/t > 100 by agreement",
            ),
        ] = 2.0 if profile_shape == 1 else 0.0
        applicable(
            id="chs-out-of-roundness-slenderness",
            targets=("out_of_roundness_percent",),
            explanation=(
                "2% out-of-roundness tolerance applies to CHS (m_prof = 1) with "
                "H_nom / t_nom <= 100 (Table 2; CHS with D/t > 100 by agreement)"
            ),
            predicate=profile_shape == 1 and outside_depth / wall_thickness <= 100.0,
        )

        squareness_tolerance: Annotated[
            float,
            symbol(
                id="Delta_theta",
                glyph="Δ_{θ}",
                description="Permissible angular deviation of sides from 90 deg (SHS/RHS)",
                unit="deg",
                comment="90° ± 1° for SHS/RHS; 0 for CHS/EHS",
            ),
        ] = 1.0 if profile_shape == 2 else 0.0

        twist_tolerance: Annotated[
            float,
            symbol(
                id="V_tw",
                glyph="V_{tw}",
                description="Maximum twist over member length (2 mm + 0.5 mm/m; doubled for EHS H_nom < 250 mm)",
                unit="mm",
                comment="Table 2 footnote a doubles twist for EHS with H_nom < 250 mm; 0 for CHS",
            ),
        ] = (
            0.0
            if profile_shape == 1
            else 4.0 + 1.0 * (member_length / 1000.0)
            if profile_shape == 3 and outside_depth < 250.0
            else 2.0 + 0.5 * (member_length / 1000.0)
        )

    with document_section(id="straightness-and-mass", title="Straightness and mass tolerances"):
        straightness_ratio: Final[
            Annotated[
                float,
                symbol(
                    id="r_str",
                    glyph="r_{str}",
                    description="Maximum full-length straightness deviation ratio (0.20% L)",
                    unit="",
                ),
            ]
        ] = 0.002

        straightness_tolerance: Annotated[
            float,
            symbol(
                id="q_str",
                glyph="q_{str}",
                description="Maximum straightness deviation over full member length",
                unit="mm",
            ),
        ] = straightness_ratio * member_length

        local_straightness_limit: Final[
            Annotated[
                float,
                symbol(
                    id="q_loc",
                    glyph="q_{loc}",
                    description="Maximum local straightness deviation over any 1 m length",
                    unit="mm",
                ),
            ]
        ] = 3.0

        mass_tolerance_minus_percent: Final[
            Annotated[
                float,
                symbol(
                    id="delta_m_neg",
                    glyph="δ_{m,neg}",
                    description="Permissible lower individual-length mass deviation percentage",
                    unit="%",
                ),
            ]
        ] = 6.0

        mass_tolerance_plus_percent: Final[
            Annotated[
                float,
                symbol(
                    id="delta_m_pos",
                    glyph="δ_{m,pos}",
                    description="Permissible upper individual-length mass deviation percentage",
                    unit="%",
                ),
            ]
        ] = 8.0

        mass_tolerance_minus_limit: Annotated[
            float,
            symbol(
                id="Delta_m_neg",
                glyph="Δ_{m,neg}",
                description="Permissible lower mass deviation per unit length (-Δm_L)",
                unit="kg/m",
            ),
        ] = nominal_mass_per_metre * mass_tolerance_minus_percent / 100.0

        mass_tolerance_plus_limit: Annotated[
            float,
            symbol(
                id="Delta_m_pos",
                glyph="Δ_{m,pos}",
                description="Permissible upper mass deviation per unit length (+Δm_L)",
                unit="kg/m",
            ),
        ] = nominal_mass_per_metre * mass_tolerance_plus_percent / 100.0

    return {
        "major_dimension_tolerance": major_dimension_tolerance,
        "minor_dimension_tolerance": minor_dimension_tolerance,
        "thickness_tolerance_minus_percent": thickness_tolerance_minus_percent,
        "thickness_tolerance_minus": thickness_tolerance_minus,
        "corner_radius_max": corner_radius_max,
        "concavity_convexity_tolerance": concavity_convexity_tolerance,
        "out_of_roundness_percent": out_of_roundness_percent,
        "squareness_tolerance": squareness_tolerance,
        "twist_tolerance": twist_tolerance,
        "straightness_ratio": straightness_ratio,
        "straightness_tolerance": straightness_tolerance,
        "local_straightness_limit": local_straightness_limit,
        "mass_tolerance_minus_percent": mass_tolerance_minus_percent,
        "mass_tolerance_plus_percent": mass_tolerance_plus_percent,
        "mass_tolerance_minus_limit": mass_tolerance_minus_limit,
        "mass_tolerance_plus_limit": mass_tolerance_plus_limit,
    }
