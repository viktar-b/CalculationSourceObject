"""One-leg-connected compression buckling resistance for a hot-rolled unequal leg angle (EN 1993-1-1 Annex BB.1.2)."""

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
from _cso_bindings.shared.en1993.buckling.perry_robertson import (
    calculate as perry_robertson,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.unequal_angle.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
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
    id="en1993-unequal-leg-angle-compression-one-leg",
    title="EN 1993: Unequal leg angle one-leg-connected compression (Annex BB.1.2)",
    metadata={
        "standard": "BS EN 1993-1-1 Annex BB.1.2 / Cl. 6.3.1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "compression_resistance",
            "effective_slenderness_v",
            "effective_slenderness_y",
            "effective_slenderness_z",
            "buckling_resistance_v",
            "buckling_resistance_y",
            "buckling_resistance_z",
            "governing_buckling_resistance",
        ],
    },
)
@section(
    id="one-leg-compression",
    title="One-leg-connected compression buckling resistance",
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
    buckling_length_v: BucklingLengthV = 2000.0,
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
            "r_root = r_1, r_toe = r_2, geometric axes y-y and z-z, and minor "
            "principal axis v-v."
        ),
        alt=(
            "Schematic unequal leg angle cross-section with vertical long leg h_t, "
            "horizontal short leg b_t, thickness t_t, root radius r_root, toe "
            "radius r_toe, centroid C, geometric axes y and z, and principal axes u and v."
        ),
    )

    text(
        id="scope",
        content=(
            "- Applies to web members in triangulated structures connected through one leg by welds or at least two bolts with appropriate chord end fixity (Annex BB.1.2(1B)).\n"
            "- Single-bolt end connections are outside Annex BB.1.2(1B) and require explicit eccentricity checks per Cl. 6.2.9/6.3.3 with L_{cr} = L (Annex BB.1.2(2B)).\n"
            "- Uses buckling curve b (α_{b} = 0.34) with effective slendernesses λ̄_{eff,v} = 0.35 + 0.7 λ̄_{v}, λ̄_{eff,y} = 0.50 + 0.7 λ̄_{y}, and λ̄_{eff,z} = 0.50 + 0.7 λ̄_{z}."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        density=constants["density"],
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

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_b",
                glyph="α_{b}",
                description="Imperfection factor for L-sections (buckling curve b, Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = 0.34

    base_v = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_v"],
        buckling_length=buckling_length_v,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    base_y = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    base_z = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="effective-slenderness",
        title="Effective slendernesses (Annex BB.1.2(1B))",
    ):
        effective_slenderness_v: Annotated[
            float,
            symbol(
                id="lambda_eff_v",
                glyph="bar(lambda)_{eff,v}",
                description="Effective non-dimensional slenderness about minor principal axis v-v",
                unit="",
                comment="EN 1993-1-1 Annex BB.1.2(1B)",
            ),
        ] = 0.35 + 0.7 * base_v["slenderness"]

        effective_slenderness_y: Annotated[
            float,
            symbol(
                id="lambda_eff_y",
                glyph="bar(lambda)_{eff,y}",
                description="Effective non-dimensional slenderness about geometric axis y-y",
                unit="",
                comment="EN 1993-1-1 Annex BB.1.2(1B)",
            ),
        ] = 0.50 + 0.7 * base_y["slenderness"]

        effective_slenderness_z: Annotated[
            float,
            symbol(
                id="lambda_eff_z",
                glyph="bar(lambda)_{eff,z}",
                description="Effective non-dimensional slenderness about geometric axis z-z",
                unit="",
                comment="EN 1993-1-1 Annex BB.1.2(1B)",
            ),
        ] = 0.50 + 0.7 * base_z["slenderness"]

    curve_v = perry_robertson(
        slenderness=effective_slenderness_v,
        imperfection_factor=imperfection_factor,
    )
    curve_y = perry_robertson(
        slenderness=effective_slenderness_y,
        imperfection_factor=imperfection_factor,
    )
    curve_z = perry_robertson(
        slenderness=effective_slenderness_z,
        imperfection_factor=imperfection_factor,
    )

    with document_section(
        id="governing-resistance",
        title="One-leg-connected design buckling resistances",
    ):
        buckling_resistance_v: Annotated[
            float,
            symbol(
                id="N_b_eff_v_Rd",
                glyph="N_{b,eff,v,Rd}",
                description="One-leg-connected design buckling resistance about minor axis v-v",
                unit="kN",
            ),
        ] = (
            curve_v["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1000.0)
        )

        buckling_resistance_y: Annotated[
            float,
            symbol(
                id="N_b_eff_y_Rd",
                glyph="N_{b,eff,y,Rd}",
                description="One-leg-connected design buckling resistance about geometric axis y-y",
                unit="kN",
            ),
        ] = (
            curve_y["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1000.0)
        )

        buckling_resistance_z: Annotated[
            float,
            symbol(
                id="N_b_eff_z_Rd",
                glyph="N_{b,eff,z,Rd}",
                description="One-leg-connected design buckling resistance about geometric axis z-z",
                unit="kN",
            ),
        ] = (
            curve_z["reduction_factor"]
            * effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m1"] * 1000.0)
        )

        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_1leg_Rd",
                glyph="N_{b,1leg,Rd}",
                description="Governing one-leg-connected design buckling resistance (min of v-v, y-y, z-z)",
                unit="kN",
            ),
        ] = min(buckling_resistance_v, buckling_resistance_y, buckling_resistance_z)

    return {
        "area": effective_section["area"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "compression_resistance": compression_resistance,
        "slenderness_v": base_v["slenderness"],
        "slenderness_y": base_y["slenderness"],
        "slenderness_z": base_z["slenderness"],
        "effective_slenderness_v": effective_slenderness_v,
        "effective_slenderness_y": effective_slenderness_y,
        "effective_slenderness_z": effective_slenderness_z,
        "reduction_factor_v": curve_v["reduction_factor"],
        "reduction_factor_y": curve_y["reduction_factor"],
        "reduction_factor_z": curve_z["reduction_factor"],
        "buckling_resistance_v": buckling_resistance_v,
        "buckling_resistance_y": buckling_resistance_y,
        "buckling_resistance_z": buckling_resistance_z,
        "governing_buckling_resistance": governing_buckling_resistance,
    }
