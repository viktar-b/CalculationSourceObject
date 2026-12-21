"""Cross-section classification, effective bending modulus, and bending resistance for elliptical hollow sections (EHS)."""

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

from _cso_bindings.shared.en1993.material.hollow_section_strength import (
    calculate as hollow_section_strength,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.steel.en1993.ehs.properties import calculate as section_properties
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import ShearReductionFactor
from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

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
    id="en1993-ehs-bending",
    title="EN 1993: Elliptical hollow section bending resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5 & 6.2.8 / BS EN 1993-1-6:2007 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "equivalent_diameter",
            "section_class",
            "yield_strength",
            "cross_section_partial_factor",
            "effective_modulus",
            "governing_section_modulus",
            "bending_resistance",
        ],
    },
)
@section(
    id="ehs-bending",
    title="Elliptical hollow section cross-section bending resistance",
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
    rho_v: ShearReductionFactor = 0.0,
) -> CalculationResults:
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"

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
            "- Uses Chan & Gardner equivalent diameters: D_{e,y} = max(b_t^2/h_t, 0.4 h_t^2/b_t) for major-axis (y-y) bending and D_{e,z} = h_t^2/b_t for minor-axis (z-z) bending; both reduce to D_e = h_t (CHS) when h_t = b_t.\n"
            "- Applies Table 5.2 (sheet 3) tubular limits (50/70/90 ε_{t}^2) to D_e/t_t and EN 1993-1-6:2007 Annex D.1.2 shell buckling with γ_{M1,sh} for Class 4.\n"
            "- Evaluates cross-section bending resistance M_{c,Rd} only; excludes lateral-torsional buckling of unrestrained slender major-axis beams, biaxial bending, and axial force."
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
        id="equivalent-diameter-and-class",
        title="Equivalent diameter and cross-section classification",
    ):
        equivalent_diameter_y: Annotated[
            float,
            symbol(
                id="D_ey",
                glyph="D_{e,y}",
                description="Major-axis bending equivalent diameter max(b_t^2/h_t, 0.4 h_t^2/b_t)",
                unit="mm",
                comment="Chan & Gardner (2008): switches continuously at h_t/b_t = (2.5)^(1/3) ≈ 1.357",
            ),
        ] = max(
            minor_outer_diameter**2 / major_outer_diameter,
            0.4 * major_outer_diameter**2 / minor_outer_diameter,
        )

        equivalent_diameter_z: Annotated[
            float,
            symbol(
                id="D_ez",
                glyph="D_{e,z}",
                description="Minor-axis bending equivalent diameter (h_t^2 / b_t = 2 a^2 / b)",
                unit="mm",
                comment="Chan & Gardner (2008): curvature at flattest extreme fibre",
            ),
        ] = major_outer_diameter**2 / minor_outer_diameter

        equivalent_diameter: Annotated[
            float,
            symbol(
                id="D_eb",
                glyph="D_{e,b}",
                description="Active bending equivalent circular diameter for selected axis",
                unit="mm",
                conditional="table",
            ),
        ] = equivalent_diameter_y if bending_axis == 1 else equivalent_diameter_z

        equivalent_slenderness_ratio: Annotated[
            float,
            symbol(
                id="D_eb_t",
                glyph="D_{e,b}/t_{t}",
                description="Active equivalent diameter-to-thickness ratio",
                unit="",
            ),
        ] = equivalent_diameter / wall_thickness

        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in bending about selected axis (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3) applied to D_e,b / t_t",
                conditional="table",
            ),
        ] = (
            1
            if equivalent_slenderness_ratio <= 50.0 * epsilon**2
            else 2
            if equivalent_slenderness_ratio <= 70.0 * epsilon**2
            else 3
            if equivalent_slenderness_ratio <= 90.0 * epsilon**2
            else 4
        )

        active_plastic_modulus: Annotated[
            float,
            symbol(
                id="W_pl_act",
                glyph="W_{pl,act}",
                description="Plastic section modulus about active bending axis",
                unit="mm^3",
                conditional="table",
            ),
        ] = profile["plastic_modulus_y"] if bending_axis == 1 else profile["plastic_modulus_z"]

        active_elastic_modulus: Annotated[
            float,
            symbol(
                id="W_el_act",
                glyph="W_{el,act}",
                description="Elastic section modulus about active bending axis",
                unit="mm^3",
                conditional="table",
            ),
        ] = profile["elastic_modulus_y"] if bending_axis == 1 else profile["elastic_modulus_z"]

    with document_section(
        id="shell-buckling",
        title="Equivalent-cylinder meridional shell buckling (BS EN 1993-1-6:2007)",
    ):
        mid_surface_radius: Annotated[
            float,
            symbol(
                id="r_me",
                glyph="r_{m,e}",
                description="Mid-surface radius of equivalent circular cylinder",
                unit="mm",
            ),
        ] = (equivalent_diameter - wall_thickness) / 2.0

        shell_length_parameter: Annotated[
            float,
            symbol(
                id="omega_x",
                glyph="ω_{x}",
                description="Dimensionless shell length parameter",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.1)",
            ),
        ] = shell_length / math.sqrt(mid_surface_radius * wall_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_lim",
                glyph='ω_{"lim"}',
                description="Long-cylinder dimensionless length threshold (0.5 r_m,e / t_t)",
                unit="",
            ),
        ] = 0.5 * mid_surface_radius / wall_thickness

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional critical buckling stress factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eqs. (D.3)–(D.9)",
            ),
        ] = (
            1.36
            - 1.83 / shell_length_parameter
            + 2.07 / shell_length_parameter**2
            if shell_length_parameter < 1.7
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
                description="Elastic critical meridional buckling stress",
                unit="N/mm^2",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.2)",
            ),
        ] = (
            buckling_stress_factor
            * STEEL_YOUNG_MODULUS
            * (wall_thickness / mid_surface_radius)
            / math.sqrt(3.0 * (1.0 - STEEL_POISSON_RATIO**2))
        )

        imperfection_amplitude: Annotated[
            float,
            symbol(
                id="Delta_wk",
                glyph="Δ_{w,k}",
                description="Characteristic geometric imperfection amplitude",
                unit="mm",
                comment="BS EN 1993-1-6 Annex D.1.2.2 Eq. (D.15), Table D.2",
            ),
        ] = math.sqrt(mid_surface_radius * wall_thickness) / fabrication_quality

        imperfection_reduction_factor: Annotated[
            float,
            symbol(
                id="alpha_x",
                glyph="α_{x}",
                description="Meridional elastic imperfection reduction factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2 Eq. (D.14)",
            ),
        ] = 0.62 / (
            1.0 + 1.91 * (imperfection_amplitude / wall_thickness) ** 1.44
        )

        shell_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="bar(lambda)_{x}",
                description="Relative meridional shell slenderness",
                unit="",
            ),
        ] = math.sqrt(material["yield_strength"] / elastic_critical_stress)

        squash_limit_slenderness: Final[Annotated[
            float,
            symbol(
                id="lambda_x0",
                glyph="bar(lambda)_{x,0}",
                description="Squash limit relative slenderness for pure global bending",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2 Eq. (D.17): 0.20 + 0.10 (σ_{xE,M}/σ_{xE})",
            ),
        ]] = 0.3

        plastic_range_factor: Final[Annotated[
            float,
            symbol(
                id="beta_x",
                glyph="β_{x}",
                description="Plastic range factor (interaction exponent η = 1.0)",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2",
            ),
        ]] = 0.6

        plastic_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_xp",
                glyph="bar(lambda)_{x,p}",
                description="Plastic limit relative slenderness",
                unit="",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.16)",
            ),
        ] = math.sqrt(imperfection_reduction_factor / (1.0 - plastic_range_factor))

        buckling_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_x",
                glyph="χ_{x}",
                description="Meridional shell buckling reduction factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eqs. (8.13)–(8.15), η = 1.0",
            ),
        ] = (
            1.0
            if shell_slenderness <= squash_limit_slenderness
            else 1.0
            - plastic_range_factor
            * (shell_slenderness - squash_limit_slenderness)
            / (plastic_limit_slenderness - squash_limit_slenderness)
            if shell_slenderness < plastic_limit_slenderness
            else imperfection_reduction_factor / shell_slenderness**2
        )

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_act",
                glyph="W_{eff,act}",
                description="Effective elastic section modulus about active bending axis",
                unit="mm^3",
                comment="χ_x W_el,act for Class 4, else W_el,act",
            ),
        ] = (
            buckling_reduction_factor * active_elastic_modulus
            if section_class == 4
            else active_elastic_modulus
        )

        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="γ_{c}",
                description="Governing cross-section partial factor (γ_M0 for Class 1–3; γ_M1,sh for Class 4)",
                unit="",
                conditional="table",
            ),
        ] = annex["gamma_m1_shell"] if section_class == 4 else annex["gamma_m0"]

    bending = cross_section_bending(
        section_class=section_class,
        plastic_modulus=active_plastic_modulus,
        elastic_modulus=active_elastic_modulus,
        effective_modulus=effective_modulus,
        yield_strength=material["yield_strength"],
        gamma_m0=cross_section_partial_factor,
        rho_v=rho_v,
        web_section_modulus=0.0,
    )

    return {
        "area": profile["area"],
        "equivalent_diameter_y": equivalent_diameter_y,
        "equivalent_diameter_z": equivalent_diameter_z,
        "equivalent_diameter": equivalent_diameter,
        "equivalent_slenderness_ratio": equivalent_slenderness_ratio,
        "section_class": section_class,
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "buckling_reduction_factor": buckling_reduction_factor,
        "effective_modulus": effective_modulus,
        "cross_section_partial_factor": cross_section_partial_factor,
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
    }
