"""Compression resistance and buckling capacity for hot-finished circular hollow sections (CHS)."""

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
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "flexural_buckling_resistance",
            "torsional_buckling_resistance",
            "buckling_resistance",
            "governing_compression_resistance",
        ],
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    outside_diameter: Annotated[
        float,
        symbol(glyph="d_{out}", description="Outside diameter", unit="mm"),
        bounds(gt=0),
    ] = 42.4,
    section_thickness: Annotated[
        float,
        symbol(glyph="t_{t}", description="Section thickness", unit="mm"),
        bounds(gt=0),
    ] = 3.2,
    young_modulus: Annotated[
        float,
        symbol(glyph="E_{t}", description="Young's modulus", unit="N/mm^2"),
        bounds(gt=0),
    ] = 210000.0,
    poisson_ratio: Annotated[
        float,
        symbol(glyph="nu_{t}", description="Poisson's ratio", unit=""),
        bounds(ge=0, lt=0.5),
    ] = 0.3,
    density: Annotated[
        float,
        symbol(glyph="rho_{t}", description="Density", unit="kg/m^3"),
        bounds(gt=0),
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
        bounds(gt=0),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
            comment="BS EN 1993-1-1 Cl. 6.1(1); applies to N_b,y,Rd and N_b,T,Rd",
        ),
        bounds(gt=0),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Flexural buckling length (also passed as unstiffened shell length L_sh for Class 4 checks)",
            unit="mm",
            comment="Supply max(L_cr,y, L_cr,z) if restraints differ; assumes L_sh = L_cr,y >= l",
        ),
        bounds(gt=0),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length (unused because warping constant I_w = 0)",
            unit="mm",
        ),
        bounds(gt=0),
    ] = 14000.0,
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
            comment="Table 5.1",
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
            comment="Recommended minimum is 1.1.",
        ),
        bounds(ge=1.1, reason="BS EN 1993-1-6:2007 Cl. 8.5.2(2)"),
    ] = 1.1,
) -> CalculationResults:
    assert (
        section_thickness < outside_diameter / 2
    ), "Section thickness must be less than half the outside diameter"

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
            "Checks concentric compression of a hot-finished CHS (BS EN 10210-2) "
            "to BS EN 1993-1-1 Cl. 6.2.4, 6.3.1.1 to 6.3.1.4, and SCI P363.\n\n"
            "- Curve a0 (α = 0.13) governs S460, and curve a (α = 0.21) governs S235 to S420. Torsion uses the same curve.\n"
            "- Warping I_w = 0 leaves L_cr,t unused. Enter the larger length as L_cr,y when restraints differ.\n"
            "- Class 4 checks follow BS EN 1993-1-6:2007 Cl. 8.5.2 and Annex D.1.2 with L_sh = L_cr,y.\n"
            "- N_c,Rd uses γ_M1,sh for Class 4 and γ_M0 for Class 1 to 3; N_b,Rd uses γ_M1. Both checks must pass, so N_Rd = min(N_c,Rd, N_b,Rd) governs.\n"
            "- Excludes cold-formed BS EN 10219-2, bending, shear, torsion, and combined actions."
        ),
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
                "Circular symmetry gives I_y = I_z, so y-y and z-z buckling match. "
                "Enter the larger length as L_cr,y when restraints differ."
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
        title="Governing compression resistance",
    ):
        buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph='N_{"b,Rd"}',
                description="Governing design buckling resistance of the compression member",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.3.1.1 and Cl. 6.3.1.4; check alongside N_c,Rd",
            ),
        ] = min(flexural_buckling_resistance, torsional_buckling_resistance)

        governing_compression_resistance: Annotated[
            float,
            symbol(
                id="N_Rd",
                glyph='N_{"Rd"}',
                description="Governing design compression resistance (minimum of cross-section and member buckling checks)",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 and Cl. 6.3.1.1; ensures N_c,Rd is not exceeded when γ_M1,sh or γ_M0 > γ_M1",
            ),
        ] = min(compression_resistance, buckling_resistance)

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
        "governing_compression_resistance": governing_compression_resistance,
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
