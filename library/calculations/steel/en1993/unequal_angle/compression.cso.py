"""Cross-section compression resistance and member buckling capacity for a hot-rolled unequal leg angle."""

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
from _cso_bindings.shared.en1993.buckling.flexural_member import (
    calculate as flexural_buckling,
)
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.unequal_angle.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.constants import (
    STEEL_POISSON_RATIO,
    STEEL_YOUNG_MODULUS,
)
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    BucklingLengthT,
    BucklingLengthU,
    BucklingLengthV,
    BucklingLengthY,
    BucklingLengthZ,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-unequal-leg-angle-capacity-compression",
    title="EN 1993: Unequal leg angle compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_u",
            "buckling_resistance_v",
            "buckling_resistance_tf",
            "governing_buckling_resistance",
        ],
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    long_leg: LongLegLength = 150.0,
    short_leg: ShortLegLength = 90.0,
    thickness: LegThickness = 12.0,
    root_radius: RootRadius = 12.0,
    toe_radius: ToeRadius = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_u: BucklingLengthU = 2000.0,
    buckling_length_v: BucklingLengthV = 2000.0,
    buckling_length_t: BucklingLengthT = 2000.0,
    buckling_length_y: BucklingLengthY = 2000.0,
    buckling_length_z: BucklingLengthZ = 2000.0,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)"
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2"
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Unequal leg angle with long leg h_t, short leg b_t, thickness t_t, "
            "r_root = r_1, r_toe = r_2, centroid C at (c_y, c_z), geometric axes y-y "
            "and z-z, and rotated principal axes u-u and v-v at α_{pr}."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with sharp outer heel at "
            "bottom-left, vertical long leg h_t, horizontal short leg b_t, leg "
            "thickness t_t, inner root fillet r_root, rounded inner toes r_toe, "
            "centroid C at distances c_y and c_z, geometric axes y and z, and "
            "rotated principal axes u and v at angle alpha_pr."
        ),
    )
    text(
        id="scope",
        content=(
            "- Buckling curve b (α_{b} = 0.34) governs L-sections across all grades, principal axes, and torsional-flexural modes (Table 6.2).\n"
            "- Solves the exact asymmetric Vlasov cubic for N_{cr,TF} coupling u-u, v-v, and torsion (I_w = 0; assumes pinned fork-supported ends).\n"
            "- Restrained geometric-axis resistances N_{b,y,Rd} and N_{b,z,Rd} are reported for reference outside N_{b,Rd}.\n"
            "- Excludes Annex BB.1.2 one-leg web-member rules (see compression_one_leg) and Class 4 centroid-shift moments."
        ),
    )

    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance and buckling curve",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design concentric resistance of cross-section for uniform compression (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        imperfection_factor: Final[Annotated[
            float,
            symbol(
                id="alpha_b",
                glyph="α_{b}",
                description="Imperfection factor for L-sections (buckling curve b, Tables 6.1 and 6.2)",
                unit="",
            ),
        ]] = 0.34

    buckling_v = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_v"],
        buckling_length=buckling_length_v,
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_u = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_u"],
        buckling_length=buckling_length_u,
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="asymmetric-torsional-flexural",
        title="Torsional and asymmetric torsional-flexural buckling (Cl. 6.3.1.4)",
    ):
        polar_radius_of_gyration_squared: Annotated[
            float,
            symbol(
                id="i_0_sq",
                glyph="i_{0}^{2}",
                description="Squared polar radius of gyration about shear centre",
                unit="mm^2",
            ),
        ] = (
            effective_section["radius_of_gyration_u"] ** 2
            + effective_section["radius_of_gyration_v"] ** 2
            + effective_section["shear_centre_u"] ** 2
            + effective_section["shear_centre_v"] ** 2
        )

        shear_modulus: Annotated[
            float,
            symbol(
                id="G_st",
                glyph="G_{st}",
                description="Elastic shear modulus",
                unit="N/mm^2",
                comment="BS EN 1993-1-1 Cl. 3.2.6(1)",
            ),
        ] = STEEL_YOUNG_MODULUS / (2.0 * (1.0 + STEEL_POISSON_RATIO))

        elastic_critical_force_t: Annotated[
            float,
            symbol(
                id="N_cr_T",
                glyph="N_{cr,T}",
                description="Elastic critical pure torsional buckling force about shear centre",
                unit="N",
            ),
        ] = (
            math.pi**2
            * STEEL_YOUNG_MODULUS
            * effective_section["warping_constant"]
            / buckling_length_t**2
            + shear_modulus * effective_section["torsional_constant"]
        ) / polar_radius_of_gyration_squared

        torsional_slenderness: Annotated[
            float,
            symbol(
                id="lambda_T",
                glyph="bar(lambda)_{T}",
                description="Non-dimensional slenderness for pure torsional buckling",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_t
        )

        coupling_ratio_u: Annotated[
            float,
            symbol(
                id="beta_u",
                glyph="β_{u}",
                description="Shear-centre coupling ratio along major axis u-u (u_0^2 / i_0^2)",
                unit="",
            ),
        ] = effective_section["shear_centre_u"] ** 2 / polar_radius_of_gyration_squared

        coupling_ratio_v: Annotated[
            float,
            symbol(
                id="beta_v",
                glyph="β_{v}",
                description="Shear-centre coupling ratio along minor axis v-v (v_0^2 / i_0^2)",
                unit="",
            ),
        ] = effective_section["shear_centre_v"] ** 2 / polar_radius_of_gyration_squared

        cubic_lead_factor: Annotated[
            float,
            symbol(
                id="gamma_tf",
                glyph="γ_{TF}",
                description="Leading coefficient of asymmetric Vlasov cubic (1 - beta_u - beta_v)",
                unit="",
            ),
        ] = 1.0 - coupling_ratio_u - coupling_ratio_v

        cubic_coeff_a2: Annotated[
            float,
            symbol(
                id="a_2_tf",
                glyph="a_{2,TF}",
                description="Normalized quadratic coefficient of Vlasov cubic",
                unit="N",
            ),
        ] = -(
            (1.0 - coupling_ratio_v) * buckling_u["elastic_critical_force"]
            + (1.0 - coupling_ratio_u) * buckling_v["elastic_critical_force"]
            + elastic_critical_force_t
        ) / cubic_lead_factor

        cubic_coeff_a1: Annotated[
            float,
            symbol(
                id="a_1_tf",
                glyph="a_{1,TF}",
                description="Normalized linear coefficient of Vlasov cubic",
                unit="N^2",
            ),
        ] = (
            buckling_u["elastic_critical_force"] * buckling_v["elastic_critical_force"]
            + buckling_u["elastic_critical_force"] * elastic_critical_force_t
            + buckling_v["elastic_critical_force"] * elastic_critical_force_t
        ) / cubic_lead_factor

        cubic_coeff_a0: Annotated[
            float,
            symbol(
                id="a_0_tf",
                glyph="a_{0,TF}",
                description="Normalized constant term of Vlasov cubic",
                unit="N^3",
            ),
        ] = -(
            buckling_u["elastic_critical_force"]
            * buckling_v["elastic_critical_force"]
            * elastic_critical_force_t
        ) / cubic_lead_factor

        depressed_p: Annotated[
            float,
            symbol(
                id="p_tf",
                glyph="p_{TF}",
                description="Depressed cubic linear parameter",
                unit="N^2",
            ),
        ] = cubic_coeff_a1 - cubic_coeff_a2**2 / 3.0

        depressed_q: Annotated[
            float,
            symbol(
                id="q_tf",
                glyph="q_{TF}",
                description="Depressed cubic constant parameter",
                unit="N^3",
            ),
        ] = (
            2.0 * cubic_coeff_a2**3 / 27.0
            - cubic_coeff_a1 * cubic_coeff_a2 / 3.0
            + cubic_coeff_a0
        )

        cubic_radius: Annotated[
            float,
            symbol(
                id="R_tf",
                glyph="R_{TF}",
                description="Trigonometric solution radius sqrt(-p_TF / 3)",
                unit="N",
            ),
        ] = math.sqrt(max(0.0, -depressed_p / 3.0))

        cubic_angle: Annotated[
            float,
            symbol(
                id="theta_tf",
                glyph="θ_{TF}",
                description="Trigonometric phase angle of Vlasov cubic",
                unit="rad",
            ),
        ] = (
            math.acos(max(-1.0, min(1.0, -depressed_q / (2.0 * cubic_radius**3))))
            if cubic_radius > 0.0
            else 0.0
        )

        elastic_critical_force_tf: Annotated[
            float,
            symbol(
                id="N_cr_TF",
                glyph="N_{cr,TF}",
                description="Smallest positive root of Vlasov asymmetric torsional-flexural cubic",
                unit="N",
            ),
        ] = (
            2.0 * cubic_radius * math.cos((cubic_angle + 2.0 * math.pi) / 3.0)
            - cubic_coeff_a2 / 3.0
        )

        slenderness_tf: Annotated[
            float,
            symbol(
                id="lambda_TF",
                glyph="bar(lambda)_{TF}",
                description="Non-dimensional slenderness for torsional-flexural buckling (Cl. 6.3.1.4)",
                unit="",
            ),
        ] = math.sqrt(
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / elastic_critical_force_tf
        )

    pure_torsional_curve = perry_robertson(
        slenderness=torsional_slenderness,
        imperfection_factor=imperfection_factor,
    )

    coupled_tf_curve = perry_robertson(
        slenderness=slenderness_tf,
        imperfection_factor=imperfection_factor,
    )

    buckling_y = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_z"],
        buckling_length=buckling_length_z,
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="governing-resistance",
        title="Design torsional-flexural and governing unrestrained buckling resistance",
    ):
        buckling_resistance_t: Annotated[
            float,
            symbol(
                id="N_b_T_Rd",
                glyph="N_{b,T,Rd}",
                description="Design pure torsional buckling resistance (reference)",
                unit="kN",
            ),
        ] = (
            pure_torsional_curve["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1000.0)
        )

        buckling_resistance_tf: Annotated[
            float,
            symbol(
                id="N_b_TF_Rd",
                glyph="N_{b,TF,Rd}",
                description="Design coupled torsional-flexural buckling resistance",
                unit="kN",
            ),
        ] = (
            coupled_tf_curve["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1000.0)
        )

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing unrestrained design concentric buckling resistance (min of u-u, v-v, and TF)",
                unit="kN",
            ),
        ] = min(
            buckling_u["buckling_resistance"],
            buckling_v["buckling_resistance"],
            buckling_resistance_tf,
        )

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_v": buckling_v["elastic_critical_force"],
        "slenderness_v": buckling_v["slenderness"],
        "reduction_factor_v": buckling_v["reduction_factor"],
        "buckling_resistance_v": buckling_v["buckling_resistance"],
        "elastic_critical_force_u": buckling_u["elastic_critical_force"],
        "slenderness_u": buckling_u["slenderness"],
        "reduction_factor_u": buckling_u["reduction_factor"],
        "buckling_resistance_u": buckling_u["buckling_resistance"],
        "polar_radius_of_gyration_squared": polar_radius_of_gyration_squared,
        "elastic_critical_force_t": elastic_critical_force_t,
        "slenderness_t": torsional_slenderness,
        "reduction_factor_t": pure_torsional_curve["reduction_factor"],
        "buckling_resistance_t": buckling_resistance_t,
        "elastic_critical_force_tf": elastic_critical_force_tf,
        "slenderness_tf": slenderness_tf,
        "reduction_factor_tf": coupled_tf_curve["reduction_factor"],
        "buckling_resistance_tf": buckling_resistance_tf,
        "elastic_critical_force_y": buckling_y["elastic_critical_force"],
        "slenderness_y": buckling_y["slenderness"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "elastic_critical_force_z": buckling_z["elastic_critical_force"],
        "slenderness_z": buckling_z["slenderness"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "governing_buckling_resistance": governing_buckling_resistance,
    }
