"""Combined axial compression and biaxial bending interaction for circular hollow sections (CHS)."""

import math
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

from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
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

from .inputs import (
    BoundaryConditionFactor,
    FabricationQuality,
    OutsideDiameter,
    WallThickness,
)


@calculation(
    id="en1993-chs-interaction",
    title="EN 1993: Circular hollow section axial and biaxial bending interaction",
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
    id="chs-interaction",
    title="Combined axial compression and biaxial bending interaction",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    applied_axial_force: DesignAxialForce = 300.0,
    applied_moment_y: DesignMomentY = 20.0,
    applied_moment_z: DesignMomentZ = 10.0,
    buckling_length_y: InteractionBucklingLengthY = 4000.0,
    buckling_length_z: InteractionBucklingLengthZ = 4000.0,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
) -> CalculationResults:
    assert wall_thickness < outside_diameter / 2.0, (
        "Wall thickness must be less than half the outside diameter (t_t < d_out / 2)"
    )
    assert manufacturing_process != 2 or wall_thickness <= 40.0, (
        "Cold-formed hollow sections (BS EN 10219-2) cover nominal wall thickness t_t <= 40 mm"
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
            "- Closed circular hollow sections are not susceptible to LTB or torsional deformations (Cl. 6.3.2.1(2)), so χ_{LT} = 1.0 and Annex B Table B.1 governs.\n"
            "- Covers Class 1–4 tubes; Class 4 (d_{out}/t_{t} > 90 ε^2) applies BS EN 1993-1-6:2007 Annex D.1.2 shell buckling at L_{sh} = max(L_{cr,y}, L_{cr,z}) with γ_{M1,sh} and ΔM_{Ed} = 0.\n"
            "- Uses basic yield f_{yb} for cold-formed tubes, Table 6.2 curves a0/a or c, and excludes high-shear reduction and torsion."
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
        title="Effective section properties, resistances, and buckling curve",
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
                description="Design cross-section axial resistance (Cl. 6.2.4; EN 1993-1-6 for Class 4)",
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
                description="Design cross-section bending resistance about y-y and z-z (Cl. 6.2.5; EN 1993-1-6 for Class 4)",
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
                description="Member moment resistance with χ_LT = 1.0 (min(M_c,y,Rd, M_Rk / γ_M1))",
                unit="kNm",
            ),
        ] = min(
            bending_resistance_y,
            governing_modulus_y * material["yield_strength"] / (annex["gamma_m1"] * 1.0e6),
        )

        ltb_reduction_factor: Final[Annotated[
            float,
            symbol(
                id="chi_LT_gov",
                glyph='χ_{"LT,gov"}',
                description="LTB reduction factor (1.0 for closed CHS per Cl. 6.3.2.1(2))",
                unit="",
            ),
        ]] = 1.0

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

    cs = interaction_cross_section(
        section_class=section_class,
        profile_family=2,
        applied_axial_force=applied_axial_force,
        applied_moment_y=applied_moment_y,
        applied_moment_z=applied_moment_z,
        axial_resistance=compression_resistance,
        moment_resistance_y=bending_resistance_y,
        moment_resistance_z=bending_resistance_y,
        web_area_ratio=0.0,
        flange_area_ratio=0.0,
        delta_moment_y=0.0,
        delta_moment_z=0.0,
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
