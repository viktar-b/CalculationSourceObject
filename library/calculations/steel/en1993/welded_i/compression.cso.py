"""Cross-section compression resistance and member buckling capacity for a welded I-section."""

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
from _cso_bindings.steel.en1993.welded_i.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import En10025Part, SteelGrade

from .inputs import (
    BucklingLengthT,
    BucklingLengthY,
    BucklingLengthZ,
    FlangeThickness,
    SectionDepth,
    SectionWidth,
    WebThickness,
    WeldThroat,
)


@calculation(
    id="en1993-welded-i-compression",
    title="EN 1993: Welded I-section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 / BS EN 1993-1-5",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "governing_yield_strength",
            "compression_resistance",
            "buckling_resistance_y",
            "buckling_resistance_z",
            "buckling_resistance_t",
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
    section_depth: SectionDepth = 600.0,
    section_width: SectionWidth = 250.0,
    web_thickness: WebThickness = 10.0,
    flange_thickness: FlangeThickness = 20.0,
    weld_throat: WeldThroat = 6.0,
    steel_grade: SteelGrade = 355,
    en10025_part: En10025Part = 2,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 8000.0,
    buckling_length_z: BucklingLengthZ = 8000.0,
    buckling_length_t: BucklingLengthT = 8000.0,
) -> CalculationResults:
    assert section_depth > 2.0 * flange_thickness, (
        "Section depth must exceed twice the flange thickness"
    )
    assert (section_depth - 2.0 * flange_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Clear web depth h_t - 2 t_f must exceed 2 sqrt(2) a_w so flat web depth c_w is positive"
    )
    assert section_width > web_thickness, (
        "Section width must exceed web thickness"
    )
    assert (section_width - web_thickness) ** 2 > 8.0 * weld_throat**2, (
        "Flange projection (b_t - t_w) / 2 must exceed sqrt(2) a_w so flat flange outstand c_f is positive"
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
            "Doubly symmetric welded I-section with 45° fillet welds and EN 1993-1-1 "
            "axes y-y (major) and z-z (minor)."
        ),
        alt=(
            "Schematic welded I-section with depth h_t, width b_t, web thickness "
            "t_w, flange thickness t_f, fillet weld throat a_w, flat web depth c_w, "
            "flat flange outstand c_f, and principal axes y and z."
        ),
    )
    text(
        id="scope",
        content=(
            "- Concentric compression of doubly symmetric welded I-sections; excludes bending, shear, and combined actions.\n"
            "- Table 6.2 assigns welded buckling curves across S235–S460 by t_{f} only (y-y: b/c; z-z and torsion: c/d at 40 mm).\n"
            "- Double symmetry (e_{sc} = 0) decouples pure torsional buckling from flexural buckling."
        ),
    )

    constants = elastic_constants()
    na_factors = national_annex_factors(national_annex=national_annex)
    effective_section = effective_compression(
        section_depth=section_depth,
        section_width=section_width,
        web_thickness=web_thickness,
        flange_thickness=flange_thickness,
        weld_throat=weld_throat,
        density=constants["density"],
        steel_grade=steel_grade,
        en10025_part=en10025_part,
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section resistance and buckling curves",
    ):
        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph="N_{c,Rd}",
                description="Design cross-section resistance for uniform compression (Cl. 6.2.4)",
                unit="kN",
            ),
        ] = (
            effective_section["effective_area"]
            * effective_section["governing_yield_strength"]
            / (na_factors["gamma_m0"] * 1000.0)
        )

        imperfection_factor_y: Annotated[
            float,
            symbol(
                id="alpha_y",
                glyph="α_{y}",
                description="Imperfection factor for major-axis flexural buckling (Table 6.2 welded I: curve b for t_f <= 40 mm, c for t_f > 40 mm)",
                unit="",
                conditional="table",
            ),
        ] = 0.34 if flange_thickness <= 40.0 else 0.49

        imperfection_factor_z: Annotated[
            float,
            symbol(
                id="alpha_z",
                glyph="α_{z}",
                description="Imperfection factor for minor-axis flexural and torsional buckling (Cl. 6.3.1.4(3), Table 6.2 welded I: curve c for t_f <= 40 mm, d for t_f > 40 mm)",
                unit="",
                conditional="table",
            ),
        ] = 0.49 if flange_thickness <= 40.0 else 0.76

        shear_centre_offset: Annotated[
            float,
            symbol(
                id="e_sc",
                glyph="e_{sc}",
                description="Shear-centre offset from centroid (zero by double symmetry)",
                unit="mm",
            ),
        ] = 0.0

    buckling_y = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_y"],
        buckling_length=buckling_length_y,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_y,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_z = flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        second_moment_of_area=effective_section["second_moment_z"],
        buckling_length=buckling_length_z,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor_z,
        gamma_m1=na_factors["gamma_m1"],
    )

    buckling_t = torsional_flexural_buckling(
        effective_area=effective_section["effective_area"],
        yield_strength=effective_section["governing_yield_strength"],
        radius_of_gyration_1=effective_section["radius_of_gyration_y"],
        radius_of_gyration_2=effective_section["radius_of_gyration_z"],
        shear_centre_offset=shear_centre_offset,
        torsional_constant=effective_section["torsional_constant"],
        warping_constant=effective_section["warping_constant"],
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=buckling_z["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor_z,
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
                description="Governing design buckling resistance of compression member (Cl. 6.3.1.1)",
                unit="kN",
            ),
        ] = min(
            buckling_y["buckling_resistance"],
            buckling_z["buckling_resistance"],
            buckling_t["torsional_buckling_resistance"],
        )

    return {
        "area": effective_section["area"],
        "mass_per_metre": effective_section["mass_per_metre"],
        "governing_yield_strength": effective_section["governing_yield_strength"],
        "section_class": effective_section["section_class"],
        "effective_area": effective_section["effective_area"],
        "area_reduction_factor": effective_section["area_reduction_factor"],
        "compression_resistance": compression_resistance,
        "imperfection_factor_y": imperfection_factor_y,
        "elastic_critical_force_y": buckling_y["elastic_critical_force"],
        "slenderness_y": buckling_y["slenderness"],
        "reduction_factor_y": buckling_y["reduction_factor"],
        "buckling_resistance_y": buckling_y["buckling_resistance"],
        "imperfection_factor_z": imperfection_factor_z,
        "elastic_critical_force_z": buckling_z["elastic_critical_force"],
        "slenderness_z": buckling_z["slenderness"],
        "reduction_factor_z": buckling_z["reduction_factor"],
        "buckling_resistance_z": buckling_z["buckling_resistance"],
        "polar_radius_of_gyration_squared": buckling_t[
            "polar_radius_of_gyration_squared"
        ],
        "elastic_critical_force_t": buckling_t["elastic_critical_torsional_force"],
        "slenderness_t": buckling_t["torsional_slenderness"],
        "reduction_factor_t": buckling_t["torsional_reduction_factor"],
        "buckling_resistance_t": buckling_t["torsional_buckling_resistance"],
        "governing_buckling_resistance": governing_buckling_resistance,
    }
