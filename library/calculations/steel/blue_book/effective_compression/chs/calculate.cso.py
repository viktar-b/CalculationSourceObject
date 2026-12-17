"""Effective section properties for circular hollow sections (CHS) in pure compression."""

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
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-chs-effective-compression",
    title="Blue Book: Circular hollow section effective properties (pure compression)",
    metadata={
        "ogFixture": "fixtures/og-cso/32-pure-compression-effective-section-properties-hot-formed-circular-hollow-sections-wsw3ec2300e.json",
        "ogSourceId": "wsw3ec2300e",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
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
    ] = 3000.0,
    fabrication_quality: Annotated[
        Literal[16, 25, 40],
        symbol(
            glyph="Q_{wk}",
            description="Fabrication tolerance quality parameter (BS EN 1993-1-6 Table D.2)",
            unit="",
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
            description="Long-cylinder boundary condition parameter (BS EN 1993-1-6 Table D.1)",
            unit="",
            labels={
                1: "BC2-BC2 (pinned-pinned, C_xb = 1)",
                3: "BC1-BC2 (clamped-pinned, C_xb = 3)",
                6: "BC1-BC1 (clamped-clamped, C_xb = 6)",
            },
        ),
    ] = 1,
) -> CalculationResults:
    assert shell_length > 0, "Unstiffened shell length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section classification and effective area in uniform pure "
            "compression for a circular hollow section (CHS) per BS EN 1993-1-1 "
            "Table 5.2 (sheet 3 of 3), BS EN 1993-1-6:2007 Cl. 8.5.2 and "
            "Annex D.1.2, and SCI P363, referencing frozen fixture #32 "
            "(wsw3ec2300e). Gross section properties compose "
            "steel/blue_book/sections/chs (matching fixture #21; identical "
            "geometry for hot-finished BS EN 10210-2 and cold-formed "
            "BS EN 10219-2 CHS). Class 1 to 3 sections (d_out / t_t <= "
            "90 epsilon_t^2) retain the full gross area A_eff = A_t. "
            "Nominal yield strength is drawn from "
            "shared/en1993/material/yield_strength (EN 10025-2/-3/-4); for "
            "hot-finished CHS verify nominal yield strengths against "
            "BS EN 10210-1 (thickness steps at 16 and 40 mm, up to 65 mm) or "
            "BS EN 10219-1 for cold-formed CHS before project use, particularly "
            "for t_t > 40 mm and grades S420/S460. "
            "Intentional differences versus fixture #32: "
            "(1) replaced fixture #32's flat-plate EN 1993-1-5 reduction "
            "(psi_t = 1, k_sigma = 4, lambda_p, rho_internal, and "
            "A_eff = A_t - 4 t_t^2 (d_out / t_t) (1 - rho_internal), copied "
            "from an SHS sheet with a square perimeter 4 d_out that can even "
            "yield negative A_eff at very high d_out / t_t) with BS EN 1993-1-6 "
            "meridional shell buckling per the BS EN 1993-1-1 Table 5.2 note "
            "for d_out / t_t > 90 epsilon_t^2, adding L_sh (default 3000 mm), "
            "Q_wk (conservative default Class C, Q = 16), and C_xb "
            "(conservative default BC2-BC2 pinned-pinned, C_xb = 1) and giving "
            "A_eff = chi_x A_t when Class 4 (unchanged for Class 1 to 3 "
            "sections, including the default CHS 42.4 x 3.2 in S275 where "
            "A_eff = A_t); "
            "(2) removed the erroneous 'BS EN 1993-1-4 Table 4.1' citation typo "
            "on k_sigma along with the inapplicable flat-plate check; "
            "(3) replaced the inline yield-strength ladder (hardcoded flat "
            "f_y,420 = 420 N/mm^2 and -1 fallback) with thickness-stepped "
            "shared/en1993/material/yield_strength across EN 10025-2/-3/-4 "
            "(adding en10025_part and S235, and requiring part 3 or 4 for S420); "
            "(4) composed sections/chs, omitting fixture #32's redundant "
            "centroid distances C_y, C_z and erroneous perimeter symbols "
            "P_in = 2 pi (d_out - t_t) and P_out = 2 pi d_out (factor of 2 on "
            "diameter, and subtracting t_t rather than 2 t_t for P_in); "
            "(5) replaced boolean flags isClassOne..isClassFour with mutually "
            "exclusive int indicators (0 or 1) plus integer section_class "
            "(1 to 4), and omitted the inapplicable checkPsi boolean; "
            "(6) filled blank descriptions and normalised dimensionless units "
            "from '-' to ''. "
            "Limitations: shell buckling follows the BS EN 1993-1-6:2007 "
            "Annex D.1.2 baseline (beta_x = 0.60, eta = 1.0, lambda_x,0 = 0.20; "
            "BS EN 1993-1-6:2007+A1:2017 revises the meridional imperfection "
            "and interaction parameters). Eq. (D.2) uses 0.605 (corresponding "
            "to v_t = 0.3) and applies to unstiffened constant-thickness "
            "circular cylinders under uniform meridional compression with BC1 "
            "or BC2 end restraints (excluding BC3 unrestrained edges where "
            "C_x = 0.6 for medium-length shells, pressure, shear, and bending). "
            "For Class 4 CHS, A_eff = chi_x A_t preserves the characteristic "
            "local buckling resistance sigma_x,Rk A_t = chi_x f_y A_t; "
            "downstream design capacity checks must apply the shell partial "
            "factor gamma_M1 per BS EN 1993-1-6 Cl. 8.5.2(1) (recommended not "
            "less than 1.1; check UK NA) rather than gamma_M0 = 1.0 from "
            "BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.11), and must also check global "
            "flexural buckling. Effective section properties only; does not "
            "establish compression resistance or code compliance."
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
                glyph='"isClassOne"',
                description="Class 1 indicator (1 if d/t <= 50 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 1 else 0

        is_class_two: Annotated[
            int,
            symbol(
                id="is_class_two",
                glyph='"isClassTwo"',
                description="Class 2 indicator (1 if 50 epsilon^2 < d/t <= 70 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 2 else 0

        is_class_three: Annotated[
            int,
            symbol(
                id="is_class_three",
                glyph='"isClassThree"',
                description="Class 3 indicator (1 if 70 epsilon^2 < d/t <= 90 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3)",
            ),
        ] = 1 if section_class == 3 else 0

        is_class_four: Annotated[
            int,
            symbol(
                id="is_class_four",
                glyph='"isClassFour"',
                description="Class 4 indicator (1 if d/t > 90 epsilon^2, else 0)",
                unit="",
                comment="BS EN 1993-1-1 Table 5.2 (sheet 3 of 3); governs EN 1993-1-6",
            ),
        ] = 1 if section_class == 4 else 0

    with document_section(
        id="shell-buckling",
        title="Meridional shell buckling (BS EN 1993-1-6)",
    ):
        text(
            id="shell-buckling-note",
            content=(
                "Evaluated per BS EN 1993-1-6:2007 Cl. 8.5.2 and Annex D.1.2 "
                "for an unstiffened circular cylinder under uniform meridional "
                "compression (short: omega_x < 1.7, medium: 1.7 <= omega_x <= "
                "0.5 r_m / t_t, long: omega_x > 0.5 r_m / t_t). Applied to "
                "A_eff only when the section is Class 4 (d_out / t_t > "
                "90 epsilon_t^2); shown for reference for Class 1 to 3 sections."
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
                comment="BS EN 1993-1-6 Annex D.1.2.1 Eq. (D.6)",
            ),
        ] = 0.5 * (mid_surface_radius / section_thickness)

        buckling_stress_factor: Annotated[
            float,
            symbol(
                id="C_x",
                glyph="C_{x}",
                description="Meridional critical buckling stress factor",
                unit="",
                comment="BS EN 1993-1-6 Annex D.1.2.1 Eq. (D.5)-(D.7), Table D.1",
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
                comment="BS EN 1993-1-6 Annex D.1.2.1 Eq. (D.2) (v_t = 0.3)",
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
                glyph="lambda_{x}",
                description="Relative meridional shell slenderness",
                unit="",
                comment="BS EN 1993-1-6 Cl. 8.5.2 Eq. (8.16)",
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
                glyph="lambda_{x,0}",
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
                glyph="lambda_{x,p}",
                description="Plastic limit relative slenderness",
                unit="",
                comment="BS EN 1993-1-6 Cl. 8.5.2 Eq. (8.17)",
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
                comment="BS EN 1993-1-6 Cl. 8.5.2 Eq. (8.11); divide by gamma_M1 for design",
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
                comment="chi_x A_t when Class 4 (EN 1993-1-6); full A_t for Class 1 to 3",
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
                comment="A_eff / A_t",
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
