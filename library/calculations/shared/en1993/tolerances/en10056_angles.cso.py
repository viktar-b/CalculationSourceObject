"""BS EN 10056-2:1993 dimensional, shape, straightness, and mass tolerances for structural steel equal and unequal angles."""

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


@calculation(
    id="en1993-tolerances-en10056-angles",
    title="EN 10056-2:1993 equal and unequal angle rolling tolerances",
    metadata={
        "standard": "BS EN 10056-2:1993 Table 1 / Cl. 5",
        "keyOutputs": [
            "leg_length_tolerance_plus",
            "thickness_tolerance",
            "straightness_tolerance",
            "mass_tolerance_limit",
        ],
    },
)
@section(
    id="en10056-angle-tolerances",
    title="Structural steel equal and unequal leg angle tolerances",
    root=True,
)
def calculate(
    leg_depth: Annotated[
        float,
        symbol(glyph="h_{nom}", description="Nominal first leg length", unit="mm"),
        bounds(gt=0.0),
    ] = 100.0,
    leg_width: Annotated[
        float,
        symbol(
            glyph="b_{nom}",
            description="Nominal second leg length (equal to h_nom for equal angles)",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 100.0,
    leg_thickness: Annotated[
        float,
        symbol(glyph="t_{leg}", description="Nominal leg thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 10.0,
    member_length: Annotated[
        float,
        symbol(glyph="L_{mem}", description="Nominal bar length", unit="mm"),
        bounds(gt=0.0),
    ] = 6000.0,
    nominal_mass_per_metre: Annotated[
        float,
        symbol(glyph="m_{L}", description="Nominal mass per unit length", unit="kg/m"),
        bounds(gt=0.0),
    ] = 15.0,
) -> CalculationResults:
    assert (
        leg_thickness < leg_depth and leg_thickness < leg_width
    ), "Leg thickness must be strictly less than both nominal leg lengths (t_leg < h_nom and t_leg < b_nom)"

    text(
        id="scope",
        content=(
            "- Applies to hot-rolled carbon steel equal and unequal leg angles defined in BS EN 10056-1; excludes stainless steel angles.\n"
            "- Per BS EN 10056-2:1993 Table 1, the longer leg length a_{gov} governs tolerances on both leg lengths (Δ_{h}, Δ_{b}), out-of-squareness k_{sq}, and straightness q_{str}.\n"
            "- Local straightness limit q_{loc} applies over a 1500 mm gauge length for a_{gov} <= 150 mm, 2000 mm for 150 < a_{gov} <= 200 mm, and 3000 mm for a_{gov} > 200 mm."
        ),
    )

    with document_section(id="dimensional-tolerances", title="Dimensional tolerances (Table 1)"):
        governing_leg_length: Annotated[
            float,
            symbol(
                id="a_gov",
                glyph="a_{gov}",
                description="Governing (longer) nominal leg length",
                unit="mm",
            ),
        ] = max(leg_depth, leg_width)

        leg_length_tolerance_plus: Annotated[
            float,
            symbol(
                id="Delta_a_pos",
                glyph="Δ_{a,pos}",
                description="Permissible upper leg length deviation (+Δh, +Δb)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            6.0
            if governing_leg_length > 200.0
            else 4.0
            if governing_leg_length > 150.0
            else 3.0
            if governing_leg_length > 100.0
            else 2.0
            if governing_leg_length > 50.0
            else 1.0
        )

        leg_length_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_a_neg",
                glyph="Δ_{a,neg}",
                description="Permissible lower leg length deviation magnitude (-Δh, -Δb)",
                unit="mm",
            ),
        ] = (
            4.0
            if governing_leg_length > 150.0
            else 3.0
            if governing_leg_length > 100.0
            else 2.0
            if governing_leg_length > 50.0
            else 1.0
        )

        thickness_tolerance: Annotated[
            float,
            symbol(
                id="Delta_t",
                glyph="Δ_{t}",
                description="Permissible symmetric leg thickness deviation (±Δt)",
                unit="mm",
            ),
        ] = (
            1.2
            if leg_thickness > 15.0
            else 1.0
            if leg_thickness > 10.0
            else 0.75
            if leg_thickness > 5.0
            else 0.5
        )

    with document_section(id="shape-and-straightness", title="Shape and straightness tolerances"):
        out_of_squareness: Annotated[
            float,
            symbol(
                id="k_sq",
                glyph="k_{sq}",
                description="Maximum out-of-squareness deviation from 90 deg",
                unit="mm",
            ),
        ] = (
            3.0
            if governing_leg_length > 200.0
            else 2.0
            if governing_leg_length > 150.0
            else 1.5
            if governing_leg_length > 100.0
            else 1.0
        )

        straightness_ratio: Annotated[
            float,
            symbol(
                id="r_str",
                glyph="r_{str}",
                description="Maximum full-length straightness deviation ratio (q / L)",
                unit="",
            ),
        ] = (
            0.001
            if governing_leg_length > 200.0
            else 0.002
            if governing_leg_length > 150.0
            else 0.004
        )

        straightness_tolerance: Annotated[
            float,
            symbol(
                id="q_str",
                glyph="q_{str}",
                description="Maximum straightness deviation over full bar length",
                unit="mm",
            ),
        ] = straightness_ratio * member_length

        local_straightness_tolerance: Annotated[
            float,
            symbol(
                id="q_loc",
                glyph="q_{loc}",
                description="Maximum straightness deviation over reference part length",
                unit="mm",
            ),
        ] = 3.0 if governing_leg_length > 150.0 else 6.0

    with document_section(id="mass-tolerance", title="Mass tolerance (Cl. 5)"):
        mass_tolerance_percent: Annotated[
            float,
            symbol(
                id="delta_m",
                glyph="δ_{m}",
                description="Permissible symmetric mass deviation percentage",
                unit="%",
            ),
        ] = 4.0 if leg_thickness > 4.0 else 6.0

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
        "governing_leg_length": governing_leg_length,
        "leg_length_tolerance_plus": leg_length_tolerance_plus,
        "leg_length_tolerance_minus": leg_length_tolerance_minus,
        "thickness_tolerance": thickness_tolerance,
        "out_of_squareness": out_of_squareness,
        "straightness_ratio": straightness_ratio,
        "straightness_tolerance": straightness_tolerance,
        "local_straightness_tolerance": local_straightness_tolerance,
        "mass_tolerance_percent": mass_tolerance_percent,
        "mass_tolerance_limit": mass_tolerance_limit,
    }
