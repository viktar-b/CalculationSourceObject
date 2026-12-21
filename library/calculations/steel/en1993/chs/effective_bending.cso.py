"""Effective section properties in pure bending for circular hollow sections (CHS)."""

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
from _cso_bindings.steel.en1993.chs.properties import calculate as section_properties
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)

from .inputs import (
    BoundaryConditionFactor,
    FabricationQuality,
    OutsideDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-chs-effective-bending",
    title="EN 1993: Circular hollow section effective properties (pure bending)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6:2007 / BS EN 10210-1 / BS EN 10219-1",
        "keyOutputs": [
            "area",
            "yield_strength",
            "section_class",
            "characteristic_buckling_stress",
            "effective_area",
            "effective_second_moment_y",
            "effective_modulus_y",
        ],
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Circular hollow section (CHS) with outside diameter d_out, wall thickness t_t, and EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Applies equally to y-y and z-z; Classes 1 to 3 return gross elastic values "
            "even when χ_x < 1 (use W_{pl,y} for Class 1 and 2 bending resistance).\n"
            "- Uses the 2007 Annex D.1.2 shell baseline for BC1/BC2 ends with Eq. (D.17) "
            "pure-bending squash limit; C_{xb} of 3 or 6 requires axial restraint u = 0.\n"
            "- Apply shell partial factor γ_{M1,sh} >= 1.1 with W_{eff,y} for Class 4; I_{eff,y} "
            "is strength-basis only. Excludes BC3 ends, shear, and global buckling."
        ),
    )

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

    with document_section(id="classification", title="Cross-section classification"):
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
                description="Cross-section class in bending (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
                conditional="table",
            ),
        ] = (
            1
            if profile["diameter_to_thickness_ratio"] <= 50.0 * epsilon**2
            else 2
            if profile["diameter_to_thickness_ratio"] <= 70.0 * epsilon**2
            else 3
            if profile["diameter_to_thickness_ratio"] <= 90.0 * epsilon**2
            else 4
        )

    with document_section(
        id="shell-buckling",
        title="Meridional shell buckling (BS EN 1993-1-6:2007 Annex D.1.2)",
    ):
        mid_surface_radius: Annotated[
            float,
            symbol(
                id="r_m",
                glyph="r_{m}",
                description="Mid-surface radius of circular hollow section",
                unit="mm",
            ),
        ] = (outside_diameter - wall_thickness) / 2.0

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
                description="Long-cylinder dimensionless length threshold (0.5 r_m / t_t)",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.3) / (D.7)",
            ),
        ] = 0.5 * mid_surface_radius / wall_thickness

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional critical buckling stress factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eqs. (D.3)–(D.9), Table D.1",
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
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.17)",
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

        characteristic_buckling_stress: Annotated[
            float,
            symbol(
                id="sigma_xRk",
                glyph='σ_{x,"Rk"}',
                description="Characteristic meridional buckling strength",
                unit="N/mm^2",
                comment="BS EN 1993-1-6:2007 Eq. (8.12); governs Class 4 only",
            ),
        ] = buckling_reduction_factor * material["yield_strength"]

    with document_section(
        id="effective-properties", title="Effective section properties"
    ):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph="A_{eff}",
                description="Equivalent effective area",
                unit="mm^2",
                comment="χ_x A_t if Class 4, else A_t",
            ),
        ] = (
            buckling_reduction_factor * profile["area"]
            if section_class == 4
            else profile["area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="rho_A",
                glyph="ρ_{A}",
                description="Equivalent effective-to-gross area ratio",
                unit="",
            ),
        ] = effective_area / profile["area"]

        effective_second_moment: Annotated[
            float,
            symbol(
                id="I_eff_y",
                glyph="I_{eff,y}",
                description="Equivalent effective second moment of area (y-y and z-z)",
                unit="mm^4",
                comment="Strength-basis only",
            ),
        ] = (
            buckling_reduction_factor * profile["second_moment_y"]
            if section_class == 4
            else profile["second_moment_y"]
        )

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff_y",
                glyph="W_{eff,y}",
                description="Equivalent effective section modulus (y-y and z-z)",
                unit="mm^3",
                comment="Class 4: apply γ_M1,sh >= 1.1; Class 1–3: equals W_el,y",
            ),
        ] = (
            buckling_reduction_factor * profile["elastic_modulus_y"]
            if section_class == 4
            else profile["elastic_modulus_y"]
        )

    return {
        "area": profile["area"],
        "diameter_to_thickness_ratio": profile["diameter_to_thickness_ratio"],
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "plastic_modulus_y": profile["plastic_modulus_y"],
        "plastic_modulus_z": profile["plastic_modulus_z"],
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "epsilon": epsilon,
        "section_class": section_class,
        "buckling_reduction_factor": buckling_reduction_factor,
        "characteristic_buckling_stress": characteristic_buckling_stress,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
        "effective_second_moment_y": effective_second_moment,
        "effective_second_moment_z": effective_second_moment,
        "effective_modulus_y": effective_modulus,
        "effective_modulus_z": effective_modulus,
    }
