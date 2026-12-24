"""Profile-agnostic member buckling interaction per BS EN 1993-1-1 Cl. 6.3.3 Annex B (Method 2)."""

from typing import Annotated

from cso_python import (
    CalculationResults,
    bounds,
    calculation,
    document_section,
    section,
    symbol,
    text,
)

from .interaction_types import (
    AnnexBSectionType,
    DeltaMomentY,
    DeltaMomentZ,
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    EquivalentMomentFactorLT,
    EquivalentMomentFactorY,
    EquivalentMomentFactorZ,
    InteractionSectionClass,
    TorsionalSusceptibility,
)


@calculation(
    id="en1993-interaction-member-annex-b",
    title="EN 1993-1-1 member buckling interaction (Cl. 6.3.3 Annex B)",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.3.3 & Annex B (Method 2)",
        "keyOutputs": [
            "interaction_ratio_6_61",
            "interaction_ratio_6_62",
            "governing_interaction_ratio",
        ],
    },
)
@section(
    id="interaction-member-annex-b",
    title="Member buckling interaction under compression and biaxial bending",
    root=True,
)
def calculate(
    section_class: InteractionSectionClass = 1,
    annex_b_section_type: AnnexBSectionType = 1,
    torsional_susceptibility: TorsionalSusceptibility = 2,
    applied_axial_force: DesignAxialForce = 400.0,
    applied_moment_y: DesignMomentY = 180.0,
    applied_moment_z: DesignMomentZ = 35.0,
    buckling_resistance_y: Annotated[
        float,
        symbol(
            glyph='N_{"b,y,Rd"}',
            description="Design flexural buckling resistance about major axis (χ_y N_Rk / γ_M1)",
            unit="kN",
        ),
        bounds(gt=0.0),
    ] = 2000.0,
    buckling_resistance_z: Annotated[
        float,
        symbol(
            glyph='N_{"b,z,Rd"}',
            description="Design flexural buckling resistance about minor axis (χ_z N_Rk / γ_M1)",
            unit="kN",
        ),
        bounds(gt=0.0),
    ] = 1400.0,
    buckling_moment_resistance_y: Annotated[
        float,
        symbol(
            glyph='M_{"b,y,Rd"}',
            description="Design major-axis buckling moment resistance (χ_LT M_y,Rk / γ_M1; use χ_LT = 1.0 for Table B.1)",
            unit="kNm",
        ),
        bounds(gt=0.0),
    ] = 420.0,
    moment_resistance_z_m1: Annotated[
        float,
        symbol(
            glyph='M_{"z,b,Rd"}',
            description="Design minor-axis bending resistance for Cl. 6.3.3 (M_z,Rk / γ_M1)",
            unit="kNm",
        ),
        bounds(gt=0.0),
    ] = 180.0,
    slenderness_y: Annotated[
        float,
        symbol(
            glyph="bar(lambda)_{y}",
            description="Non-dimensional flexural buckling slenderness about major axis (y-y)",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 0.7,
    slenderness_z: Annotated[
        float,
        symbol(
            glyph="bar(lambda)_{z}",
            description="Non-dimensional flexural buckling slenderness about minor axis (z-z)",
            unit="",
        ),
        bounds(gt=0.0),
    ] = 0.95,
    c_my: EquivalentMomentFactorY = 0.9,
    c_mz: EquivalentMomentFactorZ = 0.9,
    c_mlt: EquivalentMomentFactorLT = 0.9,
    delta_moment_y: DeltaMomentY = 0.0,
    delta_moment_z: DeltaMomentZ = 0.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Uses Method 2 (Annex B Tables B.1–B.2) for Class 1–4 uniform members; Class 3–4 use elastic k_{ij}, and Class 4 adds ΔM_{y,Ed}, ΔM_{z,Ed} in Eqs. (6.61)–(6.62); Annex A is excluded.\n"
            "- Enter N_{Ed}, M_{y,Ed}, M_{z,Ed}, ΔM_{y,Ed}, and ΔM_{z,Ed} as non-negative magnitudes (ΔM_{Ed} applies to Class 4 only); for Table B.1 supply M_{b,y,Rd} = M_{y,Rk} / γ_{M1} (χ_{LT} = 1.0).\n"
            "- Interaction factors k_{ij} are clamped non-negative when μ > 1.0 so moments cannot reduce over-utilization."
        ),
    )

    with document_section(
        id="axial-buckling-ratios",
        title="Axial buckling utilization ratios and Class 4 effective moments",
    ):
        axial_buckling_ratio_y: Annotated[
            float,
            symbol(
                id="mu_y",
                glyph="μ_{y}",
                description="Major-axis axial buckling utilization ratio N_Ed / N_b,y,Rd",
                unit="",
            ),
        ] = applied_axial_force / buckling_resistance_y

        axial_buckling_ratio_z: Annotated[
            float,
            symbol(
                id="mu_z",
                glyph="μ_{z}",
                description="Minor-axis axial buckling utilization ratio N_Ed / N_b,z,Rd",
                unit="",
            ),
        ] = applied_axial_force / buckling_resistance_z

        active_delta_moment_y: Annotated[
            float,
            symbol(
                id="dM_y_act",
                glyph='Δ_{"My,act"}',
                description="Active Class 4 centroid-shift major-axis moment (0 for Classes 1–3)",
                unit="kNm",
            ),
        ] = delta_moment_y if section_class == 4 else 0.0

        active_delta_moment_z: Annotated[
            float,
            symbol(
                id="dM_z_act",
                glyph='Δ_{"Mz,act"}',
                description="Active Class 4 centroid-shift minor-axis moment (0 for Classes 1–3)",
                unit="kNm",
            ),
        ] = delta_moment_z if section_class == 4 else 0.0

        total_moment_y: Annotated[
            float,
            symbol(
                id="M_y_tot",
                glyph="M_{y,tot}",
                description="Total design major-axis moment M_y,Ed + ΔM_y,Ed for Cl. 6.3.3 Eqs. (6.61)–(6.62)",
                unit="kNm",
            ),
        ] = applied_moment_y + active_delta_moment_y

        total_moment_z: Annotated[
            float,
            symbol(
                id="M_z_tot",
                glyph="M_{z,tot}",
                description="Total design minor-axis moment M_z,Ed + ΔM_z,Ed for Cl. 6.3.3 Eqs. (6.61)–(6.62)",
                unit="kNm",
            ),
        ] = applied_moment_z + active_delta_moment_z

    with document_section(
        id="interaction-factors",
        title="Annex B interaction factors (Tables B.1 & B.2)",
    ):
        k_yy_class12: Annotated[
            float,
            symbol(
                id="k_yy_pl",
                glyph='k_{"yy,pl"}',
                description="Class 1–2 major-axis interaction factor (Table B.1: C_my (1 + (λ̄_y - 0.2) μ_y) <= C_my (1 + 0.8 μ_y))",
                unit="",
            ),
        ] = max(
            c_my * (1.0 + min(slenderness_y - 0.2, 0.8) * axial_buckling_ratio_y),
            0.0,
        )

        k_yy_class3: Annotated[
            float,
            symbol(
                id="k_yy_el",
                glyph='k_{"yy,el"}',
                description="Class 3–4 major-axis interaction factor (Table B.1: C_my (1 + 0.6 λ̄_y μ_y) <= C_my (1 + 0.6 μ_y))",
                unit="",
            ),
        ] = c_my * (1.0 + 0.6 * min(slenderness_y, 1.0) * axial_buckling_ratio_y)

        k_yy: Annotated[
            float,
            symbol(
                id="k_yy",
                glyph="k_{yy}",
                description="Governing interaction factor k_yy (Annex B Tables B.1–B.2)",
                unit="",
            ),
        ] = k_yy_class12 if section_class <= 2 else k_yy_class3

        k_zz_i_class12: Annotated[
            float,
            symbol(
                id="k_zz_I",
                glyph='k_{"zz,I"}',
                description="Class 1–2 I/open-section k_zz (Table B.1: C_mz (1 + (2 λ̄_z - 0.6) μ_z) <= C_mz (1 + 1.4 μ_z))",
                unit="",
            ),
        ] = max(
            c_mz
            * (1.0 + min(2.0 * slenderness_z - 0.6, 1.4) * axial_buckling_ratio_z),
            0.0,
        )

        k_zz_hollow_class12: Annotated[
            float,
            symbol(
                id="k_zz_HS",
                glyph='k_{"zz,HS"}',
                description="Class 1–2 hollow-section k_zz (Table B.1: C_mz (1 + (λ̄_z - 0.2) μ_z) <= C_mz (1 + 0.8 μ_z))",
                unit="",
            ),
        ] = max(
            c_mz * (1.0 + min(slenderness_z - 0.2, 0.8) * axial_buckling_ratio_z),
            0.0,
        )

        k_zz_class3: Annotated[
            float,
            symbol(
                id="k_zz_el",
                glyph='k_{"zz,el"}',
                description="Class 3–4 minor-axis interaction factor (Table B.1: C_mz (1 + 0.6 λ̄_z μ_z) <= C_mz (1 + 0.6 μ_z))",
                unit="",
            ),
        ] = c_mz * (1.0 + 0.6 * min(slenderness_z, 1.0) * axial_buckling_ratio_z)

        k_zz: Annotated[
            float,
            symbol(
                id="k_zz",
                glyph="k_{zz}",
                description="Governing interaction factor k_zz (Annex B Tables B.1–B.2)",
                unit="",
            ),
        ] = (
            k_zz_class3
            if section_class >= 3
            else k_zz_i_class12
            if annex_b_section_type == 1
            else k_zz_hollow_class12
        )

        k_yz: Annotated[
            float,
            symbol(
                id="k_yz",
                glyph="k_{yz}",
                description="Governing interaction factor k_yz (0.6 k_zz Class 1–2; k_zz Class 3–4)",
                unit="",
            ),
        ] = 0.6 * k_zz if section_class <= 2 else k_zz

        k_zy_table_b1: Annotated[
            float,
            symbol(
                id="k_zy_B1",
                glyph='k_{"zy,B1"}',
                description="Table B.1 k_zy for members not susceptible to torsional deformations (0.6 k_yy Class 1–2; 0.8 k_yy Class 3–4)",
                unit="",
            ),
        ] = 0.6 * k_yy if section_class <= 2 else 0.8 * k_yy

        k_zy_table_b2_c12_general: Annotated[
            float,
            symbol(
                id="k_zy_B2g",
                glyph='k_{"zy,B2,g"}',
                description="Table B.2 Class 1–2 k_zy for λ̄_z >= 0.4",
                unit="",
            ),
        ] = max(
            1.0 - 0.1 * slenderness_z * axial_buckling_ratio_z / (c_mlt - 0.25),
            1.0 - 0.1 * axial_buckling_ratio_z / (c_mlt - 0.25),
            0.0,
        )

        k_zy_table_b2_c12: Annotated[
            float,
            symbol(
                id="k_zy_B2p",
                glyph='k_{"zy,B2,pl"}',
                description="Table B.2 Class 1–2 k_zy including λ̄_z < 0.4 low-slenderness cap",
                unit="",
            ),
        ] = (
            max(
                min(
                    0.6 + slenderness_z,
                    1.0 - 0.1 * slenderness_z * axial_buckling_ratio_z / (c_mlt - 0.25),
                ),
                0.0,
            )
            if slenderness_z < 0.4
            else k_zy_table_b2_c12_general
        )

        k_zy_table_b2_c3: Annotated[
            float,
            symbol(
                id="k_zy_B2e",
                glyph='k_{"zy,B2,el"}',
                description="Table B.2 Class 3–4 k_zy for members susceptible to torsional deformations",
                unit="",
            ),
        ] = max(
            1.0 - 0.05 * slenderness_z * axial_buckling_ratio_z / (c_mlt - 0.25),
            1.0 - 0.05 * axial_buckling_ratio_z / (c_mlt - 0.25),
            0.0,
        )

        k_zy: Annotated[
            float,
            symbol(
                id="k_zy",
                glyph="k_{zy}",
                description="Governing interaction factor k_zy (Annex B Table B.1 or Table B.2)",
                unit="",
            ),
        ] = (
            k_zy_table_b1
            if torsional_susceptibility == 1
            else k_zy_table_b2_c12
            if section_class <= 2
            else k_zy_table_b2_c3
        )

    with document_section(
        id="interaction-equations",
        title="Cl. 6.3.3 member buckling interaction equations",
    ):
        interaction_ratio_6_61: Annotated[
            float,
            symbol(
                id="U_b_y",
                glyph="U_{b,y}",
                description="Member buckling interaction ratio per Cl. 6.3.3 eq. (6.61)",
                unit="",
            ),
        ] = (
            axial_buckling_ratio_y
            + k_yy * (total_moment_y / buckling_moment_resistance_y)
            + k_yz * (total_moment_z / moment_resistance_z_m1)
        )

        interaction_ratio_6_62: Annotated[
            float,
            symbol(
                id="U_b_z",
                glyph="U_{b,z}",
                description="Member buckling interaction ratio per Cl. 6.3.3 eq. (6.62)",
                unit="",
            ),
        ] = (
            axial_buckling_ratio_z
            + k_zy * (total_moment_y / buckling_moment_resistance_y)
            + k_zz * (total_moment_z / moment_resistance_z_m1)
        )

        governing_interaction_ratio: Annotated[
            float,
            symbol(
                id="U_mb",
                glyph='U_{"mb"}',
                description="Governing member buckling interaction ratio max(eq. 6.61, eq. 6.62) (<= 1.0 required)",
                unit="",
            ),
        ] = max(interaction_ratio_6_61, interaction_ratio_6_62)

    return {
        "k_yy": k_yy,
        "k_yz": k_yz,
        "k_zy": k_zy,
        "k_zz": k_zz,
        "interaction_ratio_6_61": interaction_ratio_6_61,
        "interaction_ratio_6_62": interaction_ratio_6_62,
        "governing_interaction_ratio": governing_interaction_ratio,
    }
