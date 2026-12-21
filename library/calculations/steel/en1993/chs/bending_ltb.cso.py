"""Bending and lateral-torsional buckling resistance for circular hollow sections (CHS)."""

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

from _cso_bindings.shared.en1993.material.elastic_constants import (
    calculate as elastic_constants,
)
from _cso_bindings.shared.en1993.national_annex import (
    calculate as national_annex_factors,
)
from _cso_bindings.shared.en1993.resistance.bending import (
    calculate as cross_section_bending,
)
from _cso_bindings.steel.en1993.chs.effective_bending import (
    calculate as effective_bending,
)
from shared.en1993.annexes import NationalAnnex
from shared.en1993.buckling.ltb_types import ShearReductionFactor
from shared.en1993.material.grades import (
    HollowSteelDelivery,
    ManufacturingProcess,
    SteelGrade,
)

from .inputs import (
    BoundaryConditionFactor,
    FabricationQuality,
    OutsideDiameter,
    ShellLength,
    WallThickness,
)


@calculation(
    id="en1993-chs-bending-ltb",
    title="EN 1993: Circular hollow section bending and LTB resistance",
    metadata={
        "standard": "BS EN 1993-1-1 Cl. 6.2.5, 6.2.8 & 6.3.2.1 / BS EN 1993-1-6:2007",
        "keyOutputs": [
            "section_class",
            "yield_strength",
            "cross_section_partial_factor",
            "governing_section_modulus",
            "bending_resistance",
            "ltb_reduction_factor",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ],
    },
)
@section(
    id="bending-ltb",
    title="Bending and lateral-torsional buckling resistance",
    root=True,
)
def calculate(
    outside_diameter: OutsideDiameter = 168.3,
    wall_thickness: WallThickness = 6.3,
    manufacturing_process: ManufacturingProcess = 1,
    steel_grade: SteelGrade = 355,
    delivery_condition: HollowSteelDelivery = 1,
    national_annex: NationalAnnex = 1,
    shell_length: ShellLength = 3000.0,
    fabrication_quality: FabricationQuality = 16,
    boundary_condition_factor: BoundaryConditionFactor = 1,
    rho_v: ShearReductionFactor = 0.0,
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
            "- Closed circular hollow sections are not susceptible to LTB (Cl. 6.3.2.1(2)), so χ_{LT} = 1.0 and M_{b,Rd} = M_{c,Rd}.\n"
            "- Applies γ_{M1,sh} for Class 4 meridional shell buckling and γ_{M0} for Class 1–3; high-shear reduction uses conservative full-section (1 - ρ_{V}).\n"
            "- Excludes axial force, torsion, and local concentrated load effects."
        ),
    )

    constants = elastic_constants()
    annex = national_annex_factors(national_annex=national_annex)
    effective = effective_bending(
        outside_diameter=outside_diameter,
        wall_thickness=wall_thickness,
        manufacturing_process=manufacturing_process,
        steel_grade=steel_grade,
        delivery_condition=delivery_condition,
        shell_length=shell_length,
        fabrication_quality=fabrication_quality,
        boundary_condition_factor=boundary_condition_factor,
        young_modulus=constants["young_modulus"],
        density=constants["density"],
    )

    with document_section(
        id="partial-factor",
        title="Governing cross-section partial factor",
    ):
        cross_section_partial_factor: Annotated[
            float,
            symbol(
                id="gamma_c",
                glyph="γ_{c}",
                description="Governing cross-section partial factor (γ_M0 for Class 1–3; γ_M1,sh for Class 4)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.2.5; BS EN 1993-1-6 Cl. 8.5.2 for Class 4",
                conditional="table",
            ),
        ] = (
            annex["gamma_m1_shell"]
            if effective["section_class"] == 4
            else annex["gamma_m0"]
        )

    bending = cross_section_bending(
        section_class=effective["section_class"],
        plastic_modulus=effective["plastic_modulus_y"],
        elastic_modulus=effective["elastic_modulus_y"],
        effective_modulus=effective["effective_modulus_y"],
        yield_strength=effective["yield_strength"],
        gamma_m0=cross_section_partial_factor,
        rho_v=rho_v,
        web_section_modulus=0.0,
    )

    with document_section(
        id="ltb-insusceptibility",
        title="Lateral-torsional buckling check (Cl. 6.3.2.1(2))",
    ):
        ltb_reduction_factor: Annotated[
            float,
            symbol(
                id="chi_LT",
                glyph='χ_{"LT"}',
                description="LTB reduction factor (closed circular hollow sections are not susceptible to LTB)",
                unit="",
                comment="BS EN 1993-1-1 Cl. 6.3.2.1(2)",
            ),
        ] = 1.0

        buckling_moment_resistance: Annotated[
            float,
            symbol(
                id="M_b_Rd",
                glyph='M_{"b,Rd"}',
                description="Design buckling resistance moment (equals M_c,Rd for closed CHS)",
                unit="kNm",
            ),
        ] = ltb_reduction_factor * bending["bending_resistance"]

        governing_bending_resistance: Annotated[
            float,
            symbol(
                id="M_Rd",
                glyph='M_{"Rd"}',
                description="Governing design bending resistance",
                unit="kNm",
            ),
        ] = min(bending["bending_resistance"], buckling_moment_resistance)

    return {
        "section_class": effective["section_class"],
        "yield_strength": effective["yield_strength"],
        "ultimate_strength": effective["ultimate_strength"],
        "cross_section_partial_factor": cross_section_partial_factor,
        "governing_section_modulus": bending["governing_section_modulus"],
        "unreduced_bending_resistance": bending["unreduced_bending_resistance"],
        "bending_resistance": bending["bending_resistance"],
        "ltb_reduction_factor": ltb_reduction_factor,
        "buckling_moment_resistance": buckling_moment_resistance,
        "governing_bending_resistance": governing_bending_resistance,
    }
