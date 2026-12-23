"""Shear resistance, slender-stem shear buckling, high-shear reduction, and EN 1993-1-5 web transverse force resistance for rolled tees split from I- or H-sections."""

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
from _cso_bindings.steel.en1993.tee_split_from_i.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade
from shared.en1993.resistance.types import (
    DesignShearForce,
    EndClearDistance,
    ShearBucklingEta,
    StiffBearingLength,
    StiffenerSpacing,
    WebLoadType,
)

from .inputs import (
    FlangeThickness,
    RootRadius,
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-shear-web",
    title="EN 1993: Tee split from I-section shear and web transverse force resistance",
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
    id="tee-shear-web-resistance",
    title="Split tee shear and stem transverse force resistance",
    root=True,
)
def calculate(
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 200.0,
    eta: ShearBucklingEta = 1.0,
    load_type: WebLoadType = 1,
    stiff_bearing_length: StiffBearingLength = 100.0,
    stiffener_spacing: StiffenerSpacing = 2000.0,
    end_distance: EndClearDistance = 50.0,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Structural tee split from an I- or H-section with EN 1993-1-1 axes "
            "y-y (flange) and z-z (symmetry). Point C marks the centroid (C_y "
            "from outer flange face) and S marks the shear centre."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, shear centre S at the flange mid-plane "
            "and z-z intersection, horizontal axis y-y, and vertical symmetry "
            "axis z-z."
        ),
    )

    text(
        id="scope",
        content=(
            "- Evaluates stem shear parallel to z-z using Cl. 6.2.6(3)(c) rolled tee shear area "
            "A_{v,z} = 0.9 (A_{sec} - b_{t} t_{f}) and clear stem depth h_{w,c} = h_{t} - t_{f}.\n"
            "- Treats the single-flange stem as unstiffened for Cl. 5 shear buckling (V_{bf,Rd} = 0) "
            "and checks Cl. 6 transverse forces applied at the flange assuming lateral restraint.\n"
            "- Steps stem and flange yield strengths separately at t_{w} and t_{f}; excludes torsion."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_breadth=section_breadth,
        section_depth=section_depth,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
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

    with document_section(id="stem-geometry", title="Clear stem depth and buckling basis"):
        clear_stem_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear stem depth below flange (h_t - t_f)",
                unit="mm",
            ),
        ] = section_depth - flange_thickness

        stem_end_post_type: Final[
            Annotated[
                int,
                symbol(
                    id="p_end_tee",
                    glyph="p_{end,t}",
                    description="Unstiffened single-flange stem boundary (option 3, V_bf,Rd = 0)",
                    unit="",
                ),
            ]
        ] = 3

        zero_panel_moment: Final[
            Annotated[
                float,
                symbol(
                    id="M_Ed_tee",
                    glyph="M_{Ed,t}",
                    description="Panel moment (inactive with V_bf,Rd = 0 for single-flange tee)",
                    unit="kNm",
                ),
            ]
        ] = 0.0

    shear = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=web_material["yield_strength"],
        web_depth=clear_stem_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=na_factors["gamma_m0"],
    )

    buckling = shear_buckling(
        web_depth=clear_stem_depth,
        web_thickness=web_thickness,
        stiffener_spacing=stiffener_spacing,
        web_yield_strength=web_material["yield_strength"],
        flange_width=section_breadth,
        flange_thickness=flange_thickness,
        flange_yield_strength=flange_material["yield_strength"],
        end_post_type=stem_end_post_type,
        eta=eta,
        applied_moment=zero_panel_moment,
        applied_shear=applied_shear,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(id="governing-shear", title="Governing stem shear resistance"):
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
            if shear["web_slenderness_ratio"]
            <= shear["shear_buckling_slenderness_limit"]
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

    web_force = web_transverse_force(
        web_depth=clear_stem_depth,
        web_thickness=web_thickness,
        flange_width=section_breadth,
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
        "shear_area_z": profile["shear_area_z"],
        "clear_stem_depth": clear_stem_depth,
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
