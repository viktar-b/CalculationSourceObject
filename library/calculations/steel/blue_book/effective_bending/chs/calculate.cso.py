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
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-chs-effective-bending",
    title="Blue Book: Circular hollow section effective properties (pure bending)",
    metadata={
        "ogFixture": "fixtures/og-cso/48-pure-bending-effective-section-properties-hot-formed-circular-hollow-sections-wsw330c01b4.json",
        "ogSourceId": "wsw330c01b4",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
    ] = 0.3,
    density: Annotated[
        float, symbol(glyph="rho_{t}", description="Density", unit="kg/m^3")
    ] = 7850.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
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
            description="Fabrication tolerance quality parameter per EN 1993-1-6 Table D.2",
            unit="",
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
            description="Long-cylinder end boundary condition parameter per EN 1993-1-6 Table D.1",
            unit="",
            labels={
                6: "BC1-BC1 (both ends radially and meridionally restrained)",
                3: "BC1-BC2 (one end BC1, one end meridionally free BC2)",
                1: "BC2-BC2 (both ends meridionally free, conservative)",
            },
        ),
    ] = 6,
    plastic_range_factor: Annotated[
        float,
        symbol(
            glyph="beta",
            description="Plastic range factor for meridional buckling per EN 1993-1-6 Cl. D.1.2.2",
            unit="",
        ),
    ] = 0.6,
) -> CalculationResults:
    assert outside_diameter > 0, "Outside diameter must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert section_thickness <= 150.0, "Section thickness must not exceed 150 mm"
    assert (
        section_thickness < outside_diameter / 2
    ), "Section thickness must be less than half the outside diameter"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= v_t < 0.5"
    assert density > 0, "Density must be positive"
    assert effective_shell_length > 0, "Effective shell length must be positive"
    assert (
        0 < plastic_range_factor < 1
    ), "Plastic range factor must satisfy 0 < beta < 1"
    assert (
        en10025_part != 2 or steel_grade != 420
    ), "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    assert (
        en10025_part == 2 or steel_grade != 235
    ), "S235 is only covered under EN 10025-2"
    assert not (
        en10025_part == 4
        and (steel_grade == 420 or steel_grade == 460)
        and section_thickness > 120.0
    ), "EN 10025-4 S420M/S460M table values cover thicknesses up to 120 mm"

    text(
        id="scope",
        content=(
            "Cross-section classification and equivalent effective section properties "
            "in pure bending for a circular hollow section (CHS) per BS EN 1993-1-1, "
            "BS EN 1993-1-6:2007 Annex D.1.2, and SCI P363, anchored to frozen fixture "
            "#48 (wsw330c01b4; default 42.4 x 3.2 CHS, S275). By circular symmetry "
            "properties are identical about principal axes y-y and z-z and are also "
            "returned under _y and _z keys. Composes gross CHS geometry "
            "(steel/blue_book/sections/chs) and thickness-stepped nominal yield "
            "strength (shared/en1993/material/yield_strength). "
            "Classification follows BS EN 1993-1-1 Table 5.2 (sheet 3) for tubular "
            "sections in bending and/or compression: d/t <= 50 epsilon^2 (Class 1), "
            "<= 70 epsilon^2 (Class 2), <= 90 epsilon^2 (Class 3), and > 90 epsilon^2 "
            "(Class 4). For Class 1 to 3 sections (including Class 3 sections whose "
            "raw shell slenderness exceeds 0.20 so chi_x < 1), no shell reduction is "
            "applied per BS EN 1993-1-1 Cl. 5.5.2(1) and Table 5.2 (sheet 3), returning "
            "exact gross A_t, I_t, and S_t. "
            "For Class 4 sections (d/t > 90 epsilon^2), BS EN 1993-1-1 refers to "
            "BS EN 1993-1-6, which uses a meridional buckling stress-design method "
            "(Cl. 8.5.2 and Annex D.1.2) rather than plate effective widths. With "
            "mid-surface radius r_m = (d_out - t_t) / 2, the elastic critical stress "
            "sigma_x,Rcr = 0.605 E_t C_x (t_t / r_m) embeds Poisson's ratio 0.3 per "
            "Cl. D.1.2.1 and assumes radially restrained cylinder ends (BC1 or BC2; "
            "free-edge BC3 is outside scope). Buckling parameters use the conservative "
            "BS EN 1993-1-6:2007 Cl. D.1.2.2 baseline lambda_x0 = 0.20, beta = 0.60, "
            "eta = 1.0, and alpha_x (omitting the optional long-cylinder pure-bending "
            "squash-limit increase to 0.30 in Cl. D.1.2.2(5) and later EN 1993-1-6:2007"
            "+A1:2017 bending-imperfection revisions). Equivalent effective modulus "
            "W_eff = chi_x S_t corresponds to M_c,Rd = sigma_x,Rk S_t / gamma_M1 = "
            "chi_x f_y S_t / gamma_M1, where downstream checks must use the shell "
            "partial factor gamma_M1 >= 1.1 per BS EN 1993-1-6 Cl. 8.5.2(2) (and UK NA) "
            "rather than EN 1993-1-1 gamma_M0 = 1.0. Equivalent A_eff = chi_x A_t and "
            "I_eff = chi_x I_t scale strength-basis properties without neutral-axis "
            "shift (I_eff satisfies W_eff = I_eff / (d_out / 2) and is not a "
            "serviceability deflection stiffness). Verify actual fabrication tolerance "
            "quality class (Class A, B, or C) per BS EN 1993-1-6 Cl. 8.4 before using "
            "the default Q_wk = 40. "
            "Intentional fixes and differences versus fixture #48: "
            "(1) L_t unit changed from m to mm (retaining numeric default 90.0 mm) to "
            "match d_out, t_t, and r_m consistently without a 1000x unit mismatch. "
            "(2) Dimensionless shell length fixed from L_t / (sqrt(r_m) * t_t) to "
            "omega_t = L_t / sqrt(r_m * t_t) per BS EN 1993-1-6 Cl. D.1.2.1. "
            "(3) Characteristic imperfection amplitude fixed from r_m / Q_wk (unitless) "
            "to Delta_wk = sqrt(r_m * t_t) / Q_wk in mm per Cl. D.1.2.2. "
            "(4) Meridional imperfection factor fixed from 1.44 / (1 + 1.91 * "
            "(Delta_wk / t_t)^0.62) (swapped numerator and exponent, giving 0.902 > "
            "0.62) to alpha_x = 0.62 / (1 + 1.91 * (Delta_wk / t_t)^1.44) per Cl. D.1.2.2. "
            "(5) Long-cylinder factor (renamed C_x,N from C_x,l) fixed from "
            "max(0.6, 1 + 0.2 * (1 - 2 * C_xb * t_t / (r_m * omega_t))^2) (which kept "
            "C_x,l >= 1.0) to max(0.6, 1 + (0.2 / C_xb) * (1 - 2 * omega_t * t_t / r_m)) "
            "per Cl. D.1.2.1 and Table D.1. "
            "(6) Short-cylinder branch (omega_t < 1.7) fixed from 1.36 - 1.83 / omega_t "
            "- 2.07 / omega_t^2 (negative for short shells) to 1.36 - 1.83 / omega_t + "
            "2.07 / omega_t^2 per Cl. D.1.2.1; sigma_x,Rcr, lambda_x, and lambda_xp "
            "update downstream of fixes (2)-(6). "
            "(7) Added explicit omega_l, lambda_x0, eta, sigma_x,Rk, and I_eff; "
            "renamed chi_t to chi_x per Cl. 8.5.2. "
            "(8) Classification encoded as integer C_sec (1 to 4) and 0/1 flags "
            "isClassOne to isClassFour pending standalone CSO boolean symbols. "
            "(9) Bare SteelGrade, unstepped S420 = 420 N/mm^2, and -1 fallback are "
            "replaced by validated SteelGrade and En10025Part choice inputs via "
            "yield_strength (select part 3 or 4 for S420; verify EN 10210-1/10219-1 "
            "for hollow sections), and Q_wk and C_xb are validated choice inputs. "
            "(10) Omitted fixture #48's unused erroneous inner/outer perimeters "
            "(2 * pi * d instead of pi * d) via steel/blue_book/sections/chs, and "
            "supplied all missing descriptions and units (including beta and "
            "Delta_a,red). "
            "Effective section properties only; does not establish design bending "
            "resistance, member buckling resistance, or combined-action compliance."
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
        title="Meridional shell buckling (EN 1993-1-6 Annex D.1.2)",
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
            ),
        ] = effective_shell_length / math.sqrt(mid_surface_radius * section_thickness)

        long_cylinder_limit: Annotated[
            float,
            symbol(
                id="omega_l",
                glyph="omega_{l}",
                description="Long-cylinder dimensionless length threshold (0.5 r_m / t_t)",
                unit="",
            ),
        ] = 0.5 * mid_surface_radius / section_thickness

        short_cylinder_factor: Annotated[
            float,
            symbol(
                id="C_xs",
                glyph="C_{x,s}",
                description="Short-cylinder meridional buckling stress factor branch",
                unit="",
                comment="Governs when omega_t < 1.7 per EN 1993-1-6 Cl. D.1.2.1",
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
                comment="Governs when omega_t > omega_l; bounded below by 0.60",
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
                description="Meridional buckling stress factor per EN 1993-1-6 Cl. D.1.2.1",
                unit="",
                comment="Short (omega_t < 1.7), medium (1.0), or long (C_x,N)",
            ),
        ] = (
            short_cylinder_factor
            if dimensionless_shell_length < 1.7
            else 1.0
            if dimensionless_shell_length <= long_cylinder_limit
            else long_cylinder_factor
        )

        elastic_critical_stress: Annotated[
            float,
            symbol(
                id="sigma_xRcr",
                glyph="sigma_{x,Rcr}",
                description="Elastic critical meridional buckling stress per EN 1993-1-6 Cl. D.1.2.1",
                unit="N/mm^2",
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
                description="Characteristic imperfection amplitude per EN 1993-1-6 Cl. D.1.2.2",
                unit="mm",
            ),
        ] = math.sqrt(mid_surface_radius * section_thickness) / tolerance_quality_parameter

        imperfection_reduction_factor: Annotated[
            float,
            symbol(
                id="alpha_x",
                glyph="alpha_{x}",
                description="Meridional elastic imperfection reduction factor per EN 1993-1-6 Cl. D.1.2.2",
                unit="",
            ),
        ] = 0.62 / (
            1.0 + 1.91 * (imperfection_amplitude / section_thickness) ** 1.44
        )

        shell_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x",
                glyph="lambda_{x}",
                description="Relative meridional shell slenderness per EN 1993-1-6 Cl. 8.5.2",
                unit="",
            ),
        ] = math.sqrt(material["yield_strength"] / elastic_critical_stress)

        squash_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_x0",
                glyph="lambda_{x0}",
                description="Squash limit relative slenderness per EN 1993-1-6 Cl. D.1.2.2",
                unit="",
            ),
        ] = 0.2

        interaction_exponent: Annotated[
            float,
            symbol(
                id="eta",
                glyph="eta",
                description="Interaction exponent per EN 1993-1-6 Cl. D.1.2.2",
                unit="",
            ),
        ] = 1.0

        plastic_limit_slenderness: Annotated[
            float,
            symbol(
                id="lambda_xp",
                glyph="lambda_{xp}",
                description="Plastic limit relative slenderness per EN 1993-1-6 Cl. 8.5.2",
                unit="",
            ),
        ] = math.sqrt(imperfection_reduction_factor / (1.0 - plastic_range_factor))

        buckling_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_x",
                glyph="chi_{x}",
                description="Meridional buckling reduction factor per EN 1993-1-6 Cl. 8.5.2",
                unit="",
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
                description="Characteristic meridional buckling strength per EN 1993-1-6 Cl. 8.5.2",
                unit="N/mm^2",
                comment="Divide by shell partial factor gamma_M1 >= 1.1 for design stress",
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
                description="Equivalent effective area of cross-section",
                unit="mm^2",
                comment="Reduced by chi_x only for Class 4 sections (d/t > 90 epsilon^2)",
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
                description="Ratio of equivalent effective area to gross area",
                unit="",
            ),
        ] = effective_area / profile["cross_section_area"]

        effective_second_moment_of_area: Annotated[
            float,
            symbol(
                id="I_eff",
                glyph="I_{eff}",
                description="Equivalent effective second moment of area (y-y or z-z)",
                unit="mm^4",
                comment="Strength-basis scaling matching W_eff; not for deflection checks",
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
                description="Equivalent effective elastic section modulus in pure bending (y-y or z-z)",
                unit="mm^3",
                comment="Matches M_c,Rd = W_eff f_y / gamma_M1 for Class 4; equals S_t for Class 1-3",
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
