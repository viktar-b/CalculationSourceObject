"""BS EN 10034:1993 dimensional, shape, straightness, and mass tolerances for structural steel I- and H-sections."""

from typing import Annotated, Final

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
    id="en1993-tolerances-en10034-ih",
    title="EN 10034:1993 I- and H-section rolling tolerances",
    metadata={
        "standard": "BS EN 10034:1993 Tables 1 & 2 / Cl. 5",
        "keyOutputs": [
            "tolerance_depth_allowance",
            "tolerance_width_allowance",
            "straightness_tolerance",
            "mass_tolerance_limit",
        ],
    },
)
@section(
    id="en10034-ih-tolerances",
    title="Structural steel I- and H-section rolling tolerances",
    root=True,
)
def calculate(
    section_depth: Annotated[
        float,
        symbol(glyph="h_{nom}", description="Nominal section depth", unit="mm"),
        bounds(ge=80.0, reason="BS EN 10034:1993 covers I- and H-sections with h >= 80 mm"),
    ] = 305.0,
    section_width: Annotated[
        float,
        symbol(glyph="b_{nom}", description="Nominal flange width", unit="mm"),
        bounds(gt=0.0),
    ] = 165.0,
    web_thickness: Annotated[
        float,
        symbol(glyph="t_{w}", description="Nominal web thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 7.5,
    flange_thickness: Annotated[
        float,
        symbol(glyph="t_{f}", description="Nominal flange thickness", unit="mm"),
        bounds(gt=0.0),
    ] = 12.0,
    member_length: Annotated[
        float,
        symbol(glyph="L_{mem}", description="Nominal member length", unit="mm"),
        bounds(gt=0.0),
    ] = 6000.0,
    nominal_mass_per_metre: Annotated[
        float,
        symbol(glyph="m_{L}", description="Nominal mass per unit length", unit="kg/m"),
        bounds(gt=0.0),
    ] = 46.0,
) -> CalculationResults:
    assert (
        2.0 * flange_thickness < section_depth
    ), "Twice the flange thickness must be less than nominal section depth (2 t_f < h_nom)"
    assert (
        web_thickness < section_width
    ), "Web thickness must be less than nominal flange width (t_w < b_nom)"
    assert (
        flange_thickness < 40.0 or section_width > 110.0
    ), "EN 10034 web off-centre for t_f >= 40 mm applies to flange widths b_nom > 110 mm"

    text(
        id="scope",
        content=(
            "- Applies to hot-rolled structural steel I- and H-sections (UB, UC, UBP, IPE, HE) per BS EN 10034:1993; excludes stainless steel and welded plate girders.\n"
            "- Depth h_{nom} is measured at the web centreline, web thickness t_{w} at mid-depth, and flange thickness t_{f} at quarter flange width (b_{nom} / 4).\n"
            "- Lower-bound deviations (Δ_{h,neg}, Δ_{b,neg}, Δ_{tf,neg}) are reported as positive magnitudes.\n"
            "- Detailing allowances combine positive rolling overgrowth with shape deviation (c_{h,tol} = Δ_{h,pos} + e_{sq} and c_{b,tol} = Δ_{b,pos} + e_{w})."
        ),
    )

    with document_section(id="dimensional-tolerances", title="Dimensional tolerances (Table 1)"):
        depth_tolerance_plus: Annotated[
            float,
            symbol(
                id="Delta_h_pos",
                glyph="Δ_{h,pos}",
                description="Permissible upper depth deviation (+Δh)",
                unit="mm",
            ),
        ] = (
            5.0
            if section_depth > 400.0
            else 4.0
            if section_depth > 180.0
            else 3.0
        )

        depth_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_h_neg",
                glyph="Δ_{h,neg}",
                description="Permissible lower depth deviation magnitude (-Δh)",
                unit="mm",
            ),
        ] = (
            5.0
            if section_depth > 700.0
            else 3.0
            if section_depth > 400.0
            else 2.0
        )

        width_tolerance_plus: Annotated[
            float,
            symbol(
                id="Delta_b_pos",
                glyph="Δ_{b,pos}",
                description="Permissible upper flange width deviation (+Δb)",
                unit="mm",
            ),
        ] = 6.0 if section_width > 325.0 else 4.0

        width_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_b_neg",
                glyph="Δ_{b,neg}",
                description="Permissible lower flange width deviation magnitude (-Δb)",
                unit="mm",
            ),
        ] = (
            5.0
            if section_width > 325.0
            else 4.0
            if section_width > 210.0
            else 2.0
            if section_width > 110.0
            else 1.0
        )

        web_thickness_tolerance: Annotated[
            float,
            symbol(
                id="Delta_tw",
                glyph="Δ_{tw}",
                description="Permissible symmetric web thickness deviation (±Δt_w)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            3.0
            if web_thickness >= 60.0
            else 2.5
            if web_thickness >= 40.0
            else 2.0
            if web_thickness >= 20.0
            else 1.5
            if web_thickness >= 10.0
            else 1.0
            if web_thickness >= 7.0
            else 0.7
        )

        flange_thickness_tolerance_plus: Annotated[
            float,
            symbol(
                id="Delta_tf_pos",
                glyph="Δ_{tf,pos}",
                description="Permissible upper flange thickness deviation (+Δt_f)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            4.0
            if flange_thickness >= 60.0
            else 3.0
            if flange_thickness >= 40.0
            else 2.5
            if flange_thickness >= 10.0
            else 2.0
            if flange_thickness >= 6.5
            else 1.5
        )

        flange_thickness_tolerance_minus: Annotated[
            float,
            symbol(
                id="Delta_tf_neg",
                glyph="Δ_{tf,neg}",
                description="Permissible lower flange thickness deviation magnitude (-Δt_f)",
                unit="mm",
                conditional="table",
            ),
        ] = (
            4.0
            if flange_thickness >= 60.0
            else 3.0
            if flange_thickness >= 40.0
            else 2.5
            if flange_thickness >= 30.0
            else 2.0
            if flange_thickness >= 20.0
            else 1.5
            if flange_thickness >= 10.0
            else 1.0
            if flange_thickness >= 6.5
            else 0.5
        )

    with document_section(
        id="shape-and-straightness",
        title="Shape and straightness tolerances (Tables 1 & 2)",
    ):
        out_of_squareness: Annotated[
            float,
            symbol(
                id="e_sq",
                glyph="e_{sq}",
                description="Maximum combined flange out-of-squareness (k + k')",
                unit="mm",
            ),
        ] = (
            min(0.02 * section_width, 6.5)
            if section_width > 110.0
            else 1.5
        )

        web_off_centre: Annotated[
            float,
            symbol(
                id="e_w",
                glyph="e_{w}",
                description="Maximum web off-centre deviation from flange centreline",
                unit="mm",
                conditional="table",
            ),
        ] = (
            8.0
            if flange_thickness >= 40.0 and section_width > 325.0
            else 5.0
            if flange_thickness >= 40.0
            else 5.0
            if section_width > 325.0
            else 3.5
            if section_width > 110.0
            else 2.5
        )

        straightness_ratio: Annotated[
            float,
            symbol(
                id="r_str",
                glyph="r_{str}",
                description="Maximum straightness deviation ratio (q / L) per Table 2",
                unit="",
            ),
        ] = (
            0.001
            if section_depth > 360.0
            else 0.0015
            if section_depth > 180.0
            else 0.003
        )

        straightness_tolerance: Annotated[
            float,
            symbol(
                id="q_str",
                glyph="q_{str}",
                description="Maximum straightness deviation over full member length",
                unit="mm",
                comment="Applies to both y-y and z-z axes (EN 10034 Table 2)",
            ),
        ] = straightness_ratio * member_length

    with document_section(
        id="mass-and-detailing",
        title="Mass tolerance and detailing clearances",
    ):
        mass_tolerance_percent: Final[
            Annotated[
                float,
                symbol(
                    id="delta_m",
                    glyph="δ_{m}",
                    description="Permissible symmetric mass deviation percentage (Cl. 5)",
                    unit="%",
                    comment="±4% on single piece or delivery batch",
                ),
            ]
        ] = 4.0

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
                description="Upper depth envelope detailing allowance (Δh_pos + e_sq)",
                unit="mm",
                comment="Envelope clearance for notches, end-plates, and cleats",
            ),
        ] = depth_tolerance_plus + out_of_squareness

        tolerance_width_allowance: Annotated[
            float,
            symbol(
                id="c_b_tol",
                glyph="c_{b,tol}",
                description="Flange width envelope detailing allowance (Δb_pos + e_w)",
                unit="mm",
                comment="Envelope clearance accounting for width overgrowth and web off-centre",
            ),
        ] = width_tolerance_plus + web_off_centre

    return {
        "depth_tolerance_plus": depth_tolerance_plus,
        "depth_tolerance_minus": depth_tolerance_minus,
        "width_tolerance_plus": width_tolerance_plus,
        "width_tolerance_minus": width_tolerance_minus,
        "web_thickness_tolerance": web_thickness_tolerance,
        "flange_thickness_tolerance_plus": flange_thickness_tolerance_plus,
        "flange_thickness_tolerance_minus": flange_thickness_tolerance_minus,
        "out_of_squareness": out_of_squareness,
        "web_off_centre": web_off_centre,
        "straightness_ratio": straightness_ratio,
        "straightness_tolerance": straightness_tolerance,
        "mass_tolerance_percent": mass_tolerance_percent,
        "mass_tolerance_limit": mass_tolerance_limit,
        "tolerance_depth_allowance": tolerance_depth_allowance,
        "tolerance_width_allowance": tolerance_width_allowance,
    }
