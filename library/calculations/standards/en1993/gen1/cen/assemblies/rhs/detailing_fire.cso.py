"""Detailing geometry and EN 1993-1-2 fire section factors for rectangular hollow sections (RHS)."""

from typing import Annotated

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
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)
from standards.en1993.gen1.cen.clauses.material.grades import ManufacturingProcess

from .inputs import SectionDepth, SectionWidth, WallThickness


@calculation(
    id="en1993-rhs-detailing-fire",
    title="EN 1993: Rectangular hollow section detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1",
        "keyOutputs": [
            "flat_web_width",
            "section_factor",
            "shadow_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing geometry and fire properties", root=True)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    exposure_sides: FireExposureSides = 4,
    protection_type: FireProtectionType = 1,
    utilization_degree: FireUtilizationDegree = 0.50,
) -> CalculationResults:
    assert (
        manufacturing_process != 2 or wall_thickness <= 40.0
    ), "Cold-formed hollow sections (EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
    assert (
        manufacturing_process == 1 and section_depth > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_depth > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_depth > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_depth > 6.0 * wall_thickness)
        )
    ), "Section depth h_t must leave positive flat webs clear of inner and outer corner radii"
    assert (
        manufacturing_process == 1 and section_width > 4.0 * wall_thickness
    ) or (
        manufacturing_process == 2
        and (
            (wall_thickness <= 6.0 and section_width > 4.0 * wall_thickness)
            or (
                wall_thickness > 6.0
                and wall_thickness <= 10.0
                and section_width > 5.0 * wall_thickness
            )
            or (wall_thickness > 10.0 and section_width > 6.0 * wall_thickness)
        )
    ), "Section width b_t must leave positive flat flanges clear of inner and outer corner radii"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Rectangular hollow section (RHS) with depth h_t, width b_t, wall thickness t_t, and corner radii r_in and r_out.",
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Flat external face widths h_{flat} = h_{t} - 2 r_{out} and b_{flat} = b_{t} - 2 r_{out} exclude outer corner radii; 3-sided unprotected exposure shields only the flat top width b_{flat}.\n"
            "- Under 4-sided exposure the convex perimeter yields k_{sh} = 1.0 per EN 1993-1-2 Cl. 4.2.5.1; reduces identically to SHS when h_{t} = b_{t}."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
    )

    with document_section(id="detailing", title="Connection detailing geometry"):
        flat_web_width: Annotated[
            float,
            symbol(
                id="h_flat",
                glyph="h_{flat}",
                description="Flat external web face height clear of outer corner radii (h_t - 2 r_out)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * profile["outer_corner_radius"]

        flat_flange_width: Annotated[
            float,
            symbol(
                id="b_flat",
                glyph="b_{flat}",
                description="Flat external flange face width clear of outer corner radii (b_t - 2 r_out)",
                unit="mm",
            ),
        ] = section_width - 2.0 * profile["outer_corner_radius"]

        inside_depth: Annotated[
            float,
            symbol(
                id="h_in",
                glyph='h_{"in"}',
                description="Nominal internal clear depth between opposite flanges",
                unit="mm",
            ),
        ] = section_depth - 2.0 * wall_thickness

        inside_width: Annotated[
            float,
            symbol(
                id="b_in",
                glyph='b_{"in"}',
                description="Nominal internal clear width between opposite webs",
                unit="mm",
            ),
        ] = section_width - 2.0 * wall_thickness

        full_perimeter: Annotated[
            float,
            symbol(
                id="P_sec",
                glyph="P_{sec}",
                description="Full outer perimeter accounting for outer corner radii",
                unit="mm",
            ),
        ] = 1000.0 * profile["surface_area_per_metre"]

    with document_section(
        id="fire-section-factors",
        title="Fire section factors (EN 1993-1-2 Tables 4.2 & 4.3)",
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
                description="3-sided unprotected / contour-encased section factor (flat top face b_flat shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (full_perimeter - flat_flange_width) / profile["area"]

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
                description="3-sided box-encased section factor (top side b_t shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * (2.0 * section_depth + section_width) / profile["area"]

        profile_section_factor: Annotated[
            float,
            symbol(
                id="A_m_V_p",
                glyph='[A_{m}/V]_{"prof"}',
                description="Unprotected profile section factor for selected exposure",
                unit="m^-1",
            ),
        ] = (
            section_factor_4_profile
            if exposure_sides == 4
            else section_factor_3_profile
        )

        box_section_factor: Annotated[
            float,
            symbol(
                id="A_m_V_b",
                glyph="[A_{m}/V]_{b}",
                description="Box-encased section factor for selected exposure",
                unit="m^-1",
            ),
        ] = (
            section_factor_4_box
            if exposure_sides == 4
            else section_factor_3_box
        )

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

    fire_critical = fire_critical_temperature(
        utilization_degree=utilization_degree,
        profile_section_factor=profile_section_factor,
        box_section_factor=box_section_factor,
        shadow_section_type=2,
    )

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "surface_area_per_metre": profile["surface_area_per_metre"],
        "surface_area_per_tonne": profile["surface_area_per_tonne"],
        "outer_corner_radius": profile["outer_corner_radius"],
        "flat_web_width": flat_web_width,
        "flat_flange_width": flat_flange_width,
        "inside_depth": inside_depth,
        "inside_width": inside_width,
        "full_perimeter": full_perimeter,
        "section_factor_4_profile": section_factor_4_profile,
        "section_factor_3_profile": section_factor_3_profile,
        "section_factor_4_box": section_factor_4_box,
        "section_factor_3_box": section_factor_3_box,
        "profile_section_factor": profile_section_factor,
        "box_section_factor": box_section_factor,
        "section_factor": section_factor,
        "shadow_factor": fire_critical["shadow_factor"],
        "effective_section_factor": fire_critical["effective_section_factor"],
        "critical_temperature": fire_critical["critical_temperature"],
        "yield_reduction_at_critical": fire_critical["yield_reduction_at_critical"],
    }
