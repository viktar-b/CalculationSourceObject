"""Cross-section axial tension resistance for elliptical hollow sections (EHS)."""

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
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.tension import (
    calculate as tension_resistance,
)
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.annexes import NationalAnnex
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.resistance.types import NetAreaRatio

from .inputs import MajorOuterDiameter, MinorOuterDiameter, WallThickness


@calculation(
    id="en1993-ehs-tension",
    title="EN 1993: Elliptical hollow section tension resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.3 / EN 10210 / EN 10219",
        "keyOutputs": [
            "net_area",
            "plastic_tension_resistance",
            "ultimate_tension_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="ehs-tension", title="Elliptical hollow section tension resistance", root=True)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    net_area_ratio: NetAreaRatio = 1.0,
) -> CalculationResults:
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"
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
            "Elliptical hollow section (EHS) with outer diameters h_t and b_t, "
            "wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Net area A_{net} = r_{net} A_{t} models bolted, slotted, or gusset-plate cutout deductions "
            "(r_{net} = 1.0 for unperforated tubes).\n"
            "- Uses basic yield f_{y} and ultimate strength f_{u} from EN 10210-1 / EN 10219-1 and reduces identically to CHS tension when h_{t} = b_{t}."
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

    with document_section(id="net-area", title="Net cross-sectional area"):
        net_area: Annotated[
            float,
            symbol(
                id="A_net",
                glyph="A_{net}",
                description="Net cross-sectional area at holes or cutouts",
                unit="mm^2",
            ),
        ] = profile["area"] * net_area_ratio

    tension = tension_resistance(
        gross_area=profile["area"],
        net_area=net_area,
        yield_strength=material["yield_strength"],
        ultimate_strength=material["ultimate_strength"],
        gamma_m0=na_factors["gamma_m0"],
        gamma_m2=na_factors["gamma_m2"],
    )

    return {
        "area": profile["area"],
        "net_area": net_area,
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "plastic_tension_resistance": tension["plastic_tension_resistance"],
        "ultimate_tension_resistance": tension["ultimate_tension_resistance"],
        "tension_resistance": tension["tension_resistance"],
    }
