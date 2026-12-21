"""Effective section properties for a welded I-section in pure major-axis bending."""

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
from _cso_bindings.steel.en1993.welded_i.properties import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    SteelDensity,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-effective-bending",
    title="EN 1993: Welded I-section effective properties (pure bending)",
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
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    density: SteelDensity = 7850.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness"
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive"
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness"
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive"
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
            "Doubly symmetric welded I-section with 45° fillet welds and EN 1993-1-1 "
            "axes y-y (major) and z-z (minor)."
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
            "- Major-axis (y-y) pure bending only; excludes z-z bending, shear, resistance, and buckling.\n"
            "- Evaluates web and flange yield strengths separately at t_{w} and t_{f}.\n"
            "- Follows EN 1993-1-5 Cl. 4.3(4) single-pass procedure: reduces compression flange first, "
            "updates web stress ratio ψ_{w} from effective flange and gross web, then reduces the web.\n"
            "- Positive e_{N} shifts toward the tension flange; Classes 1 to 3 return gross properties."
        ),
    )

    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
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

    with document_section(
        id="element-geometry", title="Element yield strengths and flat widths"
    ):
        web_yield_strength: Annotated[
            float,
            symbol(
                id="f_yw",
                glyph="f_{y,w}",
                description="Nominal yield strength of the web",
                unit="N/mm^2",
            ),
        ] = web_material["yield_strength"]

        flange_yield_strength: Annotated[
            float,
            symbol(
                id="f_yfl",
                glyph="f_{y,fl}",
                description="Nominal yield strength of the flange",
                unit="N/mm^2",
            ),
        ] = flange_material["yield_strength"]

        flange_outstand_width: Annotated[
            float,
            symbol(
                id="c_f_eff",
                glyph="c_{f,b}",
                description="Flat compression flange outstand width beyond 45° fillet weld toe",
                unit="mm",
            ),
        ] = profile["flange_outstand_width"]

        web_clear_depth: Annotated[
            float,
            symbol(
                id="c_w_eff",
                glyph="c_{w,b}",
                description="Flat web clear height between 45° fillet weld toes",
                unit="mm",
            ),
        ] = profile["web_clear_depth"]

        flange_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_f",
                glyph="ψ_{f}",
                description="Compression flange edge stress ratio in pure major-axis bending",
                unit="",
            ),
        ] = 1.0

    flange_reduction = outstand_plate_reduction(
        slenderness_ratio=profile["flange_slenderness_ratio"],
        yield_strength=flange_yield_strength,
        stress_ratio=flange_stress_ratio,
        stress_mode=1,
    )

    with document_section(id="classification", title="Cross-section classification"):
        web_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_w",
                glyph="ε_{w}",
                description="Steel grade factor for the web",
                unit="",
            ),
        ] = math.sqrt(235.0 / web_yield_strength)

        flange_epsilon: Annotated[
            float,
            symbol(
                id="epsilon_f",
                glyph="ε_{fl}",
                description="Steel grade factor for the flange",
                unit="",
            ),
        ] = flange_reduction["epsilon"]

        web_class: Annotated[
            int,
            symbol(
                id="C_w",
                glyph="C_{w}",
                description="Internal web class in pure bending (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2 (sheet 1 of 3)",
                conditional="table",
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
                conditional="table",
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
                description="Governing cross-section class in pure bending (1 to 4)",
                unit="",
                comment="EN 1993-1-1 Table 5.2",
            ),
        ] = max(web_class, flange_class)

    with document_section(
        id="flange-reduction",
        title="Compression flange effective width and intermediate shift",
    ):
        flange_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_f",
                glyph="ρ_{f}",
                description="Plate-buckling reduction factor for compression flange outstand",
                unit="",
            ),
        ] = flange_reduction["reduction_factor"]

        effective_flange_outstand_width: Annotated[
            float,
            symbol(
                id="b_eff_f",
                glyph="b_{eff,f}",
                description="Effective width of one compression flange outstand",
                unit="mm",
            ),
        ] = (
            flange_reduction_factor * flange_outstand_width
            if section_class == 4
            else flange_outstand_width
        )

        lost_flange_outstand_width: Annotated[
            float,
            symbol(
                id="b_lost_f",
                glyph="b_{lost,f}",
                description="Ineffective tip width of one compression flange outstand (0 if not Class 4)",
                unit="mm",
            ),
        ] = (
            flange_outstand_width - effective_flange_outstand_width
            if section_class == 4
            else 0.0
        )

        flange_area_loss: Annotated[
            float,
            symbol(
                id="A_lost_f",
                glyph="A_{lost,f}",
                description="Total ineffective area of the single compression flange (two outstands)",
                unit="mm^2",
            ),
        ] = 2.0 * lost_flange_outstand_width * flange_thickness

        flange_loss_lever_arm: Annotated[
            float,
            symbol(
                id="d_f",
                glyph="d_{f}",
                description="Distance from gross centroid to compression flange centroid",
                unit="mm",
            ),
        ] = profile["flange_centroid_half_spacing"]

        flange_reduced_area: Annotated[
            float,
            symbol(
                id="A_eff_f",
                glyph="A_{eff,f}",
                description="Section area after compression flange reduction only",
                unit="mm^2",
            ),
        ] = profile["area"] - flange_area_loss

        flange_neutral_axis_shift: Annotated[
            float,
            symbol(
                id="e_N_f",
                glyph="e_{N,f}",
                description="Intermediate neutral-axis shift from flange loss alone per EN 1993-1-5 Cl. 4.3(4)",
                unit="mm",
            ),
        ] = flange_area_loss * flange_loss_lever_arm / flange_reduced_area

        web_stress_ratio: Annotated[
            float,
            symbol(
                id="psi_w",
                glyph="ψ_{w}",
                description="Web edge stress ratio sigma_2 / sigma_1 after flange reduction per EN 1993-1-5 Cl. 4.3(4)",
                unit="",
            ),
        ] = (flange_neutral_axis_shift - web_clear_depth / 2.0) / (
            web_clear_depth / 2.0 + flange_neutral_axis_shift
        )

    web_reduction = internal_plate_reduction(
        slenderness_ratio=profile["web_slenderness_ratio"],
        yield_strength=web_yield_strength,
        stress_ratio=web_stress_ratio,
    )

    with document_section(id="web-reduction", title="Web effective width"):
        web_reduction_factor: Annotated[
            float,
            symbol(
                id="rho_w",
                glyph="ρ_{w}",
                description="Plate-buckling reduction factor for the web",
                unit="",
            ),
        ] = web_reduction["reduction_factor"]

        web_compression_depth: Annotated[
            float,
            symbol(
                id="b_c_w",
                glyph="b_{c,w}",
                description="Compressed flat depth of the web after flange reduction",
                unit="mm",
            ),
        ] = min(web_clear_depth, web_clear_depth / 2.0 + flange_neutral_axis_shift)

        effective_web_width: Annotated[
            float,
            symbol(
                id="b_eff_w",
                glyph="b_{eff,w}",
                description="Total effective width of the compressed portion of the web",
                unit="mm",
            ),
        ] = (
            web_reduction_factor * web_compression_depth
            if section_class == 4
            else web_compression_depth
        )

        effective_web_edge_one: Annotated[
            float,
            symbol(
                id="b_e1",
                glyph="b_{e,1}",
                description="Effective web strip adjacent to the compression flange per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = web_reduction["edge_one_fraction"] * effective_web_width

        effective_web_edge_two: Annotated[
            float,
            symbol(
                id="b_e2",
                glyph="b_{e,2}",
                description="Effective web strip adjacent to the neutral axis or lower-compression edge per EN 1993-1-5 Table 4.1",
                unit="mm",
            ),
        ] = web_reduction["edge_two_fraction"] * effective_web_width

        lost_web_width: Annotated[
            float,
            symbol(
                id="b_lost_w",
                glyph="b_{lost,w}",
                description="Ineffective web strip width (0 if not Class 4)",
                unit="mm",
            ),
        ] = (
            web_compression_depth - effective_web_width
            if section_class == 4
            else 0.0
        )

        web_area_loss: Annotated[
            float,
            symbol(
                id="A_lost_w",
                glyph="A_{lost,w}",
                description="Ineffective area of the web",
                unit="mm^2",
            ),
        ] = lost_web_width * web_thickness

        web_loss_lever_arm: Annotated[
            float,
            symbol(
                id="d_w",
                glyph="d_{w}",
                description="Distance from gross centroid to centroid of ineffective web strip (toward compression face)",
                unit="mm",
                comment="Unused when b_lost,w = 0",
            ),
        ] = web_clear_depth / 2.0 - effective_web_edge_one - lost_web_width / 2.0

    with document_section(
        id="effective-properties",
        title="Effective major-axis section properties",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in pure major-axis bending",
                unit="mm^2",
            ),
        ] = (
            profile["area"] - flange_area_loss - web_area_loss
            if section_class == 4
            else profile["area"]
        )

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
                description="Shift of effective centroidal axis toward the tension flange",
                unit="mm",
            ),
        ] = (
            flange_area_loss * flange_loss_lever_arm + web_area_loss * web_loss_lever_arm
        ) / effective_area

        flange_loss_local_inertia: Annotated[
            float,
            symbol(
                id="I_0_f",
                glyph="I_{0,f}",
                description="Local centroidal second moment of area of lost flange strips",
                unit="mm^4",
            ),
        ] = 2.0 * lost_flange_outstand_width * flange_thickness**3 / 12.0

        web_loss_local_inertia: Annotated[
            float,
            symbol(
                id="I_0_w",
                glyph="I_{0,w}",
                description="Local centroidal second moment of area of lost web strip",
                unit="mm^4",
            ),
        ] = web_thickness * lost_web_width**3 / 12.0

        flange_loss_inertia: Annotated[
            float,
            symbol(
                id="I_lost_f",
                glyph="I_{lost,f}",
                description="Second moment of area of lost flange strips about the effective axis",
                unit="mm^4",
            ),
        ] = flange_loss_local_inertia + flange_area_loss * (
            flange_loss_lever_arm + neutral_axis_shift
        ) ** 2

        web_loss_inertia: Annotated[
            float,
            symbol(
                id="I_lost_w",
                glyph="I_{lost,w}",
                description="Second moment of area of lost web strip about the effective axis",
                unit="mm^4",
            ),
        ] = web_loss_local_inertia + web_area_loss * (
            web_loss_lever_arm + neutral_axis_shift
        ) ** 2

        effective_second_moment_y: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Effective second moment of area about the major axis (y-y)",
                unit="mm^4",
            ),
        ] = (
            profile["second_moment_y"]
            + profile["area"] * neutral_axis_shift**2
            - flange_loss_inertia
            - web_loss_inertia
            if section_class == 4
            else profile["second_moment_y"]
        )

        effective_compression_modulus: Annotated[
            float,
            symbol(
                id="W_eff_c",
                glyph="W_{eff,c}",
                description="Effective elastic section modulus to the extreme compression fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 + neutral_axis_shift)

        effective_tension_modulus: Annotated[
            float,
            symbol(
                id="W_eff_t",
                glyph="W_{eff,t}",
                description="Effective elastic section modulus to the extreme tension fibre",
                unit="mm^3",
            ),
        ] = effective_second_moment_y / (section_depth / 2.0 - neutral_axis_shift)

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Governing effective elastic section modulus in pure major-axis bending",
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
        "web_slenderness_ratio": profile["web_slenderness_ratio"],
        "flange_slenderness_ratio": profile["flange_slenderness_ratio"],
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
