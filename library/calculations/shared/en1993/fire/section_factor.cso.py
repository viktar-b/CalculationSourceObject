"""EN 1993-1-2 fire section factors for unprotected and box-encased steel members."""

from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol, text

from .types import FireExposureSides, FireProtectionType


@calculation(
    id="en1993-fire-section-factor",
    title="EN 1993-1-2 fire section factor A_m/V",
    metadata={
        "standard": "BS EN 1993-1-2:2005 Tables 4.2 & 4.3",
        "keyOutputs": [
            "exposed_perimeter",
            "exposed_surface_area",
            "box_section_factor",
            "section_factor",
        ],
    },
)
@section(id="fire-section-factor", title="Fire section factor", root=True)
def calculate(
    area: Annotated[
        float,
        symbol(
            glyph="A_{sec}",
            description="Cross-sectional area of steel member",
            unit="mm^2",
        ),
        bounds(gt=0.0),
    ] = 5380.0,
    full_perimeter: Annotated[
        float,
        symbol(
            glyph="P_{sec}",
            description="Full outer perimeter of steel cross-section",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 1160.0,
    width: Annotated[
        float,
        symbol(
            glyph="b_{sec}",
            description="Top flange width / enclosing box width",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 150.0,
    depth: Annotated[
        float,
        symbol(
            glyph="h_{sec}",
            description="Overall section depth / enclosing box depth",
            unit="mm",
        ),
        bounds(gt=0.0),
    ] = 300.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
) -> CalculationResults:
    assert (
        full_perimeter > width
    ), "Full section perimeter must exceed top-flange width (P_sec > b_sec)"
    assert (
        area <= width * depth
    ), "Cross-sectional area cannot exceed enclosing box area (A_sec <= b_sec * h_sec)"

    text(
        id="scope",
        content=(
            "- 3-sided exposure assumes the top face of width b_{sec} is shielded by a concrete slab.\n"
            "- Contour-encased uniform-thickness fire protection uses the unprotected profile exposure mode (A_p/V = A_m/V).\n"
            "- Box section factor [A_m/V]_b is reported directly for downstream Cl. 4.2.5.1 shadow-factor (k_{sh}) evaluation.\n"
            "- Excludes protection clearance thickness and steel temperature heating."
        ),
    )

    profile_exposed_perimeter: Annotated[
        float,
        symbol(
            id="P_exp_p",
            glyph="P_{exp,p}",
            description="Fire-exposed profile perimeter",
            unit="mm",
            comment="Table 4.2 unprotected / contour-encased branch",
        ),
    ] = full_perimeter if exposure_sides == 4 else full_perimeter - width

    box_exposed_perimeter: Annotated[
        float,
        symbol(
            id="P_exp_b",
            glyph="P_{exp,b}",
            description="Fire-exposed enclosing box perimeter",
            unit="mm",
            comment="Table 4.3 hollow box encasement branch",
        ),
    ] = 2.0 * (width + depth) if exposure_sides == 4 else 2.0 * depth + width

    exposed_perimeter: Annotated[
        float,
        symbol(
            id="P_exp",
            glyph="P_{exp}",
            description="Selected fire-exposed perimeter",
            unit="mm",
        ),
    ] = (
        profile_exposed_perimeter
        if protection_type == 1
        else box_exposed_perimeter
    )

    exposed_surface_area: Annotated[
        float,
        symbol(
            id="A_m_exp",
            glyph="A_{m,exp}",
            description="Fire-exposed surface area per unit length",
            unit="m^2/m",
        ),
    ] = exposed_perimeter / 1000.0

    profile_section_factor: Annotated[
        float,
        symbol(
            id="A_m_V_p",
            glyph='[A_{m}/V]_{"prof"}',
            description="Unprotected profile section factor",
            unit="m^-1",
            comment="EN 1993-1-2 Table 4.2; factor 1000 converts mm^-1 to m^-1",
        ),
    ] = 1000.0 * profile_exposed_perimeter / area

    box_section_factor: Annotated[
        float,
        symbol(
            id="A_m_V_b",
            glyph="[A_{m}/V]_{b}",
            description="Box-encased section factor",
            unit="m^-1",
            comment="EN 1993-1-2 Table 4.3 / Cl. 4.2.5.1; factor 1000 converts mm^-1 to m^-1",
        ),
    ] = 1000.0 * box_exposed_perimeter / area

    section_factor: Annotated[
        float,
        symbol(
            id="A_m_V",
            glyph="A_{m}/V",
            description="Selected fire section factor (A_m/V or A_p/V)",
            unit="m^-1",
        ),
    ] = (
        profile_section_factor
        if protection_type == 1
        else box_section_factor
    )

    return {
        "exposed_perimeter": exposed_perimeter,
        "exposed_surface_area": exposed_surface_area,
        "box_section_factor": box_section_factor,
        "section_factor": section_factor,
    }
