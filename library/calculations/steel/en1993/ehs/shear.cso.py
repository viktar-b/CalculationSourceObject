"""Plastic shear resistance and Cl. 6.2.8 high-shear reduction for elliptical hollow sections (EHS)."""

from typing import Annotated, Final

from cso_python import (
    CalculationResults,
    bounds,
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
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.ehs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import MajorOuterDiameter, MinorOuterDiameter, WallThickness


@calculation(
    id="en1993-ehs-shear",
    title="EN 1993: Elliptical hollow section shear resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "shear_area_z",
            "shear_area_y",
            "plastic_shear_resistance_z",
            "plastic_shear_resistance_y",
        ],
    },
)
@section(id="ehs-shear", title="Elliptical hollow section shear resistance", root=True)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_shear_z: Annotated[
        float,
        symbol(
            glyph="V_{Ed,z}",
            description="Applied design shear force parallel to major diameter h_t (z-z plane)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 250.0,
    applied_shear_y: Annotated[
        float,
        symbol(
            glyph="V_{Ed,y}",
            description="Applied design shear force parallel to minor diameter b_t (y-y plane)",
            unit="kN",
        ),
        bounds(ge=0.0),
    ] = 150.0,
) -> CalculationResults:
    assert major_outer_diameter >= minor_outer_diameter, (
        "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    )
    assert minor_outer_diameter > 2.0 * wall_thickness, (
        "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"
    )
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-1:2006) cover nominal wall thickness t_t <= 40 mm"
    )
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
            "Elliptical hollow section (EHS) with outer major diameter h_t, "
            "minor diameter b_t, wall thickness t_t, and EN 1993-1-1 principal axes y-y and z-z."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Uses plastic equilibrium EHS shear areas (Chan & Gardner) A_{v,z} = min(2 (h_{t} - t_{t}) t_{t}, A_{t}) "
            "parallel to h_{t} and A_{v,y} = min(2 (b_{t} - t_{t}) t_{t}, A_{t}) parallel to b_{t}; "
            "reduces identically to 2 A_{t} / π when h_{t} = b_{t}.\n"
            "- Flat-web shear-buckling slenderness is omitted (h_{w,ehs} = 0); shell shear buckling "
            "follows EN 1993-1-6. Excludes torsion and local transverse-load bearing."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(id="ehs-shear-areas", title="Elliptical hollow section shear areas"):
        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Shear area parallel to major diameter h_t (z-z shear plane)",
                unit="mm^2",
                comment="Chan & Gardner plastic shear area 2 (h_t - t_t) t_t, capped at gross area A_t",
            ),
        ] = min(
            2.0 * (major_outer_diameter - wall_thickness) * wall_thickness,
            profile["area"],
        )

        shear_area_y: Annotated[
            float,
            symbol(
                id="A_v_y",
                glyph="A_{v,y}",
                description="Shear area parallel to minor diameter b_t (y-y shear plane)",
                unit="mm^2",
                comment="Chan & Gardner plastic shear area 2 (b_t - t_t) t_t, capped at gross area A_t",
            ),
        ] = min(
            2.0 * (minor_outer_diameter - wall_thickness) * wall_thickness,
            profile["area"],
        )

        flat_web_depth: Final[
            Annotated[
                float,
                symbol(
                    id="h_w_ehs",
                    glyph="h_{w,ehs}",
                    description="Flat web depth (zero for elliptical hollow sections)",
                    unit="mm",
                ),
            ]
        ] = 0.0

    z_shear = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=material["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear_z,
        gamma_m0=na_factors["gamma_m0"],
    )

    y_shear = shear_resistance(
        shear_area=shear_area_y,
        yield_strength=material["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear_y,
        gamma_m0=na_factors["gamma_m0"],
    )

    return {
        "area": profile["area"],
        "yield_strength": material["yield_strength"],
        "shear_area_z": shear_area_z,
        "shear_area_y": shear_area_y,
        "plastic_shear_resistance_z": z_shear["plastic_shear_resistance"],
        "shear_utilization_z": z_shear["shear_utilization"],
        "high_shear_reduction_factor_z": z_shear["high_shear_reduction_factor"],
        "plastic_shear_resistance_y": y_shear["plastic_shear_resistance"],
        "shear_utilization_y": y_shear["shear_utilization"],
        "high_shear_reduction_factor_y": y_shear["high_shear_reduction_factor"],
    }
