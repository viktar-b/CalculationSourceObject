"""Composed ULS beam-column design check assembly for elliptical hollow sections (EHS)."""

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

from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.interaction_cross_section import (
    calculate as interaction_cross_section,
)
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import (
    calculate as interaction_member_annex_b,
)
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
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
from shared.en1993.resistance.types import DesignShearForce

from .inputs import (
    BoundaryConditionFactor,
    BucklingLengthTorsion,
    BucklingLengthY,
    BucklingLengthZ,
    FabricationQuality,
    MajorOuterDiameter,
    MinorOuterDiameter,
    WallThickness,
)


@calculation(
    id="en1993-ehs-beam-column-check",
    title="EN 1993: Elliptical hollow section ULS beam-column design check",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4–6.2.10 & Cl. 6.3.1–6.3.3 Annex B / BS EN 1993-1-6:2007",
        "keyOutputs": [
            "section_class",
            "governing_buckling_resistance",
            "active_bending_resistance",
            "governing_utilization",
        ],
    },
)
@section(
    id="ehs-beam-column-check",
    title="Elliptical hollow section ULS beam-column design check",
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
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    buckling_length_lt: LtbBucklingLength = 4000.0,
    moment_factor_c1: MomentFactorC1 = 1.0,
    moment_factor_c2: MomentFactorC2 = 0.0,
    load_height_zg: LoadHeightZg = 0.0,
    torsional_susceptibility: TorsionalSusceptibility = 1,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    applied_axial_force: DesignAxialForce = 250.0,
    applied_moment_y: DesignMomentY = 30.0,
    applied_moment_z: DesignMomentZ = 8.0,
    applied_shear: DesignShearForce = 120.0,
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
            "- Evaluates Class 1–4 ULS EHS beam-column checks (reduces identically to CHS beam-column check when h_{t} = b_{t}); Class 4 uses BS EN 1993-1-6:2007 shell buckling with γ_{M1,sh} and ΔM_{Ed} = 0.\n"
            "- High shear V_{Ed} > 0.5 V_{pl,Rd} applies full-section Cl. 6.2.8 / 6.2.10 retention factor η_{V} = max(0, 1 - ρ_{V}) across axial and bending resistances (zero residual capacity at V_{Ed} >= V_{pl,Rd}).\n"
            "- Plastic shear check applies to Class 1–3 sections; Class 4 shells require EN 1993-1-6 shear buckling."
        ),
    )

    annex = national_annex_factors(national_annex=national_annex)

    with document_section(
        id="shell-length-and-susceptibility",
        title="Governing shell length and torsional susceptibility",
    ):
        flat_web_depth: Final[Annotated[
            float,
            symbol(
                id="h_w_ehs",
                glyph="h_{w,ehs}",
                description="Flat web depth (zero for curved elliptical hollow sections)",
                unit="mm",
            ),
        ]] = 0.0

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
        buckling_length_t=buckling_length_t,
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
        id="shear-setup",
        title="Closed curved hollow-section shear area",
    ):
        shear_area_z: Annotated[
            float,
            symbol(
                id="A_v_z",
                glyph="A_{v,z}",
                description="Closed curved hollow-tube shear area 2 A_t / π (EN 1993-1-1 Cl. 6.2.6(3)(g))",
                unit="mm^2",
            ),
        ] = 2.0 * comp["area"] / math.pi

    shear_cap = shear_resistance(
        shear_area=shear_area_z,
        yield_strength=comp["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        gamma_m0=annex["gamma_m0"],
    )

    with document_section(
        id="shear-reduced-and-governing-resistances",
        title="High-shear reduced resistances and governing capacities",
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
                description="Unreduced major-axis cross-section bending resistance",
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
                description="Unreduced minor-axis cross-section bending resistance",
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
                description="Unreduced major-axis member moment resistance without LTB reduction",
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
                description="Unreduced minor-axis member moment resistance",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_z,
            interaction_modulus_z
            * bend_z["yield_strength"]
            / (bend_z["gamma_m1"] * 1.0e6),
        )

        shear_retention_factor: Annotated[
            float,
            symbol(
                id="eta_V",
                glyph="η_{V}",
                description="Full-section Cl. 6.2.8 / 6.2.10 resistance retention factor max(0, 1 - ρ_V) under high shear",
                unit="",
            ),
        ] = max(0.0, 1.0 - shear_cap["high_shear_reduction_factor"])

        compression_resistance_v: Annotated[
            float,
            symbol(
                id="N_c_V_Rd",
                glyph='N_{"c,V,Rd"}',
                description="Shear-reduced cross-section axial resistance (Cl. 6.2.10)",
                unit="kN",
            ),
        ] = shear_retention_factor * comp["compression_resistance"]

        bending_resistance_y_v: Annotated[
            float,
            symbol(
                id="M_c_y_V_Rd",
                glyph='M_{"c,y,V,Rd"}',
                description="Shear-reduced major-axis cross-section bending resistance (Cl. 6.2.8)",
                unit="kNm",
            ),
        ] = shear_retention_factor * bending_resistance_y

        bending_resistance_z_v: Annotated[
            float,
            symbol(
                id="M_c_z_V_Rd",
                glyph='M_{"c,z,V,Rd"}',
                description="Shear-reduced minor-axis cross-section bending resistance (Cl. 6.2.8)",
                unit="kNm",
            ),
        ] = shear_retention_factor * bending_resistance_z

        buckling_resistance_y_v: Annotated[
            float,
            symbol(
                id="N_b_y_V_Rd",
                glyph='N_{"b,y,V,Rd"}',
                description="Major-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(comp["buckling_resistance_y"], compression_resistance_v)

        buckling_resistance_z_v: Annotated[
            float,
            symbol(
                id="N_b_z_V_Rd",
                glyph='N_{"b,z,V,Rd"}',
                description="Minor-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(comp["buckling_resistance_z"], compression_resistance_v)

        unreduced_governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_0_Rd",
                glyph='N_{"b,0,Rd"}',
                description="Unreduced governing design compression resistance min(N_c,Rd, N_b,Rd)",
                unit="kN",
            ),
        ] = min(comp["compression_resistance"], comp["buckling_resistance"])

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design compression resistance min(N_c,V,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(compression_resistance_v, unreduced_governing_buckling_resistance)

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

        unreduced_buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_0_Rd",
                glyph='M_{"b,y,0,Rd"}',
                description="Unreduced major-axis buckling moment resistance before high-shear capping",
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

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Active major-axis buckling moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(bending_resistance_y_v, unreduced_buckling_moment_resistance_y)

        moment_resistance_z_m1_v: Annotated[
            float,
            symbol(
                id="M_z_M1_V_Rd",
                glyph='M_{"z,M1,V,Rd"}',
                description="Minor-axis member moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(moment_resistance_z_m1, bending_resistance_z_v)

        unreduced_active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_0",
                glyph='M_{"Rd,0"}',
                description="Unreduced active major-axis bending resistance min(M_c,y,Rd, M_b,y,0,Rd)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y, unreduced_buckling_moment_resistance_y)

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,V,Rd, M_b,y,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y_v, buckling_moment_resistance_y)

        cs_axial_resistance_input: Annotated[
            float,
            symbol(
                id="N_c_cs",
                glyph='N_{"c,cs"}',
                description="Positive axial resistance input forwarded to Cl. 6.2.9 cross-section interaction",
                unit="kN",
            ),
        ] = (
            compression_resistance_v
            if shear_retention_factor > 0.0
            else comp["compression_resistance"]
        )

        cs_moment_resistance_y_input: Annotated[
            float,
            symbol(
                id="M_cy_cs",
                glyph='M_{"cy,cs"}',
                description="Positive major-axis bending resistance input forwarded to Cl. 6.2.9 check",
                unit="kNm",
            ),
        ] = (
            bending_resistance_y_v
            if shear_retention_factor > 0.0
            else bending_resistance_y
        )

        cs_moment_resistance_z_input: Annotated[
            float,
            symbol(
                id="M_cz_cs",
                glyph='M_{"cz,cs"}',
                description="Positive minor-axis bending resistance input forwarded to Cl. 6.2.9 check",
                unit="kNm",
            ),
        ] = (
            bending_resistance_z_v
            if shear_retention_factor > 0.0
            else bending_resistance_z
        )

        mb_buckling_resistance_y_input: Annotated[
            float,
            symbol(
                id="N_by_mb",
                glyph='N_{"by,mb"}',
                description="Positive major-axis buckling resistance input forwarded to Cl. 6.3.3 check",
                unit="kN",
            ),
        ] = (
            buckling_resistance_y_v
            if shear_retention_factor > 0.0
            else comp["buckling_resistance_y"]
        )

        mb_buckling_resistance_z_input: Annotated[
            float,
            symbol(
                id="N_bz_mb",
                glyph='N_{"bz,mb"}',
                description="Positive minor-axis buckling resistance input forwarded to Cl. 6.3.3 check",
                unit="kN",
            ),
        ] = (
            buckling_resistance_z_v
            if shear_retention_factor > 0.0
            else comp["buckling_resistance_z"]
        )

        mb_moment_resistance_y_input: Annotated[
            float,
            symbol(
                id="M_by_mb",
                glyph='M_{"by,mb"}',
                description="Positive major-axis member moment resistance input forwarded to Cl. 6.3.3 check",
                unit="kNm",
            ),
        ] = (
            buckling_moment_resistance_y
            if shear_retention_factor > 0.0
            else unreduced_buckling_moment_resistance_y
        )

        mb_moment_resistance_z_input: Annotated[
            float,
            symbol(
                id="M_bz_mb",
                glyph='M_{"bz,mb"}',
                description="Positive minor-axis member moment resistance input forwarded to Cl. 6.3.3 check",
                unit="kNm",
            ),
        ] = (
            moment_resistance_z_m1_v
            if shear_retention_factor > 0.0
            else moment_resistance_z_m1
        )

    cs_cap = interaction_cross_section(
        section_class=section_class,
        profile_family=2,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=cs_axial_resistance_input,
        moment_resistance_y=cs_moment_resistance_y_input,
        moment_resistance_z=cs_moment_resistance_z_input,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member_cap = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=effective_torsional_susceptibility,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=mb_buckling_resistance_y_input,
        buckling_resistance_z=mb_buckling_resistance_z_input,
        buckling_moment_resistance_y=mb_moment_resistance_y_input,
        moment_resistance_z_m1=mb_moment_resistance_z_input,
        slenderness_y=comp["slenderness_y"],
        slenderness_z=comp["slenderness_z"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=active_c_mlt,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        compression_utilization: Annotated[
            float,
            symbol(
                id="u_N",
                glyph="u_{N}",
                description="Member axial compression buckling utilization N_Ed / N_b,Rd (Cl. 6.3.1 / 6.2.10)",
                unit="",
            ),
        ] = (
            applied_axial_force / governing_buckling_resistance
            if governing_buckling_resistance > 0.0
            else 0.0
            if applied_axial_force == 0.0
            else shear_cap["shear_utilization"]
            + applied_axial_force / unreduced_governing_buckling_resistance
        )
        check(
            id="compression-utilization",
            targets=("compression_utilization",),
            explanation="Member axial compression utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.1)",
            predicate=compression_utilization <= 1.0,
        )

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
                "EHS cross-section is Class 1–3 (D_e / t_t <= 90 ε^2); "
                "Class 4 thin-walled elliptical shell shear buckling follows BS EN 1993-1-6"
            ),
            predicate=section_class <= 3,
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
                description="Major-axis bending utilization M_y,Ed / M_Rd,act (Cl. 6.2.5 / 6.2.8 / 6.3.2.2)",
                unit="",
            ),
        ] = (
            applied_moment_y / active_bending_resistance
            if active_bending_resistance > 0.0
            else 0.0
            if applied_moment_y == 0.0
            else shear_cap["shear_utilization"]
            + applied_moment_y / unreduced_active_bending_resistance
        )
        check(
            id="bending-utilization",
            targets=("bending_utilization",),
            explanation="Major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8 / 6.3.2.2)",
            predicate=bending_utilization <= 1.0,
        )

        cross_section_interaction_utilization: Annotated[
            float,
            symbol(
                id="u_cs_int",
                glyph='u_{"cs,int"}',
                description="Cross-section axial and biaxial bending interaction utilization (Cl. 6.2.9 / 6.2.10)",
                unit="",
            ),
        ] = (
            cs_cap["cross_section_utilization"]
            if shear_retention_factor > 0.0
            else 0.0
            if (
                applied_axial_force == 0.0
                and applied_moment_y == 0.0
                and applied_moment_z == 0.0
            )
            else shear_cap["shear_utilization"] + cs_cap["cross_section_utilization"]
        )

        member_interaction_utilization_6_61: Annotated[
            float,
            symbol(
                id="u_661_chk",
                glyph='u_{"6.61,chk"}',
                description="Member buckling interaction utilization Eq. (6.61) (Cl. 6.3.3 Annex B)",
                unit="",
            ),
        ] = (
            member_cap["interaction_ratio_6_61"]
            if shear_retention_factor > 0.0
            else 0.0
            if (
                applied_axial_force == 0.0
                and applied_moment_y == 0.0
                and applied_moment_z == 0.0
            )
            else shear_cap["shear_utilization"] + member_cap["interaction_ratio_6_61"]
        )

        member_interaction_utilization_6_62: Annotated[
            float,
            symbol(
                id="u_662_chk",
                glyph='u_{"6.62,chk"}',
                description="Member buckling interaction utilization Eq. (6.62) (Cl. 6.3.3 Annex B)",
                unit="",
            ),
        ] = (
            member_cap["interaction_ratio_6_62"]
            if shear_retention_factor > 0.0
            else 0.0
            if (
                applied_axial_force == 0.0
                and applied_moment_y == 0.0
                and applied_moment_z == 0.0
            )
            else shear_cap["shear_utilization"] + member_cap["interaction_ratio_6_62"]
        )

        check(
            id="cross-section-interaction-utilization",
            targets=("cross_section_interaction_utilization",),
            explanation="Cross-section axial-bending interaction utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.9 / 6.2.10)",
            predicate=cross_section_interaction_utilization <= 1.0,
        )
        check(
            id="member-interaction-6-61",
            targets=("member_interaction_utilization_6_61",),
            explanation="Member buckling interaction Eq. (6.61) does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.3)",
            predicate=member_interaction_utilization_6_61 <= 1.0,
        )
        check(
            id="member-interaction-6-62",
            targets=("member_interaction_utilization_6_62",),
            explanation="Member buckling interaction Eq. (6.62) does not exceed 1.0 (EN 1993-1-1 Cl. 6.3.3)",
            predicate=member_interaction_utilization_6_62 <= 1.0,
        )

        governing_utilization: Annotated[
            float,
            symbol(
                id="u_gov",
                glyph='u_{"gov"}',
                description="Governing ULS beam-column utilization across compression, shear, bending, and combined interaction",
                unit="",
            ),
        ] = max(
            compression_utilization,
            shear_utilization,
            bending_utilization,
            cross_section_interaction_utilization,
            member_interaction_utilization_6_61,
            member_interaction_utilization_6_62,
        )
        check(
            id="governing-utilization",
            targets=("governing_utilization",),
            explanation="Governing ULS beam-column utilization does not exceed 1.0",
            predicate=governing_utilization <= 1.0,
        )

    return {
        "section_class": section_class,
        "governing_buckling_resistance": governing_buckling_resistance,
        "plastic_shear_resistance": shear_cap["plastic_shear_resistance"],
        "active_bending_resistance": active_bending_resistance,
        "compression_utilization": compression_utilization,
        "shear_utilization": shear_utilization,
        "bending_utilization": bending_utilization,
        "cross_section_interaction_utilization": cross_section_interaction_utilization,
        "member_interaction_utilization_6_61": member_interaction_utilization_6_61,
        "member_interaction_utilization_6_62": member_interaction_utilization_6_62,
        "governing_utilization": governing_utilization,
    }
