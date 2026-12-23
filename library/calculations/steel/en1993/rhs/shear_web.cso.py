"""Plastic shear resistance, web shear-buckling slenderness, high-shear reduction, and transverse sidewall bearing for rectangular hollow sections (RHS)."""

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
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.hollow_web_bearing import (
    calculate as hollow_web_bearing,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.rhs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from shared.en1993.resistance.types import (
    DesignShearForce,
    DesignTransverseForce,
    HollowLoadPosition,
    ShearBucklingEta,
    StiffBearingLength,
)

from .inputs import SectionDepth, SectionWidth, WallThickness


@calculation(
    id="en1993-rhs-shear",
    title="EN 1993: Rectangular hollow section shear and web bearing resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / BS EN 1993-1-5 Cl. 5.1(2) / BS EN 1993-1-8 Cl. 7.5.2 Tables 7.11 & 7.13 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "plastic_shear_resistance",
            "shear_utilization",
            "transverse_force_resistance",
            "transverse_force_utilization",
        ],
    },
)
@section(id="rhs-shear", title="Rectangular hollow section shear and web bearing resistance", root=True)
def calculate(
    section_depth: SectionDepth = 200.0,
    section_width: SectionWidth = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 250.0,
    eta: ShearBucklingEta = 1.0,
    stiff_bearing_length: StiffBearingLength = 100.0,
    load_position: HollowLoadPosition = 1,
    applied_transverse_force: DesignTransverseForce = 200.0,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-1/-2) cover nominal wall thickness t_t <= 40 mm"
    )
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
    assert manufacturing_process != 1 or delivery_condition != 3, (
        "Hot-finished hollow sections (BS EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    )
    assert delivery_condition != 1 or steel_grade <= 355, (
        "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    )
    assert delivery_condition == 1 or steel_grade != 235, (
        "S235 is only covered as non-alloy steel (S235JRH)"
    )
    assert manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420, (
        "BS EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Rectangular hollow section (RHS) with depth h_t, width b_t, "
            "wall thickness t_t, corner radii r_in and r_out, and EN 1993-1-1 "
            "principal axes y-y (major) and z-z (minor)."
        ),
        alt="Schematic rectangular hollow section of depth h_t, width b_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Evaluates shear parallel to depth h_{t} (webs) using A_{v,z} = A_{t} h_{t} / (b_{t} + h_{t}) "
            "(Cl. 6.2.6(3)(f)) and clear web height h_{w,c} = h_{t} - 2 t_{t}; swap h_{t} and b_{t} for width-parallel shear.\n"
            "- Evaluates full-width one-sided transverse sidewall yielding and buckling across both depth-h_{t} sidewalls "
            "(2 t_{t}) per BS EN 1993-1-8 Cl. 7.5.2 Tables 7.11 & 7.13 using clear height h_{w,c} = h_{t} - 2 t_{t} "
            "(γ_{M5} = 1.0; opposing-flange X-joints require an additional 0.8 buckling factor); excludes torsion and partial-width chord face bending."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(id="web-geometry", title="Clear web height"):
        clear_web_depth: Annotated[
            float,
            symbol(
                id="h_wc",
                glyph="h_{w,c}",
                description="Clear web height between flange walls (h_t - 2 t_t)",
                unit="mm",
            ),
        ] = section_depth - 2.0 * wall_thickness

    shear = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=material["yield_strength"],
        web_depth=clear_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        eta=eta,
        gamma_m0=na_factors["gamma_m0"],
    )

    bearing = hollow_web_bearing(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        yield_strength=material["yield_strength"],
        stiff_bearing_length=stiff_bearing_length,
        load_position=load_position,
        applied_transverse_force=applied_transverse_force,
        gamma_m0=na_factors["gamma_m0"],
        gamma_m1=na_factors["gamma_m1"],
    )

    return {
        "area": profile["area"],
        "shear_area_y": profile["shear_area_y"],
        "shear_area_z": profile["shear_area_z"],
        "clear_web_depth": clear_web_depth,
        "yield_strength": material["yield_strength"],
        "plastic_shear_resistance": shear["plastic_shear_resistance"],
        "shear_utilization": shear["shear_utilization"],
        "web_slenderness_ratio": shear["web_slenderness_ratio"],
        "shear_buckling_slenderness_limit": shear["shear_buckling_slenderness_limit"],
        "high_shear_reduction_factor": shear["high_shear_reduction_factor"],
        "effective_bearing_width": bearing["effective_bearing_width"],
        "sidewall_buckling_slenderness": bearing["sidewall_slenderness"],
        "sidewall_buckling_factor": bearing["sidewall_buckling_factor"],
        "sidewall_yielding_resistance": bearing["sidewall_yielding_resistance"],
        "sidewall_buckling_resistance": bearing["sidewall_buckling_resistance"],
        "transverse_force_resistance": bearing["transverse_force_resistance"],
        "transverse_force_utilization": bearing["transverse_force_utilization"],
    }
