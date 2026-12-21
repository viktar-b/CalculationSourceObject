"""Shear resistance, high-shear reduction, and EN 1993-1-5 web transverse force resistance for parallel flange channels (PFC)."""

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
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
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
from _cso_bindings.shared.en1993.resistance.web_transverse_force import (
    calculate as web_transverse_force,
)
from _cso_bindings.steel.en1993.pfc.properties import (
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
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-shear-web",
    title="EN 1993: Parallel flange channel shear and web transverse force resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / BS EN 1993-1-5 Cl. 5.1 & 6",
        "keyOutputs": [
            "shear_area_z",
            "web_yield_strength",
            "plastic_shear_resistance",
            "shear_utilization",
            "high_shear_reduction_factor",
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
    section_depth: SectionDepth = 300.0,
    section_width: SectionWidth = 90.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 15.5,
    root_radius: RootRadius = 12.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 150.0,
    eta: ShearBucklingEta = 1.0,
    load_type: WebLoadType = 1,
    stiff_bearing_length: StiffBearingLength = 100.0,
    stiffener_spacing: StiffenerSpacing = 2000.0,
    end_distance: EndClearDistance = 50.0,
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
    assert stiff_bearing_length <= stiffener_spacing, (
        "Stiff bearing length s_s must not exceed transverse stiffener spacing a_st"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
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
            "- Evaluates major-plane shear parallel to the web (z-z axis, A_{v,z}) and unstiffened "
            "open-web transverse force resistance using clear web depth h_{w,c} = h_t - 2 t_f.\n"
            "- Assumes shear acts through shear centre S (or twisting is restrained) and steps web "
            "and flange yield strengths separately at t_w and t_f.\n"
            "- Excludes torsional shear stresses and combined bending-shear-axial interaction."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=constants["density"],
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

    with document_section(id="web-geometry", title="Clear web depth between flanges"):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web depth between inner flange faces (h_t - 2 t_f)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * flange_thickness

    shear = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=web_material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=na_factors["gamma_m0"],
    )

    web_force = web_transverse_force(
        web_depth=clear_web_depth,
        web_thickness=web_thickness,
        flange_width=section_width,
        flange_thickness=flange_thickness,
        web_yield_strength=web_material["yield_strength"],
        flange_yield_strength=flange_material["yield_strength"],
        young_modulus=constants["young_modulus"],
        stiff_bearing_length=stiff_bearing_length,
        stiffener_spacing=stiffener_spacing,
        end_distance=end_distance,
        load_type=load_type,
        gamma_m1=na_factors["gamma_m1"],
    )

    return {
        "area": profile["area"],
        "shear_area_z": profile["shear_area_z"],
        "clear_web_depth": clear_web_depth,
        "web_yield_strength": web_material["yield_strength"],
        "flange_yield_strength": flange_material["yield_strength"],
        "plastic_shear_resistance": shear["plastic_shear_resistance"],
        "shear_utilization": shear["shear_utilization"],
        "web_slenderness_ratio": shear["web_slenderness_ratio"],
        "shear_buckling_slenderness_limit": shear["shear_buckling_slenderness_limit"],
        "high_shear_reduction_factor": shear["high_shear_reduction_factor"],
        "buckling_coefficient": web_force["buckling_coefficient"],
        "elastic_critical_force": web_force["elastic_critical_force"],
        "effective_loaded_length": web_force["effective_loaded_length"],
        "web_transverse_slenderness": web_force["slenderness"],
        "web_transverse_reduction_factor": web_force["reduction_factor"],
        "web_effective_length": web_force["effective_length"],
        "transverse_force_resistance": web_force["transverse_force_resistance"],
    }
