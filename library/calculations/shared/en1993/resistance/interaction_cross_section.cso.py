"""Profile-agnostic cross-section axial and biaxial bending interaction per BS EN 1993-1-1 Cl. 6.2.9."""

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
    DeltaMomentY,
    DeltaMomentZ,
    DesignAxialForce,
    DesignMomentY,
    DesignMomentZ,
    InteractionProfileFamily,
    InteractionSectionClass,
)


@calculation(
    id="en1993-interaction-cross-section",
    title="EN 1993-1-1 cross-section axial and biaxial bending interaction",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.9 & Cl. 6.2.1(7)",
        "keyOutputs": [
            "reduced_moment_resistance_y",
            "reduced_moment_resistance_z",
            "cross_section_utilization",
        ],
    },
)
@section(
    id="interaction-cross-section",
    title="Cross-section interaction under axial force and biaxial bending",
    root=True,
)
def calculate(
    section_class: InteractionSectionClass = 1,
    profile_family: InteractionProfileFamily = 1,
    applied_axial_force: DesignAxialForce = 400.0,
    applied_moment_y: DesignMomentY = 180.0,
    applied_moment_z: DesignMomentZ = 35.0,
    axial_resistance: Annotated[
        float,
        symbol(
            glyph='N_{"Rd"}',
            description="Design cross-section axial resistance (N_pl,Rd Class 1–2; N_c,Rd Class 3–4 using A_eff)",
            unit="kN",
        ),
        bounds(gt=0.0),
    ] = 2500.0,
    moment_resistance_y: Annotated[
        float,
        symbol(
            glyph='M_{"c,y,Rd"}',
            description="Design major-axis cross-section bending resistance (W_pl,y Class 1–2; W_el,y Class 3; W_eff,y Class 4)",
            unit="kNm",
        ),
        bounds(gt=0.0),
    ] = 500.0,
    moment_resistance_z: Annotated[
        float,
        symbol(
            glyph='M_{"c,z,Rd"}',
            description="Design minor-axis cross-section bending resistance (W_pl,z Class 1–2; W_el,z Class 3; W_eff,z Class 4)",
            unit="kNm",
        ),
        bounds(gt=0.0),
    ] = 180.0,
    web_area_ratio: Annotated[
        float,
        symbol(
            glyph="r_{aw}",
            description="Geometric web-to-gross area ratio (A - 2 b t_f)/A for I/H or (A - 2 b t)/A for RHS/SHS",
            unit="",
        ),
        bounds(ge=0.0, le=1.0),
    ] = 0.3,
    flange_area_ratio: Annotated[
        float,
        symbol(
            glyph="r_{af}",
            description="Geometric flange-to-gross area ratio (A - 2 h t)/A for RHS/SHS",
            unit="",
        ),
        bounds(ge=0.0, le=1.0),
    ] = 0.3,
    delta_moment_y: DeltaMomentY = 0.0,
    delta_moment_z: DeltaMomentZ = 0.0,
) -> CalculationResults:
    text(
        id="scope",
        content=(
            "- Covers Class 1–4 cross-sections: Cl. 6.2.9.1 plastic interaction (Class 1–2), Cl. 6.2.9.2 / Cl. 6.2.1(7) linear elastic interaction (Class 3 & general open), and Cl. 6.2.9.3 Eq. (6.44) with ΔM_{y,Ed}, ΔM_{z,Ed} (Class 4).\n"
            "- Enter N_{Ed}, M_{y,Ed}, M_{z,Ed}, ΔM_{y,Ed}, and ΔM_{z,Ed} as non-negative magnitudes; ΔM_{Ed} applies only to Class 4, and Cl. 6.2.8 shear reduction is applied upstream.\n"
            "- When n_{ax} >= 1.0, reduced plastic resistances are zero and utilization reports the linear overload sum."
        ),
    )

    with document_section(
        id="axial-and-ratios",
        title="Axial ratio, effective moments, area ratios, and linear elastic interaction",
    ):
        axial_utilization: Annotated[
            float,
            symbol(
                id="n_ax",
                glyph="n_{ax}",
                description="Ratio of design axial force to cross-section axial resistance (Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = applied_axial_force / axial_resistance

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
                description="Total design major-axis bending moment M_y,Ed + ΔM_y,Ed (Cl. 6.2.9.3 Eq. (6.44))",
                unit="kNm",
            ),
        ] = applied_moment_y + active_delta_moment_y

        total_moment_z: Annotated[
            float,
            symbol(
                id="M_z_tot",
                glyph="M_{z,tot}",
                description="Total design minor-axis bending moment M_z,Ed + ΔM_z,Ed (Cl. 6.2.9.3 Eq. (6.44))",
                unit="kNm",
            ),
        ] = applied_moment_z + active_delta_moment_z

        capped_web_area_ratio: Annotated[
            float,
            symbol(
                id="a_w",
                glyph="a_{w}",
                description="Capped web area ratio (a_w <= 0.5 per Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = min(web_area_ratio, 0.5)

        capped_flange_area_ratio: Annotated[
            float,
            symbol(
                id="a_f",
                glyph="a_{f}",
                description="Capped flange area ratio for hollow sections (a_f <= 0.5 per Cl. 6.2.9.1(5))",
                unit="",
            ),
        ] = min(flange_area_ratio, 0.5)

        linear_interaction_ratio: Annotated[
            float,
            symbol(
                id="U_lin",
                glyph='U_{"lin"}',
                description="Linear interaction ratio (Cl. 6.2.1(7) / Cl. 6.2.9.2 Class 3 / Cl. 6.2.9.3 Eq. (6.44) Class 4)",
                unit="",
            ),
        ] = (
            axial_utilization
            + total_moment_y / moment_resistance_y
            + total_moment_z / moment_resistance_z
        )

    with document_section(
        id="reduced-moments",
        title="Axial-reduced plastic bending resistances (Cl. 6.2.9.1)",
    ):
        ih_moment_y: Annotated[
            float,
            symbol(
                id="M_N_y_IH",
                glyph='M_{"N,y,IH"}',
                description="Reduced major-axis plastic moment resistance for doubly symmetric I/H sections (eq. 6.36)",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else min(
                moment_resistance_y
                * (1.0 - axial_utilization)
                / (1.0 - 0.5 * capped_web_area_ratio),
                moment_resistance_y,
            )
        )

        ih_moment_z: Annotated[
            float,
            symbol(
                id="M_N_z_IH",
                glyph='M_{"N,z,IH"}',
                description="Reduced minor-axis plastic moment resistance for doubly symmetric I/H sections (eqs. 6.37–6.38)",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else moment_resistance_z
            if axial_utilization <= capped_web_area_ratio
            else moment_resistance_z
            * (
                1.0
                - (
                    (axial_utilization - capped_web_area_ratio)
                    / (1.0 - capped_web_area_ratio)
                )
                ** 2
            )
        )

        chs_reduction_factor: Annotated[
            float,
            symbol(
                id="r_CHS",
                glyph='r_{"CHS"}',
                description="CHS plastic moment reduction factor (1 - n_ax^1.7)",
                unit="",
            ),
        ] = 0.0 if axial_utilization >= 1.0 else 1.0 - axial_utilization**1.7

        chs_moment_y: Annotated[
            float,
            symbol(
                id="M_N_y_CHS",
                glyph='M_{"N,y,CHS"}',
                description="Reduced major-axis plastic moment resistance for CHS",
                unit="kNm",
            ),
        ] = moment_resistance_y * chs_reduction_factor

        chs_moment_z: Annotated[
            float,
            symbol(
                id="M_N_z_CHS",
                glyph='M_{"N,z,CHS"}',
                description="Reduced minor-axis plastic moment resistance for CHS",
                unit="kNm",
            ),
        ] = moment_resistance_z * chs_reduction_factor

        rhs_moment_y: Annotated[
            float,
            symbol(
                id="M_N_y_RHS",
                glyph='M_{"N,y,RHS"}',
                description="Reduced major-axis plastic moment resistance for RHS/SHS (eq. 6.39)",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else min(
                moment_resistance_y
                * (1.0 - axial_utilization)
                / (1.0 - 0.5 * capped_web_area_ratio),
                moment_resistance_y,
            )
        )

        rhs_moment_z: Annotated[
            float,
            symbol(
                id="M_N_z_RHS",
                glyph='M_{"N,z,RHS"}',
                description="Reduced minor-axis plastic moment resistance for RHS/SHS (eq. 6.40)",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else min(
                moment_resistance_z
                * (1.0 - axial_utilization)
                / (1.0 - 0.5 * capped_flange_area_ratio),
                moment_resistance_z,
            )
        )

        linear_moment_y: Annotated[
            float,
            symbol(
                id="M_N_y_lin",
                glyph='M_{"N,y,lin"}',
                description="Linear-interaction reduced major-axis moment resistance for Class 3–4 or general open sections",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else max(
                0.0,
                moment_resistance_y * (1.0 - axial_utilization)
                - active_delta_moment_y,
            )
        )

        linear_moment_z: Annotated[
            float,
            symbol(
                id="M_N_z_lin",
                glyph='M_{"N,z,lin"}',
                description="Linear-interaction reduced minor-axis moment resistance for Class 3–4 or general open sections",
                unit="kNm",
            ),
        ] = (
            0.0
            if axial_utilization >= 1.0
            else max(
                0.0,
                moment_resistance_z * (1.0 - axial_utilization)
                - active_delta_moment_z,
            )
        )

        reduced_moment_resistance_y: Annotated[
            float,
            symbol(
                id="M_N_y_Rd",
                glyph='M_{"N,y,Rd"}',
                description="Governing axial-reduced design major-axis moment resistance",
                unit="kNm",
            ),
        ] = (
            linear_moment_y
            if (section_class >= 3 or profile_family == 4)
            else ih_moment_y
            if profile_family == 1
            else chs_moment_y
            if profile_family == 2
            else rhs_moment_y
        )

        reduced_moment_resistance_z: Annotated[
            float,
            symbol(
                id="M_N_z_Rd",
                glyph='M_{"N,z,Rd"}',
                description="Governing axial-reduced design minor-axis moment resistance",
                unit="kNm",
            ),
        ] = (
            linear_moment_z
            if (section_class >= 3 or profile_family == 4)
            else ih_moment_z
            if profile_family == 1
            else chs_moment_z
            if profile_family == 2
            else rhs_moment_z
        )

    with document_section(
        id="biaxial-utilization",
        title="Biaxial exponents and cross-section utilization",
    ):
        rhs_biaxial_exponent: Annotated[
            float,
            symbol(
                id="alpha_RHS",
                glyph='α_{"RHS"}',
                description="RHS/SHS biaxial exponent 1.66 / (1 - 1.13 n_ax^2) capped at 6.0 (Cl. 6.2.9.1(6))",
                unit="",
            ),
        ] = (
            6.0
            if 6.0 * (1.0 - 1.13 * axial_utilization**2) <= 1.66
            else 1.66 / (1.0 - 1.13 * axial_utilization**2)
        )

        alpha_exponent: Annotated[
            float,
            symbol(
                id="alpha_bi",
                glyph="α_{bi}",
                description="Biaxial interaction exponent for major-axis bending (Cl. 6.2.9.1(6), eq. 6.41)",
                unit="",
            ),
        ] = (
            1.0
            if (section_class >= 3 or profile_family == 4)
            else 2.0
            if profile_family <= 2
            else rhs_biaxial_exponent
        )

        beta_exponent: Annotated[
            float,
            symbol(
                id="beta_bi",
                glyph="β_{bi}",
                description="Biaxial interaction exponent for minor-axis bending (Cl. 6.2.9.1(6), eq. 6.41)",
                unit="",
            ),
        ] = (
            1.0
            if (section_class >= 3 or profile_family == 4)
            else max(5.0 * axial_utilization, 1.0)
            if profile_family == 1
            else 2.0
            if profile_family == 2
            else rhs_biaxial_exponent
        )

        plastic_moment_ratio_y: Annotated[
            float,
            symbol(
                id="u_My",
                glyph="u_{My}",
                description="Major-axis uniaxial bending ratio M_y,Ed / M_N,y,Rd (eq. 6.31)",
                unit="",
            ),
        ] = (
            applied_moment_y / reduced_moment_resistance_y
            if reduced_moment_resistance_y > 0.0
            else linear_interaction_ratio
        )

        plastic_moment_ratio_z: Annotated[
            float,
            symbol(
                id="u_Mz",
                glyph="u_{Mz}",
                description="Minor-axis uniaxial bending ratio M_z,Ed / M_N,z,Rd (eq. 6.31)",
                unit="",
            ),
        ] = (
            applied_moment_z / reduced_moment_resistance_z
            if reduced_moment_resistance_z > 0.0
            else linear_interaction_ratio
        )

        biaxial_plastic_ratio: Annotated[
            float,
            symbol(
                id="U_bi",
                glyph="U_{bi}",
                description="Biaxial plastic interaction ratio (eq. 6.41)",
                unit="",
            ),
        ] = (
            plastic_moment_ratio_y**alpha_exponent
            + plastic_moment_ratio_z**beta_exponent
            if (reduced_moment_resistance_y > 0.0 and reduced_moment_resistance_z > 0.0)
            else linear_interaction_ratio
        )

        plastic_interaction_utilization: Annotated[
            float,
            symbol(
                id="U_pl",
                glyph='U_{"pl"}',
                description="Governing Class 1–2 cross-section utilization across axial, uniaxial, and biaxial checks",
                unit="",
            ),
        ] = (
            linear_interaction_ratio
            if axial_utilization >= 1.0
            else axial_utilization
            if (applied_moment_y == 0.0 and applied_moment_z == 0.0)
            else max(axial_utilization, plastic_moment_ratio_y)
            if applied_moment_z == 0.0
            else max(axial_utilization, plastic_moment_ratio_z)
            if applied_moment_y == 0.0
            else max(
                axial_utilization,
                plastic_moment_ratio_y,
                plastic_moment_ratio_z,
                biaxial_plastic_ratio,
            )
        )

        cross_section_utilization: Annotated[
            float,
            symbol(
                id="U_cs",
                glyph='U_{"cs"}',
                description="Governing cross-section interaction utilization (<= 1.0 required)",
                unit="",
            ),
        ] = (
            linear_interaction_ratio
            if (section_class >= 3 or profile_family == 4)
            else plastic_interaction_utilization
        )

    return {
        "axial_utilization": axial_utilization,
        "reduced_moment_resistance_y": reduced_moment_resistance_y,
        "reduced_moment_resistance_z": reduced_moment_resistance_z,
        "alpha_exponent": alpha_exponent,
        "beta_exponent": beta_exponent,
        "linear_interaction_ratio": linear_interaction_ratio,
        "cross_section_utilization": cross_section_utilization,
    }
