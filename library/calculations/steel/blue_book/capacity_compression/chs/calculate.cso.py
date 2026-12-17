"""Compression resistance and buckling capacity for hot-finished circular hollow sections (CHS)."""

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
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from _cso_bindings.steel.blue_book.effective_compression.chs.calculate import (
    calculate as effective_section,
)
from shared.en1993.material.grades import En10025Part, SteelGrade


@calculation(
    id="blue-book-chs-capacity-compression",
    title="Blue Book: Hot-finished circular hollow section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6:2007 / BS EN 10210-2 / SCI P363",
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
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
    gamma_m0: Annotated[
        float,
        symbol(
            glyph='gamma_{"M0"}',
            description="Partial factor for resistance of Class 1-3 cross-sections",
            unit="",
            comment="BS EN 1993-1-1 Cl. 6.1(1); Class 4 uses gamma_M1,sh",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
            comment="BS EN 1993-1-1 Cl. 6.1(1); applies to N_b,y,Rd and N_b,T,Rd",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Flexural buckling length (also passed as unstiffened shell length L_sh for Class 4 checks)",
            unit="mm",
            comment="Supply max(L_cr,y, L_cr,z) if restraints differ; assumes L_sh = L_cr,y >= l",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length (unused because warping constant I_w = 0)",
            unit="mm",
        ),
    ] = 14000.0,
    fabrication_quality: Annotated[
        Literal[16, 25, 40],
        symbol(
            glyph="Q_{wk}",
            description="Fabrication tolerance quality parameter (BS EN 1993-1-6 Table D.2)",
            unit="",
            comment="16 = Class C (normal), 25 = Class B (high), 40 = Class A (excellent)",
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
            comment="1 = BC2-BC2 (axially free), 3 = BC1-BC2, 6 = BC1-BC1 (axially restrained); Table 5.1",
            labels={
                1: "BC2-BC2 (axially free, C_xb = 1)",
                3: "BC1-BC2 (one axially restrained, one free, C_xb = 3)",
                6: "BC1-BC1 (axially restrained, C_xb = 6)",
            },
        ),
    ] = 1,
    gamma_m1_shell: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1,sh"}',
            description="Partial factor for shell buckling resistance (Class 4 CHS)",
            unit="",
            comment="BS EN 1993-1-6:2007 Cl. 8.5.2(2) Note (recommended >= 1.1)",
        ),
    ] = 1.1,
) -> CalculationResults:
    assert outside_diameter > 0, "Outside diameter must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert (
        section_thickness < outside_diameter / 2
    ), "Section thickness must be less than half the outside diameter"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= nu_t < 0.5"
    assert density > 0, "Density must be positive"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert gamma_m1_shell >= 1.1, (
        "Shell buckling partial factor gamma_M1,sh must be at least 1.1 per BS EN 1993-1-6:2007 Cl. 8.5.2(2) Note"
    )
    assert buckling_length_y > 0, "Flexural buckling length must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"
    assert fabrication_quality > 0, "Fabrication quality parameter Q_wk must be positive"
    assert boundary_condition_factor > 0, "Boundary condition parameter C_xb must be positive"

    text(
        id="scope",
        content=(
            "Cross-section compression resistance and member buckling capacity "
            "under uniform concentric compression for a hot-finished circular "
            "hollow section (CHS, BS EN 10210-2) per BS EN 1993-1-1 Cl. 6.2.4 and "
            "Cl. 6.3.1.1-6.3.1.4, BS EN 1993-1-6:2007 Cl. 8.5.2 and Annex D.1.2 "
            "(for Class 4 sections), and SCI P363 (Blue Book). Standalone default "
            "inputs represent a CHS 42.4 x 3.2 in S275 at L_cr,y = L_cr,t = "
            "14000 mm (λ̄_yy approx 11.6, extreme slenderness outside typical "
            "column practice). Allowed discrete choices: steel grade g_st in "
            "{235, 275, 355, 420, 460} (S235-S460), product standard part p_std "
            "in {2, 3, 4} (2 = EN 10025-2, 3 = EN 10025-3, 4 = EN 10025-4), "
            "Q_wk in {16, 25, 40}, and C_xb in {1, 3, 6}. Effective section "
            "properties are evaluated once (passing L_sh = L_cr,y as the "
            "unstiffened shell length for Class 4 checks), and Perry-Robertson "
            "buckling reduction factors are evaluated for flexural and torsional "
            "modes (call suffixes fb and tb, capping chi = 1.0 for slenderness "
            "<= 0.2 per Cl. 6.3.1.2(4)). Reusing L_cr,y as the Class 4 shell "
            "length assumes L_sh = L_cr,y >= l, where l is the physical "
            "unstiffened cylinder length (for rotationally restrained columns "
            "with L_cr,y < l and no intermediate ring stiffeners, verify Class 4 "
            "shell buckling using l directly). In BS EN 1993-1-6 Table 5.1, "
            "BC2 denotes an axially free boundary (w = 0, N_x prescribed) "
            "independent of rotational restraint (r/f), rather than pinned-pinned. "
            "Because a CHS is axisymmetric (I_y = I_z), flexural buckling about "
            "y-y and z-z coincides when buckling lengths match; supply the larger "
            "governing length as L_cr,y when restraints differ. Although nominal "
            "CHS geometry is identical in BS EN 10210-2 and BS EN 10219-2, the "
            "imperfection factor here follows BS EN 1993-1-1 Table 6.2 for "
            "hot-finished hollow sections only: curve a0 (alpha = 0.13) for S460 "
            "and curve a (alpha = 0.21) for S235-S420; cold-formed EN 10219-2 CHS "
            "uses curve c (alpha = 0.49) and is not covered here. Per "
            "Cl. 6.3.1.4(3), the same curve applies to torsional buckling. For a "
            "closed axisymmetric CHS, I_w = 0 and i_0^2 = 2 K_t^2, so "
            "N_cr,T = G_t I_T / (2 K_t^2) is independent of L_cr,t. "
            "Non-dimensional slendernesses use gross-section critical loads and "
            "single-reduction A_eff per Cl. 6.3.1.3(1) Eq. (6.50)-(6.51) and "
            "Cl. 6.3.1.4(2) Eq. (6.52)-(6.53). For Class 4 CHS "
            "(d_out / t_t > 90 epsilon_t^2), A_eff = chi_x A_t incorporates "
            "BS EN 1993-1-6:2007 meridional shell buckling; per BS EN 1993-1-6 "
            "Cl. 8.5.2(1)-(2) (Cl. 8.5.2(2) Note recommends gamma_M1 >= 1.1), "
            "gamma_c selects gamma_M0 (default 1.0) for Class 1-3 and the "
            "dedicated shell partial factor gamma_M1,sh (default 1.1) for "
            "Class 4, while EN 1993-1-1 member buckling checks N_b,y,Rd and "
            "N_b,T,Rd retain gamma_M1 (default 1.0). Both N_Ed <= N_c,Rd "
            "(Cl. 6.2.4) and N_Ed <= N_b,Rd (Cl. 6.3.1.1) must be satisfied "
            "independently. Limitations: pure concentric axial compression only "
            "(no bending, shear, torsion, or combined-action interaction); "
            "verify nominal yield strengths against BS EN 10210-1 (up to "
            "t_t <= 65 mm) and consult BS EN 1993-1-6:2007+A1:2017 plus "
            "independent engineering review before project use, especially for "
            "Class 4 shells."
        ),
    )
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption="Schematic circular hollow section showing outside diameter d_out, wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z.",
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )

    effective = effective_section(
        outside_diameter=outside_diameter,
        section_thickness=section_thickness,
        young_modulus=young_modulus,
        poisson_ratio=poisson_ratio,
        density=density,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
        shell_length=buckling_length_y,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
    )

    with document_section(
        id="cross-section-resistance",
        title="Design resistance under uniform compression",
    ):
        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="gamma_{c}",
                description="Governing partial factor for cross-section compression resistance (gamma_M0 for Class 1-3; gamma_M1,sh for Class 4)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.2.4 (Class 1-3); BS EN 1993-1-6:2007 Cl. 8.5.2(1)-(2) (Class 4, gamma_M1,sh >= 1.1)",
            ),
        ] = gamma_m1_shell if effective["is_class_four"] == 1 else gamma_m0

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design resistance of the cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10)-(6.11); BS EN 1993-1-6:2007 Cl. 8.5.2(1)-(2) for Class 4",
            ),
        ] = (
            effective["effective_area"]
            * effective["governing_yield_strength"]
            / (cross_section_partial_factor * 1000.0)
        )

    with document_section(
        id="flexural-buckling",
        title="Flexural buckling parameters (y-y and z-z axes)",
    ):
        text(
            id="flexural-symmetry-note",
            content=(
                "By circular symmetry I_y = I_z = I, so flexural buckling "
                "about y-y and z-z is identical for equal buckling lengths. "
                "Supply the governing (larger) buckling length as L_cr,y when "
                "restraints differ about the two axes."
            ),
        )

        elastic_critical_flexural_force: Annotated[
            float,
            symbol(
                id="N_cr_y",
                glyph='N_{"cr,y"}',
                description="Elastic critical flexural buckling force about y-y (and z-z) axis",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2-6.3.1.3 (Euler critical load)",
            ),
        ] = (
            math.pi**2
            * young_modulus
            * effective["second_moment_of_area_y"]
            / buckling_length_y**2
        )

        flexural_slenderness: Annotated[
            float,
            symbol(
                id="lambda_yy",
                glyph='bar(lambda)_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.3(1) Eq. (6.50)-(6.51)",
            ),
        ] = math.sqrt(
            effective["effective_area"]
            * effective["governing_yield_strength"]
            / elastic_critical_flexural_force
        )

        buckling_imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_buckling",
                glyph='alpha_{"buckling"}',
                description="Imperfection factor for hot-finished hollow section (curve a0 for S460, curve a otherwise)",
                unit="",
                comment="BS EN 1993-1-1 Table 6.1 and Table 6.2 (hot-finished only; cold-formed uses curve c, 0.49)",
            ),
        ] = 0.13 if steel_grade == 460 else 0.21

    flexural_buckling = perry_robertson(
        slenderness=flexural_slenderness,
        imperfection_factor=buckling_imperfection_factor,
    )

    with document_section(
        id="flexural-buckling-resistance",
        title="Flexural buckling resistance (y-y and z-z axes)",
    ):
        flexural_auxiliary_factor: Annotated[
            float,
            symbol(
                id="Phi_y",
                glyph="Phi_{y}",
                description="Auxiliary factor for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.49)",
            ),
        ] = flexural_buckling["auxiliary_factor"]

        flexural_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_y",
                glyph="chi_{y}",
                description="Reduction factor for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.49), chi_y <= 1.0",
            ),
        ] = flexural_buckling["reduction_factor"]

        flexural_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_y_Rd",
                glyph='N_{"b,y,Rd"}',
                description="Design flexural buckling resistance of the compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 Eq. (6.47)-(6.48)",
            ),
        ] = (
            flexural_reduction_factor
            * effective["effective_area"]
            * effective["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

    with document_section(
        id="torsional-buckling",
        title="Torsional buckling parameters",
    ):
        elastic_critical_torsional_force: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph='N_{"cr,T"}',
                description="Elastic critical torsional buckling force (I_w = 0, i_0^2 = 2 K_t^2)",
                unit="N",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4; closed CHS has zero warping constant",
            ),
        ] = (
            effective["shear_modulus"]
            * effective["torsional_constant"]
            / (2.0 * effective["radius_of_gyration"] ** 2)
        )

        torsional_slenderness: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph="bar(lambda)_{T}",
                description="Non-dimensional slenderness for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4(2) Eq. (6.52)-(6.53)",
            ),
        ] = math.sqrt(
            effective["effective_area"]
            * effective["governing_yield_strength"]
            / elastic_critical_torsional_force
        )

    torsional_buckling = perry_robertson(
        slenderness=torsional_slenderness,
        imperfection_factor=buckling_imperfection_factor,
    )

    with document_section(
        id="torsional-buckling-resistance",
        title="Torsional buckling resistance",
    ):
        torsional_auxiliary_factor: Annotated[
            float,
            symbol(
                id="Phi_T",
                glyph="Phi_{T}",
                description="Auxiliary factor for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.49) and Cl. 6.3.1.4(3)",
            ),
        ] = torsional_buckling["auxiliary_factor"]

        torsional_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_T",
                glyph="chi_{T}",
                description="Reduction factor for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.49) and Cl. 6.3.1.4(3), chi_T <= 1.0",
            ),
        ] = torsional_buckling["reduction_factor"]

        torsional_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph='N_{"b,T,Rd"}',
                description="Design torsional buckling resistance of the compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 Eq. (6.47)-(6.48) and Cl. 6.3.1.4",
            ),
        ] = (
            torsional_reduction_factor
            * effective["effective_area"]
            * effective["governing_yield_strength"]
            / (gamma_m1 * 1000.0)
        )

    with document_section(
        id="governing-resistance",
        title="Governing buckling resistance",
    ):
        buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph='N_{"b,Rd"}',
                description="Governing design buckling resistance of the compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 and Cl. 6.3.1.4",
            ),
        ] = min(flexural_buckling_resistance, torsional_buckling_resistance)

    return {
        "cross_section_partial_factor": cross_section_partial_factor,
        "compression_resistance": compression_resistance,
        "elastic_critical_flexural_force": elastic_critical_flexural_force,
        "flexural_slenderness": flexural_slenderness,
        "buckling_imperfection_factor": buckling_imperfection_factor,
        "flexural_auxiliary_factor": flexural_auxiliary_factor,
        "flexural_reduction_factor": flexural_reduction_factor,
        "flexural_buckling_resistance": flexural_buckling_resistance,
        "elastic_critical_torsional_force": elastic_critical_torsional_force,
        "torsional_slenderness": torsional_slenderness,
        "torsional_auxiliary_factor": torsional_auxiliary_factor,
        "torsional_reduction_factor": torsional_reduction_factor,
        "torsional_buckling_resistance": torsional_buckling_resistance,
        "buckling_resistance": buckling_resistance,
        "governing_yield_strength": effective["governing_yield_strength"],
        "epsilon": effective["epsilon"],
        "section_class": effective["section_class"],
        "is_class_one": effective["is_class_one"],
        "is_class_two": effective["is_class_two"],
        "is_class_three": effective["is_class_three"],
        "is_class_four": effective["is_class_four"],
        "chi_x": effective["chi_x"],
        "effective_area": effective["effective_area"],
        "area_reduction_factor": effective["area_reduction_factor"],
        "cross_section_area": effective["cross_section_area"],
        "mass_per_metre_length": effective["mass_per_metre_length"],
        "shear_modulus": effective["shear_modulus"],
        "second_moment_of_area_y": effective["second_moment_of_area_y"],
        "second_moment_of_area_z": effective["second_moment_of_area_z"],
        "radius_of_gyration_y": effective["radius_of_gyration_y"],
        "radius_of_gyration_z": effective["radius_of_gyration_z"],
        "torsional_constant": effective["torsional_constant"],
    }
