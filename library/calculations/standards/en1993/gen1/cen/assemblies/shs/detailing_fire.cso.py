"""Detailing geometry and EN 1993-1-2 fire section factors for square hollow sections (SHS)."""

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
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.fire.types import (
    FireExposureSides,
    FireProtectionType,
    FireUtilizationDegree,
)
from standards.en1993.gen1.cen.clauses.material.grades import ManufacturingProcess

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs-detailing-fire",
    title="EN 1993: Square hollow section detailing and fire properties",
    metadata={
        "standard": "EN 1993-1-2:2005 Tables 4.2 & 4.3 / Cl. 4.2.4 & 4.2.5.1",
        "keyOutputs": [
            "flat_face_width",
            "section_factor",
            "shadow_factor",
            "critical_temperature",
        ],
    },
)
@section(id="detailing-fire", title="Detailing geometry and fire properties", root=True)
def calculate(
    section_depth: SectionDepth = 200.0,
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
    ), "Section side h_t must leave positive flat walls clear of inner and outer corner radii"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Square hollow section (SHS) with side h_t, wall thickness t_t, and corner radii r_in and r_out.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Flat external face width b_{flat} = h_{t} - 2 r_{out} excludes the outer corner radii for connection detailing and defines the flat top width shielded under 3-sided unprotected exposure.\n"
            "- Under 4-sided exposure the convex perimeter yields k_{sh} = 1.0 per EN 1993-1-2 Cl. 4.2.5.1; 3-sided unprotected exposure keeps both top corner arcs exposed so [A_{m}/V]_{3,p} > [A_{m}/V]_{3,b}."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
    )

    with document_section(id="detailing", title="Connection detailing geometry"):
        flat_face_width: Annotated[
            float,
            symbol(
                id="b_flat",
                glyph="b_{flat}",
                description="Flat external face width clear of outer corner radii (h_t - 2 r_out)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * profile["outer_corner_radius"]

        inside_width: Annotated[
            float,
            symbol(
                id="b_in",
                glyph='b_{"in"}',
                description="Nominal internal clear width between opposite walls",
                unit="mm",
            ),
        ] = section_depth - 2.0 * wall_thickness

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
        ] = 1000.0 * (full_perimeter - flat_face_width) / profile["area"]

        section_factor_4_box: Annotated[
            float,
            symbol(
                id="A_m_V_4b",
                glyph="[A_{m}/V]_{4,b}",
                description="4-sided box-encased section factor",
                unit="m^-1",
            ),
        ] = 1000.0 * 4.0 * section_depth / profile["area"]

        section_factor_3_box: Annotated[
            float,
            symbol(
                id="A_m_V_3b",
                glyph="[A_{m}/V]_{3,b}",
                description="3-sided box-encased section factor (top side shielded)",
                unit="m^-1",
            ),
        ] = 1000.0 * 3.0 * section_depth / profile["area"]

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
        "flat_face_width": flat_face_width,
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
