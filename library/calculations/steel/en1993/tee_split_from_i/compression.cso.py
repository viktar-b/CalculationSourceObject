"""Cross-section compression resistance and member buckling capacity for a tee split from an I-section."""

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
from _cso_bindings.steel.en1993.tee_split_from_i.effective_compression import (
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
    SectionBreadth,
    SectionDepth,
    WebThickness,
)


@calculation(
    id="en1993-tee-split-from-i-capacity-compression",
    title="EN 1993: Tee split from I-section compression capacity",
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
    section_breadth: SectionBreadth = 253.0,
    section_depth: SectionDepth = 338.9,
    web_thickness: WebThickness = 11.7,
    flange_thickness: FlangeThickness = 16.2,
    root_radius: RootRadius = 15.2,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 14000.0,
    buckling_length_z: BucklingLengthZ = 14000.0,
    buckling_length_t: BucklingLengthT = 14000.0,
) -> CalculationResults:
    assert section_breadth > web_thickness + 2.0 * root_radius, (
        "Section breadth must exceed web thickness plus twice the root radius."
    )
    assert section_depth > flange_thickness + root_radius, (
        "Section depth must exceed flange thickness plus the root radius."
    )
    assert en10025_part != 2 or steel_grade != 420, (
        "S420 is not in EN 10025-2; select EN 10025-3 (N/NL) or EN 10025-4 (M/ML)."
    )
    assert en10025_part == 2 or steel_grade != 235, (
        "S235 is only covered under EN 10025-2."
    )

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Tee split from an I-section with centroid C at C_y from the outer "
            "flange face and shear centre S on the flange mid-plane. "
            "EN 1993-1-1 axes are y-y (parallel to flange) and z-z (symmetry)."
        ),
        alt=(
            "Schematic T-section cross-section with horizontal flange of breadth "
            "b_t and thickness t_f, vertical stem of thickness t_w, total depth "
            "h_t, two concave root fillets of radius r_t, centroid C at distance "
            "C_y below the top flange face, horizontal axis y-y, and vertical "
            "symmetry axis z-z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Buckling curve c (α_c = 0.49) applies to rolled T-sections across all grades and modes (Table 6.2).\n"
            "- Symmetry axis z-z couples with torsion into N_b,TF,Rd; y-y stays uncoupled and N_b,T,Rd is reference only.\n"
            "- Excludes Class 4 centroid-shift moment ΔM_Ed,y = N_Ed · e_N,y (Cl. 6.2.9.3(2) Eq. (6.44) and 6.3.3), shear, and connections."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    eff = effective_compression(
        section_breadth=section_breadth,
        section_depth=section_depth,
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
            eff["effective_area"]
            * eff["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_c",
                glyph="α_{c}",
                description="Imperfection factor for rolled T-section (buckling curve c, Tables 6.1 and 6.2)",
                unit="",
            ),
        ] = 0.49

    buckling_y = flexural_buckling(
        effective_area=eff["effective_area"],
        yield_strength=eff["governing_yield_strength"],
        second_moment_of_area=eff["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=eff["effective_area"],
        yield_strength=eff["governing_yield_strength"],
        second_moment_of_area=eff["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_tf = torsional_flexural_buckling(
        effective_area=eff["effective_area"],
        yield_strength=eff["governing_yield_strength"],
        radius_of_gyration_1=eff["radius_of_gyration_y"],
        radius_of_gyration_2=eff["radius_of_gyration_z"],
        shear_centre_offset=eff["shear_centre_offset_z"],
        torsional_constant=eff["torsional_constant"],
        warping_constant=eff["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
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
        "area": eff["area"],
        "mass_per_metre": eff["mass_per_metre"],
        "governing_yield_strength": eff["governing_yield_strength"],
        "section_class": eff["section_class"],
        "effective_area": eff["effective_area"],
        "area_reduction_factor": eff["area_reduction_factor"],
        "effective_centroid_from_flange": eff["effective_centroid_from_flange"],
        "centroid_shift_z": eff["centroid_shift_z"],
        "shear_centre_offset_z": eff["shear_centre_offset_z"],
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
