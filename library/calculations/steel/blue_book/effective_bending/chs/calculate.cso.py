"""Effective section properties in pure bending for circular hollow sections (CHS)."""

import math
from typing import Annotated, Literal

from cso_python import (
    CalculationResults,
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


@calculation(
    id="blue-book-chs-effective-bending",
    title="Blue Book: Circular hollow section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/48-pure-bending-effective-section-properties-hot-formed-circular-hollow-sections-wsw330c01b4.json",
        "ogSourceId": "wsw330c01b4",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6:2007 / SCI P363",
    },
)
@section(
    id="effective-bending",
    title="Effective section properties in pure bending",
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
    steel_grade: Annotated[
        Literal[235, 275, 355, 420, 460],
        symbol(
            glyph="g_{st}",
            description="Steel grade",
            unit="",
            comment="Allowed: 235, 275, 355, 420, 460 (S235–S460)",
            labels={
                235: "S235",
                275: "S275",
                355: "S355",
                420: "S420",
                460: "S460",
            },
        ),
    ] = 275,
    en10025_part: Annotated[
        Literal[2, 3, 4],
        symbol(
            glyph="p_{std}",
            description="EN 10025 product standard part",
            unit="",
            comment="2: EN 10025-2; 3: -3 (N/NL); 4: -4 (M/ML)",
            labels={
                2: "EN 10025-2 (non-alloy)",
                3: "EN 10025-3 (normalized, N/NL)",
                4: "EN 10025-4 (TMCP, M/ML)",
            },
        ),
    ] = 2,
    effective_shell_length: Annotated[
        float,
        symbol(
            glyph="L_{t}",
            description="Effective length of cylindrical shell segment between boundaries",
            unit="mm",
        ),
    ] = 90.0,
    tolerance_quality_parameter: Annotated[
        Literal[40, 25, 16],
        symbol(
            glyph="Q_{wk}",
            description="Fabrication tolerance quality parameter per BS EN 1993-1-6:2007 Table D.2",
            unit="",
            comment="16 = Class C normal, 25 = Class B high, 40 = Class A excellent (Table D.2)",
            labels={
                40: "Class A - excellent (Q = 40)",
                25: "Class B - high (Q = 25)",
                16: "Class C - normal (Q = 16)",
            },
        ),
    ] = 40,
    boundary_condition_factor: Annotated[
        Literal[6, 3, 1],
        symbol(
            glyph="C_{xb}",
            description="Long-cylinder end boundary condition parameter per BS EN 1993-1-6:2007 Table D.1",
            unit="",
            comment="1 = BC2–BC2 axially free, 3 = BC1–BC2, 6 = BC1–BC1 axially restrained (Table D.1)",
            labels={
                6: "BC1–BC1 (both ends radially and axially restrained, u = 0)",
                3: "BC1–BC2 (one end BC1, one end axially free BC2)",
                1: "BC2–BC2 (both ends axially free, u ≠ 0, conservative)",
            },
        ),
    ] = 1,
    plastic_range_factor: Annotated[
        float,
        symbol(
            glyph="beta",
            description="Plastic range factor for meridional buckling per BS EN 1993-1-6:2007 Cl. D.1.2.2",
            unit="",
            comment="Prescribed BS EN 1993-1-6:2007 value 0.60",
        ),
    ] = 0.6,
) -> CalculationResults:
    assert effective_shell_length > 0, "Effective shell length must be positive"
    assert (
        0 < plastic_range_factor < 1
    ), "Plastic range factor must satisfy 0 < beta < 1"

    text(
        id="scope",
        content=(
            "Cross-section classification and equivalent effective section properties "
            "in pure bending for a circular hollow section (CHS) per BS EN 1993-1-1, "
            "BS EN 1993-1-6:2007 Cl. 8.5.2 and Annex D.1.2, and SCI P363 (default "
            "42.4 × 3.2 CHS, S275; identical about y-y and z-z). In the composed "
            "gross section, I is bending inertia, S_t and Z_t are elastic (W_el) "
            "and plastic (W_pl) moduli, and K_t is radius of gyration; verify yield "
            "strength against BS EN 10210-1 or BS EN 10219-1 where applicable. "
            "Table 5.2 (sheet 3) classifies d/t against 50, 70, and 90 ε^2; Classes "
            "1–3 return exact gross A_t, I, and S_t even when χ_x < 1.\n\n"
            "For Class 4, BS EN 1993-1-6:2007 meridional shell buckling applies "
            "(short-cylinder branch ω_t <= 1.7 per Cl. D.1.2.1(3); ω_l < 1.7 only "
            "for thick non-Class-4 tubes). σ_x,Rcr = 0.605 E_t C_x (t_t / r_m) "
            "embeds ν = 0.3 and radially restrained ends (BC1/BC2; BC3 excluded). "
            "Default C_xb = 1 is BC2–BC2 (axially free, u ≠ 0, not merely pinned); "
            "C_xb = 3 or 6 requires verified axial restraint u = 0 (Table D.1). "
            "Verify tolerance class per Cl. 8.4 before using Q_wk = 40. Uses the "
            "2007 baseline (λ̄_x0 = 0.20, β = 0.60, η = 1.0; check +A1:2017 for "
            "current UK projects). W_eff = χ_x S_t gives M_c,Rd = χ_x f_y S_t / "
            "γ_M1 with γ_M1 >= 1.1 per Cl. 8.5.2(1)–(2) (UK NA); I_eff = χ_x I "
            "is strength-basis only. Effective section properties only."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic circular hollow section showing outside diameter d_out, wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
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
                description="Steel grade factor per EN 1993-1-1 Table 5.2",
                unit="",
            ),
        ] = math.sqrt(235.0 / material["yield_strength"])

        class_one_limit: Annotated[
            float,
            symbol(
                id="lambda_c1",
                glyph="lambda_{c1}",
                description="Class 1 d/t limit per EN 1993-1-1 Table 5.2 (sheet 3)",
                unit="",
            ),
        ] = 50.0 * epsilon**2

        class_two_limit: Annotated[
            float,
            symbol(
                id="lambda_c2",
                glyph="lambda_{c2}",
                description="Class 2 d/t limit per EN 1993-1-1 Table 5.2 (sheet 3)",
                unit="",
            ),
        ] = 70.0 * epsilon**2

        class_three_limit: Annotated[
            float,
            symbol(
                id="lambda_c3",
                glyph="lambda_{c3}",
                description="Class 3 d/t limit per EN 1993-1-1 Table 5.2 (sheet 3)",
                unit="",
            ),
        ] = 90.0 * epsilon**2

        section_class: Annotated[
            int,
            symbol(
                id="C_sec",
                glyph='C_{"sec"}',
                description="Cross-section class in bending and/or compression (1 to 4)",
                unit="",
            ),
        ] = (
            1
            if profile["local_buckling_ratio"] <= class_one_limit
            else 2
            if profile["local_buckling_ratio"] <= class_two_limit
            else 3
            if profile["local_buckling_ratio"] <= class_three_limit
            else 4
        )

        is_class_one: Annotated[
            int,
            symbol(
                id="is_class_one",
                glyph='"isClassOne"',
                description="Class 1 indicator flag (1 if Class 1, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator flag (1 if Class 2, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator flag (1 if Class 3, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator flag (1 if Class 4, else 0)",
                unit="",
            ),
        ] = 1 if section_class == 4 else 0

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
        ] = (outside_diameter - section_thickness) / 2.0

        dimensionless_shell_length: Annotated[
            float,
            symbol(
                id="omega_t",
                glyph="omega_{t}",
                description="Dimensionless shell length parameter per EN 1993-1-6 Cl. D.1.2.1",
                unit="",
                comment="BS EN 1993-1-6:2007 Eq. (D.1)",
            ),
        ] = effective_shell_length / math.sqrt(mid_surface_radius * section_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_l",
                glyph="omega_{l}",
                description="Long-cylinder dimensionless length threshold (0.5 r_m / t_t)",
                unit="",
                comment="ω_l < 1.7 only for thick non-Class-4 tubes",
            ),
        ] = 0.5 * mid_surface_radius / section_thickness

        short_cylinder_factor: Annotated[
            float,
            symbol(
                id="C_xs",
                glyph="C_{x,s}",
                description="Short-cylinder meridional buckling stress factor branch",
                unit="",
                comment="Governs when ω_t <= 1.7, Cl. D.1.2.1(3)",
            ),
        ] = (
            1.36
            - 1.83 / dimensionless_shell_length
            + 2.07 / dimensionless_shell_length**2
        )

        long_cylinder_factor: Annotated[
            float,
            symbol(
                id="C_xN",
                glyph="C_{x,N}",
                description="Long-cylinder meridional buckling stress factor branch",
                unit="",
                comment="ω_t > ω_l; min 0.60, Cl. D.1.2.1(5)",
            ),
        ] = max(
            0.6,
            1.0
            + (0.2 / boundary_condition_factor)
            * (
                1.0
                - 2.0
                * dimensionless_shell_length
                * section_thickness
                / mid_surface_radius
            ),
        )

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional buckling stress factor",
                unit="",
                comment="Short (ω_t <= 1.7), 1.0, or C_x,N",
            ),
        ] = (
            short_cylinder_factor
            if dimensionless_shell_length <= 1.7
            else 1.0
            if dimensionless_shell_length <= long_cylinder_limit
            else long_cylinder_factor
        )

        elastic_critical_stress: Annotated[
            float,
            symbol(
                id="sigma_xRcr",
                glyph="sigma_{x,Rcr}",
                description="Elastic critical meridional buckling stress",
                unit="N/mm^2",
                comment="Cl. D.1.2.1 Eq. (D.2)",
            ),
        ] = (
            0.605
            * young_modulus
            * buckling_stress_factor
            * (section_thickness / mid_surface_radius)
        )

        imperfection_amplitude: Annotated[
            float,
            symbol(
                id="Delta_wk",
                glyph="Delta_{wk}",
                description="Characteristic imperfection amplitude",
                unit="mm",
                comment="Cl. D.1.2.2",
            ),
        ] = math.sqrt(mid_surface_radius * section_thickness) / tolerance_quality_parameter

        imperfection_reduction_factor: Annotated[
            float,
            symbol(
                id="alpha_x",
                glyph="alpha_{x}",
                description="Meridional imperfection reduction factor",
                unit="",
                comment="Cl. D.1.2.2",
            ),
        ] = 0.62 / (
            1.0 + 1.91 * (imperfection_amplitude / section_thickness) ** 1.44
        )

        shell_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="bar(lambda)_{x}",
                description="Relative meridional shell slenderness",
                unit="",
                comment="Cl. 8.5.2 Eq. (8.17)",
            ),
        ] = math.sqrt(material["yield_strength"] / elastic_critical_stress)

        squash_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x0",
                glyph="bar(lambda)_{x0}",
                description="Squash limit relative slenderness",
                unit="",
                comment="Cl. D.1.2.2",
            ),
        ] = 0.2

        interaction_exponent: Annotated[
            float,
            symbol(
                id="eta",
                glyph="eta",
                description="Interaction exponent",
                unit="",
                comment="Cl. D.1.2.2",
            ),
        ] = 1.0

        plastic_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_xp",
                glyph="bar(lambda)_{xp}",
                description="Plastic limit relative slenderness",
                unit="",
                comment="Cl. 8.5.2 Eq. (8.16)",
            ),
        ] = math.sqrt(imperfection_reduction_factor / (1.0 - plastic_range_factor))

        buckling_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_x",
                glyph="chi_{x}",
                description="Meridional buckling reduction factor",
                unit="",
                comment="Cl. 8.5.2 Eqs. (8.13)–(8.15)",
            ),
        ] = (
            1.0
            if shell_slenderness <= squash_limit_slenderness
            else 1.0
            - plastic_range_factor
            * (
                (shell_slenderness - squash_limit_slenderness)
                / (plastic_limit_slenderness - squash_limit_slenderness)
            )
            ** interaction_exponent
            if shell_slenderness < plastic_limit_slenderness
            else imperfection_reduction_factor / shell_slenderness**2
        )

        characteristic_buckling_stress: Annotated[
            float,
            symbol(
                id="sigma_xRk",
                glyph="sigma_{x,Rk}",
                description="Characteristic meridional buckling strength",
                unit="N/mm^2",
                comment="Eq. (8.12); governs Class 4 only",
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
                comment="Class 4 only (χ_x A_t)",
            ),
        ] = (
            buckling_reduction_factor * profile["cross_section_area"]
            if is_class_four == 1
            else profile["cross_section_area"]
        )

        area_reduction_ratio: Annotated[
            float,
            symbol(
                id="Delta_a_red",
                glyph="Delta_{a,red}",
                description="Equivalent effective-to-gross area ratio",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

        effective_second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_eff",
                glyph="I_{eff}",
                description="Equivalent effective inertia (y-y or z-z)",
                unit="mm^4",
                comment="Strength-basis only",
            ),
        ] = (
            buckling_reduction_factor * profile["second_moment_of_area"]
            if is_class_four == 1
            else profile["second_moment_of_area"]
        )

        effective_modulus: Annotated[
            float,
            symbol(
                id="W_eff",
                glyph="W_{eff}",
                description="Equivalent effective modulus (y-y or z-z)",
                unit="mm^3",
                comment="Class 4: ÷ γ_M1; else S_t",
            ),
        ] = (
            buckling_reduction_factor * profile["elastic_modulus"]
            if is_class_four == 1
            else profile["elastic_modulus"]
        )

    return {
        "cross_section_area": profile["cross_section_area"],
        "local_buckling_ratio": profile["local_buckling_ratio"],
        "second_moment_of_area": profile["second_moment_of_area"],
        "second_moment_of_area_y": profile["second_moment_of_area_y"],
        "second_moment_of_area_z": profile["second_moment_of_area_z"],
        "elastic_modulus": profile["elastic_modulus"],
        "elastic_modulus_y": profile["elastic_modulus_y"],
        "elastic_modulus_z": profile["elastic_modulus_z"],
        "plastic_modulus": profile["plastic_modulus"],
        "plastic_modulus_y": profile["plastic_modulus_y"],
        "plastic_modulus_z": profile["plastic_modulus_z"],
        "yield_strength": material["yield_strength"],
        "epsilon": epsilon,
        "section_class": section_class,
        "is_class_one": is_class_one,
        "is_class_two": is_class_two,
        "is_class_three": is_class_three,
        "is_class_four": is_class_four,
        "mid_surface_radius": mid_surface_radius,
        "dimensionless_shell_length": dimensionless_shell_length,
        "long_cylinder_limit": long_cylinder_limit,
        "imperfection_amplitude": imperfection_amplitude,
        "imperfection_reduction_factor": imperfection_reduction_factor,
        "short_cylinder_factor": short_cylinder_factor,
        "long_cylinder_factor": long_cylinder_factor,
        "buckling_stress_factor": buckling_stress_factor,
        "elastic_critical_stress": elastic_critical_stress,
        "shell_slenderness": shell_slenderness,
        "plastic_limit_slenderness": plastic_limit_slenderness,
        "buckling_reduction_factor": buckling_reduction_factor,
        "characteristic_buckling_stress": characteristic_buckling_stress,
        "effective_area": effective_area,
        "area_reduction_ratio": area_reduction_ratio,
        "effective_second_moment_of_area": effective_second_moment_of_area,
        "effective_second_moment_of_area_y": effective_second_moment_of_area,
        "effective_second_moment_of_area_z": effective_second_moment_of_area,
        "effective_modulus": effective_modulus,
        "effective_modulus_y": effective_modulus,
        "effective_modulus_z": effective_modulus,
    }
