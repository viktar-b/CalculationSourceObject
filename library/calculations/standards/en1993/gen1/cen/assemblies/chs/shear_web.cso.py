"""Plastic shear resistance and high-shear reduction for circular hollow sections (CHS)."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.annexes import NationalAnnex
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.resistance.types import DesignShearForce

from .inputs import OutsideDiameter, WallThickness


@calculation(
    id="en1993-chs-shear",
    title="EN 1993: Circular hollow section shear resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.6 & 6.2.8 / EN 10210 / EN 10219",
        "keyOutputs": [
            "plastic_shear_resistance",
            "shear_utilization",
            "high_shear_reduction_factor",
        ],
    },
)
@section(id="chs-shear", title="Circular hollow section shear resistance", root=True)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_shear: DesignShearForce = 150.0,
) -> CalculationResults:
    assert wall_thickness < outside_diameter / 2.0, (
        "Wall thickness must be less than half the outside diameter (t_t < d_out / 2)"
    )
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (EN 10219-1:2006) cover nominal wall thickness t_t <= 40 mm"
    )
    assert manufacturing_process != 1 or delivery_condition != 3, (
        "Hot-finished hollow sections (EN 10210-1:2006) do not include thermomechanical (MH/MLH) grades"
    )
    assert delivery_condition != 1 or steel_grade <= 355, (
        "Non-alloy hollow sections (JRH/J0H/J2H/K2H) cover S235, S275, and S355 only"
    )
    assert delivery_condition == 1 or steel_grade != 235, (
        "S235 is only covered as non-alloy steel (S235JRH)"
    )
    assert manufacturing_process != 2 or delivery_condition != 2 or steel_grade != 420, (
        "EN 10219-1:2006 covers S420 only in thermomechanical condition (S420MH/MLH)"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Circular hollow section (CHS) with outside diameter d_out, "
            "wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Circular symmetry gives identical plastic shear resistance about y-y and z-z using "
            "A_{v} = 2 A_{t} / π (Cl. 6.2.6(3)(g)).\n"
            "- Flat-web shear-buckling slenderness is omitted (h_{w,chs} = 0); cylindrical shell shear "
            "buckling follows EN 1993-1-6. Excludes torsion and local transverse-load bearing."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        outside_diameter=outside_diameter,
        wall_thickness=wall_thickness,
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(id="web-basis", title="Flat-web parameter"):
        flat_web_depth: Final[Annotated[
            float,
            symbol(
                id="h_w_chs",
                glyph="h_{w,chs}",
                description="Flat web depth (zero for circular hollow sections)",
                unit="mm",
            ),
        ]] = 0.0

    shear = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=material["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        gamma_m0=na_factors["gamma_m0"],
    )

    return {
        "area": profile["area"],
        "shear_area_y": profile["shear_area_y"],
        "shear_area_z": profile["shear_area_z"],
        "yield_strength": material["yield_strength"],
        "plastic_shear_resistance": shear["plastic_shear_resistance"],
        "shear_utilization": shear["shear_utilization"],
        "high_shear_reduction_factor": shear["high_shear_reduction_factor"],
    }
