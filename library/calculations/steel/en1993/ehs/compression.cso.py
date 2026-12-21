"""Compression resistance and buckling capacity for elliptical hollow sections (EHS)."""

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
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.steel.en1993.ehs.effective_compression import (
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
    BucklingLengthTorsion,
    BucklingLengthY,
    BucklingLengthZ,
    FabricationQuality,
    MajorOuterDiameter,
    MinorOuterDiameter,
    WallThickness,
)


@calculation(
    id="en1993-ehs-capacity-compression",
    title="EN 1993: Elliptical hollow section compression capacity",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.4 & 6.3.1 / BS EN 1993-1-6:2007 / BS EN 10210 / BS EN 10219",
        "keyOutputs": [
            "section_class",
            "equivalent_diameter",
            "effective_area",
            "yield_strength",
            "compression_resistance",
            "buckling_resistance_y",
            "buckling_resistance_z",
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
    major_outer_diameter: MajorOuterDiameter = 300.0,
    minor_outer_diameter: MinorOuterDiameter = 150.0,
    wall_thickness: WallThickness = 8.0,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    buckling_length_y: BucklingLengthY = 4000.0,
    buckling_length_z: BucklingLengthZ = 4000.0,
    buckling_length_t: BucklingLengthTorsion = 4000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
) -> CalculationResults:
    assert (
        major_outer_diameter >= minor_outer_diameter
    ), "Major outer diameter must be at least the minor outer diameter (h_t >= b_t)"
    assert (
        minor_outer_diameter > 2.0 * wall_thickness
    ), "Minor outer diameter must exceed twice the wall thickness (b_t > 2 t_t)"

    figure(
        id="diagram",
        path="diagram.svg",
        media_type="image/svg+xml",
        caption=(
            "Elliptical hollow section (EHS) with outer diameters h_t and b_t, "
            "wall thickness t_t, and EN 1993-1-1 axes y-y (major) and z-z (minor)."
        ),
        alt="Elliptical hollow section with outer major diameter h_t, outer minor diameter b_t, wall thickness t_t, mean perimeter p_m, centroid C, and EN 1993-1-1 principal axes y and z.",
    )
    text(
        id="scope",
        content=(
            "- Hot-finished hollow sections use curve a0 (S460) or a (S235–S420); cold-formed uses curve c with basic yield strength f_{yb}.\n"
            "- Class 4 shell length uses max(L_{cr,y}, L_{cr,z}) on the equivalent cylinder D_{e,c} = h_t^2 / b_t; reduces to CHS compression when h_t = b_t.\n"
            "- Class 4 separates local shell resistance N_{sh,Rd} (γ_{M1,sh}) from global buckling N_{b,Rd} (γ_{M1}); N_{Rd} = min(N_{c,Rd}, N_{b,Rd}) governs."
        ),
    )
    annex = national_annex_factors(national_annex=national_annex)

    with document_section(
        id="shell-length-setup",
        title="Governing shell length for equivalent cylinder",
    ):
        governing_shell_length: Annotated[
            float,
            symbol(
                id="L_sh_gov",
                glyph="L_{sh,gov}",
                description="Governing unstiffened length max(L_cr,y, L_cr,z) for Class 4 shell check",
                unit="mm",
            ),
        ] = max(buckling_length_y, buckling_length_z)

    effective = effective_compression(
        major_outer_diameter=major_outer_diameter,
        minor_outer_diameter=minor_outer_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        shell_length=governing_shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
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
        ] = (
            annex["gamma_m1_shell"]
            if effective["section_class"] == 4
            else annex["gamma_m0"]
        )

        shell_buckling_resistance: Annotated[
            float,
            symbol(
                id="N_sh_Rd",
                glyph='N_{"sh,Rd"}',
                description="Local meridional shell buckling design resistance (governs Class 4)",
                unit="kN",
                comment="BS EN 1993-1-6:2007 Cl. 8.5.2 (uses γ_{M1,sh}, separate from member γ_{M1})",
            ),
        ] = (
            effective["area"]
            * effective["characteristic_buckling_stress"]
            / (annex["gamma_m1_shell"] * 1000.0)
        )

        compression_resistance: Annotated[
            float,
            symbol(
                id="N_c_Rd",
                glyph='N_{"c,Rd"}',
                description="Governing cross-section compression resistance (Cl. 6.2.4 for Class 1–3; N_{sh,Rd} for Class 4)",
                unit="kN",
                comment="Applies γ_{M0} for Class 1–3 and shell check N_{sh,Rd} (γ_{M1,sh}) for Class 4",
                conditional="table",
            ),
        ] = (
            shell_buckling_resistance
            if effective["section_class"] == 4
            else effective["area"]
            * effective["yield_strength"]
            / (annex["gamma_m0"] * 1000.0)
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

    flexural_y = flexural_buckling(
        effective_area=effective["effective_area"],
        yield_strength=effective["yield_strength"],
        second_moment_of_area=effective["second_moment_y"],
        buckling_length=buckling_length_y,
        imperfection_factor=imperfection_factor,
        gamma_m1=annex["gamma_m1"],
    )

    flexural_z = flexural_buckling(
        effective_area=effective["effective_area"],
        yield_strength=effective["yield_strength"],
        second_moment_of_area=effective["second_moment_z"],
        buckling_length=buckling_length_z,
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
        elastic_critical_flexural_force=flexural_z["elastic_critical_force"],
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
                comment="Minimum of y-y flexural, z-z flexural, and torsional buckling modes",
            ),
        ] = min(
            flexural_y["buckling_resistance"],
            flexural_z["buckling_resistance"],
            torsional["torsional_buckling_resistance"],
        )

        governing_compression_resistance: Annotated[
            float,
            symbol(
                id="N_Rd",
                glyph='N_{"Rd"}',
                description="Governing design compression resistance",
                unit="kN",
                comment="Minimum of cross-section / local shell check N_{c,Rd} and global member check N_{b,Rd} (γ_{M1})",
            ),
        ] = min(compression_resistance, buckling_resistance)

    return {
        "section_class": effective["section_class"],
        "area": effective["area"],
        "equivalent_diameter": effective["equivalent_diameter"],
        "effective_area": effective["effective_area"],
        "yield_strength": effective["yield_strength"],
        "ultimate_strength": effective["ultimate_strength"],
        "imperfection_factor": imperfection_factor,
        "cross_section_partial_factor": cross_section_partial_factor,
        "shell_buckling_resistance": shell_buckling_resistance,
        "compression_resistance": compression_resistance,
        "slenderness_y": flexural_y["slenderness"],
        "reduction_factor_y": flexural_y["reduction_factor"],
        "buckling_resistance_y": flexural_y["buckling_resistance"],
        "slenderness_z": flexural_z["slenderness"],
        "reduction_factor_z": flexural_z["reduction_factor"],
        "buckling_resistance_z": flexural_z["buckling_resistance"],
        "torsional_slenderness": torsional["torsional_slenderness"],
        "torsional_reduction_factor": torsional["torsional_reduction_factor"],
        "torsional_buckling_resistance": torsional["torsional_buckling_resistance"],
        "buckling_resistance": buckling_resistance,
        "governing_compression_resistance": governing_compression_resistance,
    }
