"""BS EN 10219-2 dimensional, shape, external corner profile, straightness, twist, and mass tolerances for cold-formed structural hollow sections."""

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

from .types import ColdFormedHollowProfile


@calculation(
    id="en1993-tolerances-en10219-hollow",
    title="EN 10219-2 cold-formed hollow section tolerances",
    metadata={
        "standard": "BS EN 10219-2:2006 / :2019 Tables 2 & 3",
        "keyOutputs": [
            "major_dimension_tolerance",
            "thickness_tolerance",
            "straightness_tolerance",
            "mass_tolerance_limit",
        ],
    },
)
@section(
    id="en10219-hollow-tolerances",
    title="Cold-formed welded structural hollow section tolerances",
    root=True,
)
def calculate(
    profile_shape: ColdFormedHollowProfile = 2,
    outside_depth: Annotated[
        float,
        symbol(
            glyph="H_{nom}",
            description="Nominal outside depth or diameter (D for CHS, H for SHS/RHS)",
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
        bounds(gt=0.0, le=40.0, reason="BS EN 10219-2 covers wall thicknesses t <= 40 mm"),
    ] = 8.0,
    member_length: Annotated[
        float,
        symbol(glyph="L_{mem}", description="Nominal member length", unit="mm"),
        bounds(gt=0.0),
    ] = 6000.0,
    nominal_mass_per_metre: Annotated[
        float,
        symbol(glyph="m_{L}", description="Nominal mass per unit length", unit="kg/m"),
        bounds(gt=0.0),
    ] = 34.4,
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
            "- Applies to cold-formed welded structural hollow sections (CHS, SHS, RHS) per BS EN 10219-2.\n"
            "- SHS/RHS outside dimensions step by side length (< 100 mm: ±1% min 0.5 mm; 100 to 200 mm: ±0.8%; > 200 mm: ±0.6%); CHS uses ±1% clamped to [0.5, 10] mm.\n"
            "- Profile-specific items (external corner profile c_{1}/c_{2}, concavity/convexity, squareness, twist, out-of-roundness) report 0 when not applicable to the chosen shape."
        ),
    )

    with document_section(id="dimensional-tolerances", title="Outside dimension and wall thickness tolerances"):
        major_dimension_ratio: Annotated[
            float,
            symbol(
                id="r_H_tol",
                glyph="r_{H,tol}",
                description="Outside depth/diameter percentage tolerance factor",
                unit="",
            ),
        ] = (
            0.01
            if profile_shape == 1
            else 0.006
            if outside_depth > 200.0
            else 0.008
            if outside_depth >= 100.0
            else 0.01
        )

        major_dimension_tolerance: Annotated[
            float,
            symbol(
                id="Delta_H",
                glyph="Δ_{H}",
                description="Permissible symmetric outside depth/diameter deviation (±ΔH)",
                unit="mm",
            ),
        ] = (
            min(max(major_dimension_ratio * outside_depth, 0.5), 10.0)
            if profile_shape == 1
            else max(major_dimension_ratio * outside_depth, 0.5)
            if outside_depth < 100.0
            else major_dimension_ratio * outside_depth
        )

        minor_dimension_ratio: Annotated[
            float,
            symbol(
                id="r_B_tol",
                glyph="r_{B,tol}",
                description="Outside width percentage tolerance factor",
                unit="",
            ),
        ] = (
            0.01
            if profile_shape == 1
            else 0.006
            if outside_width > 200.0
            else 0.008
            if outside_width >= 100.0
            else 0.01
        )

        minor_dimension_tolerance: Annotated[
            float,
            symbol(
                id="Delta_B",
                glyph="Δ_{B}",
                description="Permissible symmetric outside width deviation (±ΔB)",
                unit="mm",
            ),
        ] = (
            min(max(minor_dimension_ratio * outside_width, 0.5), 10.0)
            if profile_shape == 1
            else max(minor_dimension_ratio * outside_width, 0.5)
            if outside_width < 100.0
            else minor_dimension_ratio * outside_width
        )

        thickness_tolerance: Annotated[
            float,
            symbol(
                id="Delta_t",
                glyph="Δ_{t}",
                description="Permissible symmetric wall thickness deviation (±Δt)",
                unit="mm",
                comment="±10% (max ±2 mm) for CHS D > 406.4 mm; ±10% (t <= 5 mm) or ±0.5 mm (t > 5 mm) otherwise",
            ),
        ] = (
            min(0.10 * wall_thickness, 2.0)
            if profile_shape == 1 and outside_depth > 406.4
            else 0.5
            if wall_thickness > 5.0
            else 0.10 * wall_thickness
        )

    with document_section(id="shape-tolerances", title="External corner profile, shape, and twist tolerances"):
        corner_profile_min: Annotated[
            float,
            symbol(
                id="c_min",
                glyph="c_{min}",
                description="Minimum external corner profile length c_1 / c_2 (SHS/RHS)",
                unit="mm",
                comment="0 indicates not applicable (CHS)",
            ),
        ] = (
            0.0
            if profile_shape == 1
            else 2.4 * wall_thickness
            if wall_thickness > 10.0
            else 2.0 * wall_thickness
            if wall_thickness > 6.0
            else 1.6 * wall_thickness
        )

        corner_profile_max: Annotated[
            float,
            symbol(
                id="c_max",
                glyph="c_{max}",
                description="Maximum external corner profile length c_1 / c_2 (SHS/RHS)",
                unit="mm",
                comment="0 indicates not applicable (CHS)",
            ),
        ] = (
            0.0
            if profile_shape == 1
            else 3.6 * wall_thickness
            if wall_thickness > 10.0
            else 3.0 * wall_thickness
            if wall_thickness > 6.0
            else 2.4 * wall_thickness
        )

        concavity_convexity_tolerance: Annotated[
            float,
            symbol(
                id="e_cc",
                glyph="e_{cc}",
                description="Maximum face concavity/convexity (0.8% of governing side, min 0.5 mm)",
                unit="mm",
                comment="0 indicates not applicable (CHS)",
            ),
        ] = (
            max(0.008 * max(outside_depth, outside_width), 0.5)
            if profile_shape == 2
            else 0.0
        )

        out_of_roundness_percent: Annotated[
            float,
            symbol(
                id="e_ov",
                glyph="e_{ov}",
                description="Maximum out-of-roundness for CHS (D/t <= 100)",
                unit="%",
                comment="0 for SHS/RHS; CHS with D/t > 100 by agreement",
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
                comment="90° ± 1° for SHS/RHS; 0 for CHS",
            ),
        ] = 1.0 if profile_shape == 2 else 0.0

        twist_tolerance: Annotated[
            float,
            symbol(
                id="V_tw",
                glyph="V_{tw}",
                description="Maximum twist over member length (2 mm + 0.5 mm/m)",
                unit="mm",
                comment="Applies to SHS/RHS; 0 for CHS",
            ),
        ] = 2.0 + 0.5 * (member_length / 1000.0) if profile_shape == 2 else 0.0

    with document_section(id="straightness-and-mass", title="Straightness and mass tolerances"):
        straightness_ratio: Annotated[
            float,
            symbol(
                id="r_str",
                glyph="r_{str}",
                description="Maximum full-length straightness deviation ratio (q / L)",
                unit="",
            ),
        ] = 0.002 if profile_shape == 1 else 0.0015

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

        mass_tolerance_percent: Final[
            Annotated[
                float,
                symbol(
                    id="delta_m",
                    glyph="δ_{m}",
                    description="Permissible symmetric individual-length mass deviation percentage",
                    unit="%",
                ),
            ]
        ] = 6.0

        mass_tolerance_limit: Annotated[
            float,
            symbol(
                id="Delta_m",
                glyph="Δ_{m}",
                description="Permissible mass deviation per unit length (±Δm_L)",
                unit="kg/m",
            ),
        ] = nominal_mass_per_metre * mass_tolerance_percent / 100.0

    return {
        "major_dimension_ratio": major_dimension_ratio,
        "major_dimension_tolerance": major_dimension_tolerance,
        "minor_dimension_ratio": minor_dimension_ratio,
        "minor_dimension_tolerance": minor_dimension_tolerance,
        "thickness_tolerance": thickness_tolerance,
        "corner_profile_min": corner_profile_min,
        "corner_profile_max": corner_profile_max,
        "concavity_convexity_tolerance": concavity_convexity_tolerance,
        "out_of_roundness_percent": out_of_roundness_percent,
        "squareness_tolerance": squareness_tolerance,
        "twist_tolerance": twist_tolerance,
        "straightness_ratio": straightness_ratio,
        "straightness_tolerance": straightness_tolerance,
        "local_straightness_limit": local_straightness_limit,
        "mass_tolerance_percent": mass_tolerance_percent,
        "mass_tolerance_limit": mass_tolerance_limit,
    }
