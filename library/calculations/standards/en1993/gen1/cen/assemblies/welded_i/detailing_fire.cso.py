"""Detailing clearances and EN 1993-1-2 fire section factors for doubly symmetric welded I-sections."""

import math
from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.critical_temperature import (
    calculate as fire_critical_temperature,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.section_factor import (
    calculate as fire_section_factor,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.welded_i.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-detailing-fire",
    title="EN 1993: Welded I-section detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1",
        "keyOutputs": [
            "notch_width",
            "notch_depth",
            "section_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing clearances and fire properties", root=True)
def calculate(
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness."
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive."
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness."
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Doubly symmetric welded I-section with 45° fillet welds, flat web depth c_w, "
            "and flat flange outstand c_f."
        ),
        alt=(
            "Schematic welded I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, fillet weld throat a_w, flat web depth c_w, "
            "flat flange outstand c_f, and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Welded plate-girder notch depth n_{det} clears the flange plate plus 45° fillet weld leg sqrt(2) a_{w}; notch width N_{det} adds a 10 mm plate fabrication allowance.\n"
            "- Shadow factor k_{sh} applies the EN 1993-1-2 Cl. 4.2.5.1 nominal-fire I-section factor 0.9 [A_{m}/V]_{b} / [A_{m}/V]."
        ),
    )

    fabrication_width_allowance: Final[
        Annotated[
            float,
            symbol(
                id="c_fab",
                glyph="c_{fab}",
                description="Fabrication notch width clearance allowance for welded plate flanges",
                unit="mm",
            ),
        ]
    ] = 10.0

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
    )

    with document_section(id="detailing", title="Fabrication detailing dimensions"):
        web_centre_clearance: Annotated[
            int,
            symbol(
                id="C_det",
                glyph="C_{det}",
                description="Web-centre clearance for incoming notched members (t_w / 2 + 2 mm, rounded up)",
                unit="mm",
            ),
        ] = math.ceil(web_thickness / 2.0 + 2.0)

        notch_width: Annotated[
            int,
            symbol(
                id="N_det",
                glyph="N_{det}",
                description="Minimum notch width from web face including fabrication allowance (rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil(
            (0.5 * (section_width - web_thickness) + fabrication_width_allowance) / 2.0
        )

        notch_depth: Annotated[
            int,
            symbol(
                id="n_det",
                glyph="n_{det}",
                description="Minimum notch depth clearing flange and 45° fillet weld leg (t_f + sqrt(2) a_w, rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil((flange_thickness + math.sqrt(2.0) * weld_throat) / 2.0)

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer three-plate perimeter",
                unit="mm",
            ),
        ] = 1000.0 * profile["surface_area_per_metre"]

    fire_factor = fire_section_factor(
        area=profile["area"],
        full_perimeter=full_perimeter,
        width=section_width,
        depth=section_depth,
        exposure_sides=exposure_sides,
        protection_type=protection_type,
    )

    fire_critical = fire_critical_temperature(
        utilization_degree=utilization_degree,
        profile_section_factor=fire_factor["profile_section_factor"],
        box_section_factor=fire_factor["box_section_factor"],
        shadow_section_type=1,
    )

    with document_section(
        id="fire-section-factors",
        title="Canonical fire section factors (EN 1993-1-2 Tables 4.2 & 4.3)",
    ):
        section_factor_4_profile: Annotated[
            float,
            symbol(
                id="A_m_V_4p",
                glyph="[A_{m}/V]_{4,p}",
                description="4-sided unprotected / contour-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * full_perimeter / profile["area"]

        section_factor_3_profile: Annotated[
            float,
            symbol(
                id="A_m_V_3p",
                glyph="[A_{m}/V]_{3,p}",
                description="3-sided unprotected / contour-encased section factor (top flange shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (full_perimeter - section_width) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided box-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * 2.0 * (section_width + section_depth) / profile["area"]

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided box-encased section factor (top flange shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (2.0 * section_depth + section_width) / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "web_clear_depth": profile["web_clear_depth"],
        "flange_outstand_width": profile["flange_outstand_width"],
        "web_centre_clearance": web_centre_clearance,
        "notch_width": notch_width,
        "notch_depth": notch_depth,
        "full_perimeter": full_perimeter,
        "section_factor_4_profile": section_factor_4_profile,
        "section_factor_3_profile": section_factor_3_profile,
        "section_factor_4_box": section_factor_4_box,
        "section_factor_3_box": section_factor_3_box,
        "profile_section_factor": fire_factor["profile_section_factor"],
        "box_section_factor": fire_factor["box_section_factor"],
        "section_factor": fire_factor["section_factor"],
        "shadow_factor": fire_critical["shadow_factor"],
        "effective_section_factor": fire_critical["effective_section_factor"],
        "critical_temperature": fire_critical["critical_temperature"],
        "yield_reduction_at_critical": fire_critical["yield_reduction_at_critical"],
    }
