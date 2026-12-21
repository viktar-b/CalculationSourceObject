"""Web-connected eccentric compression buckling resistance for a hot-rolled parallel flange channel (PFC)."""

import math
from typing import Annotated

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
from _cso_bindings.shared.en1993.buckling.torsional_flexural import (
    calculate as torsional_flexural_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.pfc.effective_compression import (
    calculate as effective_compression,
)
from _cso_bindings.steel.en1993.pfc.properties import (
    calculate as section_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    BucklingLengthT,
    BucklingLengthY,
    BucklingLengthZ,
    FlangeThickness,
    RootRadius,
    SectionDepth,
    SectionWidth,
    WebThickness,
)


@calculation(
    id="en1993-pfc-compression-web-connected",
    title="EN 1993: Parallel flange channel web-connected compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4, 6.2.5, 6.3.1 & 6.3.3 Annex B / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "web_eccentricity",
            "minor_bending_resistance",
            "concentric_buckling_resistance",
            "web_connected_cross_section_resistance",
            "web_connected_buckling_resistance_ytf",
            "web_connected_buckling_resistance_z",
            "governing_web_connected_resistance",
        ],
    },
)
@section(
    id="web-connected-compression",
    title="Web-connected eccentric compression buckling capacity",
    root=True,
)
def calculate(
    section_depth: SectionDepth = 300.0,
    section_width: SectionWidth = 90.0,
    web_thickness: WebThickness = 9.0,
    flange_thickness: FlangeThickness = 15.5,
    root_radius: RootRadius = 12.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthT = 4000.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness + 2.0 * root_radius, (
        "Section depth must exceed twice the sum of flange thickness and root radius"
    )
    assert section_width > web_thickness + root_radius, (
        "Section width must exceed the sum of web thickness and root radius"
    )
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
            "Parallel flange channel (PFC) with EN 1993-1-1 axes y-y (major) "
            "and z-z (minor). Load applied along the web mid-plane (t_w / 2 from web back) "
            "induces minor-axis eccentricity e_{web} = |C_{y,eff} - t_w / 2|."
        ),
        alt=(
            "Schematic parallel flange channel cross-section with depth h_t, width "
            "b_t, web thickness t_w, flange thickness t_f, root radius r_t, depth "
            "between fillets d_t, centroid C at C_y from the outer web face, shear "
            "centre S outside the web on axis y-y, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Axial compression at web mid-plane (e_{web} = |C_{y,eff} - t_w/2|, uniform M_{z,Ed} = N_{Ed} e_{web}, C_{mz} = 1.0).\n"
            "- Closed-form Cl. 6.3.3 Eqs. (6.61)–(6.62) with Annex B Table B.1 factors (curve c, α_{c} = 0.49) and Cl. 6.3.3(4) M_{b,z,Rd} using γ_{M1}.\n"
            "- Uses W_{pl,z} (Class 1–2), W_{el,z} (Class 3), and exact compression-effective W_{eff,z} (Class 4); excludes external gusset offset and major-axis bending."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=constants["density"],
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    gross_profile = section_properties(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        root_radius=root_radius,
        density=constants["density"],
    )

    with document_section(
        id="concentric-and-minor-bending",
        title="Concentric resistance, eccentricity and minor-axis bending capacity",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design concentric cross-section compression resistance (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Imperfection factor for buckling curve c (channels, Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = 0.49

        web_eccentricity: Annotated[
            float,
            symbol(
                id="e_web",
                glyph="e_{web}",
                description="Load eccentricity from effective centroid to web mid-thickness |C_y,eff - t_w/2|",
                unit="mm",
            ),
        ] = abs(effective_section["effective_centroid_y"] - web_thickness / 2.0)

        web_ineffective_area: Annotated[
            float,
            symbol(
                id="A_w_loss",
                glyph="A_{w,loss}",
                description="Ineffective web area removed in pure compression (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = (
            gross_profile["depth_between_fillets"]
            * web_thickness
            * (1.0 - effective_section["web_reduction_factor"])
            if effective_section["section_class"] == 4
            else 0.0
        )

        flange_ineffective_width: Annotated[
            float,
            symbol(
                id="b_f_loss",
                glyph="b_{f,loss}",
                description="Ineffective strip width removed at each flange tip (0 for Class 1–3)",
                unit="mm",
            ),
        ] = (
            (section_width - web_thickness - root_radius)
            * (1.0 - effective_section["flange_reduction_factor"])
            if effective_section["section_class"] == 4
            else 0.0
        )

        flange_ineffective_area: Annotated[
            float,
            symbol(
                id="A_f_loss",
                glyph="A_{f,loss}",
                description="Combined ineffective area removed from both flange tips (0 for Class 1–3)",
                unit="mm^2",
            ),
        ] = 2.0 * flange_ineffective_width * flange_thickness

        web_loss_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_w_loss",
                glyph="I_{z,w,loss}",
                description="Removed web strip minor-axis second moment about gross centroid C_y",
                unit="mm^4",
            ),
        ] = (
            web_ineffective_area * web_thickness**2 / 12.0
            + web_ineffective_area
            * (gross_profile["centroid_y"] - web_thickness / 2.0) ** 2
        )

        flange_loss_second_moment_z: Annotated[
            float,
            symbol(
                id="I_z_f_loss",
                glyph="I_{z,f,loss}",
                description="Removed flange tip strips minor-axis second moment about gross centroid C_y",
                unit="mm^4",
            ),
        ] = (
            flange_ineffective_area * flange_ineffective_width**2 / 12.0
            + flange_ineffective_area
            * (
                section_width
                - flange_ineffective_width / 2.0
                - gross_profile["centroid_y"]
            )
            ** 2
        )

        effective_second_moment_z: Annotated[
            float,
            symbol(
                id="I_eff_z",
                glyph="I_{eff,z}",
                description="Exact compression-effective minor-axis second moment about shifted centroid C_y,eff",
                unit="mm^4",
            ),
        ] = (
            gross_profile["second_moment_z"]
            - web_loss_second_moment_z
            - flange_loss_second_moment_z
            - effective_section["effective_area"]
            * effective_section["centroid_shift_y"] ** 2
        )

        effective_modulus_z: Annotated[
            float,
            symbol(
                id="W_eff_z",
                glyph="W_{eff,z}",
                description="Minimum effective elastic minor-axis modulus I_eff,z / max(C_y,eff, b_t - C_y,eff)",
                unit="mm^3",
            ),
        ] = effective_second_moment_z / max(
            effective_section["effective_centroid_y"],
            section_width - effective_section["effective_centroid_y"],
        )

        minor_bending_modulus: Annotated[
            float,
            symbol(
                id="W_z_gov",
                glyph="W_{z,gov}",
                description="Governing minor-axis section modulus (W_pl,z Class 1–2; W_el,z Class 3; W_eff,z Class 4)",
                unit="mm^3",
                conditional="table",
            ),
        ] = (
            gross_profile["plastic_modulus_z"]
            if effective_section["section_class"] <= 2
            else gross_profile["elastic_modulus_z"]
            if effective_section["section_class"] == 3
            else effective_modulus_z
        )

        minor_bending_resistance: Annotated[
            float,
            symbol(
                id="M_c_z_Rd",
                glyph="M_{c,z,Rd}",
                description="Design cross-section minor-axis bending resistance (Cl. 6.2.5, uses γ_M0)",
                unit="kNm",
            ),
        ] = (
            minor_bending_modulus
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1.0e6)
        )

        minor_buckling_bending_resistance: Annotated[
            float,
            symbol(
                id="M_b_z_Rd",
                glyph="M_{b,z,Rd}",
                description="Design minor-axis moment resistance for Cl. 6.3.3(4) member buckling (uses γ_M1)",
                unit="kNm",
            ),
        ] = (
            minor_bending_modulus
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1.0e6)
        )

    buckling_y = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_tf = torsional_flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        radius_of_gyration_1=effective_section["radius_of_gyration_y"],
        radius_of_gyration_2=effective_section["radius_of_gyration_z"],
        shear_centre_offset=effective_section["shear_centre_offset_y"],
        torsional_constant=effective_section["torsional_constant"],
        warping_constant=effective_section["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_y["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="eccentric-interaction-solution",
        title="Closed-form eccentric buckling resistance (Cl. 6.3.3 Annex B)",
    ):
        concentric_buckling_resistance_ytf: Annotated[
            float,
            symbol(
                id="N_b_yTF_Rd",
                glyph="N_{b,yTF,Rd}",
                description="Governing concentric in-plane y-y or coupled TF buckling resistance",
                unit="kN",
            ),
        ] = min(
            buckling_y["buckling_resistance"],
            buckling_tf["torsional_flexural_buckling_resistance"],
        )

        concentric_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_conc_Rd",
                glyph="N_{b,conc,Rd}",
                description="Governing concentric member buckling resistance (min of y-y, z-z, and TF)",
                unit="kN",
            ),
        ] = min(concentric_buckling_resistance_ytf, buckling_z["buckling_resistance"])

        annex_b_slope_czz: Annotated[
            float,
            symbol(
                id="c_zz",
                glyph="c_{zz}",
                description="Annex B Table B.1 slope coefficient for k_zz (C_mz = 1.0)",
                unit="",
                comment="Class 1–2: min(max(2 λ̄_z - 0.6, 0), 1.4); Class 3–4: min(0.6 λ̄_z, 0.6)",
                conditional="table",
            ),
        ] = (
            min(max(2.0 * buckling_z["slenderness"] - 0.6, 0.0), 1.4)
            if effective_section["section_class"] <= 2
            else min(0.6 * buckling_z["slenderness"], 0.6)
        )

        kyz_to_kzz_ratio: Annotated[
            float,
            symbol(
                id="eta_yz",
                glyph="η_{yz}",
                description="Annex B ratio k_yz / k_zz (0.6 for Class 1–2; 1.0 for Class 3–4)",
                unit="",
                conditional="table",
            ),
        ] = 0.6 if effective_section["section_class"] <= 2 else 1.0

        eccentricity_ratio_z: Annotated[
            float,
            symbol(
                id="mu_z",
                glyph="μ_{z}",
                description="Dimensionless eccentricity ratio N_b,z,Rd · e_web / (M_b,z,Rd · 1000)",
                unit="",
            ),
        ] = (
            buckling_z["buckling_resistance"]
            * web_eccentricity
            / (minor_buckling_bending_resistance * 1000.0)
        )

        eccentric_factor_z: Annotated[
            float,
            symbol(
                id="n_web_z",
                glyph="n_{web,z}",
                description="Closed-form Eq. (6.62) capacity ratio N_b,web,z,Rd / N_b,z,Rd",
                unit="",
            ),
        ] = 2.0 / (
            (1.0 + eccentricity_ratio_z)
            + math.sqrt(
                (1.0 + eccentricity_ratio_z) ** 2
                + 4.0 * annex_b_slope_czz * eccentricity_ratio_z
            )
        )

        web_connected_buckling_resistance_z: Annotated[
            float,
            symbol(
                id="N_b_web_z_Rd",
                glyph="N_{b,web,z,Rd}",
                description="Web-connected design buckling resistance from Eq. (6.62) (z-z mode)",
                unit="kN",
            ),
        ] = eccentric_factor_z * buckling_z["buckling_resistance"]

        ytf_to_z_ratio: Annotated[
            float,
            symbol(
                id="r_yTF_z",
                glyph="r_{yTF,z}",
                description="Concentric buckling resistance ratio N_b,yTF,Rd / N_b,z,Rd",
                unit="",
            ),
        ] = concentric_buckling_resistance_ytf / buckling_z["buckling_resistance"]

        eccentric_factor_ytf: Annotated[
            float,
            symbol(
                id="n_web_yTF",
                glyph="n_{web,yTF}",
                description="Closed-form Eq. (6.61) capacity ratio N_b,web,yTF,Rd / N_b,yTF,Rd",
                unit="",
            ),
        ] = 2.0 / (
            (1.0 + kyz_to_kzz_ratio * ytf_to_z_ratio * eccentricity_ratio_z)
            + math.sqrt(
                (1.0 + kyz_to_kzz_ratio * ytf_to_z_ratio * eccentricity_ratio_z) ** 2
                + 4.0
                * kyz_to_kzz_ratio
                * annex_b_slope_czz
                * ytf_to_z_ratio**2
                * eccentricity_ratio_z
            )
        )

        web_connected_buckling_resistance_ytf: Annotated[
            float,
            symbol(
                id="N_b_web_yTF_Rd",
                glyph="N_{b,web,yTF,Rd}",
                description="Web-connected design buckling resistance from Eq. (6.61) (y-y/TF mode)",
                unit="kN",
            ),
        ] = eccentric_factor_ytf * concentric_buckling_resistance_ytf

        web_connected_cross_section_resistance: Annotated[
            float,
            symbol(
                id="N_c_web_Rd",
                glyph="N_{c,web,Rd}",
                description="Cross-section eccentric compression resistance (linear N/N_c,Rd + M_z/M_c,z,Rd = 1)",
                unit="kN",
            ),
        ] = compression_resistance / (
            1.0
            + compression_resistance
            * web_eccentricity
            / (minor_bending_resistance * 1000.0)
        )

        governing_web_connected_resistance: Annotated[
            float,
            symbol(
                id="N_b_web_Rd",
                glyph="N_{b,web,Rd}",
                description="Governing web-connected eccentric design compression resistance",
                unit="kN",
            ),
        ] = min(
            web_connected_cross_section_resistance,
            web_connected_buckling_resistance_ytf,
            web_connected_buckling_resistance_z,
        )

    return {
        "area": effective_section["area"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "effective_centroid_y": effective_section["effective_centroid_y"],
        "web_eccentricity": web_eccentricity,
        "elastic_modulus_z": gross_profile["elastic_modulus_z"],
        "effective_second_moment_z": effective_second_moment_z,
        "effective_modulus_z": effective_modulus_z,
        "minor_bending_modulus": minor_bending_modulus,
        "minor_bending_resistance": minor_bending_resistance,
        "minor_buckling_bending_resistance": minor_buckling_bending_resistance,
        "compression_resistance": compression_resistance,
        "concentric_buckling_resistance": concentric_buckling_resistance,
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "buckling_resistance_tf": buckling_tf[
            "torsional_flexural_buckling_resistance"
        ],
        "web_connected_cross_section_resistance": web_connected_cross_section_resistance,
        "web_connected_buckling_resistance_ytf": web_connected_buckling_resistance_ytf,
        "web_connected_buckling_resistance_z": web_connected_buckling_resistance_z,
        "governing_web_connected_resistance": governing_web_connected_resistance,
    }
