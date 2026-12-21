"""Effective section properties for rectangular hollow sections (RHS) in pure major- or minor-axis bending."""

import math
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
from _cso_bindings.steel.en1993.rhs.properties import calculate as section_properties
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import (
    BendingAxis,
    SectionDepth,
    SectionWidth,
    SteelDensity,
    WallThickness,
)


@calculation(
    id="en1993-rhs-effective-bending",
    title="EN 1993: Rectangular hollow section effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "area",
            "yield_strength",
            "section_class",
            "effective_area",
            "neutral_axis_shift",
            "effective_second_moment",
            "effective_modulus",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    density: SteelDensity = 7850.0,
    bending_axis: BendingAxis = 1,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Rectangular hollow section (RHS) with depth h_t, width b_t, thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y (major) and z-z (minor).",
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Supports pure bending about major axis y-y (default) or minor axis z-z (swapping flange depth h_t and web width b_t); Classes 1 to 3 return gross elastic properties (use W_{pl} for Class 1 and 2).\n"
            "- Follows EN 1993-1-5 Cl. 4.3(4) single-pass procedure: reduces the compression flange first, then determines the web stress ratio from the effective flange and gross webs to reduce both webs in one pass.\n"
            "- Positive e_N shifts toward the tension flange; A_{eff} applies to pure bending about the selected axis only. Excludes biaxial bending, shear, torsion, and buckling."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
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

    with document_section(id="classification", title="Active bending plane and classification"):
        active_depth: Annotated[
            float,
            symbol(
                id="h_act",
                glyph="h_{act}",
                description="Section dimension in the plane of bending (h_t for y-y; b_t for z-z)",
                unit="mm",
                conditional="table",
            ),
        ] = section_depth if bending_axis == 1 else section_width

        active_width: Annotated[
            float,
            symbol(
                id="b_act",
                glyph="b_{act}",
                description="Compression flange width perpendicular to bending plane (b_t for y-y; h_t for z-z)",
                unit="mm",
                conditional="table",
            ),
        ] = section_width if bending_axis == 1 else section_depth

        active_gross_second_moment: Annotated[
            float,
            symbol(
                id="I_act",
                glyph="I_{act}",
                description="Gross second moment of area about the active bending axis",
                unit="mm^4",
                conditional="table",
            ),
        ] = profile["second_moment_y"] if bending_axis == 1 else profile["second_moment_z"]

        active_flange_slenderness: Annotated[
            float,
            symbol(
                id="r_f_act",
                glyph="c_{f,act}/t_{t}",
                description="Active compression flange flat width-to-thickness ratio",
                unit="",
                conditional="table",
            ),
        ] = (
            profile["flange_slenderness_ratio"]
            if bending_axis == 1
            else profile["web_slenderness_ratio"]
        )

        active_web_slenderness: Annotated[
            float,
            symbol(
                id="r_w_act",
                glyph="c_{w,act}/t_{t}",
                description="Active web flat width-to-thickness ratio",
                unit="",
                conditional="table",
            ),
        ] = (
            profile["web_slenderness_ratio"]
            if bending_axis == 1
            else profile["flange_slenderness_ratio"]
        )

        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat compression width of active flange (b_act - 3 t_t)",
                unit="mm",
            ),
        ] = active_width - 3.0 * wall_thickness

        web_flat_width: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat width of active web (h_act - 3 t_t)",
                unit="mm",
            ),
        ] = active_depth - 3.0 * wall_thickness

        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Active web class in pure bending (Table 5.2 sheet 1: 72/83/124 ε)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if active_web_slenderness <= 72.0 * epsilon
            else 2
            if active_web_slenderness <= 83.0 * epsilon
            else 3
            if active_web_slenderness <= 124.0 * epsilon
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_f",
                glyph="C_{f}",
                description="Active compression flange class (Table 5.2 sheet 1: 33/38/42 ε)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if active_flange_slenderness <= 33.0 * epsilon
            else 2
            if active_flange_slenderness <= 38.0 * epsilon
            else 3
            if active_flange_slenderness <= 42.0 * epsilon
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Governing EN 1993-1-1 Table 5.2 cross-section class (1 to 4)",
                unit="",
            ),
        ] = max(web_class, flange_class)

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="ψ_{f}",
                description="Edge stress ratio of compression flange (uniform compression)",
                unit="",
            ),
        ] = 1.0

    flange_plate = internal_plate_reduction(
        slenderness_ratio=active_flange_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=flange_stress_ratio,
    )

    with document_section(
        id="flange-effective",
        title="Compression flange effective width and intermediate neutral axis",
    ):
        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_f",
                glyph="ρ_{f}",
                description="Applied plate-buckling reduction factor for compression flange (1.0 for Class 1–3)",
                unit="",
            ),
        ] = flange_plate["reduction_factor"] if section_class == 4 else 1.0

        flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective flat width of compression flange",
                unit="mm",
            ),
        ] = flange_reduction_factor * flange_flat_width

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective flat width of compression flange",
                unit="mm",
            ),
        ] = flange_flat_width - flange_effective_width

        flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Ineffective area of compression flange",
                unit="mm^2",
            ),
        ] = wall_thickness * flange_lost_width

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross neutral axis to compression flange mid-plane",
                unit="mm",
            ),
        ] = active_depth / 2.0 - wall_thickness / 2.0

        intermediate_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Intermediate section area (effective compression flange plus gross webs)",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_lost_area

        intermediate_na_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral-axis shift toward tension flange after flange reduction",
                unit="mm",
                comment="EN 1993-1-5 Cl. 4.3(4) using reduced flange and gross webs",
            ),
        ] = (
            (flange_lost_area * flange_lever_arm) / intermediate_effective_area
            if section_class == 4
            else 0.0
        )

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="ψ_{w}",
                description="Web edge stress ratio from intermediate neutral axis (EN 1993-1-5 Cl. 4.3(4))",
                unit="",
            ),
        ] = -(web_flat_width / 2.0 - intermediate_na_shift) / (
            web_flat_width / 2.0 + intermediate_na_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=active_web_slenderness,
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio,
    )

    with document_section(
        id="web-effective",
        title="Web effective width and ineffective strip position",
    ):
        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph="ρ_{w}",
                description="Applied plate-buckling reduction factor for webs (1.0 for Class 1–3)",
                unit="",
            ),
        ] = web_plate["reduction_factor"] if section_class == 4 else 1.0

        web_compression_zone: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed flat depth of each web (EN 1993-1-5 Table 4.1)",
                unit="mm",
            ),
        ] = (
            web_flat_width
            if web_stress_ratio >= 0.0
            else web_flat_width / (1.0 - web_stress_ratio)
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective compressed width per web",
                unit="mm",
            ),
        ] = web_reduction_factor * web_compression_zone

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective width per web",
                unit="mm",
            ),
        ] = web_compression_zone - web_effective_width

        web_effective_strip_one: Annotated[
            float,
            symbol(
                id="b_e1_w",
                glyph="b_{e1,w}",
                description="Effective web strip adjacent to compression-flange edge (per web)",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area per web (two webs in RHS)",
                unit="mm^2",
            ),
        ] = wall_thickness * web_lost_width

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Signed distance from gross neutral axis to ineffective web strip centroid",
                unit="mm",
                comment="Unused when b_lost,w = 0 (Class 1–3 or unreduced web)",
            ),
        ] = web_flat_width / 2.0 - web_effective_strip_one - web_lost_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective section properties about active bending axis",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-section area in pure bending",
                unit="mm^2",
            ),
        ] = (
            profile["area"] - flange_lost_area - 2.0 * web_lost_area
            if section_class == 4
            else profile["area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="rho_A",
                glyph="ρ_{A}",
                description="Effective-to-gross cross-section area ratio",
                unit="",
            ),
        ] = effective_area / profile["area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Effective neutral-axis shift toward tension flange",
                unit="mm",
            ),
        ] = (
            (
                flange_lost_area * flange_lever_arm
                + 2.0 * web_lost_area * web_lever_arm
            )
            / effective_area
            if section_class == 4
            else 0.0
        )

        flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of ineffective flange strip about gross axis",
                unit="mm^4",
            ),
        ] = (
            flange_lost_width * wall_thickness**3
        ) / 12.0 + flange_lost_area * flange_lever_arm**2

        web_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Second moment of area of one ineffective web strip about gross axis",
                unit="mm^4",
            ),
        ] = (
            wall_thickness * web_lost_width**3
        ) / 12.0 + web_lost_area * web_lever_arm**2

        effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_act",
                glyph="I_{eff,act}",
                description="Effective second moment of area about active bending axis",
                unit="mm^4",
            ),
        ] = (
            active_gross_second_moment
            - flange_lost_inertia
            - 2.0 * web_lost_inertia
            - effective_area * neutral_axis_shift**2
            if section_class == 4
            else active_gross_second_moment
        )

        effective_modulus_compression: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus to extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment / (active_depth / 2.0 + neutral_axis_shift)

        effective_modulus_tension: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus to extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment / (active_depth / 2.0 - neutral_axis_shift)

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_act",
                glyph="W_{eff,act}",
                description="Governing effective elastic section modulus about active bending axis",
                unit="mm^3",
                comment="Equals W_el for Class 1–3; use W_pl for Class 1–2 M_c,Rd",
            ),
        ] = min(effective_modulus_compression, effective_modulus_tension)

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about major axis y-y (gross I_y when z-z active)",
                unit="mm^4",
                conditional="table",
            ),
        ] = effective_second_moment if bending_axis == 1 else profile["second_moment_y"]

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Effective elastic section modulus about major axis y-y (gross W_el,y when z-z active)",
                unit="mm^3",
                conditional="table",
            ),
        ] = effective_modulus if bending_axis == 1 else profile["elastic_modulus_y"]

        effective_second_moment_z: Annotated[
            float,
            symbol(
                id="I_eff_z",
                glyph="I_{eff,z}",
                description="Effective second moment of area about minor axis z-z (gross I_z when y-y active)",
                unit="mm^4",
                conditional="table",
            ),
        ] = effective_second_moment if bending_axis == 2 else profile["second_moment_z"]

        effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Effective elastic section modulus about minor axis z-z (gross W_el,z when y-y active)",
                unit="mm^3",
                conditional="table",
            ),
        ] = effective_modulus if bending_axis == 2 else profile["elastic_modulus_z"]

    return {
        "area": profile["area"],
        "web_slenderness_ratio": profile["web_slenderness_ratio"],
        "flange_slenderness_ratio": profile["flange_slenderness_ratio"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "plastic_modulus_y": profile["plastic_modulus_y"],
        "plastic_modulus_z": profile["plastic_modulus_z"],
        "torsional_constant": profile["torsional_constant"],
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "epsilon": epsilon,
        "section_class": section_class,
        "flange_reduction_factor": flange_reduction_factor,
        "web_stress_ratio": web_stress_ratio,
        "web_reduction_factor": web_reduction_factor,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
        "neutral_axis_shift": neutral_axis_shift,
        "effective_second_moment": effective_second_moment,
        "effective_modulus": effective_modulus,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_modulus_y": effective_modulus_y,
        "effective_second_moment_z": effective_second_moment_z,
        "effective_modulus_z": effective_modulus_z,
    }
