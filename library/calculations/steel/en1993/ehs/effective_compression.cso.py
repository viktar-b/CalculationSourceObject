"""Effective section properties for elliptical hollow sections (EHS) in pure compression."""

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
from _cso_bindings.steel.en1993.ehs.properties import calculate as section_properties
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
    MajorOuterDiameter,
    MinorOuterDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-ehs-effective-compression",
    title="EN 1993: Elliptical hollow section effective properties (pure compression)",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6:2007 / BS EN 10210-1 / BS EN 10219-1",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "area_reduction_ratio",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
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
            "- Uses the Chan & Gardner equivalent circular diameter D_{e,c} = h_t^2 / b_t = 2 a^2 / b (reduces to D_{e,c} = h_t for CHS when h_t = b_t).\n"
            "- Applies Table 5.2 (sheet 3) tubular limits (50/70/90 ε_{t}^2) to D_{e,c}/t_t and EN 1993-1-6:2007 Annex D.1.2 shell buckling on r_{m,e} = (D_{e,c} - t_t)/2 for Class 4.\n"
            "- Class 4 cross-section checks require shell partial factor γ_{M1,sh} >= 1.1 instead of γ_{M0}; excludes stiffened shells, pressure, bending, and global buckling."
        ),
    )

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

    with document_section(id="classification", title="Equivalent diameter and classification"):
        equivalent_diameter: Annotated[
            float,
            symbol(
                id="D_ec",
                glyph="D_{e,c}",
                description="Equivalent circular diameter in uniform compression (h_t^2 / b_t = 2 a^2 / b)",
                unit="mm",
                comment="Chan & Gardner equivalent-cylinder curvature at end of minor axis",
            ),
        ] = major_outer_diameter**2 / minor_outer_diameter

        equivalent_slenderness_ratio: Annotated[
            float,
            symbol(
                id="D_ec_t",
                glyph="D_{e,c}/t_{t}",
                description="Equivalent diameter-to-thickness ratio",
                unit="",
            ),
        ] = equivalent_diameter / wall_thickness

        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="ε_{t}",
                description="Steel grade factor",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in pure compression (1 to 4)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3) applied to D_e,c / t_t",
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

    with document_section(
        id="shell-buckling",
        title="Equivalent-cylinder meridional shell buckling (BS EN 1993-1-6:2007)",
    ):
        text(
            id="shell-buckling-note",
            content=(
                "Governs A_{eff} for Class 4 only (D_{e,c}/t_t > 90 ε_{t}^2). "
                "Class 1 to 3 sections show these equivalent-cylinder steps for reference."
            ),
        )

        mid_surface_radius: Annotated[
            float,
            symbol(
                id="r_me",
                glyph="r_{m,e}",
                description="Middle-surface radius of equivalent circular cylinder",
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
                comment="BS EN 1993-1-6 Annex D.1.2.1 Eq. (D.1)",
            ),
        ] = shell_length / math.sqrt(mid_surface_radius * wall_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_lim",
                glyph='ω_{"lim"}',
                description="Medium-to-long cylinder boundary 0.5 r_m,e / t_t",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.3) / (D.7)",
            ),
        ] = 0.5 * (mid_surface_radius / wall_thickness)

        long_cylinder_cx: Annotated[
            float,
            symbol(
                id="C_x_lng",
                glyph='C_{"x,lng"}',
                description="Long-cylinder meridional buckling stress factor (BS EN 1993-1-6 Eq. (D.7))",
                unit="",
            ),
        ] = max(
            0.6,
            1.0
            + (0.2 / boundary_condition_factor)
            * (
                1.0
                - 2.0
                * shell_length_parameter
                * (wall_thickness / mid_surface_radius)
            ),
        )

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
            if shell_length_parameter < 1.7
            else 1.0
            if shell_length_parameter <= long_cylinder_limit
            else long_cylinder_cx
        )

        critical_meridional_stress: Annotated[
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

        shell_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="bar(lambda)_{x}",
                description="Relative meridional shell slenderness",
                unit="",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.17)",
            ),
        ] = math.sqrt(material["yield_strength"] / critical_meridional_stress)

        imperfection_amplitude: Annotated[
            float,
            symbol(
                id="Delta_wk",
                glyph="Δ_{w,k}",
                description="Characteristic geometric imperfection amplitude",
                unit="mm",
                comment="BS EN 1993-1-6 Annex D.1.2.2 Eq. (D.15), Table D.2",
            ),
        ] = (
            (1.0 / fabrication_quality)
            * math.sqrt(mid_surface_radius / wall_thickness)
            * wall_thickness
        )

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

        squash_limit_slenderness: Final[Annotated[
            float,
            symbol(
                id="lambda_x0",
                glyph="bar(lambda)_{x,0}",
                description="Squash limit relative slenderness (pure meridional compression)",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2",
            ),
        ]] = 0.2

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

        shell_buckling_reduction_factor: Annotated[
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
                description="Characteristic meridional buckling stress",
                unit="N/mm^2",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.12); governs Class 4 only",
            ),
        ] = shell_buckling_reduction_factor * material["yield_strength"]

    with document_section(id="effective-properties", title="Effective section area"):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="χ_x A_t if Class 4, else A_t; apply γ_M1,sh >= 1.1 for Class 4",
            ),
        ] = (
            shell_buckling_reduction_factor * profile["area"]
            if section_class == 4
            else profile["area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="rho_A",
                glyph="ρ_{A}",
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
            ),
        ] = effective_area / profile["area"]

    return {
        "area": profile["area"],
        "mass_per_metre": profile["mass_per_metre"],
        "equivalent_diameter": equivalent_diameter,
        "equivalent_slenderness_ratio": equivalent_slenderness_ratio,
        "second_moment_y": profile["second_moment_y"],
        "second_moment_z": profile["second_moment_z"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
        "yield_strength": material["yield_strength"],
        "ultimate_strength": material["ultimate_strength"],
        "epsilon": epsilon,
        "section_class": section_class,
        "shell_buckling_reduction_factor": shell_buckling_reduction_factor,
        "characteristic_buckling_stress": characteristic_buckling_stress,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
    }
