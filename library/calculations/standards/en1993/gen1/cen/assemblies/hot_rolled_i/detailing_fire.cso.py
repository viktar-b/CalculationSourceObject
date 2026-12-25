"""Detailing clearances and EN 1993-1-2 fire section factors for hot-rolled I- and H-sections."""

import math
from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    bounds,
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
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10034_i_h import (
    calculate as en10034_tolerances,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-hot-formed-i-detailing-fire",
    title="EN 1993: Hot-rolled I-section detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1 / EN 10034:1993",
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
    section_depth: Annotated[
        float,
        symbol(glyph="h_{t}", description="Overall section depth", unit="mm"),
        bounds(ge=80.0, reason="EN 10034:1993 covers I- and H-sections with h >= 80 mm"),
    ] = 457.0,
    section_width: SectionWidth = 191.0,
    web_thickness: WebThickness = 8.5,
    flange_thickness: FlangeThickness = 12.7,
    root_radius: RootRadius = 10.2,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert section_depth > 2.0 * (flange_thickness + root_radius), (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + 2.0 * root_radius, (
        "Section width must exceed web thickness plus twice the root radius."
    )
    assert flange_thickness < 40.0 or section_width > 110.0, (
        "EN 10034 web off-centre for t_f >= 40 mm applies to flange widths b_t > 110 mm."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Hot-rolled I- or H-section with depth h_t, width b_t, web thickness t_w, "
            "flange thickness t_f, root radius r_t, and clear web depth d_t."
        ),
        alt=(
            "Schematic hot-rolled I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, root radius r_t, depth between fillets d_t, "
            "and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Notch clearances C_{det}, N_{det}, and n_{det} round nominal geometry plus EN 10034 rolling and fabrication allowances (c_{N,det} >= 10 mm) up for detailing (C_{det} to 1 mm; N_{det} and n_{det} to 2 mm).\n"
            "- Shadow factor k_{sh} uses the EN 1993-1-2 Cl. 4.2.5.1 nominal-fire I-section factor 0.9 [A_{m}/V]_{b} / [A_{m}/V] for the selected exposure mode."
        ),
    )

    reference_member_length: Final[
        Annotated[
            float,
            symbol(
                id="L_ref",
                glyph="L_{ref}",
                description="Reference member length for EN 10034 tolerance evaluation",
                unit="mm",
            ),
        ]
    ] = 6000.0

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )

    tolerances = en10034_tolerances(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        member_length=reference_member_length,
        nominal_mass_per_metre=profile["mass_per_metre"],
    )

    with document_section(id="detailing", title="Fabrication detailing dimensions"):
        flange_outstand_flat: Annotated[
            float,
            symbol(
                id="c_f_det",
                glyph="c_{f,det}",
                description="Flat flange outstand width clear of root fillet",
                unit="mm",
            ),
        ] = 0.5 * (section_width - web_thickness) - root_radius

        web_centre_clearance: Annotated[
            int,
            symbol(
                id="C_det",
                glyph="C_{det}",
                description="Web-centre clearance for incoming notched members (t_w / 2 + 2 mm, rounded up)",
                unit="mm",
            ),
        ] = math.ceil(web_thickness / 2.0 + 2.0)

        notch_width_allowance: Annotated[
            float,
            symbol(
                id="c_N_det",
                glyph="c_{N,det}",
                description="Notch width clearance combining EN 10034 width allowance and fabrication/erection clearance (min. 10 mm)",
                unit="mm",
            ),
        ] = max(tolerances["tolerance_width_allowance"] + 2.5, 10.0)

        notch_width: Annotated[
            int,
            symbol(
                id="N_det",
                glyph="N_{det}",
                description="Minimum notch width from web face (rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil(
            (0.5 * (section_width - web_thickness) + notch_width_allowance) / 2.0
        )

        notch_depth: Annotated[
            int,
            symbol(
                id="n_det",
                glyph="n_{det}",
                description="Minimum notch depth clearing flange and root fillet (t_f + r_t, rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil((flange_thickness + root_radius) / 2.0)

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer cross-section perimeter",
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
        "depth_between_fillets": profile["depth_between_fillets"],
        "flange_outstand_flat": flange_outstand_flat,
        "web_centre_clearance": web_centre_clearance,
        "notch_width": notch_width,
        "notch_depth": notch_depth,
        "tolerance_width_allowance": tolerances["tolerance_width_allowance"],
        "tolerance_depth_allowance": tolerances["tolerance_depth_allowance"],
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
