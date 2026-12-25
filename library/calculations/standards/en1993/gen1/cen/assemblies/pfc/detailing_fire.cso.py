"""Detailing clearances and EN 1993-1-2 fire section factors for parallel flange channels (PFC)."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10279_channels import (
    calculate as en10279_tolerances,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.properties import (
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
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-detailing-fire",
    title="EN 1993: Parallel flange channel detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1 / EN 10279:2000",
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
    section_depth: SectionDepth = 300.0,
    section_width: SectionWidth = 90.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 15.5,
    root_radius: RootRadius = 12.0,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius."
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel (PFC) with depth h_t, width b_t, web thickness t_w, "
            "flange thickness t_f, root radius r_t, and clear depth between fillets d_t."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C, shear centre S, and principal axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Channel detailing clearance C_{det} is measured from the outer back of the web, whereas notch width N_{det} is measured from the inner web face incorporating EN 10279 width tolerance Δ_{b} and fabrication clearance (c_{N,det} >= 6 mm).\n"
            "- Shadow factor k_{sh} applies the EN 1993-1-2 Cl. 4.2.5.1 non-I-section formula [A_{m}/V]_{b} / [A_{m}/V]."
        ),
    )

    reference_member_length: Final[
        Annotated[
            float,
            symbol(
                id="L_ref",
                glyph="L_{ref}",
                description="Reference member length for EN 10279 tolerance evaluation",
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

    tolerances = en10279_tolerances(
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
                description="Flat flange outstand width clear of web and root fillet",
                unit="mm",
            ),
        ] = section_width - web_thickness - root_radius

        web_back_clearance: Annotated[
            int,
            symbol(
                id="C_det",
                glyph="C_{det}",
                description="Clearance from outer back of web (t_w + 2 mm, rounded up)",
                unit="mm",
            ),
        ] = math.ceil(web_thickness + 2.0)

        notch_width_allowance: Annotated[
            float,
            symbol(
                id="c_N_det",
                glyph="c_{N,det}",
                description="Notch width clearance combining EN 10279 width tolerance and fabrication clearance (min. 6 mm)",
                unit="mm",
            ),
        ] = max(tolerances["width_tolerance"] + 4.0, 6.0)

        notch_width: Annotated[
            int,
            symbol(
                id="N_det",
                glyph="N_{det}",
                description="Minimum notch width from inner web face (rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil(
            ((section_width - web_thickness) + notch_width_allowance) / 2.0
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
        shadow_section_type=2,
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
        "web_back_clearance": web_back_clearance,
        "notch_width": notch_width,
        "notch_depth": notch_depth,
        "width_tolerance": tolerances["width_tolerance"],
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
