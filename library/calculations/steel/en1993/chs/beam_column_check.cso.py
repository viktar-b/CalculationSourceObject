"""Composed ULS beam-column design check assembly for circular hollow sections (CHS)."""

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

from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_buckling,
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
from _cso_bindings.shared.en1993.resistance.shear import (
    calculate as shear_resistance,
)
from _cso_bindings.steel.en1993.chs.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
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
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    InteractionBucklingLengthY,
    InteractionBucklingLengthZ,
)
from shared.en1993.resistance.types import DesignShearForce

from .inputs import (
    BoundaryConditionFactor,
    BucklingLengthTorsion,
    FabricationQuality,
    OutsideDiameter,
    WallThickness,
)


@calculation(
    id="en1993-chs-beam-column-check",
    title="EN 1993: Circular hollow section ULS beam-column design check",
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
    id="chs-beam-column-check",
    title="Circular hollow section ULS beam-column design check",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    buckling_length_y: InteractionBucklingLengthY = 4000.0,
    buckling_length_z: InteractionBucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    applied_axial_force: DesignAxialForce = 250.0,
    applied_moment_y: DesignMomentY = 18.0,
    applied_moment_z: DesignMomentZ = 8.0,
    applied_shear: DesignShearForce = 100.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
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
            "- Evaluates Class 1–4 ULS CHS beam-column checks (closed tube, LTB not governing, Annex B Table B.1); Class 4 uses BS EN 1993-1-6:2007 Annex D.1.2 shell buckling with γ_{M1,sh} and ΔM_{Ed} = 0.\n"
            "- High shear V_{Ed} > 0.5 V_{pl,Rd} applies full-section Cl. 6.2.8 / 6.2.10 retention factor η_{V} = max(0, 1 - ρ_{V}) across axial and bending resistances (zero residual capacity at V_{Ed} >= V_{pl,Rd}).\n"
            "- Plastic shear check applies to Class 1–3; Class 4 shell shear buckling requires EN 1993-1-6."
        ),
    )
    annex = national_annex_factors(national_annex=national_annex)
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

    with document_section(
        id="classification-and-shell-buckling",
        title="Cross-section classification and Class 4 shell buckling",
    ):
        flat_web_depth: Final[Annotated[
            float,
            symbol(
                id="h_w_chs",
                glyph="h_{w,chs}",
                description="Flat web depth (zero for circular hollow sections)",
                unit="mm",
            ),
        ]] = 0.0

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
                description="CHS cross-section class (Table 5.2 sheet 3, 1 to 4)",
                unit="",
            ),
        ] = (
            1
            if profile["diameter_to_thickness_ratio"] <= 50.0 * epsilon_sec**2
            else 2
            if profile["diameter_to_thickness_ratio"] <= 70.0 * epsilon_sec**2
            else 3
            if profile["diameter_to_thickness_ratio"] <= 90.0 * epsilon_sec**2
            else 4
        )

        mid_surface_radius: Annotated[
            float,
            symbol(
                id="r_m",
                glyph="r_{m}",
                description="Middle-surface cylinder radius (d_out - t_t) / 2",
                unit="mm",
            ),
        ] = (outside_diameter - wall_thickness) / 2.0

        governing_shell_length: Annotated[
            float,
            symbol(
                id="L_sh_gov",
                glyph="L_{sh,gov}",
                description="Governing unstiffened shell length max(L_cr,y, L_cr,z)",
                unit="mm",
            ),
        ] = max(buckling_length_y, buckling_length_z)

        shell_length_parameter: Annotated[
            float,
            symbol(
                id="omega_x",
                glyph="ω_{x}",
                description="Dimensionless shell length parameter (EN 1993-1-6 Eq. (D.1))",
                unit="",
            ),
        ] = governing_shell_length / math.sqrt(mid_surface_radius * wall_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_lim",
                glyph='ω_{"lim"}',
                description="Long-cylinder boundary 0.5 r_m / t_t (EN 1993-1-6 Eq. (D.3)/(D.7))",
                unit="",
            ),
        ] = 0.5 * mid_surface_radius / wall_thickness

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional critical buckling stress factor (EN 1993-1-6 Annex D.1.2.1)",
                unit="",
            ),
        ] = (
            1.36
            - 1.83 / shell_length_parameter
            + 2.07 / shell_length_parameter**2
            if shell_length_parameter <= 1.7
            else 1.0
            if shell_length_parameter <= long_cylinder_limit
            else max(
                0.6,
                1.0
                + (0.2 / boundary_condition_factor)
                * (
                    1.0
                    - 2.0
                    * shell_length_parameter
                    * wall_thickness
                    / mid_surface_radius
                ),
            )
        )

        elastic_critical_stress: Annotated[
            float,
            symbol(
                id="sigma_xRcr",
                glyph='σ_{x,"Rcr"}',
                description="Elastic critical meridional buckling stress (EN 1993-1-6 Eq. (D.2))",
                unit="N/mm^2",
            ),
        ] = (
            buckling_stress_factor
            * STEEL_YOUNG_MODULUS
            * (wall_thickness / mid_surface_radius)
            / math.sqrt(3.0 * (1.0 - STEEL_POISSON_RATIO**2))
        )

        shell_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="bar(lambda)_{x}",
                description="Relative meridional shell slenderness (EN 1993-1-6 Eq. (8.17))",
                unit="",
            ),
        ] = math.sqrt(material["yield_strength"] / elastic_critical_stress)

        imperfection_amplitude: Annotated[
            float,
            symbol(
                id="Delta_wk",
                glyph="Δ_{w,k}",
                description="Characteristic geometric imperfection amplitude (EN 1993-1-6 Eq. (D.15))",
                unit="mm",
            ),
        ] = math.sqrt(mid_surface_radius * wall_thickness) / fabrication_quality

        imperfection_reduction_factor: Annotated[
            float,
            symbol(
                id="alpha_x",
                glyph="α_{x}",
                description="Meridional elastic imperfection reduction factor (EN 1993-1-6 Eq. (D.14))",
                unit="",
            ),
        ] = 0.62 / (
            1.0 + 1.91 * (imperfection_amplitude / wall_thickness) ** 1.44
        )

        plastic_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_xp",
                glyph="bar(lambda)_{x,p}",
                description="Plastic limit relative slenderness (β_x = 0.6, EN 1993-1-6 Eq. (8.16))",
                unit="",
            ),
        ] = math.sqrt(imperfection_reduction_factor / 0.4)

        shell_reduction_compression: Annotated[
            float,
            symbol(
                id="chi_x_c",
                glyph="χ_{x,c}",
                description="Meridional shell buckling factor in pure compression (λ̄_x0 = 0.2)",
                unit="",
            ),
        ] = (
            1.0
            if shell_slenderness <= 0.2
            else 1.0 - 0.6 * (shell_slenderness - 0.2) / (plastic_limit_slenderness - 0.2)
            if shell_slenderness < plastic_limit_slenderness
            else imperfection_reduction_factor / shell_slenderness**2
        )

        shell_reduction_bending: Annotated[
            float,
            symbol(
                id="chi_x_b",
                glyph="χ_{x,b}",
                description="Meridional shell buckling factor in pure bending (λ̄_x0 = 0.3, Eq. (D.17))",
                unit="",
            ),
        ] = (
            1.0
            if shell_slenderness <= 0.3
            else 1.0 - 0.6 * (shell_slenderness - 0.3) / (plastic_limit_slenderness - 0.3)
            if shell_slenderness < plastic_limit_slenderness
            else imperfection_reduction_factor / shell_slenderness**2
        )

    with document_section(
        id="classification-and-resistances",
        title="Effective properties, unreduced resistances, and buckling curve",
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Effective cross-sectional area in compression (χ_x,c A_t for Class 4; A_t for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            shell_reduction_compression * profile["area"]
            if section_class == 4
            else profile["area"]
        )

        effective_modulus_y: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Effective elastic section modulus (χ_x,b W_el for Class 4; W_el for Class 1–3)",
                unit="mm^3",
            ),
        ] = (
            shell_reduction_bending * profile["elastic_modulus_y"]
            if section_class == 4
            else profile["elastic_modulus_y"]
        )

        governing_modulus_y: Annotated[
            float,
            symbol(
                id="W_y_gov",
                glyph="W_{y,gov}",
                description="Governing section modulus (W_pl Class 1–2; W_el Class 3; W_eff Class 4)",
                unit="mm^3",
            ),
        ] = (
            profile["plastic_modulus_y"]
            if section_class <= 2
            else profile["elastic_modulus_y"]
            if section_class == 3
            else effective_modulus_y
        )

        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="γ_{c}",
                description="Cross-section partial factor (γ_M0 Class 1–3; γ_M1,sh Class 4)",
                unit="",
            ),
        ] = annex["gamma_m1_shell"] if section_class == 4 else annex["gamma_m0"]

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Unreduced design cross-section axial resistance (Cl. 6.2.4; EN 1993-1-6 for Class 4)",
                unit="kN",
            ),
        ] = (
            effective_area
            * material["yield_strength"]
            / (cross_section_partial_factor * 1000.0)
        )

        bending_resistance_y: Annotated[
            float,
            symbol(
                id="M_c_y_Rd",
                glyph='M_{"c,y,Rd"}',
                description="Unreduced design cross-section bending resistance (Cl. 6.2.5; EN 1993-1-6 for Class 4)",
                unit="kNm",
            ),
        ] = (
            governing_modulus_y
            * material["yield_strength"]
            / (cross_section_partial_factor * 1.0e6)
        )

        buckling_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_b_y_Rd_gov",
                glyph='M_{"b,y,Rd,gov"}',
                description="Unreduced member moment resistance with χ_LT = 1.0 (min(M_c,y,Rd, M_Rk / γ_M1))",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_y,
            governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6),
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_fb",
                glyph="α_{fb}",
                description="Flexural buckling imperfection factor (Table 6.2: a0/a hot-finished, c cold-formed)",
                unit="",
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
        )

    shear_cap = shear_resistance(
        shear_area=profile["shear_area_z"],
        yield_strength=material["yield_strength"],
        web_depth=flat_web_depth,
        web_thickness=wall_thickness,
        applied_shear=applied_shear,
        gamma_m0=annex["gamma_m0"],
    )

    buckling_y = flexural_buckling(
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        second_moment_of_area=profile["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    buckling_t = torsional_buckling(
        effective_area=effective_area,
        yield_strength=material["yield_strength"],
        radius_of_gyration_1=profile["radius_of_gyration_y"],
        radius_of_gyration_2=profile["radius_of_gyration_z"],
        shear_centre_offset=0.0,
        torsional_constant=profile["torsional_constant"],
        warping_constant=0.0,
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    with document_section(
        id="shear-reduced-resistances",
        title="High-shear reduced resistances (Cl. 6.2.8 / 6.2.10)",
    ):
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
        ] = shear_retention_factor * compression_resistance

        bending_resistance_y_v: Annotated[
            float,
            symbol(
                id="M_c_y_V_Rd",
                glyph='M_{"c,y,V,Rd"}',
                description="Shear-reduced cross-section bending resistance (Cl. 6.2.8)",
                unit="kNm",
            ),
        ] = shear_retention_factor * bending_resistance_y

        buckling_resistance_y_v: Annotated[
            float,
            symbol(
                id="N_b_y_V_Rd",
                glyph='N_{"b,y,V,Rd"}',
                description="Major-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(buckling_y["buckling_resistance"], compression_resistance_v)

        buckling_resistance_z_v: Annotated[
            float,
            symbol(
                id="N_b_z_V_Rd",
                glyph='N_{"b,z,V,Rd"}',
                description="Minor-axis buckling resistance capped by shear-reduced cross-section capacity",
                unit="kN",
            ),
        ] = min(buckling_z["buckling_resistance"], compression_resistance_v)

        buckling_moment_resistance_y_v: Annotated[
            float,
            symbol(
                id="M_b_y_V_Rd",
                glyph='M_{"b,y,V,Rd"}',
                description="Active member moment resistance capped by shear-reduced bending capacity",
                unit="kNm",
            ),
        ] = min(buckling_moment_resistance_y, bending_resistance_y_v)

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
            else compression_resistance
        )

        cs_bending_resistance_input: Annotated[
            float,
            symbol(
                id="M_c_cs",
                glyph='M_{"c,cs"}',
                description="Positive bending resistance input forwarded to Cl. 6.2.9 cross-section interaction",
                unit="kNm",
            ),
        ] = (
            bending_resistance_y_v
            if shear_retention_factor > 0.0
            else bending_resistance_y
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
            else buckling_y["buckling_resistance"]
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
            else buckling_z["buckling_resistance"]
        )

        mb_moment_resistance_input: Annotated[
            float,
            symbol(
                id="M_by_mb",
                glyph='M_{"by,mb"}',
                description="Positive member moment resistance input forwarded to Cl. 6.3.3 check",
                unit="kNm",
            ),
        ] = (
            buckling_moment_resistance_y_v
            if shear_retention_factor > 0.0
            else buckling_moment_resistance_y
        )

    cs_cap = interaction_cross_section(
        section_class=section_class,
        profile_family=2,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=cs_axial_resistance_input,
        moment_resistance_y=cs_bending_resistance_input,
        moment_resistance_z=cs_bending_resistance_input,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    member_cap = interaction_member_annex_b(
        section_class=section_class,
        annex_b_section_type=2,
        torsional_susceptibility=1,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        buckling_resistance_y=mb_buckling_resistance_y_input,
        buckling_resistance_z=mb_buckling_resistance_z_input,
        buckling_moment_resistance_y=mb_moment_resistance_input,
        moment_resistance_z_m1=mb_moment_resistance_input,
        slenderness_y=buckling_y["slenderness"],
        slenderness_z=buckling_z["slenderness"],
        c_my=c_my,
        c_mz=c_mz,
        c_mlt=1.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
    )

    with document_section(
        id="uls-design-checks",
        title="Ultimate limit state utilization checks",
    ):
        unreduced_governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_0_Rd",
                glyph='N_{"b,0,Rd"}',
                description="Unreduced governing design compression resistance min(N_c,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(
            compression_resistance,
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design compression resistance min(N_c,V,Rd, N_b,y,Rd, N_b,z,Rd, N_b,T,Rd)",
                unit="kN",
            ),
        ] = min(compression_resistance_v, unreduced_governing_buckling_resistance)

        unreduced_active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_0",
                glyph='M_{"Rd,0"}',
                description="Unreduced active major-axis bending resistance min(M_c,y,Rd, M_b,y,Rd,gov)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y, buckling_moment_resistance_y)

        active_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd_act",
                glyph='M_{"Rd,act"}',
                description="Active major-axis bending resistance min(M_c,y,V,Rd, M_b,y,V,Rd)",
                unit="kNm",
            ),
        ] = min(bending_resistance_y_v, buckling_moment_resistance_y_v)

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
            id="chs-shell-shear-exemption",
            targets=("shear_utilization",),
            explanation=(
                "CHS cross-section is Class 1–3 (d_out / t_t <= 90 ε^2); "
                "Class 4 cylindrical shell shear buckling follows BS EN 1993-1-6"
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
                description="Bending utilization M_y,Ed / M_Rd,act with LTB not governing (Cl. 6.2.5 / 6.2.8)",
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
            explanation="Major-axis bending utilization does not exceed 1.0 (EN 1993-1-1 Cl. 6.2.5 / 6.2.8)",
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
