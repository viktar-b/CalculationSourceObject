"""Cross-section axial tension resistance for square hollow sections (SHS)."""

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
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.properties import (
    calculate as section_properties,
)
from standards.en1993.gen1.cen.clauses.annexes import NationalAnnex
from standards.en1993.gen1.cen.clauses.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from standards.en1993.gen1.cen.clauses.resistance.types import NetAreaRatio

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs-tension",
    title="EN 1993: Square hollow section tension resistance",
    metadata={
        "standard": "EN 1993-1-1 Cl. 6.2.3 / EN 10210 / EN 10219",
        "keyOutputs": [
            "plastic_tension_resistance",
            "ultimate_tension_resistance",
            "tension_resistance",
        ],
    },
)
@section(id="shs-tension", title="Square hollow section tension resistance", root=True)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    net_area_ratio: NetAreaRatio = 1.0,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (EN 10219-1/-2) cover nominal wall thickness t_t <= 40 mm"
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
    ), "Section side h_t must leave positive flat walls clear of inner and outer corner radii"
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
            "Square hollow section (SHS) with side h_t, wall thickness t_t, "
            "corner radii r_in and r_out, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic square hollow section of outer width and depth h_t, wall thickness t_t, inner corner radius r_in, outer corner radius r_out, and orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "- Net area A_{net} = r_{net} A_{t} models bolted, slotted, or gusset-plate cutout deductions "
            "(r_{net} = 1.0 for unperforated tubes).\n"
            "- Uses basic yield f_y and ultimate strength f_u from EN 10210-1 / EN 10219-1."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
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
