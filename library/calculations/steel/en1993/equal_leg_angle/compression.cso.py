"""Cross-section compression resistance and member buckling capacity for a hot-rolled equal leg angle."""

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
from _cso_bindings.steel.en1993.equal_leg_angle.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    BucklingLengthT,
    BucklingLengthU,
    BucklingLengthV,
    BucklingLengthY,
    LegThickness,
    RootRadius,
    SideLength,
    ToeRadius,
)


@calculation(
    id="en1993-equal-leg-angle-capacity-compression",
    title="EN 1993: Equal leg angle compression capacity",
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
    side_length: SideLength = 200.0,
    thickness: LegThickness = 24.0,
    root_radius: RootRadius = 18.0,
    toe_radius: ToeRadius = 9.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 1000.0,
    buckling_length_u: BucklingLengthU = 1000.0,
    buckling_length_v: BucklingLengthV = 1000.0,
    buckling_length_t: BucklingLengthT = 1000.0,
) -> CalculationResults:
    assert thickness < side_length, "Leg thickness must be less than side length"
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness"
    assert (
        root_radius + toe_radius <= side_length - thickness
    ), "Root and toe radii must fit along the inner leg face"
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
            "Equal leg angle with leg h_t, thickness t_t, r_root = r_1, r_toe = r_2, "
            "and centroid C at c_t from each outer face. "
            "Axes y-y and z-z run parallel to the legs, with major principal axis u-u "
            "and minor principal axis v-v."
        ),
        alt=(
            "Schematic equal leg angle cross-section with sharp outer heel at "
            "bottom-left, equal legs of length h_t and thickness t_t, inner "
            "root fillet r_root, rounded inner toes r_toe, centroid distance "
            "c_t from both outer faces, horizontal axis y, vertical axis z, "
            "major principal axis u along the 45-degree symmetry line, and "
            "minor principal axis v perpendicular to u."
        ),
    )
    text(
        id="scope",
        content=(
            "- Buckling curve b (α_b = 0.34) applies to L-sections across all grades, axes, and torsional-flexural modes (Table 6.2).\n"
            "- Symmetry axis u-u couples with torsion (I_w = 0, so L_cr,T does not change N_cr,T); v-v stays uncoupled.\n"
            "- Restrained geometric-axis resistance N_b,y,Rd is reported for reference outside N_b,Rd.\n"
            "- Excludes Annex BB.1.2 web-member rules and Class 4 centroid-shift moments about v-v."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        side_length=side_length,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        density=constants["density"],
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance and buckling parameters",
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

        shear_centre_offset_u: Annotated[
            float,
            symbol(
                id="u_0",
                glyph="u_{0}",
                description="Distance between centroid and shear centre along symmetry axis u-u",
                unit="mm",
                comment="Shear centre at leg-centreline intersection (t_t/2, t_t/2)",
            ),
        ] = (effective_section["centroid_distance"] - thickness / 2.0) * math.sqrt(2.0)

        warping_constant: Annotated[
            float,
            symbol(
                id="I_w",
                glyph="I_{w}",
                description="Warping constant (neglected as zero for angle section)",
                unit="mm^6",
            ),
        ] = 0.0

    buckling_v = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_v"],
        buckling_length=buckling_length_v,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_u = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_u"],
        buckling_length=buckling_length_u,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_tf = torsional_flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        radius_of_gyration_1=effective_section["radius_of_gyration_u"],
        radius_of_gyration_2=effective_section["radius_of_gyration_v"],
        shear_centre_offset=shear_centre_offset_u,
        torsional_constant=effective_section["torsional_constant"],
        warping_constant=warping_constant,
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_u["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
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

    with document_section(
        id="governing-resistance",
        title="Governing unrestrained member buckling resistance",
    ):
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
            buckling_tf["torsional_flexural_buckling_resistance"],
        )

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "centroid_distance": effective_section["centroid_distance"],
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
        "shear_centre_offset_u": shear_centre_offset_u,
        "polar_radius_of_gyration_squared": buckling_tf[
            "polar_radius_of_gyration_squared"
        ],
        "elastic_critical_force_t": buckling_tf["elastic_critical_torsional_force"],
        "monosymmetry_coupling_factor": buckling_tf["monosymmetry_coupling_factor"],
        "elastic_critical_force_tf": buckling_tf[
            "elastic_critical_torsional_flexural_force"
        ],
        "slenderness_tf": buckling_tf["torsional_flexural_slenderness"],
        "reduction_factor_tf": buckling_tf["torsional_flexural_reduction_factor"],
        "buckling_resistance_tf": buckling_tf[
            "torsional_flexural_buckling_resistance"
        ],
        "elastic_critical_force_y": buckling_y["elastic_critical_force"],
        "slenderness_y": buckling_y["slenderness"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "governing_buckling_resistance": governing_buckling_resistance,
    }
