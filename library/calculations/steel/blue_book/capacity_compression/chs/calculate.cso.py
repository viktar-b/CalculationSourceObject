"""Compression resistance and buckling capacity for circular hollow sections (CHS)."""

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
    title="Blue Book: Circular hollow section compression capacity",
    metadata={
        "ogFixture": "fixtures/og-cso/40-pure-compression-section-capacity-hot-formed-circular-hollow-sections-wsw6b6127de.json",
        "ogSourceId": "wsw6b6127de",
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-6 / SCI P363",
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
        float, symbol(glyph="v_{t}", description="Poisson's ratio", unit="")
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
            description="Partial factor for resistance of cross-sections whatever the class",
            unit="",
        ),
    ] = 1.0,
    gamma_m1: Annotated[
        float,
        symbol(
            glyph='gamma_{"M1"}',
            description="Partial factor for resistance of members to instability assessed by member checks",
            unit="",
        ),
    ] = 1.0,
    buckling_length_y: Annotated[
        float,
        symbol(
            glyph='L_{"cr,y"}',
            description="Flexural buckling length (also passed as unstiffened shell length for Class 4 checks)",
            unit="mm",
        ),
    ] = 14000.0,
    buckling_length_t: Annotated[
        float,
        symbol(
            glyph='L_{"cr,t"}',
            description="Torsional buckling length (retained for fixture parity; unused because warping constant is zero)",
            unit="mm",
        ),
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
            labels={
                1: "BC2-BC2 (pinned-pinned, C_xb = 1)",
                3: "BC1-BC2 (clamped-pinned, C_xb = 3)",
                6: "BC1-BC1 (clamped-clamped, C_xb = 6)",
            },
        ),
    ] = 1,
) -> CalculationResults:
    assert outside_diameter > 0, "Outside diameter must be positive"
    assert section_thickness > 0, "Section thickness must be positive"
    assert (
        section_thickness < outside_diameter / 2
    ), "Section thickness must be less than half the outside diameter"
    assert young_modulus > 0, "Young's modulus must be positive"
    assert 0 <= poisson_ratio < 0.5, "Poisson's ratio must satisfy 0 <= v_t < 0.5"
    assert density > 0, "Density must be positive"
    assert gamma_m0 > 0, "Partial factor gamma_M0 must be positive"
    assert gamma_m1 > 0, "Partial factor gamma_M1 must be positive"
    assert buckling_length_y > 0, "Flexural buckling length must be positive"
    assert buckling_length_t > 0, "Torsional buckling length must be positive"

    text(
        id="scope",
        content=(
            "Cross-section compression resistance and member buckling capacity "
            "under uniform concentric compression for a hot-finished circular "
            "hollow section (CHS) per BS EN 1993-1-1 Cl. 6.2.4 and "
            "Cl. 6.3.1.1-6.3.1.4, BS EN 1993-1-6:2007 Cl. 8.5.2 and Annex D.1.2 "
            "(for Class 4 sections), and SCI P363, referencing frozen fixture "
            "#40 (wsw6b6127de). Composes steel/blue_book/effective_compression/chs "
            "once (passing L_cr,y as the unstiffened shell length L_sh) and "
            "shared/en1993/buckling/perry_robertson for flexural and torsional "
            "buckling (call prefixes fb and tb). The default CHS 42.4 x 3.2 in "
            "S275 at L_cr,y = L_cr,t = 14000 mm preserves the fixture #40 "
            "baseline (lambda_yy approx 11.6, extreme slenderness outside "
            "typical column practice). "
            "Because a CHS is axisymmetric (I_y = I_z), flexural buckling about "
            "the y-y and z-z axes coincides when buckling lengths match; if "
            "restraint differs by axis, supply the larger governing buckling "
            "length as L_cr,y. The imperfection factor follows BS EN 1993-1-1 "
            "Table 6.2 for hot-finished hollow sections (BS EN 10210): curve a0 "
            "(alpha = 0.13) for S460 and curve a (alpha = 0.21) for S235 to "
            "S420; cold-formed hollow sections (BS EN 10219) require curve c "
            "(alpha = 0.49) and are not covered here. Per Cl. 6.3.1.4(3), the "
            "same z-axis buckling curve is used for torsional buckling. "
            "For a closed axisymmetric CHS the warping constant is zero "
            "(I_w = 0) and i_0^2 = i_y^2 + i_z^2 = 2 K_t^2, so "
            "N_cr,T = G_t I_torsion / (2 K_t^2) does not depend on L_cr,t. "
            "Class 4 shell partial factor: for Class 4 CHS "
            "(d_out / t_t > 90 epsilon_t^2), A_eff = chi_x A_t incorporates "
            "BS EN 1993-1-6 meridional shell buckling. BS EN 1993-1-6 Cl. 8.5.2(1) "
            "and Cl. 1.3 recommend a shell partial factor gamma_M1 >= 1.1 "
            "(check the UK National Annex). Accordingly, gamma_c uses gamma_M0 "
            "for Class 1 to 3 and gamma_M1 for Class 4; because gamma_M1 "
            "defaults to 1.0 to preserve fixture #40 (EN 1993-1-1 UK NA for "
            "Class 1 to 3 member buckling), engineers checking Class 4 CHS must "
            "supply an appropriate shell partial factor gamma_M1 >= 1.1 (note "
            "that gamma_M1 is also applied to N_b,y,Rd and N_b,T,Rd, which is "
            "conservative relative to EN 1993-1-1's gamma_M1 = 1.0). "
            "Intentional differences versus fixture #40: "
            "(1) fixed the Class 4 flexural slenderness double-reduction bug "
            "where fixture #40 evaluated sqrt((A_eff f_y / N_cr,y) "
            "Delta_a,reduction) using an already-reduced A_eff, replacing it "
            "with lambda_yy = sqrt(A_eff f_y / N_cr,y) per BS EN 1993-1-1 "
            "Cl. 6.3.1.2 Eq. (6.50) and Cl. 6.3.1.3 (unchanged for Class 1 to 3); "
            "(2) applied gamma_c = gamma_M1 to Class 4 N_c,Rd per "
            "BS EN 1993-1-6 Cl. 8.5.2(1) while retaining gamma_M0 for Class 1 "
            "to 3 (identical to fixture #40 for Class 1 to 3 and whenever "
            "gamma_M0 = gamma_M1); "
            "(3) added governing N_b,Rd = min(N_b,y,Rd, N_b,T,Rd), renamed "
            "fixture #40's flexural N_b,Rd to N_b,y,Rd, and aligned buckling "
            "glyphs with EN 1993-1-1 (Phi_y, chi_y, N_cr,T, lambda_T, Phi_T, "
            "chi_T, N_b,T,Rd); "
            "(4) composed shared/en1993/buckling/perry_robertson (removing "
            "separate top-level unclamped chi_yy,1 and chi_torsion,1 rows, and "
            "clamping chi = 1.0 for lambda <= 0.2 per Cl. 6.3.1.2(4)); "
            "(5) simplified N_cr,T by omitting the zero warping term while "
            "retaining L_cr,t as an input for parity; "
            "(6) composed effective_compression/chs, inheriting fixture #32 "
            "fixes (EN 1993-1-6 meridional shell buckling replacing the "
            "inapplicable EN 1993-1-5 flat-plate reduction, removing psi_t, "
            "k_sigma and checkPsi, adding Q_wk and C_xb, passing shell_length = "
            "L_cr,y, thickness-stepped EN 10025-2/-3/-4 yield strengths adding "
            "en10025_part and S235 and removing flat f_y,420 and -1 fallback, "
            "omitting erroneous P_in/P_out and redundant C_y/C_z, and using "
            "integer class indicators instead of booleans); "
            "(7) corrected the gamma_M1 description (fixture #40 repeated the "
            "cross-section resistance wording from gamma_M0), added leading "
            "input guards, filled blank descriptions, and normalised "
            "dimensionless units from '-' to ''. "
            "Limitations: pure concentric axial compression only (no bending, "
            "shear, torsion, or combined-action interaction); verify nominal "
            "yield strengths against BS EN 10210-1 and consult "
            "BS EN 1993-1-6:2007+A1:2017 plus independent engineering review "
            "before project use, especially for Class 4 shells."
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
                description="Governing partial factor for cross-section compression resistance (gamma_M0 for Class 1-3; gamma_M1 for Class 4)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.2.4 (Class 1-3); BS EN 1993-1-6 Cl. 8.5.2(1) (Class 4, recommend gamma_M1 >= 1.1)",
            ),
        ] = gamma_m1 if effective["is_class_four"] == 1 else gamma_m0

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design resistance of the cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eq. (6.10)-(6.11); BS EN 1993-1-6 Cl. 8.5.2 for Class 4",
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
                "By circular symmetry I_y = I_z = I_t, so flexural buckling "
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
                glyph='lambda_{"yy"}',
                description="Non-dimensional slenderness for flexural buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.50) / Cl. 6.3.1.3",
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
                glyph="lambda_{T}",
                description="Non-dimensional slenderness for torsional buckling",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.1.4 Eq. (6.52)-(6.53)",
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
