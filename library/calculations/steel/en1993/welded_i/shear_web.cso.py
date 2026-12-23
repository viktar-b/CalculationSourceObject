"""Shear resistance, shear buckling, high-shear reduction, and EN 1993-1-5 web transverse force resistance for welded I-sections."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    calculation,
    check,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.shared.en1993.resistance.shear_buckling import (
    calculate as shear_buckling,
)
from _cso_bindings.shared.en1993.resistance.web_transverse_force import (
    calculate as web_transverse_force,
)
from _cso_bindings.steel.en1993.welded_i.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade
from shared.en1993.resistance.types import (
    DesignPanelMoment,
    DesignShearForce,
    EndClearDistance,
    EndPostType,
    ShearBucklingEta,
    StiffBearingLength,
    StiffenerSpacing,
    WebLoadType,
)

from .inputs import (
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-shear-web",
    title="EN 1993: Welded I-section shear and web transverse force resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / BS EN 1993-1-5 Cl. 5 & 6",
        "keyOutputs": [
            "plastic_shear_resistance",
            "shear_buckling_resistance",
            "governing_shear_resistance",
            "transverse_force_resistance",
        ],
    },
)
@section(
    id="shear-web-resistance",
    title="Shear and web transverse force resistance",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 500.0,
    section_width: SectionWidth = 200.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 16.0,
    weld_throat: WeldThroat = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 250.0,
    eta: ShearBucklingEta = 1.0,
    load_type: WebLoadType = 1,
    stiff_bearing_length: StiffBearingLength = 100.0,
    stiffener_spacing: StiffenerSpacing = 2000.0,
    end_distance: EndClearDistance = 50.0,
    end_post_type: EndPostType = 3,
    applied_moment: DesignPanelMoment = 0.0,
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
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st"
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
            "- Evaluates major-plane welded web shear (Cl. 6.2.6(3)(c), A_{v,z,d} = η_{v} h_{w} t_{w}), "
            "EN 1993-1-5 Cl. 5 shear buckling, and Cl. 6 web transverse force resistance using h_{w} = h_{t} - 2 t_{f}.\n"
            "- Steps web and flange yield strengths separately at t_{w} and t_{f}.\n"
            "- Excludes minor-axis shear (y-y), torsion, and combined bending-shear-axial interaction."
        ),
    )
    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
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

    with document_section(id="web-geometry", title="Clear web depth and welded shear area"):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web depth between inner flange faces (h_t - 2 t_f)",
                unit="mm",
            ),
        ] = profile["clear_web_depth"]

        design_shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_d",
                glyph="A_{v,z,d}",
                description="Welded shear area parallel to web η h_w t_w (EN 1993-1-1 Cl. 6.2.6(3)(c))",
                unit="mm^2",
            ),
        ] = eta * profile["shear_area_z"]

    shear = shear_resistance(
        shear_area=design_shear_area_z,
        yield_strength=web_material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=na_factors["gamma_m0"],
    )

    buckling = shear_buckling(
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        stiffener_spacing=stiffener_spacing,
        web_yield_strength=web_material["yield_strength"],
        flange_width=section_width,
        flange_thickness=flange_thickness,
        flange_yield_strength=flange_material["yield_strength"],
        end_post_type=end_post_type,
        eta=eta,
        applied_moment=applied_moment,
        applied_shear=applied_shear,
        gamma_m0=na_factors["gamma_m0"],
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(id="governing-shear", title="Governing shear resistance"):
        active_slenderness_limit: Annotated[
            float,
            symbol(
                id="lambda_vb_lim",
                glyph="λ_{vb,lim}",
                description="Shear-buckling exemption limit for active stiffening condition (EN 1993-1-5 Cl. 5.1(2))",
                unit="",
            ),
        ] = buckling["shear_buckling_slenderness_limit"]

        governing_shear_resistance: Annotated[
            float,
            symbol(
                id="V_Rd",
                glyph="V_{Rd}",
                description="Governing design shear resistance (V_pl,Rd when exempt; min(V_pl,Rd, V_b,Rd) when slender)",
                unit="kN",
            ),
        ] = (
            shear["plastic_shear_resistance"]
            if shear["web_slenderness_ratio"] <= active_slenderness_limit
            else min(
                shear["plastic_shear_resistance"],
                buckling["shear_buckling_resistance"],
            )
        )

        governing_shear_utilization: Annotated[
            float,
            symbol(
                id="u_V_gov",
                glyph="u_{V,gov}",
                description="Governing shear utilization ratio V_Ed / V_Rd",
                unit="",
            ),
        ] = applied_shear / governing_shear_resistance

        check(
            id="governing-shear-utilization",
            targets=("governing_shear_utilization",),
            explanation="Governing shear utilization ratio does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.6 / EN 1993-1-5 Cl. 5.5)",
            predicate=governing_shear_utilization <= 1.0,
        )

    web_force = web_transverse_force(
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        flange_width=section_width,
        flange_thickness=flange_thickness,
        web_yield_strength=web_material["yield_strength"],
        flange_yield_strength=flange_material["yield_strength"],
        stiff_bearing_length=stiff_bearing_length,
        stiffener_spacing=stiffener_spacing,
        end_distance=end_distance,
        load_type=load_type,
        gamma_m1=na_factors["gamma_m1"],
    )

    return {
        "area": profile["area"],
        "shear_area_z": design_shear_area_z,
        "clear_web_depth": clear_web_depth,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "plastic_shear_resistance": shear["plastic_shear_resistance"],
        "shear_utilization": shear["shear_utilization"],
        "web_slenderness_ratio": shear["web_slenderness_ratio"],
        "shear_buckling_slenderness_limit": shear["shear_buckling_slenderness_limit"],
        "high_shear_reduction_factor": shear["high_shear_reduction_factor"],
        "shear_buckling_coefficient": buckling["shear_buckling_coefficient"],
        "web_shear_slenderness": buckling["web_shear_slenderness"],
        "web_shear_buckling_factor": buckling["web_shear_buckling_factor"],
        "web_shear_buckling_resistance": buckling["web_shear_buckling_resistance"],
        "flange_shear_buckling_resistance": buckling["flange_shear_buckling_resistance"],
        "shear_buckling_resistance": buckling["shear_buckling_resistance"],
        "governing_shear_resistance": governing_shear_resistance,
        "governing_shear_utilization": governing_shear_utilization,
        "buckling_coefficient": web_force["buckling_coefficient"],
        "elastic_critical_force": web_force["elastic_critical_force"],
        "effective_loaded_length": web_force["effective_loaded_length"],
        "web_transverse_slenderness": web_force["slenderness"],
        "web_transverse_reduction_factor": web_force["reduction_factor"],
        "web_effective_length": web_force["effective_length"],
        "transverse_force_resistance": web_force["transverse_force_resistance"],
    }
