"""Effective section properties for square hollow sections (SHS) in pure compression."""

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

from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.steel.en1993.shs.properties import calculate as section_properties
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import SectionDepth, SteelDensity, WallThickness


@calculation(
    id="en1993-shs-effective-compression",
    title="EN 1993: Square hollow section effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "area",
            "yield_strength",
            "web_slenderness_ratio",
            "section_class",
            "effective_area",
            "area_reduction_ratio",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    density: SteelDensity = 7850.0,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Square hollow section (SHS) with side h_t, thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Reduces all four equal faces for Class 4 sections (c/t > 42 ε); Classes 1 to 3 "
            "retain gross area A_t even when λ̄_p > 0.6732.\n"
            "- Excludes member resistance and global buckling."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        density=density,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )
    plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=1.0,
    )

    with document_section(id="classification", title="Cross-section classification"):
        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
                conditional="table",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * plate["epsilon"]
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * plate["epsilon"]
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * plate["epsilon"]
            else 4
        )

    with document_section(id="effective-properties", title="Effective section area"):
        flat_wall_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat wall width per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_depth - 3.0 * wall_thickness

        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="BS EN 1993-1-5 Cl. 4.4(2); reduces all 4 faces when Class 4",
            ),
        ] = (
            profile["area"]
            - 4.0 * flat_wall_width * wall_thickness * (1.0 - plate["reduction_factor"])
            if section_class == 4
            else profile["area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="rho_A",
                glyph="ρ_{A}",
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
            ),
        ] = effective_area / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "web_slenderness_ratio": profile["web_slenderness_ratio"],
        "flange_slenderness_ratio": profile["flange_slenderness_ratio"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "epsilon": plate["epsilon"],
        "plate_reduction_factor": plate["reduction_factor"],
        "section_class": section_class,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
    }
