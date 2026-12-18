"""Effective section properties for circular hollow sections (CHS) in pure compression."""

import math
from typing import Annotated, Literal

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    figure,
    section,
    symbol,
    text,
)
from _cso_bindings.shared.en1993.material.yield_strength import (
    calculate as select_yield_strength,
)
from _cso_bindings.steel.blue_book.sections.chs.calculate import (
    calculate as section_properties,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-chs-effective-compression",
    title="Blue Book: Circular hollow section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/32-pure-compression-effective-section-properties-hot-formed-circular-hollow-sections-wsw3ec2300e.json",
        "ogSourceId": "wsw3ec2300e",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6:2007 / SCI P363",
        "keyOutputs": [
            "cross_section_area",
            "governing_yield_strength",
            "local_buckling_ratio",
            "section_class",
            "characteristic_buckling_stress",
            "effective_area",
            "area_reduction_factor",
        ],
    },
)
@section(
    id="effective-compression",
    title="Effective section properties in pure compression",
    root=True,
)
def calculate(
    outside_diameter: Annotated[
        float, symbol(glyph="d_{out}", description="Outside diameter", unit="mm")
    ] = 42.4,
    section_thickness: Annotated[
        float, symbol(glyph="t_{t}", description="Section thickness", unit="mm")
    ] = 3.2,
    young_modulus: Annotated[
        float, symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2")
    ] = 210000.0,
    poisson_ratio: Annotated[
        float, symbol(glyph="nu_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
    shell_length: Annotated[
        float,
        symbol(
            glyph="L_{sh}",
            description="Unstiffened cylinder length between boundaries (Class 4 shell buckling)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 3000.0,
    fabrication_quality: Annotated[
        Literal[16, 25, 40],
        symbol(
            glyph="Q_{wk}",
            description="Fabrication tolerance quality parameter (BS EN 1993-1-6:2007 Table D.2)",
            unit="",
            comment="16 = Class C, 25 = Class B, 40 = Class A",
            labels={
                16: "Class C (normal, Q = 16)",
                25: "Class B (high, Q = 25)",
                40: "Class A (excellent, Q = 40)",
            },
        ),
    ] = 16,
    boundary_condition_factor: Annotated[
        Literal[1, 3, 6],
        symbol(
            glyph="C_{xb}",
            description="Long-cylinder boundary condition parameter (BS EN 1993-1-6:2007 Table D.1)",
            unit="",
            comment="1 = BC2–BC2 axially free, 3 = BC1–BC2, 6 = BC1–BC1 axially restrained",
            labels={
                1: "BC2–BC2 (axially free, u ≠ 0, C_xb = 1)",
                3: "BC1–BC2 (one end axially restrained, C_xb = 3)",
                6: "BC1–BC1 (axially restrained, u = 0, C_xb = 6)",
            },
        ),
    ] = 1,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Circular hollow section (CHS) with EN 1993-1-1 axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    text(
        id="scope",
        content=(
            "Classifies a circular hollow section and computes A_eff in "
            "uniform compression per BS EN 1993-1-1, BS EN 1993-1-6:2007, "
            "and SCI P363.\n\n"
            "- Uses BS EN 10025 yield strengths, not BS EN 10210-1 or "
            "BS EN 10219-1 (check t_t > 40 mm and S420 or S460).\n"
            "- Applies Table 5.2 sheet 3 and the 2007 Annex D.1.2 baseline "
            "(ν_t = 0.3), not amendment A1:2017.\n"
            "- Requires shell factor γ_M1 (recommended ≥ 1.1, Cl. 8.5.2) "
            "instead of γ_M0 for Class 4 checks.\n"
            "- Excludes stiffened shells, BC3 ends, pressure, shear, bending, "
            "and global buckling."
        ),
    )

    profile = section_properties(
        outside_diameter=outside_diameter,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
    )
    material = select_yield_strength(
        thickness=section_thickness,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(id="classification", title="Cross-section classification"):
        epsilon: Annotated[
            float,
            symbol(
                id="epsilon_t",
                glyph="epsilon_{t}",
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
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = (
            1
            if profile["local_buckling_ratio"] <= 50 * epsilon**2
            else 2
            if profile["local_buckling_ratio"] <= 70 * epsilon**2
            else 3
            if profile["local_buckling_ratio"] <= 90 * epsilon**2
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph="δ_{c,1}",
                description="Class 1 indicator (1 if d/t <= 50 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph="δ_{c,2}",
                description="Class 2 indicator (1 if 50 epsilon^2 < d/t <= 70 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph="δ_{c,3}",
                description="Class 3 indicator (1 if 70 epsilon^2 < d/t <= 90 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph="δ_{c,4}",
                description="Class 4 indicator (1 if d/t > 90 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3); governs EN 1993-1-6",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(
        id="shell-buckling",
        title="Meridional shell buckling (BS EN 1993-1-6:2007)",
    ):
        text(
            id="shell-buckling-note",
            content=(
                "Governs A_eff for Class 4 only (d_out/t_t > 90 ε_t^2). "
                "Class 1 to 3 sections show these Annex D.1.2 steps for reference."
            ),
        )

        mid_surface_radius: Annotated[
            float,
            symbol(
                id="r_m",
                glyph="r_{m}",
                description="Middle-surface radius of cylinder",
                unit="mm",
                comment="BS EN 1993-1-6 Cl. 1.6 / Annex D.1.2",
            ),
        ] = (outside_diameter - section_thickness) / 2.0

        shell_length_parameter: Annotated[
            float,
            symbol(
                id="omega_x",
                glyph="omega_{x}",
                description="Dimensionless shell length parameter",
                unit="",
                comment="BS EN 1993-1-6 Annex D.1.2.1 Eq. (D.1)",
            ),
        ] = shell_length / math.sqrt(mid_surface_radius * section_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_lim",
                glyph='omega_{"lim"}',
                description="Medium-to-long cylinder boundary 0.5 r_m / t_t",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.3) / (D.7)",
            ),
        ] = 0.5 * (mid_surface_radius / section_thickness)

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional critical buckling stress factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.3)–(D.9), Table D.1",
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
                    * (section_thickness / mid_surface_radius)
                ),
            )
        )

        critical_meridional_stress: Annotated[
            float,
            symbol(
                id="sigma_xRcr",
                glyph='sigma_{x,"Rcr"}',
                description="Elastic critical meridional buckling stress",
                unit="N/mm^2",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.1 Eq. (D.2) (ν_t = 0.3)",
            ),
        ] = (
            0.605
            * young_modulus
            * buckling_stress_factor
            * (section_thickness / mid_surface_radius)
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
                glyph="Delta_{w,k}",
                description="Characteristic geometric imperfection amplitude",
                unit="mm",
                comment="BS EN 1993-1-6 Annex D.1.2.2 Eq. (D.15), Table D.2",
            ),
        ] = (
            (1.0 / fabrication_quality)
            * math.sqrt(mid_surface_radius / section_thickness)
            * section_thickness
        )

        imperfection_reduction_factor: Annotated[
            float,
            symbol(
                id="alpha_x",
                glyph="alpha_{x}",
                description="Meridional elastic imperfection reduction factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2 Eq. (D.14)",
            ),
        ] = 0.62 / (
            1.0 + 1.91 * (imperfection_amplitude / section_thickness) ** 1.44
        )

        squash_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x0",
                glyph="bar(lambda)_{x,0}",
                description="Squash limit relative slenderness (pure meridional compression)",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2",
            ),
        ] = 0.2

        plastic_range_factor: Annotated[
            float,
            symbol(
                id="beta_x",
                glyph="beta_{x}",
                description="Plastic range factor (interaction exponent eta = 1.0)",
                unit="",
                comment="BS EN 1993-1-6:2007 Annex D.1.2.2",
            ),
        ] = 0.6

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

        meridional_buckling_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_x",
                glyph="chi_{x}",
                description="Meridional shell buckling reduction factor",
                unit="",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.13)-(8.15), eta = 1.0",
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
                glyph='sigma_{x,"Rk"}',
                description="Characteristic meridional buckling stress",
                unit="N/mm^2",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 Eq. (8.12); governs Class 4 only; σ_x,Rd = σ_x,Rk / γ_M1, Eq. (8.11)",
            ),
        ] = meridional_buckling_reduction_factor * material["yield_strength"]

    with document_section(id="effective-properties", title="Effective section area"):
        effective_area: Annotated[
            float,
            symbol(
                id="A_eff",
                glyph='A_{"eff"}',
                description="Effective cross-sectional area in pure compression",
                unit="mm^2",
                comment="χ_x A_t if Class 4, else A_t; apply γ_M1 >= 1.1 (not γ_M0) & check global buckling",
            ),
        ] = (
            meridional_buckling_reduction_factor * profile["cross_section_area"]
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_factor: Annotated[
            float,
            symbol(
                id="Delta_a_reduction",
                glyph='Delta_{a,"reduction"}',
                description="Ratio of effective area to gross cross-sectional area",
                unit="",
                comment="Retained area ratio A_eff / A_t",
            ),
        ] = effective_area / profile["cross_section_area"]

    return {
        "governing_yield_strength": material["yield_strength"],
        "epsilon": epsilon,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "section_class": section_class,
        "mid_surface_radius": mid_surface_radius,
        "shell_length_parameter": shell_length_parameter,
        "long_cylinder_limit": long_cylinder_limit,
        "buckling_stress_factor": buckling_stress_factor,
        "critical_meridional_stress": critical_meridional_stress,
        "shell_slenderness": shell_slenderness,
        "imperfection_amplitude": imperfection_amplitude,
        "imperfection_reduction_factor": imperfection_reduction_factor,
        "plastic_limit_slenderness": plastic_limit_slenderness,
        "chi_x": meridional_buckling_reduction_factor,
        "characteristic_buckling_stress": characteristic_buckling_stress,
        "effective_area": effective_area,
        "area_reduction_factor": area_reduction_factor,
        "shear_modulus": profile["shear_modulus"],
        "cross_section_area": profile["cross_section_area"],
        "mass_per_metre_length": profile["mass_per_metre_length"],
        "local_buckling_ratio": profile["local_buckling_ratio"],
        "second_moment_of_area": profile["second_moment_of_area"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "second_moment_of_area_z": profile["second_moment_of_area_z"],
        "radius_of_gyration": profile["radius_of_gyration"],
        "radius_of_gyration_y": profile["radius_of_gyration_y"],
        "radius_of_gyration_z": profile["radius_of_gyration_z"],
        "torsional_constant": profile["torsional_constant"],
    }
