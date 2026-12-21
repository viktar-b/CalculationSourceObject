"""Cross-section compression resistance and member buckling capacity for back-to-back unequal leg angles."""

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
from _cso_bindings.steel.en1993.back_to_back_unequal_angles.effective_compression import (
    calculate as effective_compression_properties,
)
from _cso_bindings.steel.en1993.unequal_angle.properties import (
    calculate as single_angle_properties,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    AngleOrientation,
    AngleSpacing,
    BucklingLengthT,
    BucklingLengthY,
    BucklingLengthZ,
    LegThickness,
    LongLegLength,
    RootRadius,
    ShortLegLength,
    ToeRadius,
)


@calculation(
    id="en1993-back-to-back-unequal-angles-capacity-compression",
    title="EN 1993: Back-to-back unequal angles compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_y",
            "buckling_resistance_z",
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
    angle_spacing: AngleSpacing = 10.0,
    angle_orientation: AngleOrientation = 1,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 2500.0,
    buckling_length_z: BucklingLengthZ = 2500.0,
    buckling_length_t: BucklingLengthT = 2500.0,
) -> CalculationResults:
    assert long_leg >= short_leg, "Long leg must be at least the short leg (h_t >= b_t)."
    assert thickness < short_leg, "Leg thickness must be less than short leg length (t_t < b_t)."
    assert toe_radius <= thickness, "Toe radius must not exceed leg thickness (r_toe <= t_t)."
    assert (
        root_radius + toe_radius <= short_leg - thickness
    ), "Root and toe radii must fit along the inner short-leg face (r_root + r_toe <= b_t - t_t)."
    assert angle_spacing <= 3.0 * thickness, (
        "Packing thickness must not exceed 3 * t_t for this closely spaced check (use EN 1993-1-1 Cl. 6.4.2-6.4.3 otherwise)"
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
            "Back-to-back unequal leg angles with vertical legs h_v, horizontal "
            "outstand legs b_h, gap s_t, EN 1993-1-1 horizontal axis y-y, and "
            "vertical symmetry axis z-z."
        ),
        alt=(
            "Schematic pair of unequal leg angles arranged back-to-back in a T "
            "shape with vertical legs h_v separated by gap s_t and horizontal "
            "legs b_h along the top, showing overall breadth b_total, thickness "
            "t_t, root radius r_root, toe radius r_toe, centroid C, axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Buckling curve c (α_{c} = 0.49) governs y-y, z-z, and coupled z-z torsional-flexural modes.\n"
            "- Warping I_w = 0 leaves L_{cr,T} unused in N_{cr,T}; N_{cr,TF} assumes pinned modes with L_{cr,z} = L_{cr,T}.\n"
            "- Closely spaced built-up check neglects shear deformation only for interconnection spacing <= s_{conn,max} = 15 i_v (Table 6.9) and s_t <= 3 t_t.\n"
            "- Excludes Class 4 centroid-shift moment ΔM_{Ed,y} = N_{Ed} · e_{N,y} (Cl. 6.2.9.3(2) Eq. (6.44) and 6.3.3), interconnection shear, and bending."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        angle_spacing=angle_spacing,
        angle_orientation=angle_orientation,
        density=constants["density"],
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )
    single_angle = single_angle_properties(
        long_leg=long_leg,
        short_leg=short_leg,
        thickness=thickness,
        root_radius=root_radius,
        toe_radius=toe_radius,
        density=constants["density"],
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
                id="alpha_c",
                glyph="α_{c}",
                description="Imperfection factor (buckling curve c for compound back-to-back angles, Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = 0.49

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
        shear_centre_offset=effective_section["shear_centre_offset_z"],
        torsional_constant=effective_section["torsional_constant"],
        warping_constant=effective_section["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    with document_section(
        id="governing-resistance",
        title="Governing resistance and closely spaced detailing",
    ):
        governing_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph="N_{b,Rd}",
                description="Governing design concentric buckling resistance (min of y-y, z-z, and TF)",
                unit="kN",
            ),
        ] = min(
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_tf["torsional_flexural_buckling_resistance"],
        )

        max_interconnection_spacing: Annotated[
            float,
            symbol(
                id="s_conn_max",
                glyph="s_{conn,max}",
                description="Maximum spacing of bolted or welded interconnections (15 i_v, Cl. 6.4.4 Table 6.9)",
                unit="mm",
            ),
        ] = 15.0 * single_angle["radius_of_gyration_v"]

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "overall_breadth": effective_section["overall_breadth"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "centroid_shift_z": effective_section["centroid_shift_z"],
        "compression_resistance": compression_resistance,
        "imperfection_factor": imperfection_factor,
        "elastic_critical_force_y": buckling_y["elastic_critical_force"],
        "slenderness_y": buckling_y["slenderness"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "elastic_critical_force_z": buckling_z["elastic_critical_force"],
        "slenderness_z": buckling_z["slenderness"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "pair_torsional_constant": effective_section["torsional_constant"],
        "shear_centre_offset_z": effective_section["shear_centre_offset_z"],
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
        "governing_buckling_resistance": governing_buckling_resistance,
        "max_interconnection_spacing": max_interconnection_spacing,
    }
