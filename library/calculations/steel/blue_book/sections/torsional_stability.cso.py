"""Guarded torsional and buckling stability parameters for rolled open sections."""

import math
from typing import Annotated

from cso_python import CalculationResults, bounds, calculation, section, symbol


@calculation(
    id="blue-book-open-section-torsional-stability",
    title="Blue Book: Open-section torsional stability parameters",
    metadata={
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="stability-parameters", title="Torsional stability parameters", root=True)
def open_section_stability(
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2"),
        bounds(gt=0),
    ] = 210000.0,
    shear_modulus: Annotated[
        float,
        symbol(glyph="G_{t}", description="Shear modulus", unit="N/mm^2"),
        bounds(gt=0),
    ] = 81000.0,
    cross_section_area: Annotated[
        float,
        symbol(glyph="A_{t}", description="Total cross-sectional area", unit="mm^2"),
        bounds(gt=0),
    ] = 1000.0,
    warping_constant: Annotated[
        float,
        symbol(glyph="I_{w}", description="Warping constant", unit="mm^6"),
        bounds(
            gt=0,
            reason="Requires I_w > 0 within the thin-walled rolled-section warping domain",
        ),
    ] = 1.0e9,
    torsional_constant: Annotated[
        float,
        symbol(glyph="I_{T}", description="Torsional constant", unit="mm^4"),
        bounds(
            gt=0,
            reason="Requires I_T > 0 within the El Darwish-Johnston rolled-section regression domain",
        ),
    ] = 1.0e4,
    second_moment_of_area_about_minor_axis: Annotated[
        float,
        symbol(
            glyph="I_{zz}",
            description="Second moment of area about minor axis",
            unit="mm^4",
        ),
        bounds(gt=0),
    ] = 1.0e6,
    plastic_section_modulus_about_major_axis: Annotated[
        float,
        symbol(
            glyph="Z_{yy}",
            description="Plastic section modulus about major axis",
            unit="mm^3",
        ),
        bounds(gt=0),
    ] = 1.0e5,
    buckling_geometric_coefficient: Annotated[
        float,
        symbol(
            glyph="g_{sec}",
            description="Buckling geometric coefficient",
            unit="",
        ),
        bounds(ge=0),
    ] = 0.9,
) -> CalculationResults:
    torsional_index: Annotated[
        float,
        symbol(
            id="X",
            glyph="X",
            description="Torsional index",
            unit="",
            comment="Not used for LTB about y-y when I_zz ≥ I_yy.",
        ),
    ] = math.sqrt(
        math.pi**2
        * young_modulus
        * cross_section_area
        * warping_constant
        / (
            20
            * shear_modulus
            * torsional_constant
            * second_moment_of_area_about_minor_axis
        )
    )

    buckling_parameter: Annotated[
        float,
        symbol(
            id="U",
            glyph="U",
            description="Buckling parameter",
            unit="",
            comment="Equals 0 when I_zz ≥ I_yy (LTB about y-y is inapplicable).",
        ),
    ] = (
        plastic_section_modulus_about_major_axis
        * buckling_geometric_coefficient
        / cross_section_area
    ) ** 0.5 * (
        second_moment_of_area_about_minor_axis / warping_constant
    ) ** 0.25

    return {
        "torsional_index": torsional_index,
        "buckling_parameter": buckling_parameter,
    }


@calculation(
    id="blue-book-tee-torsional-index",
    title="Blue Book: Structural tee torsional index",
    metadata={
        "standard": "BS EN 1993-1-1 / SCI P363",
    },
)
@section(id="tee-stability", title="Torsional index", root=True)
def tee_torsional_index(
    cross_section_area: Annotated[
        float,
        symbol(glyph="A_{t}", description="Section area", unit="mm^2"),
        bounds(gt=0),
    ] = 1000.0,
    shear_centre_to_toe_depth: Annotated[
        float,
        symbol(
            glyph="h_{s}",
            description="Distance from flange shear centre (mid-plane) to web toe",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 100.0,
    torsional_constant: Annotated[
        float,
        symbol(glyph="I_{T}", description="Torsional constant", unit="mm^4"),
        bounds(
            gt=0,
            reason="Requires I_T > 0 within the El Darwish-Johnston rolled-section regression domain",
        ),
    ] = 1.0e4,
) -> CalculationResults:
    torsional_index: Annotated[
        float,
        symbol(
            id="X_t",
            glyph="X_{t}",
            description="Torsional index",
            unit="",
            comment="Not used for LTB about y-y when I_zz ≥ I_yy (e.g. shallow tees split from H-sections).",
        ),
    ] = (
        0.566
        * shear_centre_to_toe_depth
        * math.sqrt(cross_section_area / torsional_constant)
    )

    return {
        "torsional_index": torsional_index,
    }
