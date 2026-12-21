"""Compression resistance and buckling capacity for circular hollow sections (CHS)."""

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
    calculate as torsional_buckling,
)
from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.chs.effective_compression import (
    calculate as effective_compression,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import (
    BoundaryConditionFactor,
    BucklingLength,
    BucklingLengthTorsion,
    FabricationQuality,
    OutsideDiameter,
    WallThickness,
)


@calculation(
    id="en1993-chs-capacity-compression",
    title="EN 1993: Circular hollow section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4 & 6.3.1 / BS EN 1993-1-6:2007 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "section_class",
            "effective_area",
            "yield_strength",
            "compression_resistance",
            "flexural_buckling_resistance",
            "torsional_buckling_resistance",
            "buckling_resistance",
            "governing_compression_resistance",
        ],
    },
)
@section(
    id="compression-capacity",
    title="Compression resistance and buckling capacity",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    buckling_length: BucklingLength = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
) -> CalculationResults:
    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Circular hollow section (CHS) with outside diameter d_out, "
            "wall thickness t_t, and EN 1993-1-1 centroidal axes y-y and z-z."
        ),
        alt="Schematic circular hollow section of outside diameter d_out and wall thickness t_t with orthogonal centroidal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Circular symmetry gives identical y-y and z-z flexural buckling; enter "
            "max(L_cr,y, L_cr,z) as L_cr (also used as shell length L_sh for Class 4).\n"
            "- Hot-finished uses curve a0 (S460) or a (S235–S420); cold-formed uses curve c "
            "with basic yield strength f_yb (excludes cold-forming f_ya enhancement).\n"
            "- N_c,Rd uses γ_M1,sh for Class 4 and γ_M0 for Class 1–3; N_Rd = min(N_c,Rd, N_b,Rd) "
            "governs. Excludes bending, shear, torsion, and combined actions."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_compression(
        outside_diameter=outside_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        shell_length=buckling_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        young_modulus=constants["young_modulus"],
        density=constants["density"],
    )

    with document_section(
        id="cross-section-resistance",
        title="Cross-section compression resistance and buckling curve",
    ):
        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="γ_{c}",
                description="Governing cross-section partial factor (γ_M0 for Class 1–3; γ_M1,sh for Class 4)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.2.4; BS EN 1993-1-6 Cl. 8.5.2 for Class 4",
                conditional="table",
            ),
        ] = annex["gamma_m1_shell"] if effective["section_class"] == 4 else annex["gamma_m0"]

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Design resistance of the cross-section for uniform compression",
                unit="kN",
                comment="BS EN 1993-1-1 Cl. 6.2.4 Eqs. (6.10)–(6.11); BS EN 1993-1-6 Cl. 8.5.2 for Class 4",
            ),
        ] = (
            effective["effective_area"]
            * effective["yield_strength"]
            / (cross_section_partial_factor * 1000.0)
        )

        imperfection_factor: Annotated[
            float,
            symbol(
                id="alpha_fb",
                glyph="α_{fb}",
                description="Buckling curve imperfection factor",
                unit="",
                comment="EN 1993-1-1 Tables 6.1–6.2: hot-finished a0 (S460) / a; cold-formed c",
                conditional="table",
            ),
        ] = (
            0.49
            if manufacturing_process == 2
            else 0.13
            if steel_grade == 460
            else 0.21
        )

    flexural = flexural_buckling(
        effective_area=effective["effective_area"],
        yield_strength=effective["yield_strength"],
        second_moment_of_area=effective["second_moment_y"],
        buckling_length=buckling_length,
        young_modulus=constants["young_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    torsional = torsional_buckling(
        effective_area=effective["effective_area"],
        yield_strength=effective["yield_strength"],
        radius_of_gyration_1=effective["radius_of_gyration_y"],
        radius_of_gyration_2=effective["radius_of_gyration_z"],
        shear_centre_offset=0.0,
        torsional_constant=effective["torsional_constant"],
        warping_constant=0.0,
        buckling_length_t=buckling_length_t,
        elastic_critical_flexural_force=flexural["elastic_critical_force"],
        young_modulus=constants["young_modulus"],
        shear_modulus=constants["shear_modulus"],
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    with document_section(
        id="governing-resistance",
        title="Governing compression resistance",
    ):
        buckling_resistance: Annotated[
            float,
            symbol(
                id="N_b_Rd",
                glyph='N_{"b,Rd"}',
                description="Governing design buckling resistance of the compression member",
                unit="kN",
                comment="Minimum of flexural and torsional buckling modes (Cl. 6.3.1.1 & 6.3.1.4)",
            ),
        ] = min(
            flexural["buckling_resistance"],
            torsional["torsional_buckling_resistance"],
        )

        governing_compression_resistance: Annotated[
            float,
            symbol(
                id="N_Rd",
                glyph='N_{"Rd"}',
                description="Governing design compression resistance",
                unit="kN",
                comment="Minimum of cross-section resistance N_c,Rd and member buckling resistance N_b,Rd",
            ),
        ] = min(compression_resistance, buckling_resistance)

    return {
        "section_class": effective["section_class"],
        "area": effective["area"],
        "effective_area": effective["effective_area"],
        "yield_strength": effective["yield_strength"],
        "ultimate_strength": effective["ultimate_strength"],
        "imperfection_factor": imperfection_factor,
        "cross_section_partial_factor": cross_section_partial_factor,
        "compression_resistance": compression_resistance,
        "flexural_slenderness": flexural["slenderness"],
        "flexural_reduction_factor": flexural["reduction_factor"],
        "flexural_buckling_resistance": flexural["buckling_resistance"],
        "torsional_slenderness": torsional["torsional_slenderness"],
        "torsional_reduction_factor": torsional["torsional_reduction_factor"],
        "torsional_buckling_resistance": torsional["torsional_buckling_resistance"],
        "buckling_resistance": buckling_resistance,
        "governing_compression_resistance": governing_compression_resistance,
    }
