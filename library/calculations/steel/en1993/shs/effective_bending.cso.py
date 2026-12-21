"""Effective section properties in pure bending for square hollow sections (SHS)."""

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
from _cso_bindings.steel.en1993.shs.properties import calculate as section_properties
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import SectionDepth, SteelDensity, WallThickness


@calculation(
    id="en1993-shs-effective-bending",
    title="EN 1993: Square hollow section effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "area",
            "yield_strength",
            "section_class",
            "effective_area",
            "neutral_axis_shift",
            "effective_second_moment_y",
            "effective_modulus_y",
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
        caption="Square hollow section (SHS) with side h_t, wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Equal about y-y and z-z; Classes 1 to 3 return gross elastic properties "
            "(use W_pl,y for Class 1 and 2 bending resistance).\n"
            "- Follows the EN 1993-1-5 Cl. 4.3(4) single-pass procedure: reduces the "
            "compression flange first, then determines the web stress ratio from the "
            "effective flange and gross webs to reduce both webs in one pass.\n"
            "- Positive e_N shifts toward the tension flange; A_eff is for pure bending only. "
            "Excludes shear, torsion, and buckling."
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

    with document_section(
        id="classification", title="Flat element widths and classification"
    ):
        flange_flat_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat width of compression flange per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = section_depth - 3.0 * wall_thickness

        web_flat_height: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat height of web per EN 1993-1-1 Table 5.2",
                unit="mm",
            ),
        ] = flange_flat_width

        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure bending (1 to 4; compression flange governs)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
                conditional="table",
            ),
        ] = (
            1
            if profile["flange_slenderness_ratio"] <= 33.0 * epsilon
            else 2
            if profile["flange_slenderness_ratio"] <= 38.0 * epsilon
            else 3
            if profile["flange_slenderness_ratio"] <= 42.0 * epsilon
            else 4
        )

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="ψ_{f}",
                description="Edge stress ratio of compression flange in pure bending",
                unit="",
            ),
        ] = 1.0

    flange_plate = internal_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=flange_stress_ratio,
    )

    with document_section(
        id="flange-reduction",
        title="Compression flange reduction and shifted neutral axis",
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
                description="Effective width of compression flange",
                unit="mm",
            ),
        ] = flange_reduction_factor * flange_flat_width

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective width of compression flange",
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
        ] = flange_lost_width * wall_thickness

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Lever arm from gross centroidal axis to compression flange mid-plane",
                unit="mm",
            ),
        ] = section_depth / 2.0 - wall_thickness / 2.0

        intermediate_effective_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Section area after compression flange reduction only (gross webs)",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_lost_area

        intermediate_na_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral axis shift toward tension flange",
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
                description="Web flat-width edge stress ratio from intermediate neutral axis",
                unit="",
            ),
        ] = -(web_flat_height / 2.0 - intermediate_na_shift) / (
            web_flat_height / 2.0 + intermediate_na_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=material["yield_strength"],
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-reduction", title="Web reduction"):
        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph="ρ_{w}",
                description="Applied plate-buckling reduction factor for webs (1.0 for Class 1–3)",
                unit="",
            ),
        ] = web_plate["reduction_factor"] if section_class == 4 else 1.0

        web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed depth of web flat width per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = (
            web_flat_height
            if web_stress_ratio >= 0.0
            else web_flat_height / (1.0 - web_stress_ratio)
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective width of one web compression zone",
                unit="mm",
            ),
        ] = web_reduction_factor * web_compression_depth

        web_effective_edge_one: Annotated[
            float,
            symbol(
                id="b_e1_w",
                glyph="b_{e1,w}",
                description="Web effective strip adjacent to compression flange",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective width of one web",
                unit="mm",
            ),
        ] = web_compression_depth - web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area of one web",
                unit="mm^2",
            ),
        ] = web_lost_width * wall_thickness

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Lever arm from gross centroidal axis to web ineffective-strip centroid",
                unit="mm",
                comment="Unused when b_lost,w = 0 (Class 1–3 or unreduced web)",
            ),
        ] = web_flat_height / 2.0 - web_effective_edge_one - web_lost_width / 2.0

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective area of cross-section in pure bending",
                unit="mm^2",
                comment="Removes one compression flange strip and two web strips",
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
                description="Ratio of effective area in pure bending to gross area",
                unit="",
            ),
        ] = effective_area / profile["area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Shift of effective centroidal axis toward tension flange",
                unit="mm",
            ),
        ] = (
            (flange_lost_area * flange_lever_arm + 2.0 * web_lost_area * web_lever_arm)
            / effective_area
            if section_class == 4
            else 0.0
        )

        flange_lost_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of flange ineffective strip about gross axis",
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
                description="Second moment of area of one web ineffective strip about gross axis",
                unit="mm^4",
            ),
        ] = (
            wall_thickness * web_lost_width**3
        ) / 12.0 + web_lost_area * web_lever_arm**2

        effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about bending axis (y-y and z-z)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - flange_lost_inertia
            - 2.0 * web_lost_inertia
            - effective_area * neutral_axis_shift**2
            if section_class == 4
            else profile["second_moment_y"]
        )

        effective_modulus_compression: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus (compression fibre)",
                unit="mm^3",
            ),
        ] = effective_second_moment / (section_depth / 2.0 + neutral_axis_shift)

        effective_modulus_tension: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus (tension fibre)",
                unit="mm^3",
            ),
        ] = effective_second_moment / (section_depth / 2.0 - neutral_axis_shift)

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing effective elastic section modulus (y-y and z-z)",
                unit="mm^3",
                comment="Equals W_el,y for Class 1–3; use W_pl,y for Class 1–2 M_c,Rd",
            ),
        ] = min(effective_modulus_compression, effective_modulus_tension)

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
        "effective_second_moment_y": effective_second_moment,
        "effective_second_moment_z": effective_second_moment,
        "effective_modulus_y": effective_modulus,
        "effective_modulus_z": effective_modulus,
    }
