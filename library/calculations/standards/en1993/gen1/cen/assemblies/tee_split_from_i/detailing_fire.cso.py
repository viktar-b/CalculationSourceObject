"""Detailing clearances and EN 1993-1-2 fire section factors for structural tees split from rolled I- or H-sections."""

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
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.properties import (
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
    SectionBreadth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-detailing-fire",
    title="EN 1993: Tee split from I- or H-section detailing and fire properties",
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
    section_breadth: SectionBreadth = 253.0,
    section_depth: Annotated[
        float,
        symbol(glyph="h_{t}", description="Overall section depth", unit="mm"),
        bounds(ge=40.0, reason="Parent EN 10034 I/H section has nominal depth 2 h_t >= 80 mm"),
    ] = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert flange_thickness < 40.0 or section_breadth > 110.0, (
        "EN 10034 web off-centre for t_f >= 40 mm applies to flange breadths b_t > 110 mm."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Structural tee split from an I- or H-section with breadth b_t, depth h_t, "
            "stem thickness t_w, flange thickness t_f, and root radius r_t."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C, shear centre S, "
            "and axes y and z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Rolling tolerances are evaluated on the nominal parent I- or H-section of depth 2 h_{t} per EN 10034, assigning half the parent depth envelope allowance to the split tee.\n"
            "- Rectangular enclosing box section factor [A_{m}/V]_{b} = 2 (b_{t} + h_{t}) / A_{sec} exceeds the filleted tee perimeter slightly, capping k_{sh} at 1.0."
        ),
    )

    reference_member_length: Final[
        Annotated[
            float,
            symbol(
                id="L_ref",
                glyph="L_{ref}",
                description="Reference member length for EN 10034 parent-section tolerance evaluation",
                unit="mm",
            ),
        ]
    ] = 6000.0

    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
    )

    with document_section(id="parent-section", title="Parent I/H section envelope basis"):
        parent_section_depth: Annotated[
            float,
            symbol(
                id="h_par",
                glyph="h_{par}",
                description="Nominal depth of parent rolled I- or H-section (2 h_t)",
                unit="mm",
            ),
        ] = 2.0 * section_depth

        parent_mass_per_metre: Annotated[
            float,
            symbol(
                id="m_par",
                glyph="m_{par}",
                description="Nominal mass per metre of parent rolled I- or H-section",
                unit="kg/m",
            ),
        ] = 2.0 * profile["mass_per_metre"]

    tolerances = en10034_tolerances(
        section_depth=parent_section_depth,
        section_width=section_breadth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        member_length=reference_member_length,
        nominal_mass_per_metre=parent_mass_per_metre,
    )

    with document_section(id="detailing", title="Fabrication detailing dimensions"):
        clear_stem_depth: Annotated[
            float,
            symbol(
                id="d_stem",
                glyph="d_{stem}",
                description="Flat stem depth clear of flange and root fillet",
                unit="mm",
            ),
        ] = section_depth - flange_thickness - root_radius

        flange_outstand_flat: Annotated[
            float,
            symbol(
                id="c_f_det",
                glyph="c_{f,det}",
                description="Flat flange outstand width clear of root fillet",
                unit="mm",
            ),
        ] = 0.5 * (section_breadth - web_thickness) - root_radius

        split_depth_tolerance_allowance: Annotated[
            float,
            symbol(
                id="c_h_tee",
                glyph="c_{h,tee}",
                description="Split-tee depth detailing allowance (half parent EN 10034 depth allowance)",
                unit="mm",
            ),
        ] = 0.5 * tolerances["tolerance_depth_allowance"]

        web_centre_clearance: Annotated[
            int,
            symbol(
                id="C_det",
                glyph="C_{det}",
                description="Stem-centre clearance for incoming notched members (t_w / 2 + 2 mm, rounded up)",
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
                description="Minimum notch width from stem face (rounded up to 2 mm)",
                unit="mm",
            ),
        ] = 2 * math.ceil(
            (0.5 * (section_breadth - web_thickness) + notch_width_allowance) / 2.0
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
        width=section_breadth,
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
        ] = 1000.0 * (full_perimeter - section_breadth) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided box-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * 2.0 * (section_breadth + section_depth) / profile["area"]

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided box-encased section factor (top flange shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (2.0 * section_depth + section_breadth) / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "clear_stem_depth": clear_stem_depth,
        "flange_outstand_flat": flange_outstand_flat,
        "split_depth_tolerance_allowance": split_depth_tolerance_allowance,
        "web_centre_clearance": web_centre_clearance,
        "notch_width": notch_width,
        "notch_depth": notch_depth,
        "tolerance_width_allowance": tolerances["tolerance_width_allowance"],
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
