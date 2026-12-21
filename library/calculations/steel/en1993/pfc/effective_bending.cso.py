"""Effective section properties for a hot-rolled PFC in pure major-axis bending."""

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
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.plates.internal_element import (
    calculate as internal_plate_reduction,
)
from _cso_bindings.shared.en1993.plates.outstand_element import (
    calculate as outstand_plate_reduction,
)
from _cso_bindings.steel.en1993.pfc.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    SteelDensity,
    WebThickness,
)


@calculation(
    id="en1993-pfc-effective-bending",
    title="EN 1993: Parallel flange channel effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "area",
            "flange_yield_strength",
            "web_yield_strength",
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
    title="Effective section properties in pure major-axis bending",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 430.0,
    section_width: SectionWidth = 100.0,
    web_thickness: WebThickness = 11.0,
    flange_thickness: FlangeThickness = 19.0,
    root_radius: RootRadius = 15.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
    density: SteelDensity = 7850.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel with centroid C at C_y from the web back "
            "and shear centre S. EN 1993-1-1 axes are major y-y and minor z-z."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Major-axis (y-y) pure bending with load acting through shear centre S (ignores principal-axis rotation).\n"
            "- Evaluates web and flange yield strengths separately at t_w and t_f.\n"
            "- Follows the EN 1993-1-5 Cl. 4.3(4) single-pass procedure: reduces the compression flange first, "
            "updates the web stress ratio ψ_w from the effective flange and gross web, then reduces the web.\n"
            "- Classes 1 to 3 return gross properties; excludes z-z bending, torsion, shear, and LTB."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=density,
    )
    web_material = select_yield_strength(
        thickness=web_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    flange_material = select_yield_strength(
        thickness=flange_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="classification", title="Cross-section classification"):
        web_yield_strength: Annotated[
            float,
            symbol(
                id="f_yw",
                glyph="f_{y,w}",
                description="Nominal yield strength of web",
                unit="N/mm^2",
            ),
        ] = web_material["yield_strength"]

        flange_yield_strength: Annotated[
            float,
            symbol(
                id="f_yfl",
                glyph="f_{y,fl}",
                description="Nominal yield strength of flange",
                unit="N/mm^2",
            ),
        ] = flange_material["yield_strength"]

        web_flat_depth: Annotated[
            float,
            symbol(
                id="c_w",
                glyph="c_{w}",
                description="Flat web depth between root fillets",
                unit="mm",
            ),
        ] = profile["depth_between_fillets"]

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f",
                glyph="c_{f}",
                description="Flat outstand width of the compression flange",
                unit="mm",
            ),
        ] = section_width - web_thickness - root_radius

        web_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_w",
                glyph="ε_{w}",
                description="Material factor ε for web",
                unit="",
            ),
        ] = math.sqrt(235.0 / web_yield_strength)

        flange_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_fl",
                glyph="ε_{fl}",
                description="Material factor ε for flange",
                unit="",
            ),
        ] = math.sqrt(235.0 / flange_yield_strength)

        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Internal web class in pure bending (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 72.0 * web_epsilon
            else 2
            if profile["web_slenderness_ratio"] <= 83.0 * web_epsilon
            else 3
            if profile["web_slenderness_ratio"] <= 124.0 * web_epsilon
            else 4
        )

        flange_class: Annotated[
            int,
            symbol(
                id="C_fl",
                glyph="C_{fl}",
                description="Compression flange outstand class (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 2 of 3)",
            ),
        ] = (
            1
            if profile["flange_slenderness_ratio"] <= 9.0 * flange_epsilon
            else 2
            if profile["flange_slenderness_ratio"] <= 10.0 * flange_epsilon
            else 3
            if profile["flange_slenderness_ratio"] <= 14.0 * flange_epsilon
            else 4
        )

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph="C_{sec}",
                description="Governing cross-section class in major-axis bending (1 to 4)",
                unit="",
            ),
        ] = max(web_class, flange_class)

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="ψ_{f}",
                description="Stress ratio across compression flange outstand (uniform compression)",
                unit="",
            ),
        ] = 1.0

    flange_plate = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=flange_yield_strength,
        stress_ratio=flange_stress_ratio,
        stress_mode=1,
    )

    with document_section(
        id="flange-effective",
        title="Compression flange effective width and intermediate shift",
    ):
        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_f",
                glyph="ρ_{f}",
                description="Plate-buckling reduction factor for compression flange",
                unit="",
            ),
        ] = flange_plate["reduction_factor"]

        flange_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective width of the single compression flange outstand",
                unit="mm",
            ),
        ] = (
            flange_reduction_factor * flange_outstand_width
            if section_class == 4
            else flange_outstand_width
        )

        flange_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective width removed from compression flange outstand",
                unit="mm",
            ),
        ] = flange_outstand_width - flange_effective_width

        flange_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Ineffective area of compression flange (single outstand)",
                unit="mm^2",
            ),
        ] = flange_lost_width * flange_thickness

        flange_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Lever arm from gross major axis to compression flange centroid",
                unit="mm",
            ),
        ] = profile["flange_centroid_half_spacing"]

        area_after_flange_loss: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Section area with effective compression flange and gross web",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_lost_area

        intermediate_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral axis shift toward tension flange (Cl. 4.3(4))",
                unit="mm",
            ),
        ] = flange_lost_area * flange_lever_arm / area_after_flange_loss

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="ψ_{w}",
                description="Web edge stress ratio sigma_2 / sigma_1 after flange reduction (Cl. 4.3(4))",
                unit="",
            ),
        ] = (intermediate_neutral_axis_shift - web_flat_depth / 2.0) / (
            web_flat_depth / 2.0 + intermediate_neutral_axis_shift
        )

    web_plate = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=web_yield_strength,
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-effective", title="Web effective width"):
        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph="ρ_{w}",
                description="Plate-buckling reduction factor for web",
                unit="",
            ),
        ] = web_plate["reduction_factor"]

        web_compressed_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed flat web depth",
                unit="mm",
            ),
        ] = (
            web_flat_depth / (1.0 - web_stress_ratio)
            if web_stress_ratio < 0.0
            else web_flat_depth
        )

        web_effective_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Effective width of compressed web zone",
                unit="mm",
            ),
        ] = (
            web_reduction_factor * web_compressed_depth
            if section_class == 4
            else web_compressed_depth
        )

        web_effective_width_top: Annotated[
            float,
            symbol(
                id="b_e1",
                glyph="b_{e,1}",
                description="Effective web strip adjacent to compression flange root",
                unit="mm",
            ),
        ] = web_plate["edge_one_fraction"] * web_effective_width

        web_effective_width_lower: Annotated[
            float,
            symbol(
                id="b_e2",
                glyph="b_{e,2}",
                description="Effective web strip adjacent to neutral axis or lower-compression edge",
                unit="mm",
            ),
        ] = web_effective_width - web_effective_width_top

        web_lost_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective strip height removed from compressed web",
                unit="mm",
            ),
        ] = web_compressed_depth - web_effective_width

        web_lost_area: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area of compressed web",
                unit="mm^2",
            ),
        ] = web_lost_width * web_thickness

        web_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Lever arm to lost web strip centroid",
                unit="mm",
                comment="Unused when b_lost,w = 0",
            ),
        ] = web_flat_depth / 2.0 - web_effective_width_top - web_lost_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective major-axis section properties",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective area in major-axis bending",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_lost_area - web_lost_area

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="eta_A",
                glyph="η_{A}",
                description="Effective-to-gross area retention ratio (1.0 for Class 1 to 3)",
                unit="",
            ),
        ] = effective_area / profile["area"]

        neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N",
                glyph="e_{N}",
                description="Neutral axis shift toward tension flange",
                unit="mm",
            ),
        ] = (
            flange_lost_area * flange_lever_arm + web_lost_area * web_lever_arm
        ) / effective_area

        flange_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Lost flange strip inertia about gross y-y",
                unit="mm^4",
            ),
        ] = (
            flange_lost_width * flange_thickness**3 / 12.0
            + flange_lost_area * flange_lever_arm**2
        )

        web_lost_second_moment: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Lost web strip inertia about gross y-y",
                unit="mm^4",
            ),
        ] = (
            web_thickness * web_lost_width**3 / 12.0
            + web_lost_area * web_lever_arm**2
        )

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about major axis (y-y)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            - flange_lost_second_moment
            - web_lost_second_moment
            - effective_area * neutral_axis_shift**2
        )

        effective_compression_modulus: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective major-axis elastic section modulus to extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 + neutral_axis_shift)

        effective_tension_modulus: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective major-axis elastic section modulus to extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 - neutral_axis_shift)

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing effective major-axis elastic section modulus",
                unit="mm^3",
                comment="Equals W_el,y for Class 1–3; use W_pl,y for Class 1–2 M_c,Rd",
            ),
        ] = min(effective_compression_modulus, effective_tension_modulus)

    return {
        "area": profile["area"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "plastic_modulus_y": profile["plastic_modulus_y"],
        "torsional_constant": profile["torsional_constant"],
        "warping_constant": profile["warping_constant"],
        "web_yield_strength": web_yield_strength,
        "flange_yield_strength": flange_yield_strength,
        "section_class": section_class,
        "flange_reduction_factor": flange_reduction_factor,
        "web_stress_ratio": web_stress_ratio,
        "web_reduction_factor": web_reduction_factor,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "neutral_axis_shift": neutral_axis_shift,
        "effective_second_moment_y": effective_second_moment_y,
        "effective_compression_modulus": effective_compression_modulus,
        "effective_tension_modulus": effective_tension_modulus,
        "effective_modulus_y": effective_modulus_y,
    }
