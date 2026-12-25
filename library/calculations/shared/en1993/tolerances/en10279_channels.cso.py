"""BS EN 10279:2000 dimensional, shape, straightness, and mass tolerances for hot-rolled steel channels."""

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
    id="en1993-tolerances-en10279-channels",
    title="EN 10279:2000 hot-rolled channel rolling tolerances",
    metadata={
        "standard": "BS EN 10279:2000 Tables 1–3 / Cl. 5",
        "keyOutputs": [
            "tolerance_depth_allowance",
            "width_tolerance",
            "straightness_major_tolerance",
            "mass_tolerance_limit",
        ],
    },
)
@section(
    id="en10279-channel-tolerances",
    title="Hot-rolled structural steel channel tolerances",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float,
        symbol(glyph="h_{nom}", description="Nominal channel depth", unit="mm"),
        bounds(gt=0.0),
    ] = 200.0,
    section_width: Annotated[
        float,
        symbol(glyph="b_{nom}", description="Nominal flange width", unit="mm"),
        bounds(gt=0.0),
    ] = 75.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Nominal web thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 8.5,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{f}", description="Nominal flange thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 12.5,
    member_length: Annotated[
        float,
        symbol(glyph="L_{mem}", description="Nominal member length", unit="mm"),
        bounds(gt=0.0),
    ] = 6000.0,
    nominal_mass_per_metre: Annotated[
        float,
        symbol(glyph="m_{L}", description="Nominal mass per unit length", unit="kg/m"),
        bounds(gt=0.0),
    ] = 23.4,
) -> CalculationResults:
    assert (
        2.0 * flange_thickness < section_depth
    ), "Twice the flange thickness must be less than nominal channel depth (2 t_f < h_nom)"
    assert (
        web_thickness < section_width
    ), "Web thickness must be less than nominal flange width (t_w < b_nom)"

    text(
        id="scope",
        content=(
            "- Applies to hot-rolled taper-flange (UPN) and parallel-flange (PFC, UPE) carbon steel channels per BS EN 10279:2000; excludes stainless steel and cold-formed channels.\n"
            "- Flange thickness t_{f} is measured at mid-flange (b_{nom} / 2) with a minus-only tolerance Δ_{tf,neg} (positive deviation is governed by the mass tolerance).\n"
            "- Straightness tolerances follow EN 1993 member axes: q_{str,y} for major-axis (web-plane) camber and q_{str,z} for minor-axis (sideways) sweep."
        ),
    )

    with document_section(id="dimensional-tolerances", title="Dimensional tolerances"):
        depth_tolerance: Annotated[
            float,
            symbol(
                id="Delta_h",
                glyph="Δ_{h}",
                description="Permissible symmetric depth deviation (±Δh)",
                unit="mm",
            ),
        ] = (
            4.0
            if section_depth > 400.0
            else 3.0
            if section_depth > 200.0
            else 2.0
            if section_depth > 65.0
            else 1.5
        )

        width_tolerance: Annotated[
            float,
            symbol(
                id="Delta_b",
                glyph="Δ_{b}",
                description="Permissible symmetric flange width deviation (±Δb)",
                unit="mm",
            ),
        ] = (
            3.0
            if section_width > 125.0
            else 2.5
            if section_width > 100.0
            else 2.0
            if section_width > 50.0
            else 1.5
        )

        web_thickness_tolerance: Annotated[
            float,
            symbol(
                id="Delta_tw",
                glyph="Δ_{tw}",
                description="Permissible symmetric web thickness deviation (±Δt_w)",
                unit="mm",
            ),
        ] = (
            1.0
            if web_thickness >= 15.0
            else 0.7
            if web_thickness >= 10.0
            else 0.5
        )

        flange_thickness_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_tf_neg",
                glyph="Δ_{tf,neg}",
                description="Permissible lower flange thickness deviation magnitude (-Δt_f)",
                unit="mm",
                comment="Positive deviation limited by mass tolerance",
            ),
        ] = (
            1.5
            if flange_thickness > 15.0
            else 1.0
            if flange_thickness > 10.0
            else 0.5
        )

    with document_section(id="shape-and-straightness", title="Shape and straightness tolerances"):
        out_of_squareness: Annotated[
            float,
            symbol(
                id="e_sq",
                glyph="e_{sq}",
                description="Maximum combined flange out-of-squareness (k + k_1)",
                unit="mm",
            ),
        ] = 0.025 * section_width if section_width > 100.0 else 2.0

        straightness_major_ratio: Annotated[
            float,
            symbol(
                id="r_str_y",
                glyph="r_{str,y}",
                description="Major-axis (web-plane) straightness deviation ratio",
                unit="",
            ),
        ] = (
            0.0015
            if section_depth > 300.0
            else 0.002
            if section_depth > 150.0
            else 0.003
        )

        straightness_major_tolerance: Annotated[
            float,
            symbol(
                id="q_str_y",
                glyph="q_{str,y}",
                description="Maximum major-axis (web-plane) straightness deviation",
                unit="mm",
            ),
        ] = straightness_major_ratio * member_length

        straightness_minor_ratio: Annotated[
            float,
            symbol(
                id="r_str_z",
                glyph="r_{str,z}",
                description="Minor-axis (sideways) straightness deviation ratio",
                unit="",
            ),
        ] = (
            0.002
            if section_depth > 300.0
            else 0.003
            if section_depth > 150.0
            else 0.005
        )

        straightness_minor_tolerance: Annotated[
            float,
            symbol(
                id="q_str_z",
                glyph="q_{str,z}",
                description="Maximum minor-axis (sideways) straightness deviation",
                unit="mm",
            ),
        ] = straightness_minor_ratio * member_length

    with document_section(id="mass-and-detailing", title="Mass tolerance and detailing clearance"):
        mass_tolerance_percent: Annotated[
            float,
            symbol(
                id="delta_m",
                glyph="δ_{m}",
                description="Permissible symmetric individual-piece mass deviation percentage",
                unit="%",
            ),
        ] = 4.0 if section_depth > 125.0 else 6.0

        mass_tolerance_limit: Annotated[
            float,
            symbol(
                id="Delta_m",
                glyph="Δ_{m}",
                description="Permissible mass deviation per unit length (±Δm_L)",
                unit="kg/m",
            ),
        ] = nominal_mass_per_metre * mass_tolerance_percent / 100.0

        tolerance_depth_allowance: Annotated[
            float,
            symbol(
                id="c_h_tol",
                glyph="c_{h,tol}",
                description="Upper depth envelope detailing allowance (Δh + e_sq)",
                unit="mm",
            ),
        ] = depth_tolerance + out_of_squareness

    return {
        "depth_tolerance": depth_tolerance,
        "width_tolerance": width_tolerance,
        "web_thickness_tolerance": web_thickness_tolerance,
        "flange_thickness_tolerance_minus": flange_thickness_tolerance_minus,
        "out_of_squareness": out_of_squareness,
        "straightness_major_ratio": straightness_major_ratio,
        "straightness_major_tolerance": straightness_major_tolerance,
        "straightness_minor_ratio": straightness_minor_ratio,
        "straightness_minor_tolerance": straightness_minor_tolerance,
        "mass_tolerance_percent": mass_tolerance_percent,
        "mass_tolerance_limit": mass_tolerance_limit,
        "tolerance_depth_allowance": tolerance_depth_allowance,
    }
