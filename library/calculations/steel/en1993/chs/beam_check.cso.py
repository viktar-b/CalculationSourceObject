"""Composed ULS beam design check assembly for circular hollow sections (CHS)."""

import math
from typing import Annotated

from cso_python import (
    CalculationResults,
    applicable,
    calculation,
    check,
    document_section,
    figure,
    section,
    symbol,
    text,
)

from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.chs.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from shared.en1993.resistance.interaction_types import DesignMomentY
from shared.en1993.resistance.types import DesignShearForce

from .inputs import (
    BoundaryConditionFactor,
    FabricationQuality,
    OutsideDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-chs-beam-check",
    title="EN 1993: Circular hollow section ULS beam design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.6, 6.2.8 & 6.3.2.1 / BS EN 1993-1-6:2007",
        "keyOutputs": [
            "section_class",
            "plastic_shear_resistance",
            "bending_resistance",
            "shear_utilization",
            "bending_utilization",
            "governing_utilization",
        ],
    },
)
@section(
    id="chs-beam-check",
    title="Circular hollow section ULS beam design check",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
    applied_moment_y: DesignMomentY = 35.0,
    applied_shear: DesignShearForce = 120.0,
) -> CalculationResults:
    assert wall_thickness < outside_diameter / 2.0, (
        "Wall thickness must be less than half the outside diameter (t_t < d_out / 2)"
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
            "Circular hollow section (CHS) with outside diameter d_out, "
            "wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Evaluates ULS circular hollow section beam checks under non-negative M_{y,Ed} and V_{Ed}; LTB is not governing (M_{b,Rd} = M_{c,Rd}, Cl. 6.3.2.1(2)).\n"
            "- Forwards ρ_{V} from Cl. 6.2.6 shear resistance into Cl. 6.2.8 bending so high-shear moment reduction applies automatically whenever V_{Ed} > 0.5 V_{pl,Rd}.\n"
            "- Plastic shear verification applies to Class 1–3 tubes (d_{out}/t_{t} <= 90 ε^2); Class 4 cylindrical shells require EN 1993-1-6 shell shear buckling verification."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        outside_diameter=outside_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        shell_length=shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        young_modulus=constants["young_modulus"],
        density=constants["density"],
    )

    with document_section(
        id="beam-section-parameters",
        title="Shear area and cross-section partial factor",
    ):
        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_chk",
                glyph="A_{v,z,chk}",
                description="Shear area parallel to z-z and y-y axes (EN 1993-1-1 Cl. 6.2.6(3)(g), 2 A_t / π)",
                unit="mm^2",
            ),
        ] = 2.0 * effective["area"] / math.pi

        flat_web_depth: Annotated[
            float,
            symbol(
                id="h_w_chs",
                glyph="h_{w,chs}",
                description="Flat web depth (zero for circular hollow sections)",
                unit="mm",
            ),
        ] = 0.0

        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="γ_{c}",
                description="Governing cross-section partial factor (γ_M0 for Class 1–3; γ_M1,sh for Class 4)",
                unit="",
                conditional="table",
            ),
        ] = (
            annex["gamma_m1_shell"]
            if effective["section_class"] == 4
            else annex["gamma_m0"]
        )

    shear_cap = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=effective["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        gamma_m0=annex["gamma_m0"],
    )

    bending_cap = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=effective["yield_strength"],
        gamma_m0=cross_section_partial_factor,
        rho_v=shear_cap["high_shear_reduction_factor"],
        web_section_modulus=0.0,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        shear_utilization: Annotated[
            float,
            symbol(
                id="u_V_chk",
                glyph="u_{V,chk}",
                description="Design plastic shear utilization ratio V_Ed / V_pl,Rd (Cl. 6.2.6)",
                unit="",
            ),
        ] = applied_shear / shear_cap["plastic_shear_resistance"]
        applicable(
            id="chs-shell-shear-exemption",
            targets=("shear_utilization",),
            explanation=(
                "Cross-section is Class 1–3 (d_out / t_t <= 90 ε^2); "
                "Class 4 cylindrical shells require EN 1993-1-6 shell shear buckling verification"
            ),
            predicate=effective["section_class"] <= 3,
        )
        check(
            id="shear-utilization",
            targets=("shear_utilization",),
            explanation="Plastic shear utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.6)",
            predicate=shear_utilization <= 1.0,
        )

        bending_utilization: Annotated[
            float,
            symbol(
                id="u_My",
                glyph="u_{My}",
                description="Bending utilization M_y,Ed / M_c,Rd with LTB not governing (Cl. 6.2.5 / 6.2.8 / 6.3.2.1(2))",
                unit="",
                conditional="table",
            ),
        ] = (
            applied_moment_y / bending_cap["bending_resistance"]
            if bending_cap["bending_resistance"] > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_utilization
            + applied_moment_y / bending_cap["unreduced_bending_resistance"]
        )
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam utilization across shear and bending",
                unit="",
            ),
        ] = max(shear_utilization, bending_utilization)
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": effective["section_class"],
        "high_shear_reduction_factor": shear_cap["high_shear_reduction_factor"],
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "bending_resistance": bending_cap["bending_resistance"],
        "governing_bending_resistance": bending_cap["bending_resistance"],
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "governing_utilization": governing_utilization,
    }
