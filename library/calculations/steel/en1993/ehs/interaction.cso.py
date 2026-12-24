"""Combined axial compression and biaxial bending interaction for elliptical hollow sections (EHS)."""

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

from _cso_bindings.shared.en1993.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.steel.en1993.ehs.bending_ltb import (
    calculate as ehs_bending_ltb,
)
from _cso_bindings.steel.en1993.ehs.compression import (
    calculate as ehs_compression,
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
from shared.en1993.resistance.interaction_types import (
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorLT,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    TorsionalSusceptibility,
)

from .inputs import (
    BoundaryConditionFactor,
    BucklingLengthY,
    BucklingLengthZ,
    FabricationQuality,
    MajorOuterDiameter,
    MinorOuterDiameter,
    WallThickness,
)


@calculation(
    id="en1993-ehs-interaction",
    title="EN 1993: Elliptical hollow section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.9, Cl. 6.3.3 & Annex B / BS EN 1993-1-6:2007 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "section_class",
            "cross_section_utilization",
            "member_interaction_ratio",
            "governing_utilization",
        ],
    },
)
@section(
    id="ehs-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 200.0,
    minor_outer_diameter: MinorOuterDiameter = 100.0,
    wall_thickness: WallThickness = 10.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 250.0,
    applied_moment_y: DesignMomentY = 25.0,
    applied_moment_z: DesignMomentZ = 8.0,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    torsional_susceptibility: TorsionalSusceptibility = 1,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
) -> CalculationResults:
    assert major_outer_diameter >= minor_outer_diameter, (
        "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    )
    assert minor_outer_diameter > 2.0 * wall_thickness, (
        "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"
    )
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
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
            "- Covers Class 1–4 elliptical hollow sections (reduces identically to CHS interaction when h_{t} = b_{t}); Class 4 uses BS EN 1993-1-6:2007 equivalent-cylinder shell buckling with γ_{M1,sh} and ΔM_{Ed} = 0.\n"
            "- Defaults to Annex B Table B.1 (χ_{LT} = 1.0); Table B.2 activates Cl. 6.3.2.2 LTB when h_{t} > b_{t}, whereas h_{t} = b_{t} always uses Table B.1.\n"
            "- Uses basic yield f_{yb} for cold-formed tubes, Table 6.2 curves a0/a or c, and excludes high-shear reduction."
        ),
    )

    with document_section(
        id="shell-length-and-susceptibility",
        title="Governing shell length and torsional susceptibility",
    ):
        governing_shell_length: Annotated[
            float,
            symbol(
                id="L_sh_gov",
                glyph="L_{sh,gov}",
                description="Governing unstiffened shell length max(L_cr,y, L_cr,z) for Class 4 shell checks",
                unit="mm",
            ),
        ] = max(buckling_length_y, buckling_length_z)

        effective_torsional_susceptibility: Annotated[
            int,
            symbol(
                id="m_tor_eff",
                glyph='m_{"tor,eff"}',
                description="Active torsional susceptibility (1 = Table B.1 forced when h_t = b_t; 2 = Table B.2)",
                unit="",
            ),
        ] = (
            1
            if major_outer_diameter <= minor_outer_diameter
            else torsional_susceptibility
        )

        active_c_mlt: Annotated[
            float,
            symbol(
                id="C_mLT_act",
                glyph='C_{"mLT,act"}',
                description="Active LTB equivalent moment factor (1.0 under Table B.1)",
                unit="",
            ),
        ] = 1.0 if effective_torsional_susceptibility == 1 else c_mlt

    comp = ehs_compression(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        national_annex=national_annex,
        buckling_length_y=buckling_length_y,
        buckling_length_z=buckling_length_z,
        buckling_length_t=governing_shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
    )

    bend_y = ehs_bending_ltb(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        national_annex=national_annex,
        bending_axis=1,
        shell_length=governing_shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        rho_v=0.0,
    )

    bend_z = ehs_bending_ltb(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        national_annex=national_annex,
        bending_axis=2,
        shell_length=governing_shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        buckling_length_lt=buckling_length_lt,
        moment_factor_c1=moment_factor_c1,
        moment_factor_c2=moment_factor_c2,
        load_height_zg=load_height_zg,
        rho_v=0.0,
    )

    with document_section(
        id="interaction-resistances",
        title="Governing class and active bending resistances",
    ):
        section_class: Annotated[
            int,
            symbol(
                id="C_class",
                glyph='C_{"class"}',
                description="Governing cross-section class across compression and bending (1 to 4)",
                unit="",
            ),
        ] = max(comp["section_class"], bend_y["section_class"], bend_z["section_class"])

        interaction_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_int",
                glyph="W_{y,int}",
                description="Active major-axis modulus (W_pl Class 1–2; W_el/W_eff Class 3–4)",
                unit="mm^3",
            ),
        ] = (
            bend_y["governing_section_modulus"]
            if section_class <= 2
            else bend_y["effective_modulus"]
        )

        interaction_modulus_z: Annotated[
            float,
            symbol(
                id="W_z_int",
                glyph="W_{z,int}",
                description="Active minor-axis modulus (W_pl Class 1–2; W_el/W_eff Class 3–4)",
                unit="mm^3",
            ),
        ] = (
            bend_z["governing_section_modulus"]
            if section_class <= 2
            else bend_z["effective_modulus"]
        )

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Design major-axis cross-section bending resistance for interaction",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_y
            * bend_y["yield_strength"]
            / (bend_y["cross_section_partial_factor"] * 1.0e6)
        )

        bending_resistance_z: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph='M_{"c,z,Rd"}',
                description="Design minor-axis cross-section bending resistance for interaction",
                unit="kNm",
            ),
        ] = (
            interaction_modulus_z
            * bend_z["yield_strength"]
            / (bend_z["cross_section_partial_factor"] * 1.0e6)
        )

        moment_resistance_y_m1: Annotated[
            float,
            symbol(
                id="M_y_M1_Rd",
                glyph='M_{"y,M1,Rd"}',
                description="Major-axis member moment resistance without LTB reduction",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_y,
            interaction_modulus_y
            * bend_y["yield_strength"]
            / (bend_y["gamma_m1"] * 1.0e6),
        )

        moment_resistance_z_m1: Annotated[
            float,
            symbol(
                id="M_z_M1_Rd",
                glyph='M_{"z,M1,Rd"}',
                description="Minor-axis member moment resistance (no LTB about z-z)",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_z,
            interaction_modulus_z
            * bend_z["yield_strength"]
            / (bend_z["gamma_m1"] * 1.0e6),
        )

        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="Active LTB reduction factor (1.0 under Table B.1 or when h_t = b_t)",
                unit="",
            ),
        ] = (
            1.0
            if effective_torsional_susceptibility == 1
            else bend_y["ltb_reduction_factor"]
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance for Cl. 6.3.3",
                unit="kNm",
            ),
        ] = (
            moment_resistance_y_m1
            if effective_torsional_susceptibility == 1
            else min(
                bend_y["buckling_moment_resistance"],
                ltb_reduction_factor * moment_resistance_y_m1,
            )
        )

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=2,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=comp["compression_resistance"],
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_z,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=effective_torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=comp["buckling_resistance_y"],
        buckling_resistance_z=comp["buckling_resistance_z"],
        buckling_moment_resistance_y=buckling_moment_resistance_y,
        moment_resistance_z_m1=moment_resistance_z_m1,
        slenderness_y=comp["slenderness_y"],
        slenderness_z=comp["slenderness_z"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=active_c_mlt,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
        "yield_strength": comp["yield_strength"],
        "compression_resistance": comp["compression_resistance"],
        "bending_resistance_y": bending_resistance_y,
        "bending_resistance_z": bending_resistance_z,
        "buckling_resistance_y": comp["buckling_resistance_y"],
        "buckling_resistance_z": comp["buckling_resistance_z"],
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
