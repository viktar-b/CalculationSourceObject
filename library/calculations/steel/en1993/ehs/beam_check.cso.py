"""Composed ULS beam design check assembly for elliptical hollow sections (EHS)."""

import math
from typing import Annotated, Final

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

from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.ehs.bending_ltb import (
    calculate as ehs_bending_ltb,
)
from _cso_bindings.steel.en1993.ehs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import (
    LoadHeightZg,
    LtbBucklingLength,
    MomentFactorC1,
    MomentFactorC2,
)
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from shared.en1993.resistance.interaction_types import DesignMomentY
from shared.en1993.resistance.types import DesignShearForce

from .inputs import (
    BendingAxis,
    BoundaryConditionFactor,
    FabricationQuality,
    MajorOuterDiameter,
    MinorOuterDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-ehs-beam-check",
    title="EN 1993: Elliptical hollow section ULS beam design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.6, 6.2.8 & 6.3.2.2 / BS EN 1993-1-6:2007",
        "keyOutputs": [
            "section_class",
            "plastic_shear_resistance",
            "governing_bending_resistance",
            "governing_utilization",
        ],
    },
)
@section(
    id="ehs-beam-check",
    title="Elliptical hollow section ULS beam design check",
    root=True,
)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    bending_axis: BendingAxis = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
    buckling_length_lt: LtbBucklingLength = 6000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    applied_moment_y: DesignMomentY = 80.0,
    applied_shear: DesignShearForce = 200.0,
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
            "Elliptical hollow section (EHS) with outer diameters h_t and b_t, "
            "wall thickness t_t, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Evaluates ULS EHS beam checks under non-negative M_{Ed} and V_{Ed} (reduces identically to CHS beam check when h_{t} = b_{t}); LTB applies to major-axis (y-y) beams with h_{t} > b_{t}.\n"
            "- Forwards ρ_{V} from Cl. 6.2.6(3)(g) curved-tube shear (A_{v,z} = 2 A / π) into Cl. 6.2.8 bending and Cl. 6.3.2.2 LTB.\n"
            "- Plastic shear check applies to Class 1–3 bending sections; Class 4 thin-walled shells require EN 1993-1-6 shear buckling verification."
        ),
    )

    annex = national_annex_factors(national_annex=national_annex)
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

    with document_section(
        id="beam-section-parameters",
        title="Closed curved hollow-section shear area",
    ):
        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z_chk",
                glyph="A_{v,z,chk}",
                description="Closed curved hollow-tube shear area 2 A_t / π (EN 1993-1-1 Cl. 6.2.6(3)(g))",
                unit="mm^2",
            ),
        ] = 2.0 * profile["area"] / math.pi

        flat_web_depth: Final[Annotated[
            float,
            symbol(
                id="h_w_ehs",
                glyph="h_{w,ehs}",
                description="Flat web depth (zero for curved elliptical hollow sections)",
                unit="mm",
            ),
        ]] = 0.0

    shear_cap = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=material["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        gamma_m0=annex["gamma_m0"],
    )

    bend_cap = ehs_bending_ltb(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        national_annex=national_annex,
        bending_axis=bending_axis,
        shell_length=shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        rho_v=shear_cap["high_shear_reduction_factor"],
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
            id="ehs-shell-shear-exemption",
            targets=("shear_utilization",),
            explanation=(
                "Cross-section is Class 1–3 in bending (D_e,b / t_t <= 90 ε^2); "
                "Class 4 thin-walled elliptical shells require EN 1993-1-6 shear buckling verification"
            ),
            predicate=bend_cap["section_class"] <= 3,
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
                description="Cross-section bending utilization M_Ed / M_c,Rd (Cl. 6.2.5 / 6.2.8)",
                unit="",
            ),
        ] = (
            applied_moment_y / bend_cap["bending_resistance"]
            if bend_cap["bending_resistance"] > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_utilization
            + applied_moment_y / bend_cap["unreduced_bending_resistance"]
        )
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Cross-section bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
            predicate=bending_utilization <= 1.0,
        )

        ltb_utilization: Annotated[
            float,
            symbol(
                id="u_LT",
                glyph="u_{LT}",
                description="Lateral-torsional buckling utilization M_Ed / M_b,Rd (Cl. 6.3.2.2; equals bending when h_t = b_t or z-z)",
                unit="",
            ),
        ] = (
            applied_moment_y / bend_cap["buckling_moment_resistance"]
            if bend_cap["buckling_moment_resistance"] > 0.0
            else bending_utilization
        )
        check(
            id="ltb-utilization",
            targets=("ltb_utilization",),
            explanation="Lateral-torsional buckling utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.2.2)",
            predicate=ltb_utilization <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam utilization across shear, bending, and LTB",
                unit="",
            ),
        ] = max(shear_utilization, bending_utilization, ltb_utilization)
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": bend_cap["section_class"],
        "high_shear_reduction_factor": shear_cap["high_shear_reduction_factor"],
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "bending_resistance": bend_cap["bending_resistance"],
        "buckling_moment_resistance": bend_cap["buckling_moment_resistance"],
        "governing_bending_resistance": bend_cap["governing_bending_resistance"],
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "ltb_utilization": ltb_utilization,
        "governing_utilization": governing_utilization,
    }
