"""Cross-section compression resistance and member buckling capacity for a hot-rolled parallel flange channel (PFC)."""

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
    id="en1993-pfc-capacity-compression",
    title="EN 1993: Parallel flange channel compression capacity",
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
    section_depth: SectionDepth = 430.0,
    section_width: SectionWidth = 100.0,
    web_thickness: WebThickness = 11.0,
    flange_thickness: FlangeThickness = 19.0,
    root_radius: RootRadius = 15.0,
    steel_grade: SteelGrade = 275,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 14000.0,
    buckling_length_z: BucklingLengthZ = 14000.0,
    buckling_length_t: BucklingLengthT = 14000.0,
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
            "and z-z (minor). Point C marks the centroid and S marks the shear centre."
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
            "- Buckling curve c (α_c = 0.49) applies to all grades, both axes, and torsional modes (Table 6.2).\n"
            "- Symmetry axis y-y couples with torsion into N_b,TF,Rd; pure torsional N_b,T,Rd is reference only.\n"
            "- Excludes Class 4 centroid-shift moment ΔM_Ed,z = N_Ed · e_N,z (Cl. 6.2.9.3 and 6.3.3), shear, and connections."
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

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance and buckling curve",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design concentric cross-section resistance for uniform compression (Cl. 6.2.4)",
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
        id="governing-resistance",
        title="Governing member buckling resistance",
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

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "effective_centroid_y": effective_section["effective_centroid_y"],
        "centroid_shift_y": effective_section["centroid_shift_y"],
        "shear_centre_offset_y": effective_section["shear_centre_offset_y"],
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
        "polar_radius_of_gyration_squared": buckling_tf[
            "polar_radius_of_gyration_squared"
        ],
        "elastic_critical_force_t": buckling_tf["elastic_critical_torsional_force"],
        "slenderness_t": buckling_tf["torsional_slenderness"],
        "reduction_factor_t": buckling_tf["torsional_reduction_factor"],
        "buckling_resistance_t": buckling_tf["torsional_buckling_resistance"],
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
    }
