"""Combined axial compression and biaxial bending interaction for square hollow sections (SHS)."""

import math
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

from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.steel.en1993.shs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)
from shared.en1993.resistance.interaction_types import (
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    InteractionBucklingLengthY,
    InteractionBucklingLengthZ,
)

from .inputs import SectionDepth, WallThickness


@calculation(
    id="en1993-shs-interaction",
    title="EN 1993: Square hollow section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
            "k_yy",
            "k_yz",
            "k_zy",
            "k_zz",
            "member_interaction_ratio",
            "governing_utilization",
        ],
    },
)
@section(
    id="shs-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 200.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 600.0,
    applied_moment_y: DesignMomentY = 60.0,
    applied_moment_z: DesignMomentZ = 30.0,
    buckling_length_y: InteractionBucklingLengthY = 4000.0,
    buckling_length_z: InteractionBucklingLengthZ = 4000.0,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
) -> CalculationResults:
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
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
            "- Closed square hollow sections (I_{y} = I_{z}) are not susceptible to LTB or torsional deformations (Cl. 6.3.2.1(2)), so χ_{LT} = 1.0 and Annex B Table B.1 governs.\n"
            "- Covers Class 1–3 sections under pure-compression plate limits (c/t_{t} <= 42 ε); Class 4 eccentric-shift (e_{N}) interaction is deferred.\n"
            "- Uses basic yield f_{yb} for cold-formed tubes, Table 6.2 curves a0/a (hot-finished) or c (cold-formed), and excludes high-shear reduction and torsion."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    profile = section_properties(
        section_depth=section_depth,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        density=constants["density"],
    )
    material = hollow_section_strength(
        thickness=wall_thickness,
        steel_grade=steel_grade,
        manufacturing_process=manufacturing_process,
        delivery_condition=delivery_condition,
    )

    with document_section(
        id="classification-and-resistances",
        title="Cross-section classification, resistances, and buckling curve",
    ):
        epsilon_sec: Annotated[
            float,
            symbol(
                id="eps_sec",
                glyph="ε_{sec}",
                description="Steel grade factor sqrt(235 / f_y)",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="SHS internal-wall pure-compression class (Table 5.2 sheet 1; Class 4 rejected by guard)",
                unit="",
                conditional="table",
            ),
        ] = (
            1
            if profile["web_slenderness_ratio"] <= 33.0 * epsilon_sec
            else 2
            if profile["web_slenderness_ratio"] <= 38.0 * epsilon_sec
            else 3
            if profile["web_slenderness_ratio"] <= 42.0 * epsilon_sec
            else 4
        )

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing section modulus (W_pl Class 1–2; W_el Class 3)",
                unit="mm^3",
                conditional="table",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
        )

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design cross-section axial resistance (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = profile["area"] * material["yield_strength"] / (annex["gamma_m0"] * 1000.0)

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design cross-section bending resistance about y-y and z-z (Cl. 6.2.5)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m0"] * 1.0e6)

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Member moment resistance with χ_LT = 1.0 (M_Rk / γ_M1)",
                unit="kNm",
            ),
        ] = governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6)

        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="LTB reduction factor (1.0 for closed SHS per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ] = 1.0

        wall_area_ratio: Annotated[
            float,
            symbol(
                id="r_aw",
                glyph="r_{aw}",
                description="Symmetric wall area ratio (A_t - 2 h_t t_t) / A_t (Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = max(
            (profile["area"] - 2.0 * section_depth * wall_thickness) / profile["area"],
            0.0,
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_fb",
                glyph="α_{fb}",
                description="Flexural buckling imperfection factor (Table 6.2: a0/a hot-finished, c cold-formed)",
                unit="",
                conditional="table",
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
        )

    buckling_y = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=profile["area"],
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=3,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_y,
        web_area_ratio=wall_area_ratio,
        flange_area_ratio=wall_area_ratio,
    )

    member = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=buckling_y["buckling_resistance"],
        buckling_resistance_z=buckling_z["buckling_resistance"],
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=buckling_moment_resistance_y,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=1.0,
    )

    with document_section(
        id="governing-interaction",
        title="Governing interaction utilization",
    ):
        governing_utilization: Annotated[
            float,
            symbol(
                id="U_gov",
                glyph='U_{"gov"}',
                description="Governing utilization across Cl. 6.2.9 cross-section and Cl. 6.3.3 member checks (<= 1.0 required)",
                unit="",
            ),
        ] = max(cs["cross_section_utilization"], member["governing_interaction_ratio"])

    return {
        "section_class": section_class,
        "yield_strength": material["yield_strength"],
        "compression_resistance": compression_resistance,
        "bending_resistance_y": bending_resistance_y,
        "bending_resistance_z": bending_resistance_y,
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance_y": buckling_moment_resistance_y,
        "reduced_moment_resistance_y": cs["reduced_moment_resistance_y"],
        "reduced_moment_resistance_z": cs["reduced_moment_resistance_z"],
        "cross_section_utilization": cs["cross_section_utilization"],
        "k_yy": member["k_yy"],
        "k_yz": member["k_yz"],
        "k_zy": member["k_zy"],
        "k_zz": member["k_zz"],
        "interaction_ratio_6_61": member["interaction_ratio_6_61"],
        "interaction_ratio_6_62": member["interaction_ratio_6_62"],
        "member_interaction_ratio": member["governing_interaction_ratio"],
        "governing_utilization": governing_utilization,
    }
